#!/usr/bin/env python3
"""Build docs/REPORT.pdf — the Doxx Yourself First project report.

Compiles PROPOSAL, ARCHITECTURE, SECURITY_TESTS, DEPLOYMENT and DEMO_SCRIPT into one PDF with a
cover page and a table of contents, and embeds every image that exists in docs/images at build time:
  * diagrams referenced from the Markdown (architecture.png, data-flow.png, iam-permissions.png)
  * test evidence: for each `<!-- shot:test-XX -->` marker in SECURITY_TESTS.md, all files
    images/test-XX.png, images/test-XX-*.png, images/test-XXa.png ... (sorted) are embedded in place;
    if none exist, a "screenshot pending" note is printed instead
  * application screenshots: every images/live-*.png and images/ui-*.png (known ones in a logical order,
    unknown ones appended)

Usage:   python3 docs/build_report.py            (from anywhere)
Needs:   pip install markdown weasyprint   (falls back to a message if missing)
"""
import datetime
import glob
import html
import os
import re
import sys

DOCS = os.path.dirname(os.path.abspath(__file__))
IMG = os.path.join(DOCS, "images")
OUT = os.path.join(DOCS, "REPORT.pdf")

try:
    import markdown
    from weasyprint import HTML
except ImportError:
    sys.exit("Missing dependencies: pip install markdown weasyprint --break-system-packages")

TITLE = "Doxx Yourself First"
SUBTITLE = "See what a stalker sees before you post"
AUTHOR = "Mohamed Elhadad"
COURSE = "Network & Cloud Security — Final Project Report"
INSTITUTION = "Faculty of Artificial Intelligence, Menofia University"
DATE = "December 2026"

CHAPTERS = [
    ("PROPOSAL.md", "Project Proposal"),
    ("ARCHITECTURE.md", "Architecture & Design"),
    ("SECURITY_TESTS.md", "Security Tests"),
    ("@UI", "Application Walkthrough"),
    ("DEPLOYMENT.md", "Deployment, Verification & Teardown"),
    ("DEMO_SCRIPT.md", "Demo Video Script"),
    ("@CHECKLIST", "Requirements Traceability"),
    ("@EVIDENCE", "Appendix — Raw Verification Evidence"),
]

