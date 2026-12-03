import type { PdfDoc } from "./doc";
import { segmentRaw, splitSentences } from "./text";

export type HeadingEntry = { title: string; page: number; level: number };
export type TermEntry = { term: string; key: string; count: number; pages: number; score: number };
export type GlossaryEntry = { term: string; expansion: string; page: number };
export type CaptionEntry = { kind: string; label: string; title: string; page: number };
export type DefinitionEntry = { concept: string; text: string; page: number };
export type Section = { title: string; page: number; points: string[] };

export type Analysis = {
  headings: HeadingEntry[];
  terms: TermEntry[];
  glossary: GlossaryEntry[];
  captions: CaptionEntry[];
  definitions: DefinitionEntry[];
  sections: Section[];
  bodySize: number;
  textChars: number;
  contentKind: "text" | "thin";
};

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[idx];
}

/** 用「字符数加权的中位字号」估计正文字号，再把明显更大的行认作标题。 */
export function detectHeadings(doc: PdfDoc): { headings: HeadingEntry[]; bodySize: number } {
  const sizeWeight = new Map<number, number>();
  for (let p = 1; p <= doc.numPages; p++) {
    const page = doc.pages[p];
    if (!page) continue;
    for (const line of page.lines) {
      const key = Math.round(line.size * 2) / 2;
      sizeWeight.set(key, (sizeWeight.get(key) ?? 0) + line.text.length);
    }
  }
  if (sizeWeight.size === 0) return { headings: [], bodySize: 0 };

  const expanded: number[] = [];
  for (const [size, weight] of sizeWeight) {
    const copies = Math.min(400, Math.max(1, Math.round(weight / 50)));
    for (let i = 0; i < copies; i++) expanded.push(size);
  }
  const bodySize = percentile(expanded, 0.5);

  const candidates: Array<{ title: string; page: number; size: number }> = [];
  const threshold = bodySize * 1.16;
  for (let p = 1; p <= doc.numPages; p++) {
    const page = doc.pages[p];
    if (!page) continue;
    for (const line of page.lines) {
      const text = line.text.trim();
      if (line.size < threshold) continue;
      if (text.length < 2 || text.length > 90) continue;
      if (/^[\d\s.\-—–·、()]+$/.test(text)) continue;
      if (/^第?\s*\d+\s*[页頁]$/.test(text)) continue;
      candidates.push({ title: text, page: p, size: line.size });
    }
  }

  const sizes = Array.from(new Set(candidates.map((c) => Math.round(c.size * 2) / 2))).sort((a, b) => b - a);
  const levelOf = new Map<number, number>();
  sizes.slice(0, 3).forEach((s, i) => levelOf.set(s, i + 1));

  const headings: HeadingEntry[] = [];
  let lastKey = "";
  for (const c of candidates) {
    const level = levelOf.get(Math.round(c.size * 2) / 2) ?? 3;
    const key = `${c.title}|${c.page}`;
    if (key === lastKey) continue;
    lastKey = key;
    headings.push({ title: c.title, page: c.page, level });
  }
  return { headings: headings.slice(0, 600), bodySize };
}

/* ---------------- 关键术语 ---------------- */

const UNIT_STOP =
  /^(mhz|ghz|khz|hz|kb|mb|gb|tb|ms|us|μs|ns|mm|cm|km|ma|mv|ua|w|kw|a|v|bps|kbps|mbps|gbps|dbm|db|℃|°c|vdd|vss|gnd|nc|na|max|min|typ|typ\.|rev|ver|www|http|https|com|cn|pdf|page)$/i;

const CN_STOP = new Set([
  "支持", "使用", "提供", "实现", "包括", "可以", "需要", "通过", "如下", "所示",
  "进行", "具有", "以及", "相关", "功能", "一个", "如果", "例如", "同时", "不同",
  "以下", "其中", "主要", "用于", "能够", "不能", "必须", "这里", "我们", "本章",
  "本节", "说明", "注意", "参考", "默认", "一般", "通常", "可能", "每个", "所有",
  "以及", "或者", "并且", "因此", "由于", "根据", "对于", "关于", "其中", "以上",
  "以下", "如图", "如表", "详见", "见第", "第章", "如上", "如下", "即可", "此时",
  "该", "其", "此", "本", "各", "每", "该值", "上述", "下面", "上面", "内容", "情况",
  "发送", "接收", "读取", "写入", "设置", "配置", "使能", "禁用", "触发", "清除",
  "等待", "保持", "产生", "返回", "调用", "访问", "选择", "确认", "检查", "检测",
  "完成", "开始", "结束", "处理", "计算", "操作", "输入", "输出", "工作", "运行",
]);

