#!/usr/bin/env python3
"""Build docs/PROPOSAL.pdf from docs/PROPOSAL.md (cover page + styled body).

Usage:  python3 docs/build_proposal.py
Needs:  pip install markdown weasyprint
"""
import os, re, markdown
from weasyprint import HTML

DOCS = os.path.dirname(os.path.abspath(__file__))
md = open(os.path.join(DOCS, "PROPOSAL.md"), encoding="utf-8").read()
# drop the metadata table and title: the cover page carries them
body_md = md.split("## 1. Problem statement", 1)[1]
body_md = "## 1. Problem statement" + body_md
body = markdown.markdown(body_md, extensions=["tables", "fenced_code"])
body = re.sub(r'<p><img alt="([^"]*)" src="([^"]+)"\s*/?></p>',
              r'<figure><img src="\2"/><figcaption>\1</figcaption></figure>', body)

AUTHORS = ["Mohamed Ibrahim Elhadad", "Mohamed Mahmoud Elfiky", "Omar Abdelhamid Aboafsa",
           "Malak Ahmed Awad", "Menna Nour Eldemerdash", "Gehad Montaser Hamoda"]
rows = "".join(
    f"<tr><td><b>{i+1:02d}</b> {AUTHORS[i]}</td><td><b>{i+4:02d}</b> {AUTHORS[i+3]}</td></tr>" for i in range(3))

CSS = """
@page { size: A4; margin: 20mm 17mm 20mm 17mm;
  @bottom-left { content: 'Doxx Yourself First, Project Proposal'; font-size: 8pt; color: #777; }
  @bottom-right { content: counter(page); font-size: 8pt; color: #777; } }
@page cover { margin: 0; @bottom-left { content: none; } @bottom-right { content: none; } }
body { font-family: 'DejaVu Sans', Arial, sans-serif; font-size: 9.6pt; line-height: 1.5; color: #1b2330; }
h2 { font-size: 15pt; color: #0b3d2e; border-bottom: 2px solid #19c37d; padding-bottom: 3px; margin-top: 22px; }
h3 { font-size: 11.5pt; color: #0b3d2e; }
table { border-collapse: collapse; width: 100%; margin: 8px 0 12px; font-size: 8.6pt; page-break-inside: auto; }
tr { page-break-inside: avoid; }
th { background: #0b3d2e; color: #fff; text-align: left; padding: 5px 6px; }
td { border: 1px solid #d5dbe3; padding: 4px 6px; vertical-align: top; }
tr:nth-child(even) td { background: #f5f8fa; }
code { font-family: 'DejaVu Sans Mono', monospace; font-size: 8.3pt; background: #eef2f5; padding: 0 2px; }
figure { margin: 10px 0; text-align: center; page-break-inside: avoid; }
figure img { max-width: 100%; max-height: 105mm; border: 1px solid #d5dbe3; }
figcaption { font-size: 8pt; color: #666; margin-top: 3px; }
.cover { page: cover; height: 297mm; background: #0d1117; color: #e6edf3; padding: 45mm 22mm 0 22mm; box-sizing: border-box; page-break-after: always; }
.cover .kicker { color: #3dff8c; font-size: 10pt; letter-spacing: 2px; }
.cover h1 { font-size: 34pt; margin: 8px 0 4px; color: #fff; }
.cover .sub { font-size: 13pt; color: #9fb3c8; margin-bottom: 8px; }
.cover .rule { width: 60mm; height: 3px; background: #3dff8c; margin: 14px 0 18px; }
.cover .lbl { font-size: 8.5pt; letter-spacing: 2px; color: #3dff8c; margin: 14px 0 6px; }
.cover table.au { width: 100%; font-size: 10.5pt; margin: 0; }
.cover table.au td, .cover table.au tr:nth-child(n) td { border: none; background: transparent !important; color: #e6edf3; padding: 3px 0; }
.cover .prof { font-size: 12pt; color: #fff; }
.cover .info { position: absolute; bottom: 22mm; left: 22mm; font-size: 9pt; color: #9fb3c8; line-height: 1.7; }
"""
cover = f"""<div class="cover">
<div class="kicker">NETWORK &amp; CLOUD SECURITY, FINAL PROJECT</div>
<h1>Doxx Yourself First</h1>
<div class="sub">Project Proposal: see what a stalker sees before you post</div>
<div class="rule"></div>
<div class="lbl">AUTHORS</div>
<table class="au">{rows}</table>
<div class="lbl">SUPERVISED BY</div>
<div class="prof">Prof. Youssif Ekramy</div>
<div class="info">Faculty of Artificial Intelligence, Menofia University<br/>
Platform: Amazon Web Services, us-east-1<br/>Date: December 2026<br/>Repository: github.com/mohamed-ibrahim09/doxx-yourself-first</div>
</div>"""
doc = f"<html><head><meta charset='utf-8'><style>{CSS}</style></head><body>{cover}{body}</body></html>"
out = os.path.join(DOCS, "PROPOSAL.pdf")
HTML(string=doc, base_url=DOCS + "/").write_pdf(out)
print("wrote", out)
