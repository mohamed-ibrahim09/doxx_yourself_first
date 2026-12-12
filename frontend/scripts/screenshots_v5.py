"""v5 UI screenshots + checks (HUD below photo, scan coverage, fix-it -> MITIGATED, stage progress, EN/AR, sweep).
Usage:  python3 scripts/serve_csp.py dist-mock 4173 &
        python3 scripts/screenshots_v5.py [base_url] [out_dir]
Writes docs/images/ui-v5-*.png (images only)."""
import io, os, sys, time
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4173/'
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '..', '..', 'docs', 'images')
os.makedirs(OUT, exist_ok=True)
DESK = {'width': 1440, 'height': 900}
MAIN = 'a3f9c2d1-7b4e-4c8a-9f21-5d6e8b0c1a77'
errors, checks = [], []


def ok(name, cond, extra=''):
    checks.append((name, bool(cond), extra)); print(('PASS ' if cond else 'FAIL ') + name, extra)


def new(b, hash_, wait_sel=None):
    ctx = b.new_context(viewport=DESK, device_scale_factor=1)
    page = ctx.new_page()
    page.on('console', lambda m: errors.append((hash_, m.text)) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append((hash_, str(e))))
    page.goto(BASE + '#' + hash_)
    if wait_sel: page.wait_for_selector(wait_sel, timeout=20000)
    page.add_style_tag(content='.hdr{position:static!important}')
    return ctx, page


def shot(page, name, selector=None):
    path = os.path.join(OUT, f'ui-v5-{name}.png')
    if selector:
        loc = page.locator(selector).first; loc.scroll_into_view_if_needed(); time.sleep(0.4); loc.screenshot(path=path)
    else:
        page.screenshot(path=path)
    print('saved', path)


