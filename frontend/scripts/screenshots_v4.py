"""v4 case-file UI screenshots + behavioural checks against the MOCK build served with the production CSP.
Usage:  python3 scripts/serve_csp.py dist-mock 4173 &
        python3 scripts/screenshots_v4.py [base_url] [out_dir]
Writes docs/images/ui-v4-*.png and prints PASS/FAIL checks, console errors and CSP violations."""
import os, sys, time
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4173/'
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '..', '..', 'docs', 'images')
os.makedirs(OUT, exist_ok=True)
DESK = {'width': 1440, 'height': 900}
MOB = {'width': 390, 'height': 844}
MAIN = 'a3f9c2d1-7b4e-4c8a-9f21-5d6e8b0c1a77'
GYM = 'c71e04b9-2a5d-4f3e-8b6a-0e9d1f2c3b4a'
PARCEL = '5b2d8e1f-9c3a-4d7b-a6e5-1f0c2b3d4e5f'
errors, checks = [], []


def ok(name, cond, extra=''):
    checks.append((name, bool(cond), extra)); print(('PASS ' if cond else 'FAIL ') + name, extra)


def ctx_page(b, hash_, wait_sel, reduced=False, viewport=DESK, ctx=None):
    ctx = ctx or b.new_context(viewport=viewport, device_scale_factor=1, reduced_motion='reduce' if reduced else 'no-preference')
    page = ctx.new_page()
    page.on('console', lambda m: errors.append((hash_, m.type, m.text)) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append((hash_, 'pageerror', str(e))))
    page.goto(BASE + '#' + hash_)
    if wait_sel: page.wait_for_selector(wait_sel, timeout=20000)
    page.add_style_tag(content='.hdr{position:static!important}.corrbar{position:static!important}')
    return ctx, page


def shot(page, name, selector=None, full=False):
    path = os.path.join(OUT, f'ui-v4-{name}.png')
    if selector:
        loc = page.locator(selector).first
        loc.scroll_into_view_if_needed(); time.sleep(0.4); loc.screenshot(path=path)
    else:
        page.screenshot(path=path, full_page=full)
    print('saved', path)


def wait_count(page, sel, n, timeout=15):
    t = time.time() + timeout
    while time.time() < t:
        if page.locator(sel).count() >= n: return True
        time.sleep(0.15)
    raise TimeoutError(f'{sel} < {n}')


def lum(c):
    def f(v):
        v /= 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2])


CONTRAST_JS = """(sel) => {
  const out = [];
  const parse = (s) => { const m = s.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return {r:p[0],g:p[1],b:p[2],a:p[3] === undefined ? 1 : p[3]}; };
  const bgOf = (el) => { let stack = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a >= 1) break; } }
    let base = {r:5,g:7,b:10}; for (const c of stack.reverse()) base = {r: c.r*c.a + base.r*(1-c.a), g: c.g*c.a + base.g*(1-c.a), b: c.b*c.a + base.b*(1-c.a)}; return base; };
  document.querySelectorAll(sel).forEach((el) => { const cs = getComputedStyle(el); const fg = parse(cs.color); if (!fg || !el.textContent.trim()) return;
    const bg = bgOf(el); out.push({t: el.textContent.trim().slice(0, 24), fg: [fg.r, fg.g, fg.b], bg: [Math.round(bg.r), Math.round(bg.g), Math.round(bg.b)], size: parseFloat(cs.fontSize)}); });
  return out; }"""


def contrast_ok(page, sel, name, minimum=4.5):
    rows = page.evaluate(CONTRAST_JS, sel)
    worst = 99
    for r in rows:
        l1, l2 = lum(r['fg']), lum(r['bg'])
        worst = min(worst, (max(l1, l2) + 0.05) / (min(l1, l2) + 0.05))
    ok(f'contrast >= {minimum}: {name}', rows and worst >= minimum, f'worst {worst:.2f} over {len(rows)}')


def small_targets(page, sel):
    return page.evaluate("""(sel) => [...document.querySelectorAll(sel)].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 43.5 || r.width < 43.5); }).map(e => (e.className || e.tagName) + ' ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height))""", sel)


