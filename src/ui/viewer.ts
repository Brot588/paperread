import { TextLayer } from "pdfjs-dist";
import type { PdfDoc } from "../lib/doc";

export type Match = { page: number; start: number; end: number };

type PageSlot = {
  index: number;
  el: HTMLDivElement;
  overlay: HTMLDivElement;
  canvas: HTMLCanvasElement | null;
  textLayer: HTMLDivElement | null;
  divs: HTMLElement[];
  ranges: Array<[number, number]>;
  rendered: boolean;
  renderedScale: number;
  rendering: Promise<void> | null;
  width: number;
  height: number;
};

const MIN_SCALE = 0.35;
const MAX_SCALE = 4;
const MAX_LIVE_PAGES = 9;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export class Viewer {
  private root: HTMLElement;
  private doc: PdfDoc | null = null;
  private slots: PageSlot[] = [];
  private slotOf = new Map<Element, PageSlot>();
  private observer: IntersectionObserver;
  private baseDims = { width: 595, height: 842 };
  private matches: Match[] = [];
  private matchesByPage = new Map<number, Match[]>();
  private activeKey = "";
  private scaleValue = 1.2;
  private currentPage = 1;
  private onPageChange: (page: number) => void;
  private scrollQueued = false;
  private suspended = false;

  constructor(root: HTMLElement, onPageChange: (page: number) => void) {
    this.root = root;
    this.onPageChange = onPageChange;
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const slot = this.slotOf.get(entry.target);
          if (!slot) continue;
          if (entry.isIntersecting) void this.renderSlot(slot);
        }
      },
      { root, rootMargin: "1100px 0px", threshold: 0 },
    );
    root.addEventListener("scroll", () => this.onScroll(), { passive: true });
  }

  get scale(): number {
    return this.scaleValue;
  }

  get pageCount(): number {
    return this.slots.length;
  }

  get page(): number {
    return this.currentPage;
  }

  async setDocument(doc: PdfDoc): Promise<void> {
    this.suspended = true;
    this.currentPage = 1;
    this.doc = doc;
    this.observer.disconnect();
    this.slotOf.clear();
    this.slots = [];
    this.root.innerHTML = "";

    const first = await doc.pdf.getPage(1);
    const base = first.getViewport({ scale: 1 });
    this.baseDims = { width: base.width, height: base.height };

    for (let i = 1; i <= doc.numPages; i++) {
      const el = document.createElement("div");
      el.className = "page";
      el.dataset.page = String(i);
      const overlay = document.createElement("div");
      overlay.className = "hl-layer";
      el.appendChild(overlay);

      const slot: PageSlot = {
        index: i,
        el,
        overlay,
        canvas: null,
        textLayer: null,
        divs: [],
        ranges: [],
        rendered: false,
        renderedScale: 0,
        rendering: null,
        width: this.baseDims.width * this.scaleValue,
        height: this.baseDims.height * this.scaleValue,
      };
      this.applySize(slot);
      this.root.appendChild(el);
      this.slots.push(slot);
      this.slotOf.set(el, slot);
      this.observer.observe(el);
    }
    this.root.scrollTop = 0;
    requestAnimationFrame(() => {
      this.suspended = false;
    });
  }

  private dimsFor(index: number): { width: number; height: number } {
    const page = this.doc?.pages[index];
    if (page && page.width > 1 && page.height > 1) return { width: page.width, height: page.height };
    return this.baseDims;
  }

  private applySize(slot: PageSlot): void {
    slot.el.style.width = `${slot.width}px`;
    slot.el.style.height = `${slot.height}px`;
    slot.el.style.setProperty("--total-scale-factor", String(this.scaleValue));
  }

  setScale(next: number): void {
    const s = clamp(next, MIN_SCALE, MAX_SCALE);
    if (Math.abs(s - this.scaleValue) < 0.001) return;
    this.scaleValue = s;
    for (const slot of this.slots) {
      const dims = this.dimsFor(slot.index);
      slot.width = dims.width * s;
      slot.height = dims.height * s;
      if (slot.rendered) this.unrender(slot);
      this.applySize(slot);
    }
    this.renderNearby();
  }

  fitWidth(): number {
    const available = Math.max(320, this.root.clientWidth - 96);
    const scale = available / this.baseDims.width;
    this.setScale(scale);
    return this.scaleValue;
  }

  /** 整页显示：横向纵向都放得下 */
  fitPage(): number {
    const availW = Math.max(240, this.root.clientWidth - 96);
    const availH = Math.max(240, this.root.clientHeight - 72);
    const scale = Math.min(availW / this.baseDims.width, availH / this.baseDims.height);
    this.setScale(scale);
    return this.scaleValue;
  }

  /** 以指针所在位置为锚点缩放（横纵都保持内容不跑位） */
  zoomAt(factor: number, clientX: number, clientY: number): void {
    const rect = this.root.getBoundingClientRect();
    const cx = Math.min(this.root.clientWidth, Math.max(0, clientX - rect.left));
    const cy = Math.min(this.root.clientHeight, Math.max(0, clientY - rect.top));

    const beforeW = this.root.scrollWidth || 1;
    const beforeH = this.root.scrollHeight || 1;
    const rx = (this.root.scrollLeft + cx) / beforeW;
    const ry = (this.root.scrollTop + cy) / beforeH;

    this.setScale(this.scaleValue * factor);

    const afterW = this.root.scrollWidth || 1;
    const afterH = this.root.scrollHeight || 1;
    this.root.scrollLeft = Math.max(0, Math.min(afterW - this.root.clientWidth, rx * afterW - cx));
    this.root.scrollTop = Math.max(0, Math.min(afterH - this.root.clientHeight, ry * afterH - cy));
    this.renderNearby();
  }

  private async renderSlot(slot: PageSlot): Promise<void> {
    const doc = this.doc;
    if (!doc) return;
    if (slot.rendered && Math.abs(slot.renderedScale - this.scaleValue) < 0.001) return;
    if (slot.rendering) return slot.rendering;

    const task = (async () => {
      try {
        const page = await doc.pdf.getPage(slot.index);
        const viewport = page.getViewport({ scale: this.scaleValue });
        slot.width = viewport.width;
        slot.height = viewport.height;
        this.applySize(slot);

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const canvas = document.createElement("canvas");
        canvas.className = "page-canvas";
        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;

        const ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) return;
        await page.render({
          canvas,
          canvasContext: ctx,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        }).promise;

        const layerEl = document.createElement("div");
        layerEl.className = "textLayer";
        try {
          const layer = new TextLayer({
            textContentSource: page.streamTextContent(),
            container: layerEl,
            viewport,
          });
          await layer.render();
          slot.divs = layer.textDivs;
        } catch {
          slot.divs = [];
        }

        const pageText = await doc.getPage(slot.index);
        slot.ranges = pageText.ranges;

        if (slot.canvas && slot.canvas.parentNode) slot.canvas.remove();
        if (slot.textLayer && slot.textLayer.parentNode) slot.textLayer.remove();
        slot.el.insertBefore(canvas, slot.overlay);
        slot.el.insertBefore(layerEl, slot.overlay);
        slot.canvas = canvas;
        slot.textLayer = layerEl;
        slot.rendered = true;
        slot.renderedScale = this.scaleValue;
        this.drawSlot(slot);
        this.evictFarPages();
      } catch {
        /* 单页渲染失败不影响其他页 */
      }
    })();

    slot.rendering = task.finally(() => {
      slot.rendering = null;
    });
    return slot.rendering;
  }

  private unrender(slot: PageSlot): void {
    if (slot.canvas && slot.canvas.parentNode) slot.canvas.remove();
    if (slot.textLayer && slot.textLayer.parentNode) slot.textLayer.remove();
    slot.canvas = null;
    slot.textLayer = null;
    slot.divs = [];
    slot.rendered = false;
    slot.renderedScale = 0;
    slot.overlay.innerHTML = "";
  }

  private evictFarPages(): void {
    const live = this.slots.filter((s) => s.rendered);
    if (live.length <= MAX_LIVE_PAGES) return;
    live.sort((a, b) => Math.abs(b.index - this.currentPage) - Math.abs(a.index - this.currentPage));
    for (const slot of live.slice(0, live.length - MAX_LIVE_PAGES)) {
      if (slot.index === this.currentPage) continue;
      this.unrender(slot);
    }
  }

  private renderNearby(): void {
    const top = this.root.scrollTop;
    const bottom = top + this.root.clientHeight;
    for (const slot of this.slots) {
      const start = slot.el.offsetTop;
      const end = start + slot.height;
      if (end < top - 1400 || start > bottom + 1400) continue;
      void this.renderSlot(slot);
    }
  }

  private onScroll(): void {
    if (this.suspended) return;
    if (this.scrollQueued) return;
    this.scrollQueued = true;
    requestAnimationFrame(() => {
      this.scrollQueued = false;
      const probe = this.root.scrollTop + this.root.clientHeight * 0.45;
      let page = this.currentPage;
      for (const slot of this.slots) {
        if (slot.el.offsetTop <= probe) page = slot.index;
        else break;
      }
      if (page !== this.currentPage) {
        this.currentPage = page;
        this.onPageChange(page);
      }
      this.evictFarPages();
    });
  }

  async gotoPage(page: number, align: "start" | "center" = "start"): Promise<void> {
    const slot = this.slots[page - 1];
    if (!slot) return;
    const offset = align === "center" ? Math.max(0, (this.root.clientHeight - slot.height) / 2) : 20;
    this.root.scrollTop = Math.max(0, slot.el.offsetTop - offset);
    this.currentPage = page;
    this.onPageChange(page);
    await this.renderSlot(slot);
  }

  setMatches(matches: Match[], activeIndex = -1): void {
    this.matches = matches;
    this.matchesByPage.clear();
    for (const m of matches) {
      const list = this.matchesByPage.get(m.page);
      if (list) list.push(m);
      else this.matchesByPage.set(m.page, [m]);
    }
    this.activeKey = activeIndex >= 0 && matches[activeIndex] ? this.keyOf(matches[activeIndex]) : "";
    for (const slot of this.slots) {
      if (slot.rendered) this.drawSlot(slot);
      else slot.overlay.innerHTML = "";
    }
  }

  async gotoMatch(index: number): Promise<void> {
    const match = this.matches[index];
    if (!match) return;
    this.activeKey = this.keyOf(match);
    const slot = this.slots[match.page - 1];
    if (!slot) return;
    this.currentPage = match.page;
    this.onPageChange(match.page);
    await this.renderSlot(slot);
    this.drawSlot(slot);
    const active = slot.overlay.querySelector<HTMLElement>(".hl.is-active");
    if (active) {
      const top = slot.el.offsetTop + active.offsetTop - this.root.clientHeight / 2 + active.offsetHeight / 2;
      this.root.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    } else {
      await this.gotoPage(match.page, "center");
    }
  }

  get activeMatch(): Match | null {
    const idx = this.matches.findIndex((m) => this.keyOf(m) === this.activeKey);
    return idx >= 0 ? this.matches[idx] : null;
  }

  private keyOf(m: Match): string {
    return `${m.page}:${m.start}:${m.end}`;
  }

  private drawSlot(slot: PageSlot): void {
    slot.overlay.innerHTML = "";
    const pageMatches = this.matchesByPage.get(slot.index);
    if (!pageMatches || pageMatches.length === 0) return;
    if (!slot.rendered) return;

    const pageRect = slot.el.getBoundingClientRect();
    for (const match of pageMatches) {
      const isActive = this.keyOf(match) === this.activeKey;
      for (const rect of this.rectsFor(slot, match)) {
        const box = document.createElement("div");
        box.className = isActive ? "hl is-active" : "hl";
        box.style.left = `${rect.x}px`;
        box.style.top = `${rect.y}px`;
        box.style.width = `${rect.w}px`;
        box.style.height = `${rect.h}px`;
        slot.overlay.appendChild(box);
      }
    }
    void pageRect;
  }

  private rectsFor(slot: PageSlot, match: Match): Array<{ x: number; y: number; w: number; h: number }> {
    const out: Array<{ x: number; y: number; w: number; h: number }> = [];
    const origin = slot.el.getBoundingClientRect();
    for (let i = 0; i < slot.ranges.length; i++) {
      const [start, end] = slot.ranges[i];
      if (end <= match.start || start >= match.end) continue;
      const div = slot.divs[i];
      if (!div || !div.isConnected) continue;
      const textNode = div.firstChild;
      if (!textNode || textNode.nodeType !== Node.TEXT_NODE) continue;
      const length = (textNode.textContent ?? "").length;
      const a = clamp(match.start - start, 0, length);
      const b = clamp(match.end - start, 0, length);
      if (b <= a) continue;
      const range = document.createRange();
      range.setStart(textNode, a);
      range.setEnd(textNode, b);
      for (const rect of Array.from(range.getClientRects())) {
        if (rect.width < 0.5 || rect.height < 0.5) continue;
        out.push({
          x: rect.left - origin.left,
          y: rect.top - origin.top,
          w: rect.width,
          h: rect.height,
        });
      }
    }
    return out;
  }

  destroy(): void {
    this.observer.disconnect();
    this.doc = null;
    this.slots = [];
    this.slotOf.clear();
    this.root.innerHTML = "";
  }
}