UI_ORDER = [
    ("ui-landing.png", "Landing page served through CloudFront (earlier deployed build; landing is unchanged in structure)"),
    ("ui-signup.png", "Sign-up with the Amplify Authenticator (Cognito password policy)"),
    ("ui-signin.png", "Sign-in (SRP; optional TOTP MFA)"),
    ("ui-v6-intake-empty.png", "DEMO BUILD, synthetic photo (not a real person). Calm scan page: one photo slot, share-context chips and the keep-on-device switch"),
    ("ui-v6-intake-preview.png", "DEMO BUILD, synthetic photo (not a real person). Case intake with a photo, the chip 'Public social' selected and the on-device 'Before you scan' preview (GPS embedded, device, hidden tags). The browser read the EXIF locally; nothing is uploaded until Start scan"),
    ("ui-v6-scan-run.png", "DEMO BUILD, synthetic photo (not a real person). Scan run view after Start scan: the photo goes to S3 and the analysis stages run"),
    ("ui-v6-dossier-verdict.png", "DEMO BUILD, synthetic photo (not a real person). Case file: verdict card (risk gauge, analyst brief, audience, counts), evidence boxes on the photo and the tabs Findings / Fix it / Location and details / Ask the analyst"),
    ("ui-v6-fixit-terminal.png", "DEMO BUILD, synthetic photo (not a real person). Fix it terminal: items done by the app are pre-ticked, the user ticks the rest; 'Safe to post?' stays NO until every item is ticked. Ticks are stored in this browser only"),
    ("ui-v6-recheck-box.png", "DEMO BUILD. 'Re-check the safe copy': a second real scan of the blurred copy; the panel says it does not guarantee safety"),
    ("ui-v6-recheck-result.png", "DEMO BUILD, synthetic photo (not a real person). Result of a re-check: the verdict card shows 'Re-check of DYF-A3F9C2D1: 87 to 12 (down 75)'. This is a second scan, not a safety guarantee"),
    ("ui-v6-retention.png", "DEMO BUILD. 'What we keep and delete': original about 1 day, safe copy about 7 days, safe link 10 minutes, analyst sees only the blurred copy; the case record stays and there is no delete button yet"),
    ("ui-v6-ask-analyst.png", "DEMO BUILD, synthetic photo (not a real person). Ask the analyst: terminal-style panel with a question and answer and the remaining-question counter (maximum 8 per case). Answers in the demo build are canned; the real endpoint is covered by automated tests"),
    ("ui-v6-history.png", "DEMO BUILD, synthetic photos (not real people). Case files: each card shows the analyst brief and the audience tag; a user sees only their own cases"),
    ("ui-admin.png", "Admin Command Center (group ADMIN): aggregate statistics only (earlier deployed build)"),
    ("ui-access-denied.png", "Normal user opening the Command Center: HTTP 403 ACCESS DENIED (earlier deployed build)"),
    ("ui-landing-mobile.png", "Mobile layout: landing (earlier deployed build)"),
    ("ui-v6-mobile-dossier.png", "Mobile layout: case file (demo build, synthetic photo)"),
]
LIVE_ORDER = [
    ("live-landing.png", "LIVE deployment: landing page served by CloudFront (https://d1pzzz1nzvwafv.cloudfront.net)"),
    ("live-signin.png", "LIVE deployment: Cognito sign-in through the Amplify Authenticator"),
    ("live-signin-rejected.png", "LIVE deployment: sign-in with a non-existent account returns the generic "
     "\"Incorrect username or password\" (PreventUserExistenceErrors: no account enumeration)"),
]
UI_SKIP = {"ui-dossier-mobile-full.png", "ui-landing-full.png", "ui-admin-full.png",  # duplicates of shorter shots
           # stale screens from earlier releases (kept in docs/images, not shown: the flow was redesigned in r8-r14)
           "ui-upload.png", "ui-scanning.png", "ui-dossier.png", "ui-dossier-full.png", "ui-dossier-safe-share.png",
           "ui-burn-confirm.png", "ui-history.png", "ui-dossier-mobile.png",
           "ui-v6-dossier-findings.png", "ui-v6-mobile-fixit.png"}
UI_SKIP_PREFIXES = ("ui-v2-", "ui-v3-", "ui-v4-", "ui-v5-")  # earlier redesign iterations, superseded by ui-v6-*

CHECKLIST = [
    ("EC2 hosting + security groups", "ARCHITECTURE §1–2; DEPLOYMENT §6–7; tests T12–T14"),
    ("S3 with Block Public Access, secure upload & retrieval", "ARCHITECTURE §1, §4; tests T01–T04"),
    ("IAM identities, roles, least-privilege policies", "ARCHITECTURE §3 (full JSON); IAM matrix"),
    ("EC2 instance role", "dyf-ec2-app-role / dyf-ec2-app-profile; test T05"),
    ("Different permission levels", "App role, developer role, auditor role, Cognito USER vs ADMIN; tests T07, T08, T10"),
    ("Unauthorized actions denied", "Tests T05–T08 (IAM), T09–T11 (application)"),
    ("AWS AI service with meaningful function", "Amazon Rekognition + Amazon Bedrock (single model, Claude Haiku 5.5), Comprehend, Textract; ARCHITECTURE §5, §12, §13"),
    ("AI input → processing → output explained", "ARCHITECTURE §5; data-flow diagram"),
    ("Access control", "Cognito JWT, RBAC, object-level authorization; ARCHITECTURE §3.6"),
    ("Credential protection", "No access keys, instance profile + IMDSv2, SSM SecureString, SSO; T13–T14"),
    ("Network security", "CloudFront-only origin, prefix-list SG, no SSH, egress 443, origin secret; T12–T15"),
    ("≥ 3 security tests (S3, IAM, application) with objective, procedure, expected, actual, screenshots, explanation", "SECURITY_TESTS: 15 tests, core T01, T05, T10; plus 90 automated backend tests (Round 4 covers the new endpoints)"),
    ("Architecture diagram (users, EC2 & app components, S3, IAM roles & permissions, AI, data flow)", "images/architecture.png, data-flow.png, iam-permissions.png"),
    ("Deliverables: proposal, diagram, code, report PDF, demo video", "PROPOSAL.md, images/, repository, REPORT.pdf, DEMO_SCRIPT.md"),
    ("Delete unneeded resources afterwards", "DEPLOYMENT §16 Teardown"),
    ("Honest data retention and limitations", "ARCHITECTURE §13.4–13.5 (lifecycle 1 d / 7 d / 10 min; no TTL and no delete endpoint for scan records); SECURITY_TESTS Round 4"),
]

