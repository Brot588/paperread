import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { fold, joinItems } from "./text";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export type Line = { text: string; size: number };
export type PageText = {
  text: string;
  lines: Line[];
  width: number;
  height: number;
  /** 每个文本项在 text 中的 [start, end)，用于命中位置映射 */
  ranges: Array<[number, number]>;
  /** fold() 之后的检索副本 */
  folded: string;
};
export type OutlineEntry = { title: string; page: number; depth: number };

type RawItem = {
  str?: string;
  hasEOL?: boolean;
  transform?: number[];
  width?: number;
  height?: number;
  fontName?: string;
  type?: string;
};

function resolveUrl(rel: string): string {
  return new URL(rel, document.baseURI).href;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function groupLines(items: RawItem[]): Line[] {
  const buckets = new Map<number, RawItem[]>();
  for (const item of items) {
    if (typeof item.str !== "string" || !item.transform) continue;
    if (!item.str.trim()) continue;
    const key = Math.round(item.transform[5] / 3);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(item);
    else buckets.set(key, [item]);
  }
  const lines: Line[] = [];
  for (const bucket of buckets.values()) {
    const joined = joinItems(bucket.map((b) => ({ str: b.str, hasEOL: false })));
    const text = joined.text.replace(/\s+/g, " ").trim();
    if (text.length === 0) continue;
    const sizes = bucket
      .filter((b) => b.transform)
      .map((b) => Math.hypot(b.transform![2], b.transform![3]) || b.height || 0)
      .filter((v) => v > 0);
    lines.push({ text, size: median(sizes) });
  }
  return lines;
}

export class PdfDoc {
  readonly numPages: number;
  readonly pages: Array<PageText | null>;
  readonly indexed: boolean[];
  indexedCount = 0;
  indexDone = false;
  private indexPath = 0;
  private indexWaiters: Array<() => void> = [];

  constructor(
    readonly pdf: pdfjs.PDFDocumentProxy,
    readonly path: string,
    readonly title: string,
  ) {
    this.numPages = pdf.numPages;
    this.pages = new Array(pdf.numPages + 1).fill(null);
    this.indexed = new Array(pdf.numPages + 1).fill(false);
  }

  /** 后台顺序抽取每一页的文本与行信息；可随时用 getPage() 同步取单页。 */
  async startIndexing(onProgress: (done: number, total: number) => void): Promise<void> {
    for (let i = 1; i <= this.numPages; i++) {
      if (this.indexed[i]) continue;
      try {
        this.pages[i] = await this.extract(i);
      } catch {
        this.pages[i] = { text: "", lines: [], width: 0, height: 0, ranges: [], folded: "" };
      }
      this.indexed[i] = true;
      this.indexedCount++;
      onProgress(this.indexedCount, this.numPages);
      if (i % 8 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    this.indexDone = true;
    const waiters = this.indexWaiters;
    this.indexWaiters = [];
    for (const w of waiters) w();
  }

  /** 等索引完成（或已有结果）。 */
  whenIndexed(): Promise<void> {
    if (this.indexDone) return Promise.resolve();
    return new Promise((resolve) => this.indexWaiters.push(resolve));
  }

  private async extract(pageNumber: number): Promise<PageText> {
    const page = await this.pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const items = content.items as RawItem[];
    const plain = items
      .filter((it) => typeof it.str === "string")
      .map((it) => ({ str: it.str, hasEOL: it.hasEOL }));
    const joined = joinItems(plain);
    const view = page.getViewport({ scale: 1 });
    return {
      text: joined.text,
      lines: groupLines(items),
      width: view.width,
      height: view.height,
      ranges: joined.ranges,
      folded: fold(joined.text),
    };
  }

  async getPage(pageNumber: number): Promise<PageText> {
    const cached = this.pages[pageNumber];
    if (cached) return cached;
    const page = await this.extract(pageNumber);
    this.pages[pageNumber] = page;
    if (!this.indexed[pageNumber]) {
      this.indexed[pageNumber] = true;
      this.indexedCount++;
    }
    return page;
  }

  /** 全书拼接文本，供术语 / 定义 / 提要分析使用。 */
  fullText(): string {
    const parts: string[] = [];
    for (let i = 1; i <= this.numPages; i++) {
      const page = this.pages[i];
      if (page && page.text) parts.push(page.text);
    }
    return parts.join("\n");
  }

  async getOutline(): Promise<OutlineEntry[]> {
    let raw: Awaited<ReturnType<pdfjs.PDFDocumentProxy["getOutline"]>> | null = null;
    try {
      raw = await this.pdf.getOutline();
    } catch {
      return [];
    }
    if (!raw) return [];
    const out: OutlineEntry[] = [];
    const walk = async (items: typeof raw, depth: number) => {
      if (!items) return;
      for (const item of items) {
        const page = await this.destToPage(item.dest);
        if (item.title && item.title.trim()) {
          out.push({ title: item.title.trim(), page, depth });
        }
        if (item.items && item.items.length > 0) await walk(item.items, depth + 1);
        if (out.length > 800) return;
      }
    };
    await walk(raw, 0);
    return out;
  }

  private async destToPage(dest: unknown): Promise<number> {
    let explicit: unknown = dest;
    if (typeof dest === "string") {
      try {
        explicit = await this.pdf.getDestination(dest);
      } catch {
        return 0;
      }
    }
    if (!Array.isArray(explicit) || explicit.length === 0) return 0;
    const first = explicit[0] as unknown;
    if (typeof first === "number") return first + 1;
    try {
      const index = await this.pdf.getPageIndex(first as never);
      return index + 1;
    } catch {
      return 0;
    }
  }

  async getDocumentTitle(): Promise<string> {
    try {
      const meta = await this.pdf.getMetadata();
      const info = meta.info as { Title?: string };
      const t = (info?.Title ?? "").trim();
      if (t) return t;
    } catch {
      /* ignore */
    }
    return this.title;
  }

  destroy(): void {
    void this.pdf.destroy();
  }
}

export async function openPdfBytes(bytes: Uint8Array, path: string, title: string): Promise<PdfDoc> {
  const task = pdfjs.getDocument({
    data: bytes,
    cMapUrl: resolveUrl("cmaps/"),
    cMapPacked: true,
    standardFontDataUrl: resolveUrl("standard_fonts/"),
    useSystemFonts: true,
  });
  const pdf = await task.promise;
  return new PdfDoc(pdf, path, title);
}
