#!/usr/bin/env python3
"""Render docs/images/architecture.png — Doxx Yourself First AWS architecture.

Hand-laid-out with matplotlib (precise placement, legible on a dark theme).
AWS / product icons are taken from the `diagrams` package resources if installed
(pip install diagrams); otherwise plain labelled boxes are drawn.
Run: python3 docs/scripts/make_architecture.py
"""
import os
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch, Circle
from matplotlib import font_manager

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "images", "architecture.png")

for f in font_manager.findSystemFonts():
    if "Inter" in os.path.basename(f):
        try:
            font_manager.fontManager.addfont(f)
        except Exception:
            pass
FONT = "Inter" if any("Inter" == x.name for x in font_manager.fontManager.ttflist) else "DejaVu Sans"
plt.rcParams["font.family"] = FONT

BG, PANEL, FG, MUTED = "#0b1016", "#111821", "#e6edf3", "#8b98a5"
GREEN, CYAN, MAGENTA, AMBER, RED, VIOLET = "#39ff88", "#35d0ff", "#ff4fd8", "#ffc857", "#ff4d5e", "#a78bfa"

try:
    import diagrams
    RES = os.path.realpath(os.path.join(os.path.dirname(diagrams.__file__), "..", "resources"))
except Exception:
    RES = None

ICONS = {
    "users": "onprem/client/users.png",
    "cloudfront": "aws/network/cloudfront.png",
    "cognito": "aws/security/cognito.png",
    "nginx": "onprem/network/nginx.png",
    "node": "programming/language/nodejs.png",
    "s3": "aws/storage/simple-storage-service-s3-bucket-with-objects.png",
    "ddb": "aws/database/dynamodb.png",
    "ssm": "aws/management/systems-manager-parameter-store.png",
    "rek": "aws/ml/rekognition.png",
    "bedrock": "aws/ml/bedrock.png",
    "role": "aws/security/identity-and-access-management-iam-role.png",
    "ec2": "aws/compute/ec2.png",
}

fig = plt.figure(figsize=(20, 13.4), dpi=160)
ax = fig.add_axes([0, 0, 1, 1])
ax.set_xlim(0, 200)
ax.set_ylim(0, 134)
ax.set_aspect("equal")
ax.axis("off")
fig.patch.set_facecolor(BG)


def load_icon(key, lighten=False):
    if not RES:
        return None
    p = os.path.join(RES, ICONS[key])
    if not os.path.exists(p):
        return None
    img = plt.imread(p).copy()
    if img.dtype != np.float32 and img.max() > 1:
        img = img / 255.0
    if img.shape[2] == 3:
        img = np.dstack([img, np.ones(img.shape[:2])])
    if lighten:  # recolor dark strokes to light so they read on the dark background
        lum = img[..., :3].mean(axis=2)
        mask = (lum < 0.45) & (img[..., 3] > 0.1)
        img[mask, :3] = [0.90, 0.93, 0.95]
    return img


def icon(key, x, y, size=8.5, label=None, color=FG, lighten=False, label_dy=1.2, fs=10.5, title=None, title_color=None):
    img = load_icon(key, lighten)
    if img is not None:
        ax.imshow(img, extent=(x - size / 2, x + size / 2, y - size / 2, y + size / 2), zorder=5, interpolation="lanczos")
    else:
        box(x - size / 2, y - size / 2, size, size, color, PANEL)
    ty = y - size / 2 - label_dy
    if title:
        ax.text(x, ty, title, ha="center", va="top", fontsize=fs + 1.5, color=title_color or color, weight="bold", zorder=6)
        ty -= 2.6
    if label:
        ax.text(x, ty, label, ha="center", va="top", fontsize=fs, color=FG, zorder=6, linespacing=1.35)


def box(x, y, w, h, edge, fill, lw=1.6, ls="-", r=1.6, z=1, alpha=1.0):
    p = FancyBboxPatch((x, y), w, h, boxstyle=f"round,pad=0,rounding_size={r}", linewidth=lw, edgecolor=edge,
                       facecolor=fill, linestyle=ls, zorder=z, alpha=alpha)
    ax.add_patch(p)
    return p


def cluster(x, y, w, h, title, color, fill=PANEL, ls="--", fs=12.5, z=1, sub=None):
    box(x, y, w, h, color, fill, ls=ls, z=z)
    ax.text(x + 1.2, y + h - 1.0, title, ha="left", va="top", fontsize=fs, color=color, weight="bold", zorder=z + 1)
    if sub:
        ax.text(x + 1.2, y + h - 3.6, sub, ha="left", va="top", fontsize=fs - 2.5, color=color, zorder=z + 1, linespacing=1.35)


