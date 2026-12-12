import sys
from docx import Document

src, out = sys.argv[1], sys.argv[2]
doc = Document(src)
lines = []
lines.append(f"=== paragraphs: {len(doc.paragraphs)} | tables: {len(doc.tables)} ===")
for i, p in enumerate(doc.paragraphs):
    t = p.text.strip()
    if t:
        lines.append(f"[{i}] {t}")
for ti, table in enumerate(doc.tables):
    lines.append(f"--- table {ti} ({len(table.rows)}x{len(table.columns)}) ---")
    for row in table.rows:
        cells = [c.text.strip().replace("\n", " / ") for c in row.cells]
        lines.append(" | ".join(cells))
with open(out, "w", encoding="utf-8") as f:
    f.write("\n".join(lines))
print(f"wrote {out} ({len(lines)} lines)")
