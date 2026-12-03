"""生成一个用于自测的多页英文 PDF（无外部依赖），内容围绕「复利 / 阅读方法」。"""

W, H = 595, 842
MARGIN = 64
LEAD = 18.0

PAGES = [
    ("The Quiet Art of Reading", [
        ("h1", "The Quiet Art of Reading"),
        ("gap", 18),
        ("body", "A short guide to reading slowly, searching quickly, and keeping"),
        ("body", "the useful parts of a document close at hand."),
        ("gap", 26),
        ("h2", "Contents"),
        ("li", "1. Compound Interest and Long Horizons"),
        ("li", "2. Structure Before Summary"),
        ("li", "3. Terms Worth Keeping"),
        ("li", "4. Notes on Attention"),
        ("li", "5. Closing Remarks"),
    ]),
    ("1. Compound Interest and Long Horizons", [
        ("h1", "1. Compound Interest"),
        ("body", "Compound interest is defined as interest calculated on both the"),
        ("body", "initial principal and the accumulated interest of previous periods."),
        ("body", "Simple interest, by contrast, is charged only on the principal."),
        ("gap", 12),
        ("body", "The future value of a compound investment is given by"),
        ("quote", "FV = PV x (1 + r)^n"),
        ("body", "where PV is the present value, r is the interest rate per period,"),
        ("body", "and n is the number of periods. Because the exponent grows with"),
        ("body", "time, the difference between simple and compound interest widens"),
        ("body", "geometrically rather than linearly."),
        ("gap", 12),
        ("body", "Present value is the current worth of a future sum of money,"),
        ("body", "given a specified rate of return. The discount rate represents the"),
        ("body", "rate used to convert future cash flows into present value."),
        ("gap", 12),
        ("body", "An annuity refers to a series of equal payments made at regular"),
        ("body", "intervals. The effective annual rate is defined as the rate that"),
        ("body", "accounts for compounding within the year."),
    ]),
    ("2. Structure Before Summary", [
        ("h1", "2. Structure Before Summary"),
        ("body", "Most documents announce their own shape. Headings, numbering,"),
        ("body", "and font size are signals that a reader can exploit before"),
        ("body", "reading a single paragraph."),
        ("gap", 10),
        ("h2", "2.1 Headings as a Skeleton"),
        ("body", "A heading is a compression of the section beneath it. When the"),
        ("body", "typography is consistent, a list of headings is already a"),
        ("body", "summary at the coarsest granularity."),
        ("gap", 10),
        ("h2", "2.2 Sentences That Define"),
        ("body", "Definitions tend to be marked. Phrases such as is defined as,"),
        ("body", "refers to, and means signal a concept being introduced."),
        ("body", "Extracting those sentences yields a glossary that was never"),
        ("body", "written as one."),
        ("gap", 10),
        ("h2", "2.3 The Limits of Extraction"),
        ("body", "Extractive methods can point at the right sentence. They cannot"),
        ("body", "rephrase it. A sentence that begins with the word this depends"),
        ("body", "on the sentence before it, and a clipped list of such lines"),
        ("body", "reads as fragments rather than explanation."),
    ]),
    ("3. Terms Worth Keeping", [
        ("h1", "3. Terms Worth Keeping"),
        ("body", "A glossary is a working surface rather than a reference. The"),
        ("body", "terms worth keeping are the ones that recur across sections and"),
        ("body", "carry weight in the argument."),
        ("gap", 10),
        ("body", "Term frequency alone is a poor guide. A word repeated in every"),
        ("body", "paragraph is often structural noise. Weighting by how unevenly a"),
        ("body", "term is distributed across sections separates the local signal"),
        ("body", "from the global background."),
        ("gap", 10),
        ("body", "Annotations are notes attached to a location rather than to a"),
        ("body", "document. They age better than summaries because they stay"),
        ("body", "anchored to the text that provoked them."),
    ]),
    ("4. Notes on Attention", [
        ("h1", "4. Notes on Attention"),
        ("body", "Reading tools fail when they compete with the page. A reader"),
        ("body", "should feel that the document is in front and the software is"),
        ("body", "behind it, holding the edges."),
        ("gap", 10),
        ("body", "Contrast matters more than color. Warm paper reduces the glare"),
        ("body", "of a white screen without turning the page into a costume."),
        ("gap", 10),
        ("body", "Search is an interruption. The result list should be scannable"),
        ("body", "in a glance, and jumping to a hit should cost one click and"),
        ("body", "return the reader to the same place on the way back."),
    ]),
    ("5. Closing Remarks", [
        ("h1", "5. Closing Remarks"),
        ("body", "The tools that survive are the ones that disappear. A reader"),
        ("body", "that remembers your page, finds a phrase, and keeps a short list"),
        ("body", "of what mattered is enough."),
        ("gap", 10),
        ("body", "Everything else is optional, and should stay optional."),
    ]),
]

