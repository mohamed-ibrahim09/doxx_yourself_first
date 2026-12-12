"""v3 motion-design screenshots + behavioural checks against the MOCK build served with the production CSP.
Usage:  python3 scripts/serve_csp.py dist-mock 4173 &
        python3 scripts/screenshots_v3.py [base_url] [out_dir]
Writes docs/images/ui-v3-*.png (+ .gif frame strips) and prints console errors / reduced-motion / keyboard checks."""
import os, sys, time, io
from PIL import Image
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4173/'
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '..', '..', 'docs', 'images')
os.makedirs(OUT, exist_ok=True)
DESK = {'width': 1440, 'height': 900}
SCAN_ID = 'a3f9c2d1-7b4e-4c8a-9f21-5d6e8b0c1a77'
errors, checks = [], []


def ok(name, cond, extra=''):
    checks.append((name, bool(cond), extra)); print(('PASS ' if cond else 'FAIL ') + name, extra)


def ctx_page(b, hash_, wait_sel, reduced=False, viewport=DESK):
    ctx = b.new_context(viewport=viewport, device_scale_factor=1, reduced_motion='reduce' if reduced else 'no-preference')
    page = ctx.new_page()
    page.on('console', lambda m: errors.append((hash_, m.type, m.text)) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append((hash_, 'pageerror', str(e))))
    page.goto(BASE + '#' + hash_)
    if wait_sel: page.wait_for_selector(wait_sel, timeout=20000)
    page.add_style_tag(content='.hdr{position:static!important}.corrbar{position:static!important}')
    return ctx, page


def shot(page, name, selector=None, full=False):
    path = os.path.join(OUT, f'ui-v3-{name}.png')
    if selector:
        loc = page.locator(selector).first
        loc.scroll_into_view_if_needed(); time.sleep(0.3); loc.screenshot(path=path)
    else:
        page.screenshot(path=path, full_page=full)
    print('saved', path)


def frames_gif(page, selector, name, n=14, gap=0.12, width=760):
    """Capture n frames of an element and write a GIF."""
    loc = page.locator(selector).first
    imgs = []
    for _ in range(n):
        im = Image.open(io.BytesIO(loc.screenshot(type='jpeg', quality=60))).convert('RGB')
        im.thumbnail((width, 10000)); imgs.append(im); time.sleep(gap)
    path = os.path.join(OUT, f'ui-v3-{name}.gif')
    imgs[0].save(path, save_all=True, append_images=imgs[1:], duration=int(gap * 1000) + 60, loop=0, optimize=True)
    print('saved', path)


