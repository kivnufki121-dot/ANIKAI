"""Real local WebM playback, mocked catalogue/calendar."""
from pathlib import Path
import base64,re,json
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1];dist=root/'direct-app/dist'
def data(mime,content): return 'data:'+mime+';base64,'+base64.b64encode(content).decode()
media=data('text/javascript',(dist/'media-tools.mjs').read_bytes());clip=data('video/webm',(dist/'test-video.webm').read_bytes())
controller=(dist/'controller.js').read_text().replace('./media-tools.mjs',media).replace('./test-video.webm',clip)
from module_data import module_bytes
for m in dist.glob('*.mjs'):
 if m.name not in ['boot.mjs','media-tools.mjs']: controller=controller.replace('./'+m.name,data('text/javascript',module_bytes(m)))
boot=(dist/'boot.mjs').read_text().replace('./controller.js',data('text/javascript',controller.encode()))
html=(dist/'index.html').read_text();html=re.sub(r'<meta http-equiv="Content-Security-Policy"[^>]+>','',html);html=html.replace('<link rel="stylesheet" href="./style.css">','<style>'+(dist/'style.css').read_text()+'</style>').replace('<script src="./hls.min.js"></script>','<script>window.fetch=()=>Promise.reject(Error("offline test"));</script>').replace('<script type="module" src="./boot.mjs"></script>','<script type="module">'+boot+'</script>')
bridge="""<script>window.saved={};if(!crypto.randomUUID)crypto.randomUUID=()=>String(Date.now());let sample=[{id:101,russian:'Тестовая драма',name:'A',genres:[{name:'Драма'}],episodes:2,score:8,image:{original:'https://example.com/poster.jpg'},studios:[{name:'Studio'}]},{id:102,russian:'Продолжение',name:'B',genres:[{name:'Драма'}],episodes:2,score:7}];window.anikai={load:async()=>({}),store:async(k,v)=>{window.saved[k]=JSON.parse(JSON.stringify(v))},saveProviderState:async(s,f)=>{if(window.saveError)throw Error("save error");window.saved.sources=JSON.parse(JSON.stringify(s));window.saved.settings={...window.saved.settings,providerFeeds:JSON.parse(JSON.stringify(f))};return true},probeSources:async(rows)=>{window.probed=rows;return rows.map((s,i)=>({id:s.id,state:i?"failed":"reachable",reason:i?"HTTP 403":"prefix-ok",ms:15}))},details:async(id)=>sample.find(a=>a.id===id),linkedDetails:async(id)=>id.id===101?{anime:{providerId:11},episodes:[]}:null,externalLinks:async(id)=>[{name:'Кинопоиск',url:'https://www.kinopoisk.ru/series/123/'}],openOfficial:async(url)=>{window.openedOfficial=url},fetchProviderFeed:async(url)=>{if(window.feedError)throw Error('offline');return {id:'a'.repeat(64),url,data:window.feedData}},related:async(id)=>id===101?[{anime:sample[1],relation:'Sequel',relation_russian:'Продолжение'}]:[],catalogSnapshot:async()=>({list:sample,hasMore:false,errors:[],cached:[]}),pickVideo:async()=>({name:'Локальный тест',url:CLIP}),recoveryPoints:async()=>[{id:7,created:'2026-12-10T00:00:00Z'}],restorePoint:async(id)=>{window.restorePointCalled=id;throw Error('test controlled failure')},backupLibrary:async()=>true,desktopShortcut:async()=>({exists:false}),awake:async()=>{}};</script>""".replace('CLIP',json.dumps(clip))
html=html.replace('<script type="module">',bridge+"<script>const realInterval=window.setInterval;window.setInterval=(fn,ms,...a)=>{if(ms===60000)window.feedTick=fn;return realInterval(fn,ms,...a)};</script>"+'<script type="module">')

with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox']);page=browser.new_page(viewport={'width':1360,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_default_timeout(10000);page.route('https://example.com/**',lambda route:route.abort());page.set_content(html,wait_until='domcontentloaded')
 page.wait_for_function("document.querySelector('#heroTitle')?.textContent==='Тестовая драма'")
 def verify(opener,dialog):
  page.locator(opener).click();d=page.locator(dialog);assert d.is_visible(),dialog
  b=d.bounding_box();x=b['x']+8;y=b['y']+8;outside=(8,8)
  assert b['x']>30, b
  page.mouse.click(x,y);assert d.is_visible(),(dialog,'inside padding')
  page.mouse.click(*outside,button='right');assert d.is_visible(),(dialog,'right click')
  page.mouse.move(x,y);page.mouse.down();page.mouse.move(*outside,steps=8);page.mouse.up();assert d.is_visible(),(dialog,'drag out')
  page.mouse.move(*outside);page.mouse.down();page.mouse.move(x,y,steps=8);page.mouse.up();assert d.is_visible(),(dialog,'drag in')
  page.mouse.move(*outside);page.mouse.down();page.mouse.move(90,8,steps=6);page.mouse.up();assert d.is_visible(),(dialog,'backdrop drag')
  page.mouse.click(*outside);assert d.is_hidden(),(dialog,'backdrop click')
  page.locator(opener).click();assert d.is_visible();page.keyboard.press('Escape');assert d.is_hidden(),(dialog,'Escape')
  print('PASS:',dialog,'inside / right click / drag both directions / backdrop drag / backdrop click / Escape')
 for opener,dialog in [('#settingsOpen','#settings'),('#scheduleOpen','#scheduleDialog'),('#statsOpen','#statsDialog')]: verify(opener,dialog)
 page.locator('#featuredOpen').click();page.locator("#addSource").wait_for(state="visible")
 for opener,dialog in [('#addSource','#sourceDialog'),('#localSeason','#localSeasonDialog')]: verify(opener,dialog)
 page.locator('#addSource').click();page.locator('#sourceName').fill('Do not submit');page.locator('#sourceUrl').fill('https://example.com/video.mp4');before=page.evaluate('JSON.stringify(window.saved.sources||{})');page.mouse.click(8,8);assert page.locator('#sourceDialog').is_hidden();assert page.evaluate('JSON.stringify(window.saved.sources||{})')==before
 assert not errors,errors;browser.close();print('PASS: dismissing a filled form does not add a source; no uncaught page errors')
