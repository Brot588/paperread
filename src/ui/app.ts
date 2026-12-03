import { analyze, type Analysis } from "../lib/analyze";
import {
  associatePdf,
  baseName,
  inTauri,
  initialFile,
  onDropFile,
  pickPdfPath,
  readPdfBytes,
  winControls,
} from "../lib/bridge";
import { openPdfBytes, type OutlineEntry, type PdfDoc } from "../lib/doc";
import { searchDoc, type Hit } from "../lib/search";
import { Store } from "../lib/store";
import { makeSnippet } from "../lib/text";
import { Viewer } from "./viewer";

type SideTab = "outline" | "concepts" | "notes" | "marks";

const ICON = {
  open: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 4.2c0-.7.6-1.2 1.2-1.2h3.1l1.3 1.4h5.2c.7 0 1.2.6 1.2 1.2v6.2c0 .7-.6 1.2-1.2 1.2H2.7c-.7 0-1.2-.6-1.2-1.2V4.2Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>`,
  search: `<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="m10.4 10.4 3 3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
  sun: `<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3.2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M8 1v1.8M8 13.2V15M1 8h1.8M13.2 8H15M3.1 3.1l1.3 1.3M11.6 11.6l1.3 1.3M12.9 3.1l-1.3 1.3M4.4 11.6l-1.3 1.3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`,
  moon: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13 9.6A5.6 5.6 0 0 1 6.4 3a5.6 5.6 0 1 0 6.6 6.6Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>`,
  up: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 10 4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  down: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  close: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
  min: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8h8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`,
  max: `<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4.2" y="4.2" width="7.6" height="7.6" rx="1" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`,
  bookmark: `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.5h7v11l-3.5-2.6-3.5 2.6v-11Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>`,
  panel: `<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M6.2 3v10" stroke="currentColor" stroke-width="1.2"/></svg>`,
};

const TEMPLATE = `
<div class="titlebar" data-tauri-drag-region>
  <div class="tb-brand">
    <span class="tb-mark"></span>
    <span class="tb-name">纸阅</span>
  </div>
  <div class="tb-title" id="doc-title"></div>
  <div class="tb-actions">
    <button class="tb-btn ghost" id="btn-sidebar" title="收起/展开侧栏 (Ctrl+B)">${ICON.panel}</button>
    <button class="tb-btn" id="btn-open">${ICON.open}<span>打开</span></button>
    <button class="tb-btn ghost" id="btn-search" title="搜索 (Ctrl+F)">${ICON.search}</button>
    <button class="tb-btn ghost" id="btn-theme" title="切换配色">${ICON.sun}</button>
    <div class="win-btns">
      <button class="win-btn" id="btn-min" title="最小化">${ICON.min}</button>
      <button class="win-btn" id="btn-max" title="最大化">${ICON.max}</button>
      <button class="win-btn danger" id="btn-close" title="关闭">${ICON.close}</button>
    </div>
  </div>
</div>
<div class="body">
  <aside class="sidebar">
    <div class="side-tabs" id="side-tabs">
      <button data-tab="outline" class="is-active">目录</button>
      <button data-tab="concepts">概念</button>
      <button data-tab="notes">提要</button>
      <button data-tab="marks">书签</button>
    </div>
    <div class="side-scroll" id="side-panel"></div>
    <div class="side-foot" id="side-foot"></div>
  </aside>
  <main class="reader" id="reader">
    <div class="pages" id="pages"></div>
    <div class="progress" id="progress"></div>
    <div class="searchbar" id="searchbar" hidden>
      <span class="sb-icon">${ICON.search}</span>
      <input id="search-input" type="text" placeholder="在文档中搜索…" spellcheck="false" />
      <span class="sb-count" id="search-count"></span>
      <button class="sb-btn" id="search-prev" title="上一个 (Shift+Enter)">${ICON.up}</button>
      <button class="sb-btn" id="search-next" title="下一个 (Enter)">${ICON.down}</button>
      <button class="sb-btn" id="search-close" title="关闭 (Esc)">${ICON.close}</button>
    </div>
    <div class="hud" id="hud">
      <button class="hud-btn" id="zoom-out" title="缩小">−</button>
      <span class="hud-text" id="zoom-label">100%</span>
      <button class="hud-btn" id="zoom-in" title="放大">+</button>
      <button class="hud-btn wide" id="zoom-fit" title="适合宽度">适宽</button>
      <button class="hud-btn wide" id="zoom-page" title="整页显示">整页</button>
      <span class="hud-sep"></span>
      <span class="hud-text" id="page-label">— / —</span>
    </div>
  </main>
  <aside class="results" id="results" hidden>
    <div class="results-head">
      <span id="results-title">搜索结果</span>
    </div>
    <div class="results-list" id="results-list"></div>
  </aside>
</div>
<div class="empty" id="empty">
  <div class="empty-card">
    <div class="empty-mark"></div>
    <h1>纸阅</h1>
    <p class="empty-sub">把 PDF 放进来，安静地读，快速地找。</p>
    <button class="primary" id="empty-open">${ICON.open}<span>打开 PDF</span></button>
    <button class="link-btn empty-assoc" id="empty-assoc">设为默认 PDF 打开方式</button>
    <div class="empty-recents" id="empty-recents"></div>
  </div>
</div>
<div class="toast" id="toast" hidden></div>
`;