def esc(s):
    return s.replace("\\", r"\\").replace("(", r"\(").replace(")", r"\)")

def content_stream(blocks):
    out = []
    y = H - MARGIN
    for kind, text in blocks:
        if kind == "gap":
            y -= text
            continue
        if kind == "h1":
            size, font, gap, lead = 22, "F2", 26, 27
        elif kind == "h2":
            size, font, gap, lead = 14, "F2", 20, 20
        elif kind == "quote":
            size, font, gap, lead = 12, "F3", 14, 16
        elif kind == "li":
            size, font, gap, lead = 11, "F1", 8, 16
        else:
            size, font, gap, lead = 11, "F1", 6, 16
        y -= lead
        if y < MARGIN:
            break
        out.append(f"BT /{font} {size} Tf 1 0 0 1 {MARGIN} {y:.1f} Tm ({esc(text)}) Tj ET")
        y -= gap
    return "\n".join(out)

objs = []
# 1: Catalog, 2: Pages, 3: F1, 4: F2, 5: F3, then page/content pairs
page_ids = []
num_pages = len(PAGES)
first_page = 6
for idx in range(num_pages):
    page_ids.append(first_page + idx * 2)

objs.append("<< /Type /Catalog /Pages 2 0 R >>")
kids = " ".join(f"{pid} 0 R" for pid in page_ids)
objs.append(f"<< /Type /Pages /Count {num_pages} /Kids [{kids}] >>")
objs.append("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
objs.append("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>")
objs.append("<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>")

for idx, (title, blocks) in enumerate(PAGES):
    pid = page_ids[idx]
    content_id = pid + 1
    stream = content_stream(blocks)
    objs.append(
        f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {W} {H}] "
        f"/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> "
        f"/Contents {content_id} 0 R >>"
    )
    data = stream.encode("latin-1")
    objs.append(f"<< /Length {len(data)} >>\nstream\n{stream}\nendstream")

buf = bytearray(b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")
offsets = []
for i, obj in enumerate(objs, start=1):
    offsets.append(len(buf))
    buf += f"{i} 0 obj\n{obj}\nendobj\n".encode("latin-1")

xref_at = len(buf)
buf += f"xref\n0 {len(objs)+1}\n".encode()
buf += b"0000000000 65535 f \n"
for off in offsets:
    buf += f"{off:010d} 00000 n \n".encode()
buf += (
    f"trailer\n<< /Size {len(objs)+1} /Root 1 0 R /Info << /Title ({esc(PAGES[0][0])}) "
    f"/Producer (PaperRead sample) >> >>\nstartxref\n{xref_at}\n%%EOF\n"
).encode("latin-1")

out = __import__("pathlib").Path(__file__).resolve().parents[1] / "public" / "sample.pdf"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_bytes(bytes(buf))
print(f"sample pdf: {len(buf)} bytes, {num_pages} pages")