const GENERIC_CN = new Set([
  "数据", "中断", "模式", "地址", "通道", "寄存器", "功能", "系统", "设备", "信息",
  "参数", "状态", "控制", "配置", "操作", "方法", "过程", "结果", "时间", "位置",
  "范围", "类型", "名称", "编号", "顺序", "步骤", "要求", "规则", "条件", "情况",
  "环境", "平台", "工具", "程序", "代码", "函数", "模块", "组件", "单元", "结构",
  "接口", "协议", "标准", "版本", "文件", "目录", "页面", "内容", "说明", "示例",
  "表格", "章节", "部分", "数量", "长度", "宽度", "高度", "速度", "频率", "温度", "设计",
]);

const CN_GENERIC_HEAD = /^(支持|使用|提供|实现|包括|可以|需要|通过|进行|具有|用于|能够|必须|注意|说明|参考|默认|一般|通常|可能|每个|所有|如图|如表|详见)/;

function isAcronym(raw: string): boolean {
  return /^[A-Z][A-Z0-9-]{1,9}$/.test(raw);
}

/** 全小写的短拉丁词基本是变量名（x、qx、as），不当作术语 */
const SHORT_LOWER = /^[a-z]{1,3}$/;

export function extractTerms(doc: PdfDoc): TermEntry[] {
  type Stat = { display: string; count: number; pages: Set<number>; acronym: boolean };
  const stats = new Map<string, Stat>();

  for (let p = 1; p <= doc.numPages; p++) {
    const page = doc.pages[p];
    if (!page || !page.text) continue;
    for (const raw of segmentRaw(page.text)) {
      if (UNIT_STOP.test(raw)) continue;
      if (CN_STOP.has(raw)) continue;
      if (CN_GENERIC_HEAD.test(raw)) continue;
      if (SHORT_LOWER.test(raw)) continue;
      const key = raw.toLowerCase();
      let stat = stats.get(key);
      if (!stat) {
        stat = { display: raw, count: 0, pages: new Set(), acronym: isAcronym(raw) };
        stats.set(key, stat);
      }
      stat.count++;
      stat.pages.add(p);
      // 展示时优先用全大写形式（GPIO 而非 Gpio）
      if (isAcronym(raw) && !isAcronym(stat.display)) stat.display = raw;
    }
  }

  const total = Math.max(1, doc.numPages);
  const out: TermEntry[] = [];
  for (const [key, stat] of stats) {
    const df = stat.pages.size;
    if (stat.count < 4) continue;
    if (df < Math.max(2, Math.round(total * 0.03))) continue;
    // 出现在太多页的通常是口水词
    const coverage = df / total;
    if (coverage > 0.75) continue;
    if (stat.display.length < 2) continue;

    const idf = Math.log(1 + total / df);
    const acronymBoost = stat.acronym ? 2.2 : 1;
    const lengthPenalty = stat.display.length > 16 ? 0.7 : 1;
    // “寄存器”“数据”这类词到处都是，压低但不完全丢掉
    const genericPenalty = GENERIC_CN.has(stat.display) ? 0.3 : 1;
    out.push({
      term: stat.display,
      key,
      count: stat.count,
      pages: df,
      score: stat.count * idf * acronymBoost * lengthPenalty * genericPenalty,
    });
  }
  out.sort((a, b) => b.score - a.score);

  const kept: TermEntry[] = [];
  for (const entry of out) {
    const covered = kept.some(
      (k) => k.key.length > entry.key.length && k.key.includes(entry.key) && k.count >= entry.count * 0.6,
    );
    if (!covered) kept.push(entry);
    if (kept.length >= 60) break;
  }
  return kept;
}

/* ---------------- 缩写对照 ---------------- */

const CN_EN = /([\u4e00-\u9fa5][\u4e00-\u9fa5A-Za-z0-9\s·\-]{0,18})[（(]\s*([A-Za-z][A-Za-z0-9\-]{1,20})\s*[）)]/g;
const EN_CN = /([A-Za-z][A-Za-z0-9\-]{1,20})\s*[（(]\s*([\u4e00-\u9fa5][\u4e00-\u9fa5A-Za-z0-9\s·\-]{0,22})\s*[）)]/g;
const FULL_NAME = /([A-Z]{2,8})\s*(?:，|,|：|:)?\s*(?:全称为|全称是)\s*([\u4e00-\u9fa5A-Za-z][\u4e00-\u9fa5A-Za-z0-9\s\-]{1,30})/g;

