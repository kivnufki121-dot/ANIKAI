"""Test the direct application's boot code and UI in Chromium with local data URLs.
The browser environment blocks navigation even to loopback. For this test only,
CSP is removed and module/media URLs are remapped to inline data URLs. Electron
protocol, HLS and Windows are not tested by this harness.
"""
from pathlib import Path
import base64,re,json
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
# Mocked API response, does not contact YummyAnime. No actual token or content.
bridge="""<script>window.anikai={load:async()=>({favorites:{'yummy-42':{id:'yummy-42',provider:'yummy',alias:'test-title',russian:'Тестовый тайтл',episodes:2}}}),store:async()=>{},catalogSnapshot:async()=>({list:[],hasMore:false,errors:[],cached:[]}),pickVideos:async()=>[{id:'test1',name:'01.webm',url:'anikai-media://test1/video'},{id:'test2',name:'02.webm',url:'anikai-media://test2/video'}],openYummy:async(alias)=>{window.openedAlias=alias},awake:async()=>{}};</script>"""
html=html.replace('<script type="module">',bridge+'<script type="module">')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox']);page=browser.new_page(viewport={'width':1360,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept());page.set_default_timeout(10000);page.set_content(html);page.wait_for_function("typeof document.getElementById('yummyOpen')?.onclick==='function'");page.locator('[data-view="favorites"]').click();page.locator('.tile').first.click();page.wait_for_function("document.getElementById('episodes').children.length===2");assert page.locator('#yummyToken').count()==0;page.locator('#yummyDetail').click();page.wait_for_function("window.openedAlias==='test-title'");
 src={'provider':'Test','studio':'A','type':'file','url':'https://example.com/test.mp4'};m={'version':2,'title':'Тест','episodes':[{'ordinal':1,'sources':[src,{**src,'studio':'B'}]},{'ordinal':3,'sources':[src]}]};payload={'name':'season.json','mimeType':'application/json','buffer':json.dumps(m).encode()};page.locator('#providerFile').set_input_files(payload);page.wait_for_function("document.getElementById('dub').options.length===2");assert page.locator('#episodes button').count()==3;page.locator('#episodes button').nth(2).click();assert page.locator('#epInfo').inner_text()=='Выбрана серия 3 из 3';assert page.locator('#dub').locator('option').count()==1;page.locator('#providerFile').set_input_files(payload);page.wait_for_function("document.getElementById('playerStatus').textContent.includes('Добавлено источников: 0')");
 page.locator('#localSeason').click();page.locator('#localStart').fill('4');page.locator('#localStudio').fill('Русская студия');page.locator('#localSeasonForm button[type=submit]').click();page.wait_for_function("document.querySelectorAll('#episodes button').length===5");assert page.locator('#episodes button').count()==5;assert page.locator('#dub').inner_text().find('Русская студия')>=0;page.locator('#nextEp').click();assert page.locator('#epInfo').inner_text()=='Выбрана серия 5 из 5';assert not errors,errors;page.screenshot(path=str(root/'tests/season-3.8.png'));browser.close();print('PASS: season import, duplicate prevention, local season mapping and navigation (mock IPC; no online streams).')
