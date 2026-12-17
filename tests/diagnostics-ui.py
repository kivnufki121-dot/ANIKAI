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
# IPC is mocked; validates visible cached state, diagnostic messages and cache clearing.
bridge="""<script>window.anikai={load:async()=>({}),store:async()=>{},catalogSnapshot:async()=>({list:[{id:1,russian:'Сохранённый тайтл',name:'Cached title',aired_on:'2024',kind:'tv'}],hasMore:false,errors:['AniLiberty: недоступен'],cached:[{name:'Shikimori',at:1735689600000}]}),diagnostics:async()=>[{name:'Shikimori',ok:false,code:'DNS',error:'DNS',ms:10}],probeEpisodes:async()=>({ok:true,code:'EPISODES_AVAILABLE',episodes:2,qualities:[480,720],stage:'episodes',examined:1}),clearCatalogCache:async()=>{window.didClear=true}};</script>"""
html=html.replace('<script type="module">',bridge+'<script type="module">')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox']);page=browser.new_page(viewport={'width':1360,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html);page.wait_for_function("document.getElementById('catalogStatus').textContent.includes('Сохранённый каталог')");assert 'Shikimori' in page.locator('#catalogStatus').inner_text();assert 'Сохранённый тайтл' in page.locator('#cards').inner_text();page.screenshot(path=str(root/'tests/diagnostics-3.6.png'));page.locator('#settingsOpen').click();page.locator('#diagnostics').click();page.wait_for_function("document.getElementById('diagnosticsResult').textContent.includes('DNS')");page.locator('#checkEpisodes').click();page.wait_for_function("document.getElementById('diagnosticsResult').textContent.includes('480p, 720p')");assert 'ещё не проверена' in page.locator('#diagnosticsResult').inner_text();page.locator('#clearCatalogCache').click();page.wait_for_function('window.didClear===true');assert 'Медиатека сохранена' in page.locator('#diagnosticsResult').inner_text();assert not errors,errors;browser.close();print('PASS: cached catalog, API diagnostics, episode link diagnostics, cache clearing (mocked IPC).')
