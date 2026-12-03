/** 纯字符串工具：折叠、拼页、断句、分词。无任何 DOM / PDF 依赖。 */

const CJK = /[\u3400-\u9FFF\uF900-\uFAFF\u3040-\u30FF\uAC00-\uD7AF]/;

/** 长度保持不变的归一化：全角转半角、去大小写差异。用于检索时对齐下标。 */
export function fold(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code >= 0xff01 && code <= 0xff5e) out += String.fromCharCode(code - 0xfee0);
    else if (code === 0x3000) out += " ";
    else if (code === 0x00a0) out += " ";
    else if (code >= 65 && code <= 90) out += String.fromCharCode(code + 32);
    else out += input[i];
  }
  return out;
}

function needsSpace(prev: string, next: string): boolean {
  const a = prev[prev.length - 1];
  const b = next[0];
  if (!a || !b) return false;
  if (/\s/.test(a) || /\s/.test(b)) return false;
  if (CJK.test(a) || CJK.test(b)) return false;
  return true;
}

export type Joined = {
  text: string;
  /** 每个文本项在 text 中的 [start, end) */
  ranges: Array<[number, number]>;
};

/** 把 PDF 的文本项拼成可检索的整页文本，同时保留每项的下标区间。 */
export function joinItems(items: Array<{ str?: string; hasEOL?: boolean }>): Joined {
  let text = "";
  const ranges: Array<[number, number]> = [];
  for (const item of items) {
    const s = item.str ?? "";
    if (text.length > 0 && s.length > 0 && needsSpace(text, s)) text += " ";
    const start = text.length;
    text += s;
    ranges.push([start, text.length]);
    if (item.hasEOL && !text.endsWith("\n")) text += "\n";
  }
  return { text, ranges };
}

export type Sentence = { text: string; start: number; end: number };

/** 断句：以中文/英文句末标点为主，换行只在「像标题的短行」处作为边界。 */
export function splitSentences(text: string): Sentence[] {
  const out: Sentence[] = [];
  const n = text.length;
  let start = 0;
  let i = 0;

  const flush = (cut: number) => {
    push(start, cut);
    start = cut;
    i = cut;
  };

  while (i < n) {
    const ch = text[i];
    if (ch === "\n") {
      const len = i - start;
      const tail = text.slice(Math.max(start, i - 2), i);
      let j = i + 1;
      while (j < n && /\s/.test(text[j])) j++;
      const nextCh = text[j] ?? "";
      const startsFresh = nextCh === "" || /[A-Z0-9\u4e00-\u9fa5(（[【]/.test(nextCh);
      const cjkLine = /[\u4e00-\u9fa5]/.test(text.slice(start, i));
      // 中文行内几乎每行都有换行，不能当作句界；英文短行 + 下一行大写才当作标题/新句
      const looksLikeHeading = !cjkLine && len > 0 && len <= 42 && !/[，,、:：]$/.test(tail);
      i++;
      if (looksLikeHeading && startsFresh) flush(i);
      continue;
    }
    if ("。！？；".includes(ch)) {
      flush(i + 1);
      continue;
    }
    if (".!?".includes(ch)) {
      const next = text[i + 1];
      if (next === undefined || /\s/.test(next)) flush(i + 1);
      else if (/[A-Z"'(\[]/.test(next) && i > start + 2) flush(i + 1);
      else i++;
      continue;
    }
    i++;
  }
  if (start < n) push(start, n);

  function push(a: number, b: number) {
    let s = a;
    let e = b;
    while (s < e && /\s/.test(text[s])) s++;
    while (e > s && /\s/.test(text[e - 1])) e--;
    if (e - s < 2) return;
    // 超长句在空白处再切一刀，避免整段无法展示
    let cursor = s;
    while (e - cursor > 300) {
      let cut = cursor + 240;
      while (cut < e && !/\s/.test(text[cut])) cut++;
      if (cut >= e) break;
      out.push({ text: text.slice(cursor, cut).trim(), start: cursor, end: cut });
      cursor = cut;
    }
    out.push({ text: text.slice(cursor, e).trim(), start: cursor, end: e });
  }
  return out;
}

const STOP = new Set(
  (
    "the of and to in is are was were be been it this that these those for on with as by at from or an " +
    "which but not have has had will would can could may might should do does did such than then there " +
    "their its our your his her they we you i he she them us also into over under about more most other " +
    "some any no nor only own same so too very just both each few many much one two three four five " +
    "的 了 是 在 和 与 就 都 而 及 与 着 或 一个 我们 你们 他们 它们 这个 那个 这些 那些 之 其 为 以 于 把 被 让 使 " +
    "对 从 到 中 里 上 下 也 还 又 很 更 最 不 没 有 无 可 能 会 要 应 该 这 那 些 个 种 样 等 等等 因此 所以 但是 然而 " +
    "如果 因为 由于 通过 根据 对于 关于 其中 以及 并且 或者 不过 只是 这样 那样 什么 怎么 如何 我们 他们 可以 进行 具有"
  ).split(/\s+/)
);

let segmenter: Intl.Segmenter | null = null;
function getSegmenter(): Intl.Segmenter {
  if (!segmenter) segmenter = new Intl.Segmenter("zh-Hans", { granularity: "word" });
  return segmenter;
}

/** 中英混合分词：浏览器内置 ICU 词典，中文也能切。 */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  const seg = getSegmenter();
  for (const part of seg.segment(text)) {
    if (!part.isWordLike) continue;
    const w = part.segment.trim().toLowerCase();
    if (w.length < 2) continue;
    if (/^[\d.,%]+$/.test(w)) continue;
    if (STOP.has(w)) continue;
    out.push(w);
  }
  return out;
}

/** 保留原始大小写的分词，用于识别 GPIO / UART 这类缩写。 */
export function segmentRaw(text: string): string[] {
  const out: string[] = [];
  const seg = getSegmenter();
  for (const part of seg.segment(text)) {
    if (!part.isWordLike) continue;
    const w = part.segment.trim();
    if (w.length < 2 || w.length > 24) continue;
    if (/^[\d.,%]+$/.test(w)) continue;
    out.push(w);
  }
  return out;
}

export function isCJK(s: string): boolean {
  return CJK.test(s);
}

/** 截取命中附近的上下文，供结果列表展示。 */
export function makeSnippet(text: string, start: number, end: number, radius = 58): {
  before: string;
  hit: string;
  after: string;
} {
  const from = Math.max(0, start - radius);
  const to = Math.min(text.length, end + radius);
  let before = text.slice(from, start);
  let after = text.slice(end, to);
  before = before.replace(/\s+/g, " ");
  after = after.replace(/\s+/g, " ");
  const hit = text.slice(start, end).replace(/\s+/g, " ");
  return {
    before: (from > 0 ? "…" : "") + before,
    hit,
    after: after + (to < text.length ? "…" : ""),
  };
}