CSS = r"""
@page { size: A4; margin: 20mm 17mm 20mm 17mm;
  @bottom-left { content: "Doxx Yourself First · Mohamed Elhadad"; font: 8pt Inter, sans-serif; color: #7a8591; }
  @bottom-right { content: counter(page) " / " counter(pages); font: 8pt Inter, sans-serif; color: #7a8591; } }
@page cover { margin: 0; @bottom-left { content: none; } @bottom-right { content: none; } }
html { font-family: Inter, "DejaVu Sans", sans-serif; font-size: 9.6pt; line-height: 1.5; color: #1b232c; }
.cover { page: cover; height: 297mm; background: #0b1016; color: #e6edf3; position: relative; padding: 0 20mm; box-sizing: border-box; }
.cover .band { position: absolute; left: 0; right: 0; top: 0; height: 6mm; background: linear-gradient(90deg,#39ff88,#35d0ff,#ff4fd8); }
.cover .kicker { padding-top: 52mm; color: #39ff88; font-family: "DejaVu Sans Mono", monospace; font-size: 10pt; letter-spacing: 2px; }
.cover h1.title { font-size: 40pt; line-height: 1.05; margin: 6mm 0 3mm; color: #fff; border: none; page-break-before: avoid; }
.cover .sub { font-size: 15pt; color: #35d0ff; margin-bottom: 14mm; }
.cover .meta { font-size: 11.5pt; line-height: 1.9; color: #c9d3dc; }
.cover .meta b { color: #fff; }
.cover .arch { margin-top: 12mm; width: 100%; border: 1px solid #263240; border-radius: 3mm; }
.cover .foot { position: absolute; bottom: 14mm; left: 20mm; right: 20mm; font-size: 8.5pt; color: #7a8591; }
.toc { page-break-before: always; }
.toc h1 { page-break-before: avoid; }
.toc ul { list-style: none; padding-left: 0; margin: 0; }
.toc li { margin: 1.2mm 0; }
.toc li.l1 { font-weight: 700; margin-top: 3.5mm; font-size: 10.5pt; }
.toc li.l2 { padding-left: 7mm; font-size: 9.2pt; }
.toc a { color: #1b232c; text-decoration: none; }
.toc a::after { content: leader('.') target-counter(attr(href), page); color: #7a8591; }
h1 { font-size: 21pt; color: #0b1016; border-bottom: 3px solid #39ff88; padding-bottom: 2mm; margin: 0 0 5mm; page-break-before: always; }
h1 .num { color: #12a85a; }
h2 { font-size: 13.5pt; color: #0f2a40; margin: 7mm 0 2.5mm; page-break-after: avoid; }
h3 { font-size: 11pt; color: #6b2bb5; margin: 5.5mm 0 2mm; page-break-after: avoid; }
p, li { orphans: 3; widows: 3; }
a { color: #0b6fa4; text-decoration: none; }
code { font-family: "DejaVu Sans Mono", monospace; font-size: 8.1pt; background: #eef2f6; padding: 0.2mm 1mm; border-radius: 1mm; }
pre { background: #0f1720; color: #dbe6ef; padding: 3mm 3.5mm; border-radius: 2mm; white-space: pre-wrap; word-break: break-all;
      font-size: 7.6pt; line-height: 1.38; border-left: 3px solid #35d0ff; }
pre code { background: none; color: inherit; padding: 0; font-size: inherit; }
table { border-collapse: collapse; width: 100%; margin: 3mm 0 4mm; font-size: 8.3pt; page-break-inside: auto; }
th { background: #0f2a40; color: #fff; text-align: left; padding: 1.6mm 2mm; }
td { border-bottom: 1px solid #dde3ea; padding: 1.5mm 2mm; vertical-align: top; }
tr { page-break-inside: avoid; }
tr:nth-child(even) td { background: #f6f8fa; }
blockquote { border-left: 3px solid #ffc857; background: #fff8e6; margin: 3mm 0; padding: 2mm 4mm; color: #4a3b10; }
img { max-width: 100%; }
figure { margin: 4mm 0; text-align: center; page-break-inside: avoid; }
figure img { max-width: 100%; max-height: 225mm; border: 1px solid #d6dde4; border-radius: 1.5mm; }
figure.wide img { border: none; }
figcaption { font-size: 8.3pt; color: #5b6772; margin-top: 1.5mm; font-style: italic; }
.actual { background: #fff4d6; border: 1px dashed #d79b00; padding: 1.5mm 3mm; border-radius: 1.5mm; color: #6a4b00; }
.pending { background: #f1f4f7; border: 1px dashed #9aa7b4; padding: 2mm 3mm; border-radius: 1.5mm; color: #5b6772; font-size: 8.5pt; }
.twocol { display: flex; gap: 4mm; } .twocol figure { flex: 1; }
.lead { font-size: 10.2pt; color: #3a4652; }
"""


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def img_uri(path):
    return "file://" + os.path.abspath(path)