function q<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const node = root.querySelector(selector);
  if (!node) throw new Error(`missing element: ${selector}`);
  return node as T;
}

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

type OutlineNode = { title: string; page: number; depth: number; children: OutlineNode[] };

function buildOutlineTree(entries: OutlineEntry[]): OutlineNode[] {
  const root: OutlineNode = { title: "", page: 0, depth: -1, children: [] };
  const stack: OutlineNode[] = [root];
  for (const entry of entries) {
    const node: OutlineNode = { title: entry.title, page: entry.page, depth: entry.depth, children: [] };
    while (stack.length > 1 && stack[stack.length - 1].depth >= entry.depth) stack.pop();
    stack[stack.length - 1].children.push(node);
    stack.push(node);
  }
  return root.children;
}

export class App {
  private store = new Store();
  private viewer: Viewer;
  private doc: PdfDoc | null = null;
  private docPath = "";
  private docTitle = "";
  private analysis: Analysis | null = null;
  private outline: OutlineEntry[] = [];
  private sideTab: SideTab = "outline";
  private hits: Hit[] = [];
  private activeHit = -1;
  private zoomMode: "fit" | "page" | "manual" = "fit";
  private sidebarHidden = false;
  private collapsed = new Set<string>();
  private outlineKey = "";
  private searchTimer = 0;
  private resizeTimer = 0;
  private indexPercent = 0;
  private opening = false;

  private el = {
    body: null as unknown as HTMLElement,
    docTitle: null as unknown as HTMLElement,
    pages: null as unknown as HTMLElement,
    sideTabs: null as unknown as HTMLElement,
    sidePanel: null as unknown as HTMLElement,
    sideFoot: null as unknown as HTMLElement,
    searchbar: null as unknown as HTMLElement,
    searchInput: null as unknown as HTMLInputElement,
    searchCount: null as unknown as HTMLElement,
    results: null as unknown as HTMLElement,
    resultsList: null as unknown as HTMLElement,
    resultsTitle: null as unknown as HTMLElement,
    empty: null as unknown as HTMLElement,
    emptyRecents: null as unknown as HTMLElement,
    pageLabel: null as unknown as HTMLElement,
    zoomLabel: null as unknown as HTMLElement,
    progress: null as unknown as HTMLElement,
    toast: null as unknown as HTMLElement,
    reader: null as unknown as HTMLElement,
  };

