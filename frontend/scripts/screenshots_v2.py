"""Screenshots of the v2 screens from the MOCK build + console-error check.
Usage:  python3 scripts/serve_csp.py dist-mock 4173 &   (serves with the production CSP)
        python3 scripts/screenshots_v2.py [base_url] [out_dir]
"""
import os, sys, time
from PIL import Image
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4173/'
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '..', '..', 'docs', 'images')
os.makedirs(OUT, exist_ok=True)
DESK = {'width': 1440, 'height': 900}
SCAN_ID = 'a3f9c2d1-7b4e-4c8a-9f21-5d6e8b0c1a77'
errors = []


def mk_jpeg(scene_png, out):
    im = Image.open(scene_png).convert('RGB')
    ex = Image.Exif()
    ex[0x010F] = 'Apple'; ex[0x0110] = 'iPhone 14 Pro'; ex[0x0131] = 'iOS 17.4'
    ex[0x9003] = '2026:03:12 17:42:09'
    ifd = ex.get_ifd(0x8769); ifd[0x9003] = '2026:03:12 17:42:09'; ifd[0xA434] = 'iPhone 14 Pro back camera 6.86mm f/1.78'
    gps = ex.get_ifd(0x8825)
    gps[1] = 'N'; gps[2] = (30.0, 5.0, 28.536); gps[3] = 'E'; gps[4] = (31.0, 20.0, 24.612); gps[6] = 34.0
    im.save(out, 'JPEG', quality=90, exif=ex)


def page_for(b, hash_, wait_sel, viewport=DESK):
    ctx = b.new_context(viewport=viewport, device_scale_factor=1)
    page = ctx.new_page()
    page.on('console', lambda m: errors.append((hash_, m.type, m.text)) if m.type in ('error',) else None)
    page.on('pageerror', lambda e: errors.append((hash_, 'pageerror', str(e))))
    page.goto(BASE + '#' + hash_)
    page.wait_for_selector(wait_sel, timeout=20000)
    page.evaluate('document.fonts.ready')
    page.add_style_tag(content='.hdr{position:static!important}.corrbar{position:static!important}')
    time.sleep(1.5)
    return ctx, page


def shot(page, name, selector=None, full=False):
    path = os.path.join(OUT, f'ui-v2-{name}.png')
    if selector:
        page.locator(selector).first.scroll_into_view_if_needed()
        time.sleep(0.4)
        page.locator(selector).first.screenshot(path=path)
    else:
        page.screenshot(path=path, full_page=full)
    print('saved', path)


with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])

    # scene -> JPEG with real EXIF (GPS, device, time)
    ctx, page = page_for(b, f'/dossier/{SCAN_ID}', '.bbox')
    src = page.eval_on_selector('.evidence__img', 'e => e.src')
    ctx.close()
    ctx = b.new_context(viewport={'width': 1200, 'height': 800}); pg = ctx.new_page()
    pg.set_content(f'<body style="margin:0"><img src="{src}" width="1200" height="800"></body>'); time.sleep(0.5)
    pg.screenshot(path='/tmp/dyf-scene.png'); ctx.close()
    mk_jpeg('/tmp/dyf-scene.png', '/tmp/dyf-exif.jpg')

    # 1. zero-upload
    ctx, page = page_for(b, '/scan', '.drop')
    page.click('#local-sw')
    page.wait_for_selector('.drop--local')
    page.set_input_files('.drop--local input[type=file]', '/tmp/dyf-exif.jpg')
    page.wait_for_selector('.local__grid', timeout=15000)
    page.click('text=Show on map')
    page.wait_for_selector('.geomap .pin', timeout=20000)
    time.sleep(2.5)
    shot(page, 'zero-upload', full=True)
    ctx.close()

    # 2. printable report (screen render + real print emulation PDF)
    ctx, page = page_for(b, f'/dossier/{SCAN_ID}/report', '.rpt')
    time.sleep(0.8)
    shot(page, 'report', full=True)
    page.pdf(path='/tmp/dyf-report.pdf', format='A4', print_background=True)
    ctx.close()

    # 3. map + 6. geo clues + 4. fix-it (dossier)
    ctx, page = page_for(b, f'/dossier/{SCAN_ID}', '.dossier__geo')
    try:
        page.wait_for_selector('.geomap .pin', timeout=20000); time.sleep(2.5)
    except Exception as e:
        print('map did not render:', e)
    shot(page, 'map', '.dossier__geo .panel')
    shot(page, 'geoclues', '.geoclues')
    # tick two items for the fix-it screenshot
    labels = page.locator('.fixitem:not(.is-auto) .fixbox')
    labels.nth(0).check(); labels.nth(1).check()
    time.sleep(0.4)
    shot(page, 'fixit', '.fixit')
    # all checked -> green verdict
    labels.nth(2).check(); time.sleep(0.3)
    page.locator('.fixit').first.screenshot(path=os.path.join(OUT, 'ui-v2-fixit-safe.png'))
    ctx.close()

    # 7. correlation
    ctx, page = page_for(b, '/history', '.case')
    boxes = page.locator('.caserow .fixbox:not([disabled])')
    boxes.nth(0).check(); boxes.nth(1).check(); boxes.nth(2).check()
    page.click('text=Correlate')
    page.wait_for_selector('.corr', timeout=15000)
    try:
        page.wait_for_selector('.corr .geomap .pin', timeout=20000)
    except Exception:
        pass
    time.sleep(2.5)
    shot(page, 'correlation', '.corr')
    ctx.close()

    # error panels
    for code in ('429', '404'):
        ctx, page = page_for(b, f'/history?corr={code}', '.case')
        bx = page.locator('.caserow .fixbox:not([disabled])'); bx.nth(0).check(); bx.nth(1).check()
        page.click('text=Correlate'); page.wait_for_selector('.errpanel', timeout=8000)
        print('error panel', code, page.inner_text('.errpanel__code'))
        ctx.close()

    b.close()

print('CONSOLE ERRORS:', errors if errors else 'none')