def textbox(x, y, w, h, title, lines, edge, fill, title_color=None, fs=10.2, z=4):
    box(x, y, w, h, edge, fill, lw=1.8, z=z)
    ax.text(x + 1.2, y + h - 1.0, title, ha="left", va="top", fontsize=fs + 1.3, color=title_color or edge, weight="bold", zorder=z + 1)
    ax.text(x + 1.2, y + h - 3.9, "\n".join(lines), ha="left", va="top", fontsize=fs, color=FG, zorder=z + 1, linespacing=1.45)


def badge(x, y, n, color):
    ax.add_patch(Circle((x, y), 1.55, facecolor=BG, edgecolor=color, linewidth=2.2, zorder=9))
    ax.text(x, y - 0.05, str(n), ha="center", va="center", fontsize=11.5, color=color, weight="bold", zorder=10)


def arrow(p1, p2, color, rad=0.0, lw=2.2, ls="-", head=True, z=3):
    a = FancyArrowPatch(p1, p2, connectionstyle=f"arc3,rad={rad}", arrowstyle="-|>" if head else "-",
                        mutation_scale=16, color=color, linewidth=lw, linestyle=ls, zorder=z, shrinkA=0, shrinkB=0)
    ax.add_patch(a)


def polyline(pts, color, lw=2.2, ls="-", z=3):
    xs, ys = zip(*pts)
    ax.plot(xs[:-1] + (xs[-1],), ys, color=color, linewidth=lw, linestyle=ls, zorder=z, solid_capstyle="round")
    arrow(pts[-2], pts[-1], color, lw=lw, z=z)


def arcmid(p1, p2, rad):
    dx, dy = p2[0] - p1[0], p2[1] - p1[1]
    return ((p1[0] + p2[0]) / 2 + 0.5 * rad * dy, (p1[1] + p2[1]) / 2 - 0.5 * rad * dx)


def label(x, y, s, color, fs=10.5, ha="left", va="center", weight="bold", rot=0):
    ax.text(x, y, s, ha=ha, va=va, fontsize=fs, color=color, weight=weight, zorder=10, rotation=rot,
            bbox=dict(boxstyle="round,pad=0.25", facecolor=BG, edgecolor="none", alpha=0.85))


# ---------------------------------------------------------------- title
ax.text(100, 131.0, "Doxx Yourself First — AWS Architecture · Mohamed Elhadad", ha="center", va="center",
        fontsize=24, color=FG, weight="bold")
ax.text(100, 127.0, "us-east-1 · account 339713022428 · numbered arrows = data flow of one scan · "
        "green = allowed path · red = explicitly denied", ha="center", va="center", fontsize=12.5, color=MUTED)

# ---------------------------------------------------------------- clusters
cluster(22, 1, 177, 112, "AWS Cloud — us-east-1", AMBER, fill="#0e141b", ls="-", fs=13)
cluster(26, 36, 34, 74, "Edge & identity", CYAN)
cluster(62, 38, 63, 72, "Default VPC  vpc-0ffece8983078ef17", GREEN, fill="#0d1a14",
        sub="public subnet subnet-0ce67d446553f58ef (us-east-1a)")
cluster(64, 40, 59, 62, "Security group  dyf-web-sg", GREEN, fill="#0f2119", ls="-", fs=11.5,
        sub="IN : TCP 80 from CloudFront prefix list pl-3b927c52 ONLY\n      NO port 22 · no SSH key pair (SSM Session Manager)\nOUT: TCP 443 (IPv4) only")
cluster(66, 42, 55, 41, "EC2  dyf-web  i-0d3094f6063c8b18f", GREEN, fill="#132a1f", ls="-", fs=11,
        sub="t3.small · Amazon Linux 2023 · IMDSv2 required (hop 1) · encrypted gp3")
cluster(128, 14, 33, 96, "Data", MAGENTA, fill="#1b1020")
cluster(164, 52, 33, 58, "AI services", VIOLET, fill="#16132a")
cluster(26, 3, 99, 31, "IAM — application identity (least privilege)", AMBER, fill="#1f1a0e")
cluster(164, 3, 33, 47, "IAM — human / ops roles", AMBER, fill="#1f1a0e")