def figure(path, caption, cls=""):
    return (f'<figure class="{cls}"><img src="{img_uri(path)}"/>'
            f'<figcaption>{html.escape(caption)}</figcaption></figure>')


def shots_for(test_id):
    files = sorted(set(glob.glob(os.path.join(IMG, f"{test_id}.png")) +
                       glob.glob(os.path.join(IMG, f"{test_id}-*.png")) +
                       glob.glob(os.path.join(IMG, f"{test_id}[a-z].png")) +
                       glob.glob(os.path.join(IMG, f"{test_id}.jpg"))))
    return files


def hoist_fences(text):
    """Python-Markdown does not render fenced code nested in list items: dedent such blocks."""
    out, indent = [], None
    for line in text.split("\n"):
        m = re.match(r"^(\s+)```", line)
        if indent is None and m:
            indent = m.group(1)
            out.append("")
            out.append(line[len(indent):])
            continue
        if indent is not None:
            out.append(line[len(indent):] if line.startswith(indent) else line.lstrip())
            if line.strip().startswith("```"):
                out.append("")
                indent = None
            continue
        if re.match(r"^- \*\*", line) and out and out[-1].strip() and not out[-1].lstrip().startswith("- "):
            out.append("")  # keep "- **Field:**" items as list items after hoisted blocks
        out.append(line)
    return "\n".join(out)


