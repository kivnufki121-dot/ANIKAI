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
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox']);page=browser.new_page(viewport={'width':1360,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_default_timeout(10000);page.set_content(html);page.wait_for_function("window.calls?.length>0");page.locator('#categoriesOpen').click();page.locator('[data-genre=romance]').click();page.locator('[data-genre=action]').click();page.wait_for_function("window.calls.at(-1).q.genreKeys==='action,romance'");page.locator('#genreMode').select_option('exclude');page.locator('[data-genre=horror]').click();page.wait_for_function("window.calls.at(-1).q.excludeGenreKeys==='horror'");assert page.locator('[data-genre=horror]').get_attribute('class').find('excluded')>=0;assert page.locator('[data-genre=romance]').get_attribute('aria-pressed')=='true';assert page.locator('#genreSummary').inner_text()=='Включено: 2 · Исключено: 1';page.locator('#year').fill('2025');page.locator('#year').press('Tab');page.wait_for_function("window.calls.at(-1).q.season==='2025'");page.locator('#next').click();page.wait_for_function("window.calls.at(-1).q.page==='2' && window.calls.at(-1).q.genreKeys==='action,romance' && window.calls.at(-1).q.excludeGenreKeys==='horror'");page.screenshot(path=str(root/'tests/multigenre-beta2.png'));page.locator('[data-genre=romance]').click();page.wait_for_function("window.calls.at(-1).q.genreKey==='action' && window.calls.at(-1).q.excludeGenreKeys==='horror,romance'");assert page.locator('[data-genre=romance]').get_attribute('class').find('excluded')>=0;page.locator('#resetFilters').click();page.wait_for_function("window.calls.at(-1).q.page==='1' && !window.calls.at(-1).q.genreKey && !window.calls.at(-1).q.genreKeys && !window.calls.at(-1).q.excludeGenreKeys");assert page.locator('#genreSummary').inner_text()=='Все жанры';assert not errors,errors;browser.close();print('PASS: multiple genres, exclusion, conflicting selection, pagination, reset. Mocked API.')
