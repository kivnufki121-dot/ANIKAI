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
bridge="""<script>window.calls=[];window.offline=false;window.anikai={load:async()=>({}),store:async()=>{},multiCatalog:async()=>({}),catalogSnapshot:async(mode,q)=>{window.calls.push({mode,q});if(window.offline)throw Error('offline');return {list:[{id:7,russian:q.genreKey==='romance'?'Романтический тестовый тайтл':'Тестовый тайтл',name:'Fixture',kind:q.kind||'tv',aired_on:q.season||'2024'}],hasMore:true,errors:[],cached:[]}}};</script>"""
html=html.replace('<script type="module">',bridge+'<script type="module">')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox']);page=browser.new_page(viewport={'width':1360,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_default_timeout(10000);page.set_content(html);page.wait_for_function("window.calls?.length>0");page.locator('#categoriesOpen').click();page.locator('[data-genre=romance]').click();page.wait_for_function("window.calls.at(-1).q.genreKey==='romance' && document.querySelector('#cards').textContent.includes('Романтический тестовый тайтл')");assert page.locator('#genre').input_value()=='romance';assert page.locator('[data-genre=romance]').get_attribute('aria-pressed')=='true';page.locator('#kind').select_option('movie');page.locator('#year').fill('2025');page.locator('#year').press('Tab');page.wait_for_function("window.calls.at(-1).q.kind==='movie' && window.calls.at(-1).q.season==='2025'");page.locator('#next').click();page.wait_for_function("window.calls.at(-1).q.page==='2' && window.calls.at(-1).q.genreKey==='romance'");page.screenshot(path=str(root/'tests/categories-4.0.png'));page.locator('#resetFilters').click();page.wait_for_function("window.calls.at(-1).q.page==='1' && !window.calls.at(-1).q.genreKey && !window.calls.at(-1).q.kind && !window.calls.at(-1).q.season");page.evaluate('window.offline=true');page.locator('#categoriesOpen').click();page.locator('[data-genre=horror]').click();page.wait_for_function("document.querySelector('#catalogStatus').textContent.includes('встроенная подборка')");assert page.locator('#cards .tile').count()==0;page.locator('[data-view=favorites]').click();assert not page.locator('#categoriesPanel').is_visible();assert not errors,errors;browser.close();print('PASS: category click, combined format/year, pagination, reset, offline state, navigation. API mocked.')
