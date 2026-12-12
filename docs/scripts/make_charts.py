#!/usr/bin/env python3
"""Render docs/images/data-flow.png (scan sequence) and docs/images/iam-permissions.png (role x action matrix).
Run: python3 docs/scripts/make_charts.py
"""
import os
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch
from matplotlib import font_manager

HERE = os.path.dirname(os.path.abspath(__file__))
IMG = os.path.join(HERE, "..", "images")

for f in font_manager.findSystemFonts():
    if "Inter" in os.path.basename(f):
        try:
            font_manager.fontManager.addfont(f)
        except Exception:
            pass
plt.rcParams["font.family"] = "Inter" if any(x.name == "Inter" for x in font_manager.fontManager.ttflist) else "DejaVu Sans"

BG, PANEL, FG, MUTED = "#0b1016", "#111821", "#e6edf3", "#8b98a5"
GREEN, CYAN, MAGENTA, AMBER, RED, VIOLET = "#39ff88", "#35d0ff", "#ff4fd8", "#ffc857", "#ff4d5e", "#a78bfa"


# ====================================================================== data flow (sequence)
def data_flow():
    actors = [
        ("Browser\n(React + Amplify)", FG),
        ("CloudFront → Nginx\n(edge + origin)", CYAN),
        ("Node.js API\n(EC2, app role)", GREEN),
        ("Cognito\ndyf-users", CYAN),
        ("S3\ndyf-app-…", MAGENTA),
        ("Rekognition", VIOLET),
        ("Bedrock\nNova 2 Lite", VIOLET),
        ("DynamoDB\ndyf-scans", MAGENTA),
    ]
    X = {i: 6 + i * 13 for i in range(len(actors))}
    B, EDGE, API, COG, S3, REK, BED, DDB = range(8)

    # (step, from, to, text, color, style)  style: 'call' | 'ret' | 'self' | 'phase'
    msgs = [
        ("phase", "1 · Sign in"),
        (1, B, COG, "SRP sign-in (USER_SRP_AUTH, optional TOTP MFA)", CYAN, "call"),
        (None, COG, B, "ID / access / refresh tokens (JWT, 60 min)", CYAN, "ret"),
        ("phase", "2–3 · Upload (image bytes never touch the API)"),
        (2, B, EDGE, "POST /api/uploads {contentType}  Authorization: Bearer <idToken>", GREEN, "call"),
        (None, EDGE, API, "+ X-Origin-Verify (Nginx returns 403 without it)", GREEN, "call"),
        (None, API, COG, "verify JWT signature (JWKS), exp, aud, token_use", MUTED, "call"),
        (None, API, DDB, "PutItem {userId=sub, scanId, status=UPLOADED}", MAGENTA, "call"),
        (None, API, B, "presigned POST: key originals/{sub}/{scanId}, ≤10 MB, Content-Type pinned, 60 s", GREEN, "ret"),
        (3, B, S3, "multipart POST (fields + file) directly to S3  →  204 No Content", MAGENTA, "call"),
        ("phase", "4–7 · Analyze"),
        (4, B, API, "POST /api/scans/{scanId}/analyze  (via CloudFront + Nginx)", GREEN, "call"),
        (None, API, S3, "HeadObject (size check) + GetObject originals/{sub}/{scanId}", MAGENTA, "call"),
        (None, API, API, "magic-byte check · exifr: GPS / device / time · sharp: auto-orient + resize", GREEN, "self"),
        (5, API, REK, "DetectText + DetectLabels + DetectFaces (in parallel)", VIOLET, "call"),
        (None, REK, API, "text lines, labels, face boxes (no identification)", VIOLET, "ret"),
        (None, API, API, "rules → findings: TRAVEL · IDENTITY · VEHICLE · CONTACT · PLACE · SCREEN · FACE (masked)", GREEN, "self"),
        (6, API, BED, "Converse: image + masked findings JSON + coarse metadata", VIOLET, "call"),
        (None, BED, API, "Attacker's View JSON: riskScore, headline, inferences, advice, extraFindings", VIOLET, "ret"),
        (None, API, API, "validate / clamp / scrub PNRs, names, flight no., contacts (heuristic fallback if Bedrock fails)", GREEN, "self"),
        (7, API, API, "sharp: pixelate + blur ALL text, faces and MEDIUM+ boxes; re-encode JPEG WITHOUT metadata", GREEN, "self"),
        (None, API, S3, "PutObject safe/{sub}/{scanId}.jpg", MAGENTA, "call"),
        (None, API, DDB, "UpdateItem status=ANALYZED, findings, attackerView", MAGENTA, "call"),
        (None, API, B, "Scan JSON + presigned GET URLs (120 s) for preview", GREEN, "ret"),
        ("phase", "8 · Share & burn"),
        (8, B, API, "POST /api/scans/{scanId}/share", AMBER, "call"),
        (None, API, B, "presigned GET of safe/ copy only, expires in 600 s", AMBER, "ret"),
        (None, B, API, "DELETE /api/scans/{scanId}/original  (\"burn\")", AMBER, "call"),
        (None, API, S3, "DeleteObject originals/{sub}/{scanId} (lifecycle also expires after 1 day)", AMBER, "call"),
    ]

    row_h = 2.45
    n = len(msgs)
    top = 6.5
    H = top + n * row_h + 3
    W = 104
    fig = plt.figure(figsize=(18, H * 18 / W), dpi=150)
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_xlim(0, W)
    ax.set_ylim(H, 0)
    ax.axis("off")
    fig.patch.set_facecolor(BG)

    ax.text(W / 2, 1.6, "Doxx Yourself First — data flow of one scan", ha="center", va="center", fontsize=19, color=FG, weight="bold")
    ax.text(W / 2, 3.4, "Every API call is authenticated with a Cognito JWT; every AWS call uses the EC2 instance role (no static keys)",
            ha="center", va="center", fontsize=11, color=MUTED)

    for i, (name, c) in enumerate(actors):
        x = X[i]
        ax.add_patch(FancyBboxPatch((x - 5.6, top - 1.2), 11.2, 3.3, boxstyle="round,pad=0,rounding_size=0.6",
                                    facecolor=PANEL, edgecolor=c, linewidth=1.6, zorder=3))
        ax.text(x, top + 0.45, name, ha="center", va="center", fontsize=10, color=c, weight="bold", zorder=4, linespacing=1.2)
        ax.plot([x, x], [top + 2.1, H - 1], color="#2a3542", lw=1.4, zorder=1, ls=(0, (4, 3)))

    y = top + 3.4
    for m in msgs:
        if m[0] == "phase":
            ax.add_patch(FancyBboxPatch((0.8, y - 0.85), W - 1.6, 1.7, boxstyle="round,pad=0,rounding_size=0.4",
                                        facecolor="#16202b", edgecolor="none", zorder=0))
            ax.text(1.6, y, m[1], ha="left", va="center", fontsize=10.5, color=AMBER, weight="bold", zorder=2)
            y += row_h
            continue
        step, a, b, text, c, style = m
        xa, xb = X[a], X[b]
        if style == "self":
            ax.annotate("", xy=(xa + 0.3, y + 0.55), xytext=(xa + 0.3, y - 0.55), zorder=3,
                        arrowprops=dict(arrowstyle="-|>", color=c, lw=1.6, connectionstyle="arc,angleA=0,angleB=0,armA=18,armB=18,rad=4"))
            ax.text(xa + 2.0, y, text, ha="left", va="center", fontsize=9.6, color=FG, zorder=4,
                    bbox=dict(boxstyle="round,pad=0.2", facecolor=BG, edgecolor="none", alpha=0.9))
        else:
            ax.annotate("", xy=(xb, y), xytext=(xa, y), zorder=3,
                        arrowprops=dict(arrowstyle="-|>", color=c, lw=1.8, ls="--" if style == "ret" else "-", mutation_scale=14))
            left = min(xa, xb)
            ax.text(left + 1.0, y - 0.45, text, ha="left", va="bottom", fontsize=9.6, color=FG, zorder=4,
                    bbox=dict(boxstyle="round,pad=0.15", facecolor=BG, edgecolor="none", alpha=0.9))
        if step is not None:
            ax.add_patch(plt.Circle((X[a] - (1.6 if style != "self" or True else 0), y), 0.75, facecolor=BG, edgecolor=c, lw=2, zorder=6))
            ax.text(X[a] - 1.6, y, str(step), ha="center", va="center", fontsize=9.5, color=c, weight="bold", zorder=7)
        y += row_h

    fig.savefig(os.path.join(IMG, "data-flow.png"), facecolor=BG)
    plt.close(fig)