def preprocess_md(text, fname):
    text = re.sub(r"^# .*\n", "", text, count=1)  # chapter title is rendered by the builder
    text = hoist_fences(text)
    if fname == "SECURITY_TESTS.md":
        def repl(m):
            tid = m.group(1)
            files = shots_for(tid)
            if not files:
                return (f'- **Screenshot:**\n\n  <div class="pending">Screenshot pending — add '
                        f'<code>docs/images/{tid}.png</code> and rebuild.</div>\n')
            figs = "".join(figure(f, f"Evidence {tid.upper()}: {os.path.basename(f)}") for f in files)
            return f"- **Screenshot:**\n\n{figs}\n"
        text = re.sub(r"^- \*\*Screenshot:\*\*.*<!-- shot:(test-\d+) -->.*$", repl, text, flags=re.M)
    return text


def md_to_html(text):
    md = markdown.Markdown(extensions=["tables", "fenced_code", "sane_lists", "attr_list", "md_in_html"])
    out = md.convert(text)
    # standalone images (images/x.png) -> <figure> with the alt text as caption
    def img_repl(m):
        alt, src = m.group(1), m.group(2)
        p = os.path.join(DOCS, src)
        if not os.path.exists(p):
            return f'<div class="pending">Image not found: {html.escape(src)}</div>'
        return figure(p, alt, "wide")
    out = re.sub(r'<p><img alt="([^"]*)" src="([^"]+)"\s*/?></p>', img_repl, out)
    out = re.sub(r'<img alt="([^"]*)" src="(images/[^"]+)"\s*/?>',
                 lambda m: f'<img alt="{m.group(1)}" src="{img_uri(os.path.join(DOCS, m.group(2)))}"/>', out)
    out = re.sub(r"<p>(ACTUAL: .*?)</p>", r'<p class="actual">\1</p>', out)
    return out


def number_headings(body, chap_no, toc):
    counter = [0]

    def h2(m):
        inner = m.group(1)
        text = re.sub(r"<[^>]+>", "", inner)
        counter[0] += 1
        hid = f"c{chap_no}-{counter[0]}-{slug(text)[:40]}"
        toc.append((2, html.unescape(text), hid))
        return f'<h2 id="{hid}">{inner}</h2>'
    return re.sub(r"<h2>(.*?)</h2>", h2, body)


def ui_chapter():
    present = {os.path.basename(p) for p in glob.glob(os.path.join(IMG, "ui-*.png"))}
    if not present and not glob.glob(os.path.join(IMG, "live-*.png")):
        return '<p class="pending">No UI screenshots (images/ui-*.png) were found at build time.</p>'
    parts = ['<p class="lead">Two kinds of screenshots. The <b>LIVE deployment</b> shots and the landing, sign-in, sign-up, admin and '
             'access-denied screens were captured from the deployed application at <code>https://d1pzzz1nzvwafv.cloudfront.net</code> '
             '(test accounts only). The screens of the redesigned scan and case-file flow (releases r8 to r14) are labelled <b>DEMO BUILD</b>: '
             'they were captured from the demo (mock) build of the same front end, with a <b>synthetic photo and synthetic data, not a real person</b>. '
             'They show the interface, not live Bedrock output.</p>']
    live = {os.path.basename(p) for p in glob.glob(os.path.join(IMG, "live-*.png"))}
    if live:
        parts.append("<h2>Live deployment</h2>")
        known = [n for n, _ in LIVE_ORDER]
        for n, c in LIVE_ORDER:
            if n in live:
                parts.append(figure(os.path.join(IMG, n), c))
        for n in sorted(live - set(known)):
            parts.append(figure(os.path.join(IMG, n), "LIVE deployment: " + n[5:-4].replace("-", " ")))
        parts.append("<h2>Application screens</h2>")
    used = set()
    mobile = []
    for name, cap in UI_ORDER:
        if name in present:
            used.add(name)
            if "mobile" in name:
                mobile.append((name, cap))
                continue
            parts.append(figure(os.path.join(IMG, name), cap))
    if mobile:
        parts.append('<div class="twocol">' + "".join(
            f'<figure><img style="max-height:150mm" src="{img_uri(os.path.join(IMG, n))}"/><figcaption>{html.escape(c)}</figcaption></figure>'
            for n, c in mobile) + "</div>")
    for name in sorted(n for n in present - used - UI_SKIP if not n.startswith(UI_SKIP_PREFIXES)):
        parts.append(figure(os.path.join(IMG, name), name.replace("ui-", "").replace(".png", "").replace("-", " ").capitalize()))
    return "\n".join(parts)