# ---------------------------------------------------------------- nodes
icon("users", 10, 68, 9, "browser SPA\nReact + Amplify\nAuthenticator", lighten=True, title="Users", title_color=FG)
icon("cognito", 43, 99, 8.5, "user pool dyf-users\nclient dyf-web (SRP, no secret)\ngroup ADMIN · TOTP MFA", title="Amazon Cognito", title_color=CYAN)
icon("cloudfront", 43, 72, 8.5, "E2HNMFFUY6RYSR · HTTPS only\n(default cert) · HTTP/2+3", title="CloudFront", title_color=CYAN)
textbox(27.2, 37.5, 31.6, 18.4, "dyf-security-headers", [
    "CSP (strict) · HSTS 1 year",
    "X-Frame-Options DENY · nosniff",
    "Referrer- & Permissions-Policy",
    "Server header removed",
    "+ origin header X-Origin-Verify",
], CYAN, "#0f2230", fs=9.6)

icon("nginx", 79, 66, 8, "listen :80 · server_tokens off\n403 without X-Origin-Verify\nrate limit /api · 16 KB body", title="Nginx", title_color=GREEN)
icon("node", 108, 66, 8, "user dyf (no shell)\nsandboxed systemd unit\nCognito JWT verify · RBAC", lighten=True, title="Node.js 22 API", title_color=GREEN)

icon("s3", 144.5, 101, 8.5, "dyf-app-339713022428\noriginals/{sub}/  · expire 1 d\nsafe/{sub}/  · expire 7 d\nBPA ×4 · ACLs off · SSE-S3\nTLS-only bucket policy",
     title="Amazon S3", title_color=MAGENTA, fs=9.8)
icon("ddb", 144.5, 51, 8, "dyf-scans\nPK userId · SK scanId\nKMS at rest", title="DynamoDB", title_color=MAGENTA, fs=9.8)
icon("ssm", 144.5, 26, 7.5, "/dyf/app-config (String)\n/dyf/origin-secret (SecureString)", title="SSM Parameter Store",
     title_color=MAGENTA, fs=9.5, label_dy=0.8)

icon("rek", 180.5, 97, 8.5, "DetectText · DetectLabels\nDetectFaces (blur only,\nnever identifies)", title="Rekognition", title_color=VIOLET, fs=9.8)
icon("bedrock", 180.5, 70.5, 8.5, "Nova 2 Lite · Converse API\nimage + findings →\n\"Attacker's View\" JSON", title="Amazon Bedrock", title_color=VIOLET, fs=9.8)

icon("role", 36, 21, 8, None)
ax.text(36, 14.2, "dyf-ec2-app-role", ha="center", va="top", fontsize=11.5, color=AMBER, weight="bold")
ax.text(36, 11.2, "instance profile\ndyf-ec2-app-profile\n+ SSMManagedInstanceCore", ha="center", va="top", fontsize=9.2, color=FG, linespacing=1.35)

textbox(48, 4.5, 36, 26, "ALLOW  dyf-app-least-privilege", [
    "s3:PutObject  originals/* , safe/*",
    "s3:GetObject  originals/* , safe/*",
    "s3:DeleteObject  originals/*",
    "dynamodb:Get/Put/Update/Query/Scan",
    "      → table dyf-scans only",
    "rekognition:DetectText/Labels/Faces",
    "bedrock:InvokeModel → nova-2-lite only",
    "ssm:GetParameter(s) → /dyf/*",
], GREEN, "#10261a", fs=9.4)
textbox(86, 4.5, 37.5, 26, "EXPLICIT DENY  \"ExplicitGuardrails\"", [
    "s3:PutBucketPolicy · DeleteBucketPolicy",
    "s3:PutBucketAcl · PutObjectAcl",
    "s3:Put/DeleteBucketPublicAccessBlock",
    "s3:PutAccountPublicAccessBlock",
    "s3:PutBucketOwnershipControls · DeleteBucket",
    "dynamodb:DeleteTable · iam:*",
    "rekognition:RecognizeCelebrities /",
    "      SearchFacesByImage / IndexFaces",
    "ssm:GetParameter* outside /dyf/*  (OnlyOwnParameters)",
], RED, "#2c0f14", fs=8.7)

textbox(165.2, 30.5, 30.6, 15.5, "dyf-auditor-role", [
    "AWS managed SecurityAudit",
    "read-only configuration",
    "cannot read objects or change",
], CYAN, "#0f2230", fs=9.2)
textbox(165.2, 6.2, 30.6, 22.8, "dyf-developer-role", [
    "describe / observe",
    "Get/Put deploy bucket",
    "ssm:SendCommand → tagged EC2",
    "start / stop / reboot tagged EC2",
    "DENY dyf-app objects (photos)",
    "DENY Terminate · DeleteTable · iam:*",
], AMBER, "#2a220c", fs=9.0)
ax.text(180.5, 4.4, "humans: IAM Identity Center (SSO)", ha="center", va="center", fontsize=8.8, color=MUTED, style="italic")