def photo():
    im = Image.new('RGB', (1200, 800), (40, 70, 110)); d = ImageDraw.Draw(im)
    for y in range(800): d.line([(0, y), (1200, y)], fill=(40 + y // 8, 70 + y // 12, 110 - y // 14))
    d.rectangle([150, 560, 1050, 780], fill=(20, 24, 30)); d.ellipse([480, 160, 720, 400], fill=(220, 180, 150))
    d.text((200, 620), 'BOTTOM HALF MUST STAY VISIBLE', fill=(255, 255, 255))
    buf = io.BytesIO(); im.save(buf, 'PNG'); return buf.getvalue()


with sync_playwright() as p:
    b = p.chromium.launch()

    # 1. HUD below the photo during the reveal
    ctx = b.new_context(viewport=DESK); page = ctx.new_page()
    page.on('console', lambda m: errors.append(('reveal', m.text)) if m.type == 'error' else None)
    page.goto(BASE + '#/dossier/' + MAIN + '?fx=safe'); page.wait_for_selector('.panel--evidence .btn:has-text("Replay scan")', timeout=15000); page.click('.panel--evidence .btn:has-text("Replay scan")'); page.wait_for_selector('.seq__hud', timeout=5000); time.sleep(1.2)
    img = page.locator('.evidence').bounding_box(); hud = page.locator('.seq__hud').bounding_box()
    ok('reveal: HUD sits below the photo', hud and hud['y'] >= img['y'] + img['height'] - 1, f'img bottom {img["y"] + img["height"]:.0f}, hud top {hud and hud["y"]:.0f}')
    ok('reveal: no HUD inside the overlay', page.locator('.seq .seq__hud').count() == 0)
    page.evaluate("document.querySelector('.panel--evidence').scrollIntoView()"); time.sleep(0.3)
    shot(page, 'reveal-hud-below', '.panel--evidence')
    ctx.close()

    # 2/3. coverage + checklist
    ctx, page = new(b, f'/dossier/{MAIN}', '.cover'); time.sleep(2.5)
    txt = page.inner_text('.cover')
    ok('coverage: five sources listed', page.locator('.cover__row').count() == 5, txt.replace('\n', ' | '))
    ok('coverage: zero wording', 'checked, nothing found' in txt and 'found' in txt)
    shot(page, 'coverage', '.cover')
    ok('status starts OPEN', page.locator('.casehead .cstamp').nth(1).inner_text() == 'OPEN')
    boxes = page.locator('.fixbox:not([disabled])'); n = boxes.count()
    for i in range(n - 1): boxes.nth(i).check()
    ok('checklist: partial ticks keep OPEN', page.locator('.casehead .cstamp').nth(1).inner_text() == 'OPEN')
    shot(page, 'fixit-partial', '.fixit')
    boxes.nth(n - 1).check(); time.sleep(0.4)
    ok('checklist: last tick -> MITIGATED', page.locator('.casehead .cstamp').nth(1).inner_text() == 'MITIGATED' and page.evaluate(f"localStorage.getItem('dyf:case-status:{MAIN}')") == 'MITIGATED')
    ok('checklist: ticks stored per scanId', MAIN in ' '.join(page.evaluate("Object.keys(localStorage)")) and page.evaluate(f"localStorage.getItem('dyf:fixit:{MAIN}')") is not None)
    shot(page, 'fixit-done', '.fixit')
    boxes.nth(0).uncheck(); time.sleep(0.3)
    ok('checklist: untick reopens', page.locator('.casehead .cstamp').nth(1).inner_text() == 'OPEN')
    page.click('.fixit .btn:has-text("Tick everything off")'); time.sleep(0.3)
    ok('checklist: one-click tick-all -> MITIGATED', page.locator('.casehead .cstamp').nth(1).inner_text() == 'MITIGATED')
    page.reload(); page.wait_for_selector('.fixit'); time.sleep(0.5)
    ok('checklist: persisted after reload', page.locator('.fixbox:checked').count() == page.locator('.fixbox').count() and page.locator('.casehead .cstamp').nth(1).inner_text() == 'MITIGATED')
    ctx.close()

    # 4. analyzing screen (mock analyze takes 6.5 s; ?hold keeps it) + sweep height
    ctx, page = new(b, '/scan?hold=1', '.drop')
    page.set_input_files('input[type=file]', files=[{'name': 'trip.png', 'mimeType': 'image/png', 'buffer': photo()}])
    page.wait_for_selector('.stageprog', timeout=10000); page.wait_for_selector('.sweep'); time.sleep(2.6)
    ok('analyzing: 5 stages + elapsed', page.locator('.stageprog__list li').count() == 5 and 'Elapsed' in page.inner_text('.stageprog__t'), page.inner_text('.stageprog').replace('\n', ' | ')[:160])
    t1 = page.inner_text('.stageprog__t b'); time.sleep(1.3); t2 = page.inner_text('.stageprog__t b')
    ok('analyzing: timer advances', t1 != t2, f'{t1} -> {t2}')
    ok('analyzing: upload done, analysis running', page.locator('.stageprog__list li.is-done').count() == 1 and page.locator('.stageprog__list li.is-now').count() == 4)
    fr = page.locator('.scanning__frame').bounding_box(); sw = page.locator('.sweep').bounding_box()
    ok('sweep: element spans full frame height', abs(sw['height'] - fr['height']) < 3, f'{sw["height"]:.0f} vs {fr["height"]:.0f}')
    shot(page, 'analyzing', '.scanning')
    ctx.close()

    # 5. EN/AR
    ctx, page = new(b, f'/dossier/{MAIN}', '.casehead'); time.sleep(1.2)
    ok('lang: default EN / ltr', page.evaluate("document.documentElement.dir") == 'ltr' and 'Printable report' in page.inner_text('.casehead__acts'))
    page.click('.who button:has-text("العربية")'); time.sleep(0.5)
    ok('lang: AR sets dir=rtl + lang', page.evaluate("document.documentElement.dir") == 'rtl' and page.evaluate("document.documentElement.lang") == 'ar')
    ok('lang: chrome strings translated', 'تقرير للطباعة' in page.inner_text('.casehead__acts') and 'ملفات القضايا' in page.inner_text('.nav'))
    ok('lang: saved in localStorage', page.evaluate("localStorage.getItem('dyf:lang')") == 'ar')
    ok('lang: no horizontal overflow (rtl)', page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'))
    shot(page, 'arabic-dossier')
    page.reload(); page.wait_for_selector('.casehead')
    ok('lang: persisted after reload', page.evaluate("document.documentElement.dir") == 'rtl')
    page.click('.who button:has-text("English")'); time.sleep(0.3)
    ok('lang: back to EN', page.evaluate("document.documentElement.dir") == 'ltr' and page.evaluate("localStorage.getItem('dyf:lang')") is None)
    ctx.close()
    b.close()

print('CONSOLE ERRORS:', errors if errors else 'none')
bad = [c for c in checks if not c[1]]
print('CHECKS FAILED:', bad if bad else 'none')