  constructor(root: HTMLElement) {
    root.innerHTML = TEMPLATE;
    this.el.body = q(root, ".body");
    this.el.docTitle = q(root, "#doc-title");
    this.el.pages = q(root, "#pages");
    this.el.sideTabs = q(root, "#side-tabs");
    this.el.sidePanel = q(root, "#side-panel");
    this.el.sideFoot = q(root, "#side-foot");
    this.el.searchbar = q(root, "#searchbar");
    this.el.searchInput = q(root, "#search-input");
    this.el.searchCount = q(root, "#search-count");
    this.el.results = q(root, "#results");
    this.el.resultsList = q(root, "#results-list");
    this.el.resultsTitle = q(root, "#results-title");
    this.el.empty = q(root, "#empty");
    this.el.emptyRecents = q(root, "#empty-recents");
    this.el.pageLabel = q(root, "#page-label");
    this.el.zoomLabel = q(root, "#zoom-label");
    this.el.progress = q(root, "#progress");
    this.el.toast = q(root, "#toast");
    this.el.reader = q(root, "#reader");

    this.viewer = new Viewer(this.el.pages, (page) => this.onPageChanged(page));
    const ro = new ResizeObserver(() => {
      if (!this.doc) return;
      if (this.zoomMode === "manual") return;
      if (this.resizeTimer) window.clearTimeout(this.resizeTimer);
      this.resizeTimer = window.setTimeout(() => {
        if (this.zoomMode === "fit") this.viewer.fitWidth();
        else if (this.zoomMode === "page") this.viewer.fitPage();
        this.syncZoomLabel();
      }, 90);
    });
    ro.observe(this.el.reader);
    this.wireChrome(root);
    this.wireSearch(root);
    this.wireKeys();
    this.wireResize();
  }

  async init(): Promise<void> {
    await this.store.load();
    this.applyTheme(this.store.state.theme);
    this.setSidebarHidden(this.store.state.sidebarHidden, false);
    this.renderEmptyRecents();
    this.renderSidePanel();
    this.renderFoot();
    void onDropFile((path) => void this.openPath(path));
    const initial = await initialFile();
    if (initial) {
      void this.openPath(initial);
    } else if (!inTauri) {
      void this.openPath("sample.pdf");
    }
  }

  private async associate(): Promise<void> {
    try {
      const message = await associatePdf();
      this.toast(message);
    } catch (error) {
      this.toast(String(error instanceof Error ? error.message : error));
    }
  }

  private toggleSidebar(): void {
    this.setSidebarHidden(!this.sidebarHidden);
  }

  private setSidebarHidden(hidden: boolean, persist = true): void {
    this.sidebarHidden = hidden;
    this.el.body.classList.toggle("side-hidden", hidden);
    const button = document.querySelector<HTMLElement>("#btn-sidebar");
    if (button) button.classList.toggle("is-off", hidden);
    if (persist) {
      this.store.state.sidebarHidden = hidden;
      this.store.save();
    }
  }

  private wireChrome(root: HTMLElement): void {
    q(root, "#btn-open").addEventListener("click", () => void this.pickAndOpen());
    q(root, "#btn-sidebar").addEventListener("click", () => this.toggleSidebar());
    q(root, "#empty-open").addEventListener("click", () => void this.pickAndOpen());
    q(root, "#empty-assoc").addEventListener("click", () => void this.associate());
    q(root, "#btn-search").addEventListener("click", () => this.toggleSearch(true));
    q(root, "#btn-theme").addEventListener("click", () => {
      const next = this.store.state.theme === "light" ? "dark" : "light";
      this.applyTheme(next);
      this.store.state.theme = next;
      this.store.save();
    });
    q(root, "#btn-min").addEventListener("click", () => winControls.minimize());
    q(root, "#btn-max").addEventListener("click", () => winControls.toggleMaximize());
    q(root, "#btn-close").addEventListener("click", () => winControls.close());

    this.el.sideTabs.addEventListener("click", (event) => {
      const target = (event.target as HTMLElement).closest("button");
      if (!target) return;
      const tab = target.dataset.tab as SideTab | undefined;
      if (!tab) return;
      this.sideTab = tab;
      for (const btn of Array.from(this.el.sideTabs.querySelectorAll("button"))) {
        btn.classList.toggle("is-active", btn === target);
      }
      this.renderSidePanel();
    });

    q(root, "#zoom-in").addEventListener("click", () => this.zoomBy(1.12));
    q(root, "#zoom-out").addEventListener("click", () => this.zoomBy(1 / 1.12));
    q(root, "#zoom-fit").addEventListener("click", () => {
      this.zoomMode = "fit";
      this.viewer.fitWidth();
      this.syncZoomLabel();
    });
    q(root, "#zoom-page").addEventListener("click", () => {
      this.zoomMode = "page";
      this.viewer.fitPage();
      this.syncZoomLabel();
    });

    // Ctrl + 滚轮缩放，横纵都以指针为锚点；Shift + 滚轮横向平移
    this.el.pages.addEventListener(
      "wheel",
      (event) => {
        if (!this.doc) return;
        if (event.ctrlKey) {
          event.preventDefault();
          // 不同鼠标上报的单位不同（像素/行/页），统一折算成像素
          const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
          const delta = event.deltaY * unit;
          const factor = Math.exp(-delta * 0.0011);
          this.zoomMode = "manual";
          this.viewer.zoomAt(factor, event.clientX, event.clientY);
          this.syncZoomLabel();
        } else if (event.shiftKey) {
          event.preventDefault();
          this.el.pages.scrollLeft += event.deltaY;
        }
      },
      { passive: false },
    );

    window.addEventListener("dragover", (e) => e.preventDefault());
    window.addEventListener("drop", (e) => {
      e.preventDefault();
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      void file.arrayBuffer().then((buf) => this.openBytes(new Uint8Array(buf), file.name, file.name));
    });
  }