const HAS_CJK = /[\u4e00-\u9fa5]/;
const LATIN_ID = /^[A-Za-z][A-Za-z0-9-]{1,14}$/;
const BAD_HEAD =
  /^(支持|使用|提供|实现|包括|可以|需要|通过|进行|具有|用于|能够|必须|注意|说明|参考|默认|一般|通常|可能|每个|所有|此时|其中|具体|上述|以下|如图|如表|详见|见第)/;
const BAD_TAIL = /(说明|参数|数值|如下|所示|表格|章节)$/;

function cleanConcept(s: string): string {
  return s
    .replace(/[\s·]+/g, " ")
    .replace(/^[\s，,、。；:：]+|[\s，,、。；:：]+$/g, "")
    .replace(/^(以及|和|或|与|及|其中|其|即)+/, "")
    .trim();
}

function isAbbrev(s: string): boolean {
  if (!LATIN_ID.test(s)) return false;
  if (UNIT_STOP.test(s)) return false;
  if (/^[a-z]+$/.test(s)) return false; // 全小写通常是普通单词
  return true;
}

function looksLikeName(s: string): boolean {
  if (s.length < 2 || s.length > 10) return false;
  if (!HAS_CJK.test(s)) return false;
  if (/\d/.test(s)) return false;
  if (/[\s]/.test(s)) return false;
  if (/[的了是在和或及等]/ .test(s)) return false;
  if (BAD_HEAD.test(s) || BAD_TAIL.test(s)) return false;
  if (/(支持|仅|可以|需要|表示|以下|如下|采用|已|将|进行|使用)/.test(s)) return false;
  if (/^(如|若|当|在|由|使|将|把|对|为|从|以)/.test(s)) return false;
  if (/^[（(]/.test(s)) return false;
  return true;
}

export function extractGlossary(doc: PdfDoc, limit = 40): GlossaryEntry[] {
  const index = new Map<string, number>();
  const out: GlossaryEntry[] = [];

  const consider = (a: string, b: string, page: number) => {
    const left = cleanConcept(a);
    const right = cleanConcept(b);
    let term = "";
    let expansion = "";
    if (isAbbrev(left) && looksLikeName(right)) {
      term = left;
      expansion = right;
    } else if (isAbbrev(right) && looksLikeName(left)) {
      term = right;
      expansion = left;
    } else {
      return;
    }
    if (term.length < 2 || term.length > 12) return;

    const key = term.toLowerCase();
    const existing = index.get(key);
    if (existing === undefined) {
      index.set(key, out.length);
      out.push({ term, expansion, page });
    } else {
      // 同一缩写有多个中文叫法时，保留最短（通常是正式全称）
      const prev = out[existing];
      if (expansion.length < prev.expansion.length) out[existing] = { term, expansion, page: prev.page };
    }
  };

  for (let p = 1; p <= doc.numPages && out.length < limit * 3; p++) {
    const page = doc.pages[p];
    if (!page || !page.text) continue;
    const text = page.text;

    CN_EN.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = CN_EN.exec(text)) !== null) consider(m[1], m[2], p);

    EN_CN.lastIndex = 0;
    while ((m = EN_CN.exec(text)) !== null) consider(m[1], m[2], p);

    FULL_NAME.lastIndex = 0;
    while ((m = FULL_NAME.exec(text)) !== null) consider(m[1], m[2], p);
  }
  return out.slice(0, limit);
}

/* ---------------- 图表索引 ---------------- */

const CAPTION = /^(表|图|Table|Figure)\s*([0-9]+(?:[-–.][0-9]+)*)\s*[:：]?\s*(.*)$/;