def checklist_chapter():
    rows = "".join(f"<tr><td>{html.escape(a)}</td><td>{html.escape(b)}</td></tr>" for a, b in CHECKLIST)
    return ('<p class="lead">Mapping of each course requirement to where it is implemented and evidenced in this report.</p>'
            f"<table><tr><th>Course requirement</th><th>Where it is met</th></tr>{rows}</table>")


def evidence_chapter():
    files = sorted(glob.glob(os.path.join(DOCS, "evidence", "*.txt")))
    if not files:
        return '<p class="pending">No evidence files (docs/evidence/*.txt) were found at build time.</p>'
    parts = ['<p class="lead">Unedited command output captured during verification. Files live in '
             '<code>docs/evidence/</code>; tokens, secrets and personal identifiers are not included.</p>']
    for f in files:
        with open(f, encoding="utf-8", errors="replace") as fh:
            parts.append(f"<h2>{html.escape(os.path.basename(f))}</h2><pre>{html.escape(fh.read())}</pre>")
    return "\n".join(parts)


def build():
    toc = []
    chapters_html = []
    for i, (src, title) in enumerate(CHAPTERS, 1):
        cid = f"ch{i}-{slug(title)}"
        toc.append((1, f"{i}. {title}", cid))
        if src == "@UI":
            body = ui_chapter()
        elif src == "@CHECKLIST":
            body = checklist_chapter()
        elif src == "@EVIDENCE":
            body = evidence_chapter()
        else:
            with open(os.path.join(DOCS, src), encoding="utf-8") as f:
                body = md_to_html(preprocess_md(f.read(), src))
        body = number_headings(body, i, toc)
        chapters_html.append(f'<section><h1 id="{cid}"><span class="num">{i}.</span> {html.escape(title)}</h1>{body}</section>')

    toc_html = "".join(f'<li class="l{lvl}"><a href="#{hid}">{html.escape(t)}</a></li>' for lvl, t, hid in toc)
    arch = os.path.join(IMG, "architecture.png")
    cover = f"""
<div class="cover"><div class="band"></div>
  <div class="kicker">NETWORK &amp; CLOUD SECURITY · AWS</div>
  <h1 class="title">{TITLE}</h1>
  <div class="sub">{SUBTITLE}</div>
  <div class="meta"><b>{AUTHOR}</b><br/>{COURSE}<br/>{INSTITUTION}<br/>{DATE}</div>
  {f'<img class="arch" src="{img_uri(arch)}"/>' if os.path.exists(arch) else ''}
  <div class="foot">Region us-east-1 · Live URL https://d1pzzz1nzvwafv.cloudfront.net (during evaluation) ·
  Built {datetime.date.today().isoformat()}</div>
</div>"""
    doc = f"""<!DOCTYPE html><html><head><meta charset="utf-8"><title>{TITLE} — Project Report</title>
<meta name="author" content="{AUTHOR}"><style>{CSS}</style></head><body>
{cover}
<div class="toc"><h1>Contents</h1><ul>{toc_html}</ul></div>
{''.join(chapters_html)}
</body></html>"""
    HTML(string=doc, base_url=DOCS).write_pdf(OUT)
    n_tests = len(glob.glob(os.path.join(IMG, "test-*.png")))
    n_ui = len(glob.glob(os.path.join(IMG, "ui-*.png")))
    print(f"wrote {OUT}  (test screenshots: {n_tests}, UI screenshots: {n_ui})")


if __name__ == "__main__":
    build()
