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
# Controlled catalog, test IPC persistence. No network or Windows calls.
bridge="""<script>window.saved={};let sample=[{id:101,russian:'Тестовая драма',name:'A',genres:[{name:'Драма'}],episodes:1},{id:102,russian:'Новая драма',name:'B',genres:[{name:'Драма'}],episodes:1,score:7},{id:103,russian:'Комедия',name:'C',genres:[{name:'Комедия'}],episodes:1,score:9}];window.anikai={load:async()=>({}),store:async(k,v)=>{window.saved[k]=JSON.parse(JSON.stringify(v))},details:async(id)=>sample.find(a=>a.id===id),catalogSnapshot:async()=>({list:sample,hasMore:false,errors:[],cached:[]})};</script>"""
html=html.replace('<script type="module">',bridge+'<script type="module">')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox']);page=browser.new_page(viewport={'width':1360,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_default_timeout(10000);page.set_content(html)
 page.get_by_role('button',name='Открыть Тестовая драма').click();page.get_by_label('Статус в медиатеке').select_option('Просмотрено');page.get_by_label('Ваша оценка').select_option('9');page.wait_for_function("window.saved.library?.['101']?.rating===9");page.get_by_label('Статус в медиатеке').select_option('Смотрю');assert page.get_by_label('Ваша оценка').input_value()=='9'
 page.locator('[data-view=library]').click();assert page.locator('#cards').inner_text().find('Ваша оценка: 9/10')>=0;page.locator('#libraryFilter').select_option('Просмотрено');assert page.locator('#cards .tile').count()==0;page.locator('#libraryFilter').select_option('Смотрю');assert page.locator('#cards .tile').count()==1
 page.locator('#navMore').click();page.locator('[data-view=recommendations]').click();page.wait_for_function("document.querySelector('#cards .recommend-reason')?.textContent.includes('драма')");assert page.locator('#cards .tile h3').first.inner_text()=='Новая драма';assert 'Тестовая драма' not in page.locator('#cards').inner_text();assert not errors,errors;page.screenshot(path=str(root/'tests/library-3.9.png'));browser.close();print('PASS: personal ratings, status preservation, library filtering and explained recommendations (mock catalog and IPC).')
