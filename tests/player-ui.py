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
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox']);page=browser.new_page(viewport={'width':1360,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_default_timeout(10000);page.set_content(html);page.wait_for_function("typeof document.getElementById('offlineDemo')?.onclick==='function'");page.locator('#settingsOpen').click();page.locator('[data-jump=checkSection]').click();page.locator('#offlineDemo').click();page.wait_for_function("document.querySelector('#video').readyState>=2 && !document.querySelector('#playerChrome').hidden");
 page.locator('#playerPlay').click();page.wait_for_function("document.querySelector('#video').currentTime>0.5");assert page.evaluate("document.querySelector('#video').videoWidth")==480
 page.locator('#playerPlay').click();page.wait_for_function("document.querySelector('#video').paused");page.locator('#playerMute').click();assert page.evaluate("document.querySelector('#video').muted");page.locator('#playerMute').click();assert not page.evaluate("document.querySelector('#video').muted")
 page.locator('#playerVolume').evaluate("el=>{el.value='0.42';el.dispatchEvent(new Event('input',{bubbles:true}))}");assert abs(page.evaluate("document.querySelector('#video').volume")-.42)<.01
 page.locator('#playerSeek').evaluate("el=>{el.value='500';el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))}");page.wait_for_function("Math.abs(document.querySelector('#video').currentTime/document.querySelector('#video').duration-.5)<.05")
 page.locator('#playerFull').click();page.wait_for_function("document.fullscreenElement?.id==='playerStage'");page.locator('#playerOptions').click();assert page.locator('#playerOptionsPanel').is_visible();page.locator('#speed').select_option('1.5');assert page.evaluate("document.querySelector('#video').playbackRate")==1.5;page.locator('#captionSize').select_option('large');assert page.locator('#video').get_attribute('data-caption-size')=='large';page.screenshot(path=str(root/'tests/player-beta3.png'));page.locator('#playerOptions').click();assert not page.locator('#playerOptionsPanel').is_visible();page.locator('#playerFull').click();page.wait_for_function('!document.fullscreenElement');assert page.locator('#playerOptionsPanel').is_visible();page.locator('#speed').select_option('0.25');page.locator('#playerFull').click();page.wait_for_function("document.fullscreenElement?.id==='playerStage'");page.locator('#playerPlay').click();page.mouse.move(600,300);page.wait_for_function("document.querySelector('#playerStage').classList.contains('chrome-hidden')",timeout=6000);page.mouse.move(650,320);page.wait_for_function("!document.querySelector('#playerStage').classList.contains('chrome-hidden')");page.locator('#video').focus();page.keyboard.press('f');page.wait_for_function('!document.fullscreenElement');assert not errors,errors;browser.close();print('PASS: real local WebM, custom play/pause, mute, volume, seek, fullscreen controls, speed, subtitle size setting, auto-hide and F shortcut. HLS, Windows and actual subtitle rendering not tested.')
