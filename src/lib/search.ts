import type { PdfDoc } from "./doc";
import { fold } from "./text";

export type Hit = { page: number; start: number; end: number; rank: number };

function isBoundary(hay: string, start: number, end: number): boolean {
  const before = start > 0 ? hay[start - 1] : " ";
  const after = end < hay.length ? hay[end] : " ";
  const isWord = (c: string) => /[0-9a-z\u3400-\u9fff]/.test(c);
  return !isWord(before) && !isWord(after);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 在当前已索引的页面里检索。返回按相关度（词边界优先）与页码排序的命中。 */
export function searchDoc(doc: PdfDoc, query: string, limit = 400): Hit[] {
  const q = fold(query.trim());
  if (!q) return [];

  const words = q.split(/\s+/).filter(Boolean);
  const useRegex = words.length > 1;
  const re = useRegex ? new RegExp(words.map(escapeRegExp).join("\\s+"), "g") : null;

  const hits: Hit[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = doc.pages[p];
    if (!page || !page.folded) continue;
    const hay = page.folded;

    if (re) {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      let guard = 0;
      while ((m = re.exec(hay)) !== null && guard++ < 500) {
        const start = m.index;
        const end = start + m[0].length;
        hits.push({ page: p, start, end, rank: isBoundary(hay, start, end) ? 3 : 2 });
        if (m[0].length === 0) re.lastIndex++;
      }
    } else {
      let from = 0;
      let guard = 0;
      while (guard++ < 500) {
        const idx = hay.indexOf(q, from);
        if (idx < 0) break;
        const end = idx + q.length;
        hits.push({ page: p, start: idx, end, rank: isBoundary(hay, idx, end) ? 3 : 2 });
        from = idx + Math.max(1, q.length);
      }
    }
    if (hits.length >= limit * 4) break;
  }

  hits.sort((a, b) => b.rank - a.rank || a.page - b.page || a.start - b.start);
  return hits.slice(0, limit);
}