  private wireSearch(root: HTMLElement): void {
    const input = this.el.searchInput;
    input.addEventListener("input", () => {
      if (this.searchTimer) window.clearTimeout(this.searchTimer);
      this.searchTimer = window.setTimeout(() => this.runSearch(), 180);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        this.stepHit(event.shiftKey ? -1 : 1);
      } else if (event.key === "Escape") {
        event.preventDefault();
        this.toggleSearch(false);
      }
    });
    q(root, "#search-prev").addEventListener("click", () => this.stepHit(-1));
    q(root, "#search-next").addEventListener("click", () => this.stepHit(1));
    q(root, "#search-close").addEventListener("click", () => this.toggleSearch(false));
  }

  private wireKeys(): void {
    window.addEventListener("keydown", (event) => {
      const ctrl = event.ctrlKey || event.metaKey;
      if (ctrl && event.key.toLowerCase() === "f") {
        event.preventDefault();
        this.toggleSearch(true);
      } else if (ctrl && event.key.toLowerCase() === "b") {
        event.preventDefault();
        this.toggleSidebar();
      } else if (ctrl && event.key.toLowerCase() === "o") {
        event.preventDefault();
        void this.pickAndOpen();
      } else if (ctrl && (event.key === "=" || event.key === "+")) {
        event.preventDefault();
        this.zoomBy(1.12);
      } else if (ctrl && event.key === "-") {
        event.preventDefault();
        this.zoomBy(1 / 1.12);
      } else if (ctrl && event.key === "0") {
        event.preventDefault();
        this.zoomMode = "fit";
        this.viewer.fitWidth();
        this.syncZoomLabel();
      } else if (event.key === "Escape" && !this.el.searchbar.hidden) {
        this.toggleSearch(false);
      }
    });
  }

  private wireResize(): void {
    let timer = 0;
    window.addEventListener("resize", () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!this.doc) return;
        if (this.zoomMode === "fit") {
          this.viewer.fitWidth();
          this.syncZoomLabel();
        } else if (this.zoomMode === "page") {
          this.viewer.fitPage();
          this.syncZoomLabel();
        }
      }, 160);
    });
  }

  private applyTheme(theme: "light" | "dark"): void {
    document.documentElement.dataset.theme = theme;
    const btn = document.querySelector<HTMLElement>("#btn-theme");
    if (btn) btn.innerHTML = theme === "light" ? ICON.moon : ICON.sun;
  }

  private async pickAndOpen(): Promise<void> {
    try {
      const path = await pickPdfPath();
      if (path) await this.openPath(path);
    } catch (error) {
      this.toast(String(error));
    }
  }

  async openPath(path: string): Promise<void> {
    try {
      const bytes = await readPdfBytes(path);
      await this.openBytes(bytes, path, baseName(path));
    } catch (error) {
      this.toast(`打开失败：${String(error instanceof Error ? error.message : error)}`);
    }
  }

  async openBytes(bytes: Uint8Array, path: string, title: string): Promise<void> {
    if (bytes.byteLength === 0) {
      this.toast("文件是空的。");
      return;
    }
    this.opening = true;
    try {
      const doc = await openPdfBytes(bytes, path, title);
      this.doc?.destroy();
      this.doc = doc;
      this.docPath = path;
      this.analysis = null;
      this.outline = [];
      this.hits = [];
      this.activeHit = -1;
      this.indexPercent = 0;
      this.clearSearchUi();

      const realTitle = await doc.getDocumentTitle();
      this.docTitle = realTitle || title;
      this.el.docTitle.textContent = this.docTitle;
      this.el.empty.hidden = true;
      this.el.reader.classList.add("has-doc");

      await this.viewer.setDocument(doc);
      if (this.zoomMode === "fit") this.viewer.fitWidth();
      this.syncZoomLabel();

      const saved = this.store.state.progress[path] ?? 1;
      await this.viewer.gotoPage(Math.min(Math.max(1, saved), doc.numPages));
      this.store.touchRecent(path, this.docTitle, doc.numPages, saved);
      this.renderEmptyRecents();
      this.updatePageLabel();
      this.outline = await doc.getOutline();
      this.renderSidePanel();
      this.renderFoot();
      void this.indexInBackground(doc);
      window.setTimeout(() => {
        this.opening = false;
      }, 450);
    } catch (error) {
      this.opening = false;
      this.toast(`无法解析这个 PDF：${String(error instanceof Error ? error.message : error)}`);
    }
  }

  private async indexInBackground(doc: PdfDoc): Promise<void> {
    let last = 0;
    await doc.startIndexing((done, total) => {
      this.indexPercent = Math.round((done / total) * 100);
      const now = Date.now();
      if (now - last > 120 || done === total) {
        last = now;
        this.renderFoot();
      }
    });
    if (this.doc !== doc) return;
    this.analysis = analyze(doc);
    this.renderSidePanel();
    this.renderFoot();
    if (!this.el.searchbar.hidden && this.el.searchInput.value.trim()) this.runSearch();
  }

  private onPageChanged(page: number): void {
    this.updatePageLabel(page);
    if (this.doc && !this.opening) this.store.setProgress(this.docPath, page);
  }

  private updatePageLabel(page?: number): void {
    const total = this.doc?.numPages ?? 0;
    const current = page ?? this.viewer.page;
    this.el.pageLabel.textContent = total > 0 ? `${current} / ${total}` : "— / —";
    const ratio = total > 0 ? current / total : 0;
    this.el.progress.style.transform = `scaleX(${ratio})`;
  }

  private syncZoomLabel(): void {
    this.el.zoomLabel.textContent = `${Math.round(this.viewer.scale * 100)}%`;
  }

  private zoomBy(factor: number): void {
    if (!this.doc) return;
    this.zoomMode = "manual";
    this.viewer.setScale(this.viewer.scale * factor);
    this.syncZoomLabel();
  }

  private toggleSearch(open: boolean): void {
    this.el.searchbar.hidden = !open;
    this.el.reader.classList.toggle("is-searching", open);
    if (open) {
      this.el.searchInput.focus();
      this.el.searchInput.select();
    } else {
      this.clearSearchUi();
    }
  }

  private clearSearchUi(): void {
    this.hits = [];
    this.activeHit = -1;
    this.el.results.hidden = true;
    this.el.searchCount.textContent = "";
    this.viewer.setMatches([], -1);
  }

  private runSearch(): void {
    const doc = this.doc;
    const query = this.el.searchInput.value.trim();
    if (!doc || !query) {
      this.clearSearchUi();
      return;
    }
    this.hits = searchDoc(doc, query);
    this.activeHit = this.hits.length > 0 ? 0 : -1;
    this.viewer.setMatches(this.hits, this.activeHit);
    this.renderResults(query);
    const indexed = doc.indexedCount;
    const suffix = doc.indexDone ? "" : `（已索引 ${indexed}/${doc.numPages} 页）`;
    this.el.searchCount.textContent = this.hits.length === 0 ? `0 处${suffix}` : `${this.hits.length} 处${suffix}`;
  }

  private stepHit(delta: number): void {
    if (this.hits.length === 0) return;
    this.activeHit = (this.activeHit + delta + this.hits.length) % this.hits.length;
    this.viewer.setMatches(this.hits, this.activeHit);
    void this.viewer.gotoMatch(this.activeHit);
    this.highlightResult(this.activeHit);
    this.el.searchCount.textContent = `${this.activeHit + 1} / ${this.hits.length}`;
  }

  private runSearchFor(text: string): void {
    this.toggleSearch(true);
    this.el.searchInput.value = text;
    this.runSearch();
    if (this.hits.length > 0) {
      this.activeHit = 0;
      void this.viewer.gotoMatch(0);
      this.highlightResult(0);
    }
  }

  private renderResults(query: string): void {
    const list = this.el.resultsList;
    list.innerHTML = "";
    this.el.results.hidden = false;
    this.el.resultsTitle.textContent = this.hits.length > 0 ? `“${query}” · ${this.hits.length} 处` : `“${query}”`;

    if (this.hits.length === 0) {
      const empty = h("div", "results-empty", "没有找到匹配的内容。");
      list.appendChild(empty);
      return;
    }
    const shown = this.hits.slice(0, 150);
    for (let i = 0; i < shown.length; i++) {
      const hit = shown[i];
      const page = this.doc?.pages[hit.page];
      const item = h("button", "result-item");
      item.dataset.index = String(i);
      const head = h("span", "result-page", `第 ${hit.page} 页`);
      const body = h("span", "result-text");
      if (page) {
        const snippet = makeSnippet(page.text, hit.start, hit.end);
        body.append(document.createTextNode(snippet.before));
        const mark = h("mark", "", snippet.hit);
        body.append(mark);
        body.append(document.createTextNode(snippet.after));
      }
      item.append(head, body);
      item.addEventListener("click", () => {
        this.activeHit = i;
        this.viewer.setMatches(this.hits, i);
        void this.viewer.gotoMatch(i);
        this.highlightResult(i);
        this.el.searchCount.textContent = `${i + 1} / ${this.hits.length}`;
      });
      list.appendChild(item);
    }
    this.highlightResult(this.activeHit);
  }

  private highlightResult(index: number): void {
    const list = this.el.resultsList;
    for (const node of Array.from(list.querySelectorAll(".result-item"))) {
      node.classList.toggle("is-active", Number((node as HTMLElement).dataset.index) === index);
    }
    const active = list.querySelector<HTMLElement>(".result-item.is-active");
    if (active) active.scrollIntoView({ block: "nearest" });
  }

  private renderSidePanel(): void {
    const panel = this.el.sidePanel;
    panel.innerHTML = "";
    if (!this.doc) {
      panel.appendChild(h("div", "side-empty", "打开一个 PDF，这里会显示目录、概念与提要。"));
      return;
    }
    if (this.sideTab === "outline") this.renderOutline(panel);
    else if (this.sideTab === "concepts") this.renderConcepts(panel);
    else if (this.sideTab === "notes") this.renderNotes(panel);
    else this.renderMarks(panel);
  }

  private renderOutline(panel: HTMLElement): void {
    const entries: OutlineEntry[] =
      this.outline.length >= 2
        ? this.outline
        : (this.analysis?.headings ?? []).map((entry) => ({ title: entry.title, page: entry.page, depth: entry.level - 1 }));

    if (entries.length === 0) {
      panel.appendChild(
        h("div", "side-empty", this.analysis ? "这个文档没有可识别的标题结构。" : "正在分析标题结构…"),
      );
      return;
    }

    const tree = buildOutlineTree(entries);

    // 换文档时重置折叠状态：条目多则默认只展开一级
    if (this.outlineKey !== this.docPath) {
      this.outlineKey = this.docPath;
      this.collapsed.clear();
      if (entries.length > 40) {
        const walk = (nodes: OutlineNode[], depth: number, prefix: string) => {
          nodes.forEach((node, i) => {
            const key = prefix ? `${prefix}.${i}` : String(i);
            if (depth >= 1 && node.children.length > 0) this.collapsed.add(key);
            walk(node.children, depth + 1, key);
          });
        };
        walk(tree, 0, "");
      }
    }

    const tools = h("div", "outline-tools");
    const expand = h("button", "link-btn", "展开全部");
    const collapse = h("button", "link-btn", "折叠全部");
    expand.addEventListener("click", () => {
      this.collapsed.clear();
      this.renderSidePanel();
    });
    collapse.addEventListener("click", () => {
      const walk = (nodes: OutlineNode[], prefix: string) => {
        nodes.forEach((node, i) => {
          const key = prefix ? `${prefix}.${i}` : String(i);
          if (node.children.length > 0) this.collapsed.add(key);
          walk(node.children, key);
        });
      };
      walk(tree, "");
      this.renderSidePanel();
    });
    tools.append(expand, collapse);
    panel.appendChild(tools);

    const list = h("div", "outline-tree");
    this.renderOutlineNodes(list, tree, "", 0);
    panel.appendChild(list);
  }

  private renderOutlineNodes(container: HTMLElement, nodes: OutlineNode[], prefix: string, depth: number): void {
    nodes.forEach((node, index) => {
      const key = prefix ? `${prefix}.${index}` : String(index);
      const wrap = h("div", "outline-node");
      const row = h("div", "outline-row");
      row.style.paddingLeft = `${6 + Math.min(depth, 5) * 13}px`;

      const hasChildren = node.children.length > 0;
      if (hasChildren) {
        const caret = h("button", "outline-caret");
        caret.textContent = this.collapsed.has(key) ? "▸" : "▾";
        caret.addEventListener("click", (event) => {
          event.stopPropagation();
          const isCollapsed = this.collapsed.has(key);
          if (isCollapsed) this.collapsed.delete(key);
          else this.collapsed.add(key);
          caret.textContent = isCollapsed ? "▾" : "▸";
          const kids = wrap.querySelector<HTMLElement>(".outline-children");
          if (kids) kids.hidden = !isCollapsed;
        });
        row.appendChild(caret);
      } else {
        row.appendChild(h("span", "outline-caret placeholder"));
      }

      const title = h("button", "outline-title", node.title);
      title.addEventListener("click", () => {
        if (node.page > 0) void this.viewer.gotoPage(node.page);
      });
      row.appendChild(title);
      if (node.page > 0) row.appendChild(h("span", "outline-page", String(node.page)));
      wrap.appendChild(row);

      if (hasChildren) {
        const kids = h("div", "outline-children");
        kids.hidden = this.collapsed.has(key);
        this.renderOutlineNodes(kids, node.children, key, depth + 1);
        wrap.appendChild(kids);
      }
      container.appendChild(wrap);
    });
  }

  private renderConcepts(panel: HTMLElement): void {
    const analysis = this.analysis;
    if (!analysis) {
      panel.appendChild(h("div", "side-empty", "正在提取概念，请稍候…"));
      return;
    }
    if (analysis.contentKind === "thin") {
      panel.appendChild(
        h("div", "side-empty", "这份文档几乎没有文字层（可能是扫描件、原理图或尺寸图），无法提取概念。搜索同样不可用。"),
      );
      return;
    }

    if (analysis.glossary.length > 0) {
      panel.appendChild(h("div", "side-label", "缩写对照"));
      for (const item of analysis.glossary.slice(0, 40)) {
        const row = h("button", "glossary-row");
        row.append(h("span", "glossary-term", item.term));
        row.append(h("span", "glossary-exp", item.expansion));
        row.append(h("span", "glossary-page", `p.${item.page}`));
        row.addEventListener("click", () => this.runSearchFor(item.term));
        panel.appendChild(row);
      }
    }

    if (analysis.captions.length > 0) {
      panel.appendChild(h("div", "side-label", "图表索引"));
      for (const item of analysis.captions.slice(0, 60)) {
        const row = h("button", "caption-row");
        row.append(h("span", "caption-label", item.label));
        row.append(h("span", "caption-title", item.title));
        row.append(h("span", "glossary-page", `p.${item.page}`));
        row.addEventListener("click", () => void this.viewer.gotoPage(item.page));
        panel.appendChild(row);
      }
    }

    if (analysis.terms.length > 0) {
      panel.appendChild(h("div", "side-label", "关键术语"));
      const cloud = h("div", "term-cloud");
      for (const term of analysis.terms.slice(0, 24)) {
        const chip = h("button", "term-chip");
        chip.append(h("span", "", term.term));
        chip.append(h("span", "term-count", String(term.pages)));
        chip.addEventListener("click", () => this.runSearchFor(term.term));
        cloud.appendChild(chip);
      }
      panel.appendChild(cloud);
    }

    if (analysis.definitions.length >= 2) {
      panel.appendChild(h("div", "side-label", "定义与释义"));
      for (const def of analysis.definitions.slice(0, 20)) {
        const card = h("button", "def-card");
        card.append(h("span", "def-head", def.concept));
        card.append(h("span", "def-body", def.text));
        card.append(h("span", "def-page", `第 ${def.page} 页`));
        card.addEventListener("click", () => void this.viewer.gotoPage(def.page));
        panel.appendChild(card);
      }
    }

    if (
      analysis.glossary.length === 0 &&
      analysis.captions.length === 0 &&
      analysis.terms.length === 0 &&
      analysis.definitions.length === 0
    ) {
      panel.appendChild(h("div", "side-empty", "没有提取到明显的术语或定义。"));
    }
  }

  private renderNotes(panel: HTMLElement): void {
    const analysis = this.analysis;
    if (!analysis) {
      panel.appendChild(h("div", "side-empty", "正在提炼要点，请稍候…"));
      return;
    }
    if (analysis.sections.length === 0) {
      panel.appendChild(h("div", "side-empty", "没有足够的正文来提炼要点。"));
      return;
    }
    for (const section of analysis.sections) {
      const block = h("div", "note-block");
      const head = h("button", "note-head");
      head.append(h("span", "note-title", section.title));
      head.append(h("span", "note-page", String(section.page)));
      head.addEventListener("click", () => void this.viewer.gotoPage(section.page));
      block.appendChild(head);
      const list = h("ul", "note-points");
      for (const point of section.points) {
        const li = h("li", "", point);
        li.addEventListener("click", () => this.runSearchFor(point.slice(0, 12)));
        list.appendChild(li);
      }
      block.appendChild(list);
      panel.appendChild(block);
    }
  }

  private renderMarks(panel: HTMLElement): void {
    const list = this.store.bookmarksFor(this.docPath);
    if (list.length === 0) {
      panel.appendChild(h("div", "side-empty", "还没有书签。点右下角的「书签」把当前页存下来。"));
      return;
    }
    for (const mark of list) {
      const item = h("button", "mark-item");
      item.append(h("span", "mark-label", mark.label));
      item.append(h("span", "mark-page", `第 ${mark.page} 页`));
      item.addEventListener("click", () => void this.viewer.gotoPage(mark.page));
      panel.appendChild(item);
    }
  }

  private renderFoot(): void {
    const foot = this.el.sideFoot;
    foot.innerHTML = "";
    if (!this.doc) {
      foot.textContent = inTauri ? "离线运行 · 文档不会离开这台电脑" : "浏览器预览模式";
      return;
    }
    const status = h("div", "foot-status");
    if (!this.doc.indexDone) {
      status.append(h("span", "foot-dot busy"));
      status.append(h("span", "", `正在读取文本 ${this.indexPercent}%`));
    } else {
      status.append(h("span", "foot-dot"));
      status.append(h("span", "", `${this.doc.numPages} 页 · 已建立检索`));
    }
    foot.appendChild(status);

    const mark = h("button", "foot-btn");
    const icon = h("span", "foot-icon");
    icon.innerHTML = ICON.bookmark;
    mark.append(icon, document.createTextNode("书签"));
    mark.addEventListener("click", () => {
      const page = this.viewer.page;
      const label = this.labelForPage(page);
      this.store.toggleBookmark(this.docPath, page, label);
      if (this.sideTab === "marks") this.renderSidePanel();
      this.toast(`已${this.store.bookmarksFor(this.docPath).some((b) => b.page === page) ? "添加" : "移除"}书签`);
    });
    foot.appendChild(mark);
  }

  private labelForPage(page: number): string {
    let label = `第 ${page} 页`;
    for (const entry of this.outline) {
      if (entry.page <= page) label = entry.title;
      else break;
    }
    return label.length > 40 ? `${label.slice(0, 40)}…` : label;
  }

  private renderEmptyRecents(): void {
    const wrap = this.el.emptyRecents;
    wrap.innerHTML = "";
    const recents = this.store.state.recents.slice(0, 5);
    if (recents.length === 0) return;
    wrap.appendChild(h("div", "recents-label", "最近打开"));
    for (const recent of recents) {
      const item = h("button", "recent-item");
      item.append(h("span", "recent-title", recent.title || baseName(recent.path)));
      item.append(h("span", "recent-meta", `${recent.page} / ${recent.pages}`));
      item.addEventListener("click", () => void this.openPath(recent.path));
      wrap.appendChild(item);
    }
  }

  private toast(message: string): void {
    const node = this.el.toast;
    node.textContent = message;
    node.hidden = false;
    node.classList.add("is-visible");
    window.setTimeout(() => {
      node.classList.remove("is-visible");
      window.setTimeout(() => {
        node.hidden = true;
      }, 240);
    }, 2600);
  }
}