# ====================================================================== IAM matrix
def iam_matrix():
    roles = ["dyf-ec2-app-role\n(application)", "dyf-developer-role\n(deploy only)", "dyf-auditor-role\n(SecurityAudit)"]
    A, D, N = "ALLOW", "DENY", "—"
    rows = [
        ("s3:GetObject  dyf-app originals/* & safe/*", A, D, N),
        ("s3:PutObject  dyf-app originals/* & safe/*", A, D, N),
        ("s3:DeleteObject  dyf-app originals/*", A, D, N),
        ("s3:PutBucketPolicy / PutBucketAcl / PutObjectAcl", D, N, N),
        ("s3:Put/DeleteBucketPublicAccessBlock", D, N, N),
        ("s3:DeleteBucket", D, D, N),
        ("s3:GetBucketPolicy / GetBucketPublicAccessBlock (read config)", N, N, A),
        ("s3:GetObject / PutObject  dyf-deploy (release artifacts)", "GET", A, N),
        ("dynamodb:Get/Put/Update/Query/Scan  dyf-scans", A, N, N),
        ("dynamodb:DeleteTable", D, D, N),
        ("dynamodb:DescribeTable (read config)", N, N, A),
        ("rekognition:DetectText / DetectLabels / DetectFaces", A, N, N),
        ("rekognition:RecognizeCelebrities / SearchFacesByImage / IndexFaces", D, N, N),
        ("bedrock:InvokeModel  us.amazon.nova-2-lite-v1:0", A, N, N),
        ("ssm:GetParameter(s)  /dyf/*", A, N, N),
        ("ssm:GetParameter*  any parameter outside /dyf/*", D, N, N),
        ("ssm:SendCommand  AWS-RunShellScript → Project=doxx-yourself-first", N, A, N),
        ("ec2:Describe*", N, A, A),
        ("ec2:Start/Stop/RebootInstances (tagged)", N, A, N),
        ("ec2:TerminateInstances", N, D, N),
        ("iam:*  (CreateUser, AttachRolePolicy, …)", D, D, N),
        ("iam:Get* / List*  (read-only review)", D, D, A),
    ]
    colors = {A: ("#0f3a24", GREEN), "GET": ("#0f3a24", GREEN), D: ("#4a1119", RED), N: ("#18202a", MUTED)}
    text = {A: "ALLOW", "GET": "ALLOW (Get/List)", D: "DENY (explicit)", N: "not granted"}

    nr, nc = len(rows), len(roles)
    lw_ = 60  # label column width
    cw = 21
    rh = 2.6
    W = lw_ + nc * cw + 2
    H = 12 + nr * rh + 6
    fig = plt.figure(figsize=(16, H * 16 / W), dpi=150)
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_xlim(0, W)
    ax.set_ylim(H, 0)
    ax.axis("off")
    fig.patch.set_facecolor(BG)
    ax.text(W / 2, 2.4, "IAM permission matrix — Doxx Yourself First", ha="center", va="center", fontsize=18, color=FG, weight="bold")
    ax.text(W / 2, 4.9, "Explicit DENY always wins over any ALLOW · \"not granted\" = implicit deny (no policy allows it)",
            ha="center", va="center", fontsize=10.5, color=MUTED)
    y0 = 7.5
    for j, r in enumerate(roles):
        x = lw_ + j * cw
        ax.add_patch(FancyBboxPatch((x + 0.3, y0), cw - 0.6, 4, boxstyle="round,pad=0,rounding_size=0.5",
                                    facecolor=PANEL, edgecolor=[AMBER, AMBER, CYAN][j], lw=1.5))
        ax.text(x + cw / 2, y0 + 2, r, ha="center", va="center", fontsize=10.5, color=FG, weight="bold", linespacing=1.25)
    ax.text(1, y0 + 2, "Action / resource", ha="left", va="center", fontsize=11, color=AMBER, weight="bold")
    y = y0 + 4.8
    for i, row in enumerate(rows):
        if i % 2 == 0:
            ax.add_patch(plt.Rectangle((0.5, y), W - 1, rh, facecolor="#0f151c", edgecolor="none", zorder=0))
        ax.text(1, y + rh / 2, row[0], ha="left", va="center", fontsize=9.8, color=FG, family="DejaVu Sans Mono")
        for j, v in enumerate(row[1:]):
            fill, ec = colors[v]
            x = lw_ + j * cw
            ax.add_patch(FancyBboxPatch((x + 0.6, y + 0.3), cw - 1.2, rh - 0.6, boxstyle="round,pad=0,rounding_size=0.4",
                                        facecolor=fill, edgecolor=ec, lw=1.1))
            ax.text(x + cw / 2, y + rh / 2, text[v], ha="center", va="center", fontsize=9.6, color=ec,
                    weight="bold" if v != N else "normal")
        y += rh
    ax.text(1, y + 1.8, "Human administrators sign in through AWS IAM Identity Center (AdministratorAccess permission set); "
            "no IAM users or long-lived access keys are used by the application.", ha="left", va="center", fontsize=9.6, color=MUTED)
    fig.savefig(os.path.join(IMG, "iam-permissions.png"), facecolor=BG)
    plt.close(fig)


if __name__ == "__main__":
    data_flow()
    iam_matrix()
    print("wrote data-flow.png, iam-permissions.png")
