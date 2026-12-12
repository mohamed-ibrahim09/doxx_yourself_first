"""Capture documentation screenshots from the MOCK build.

Usage:  (cd dist-mock && python3 -m http.server 4173) &
        python3 scripts/screenshots.py [base_url] [out_dir]
"""
import os, sys, time
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4173/'
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '..', '..', 'docs', 'images')
os.makedirs(OUT, exist_ok=True)
DESK = {'width': 1440, 'height': 900}
PHONE = {'width': 390, 'height': 844}
SCAN_ID = 'a3f9c2d1-7b4e-4c8a-9f21-5d6e8b0c1a77'


def shot(page, name, full=True):
    path = os.path.join(OUT, f'ui-{name}.png')
    page.screenshot(path=path, full_page=full)
    print('saved', path)


def fresh(browser, viewport, hash_, wait_sel, scale=1):
    ctx = browser.new_context(viewport=viewport, device_scale_factor=scale)
    page = ctx.new_page()
    page.goto(BASE + '#' + hash_)
    page.wait_for_selector(wait_sel, timeout=20000)
    page.evaluate('document.fonts.ready')
    time.sleep(1.6)  # let entrance animations settle
    return ctx, page


with sync_playwright() as p:
    b = p.chromium.launch()

    ctx, page = fresh(b, DESK, '/', '.hero')
    time.sleep(3.5)  # typed terminal
    shot(page, 'landing', full=False)
    shot(page, 'landing-full')
    ctx.close()

    ctx, page = fresh(b, DESK, f'/dossier/{SCAN_ID}', '.bbox')
    src = page.eval_on_selector('.evidence__img', 'e => e.src')
    page.hover('.bbox >> nth=0')
    time.sleep(0.4)
    shot(page, 'dossier', full=False)
    page.mouse.move(5, 5)
    shot(page, 'dossier-full')
    page.click('text=Get safe share link')
    page.wait_for_selector('.share__timer')
    time.sleep(2.2)
    page.locator('.dossier__bottom').scroll_into_view_if_needed()
    page.locator('.compare').focus()
    for _ in range(6):  # role=slider: 50 -> 62 with ArrowRight (2% per press)
        page.keyboard.press('ArrowRight')
    page.evaluate("document.activeElement && document.activeElement.blur()")
    time.sleep(0.3)
    bb = page.eval_on_selector('.dossier__bottom', 'e => { const r = e.getBoundingClientRect(); return {x: r.x, y: r.y + window.scrollY, width: r.width, height: r.height}; }')
    page.screenshot(path=os.path.join(OUT, 'ui-dossier-safe-share.png'), full_page=True,
                    clip={'x': bb['x'] - 16, 'y': bb['y'] - 16, 'width': bb['width'] + 32, 'height': bb['height'] + 32})
    print('saved ui-dossier-safe-share.png')
    page.click('.burn .btn--danger')
    time.sleep(0.4)
    shot(page, 'burn-confirm', full=False)
    ctx.close()

    # Render the mock scene to a PNG so the upload flow gets a real image file.
    ctx = b.new_context(viewport={'width': 1200, 'height': 800})
    page = ctx.new_page()
    page.set_content(f'<body style="margin:0"><img src="{src}" width="1200" height="800"></body>')
    time.sleep(0.5)
    scene = '/tmp/dyf-scene.png'
    page.screenshot(path=scene)
    ctx.close()

    ctx, page = fresh(b, DESK, '/scan', '.drop')
    shot(page, 'upload', full=False)
    page.set_input_files('input[type=file]', scene)
    page.wait_for_selector('.sweep', timeout=10000)
    time.sleep(1.6)
    for _ in range(80):  # catch the sweep line mid-frame
        rel = page.evaluate("(() => { const s = document.querySelector('.sweep').getBoundingClientRect(); const f = document.querySelector('.scanning__frame').getBoundingClientRect(); return (s.bottom - f.top) / f.height; })()")
        if 0.45 < rel < 0.62:
            break
        time.sleep(0.03)
    shot(page, 'scanning', full=False)
    ctx.close()

    ctx, page = fresh(b, PHONE, f'/dossier/{SCAN_ID}', '.bbox', scale=2)
    shot(page, 'dossier-mobile', full=False)
    shot(page, 'dossier-mobile-full')
    ctx.close()

    ctx, page = fresh(b, DESK, '/history', '.case')
    shot(page, 'history', full=False)
    ctx.close()

    ctx, page = fresh(b, DESK, '/admin', '.tiles')
    shot(page, 'admin', full=False)
    shot(page, 'admin-full')
    ctx.close()

    ctx, page = fresh(b, DESK, '/admin?denied=1', '.denied')
    shot(page, 'access-denied', full=False)
    ctx.close()

    ctx, page = fresh(b, DESK, '/signin-preview', '[data-amplify-authenticator] input')
    shot(page, 'signin', full=False)
    page.click('role=tab[name="Create Account"]')
    time.sleep(0.5)
    shot(page, 'signup', full=False)
    ctx.close()

    ctx, page = fresh(b, PHONE, '/', '.hero', scale=2)
    time.sleep(3.5)
    shot(page, 'landing-mobile', full=False)
    ctx.close()

    b.close()