# ---------------------------------------------------------------- flows
# 1 sign in
arrow((14, 72.5), (38.5, 99), CYAN, rad=-0.25)
badge(21.0, 88.0, 1, CYAN)
label(4, 92.5, "sign in (SRP)\n→ ID/access JWT", CYAN, fs=10)
# 2 api request
arrow((14.8, 68), (38.3, 71), GREEN)
badge(26.5, 69.5, 2, GREEN)
label(16, 63.8, "HTTPS /api/*\nBearer JWT", GREEN, fs=9.6)
# CloudFront -> Nginx through SG
arrow((47.5, 71.5), (74.8, 66.5), GREEN, lw=2.6)
label(61.3, 72.3, "TCP 80 +\nX-Origin-Verify", GREEN, fs=9.2, ha="center")
# Nginx -> Node
arrow((83.2, 66), (103.8, 66), GREEN, lw=2.4)
label(93.5, 68.2, "127.0.0.1:3000", GREEN, fs=9.2, ha="center", weight="normal")
# 3 presigned POST: top lane
polyline([(12, 73.5), (12, 116.5), (142.5, 116.5), (142.5, 105.6)], MAGENTA)
badge(70, 116.5, 3, MAGENTA)
label(72.5, 116.5, "browser uploads directly: presigned POST (≤10 MB, Content-Type pinned, 60 s)", MAGENTA, fs=10.2)
# 8 share link: top lane back to users
polyline([(146.5, 105.6), (146.5, 120.5), (8, 120.5), (8, 73.5)], AMBER)
badge(70, 120.5, 8, AMBER)
label(72.5, 120.5, "share link = presigned GET of safe/ copy only (600 s) — original is never shared", AMBER, fs=10.2)
# 4 & 7 Node <-> S3
arrow((111.5, 69.5), (139.6, 98.0), MAGENTA, rad=-0.18)
badge(*arcmid((111.5, 69.5), (139.6, 98.0), -0.18), 4, MAGENTA)
label(105.0, 90.0, "GetObject\noriginal", MAGENTA, fs=9.4)
arrow((112.3, 67.8), (140.2, 96.5), MAGENTA, rad=0.18, ls="-")
badge(*arcmid((112.3, 67.8), (140.2, 96.5), 0.18), 7, MAGENTA)
label(117.0, 74.0, "PutObject\nsafe copy", MAGENTA, fs=9.4, ha="right")
# 5 Rekognition, 6 Bedrock
arrow((112.2, 65.5), (176, 92.5), VIOLET)
badge(163.0, 87.1, 5, VIOLET)
arrow((112.2, 64.5), (176, 70.0), VIOLET)
badge(163.0, 69.0, 6, VIOLET)
label(150.5, 76.0, "detect", VIOLET, fs=9.2, weight="normal")
# save scan
arrow((110.5, 62.0), (140.2, 53.0), MAGENTA, ls="--", lw=1.8)
label(126.0, 59.5, "save result", MAGENTA, fs=9.2, ha="center", weight="normal")
# JWKS
arrow((106.5, 71.0), (47.5, 100.5), MUTED, rad=0.12, ls=":", lw=1.4)
label(86.5, 87.2, "JWKS signature check", MUTED, fs=8.8, weight="normal", ha="center")
# SSM -> instance at deploy
arrow((140.5, 26.5), (110, 42.4), MUTED, ls="--", lw=1.4)
label(127.4, 37.2, "config + origin\nsecret (deploy)", MUTED, fs=8.6, weight="normal", ha="center")
# role -> EC2
arrow((38.5, 25.4), (72, 42.4), AMBER, lw=2.6, rad=-0.15)
label(74.5, 36.0, "attached → temporary creds via IMDSv2 (no static keys)", AMBER, fs=9.0, ha="left")
# role -> allow / deny
ax.plot([40.3, 48], [21, 21], color=GREEN, lw=1.6, ls="--", zorder=2)

# blocked direct path (no arrow: the SG drops it)
label(11, 48.8, "direct to EC2 IP or :22\n→ dropped by dyf-web-sg", RED, fs=9.0, ha="center")

# legend
lx, ly = 129.5, 4.0
for i, (c, t) in enumerate([(GREEN, "request path"), (MAGENTA, "data / storage"), (VIOLET, "AI calls"), (AMBER, "IAM / share")]):
    ax.plot([lx, lx + 3], [ly + 6.6 - i * 2.2] * 2, color=c, lw=2.4)
    ax.text(lx + 3.8, ly + 6.6 - i * 2.2, t, color=FG, fontsize=8.6, va="center")

fig.savefig(OUT, facecolor=BG, dpi=160)
print("wrote", os.path.realpath(OUT))
