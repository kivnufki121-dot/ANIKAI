"""Real local WebM decoding; mocked HLS events, no live stream."""
from pathlib import Path
import base64,re,json,os,shutil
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
# Mock HLS transport, attach the actual synthetic local WebM for decoding.
mock="""<script>
class FakeHls { static isSupported(){return true} static Events={MANIFEST_PARSED:'manifest',FRAG_BUFFERED:'frag',AUDIO_TRACKS_UPDATED:'audio',SUBTITLE_TRACKS_UPDATED:'subs',AUDIO_TRACK_SWITCHED:'switch',ERROR:'error'};
constructor(){this.handlers={};this.levels=[{height:480},{height:720}];this.audioTracks=[];this.subtitleTracks=[];this.audioTrack=-1;this.subtitleTrack=-1;window.instances.push(this);window.hlsNow=this}
on(e,fn){this.handlers[e]=fn} loadSource(u){this.url=u} attachMedia(v){v.src=CLIP;this.handlers.manifest?.()} destroy(){this.destroyed=true} fail(code){this.handlers.error?.(null,{fatal:true,type:'networkError',details:'fragLoadError',response:{code}})} }
window.instances=[];window.Hls=FakeHls;
</script>""".replace('CLIP',json.dumps(clip))
html=html.replace('<script type="module">',mock+'<script type="module">')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM') or shutil.which('chromium'),headless=True)
 page=browser.new_page(viewport={'width':1360,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept());page.set_default_timeout(12000);page.route('https://example.com/**',lambda route:route.abort());page.set_content(html,wait_until='domcontentloaded')
 page.wait_for_function("document.querySelector('#heroTitle')?.textContent==='Тестовая драма'")
 page.evaluate("""()=>{window.anikai.linkedDetails=async()=>({anime:{providerId:11,shikimoriId:101},matchedReleases:[11],partial:false,episodes:[{ordinal:1,sources:[{id:'one',name:'Тест HLS',type:'hls',url:'https://example.com/a.m3u8',studio:'Test',provider:'Test',managed:true,timeline:'first'},{id:'two',name:'Резерв',type:'hls',url:'https://example.com/b.m3u8',studio:'Test',provider:'Test',managed:true,timeline:'first'}]}]})}""")
 page.locator('#featuredOpen').click();page.wait_for_function("document.querySelector('#dub').options.length===2 && document.querySelector('#video').readyState>=2")
 page.locator('#quality').select_option('1');page.locator('#playerPlay').click();page.wait_for_function("document.querySelector('#video').currentTime>1.3")
 page.evaluate("""()=>{const v=document.querySelector('#video');v.playbackRate=0;window.savedPosition=v.currentTime;window.hlsNow.fail(503);window.hlsNow.fail(503)}""")
 page.wait_for_function("document.querySelector('#playerStatus').textContent.includes('Повторное подключение')")
 page.wait_for_function("window.instances.length===2 && document.querySelector('#video').readyState>=2 && document.querySelector('#video').currentTime>=window.savedPosition-.2 && !document.querySelector('#video').paused")
 assert page.locator('#quality').input_value()=='1';assert page.evaluate('window.instances[0].destroyed')
 page.evaluate("()=>{document.querySelector('#video').playbackRate=0;window.hlsNow.fail(503)}")
 page.wait_for_function("document.querySelector('#playerStatus').textContent.includes('Не удалось открыть HLS')")
 page.wait_for_timeout(2200);assert page.evaluate('window.instances.length')==2
 # A fresh source can reconnect, but an authorization error must not trigger it.
 page.locator('#dub').select_option('two');page.wait_for_function("window.instances.length===3 && document.querySelector('#video').readyState>=2 && !document.querySelector('#video').paused")
 page.evaluate("()=>{document.querySelector('#video').playbackRate=0;window.hlsNow.fail(403)}");page.wait_for_timeout(2200);assert page.evaluate('window.instances.length')==3
 # Retry cancelled by user or navigation.
 page.locator('#dub').select_option('one');page.wait_for_function("window.instances.length===4 && document.querySelector('#video').readyState>=2 && !document.querySelector('#video').paused")
 page.evaluate("()=>{document.querySelector('#video').playbackRate=0;window.hlsNow.fail(503)}");page.wait_for_function("document.querySelector('#playerStatus').textContent.includes('Повторное подключение')");page.locator('#playerPlay').click();page.wait_for_timeout(2200);assert page.evaluate('window.instances.length')==4;assert page.locator('#playerStatus').inner_text().find('отменено')>=0
 # Navigation invalidates scheduled reconnect and stale callbacks.
 page.locator('#dub').select_option('two');page.wait_for_function("window.instances.length===5 && document.querySelector('#video').readyState>=2")
 page.locator('#playerPlay').click();page.wait_for_function("!document.querySelector('#video').paused && document.querySelector('#video').currentTime>.5")
 page.evaluate("()=>{document.querySelector('#video').playbackRate=0;window.hlsNow.fail(503)}");page.wait_for_function("document.querySelector('#playerStatus').textContent.includes('Повторное подключение')");page.locator('#back').click();page.wait_for_timeout(2200);assert page.evaluate('window.instances.length')==5
 # Seeking while stalled must neither cancel the retry nor restore the old time.
 for start, target in [(1.6, 0.4), (0.4, 1.6), (1.6, 0)]:
    page.locator('#featuredOpen').click()
    page.wait_for_function("document.querySelector('#video').readyState>=2")
    count = page.evaluate("""async ([start,target]) => {
      const v = document.querySelector('#video');
      const seek = t => new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('seek timeout')), 4000);
        v.addEventListener('seeked', () => {clearTimeout(timer); resolve()}, {once:true});
        v.currentTime = t;
      });
      await v.play();
      v.playbackRate = 0;
      await seek(start);
      window.hlsNow.fail(503);
      await seek(target);
      window.restoredAt = null;
      v.addEventListener('play', () => window.restoredAt = v.currentTime, {once:true});
      return window.instances.length;
    }""", [start, target])
    page.wait_for_function("window.restoredAt !== null", timeout=6000)
    restored = page.evaluate('window.restoredAt')
    assert abs(restored - target) < 0.2, (start, target, restored)
    assert page.evaluate('window.instances.length') == count + 1
    page.locator('#back').click()
 assert not errors,errors;browser.close();print('PASS: WebM with mock HLS events, bounded retries, time and quality, seeking during recovery, 403, cancellation and navigation.')
