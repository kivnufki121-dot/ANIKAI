from pathlib import Path
import base64,re,json,os,shutil
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1];dist=root/'direct-app/dist'
def data(mime,content): return 'data:'+mime+';base64,'+base64.b64encode(content).decode()
media=data('text/javascript',(dist/'media-tools.mjs').read_bytes())
controller=(dist/'controller.js').read_text().replace('./media-tools.mjs',media)
from module_data import module_bytes
for m in dist.glob('*.mjs'):
 if m.name not in ['boot.mjs','media-tools.mjs']: controller=controller.replace('./'+m.name,data('text/javascript',module_bytes(m)))
boot=(dist/'boot.mjs').read_text().replace('./controller.js',data('text/javascript',controller.encode()))
html=(dist/'index.html').read_text();html=re.sub(r'<meta http-equiv="Content-Security-Policy"[^>]+>','',html);html=html.replace('<link rel="stylesheet" href="./style.css">','<style>'+(dist/'style.css').read_text()+'</style>').replace('<script src="./hls.min.js"></script>','').replace('<script type="module" src="./boot.mjs"></script>','<script type="module">'+boot+'</script>')
bridge='''<script>window.requests=[];const mk=(id,name)=>({id,russian:name,name,kind:'tv',image:{original:'https://example.com/poster.jpg'}});const favorites=Object.fromEntries(Array.from({length:181},(_,i)=>[i+1000,mk(i+1000,'Тайтл '+i)]));window.anikai={load:async()=>({favorites}),store:async()=>{},peekCatalog:async(mode,q)=>q.search?.startsWith('новый')?null:({list:[mk(21,'Кэш '+(q.search||'главная'))],cached:[{name:'Shikimori',at:Date.now()}],hasMore:false}),catalogSnapshot:(mode,q,preview)=>new Promise(resolve=>window.requests.push({q,resolve,preview})),awake:async()=>{}};</script>'''
html=html.replace('<script type="module">',bridge+'<script type="module">',1)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM') or shutil.which('chromium'),headless=True,args=['--no-sandbox']);page=b.new_page(viewport={'width':1360,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.route('https://example.com/**',lambda r:r.fulfill(status=200,content_type='image/png',body=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=')));page.set_content(html,wait_until='domcontentloaded');page.wait_for_function("document.querySelector('#cards').textContent.includes('Кэш главная') && window.requests.length===1");assert 'обновляем' in page.locator('#catalogStatus').inner_text();assert page.locator('.tile img').get_attribute('decoding')=='async'
 page.locator('#search').fill('другой');page.locator('#search').press('Enter');page.wait_for_function("document.querySelector('#cards').textContent.includes('Кэш другой') && window.requests.length>=2");page.evaluate("window.requests[0].resolve({list:[{id:44,name:'Устаревший ответ'}],hasMore:false})");page.wait_for_timeout(100);assert 'Устаревший ответ' not in page.locator('#cards').inner_text();page.evaluate("window.requests.at(-1).resolve({list:[{id:45,name:'Свежий результат'}],hasMore:false})");page.wait_for_function("document.querySelector('#cards').textContent.includes('Свежий результат')")
 # A partial response from an earlier search must not replace the new page.
 for query in ["новый один", "новый два"]:
  page.locator('#search').fill(query)
  page.locator('#search').press('Enter')
  page.wait_for_function("q => window.requests.at(-1).q.search === q", arg=query)
 page.evaluate("""() => {
   const current=window.requests.at(-1), stale=window.requests.find(r=>r.q.search==='новый один');
   current.preview({name:'AniLiberty', list:[{id:46,name:'Текущая страница'}]});
   stale.preview({name:'Shikimori', list:[{id:47,name:'Старый поиск'}]});
 }""")
 assert 'Текущая страница' in page.locator('#cards').inner_text()
 assert page.locator('#next').is_disabled()
 page.evaluate("window.requests.at(-1).resolve({list:[{id:48,name:'Оба каталога'}],hasMore:true})")
 page.wait_for_function("document.querySelector('#cards').textContent.includes('Оба каталога')")
 assert page.locator('#next').is_enabled()
 page.locator('[data-view=favorites]').click();assert page.locator('.tile').count()==60;page.locator('.catalog-more').click();assert page.locator('.tile').count()==120;page.locator('.catalog-more').click();assert page.locator('.tile').count()==180;page.locator('.catalog-more').click();assert page.locator('.tile').count()==181;assert page.locator('.catalog-more').count()==0;assert not errors,errors;b.close();print('PASS: cached page before delayed network; stale response ignored; async image decoding; library batches 60/120/180/181.')
