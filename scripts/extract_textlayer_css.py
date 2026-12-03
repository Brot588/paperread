"""从 pdfjs 的 pdf_viewer.css 中抽出 textLayer 相关规则（其余 viewer 样式不要）。"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "node_modules" / "pdfjs-dist" / "web" / "pdf_viewer.css"
OUT = ROOT / "src" / "styles" / "textlayer.css"

css = SRC.read_text(encoding="utf-8")
css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)

# 去掉 @media / @supports 包装，只保留内部规则
def unwrap(text: str) -> str:
    out = []
    i = 0
    n = len(text)
    while i < n:
        brace = text.find("{", i)
        if brace < 0:
            out.append(text[i:])
            break
        head = text[i:brace].strip()
        if head.startswith("@media") or head.startswith("@supports"):
            # 找到匹配的右括号
            depth = 0
            j = brace
            while j < n:
                if text[j] == "{":
                    depth += 1
                elif text[j] == "}":
                    depth -= 1
                    if depth == 0:
                        break
                j += 1
            out.append(unwrap(text[brace + 1 : j]))
            i = j + 1
        else:
            out.append(text[i : brace + 1])
            i = brace + 1
    return "".join(out)

flat = unwrap(css)

# 重新按顶层规则切分，筛选选择器里含 textLayer / highlight 的
rules = []
i = 0
n = len(flat)
while i < n:
    brace = flat.find("{", i)
    if brace < 0:
        break
    selector = flat[i:brace].strip()
    depth = 0
    j = brace
    while j < n:
        if flat[j] == "{":
            depth += 1
        elif flat[j] == "}":
            depth -= 1
            if depth == 0:
                break
        j += 1
    body = flat[brace + 1 : j]
    if selector and ("textLayer" in selector or "highlight" in selector):
        rules.append(f"{selector}{{{body.strip()}}}")
    i = j + 1

header = "/* 自动提取自 pdfjs-dist/web/pdf_viewer.css，仅保留文本层相关规则 */\n"
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(header + "\n".join(rules) + "\n", encoding="utf-8")
print(f"rules: {len(rules)} -> {OUT} ({OUT.stat().st_size} bytes)")
