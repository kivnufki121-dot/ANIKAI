"""Test the direct application's boot code and UI in Chromium with local data URLs.
The browser environment blocks navigation even to loopback. For this test only,
CSP is removed and module/media URLs are remapped to inline data URLs. Electron
protocol, HLS and Windows are not tested by this harness.
"""
from pathlib import Path
import base64,re
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1];dist=root/'direct-app/dist'
def data(mime,content): return 'data:'+mime+';base64,'+base64.b64encode(content).decode()
media=data('text/javascript', (dist/'media-tools.mjs').read_bytes())
clip=data('video/webm',(dist/'test-video.webm').read_bytes())
controller=(dist/'controller.js').read_text().replace('./media-tools.mjs',media).replace('./test-video.webm',clip)
from module_data import module_bytes
for m in dist.glob('*.mjs'):
 if m.name not in ['boot.mjs','media-tools.mjs']: controller=controller.replace('./'+m.name,data('text/javascript',module_bytes(m)))
boot=(dist/'boot.mjs').read_text().replace('./controller.js',data('text/javascript',controller.encode()))
html=(dist/'index.html').read_text();html=re.sub(r'<meta http-equiv="Content-Security-Policy"[^>]+>','',html);html=html.replace('<link rel="stylesheet" href="./style.css">','<style>'+(dist/'style.css').read_text()+'</style>').replace('<script src="./hls.min.js"></script>','<script>window.fetch=()=>Promise.reject(Error("offline test"));</script>').replace('<script type="module" src="./boot.mjs"></script>','<script type="module">'+boot+'</script>')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox']);page=browser.new_page(viewport={'width':1360,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_default_timeout(10000);page.set_content(html);page.wait_for_function("typeof document.getElementById('offlineDemo')?.onclick==='function'");page.locator('#settingsOpen').click();page.locator('[data-jump=checkSection]').click();page.locator('#offlineDemo').click();page.wait_for_function("document.querySelector('#video').readyState>=2");page.evaluate("document.querySelector('#video').play()");page.wait_for_function("document.querySelector('#video').currentTime>0.5");assert page.evaluate("document.querySelector('#video').videoWidth") ==480;page.locator('#fullscreenToggle').click();page.wait_for_function("document.fullscreenElement?.id==='playerStage'");page.evaluate('document.exitFullscreen()');page.wait_for_function('!document.fullscreenElement');assert not errors,errors;page.screenshot(path=str(root/'tests/fullscreen-beta3.png'));browser.close();print('PASS: direct boot module, remapped module URLs and real local WebM and video fullscreen enter/exit. Electron protocol/HLS/Windows not tested.')