with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])

    # source photo for the upload flow
    ctx, page = ctx_page(b, f'/dossier/{SCAN_ID}', '.evidence__img')
    src = page.eval_on_selector('.evidence__img', 'e => e.src'); ctx.close()
    ctx = b.new_context(viewport={'width': 1200, 'height': 800}); pg = ctx.new_page()
    pg.set_content(f'<body style="margin:0"><img src="{src}" width="1200" height="800"></body>'); time.sleep(0.4)
    pg.screenshot(path='/tmp/dyf-v3-photo.png'); ctx.close()
    Image.open('/tmp/dyf-v3-photo.png').convert('RGB').save('/tmp/dyf-v3-photo.jpg', quality=90)

    # ---- 7. landing hook + dropzone ----
    ctx, page = ctx_page(b, '/', '.hero3'); time.sleep(3.2)
    shot(page, 'landing')
    first = page.inner_text('.hero3__line')
    time.sleep(7)
    ok('landing hero cycles examples', page.inner_text('.hero3bar, .hero3__bar em') != '' and page.inner_text('.hero3__bar em') != 'stranger-view · example 1/6', page.inner_text('.hero3__bar em'))
    page.evaluate("""() => { const dt = new DataTransfer(); dt.items.add(new File(['x'], 'a.jpg', {type:'image/jpeg'}));
        window.dispatchEvent(new DragEvent('dragenter', {dataTransfer: dt, bubbles: true})); }""")
    time.sleep(0.6)
    ok('dropzone armed on window drag', page.locator('.dropzone.is-armed').count() == 1)
    shot(page, 'dropzone-armed', '.dropzone')
    page.evaluate("""() => { const dt = new DataTransfer(); dt.items.add(new File(['x'], 'a.jpg', {type:'image/jpeg'}));
        document.querySelector('.dropzone').dispatchEvent(new DragEvent('dragenter', {dataTransfer: dt, bubbles: true})); }""")
    time.sleep(0.7)
    ok('dropzone reacts when over', page.locator('.dropzone.is-drag').count() == 1)
    shot(page, 'dropzone-over', '.dropzone')
    ctx.close()

    # ---- 1. scan sequence: analyzing view, then dossier reveal ----
    ctx, page = ctx_page(b, '/scan', '.drop')
    page.set_input_files('.drop input[type=file]', '/tmp/dyf-v3-photo.jpg')
    page.wait_for_selector('.seqsteps', timeout=15000)
    time.sleep(2.6)
    shot(page, 'scan-analyzing', '.scanning')
    ok('ticker holds last step until ready', page.locator('.seqsteps li.is-now').count() == 1 and page.locator('.seqsteps li.is-done').count() < 5, page.inner_text('.seqticker__cap'))
    page.wait_for_selector('.seq', timeout=20000)          # dossier opened with reveal
    ok('reveal runs on first dossier open', True)
    time.sleep(1.0)
    shot(page, 'scan-sequence', '.panel--evidence')
    page.wait_for_selector('.seq', state='detached', timeout=30000)
    time.sleep(0.5)
    ok('chips all lit after reveal', page.locator('.srcchip.is-lit').count() == page.locator('.srcchip').count())
    ok('replay button present', page.locator('text=Replay scan').count() == 1)
    ctx.close()

    # ---- replay: blur phase + GIF, then crossfade path ----
    ctx, page = ctx_page(b, f'/dossier/{SCAN_ID}', '.gauge'); time.sleep(0.4)
    page.click('text=Replay scan'); page.wait_for_selector('.seq')
    import threading
    gif_done = {}
    frames = []
    loc = page.locator('.panel--evidence').first
    t_end = time.time() + 9
    blur_shot = False
    while time.time() < t_end and page.locator('.seq').count():
        im = Image.open(io.BytesIO(loc.screenshot(type='jpeg', quality=55))).convert('RGB'); im.thumbnail((720, 9999)); frames.append(im)
        if not blur_shot and page.locator('.seq.is-blur').count():
            time.sleep(0.8); shot(page, 'scan-blur', '.panel--evidence'); blur_shot = True
    frames[0].save(os.path.join(OUT, 'ui-v3-scan-sequence.gif'), save_all=True, append_images=frames[::2][1:], duration=140, loop=0, optimize=True)
    ok('blur phase reached (backdrop blur boxes)', blur_shot)
    ctx.close()
    ctx, page = ctx_page(b, f'/dossier/{SCAN_ID}?fx=safe', '.gauge'); time.sleep(0.4)
    page.click('text=Replay scan'); page.wait_for_selector('.seq .seq__safe'); page.wait_for_selector('.seq.is-blur'); time.sleep(0.9)
    shot(page, 'scan-crossfade', '.panel--evidence')
    ctx.close()

    # ---- 2/3/4: dossier on its own (no reveal), gauge, terminal, compare, burn ----
    ctx, page = ctx_page(b, f'/dossier/{SCAN_ID}', '.gauge')
    time.sleep(0.5)
    mid = page.locator('.gauge').first.screenshot(); Image.open(io.BytesIO(mid)).save(os.path.join(OUT, 'ui-v3-gauge-mid.png'))
    time.sleep(2.6)
    shot(page, 'gauge', '.panel--verdict')
    ok('gauge ends at score + CRITICAL shake class', page.text_content('.gauge__num') == '87' and page.locator('.gauge.is-crit').count() == 1, page.text_content('.gauge__lvl'))
    frames_gif(page, '.gauge', 'gauge', n=16, gap=0.1, width=300) if False else None

    page.locator('.atk').scroll_into_view_if_needed(); time.sleep(1.6)
    shot(page, 'terminal-typing', '.atk')
    ok('terminal typing in progress', page.locator('.atk__body.is-typing').count() == 1)
    # keyboard skip
    page.focus('.atk__body'); page.keyboard.press('Enter'); time.sleep(0.4)
    ok('typewriter skipped by key', page.locator('.atk__body.is-typing').count() == 0 and 'Verdict' in page.inner_text('.atk__lines'))
    shot(page, 'terminal', '.atk')

    # slider: intro, then keyboard
    page.locator('.compare').scroll_into_view_if_needed(); time.sleep(0.5)
    page.wait_for_selector('.compare.is-intro', timeout=5000)
    frames_gif(page, '.compare', 'before-after', n=14, gap=0.15, width=700)
    page.wait_for_selector('.compare:not(.is-intro)', timeout=6000)
    time.sleep(0.4)
    shot(page, 'before-after', '.panel:has(.compare)')
    page.focus('.compare')
    v0 = int(page.get_attribute('.compare', 'aria-valuenow'))
    page.keyboard.press('ArrowRight'); page.keyboard.press('ArrowRight')
    v1 = int(page.get_attribute('.compare', 'aria-valuenow'))
    page.keyboard.press('End'); v2 = int(page.get_attribute('.compare', 'aria-valuenow'))
    page.keyboard.press('Home'); v3 = int(page.get_attribute('.compare', 'aria-valuenow'))
    ok('slider keyboard (arrows/End/Home) unchanged', v1 == v0 + 4 and v2 == 100 and v3 == 0, f'{v0}->{v1}->{v2}->{v3}')
    ok('slider role + name', page.get_attribute('.compare', 'role') == 'slider' and bool(page.get_attribute('.compare', 'aria-label')))

    # burn: confirmation first, API only after animation
    calls = []
    page.on('request', lambda r: calls.append(r.url))
    page.click('.panel--actions .burn .btn--danger')
    page.wait_for_selector('dialog[open]')
    page.locator('dialog[open] .btn--danger').click()
    t0 = time.time()
    page.wait_for_selector('.burnfx', timeout=3000)
    frames_gif(page, '.panel--evidence', 'burn', n=14, gap=0.12, width=640)
    shot(page, 'burn', '.panel--evidence')
    page.wait_for_selector('.burnfx', state='detached', timeout=10000)
    ok('burn: original removed after animation', page.locator('.burned').count() == 1 and (time.time() - t0) > 1.5, f'{time.time()-t0:.1f}s')
    ctx.close()

    # ---- 6. correlation graph ----
    ctx, page = ctx_page(b, '/history', '.case')
    boxes = page.locator('.caserow .fixbox:not([disabled])')
    boxes.nth(0).check(); boxes.nth(1).check(); boxes.nth(2).check(); boxes.nth(3).check()
    page.click('text=Correlate')
    page.wait_for_selector('.cg__svg', timeout=15000); time.sleep(3.5)
    shot(page, 'correlation-graph', '.corr__graph')
    ok('graph has text list equivalent', page.locator('.cg__list li').count() >= 3, str(page.locator('.cg__list li').count()))
    frames_gif(page, '.cg__svg', 'correlation-graph', n=12, gap=0.15, width=700) if False else None
    ctx.close()

    # ---- reduced motion ----
    ctx, page = ctx_page(b, f'/dossier/{SCAN_ID}', '.gauge', reduced=True); time.sleep(0.6)
    ok('RM: gauge final immediately', page.text_content('.gauge__num') == '87')
    ok('RM: terminal full text immediately', 'Verdict' in page.inner_text('.atk__lines') and page.locator('.atk__skip').count() == 0)
    ok('RM: no reveal / replay button', page.locator('.seq').count() == 0 and page.locator('text=Replay scan').count() == 0)
    running = page.evaluate("() => document.getAnimations().filter(a => a.playState === 'running' && a.effect && a.effect.getComputedTiming().iterations === Infinity).map(a => a.animationName || a.id || a.constructor.name)")
    ok('RM: no infinite animations running on dossier', len(running) == 0, str(running))
    page.locator('.compare').scroll_into_view_if_needed(); time.sleep(0.5)
    ok('RM: slider no intro', page.locator('.compare.is-intro').count() == 0 and page.get_attribute('.compare', 'aria-valuenow') == '50')
    shot(page, 'reduced-motion', '.dossier__top')
    ctx.close()
    ctx, page = ctx_page(b, '/', '.hero3', reduced=True); time.sleep(0.5)
    ok('RM: landing hero static, paused', page.locator('.hero3__ctl button').first.inner_text().startswith('Play') and len(page.inner_text('.hero3__line')) > 20)
    ctx.close()

    # ---- mobile spot-check ----
    ctx, page = ctx_page(b, '/', '.hero3', viewport={'width': 390, 'height': 844}); time.sleep(2)
    ok('mobile: no horizontal overflow', page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'))
    shot(page, 'landing-mobile')
    ctx.close()
    b.close()

print('CONSOLE ERRORS:', errors if errors else 'none')
bad = [c for c in checks if not c[1]]
print('CHECKS FAILED:', bad if bad else 'none')