with sync_playwright() as p:
    b = p.chromium.launch()

    # ---------------- list ----------------
    ctx, page = ctx_page(b, '/history', '.folder')
    wait_count(page, '.folder__img', 6); time.sleep(1.2)
    ok('list: 8 folder cards', page.locator('.folders > li').count() == 8, str(page.locator('.folders > li').count()))
    ok('list: tab, stamp, status, chips present', page.locator('.folder__tab').count() == 8 and page.locator('.folder .cstamp').count() == 8 and page.locator('.cstatus').count() == 8 and page.locator('.folder__chip').count() >= 8)
    ok('list: statuses show OPEN and MITIGATED', page.locator('.cstatus--open').count() >= 1 and page.locator('.cstatus--mitigated').count() >= 1)
    ok('list: stamps are aria-hidden with text equivalent', page.locator('.folder .cstamp[aria-hidden=true]').count() == 8 and 'Stamp: CONFIDENTIAL' in page.inner_text('.folder__link:first-of-type') + page.evaluate("document.querySelector('.folder__link').textContent"))
    ok('list: multi-select checkbox labels kept', page.locator('.caserow .fixbox').count() == 8 and page.locator('.caserow label.sr-only').first.inner_text().startswith('Select case DYF-'))
    ok('list: no horizontal overflow', page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'))
    shot(page, 'list', '.history', full=False)
    page.screenshot(path=os.path.join(OUT, 'ui-v4-list.png'), full_page=True)
    contrast_ok(page, '.folder__hl, .folder__chip, .cstatus, .folder__tab, .folder__score, .folder__foot .small, .folder__of', 'list card text')
    contrast_ok(page, '.fchip, .ftool__l, .ftool__count', 'toolbar text')
    st = small_targets(page, '.ftool input, .ftool select, .fchip, .fixbox, .ftool button')
    ok('list: toolbar + checkbox targets >= 44px', not st, str(st))
    link_h = page.evaluate("document.querySelector('.folder__link').getBoundingClientRect().height")
    ok('list: card link tall enough', link_h >= 44)

    # filter / sort / search
    page.click('.fchip:has-text("high")')
    ok('filter: High chip -> 2 cards, aria-pressed', page.locator('.folders > li').count() == 2 and page.get_attribute('.fchip:has-text("high")', 'aria-pressed') == 'true', str(page.locator('.folders > li').count()))
    page.select_option('#f-sort', 'risk')
    first = page.locator('.folder__score').first.inner_text()
    ok('sort: highest risk first', first == '72', first)
    page.select_option('#f-sort', 'old')
    ok('sort: oldest first', page.locator('.folder__score').first.inner_text() == '72')
    page.select_option('#f-sort', 'new')
    ok('sort: newest first', page.locator('.folder__score').first.inner_text() == '64')
    page.select_option('#f-sort', 'risk')
    page.fill('#f-q', 'galaxy'); time.sleep(1.0)
    ok('search by device (lazy meta) finds the Samsung case', page.locator('.folders > li').count() == 1 and page.locator('.folder__score').first.inner_text() == '64', page.locator('.ftool__count').inner_text())
    shot(page, 'list-filtered', '.history')
    page.fill('#f-q', 'dyf-a3f9'); page.click('.fchip:has-text("all")'); time.sleep(0.4)
    ok('search by case ref (DYF-xxxx)', page.locator('.folders > li').count() == 1)
    page.fill('#f-q', 'vehicle'); time.sleep(1.2)
    ok('search by category', page.locator('.folders > li').count() >= 1, str(page.locator('.folders > li').count()))
    page.fill('#f-q', 'zzzz'); time.sleep(0.3)
    ok('empty filter result state', page.locator('.fempty').count() == 1 and 'No case files match' in page.inner_text('.fempty'))
    shot(page, 'list-empty-filter', '.fempty')
    page.click('.fempty .btn'); ok('clear filters restores all', page.locator('.folders > li').count() == 8)

    # keyboard: tab through toolbar, space on chip, select + correlate flow
    page.focus('#f-q'); page.keyboard.press('Tab'); page.keyboard.press('Tab')
    page.keyboard.press('Space')
    ok('keyboard: chips operable with Space', page.evaluate("document.activeElement.getAttribute('aria-pressed')") == 'true' and page.locator('.folders > li').count() == 2, page.evaluate("document.activeElement.textContent"))
    page.click('.fchip:has-text("all")')
    boxes = page.locator('.caserow .fixbox:not([disabled])')
    boxes.nth(0).check(); boxes.nth(1).check()
    ok('select flow: corr bar ready', 'ready' in page.inner_text('.corrbar__txt'))
    page.click('text=Correlate'); page.wait_for_selector('.cg__svg, .corr', timeout=15000)
    ok('correlate still works from the folder list', page.locator('.corr').count() >= 1)
    # focus visible on link
    page.focus('#f-sort'); page.keyboard.press('Tab')
    ok('focus ring on folder link (keyboard Tab from toolbar)', page.evaluate("document.activeElement.classList.contains('folder__link') || document.activeElement.classList.contains('fixbox')") and page.evaluate("getComputedStyle(document.activeElement).outlineStyle") == 'solid', page.evaluate("document.activeElement.className"))
    ctx.close()

    # skeleton
    ctx = b.new_context(viewport=DESK)
    pg = ctx.new_page(); pg.on('console', lambda m: errors.append(('skel', m.type, m.text)) if m.type == 'error' else None)
    pg.goto(BASE + '#/history?slowlist=1')
    try:
        pg.wait_for_selector('.skel--folder', timeout=2500); shot(pg, 'list-skeleton', '.folders--skel'); ok('skeleton folders shown while loading', True)
    except Exception: ok('skeleton folders shown while loading', False)
    ctx.close()

    # ---------------- dossier ----------------
    ctx, page = ctx_page(b, f'/dossier/{MAIN}', '.casehead')
    page.wait_for_selector('.ctl__item'); page.wait_for_selector('.prof__traits'); time.sleep(1.2)
    ok('header: case no, subject, opened', 'DYF-A3F9C2D1' in page.inner_text('.casehead__grid') and 'Photo owner, unnamed' in page.inner_text('.casehead__grid') and page.locator('.casehead__grid time').count() == 1)
    ok('header: CLASSIFIED stamp for CRITICAL (aria-hidden + text)', page.locator('.casehead .cstamp[aria-hidden=true]').first.inner_text() == 'CLASSIFIED' and 'CLASSIFIED' in page.inner_text('.casehead .sr-only'))
    shot(page, 'dossier-header', '.casehead')
    # status toggle persists
    ok('status starts OPEN', page.locator('.casehead .cstamp').nth(1).inner_text() == 'OPEN')
    page.focus('.casehead__grid .btn'); page.keyboard.press('Enter'); time.sleep(0.3)
    ok('status toggles to MITIGATED by keyboard', page.locator('.casehead .cstamp').nth(1).inner_text() == 'MITIGATED' and page.evaluate(f"localStorage.getItem('dyf:case-status:{MAIN}')") == 'MITIGATED')
    page.reload(); page.wait_for_selector('.casehead'); time.sleep(0.5)
    ok('status persisted after reload', page.locator('.casehead .cstamp').nth(1).inner_text() == 'MITIGATED')
    shot(page, 'dossier-header-mitigated', '.casehead')
    # exhibits
    page.wait_for_selector('.bbox__idx')
    ov = sorted(page.locator('.bbox__idx').all_inner_texts())
    fl = page.locator('.finding .exh').all_inner_texts()
    ok('exhibits: overlay letters match findings list', ov and all(f'EXHIBIT {x}' in fl for x in ov), f'{ov} vs {fl}')
    ok('exhibits: lettered A.. in severity order', fl[:3] == ['EXHIBIT A', 'EXHIBIT B', 'EXHIBIT C'], str(fl))
    page.locator('.atk').scroll_into_view_if_needed(); page.focus('.atk__body'); page.keyboard.press('Enter'); time.sleep(0.4)
    ok("attacker view: 'see Exhibit X' refs", 'see Exhibit A' in page.inner_text('.atk__lines') and 'see Exhibits' in page.inner_text('.atk__lines'), page.inner_text('.atk__lines')[-420:])
    # redaction
    ok('redaction: GPS + device are bars (no text in DOM)', page.locator('.meta .redact').count() == 2 and '30.09' not in page.inner_text('.meta'))
    ok('redaction: sensitive finding details are bars', page.locator('.finding .redact-block').count() >= 3)
    ok('redaction: bar has text alternative', 'Redacted' in (page.get_attribute('.meta .redact', 'aria-label') or ''))
    shot(page, 'redaction', '.panel--verdict')
    page.click('text=Reveal redacted values')
    ok('redaction: reveal toggle shows own values', page.locator('.meta .redact').count() == 0 and '30.09126' in page.inner_text('.meta') and page.get_attribute('.btn--toggle', 'aria-pressed') == 'true')
    page.click('text=Reveal redacted values')
    # profile + timeline
    ok('profile: API profile with confidence bars', page.locator('.trait').count() == 7 and page.locator('.trait__bars').count() == 7 and 'DERIVED' not in page.inner_text('.prof__tag'))
    ok('profile: heading', 'What a stranger could infer about you' in page.inner_text('.prof h2'))
    shot(page, 'profile', '.prof')
    items = page.locator('.ctl__item')
    ok('timeline: entries with icons + times', items.count() >= 8 and page.locator('.ctl__ico svg').count() == items.count() and page.locator('.ctl time').count() >= 2, str(items.count()))
    shot(page, 'timeline', '.ctl')
    contrast_ok(page, '.ctl__txt, .ctl__top b, .trait__k, .trait__v span, .prof__sum, .prof__tag, .exh, .casehead__grid dt, .casehead__grid dd', 'dossier case UI text')
    st = small_targets(page, '.casehead .btn, .notes .btn, .notes__ta')
    ok('dossier: new buttons >= 44px', not st, str(st))
    # notes
    ta = page.locator('#case-notes'); ta.scroll_into_view_if_needed()
    ok('notes: maxlength 1000 + label', ta.get_attribute('maxlength') == '1000' and page.locator('label[for=case-notes]').count() == 1)
    ta.fill('Fix the pass first <img src=x onerror=alert(1)> <b>bold</b>\nthen the sign.'); time.sleep(0.9)
    ok('notes: saved to localStorage per scanId', 'Fix the pass first' in (page.evaluate(f"localStorage.getItem('dyf:case-notes:{MAIN}')") or ''))
    ok('notes: local-only note shown', 'never uploaded' in page.inner_text('.notes'))
    reqs = []
    page.on('request', lambda r: reqs.append((r.method, r.url)))
    ta.fill('x' * 1500); time.sleep(0.6)
    ok('notes: capped at 1000 chars', len(ta.input_value()) == 1000)
    ta.fill('Fix the pass first <img src=x onerror=alert(1)> <b>bold</b>\nthen the sign.'); time.sleep(0.9)
    ok('notes: no network on save', not [r for r in reqs if r[0] != 'GET'], str(reqs[-3:]))
    shot(page, 'notes', '.notes')
    page.reload(); page.wait_for_selector('#case-notes'); time.sleep(0.4)
    ok('notes: restored after reload', 'then the sign.' in page.locator('#case-notes').input_value())
    # report: notes only when ticked
    page.goto(BASE + f'#/dossier/{MAIN}/report'); page.wait_for_selector('.rpt'); time.sleep(0.4)
    cb = page.locator('.rpt-toggle:has-text("case notes") input')
    ok('report: notes checkbox default off, notes absent', not cb.is_checked() and page.locator('.rpt__notes').count() == 0)
    cb.check(); time.sleep(0.2)
    txt = page.inner_text('.rpt__notes')
    ok('report: notes appear as plain text when ticked', 'onerror' in txt and page.locator('.rpt__notes img, .rpt__notes b').count() == 0, txt[:60])
    ok('report: exhibit letters + classification', 'EXHIBIT' in page.inner_text('.rpt__tbl--f thead').upper() and 'CLASSIFIED' in page.inner_text('.rpt__head'))
    ctx.close()

    # variants: derived profile, no GPS etc
    ctx, page = ctx_page(b, f'/dossier/{PARCEL}', '.casehead'); page.wait_for_selector('.prof__traits'); time.sleep(0.8)
    ok('parcel (MEDIUM): RESTRICTED + derived profile + no findingIds refs', page.locator('.casehead .cstamp').first.inner_text() == 'RESTRICTED' and 'DERIVED' in page.inner_text('.prof__tag') and page.locator('.trait').count() >= 1)
    ok('derived profile shows no raw values', 'flat' not in page.inner_text('.prof__traits').lower() and 'surname' not in page.inner_text('.prof__traits').lower(), page.inner_text('.prof__traits')[:200])
    shot(page, 'profile-derived', '.prof')
    ctx.close()
    ctx, page = ctx_page(b, f'/dossier/{GYM}', '.casehead'); page.wait_for_selector('.prof__traits'); time.sleep(0.8)
    t = page.inner_text('.prof__traits')
    ok('gym (HIGH): derived profile says location from geo clue / device, status MITIGATED seeded', 'DERIVED' in page.inner_text('.prof__tag') and page.locator('.casehead .cstamp').nth(1).inner_text() == 'MITIGATED', t[:120])
    page.locator('.atk').scroll_into_view_if_needed(); page.focus('.atk__body'); page.keyboard.press('Enter'); time.sleep(0.3)
    ok('gym: partial findingIds -> some refs only', page.inner_text('.atk__lines').count('see Exhibit') == 2, str(page.inner_text('.atk__lines').count('see Exhibit')))
    ctx.close()
    ctx, page = ctx_page(b, '/dossier/e8f7a6b5-4c3d-4e2f-9a1b-0c9d8e7f6a5b', '.casehead'); time.sleep(0.8)
    ok('sunset (LOW): ROUTINE stamp', page.locator('.casehead .cstamp').first.inner_text() == 'ROUTINE')
    ctx.close()
    ctx, page = ctx_page(b, '/dossier/0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', '.casehead'); time.sleep(0.8)
    ok('failed scan renders (UNRATED)', page.locator('.casehead .cstamp').first.inner_text() == 'UNRATED' and page.locator('.alert').count() == 1)
    ctx.close()

    # v3 features intact (smoke)
    ctx, page = ctx_page(b, f'/dossier/{MAIN}', '.gauge'); time.sleep(3.2)
    ok('v3 intact: gauge, slider, map/geo, fix-it, burn, share, report link', page.text_content('.gauge__num') == '87' and page.get_attribute('.compare', 'role') == 'slider' and page.locator('.fixit').count() == 1 and page.locator('.geoclues').count() == 1 and page.locator('.burn').count() == 1 and page.locator('.share').count() == 1 and page.locator('a:has-text("Printable report")').count() == 1)
    ctx.close()

    # ---------------- reduced motion ----------------
    for hash_, sel in (('/history', '.folder__img'), (f'/dossier/{MAIN}', '.ctl__item')):
        ctx, page = ctx_page(b, hash_, '.folder' if 'history' in hash_ else '.gauge', reduced=True)
        page.wait_for_selector(sel, timeout=15000); time.sleep(1.0)
        running = page.evaluate("() => document.getAnimations().filter(a => a.playState === 'running' && a.effect && a.effect.getComputedTiming().iterations === Infinity).map(a => a.animationName || a.id)")
        ok(f'RM: no infinite animations on {hash_.split("/")[1]}', not running, str(running))
        anim = page.evaluate("() => [...document.querySelectorAll('.cstamp, .folders > li')].map(e => getComputedStyle(e).animationName).filter(n => n && n !== 'none')")
        ok(f'RM: stamps / folder entrance disabled on {hash_.split("/")[1]}', not anim, str(anim))
        if 'history' in hash_:
            ok('RM: folder hover does not move', page.evaluate("(() => { const a = document.querySelector('.folder__link'); a.dispatchEvent(new MouseEvent('mouseover')); return getComputedStyle(a).transitionDuration })()") not in ('0.2s', '0.2s, 0.15s, 0.2s'))
        ctx.close()

    # ---------------- mobile ----------------
    ctx, page = ctx_page(b, '/history', '.folder', viewport=MOB)
    wait_count(page, '.folder__img', 2); time.sleep(0.8)
    ok('mobile list: no horizontal overflow', page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'))
    shot(page, 'mobile-list', None)
    page.screenshot(path=os.path.join(OUT, 'ui-v4-mobile.png'), full_page=False)
    ctx.close()
    ctx, page = ctx_page(b, f'/dossier/{MAIN}', '.casehead', viewport=MOB); page.wait_for_selector('.ctl__item'); time.sleep(1.5)
    ok('mobile dossier: no horizontal overflow', page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'))
    shot(page, 'mobile-dossier-header', '.casehead')
    shot(page, 'mobile-dossier-case', '.dossier__case')
    page.screenshot(path=os.path.join(OUT, 'ui-v4-mobile-dossier.png'), full_page=True)
    ctx.close()
    b.close()

print('CONSOLE ERRORS:', errors if errors else 'none')
bad = [c for c in checks if not c[1]]
print('CHECKS FAILED:', bad if bad else 'none')
