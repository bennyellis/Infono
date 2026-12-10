"""End-to-end check of the web simulator in headless Chromium (Playwright).
Usage: python3 simulator/web/tests/e2e.py [outdir]   (serves simulator/web/dist itself)"""
import http.server, json, os, socketserver, sys, threading, time
from functools import partial
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, 'dist')
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/infono-shots'
os.makedirs(OUT, exist_ok=True)

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = socketserver.TCPServer(('127.0.0.1', 0), partial(Quiet, directory=DIST))
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{port}/'
report = {}
errors = []

def drivers(page):
    return page.evaluate("() => (window.__infono.host.lastTelemetry?.tel?.drivers || []).map(d => 20*Math.log10(Math.max(1e-9, d.rms)))")

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required',
                                '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    ctx = b.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1, permissions=['microphone'])
    page = ctx.new_page()
    page.on('console', lambda m: errors.append(f'{m.type}: {m.text}') if m.type in ('error',) else None)
    page.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
    page.goto(URL)
    page.wait_for_selector('body.ready', timeout=20000)
    report['firmware'] = page.evaluate("() => window.__infono.host.version")
    if page.is_visible('#start-card .primary'): page.click('#start-card .primary')
    page.wait_for_function("() => window.__infono.host.running", timeout=10000)
    # music test tone 80 Hz -> low music drivers dominate
    page.evaluate("() => window.__infono.sources.startTest('sine','music',80,-18)")
    page.wait_for_timeout(1500)
    d = drivers(page); report['tone80_drivers_dB'] = [round(x, 1) for x in d]
    assert d[6] > d[8] + 20 and d[9] > d[11] + 20, 'low music drivers should dominate for 80 Hz'
    assert max(d[:6]) < -150, 'env drivers silent with no env input'
    page.evaluate("() => window.__infono.sources.startTest('sine','music',6000,-18)")
    page.wait_for_timeout(1000)
    d = drivers(page); report['tone6k_drivers_dB'] = [round(x, 1) for x in d]
    assert d[8] > d[6] + 20
    # mute music via protocol (UI button)
    page.click('#dial-1 .mute-btn'); page.wait_for_timeout(800)
    d = drivers(page); report['music_muted_drivers_dB'] = [round(x, 1) for x in d]
    assert max(d[6:]) < -100, 'muted music silences music drivers'
    page.click('#dial-1 .mute-btn'); page.wait_for_timeout(600)
    # pan full left
    page.evaluate("async () => { const P = window.__infono.P; await P.setMany([['MUS_PAN_ENABLE',1],['MUS_PAN_BALANCE',-100]]); }")
    page.wait_for_timeout(800)
    d = drivers(page); report['pan_left_R_minus_L_dB'] = round(max(d[9:12]) - max(d[6:9]), 1)
    assert max(d[9:12]) < max(d[6:9]) - 60
    page.evaluate("async () => { await window.__infono.P.setMany([['MUS_PAN_ENABLE',0],['MUS_PAN_BALANCE',0]]); }")
    # dial rotate via protocol updates volume
    v0 = page.evaluate("() => window.__infono.P.get('MUS_VOLUME')")
    page.evaluate("() => window.__infono.client.dialRotate(1, -2)"); page.wait_for_timeout(300)
    report['dial_rotate_volume'] = [v0, page.evaluate("() => window.__infono.P.get('MUS_VOLUME')")]
    # single press commits after the double-press window (control tick)
    page.evaluate("() => window.__infono.client.dialPress(0)"); page.wait_for_timeout(700)
    report['single_press_env_mute'] = page.evaluate("() => window.__infono.P.get('ENV_MUTE')")
    page.evaluate("() => window.__infono.P.set('ENV_MUTE', 0)")
    # mic (fake device) -> env channel active
    page.click('#mic-btn')
    tel = page.evaluate("() => new Promise(r => { let m = 0; const off = window.__infono.host.onTelemetry(t => { m = Math.max(m, t.tel.channels[0].inRms); }); setTimeout(() => { off(); r(m); }, 2500); })")
    report['mic_label'] = page.inner_text('#mic-status')
    report['mic_env_in_rms_dB'] = round(20 * __import__('math').log10(max(tel, 1e-9)), 1)
    report['perf'] = page.evaluate("() => window.__infono.host.lastTelemetry.perf")
    # scene
    page.evaluate("() => window.__infono.sources.stopTest()")
    page.click('[data-scene=airplane]'); page.wait_for_timeout(2500)
    report['airplane_env_in_dB'] = page.evaluate("() => 20*Math.log10(window.__infono.host.lastTelemetry.tel.channels[0].inRms)")
    shots = []
    def shot(name):
        page.wait_for_timeout(2500); path = f'{OUT}/{name}.png'; page.screenshot(path=path); shots.append(path)
    page.click('#fx-card summary'); page.click('#fx-eq summary'); page.wait_for_timeout(600)
    shot('virtual-exterior-dark')
    for v in ['xray', 'exploded', 'signal']:
        page.click(f'[data-view={v}]'); shot(f'virtual-{v}-dark')
    page.click('[data-view=exterior]')
    page.click('#theme-btn'); shot('virtual-exterior-light')
    page.click('[data-view=signal]'); shot('virtual-signal-light')
    page.click('#theme-btn'); page.click('[data-view=xray]')
    page.click('[data-mode=engineering]'); page.wait_for_timeout(500)
    page.evaluate("() => window.__infono.sources.startTest('sweep','music',440,-18)")
    page.click('#selftest-btn')
    page.wait_for_selector('.st-summary', timeout=60000)
    report['selftest_summary'] = page.inner_text('.st-summary')
    page.screenshot(path=f'{OUT}/engineering-full-dark.png', full_page=True); shots.append(f'{OUT}/engineering-full-dark.png')
    page.click('[data-mode=physical]'); page.click('#physical-card .primary'); page.wait_for_timeout(800)
    report['physical_result'] = page.inner_text('#ble-result'); shot('physical')
    # mobile
    m = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, permissions=['microphone'])
    mp = m.new_page(); mp.on('pageerror', lambda e: errors.append(f'mobile pageerror: {e}'))
    mp.goto(URL); mp.wait_for_selector('body.ready', timeout=20000); mp.wait_for_timeout(1200)
    mp.screenshot(path=f'{OUT}/mobile-dark.png'); shots.append(f'{OUT}/mobile-dark.png')
    mp.screenshot(path=f'{OUT}/mobile-dark-full.png', full_page=True); shots.append(f'{OUT}/mobile-dark-full.png')
    # inline single-file build + embed bridge
    ip = b.new_context(viewport={'width': 1200, 'height': 800}).new_page()
    ip.on('pageerror', lambda e: errors.append(f'inline pageerror: {e}'))
    ip.add_init_script("window.__msgs=[]; window.ReactNativeWebView={postMessage:(s)=>window.__msgs.push(JSON.parse(s))};")
    ip.goto(URL + 'infono-simulator.inline.html?embed=controls-hidden')
    ip.wait_for_function("() => window.__msgs.some(m => m.t === 'ready')", timeout=20000)
    # send HELLO from "RN" and expect a frame back
    ip.evaluate("""() => { const f=[0x49,0x4E,1,0,9,0,1,0,0,0]; let c=0xffff; for(const b of f){c^=b<<8; for(let i=0;i<8;i++) c = c&0x8000 ? ((c<<1)^0x1021)&0xffff : (c<<1)&0xffff;}
        f.push(c&255, c>>8); window.InfonoBridge.receive(JSON.stringify({t:'frame', b: btoa(String.fromCharCode(...f))})); }""")
    ip.wait_for_function("() => window.__msgs.some(m => m.t === 'frame')", timeout=5000)
    report['embed_ready'] = [m for m in ip.evaluate("() => window.__msgs") if m['t'] == 'ready']
    ip.evaluate("() => window.InfonoBridge.receive(JSON.stringify({t:'view', view:'engineering'}))")
    report['embed_view_engineering'] = ip.evaluate("() => document.body.dataset.mode")
    ip.screenshot(path=f'{OUT}/embedded-inline.png'); shots.append(f'{OUT}/embedded-inline.png')
    b.close()

report['console_errors'] = errors
report['screenshots'] = shots
print(json.dumps(report, indent=1))
srv.shutdown()