export function extractCaptions(doc: PdfDoc, limit = 240): CaptionEntry[] {
  const seen = new Set<string>();
  const out: CaptionEntry[] = [];
  for (let p = 1; p <= doc.numPages && out.length < limit; p++) {
    const page = doc.pages[p];
    if (!page) continue;
    for (const line of page.lines) {
      const text = line.text.trim();
      if (text.length < 4 || text.length > 90) continue;
      const m = CAPTION.exec(text);
      if (!m) continue;
      const kind = m[1];
      const label = `${kind} ${m[2]}`;
      const title = (m[3] ?? "").replace(/^[\s.．·、:：—-]+/, "").trim();
      if (title.length < 2 || title.length > 44) continue;
      // 正文里“如表 x 所示…”“表 x 列出了…”不是图表标题
      if (/[。；;]/.test(title)) continue;
      if (/^(介绍|列出|说明|描述|展示|给出|表示|定义|总结|汇总)/.test(title)) continue;
      if (/(中可以|可在|中找|本章|详见|如下|所示)/.test(title)) continue;
      const key = `${label}|${p}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ kind, label, title, page: p });
    }
  }
  return out;
}

/* ---------------- 定义句 ---------------- */

const DEF_PATTERNS: RegExp[] = [
  /^([^，。；;:：\s]{2,10})[，,]?\s*(?:是指|指的是|定义为|被定义为|通常指|一般指|是一种|是一个)/,
  /^([A-Za-z][A-Za-z-]{1,30}?)\s+(?:is defined as|refers to|means)\b/i,
];

export function extractDefinitions(doc: PdfDoc, limit = 20): DefinitionEntry[] {
  const out: DefinitionEntry[] = [];
  const seen = new Set<string>();
  for (let p = 1; p <= doc.numPages; p++) {
    const page = doc.pages[p];
    if (!page || !page.text) continue;
    for (const sentence of splitSentences(page.text)) {
      const text = sentence.text.trim();
      if (text.length < 20 || text.length > 140) continue;
      if (/^[•·\-–—\d]/.test(text)) continue;
      const digits = (text.match(/\d/g) ?? []).length;
      if (digits / text.length > 0.18) continue;
      for (const pattern of DEF_PATTERNS) {
        const m = pattern.exec(text);
        if (!m) continue;
        const concept = cleanConcept(m[1] ?? "");
        // 概念应当是简短的名词短语，不能是纯英文标识符或带数字的寄存器名
        if (concept.length < 2 || concept.length > 10) break;
        if (/[\d_\s]/.test(concept)) break;
        if (/^[A-Za-z\s]+$/.test(concept)) break;
        if (/^(如果|所谓|这种|其他|下列|如下|因此|但是|由于|其中|当|若|所谓)/.test(concept)) break;
        if (/such as|例如|等等|之类/i.test(concept)) break;
        if ((concept.match(/\s+/g)?.length ?? 0) > 2) break;
        const key = concept.toLowerCase();
        if (seen.has(key)) break;
        seen.add(key);
        out.push({ concept, text: text.length > 160 ? `${text.slice(0, 160)}…` : text, page: p });
        break;
      }
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/* ---------------- 章节要点 ---------------- */

export function extractSections(doc: PdfDoc, headings: HeadingEntry[], terms: TermEntry[]): Section[] {
  const weights = new Map<string, number>();
  for (const t of terms) weights.set(t.key, t.score);

  type Sent = { text: string; page: number; score: number };
  const all: Sent[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = doc.pages[p];
    if (!page || !page.text) continue;
    for (const s of splitSentences(page.text)) {
      const text = s.text.trim();
      if (text.length < 25 || text.length > 200) continue;
      if (/^(图|表|Figure|Table)\s*\d/.test(text)) continue;
      const digits = (text.match(/\d/g) ?? []).length;
      if (digits / text.length > 0.35) continue;
      const words = segmentRaw(text);
      if (words.length < 4) continue;
      let score = 0;
      const seen = new Set<string>();
      for (const w of words) {
        const key = w.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        score += weights.get(key) ?? 0;
      }
      score = score / Math.sqrt(words.length + 4);
      if (score > 0) all.push({ text, page: p, score });
    }
  }

  const chapters =
    headings.filter((h) => h.level === 1).length >= 2
      ? headings.filter((h) => h.level === 1)
      : headings.slice(0, 12);
  const anchors = chapters.length > 0 ? chapters : [{ title: "全文要点", page: 1, level: 1 }];

  const sections: Section[] = [];
  for (let i = 0; i < anchors.length && sections.length < 14; i++) {
    const start = anchors[i].page;
    const end = i + 1 < anchors.length ? anchors[i + 1].page - 1 : doc.numPages;
    const pool = all.filter((s) => s.page >= start && s.page <= end).sort((a, b) => b.score - a.score);
    const points: string[] = [];
    for (const cand of pool) {
      if (points.length >= 3) break;
      const normalized = cand.text.replace(/\s+/g, "");
      if (points.some((p) => p.replace(/\s+/g, "").slice(0, 12) === normalized.slice(0, 12))) continue;
      points.push(cand.text);
    }
    if (points.length === 0) continue;
    sections.push({ title: anchors[i].title, page: start, points });
  }
  return sections;
}

export function analyze(doc: PdfDoc): Analysis {
  let textChars = 0;
  for (let p = 1; p <= doc.numPages; p++) {
    const page = doc.pages[p];
    if (page) textChars += page.text.length;
  }

  const { headings, bodySize } = detectHeadings(doc);
  const terms = extractTerms(doc);
  const glossary = extractGlossary(doc);
  const captions = extractCaptions(doc);
  const definitions = extractDefinitions(doc);
  const sections = extractSections(doc, headings, terms);

  return {
    headings,
    terms,
    glossary,
    captions,
    definitions,
    sections,
    bodySize,
    textChars,
    contentKind: textChars < 800 ? "thin" : "text",
  };
}
