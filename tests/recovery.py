from pathlib import Path
from playwright.sync_api import sync_playwright
import json
root=Path(__file__).resolve().parents[1]
shim='''<script>
Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:()=>null,setItem:()=>{}}});
const anime={id:'libria-1',provider:'libria',providerId:1,russian:'Тестовый релиз',name:'Test',episodes:2,image:{}};
let source={id:'one',name:'Тест',type:'hls',managed:true,url:'https://example.com/1080.m3u8?secret=hidden',variants:[480,720,1080].map(height=>({height,url:'https://example.com/'+height+'.m3u8?secret=hidden'}))};
let calls=0;
window.anikai={catalog:async()=>[],libriaCatalog:async()=>({list:[anime],hasMore:false}),libriaDetails:async()=>{if(++calls===1)throw Error('test failure');return {anime,episodes:[{ordinal:1,sources:[source]},{ordinal:2,sources:[{...source,id:'two'}]}]}},store:async()=>{},awake:async()=>{},diagnostics:async()=>[]};
window.instances=[];window.playCalls=0;HTMLMediaElement.prototype.play=function(){window.playCalls++;return Promise.resolve()};
window.Hls=class{static isSupported(){return true} static Events={MANIFEST_PARSED:'manifest',AUDIO_TRACKS_UPDATED:'audio',SUBTITLE_TRACKS_UPDATED:'subs',AUDIO_TRACK_SWITCHED:'switch',ERROR:'error'};constructor(){this.handlers={};this.levels=[{height:720}];this.audioTracks=[];this.subtitleTracks=[];this.subtitleTrack=-1;this.recovered=0;instances.push(this)}on(k,f){this.handlers[k]=f}loadSource(url){this.url=url}attachMedia(){this.handlers.manifest?.()}destroy(){}recoverMediaError(){this.recovered++}};
</script>'''
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox']);page=browser.new_page(accept_downloads=True);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_content((root/'tests/preview.html').read_text().replace('<body>','<body>'+shim,1));page.locator('#libriaOpen').click();page.locator('.poster').click();page.wait_for_function("document.querySelector('#playerStatus').textContent.includes('test failure')");page.locator('#retryVideo').click();page.wait_for_function('instances.length===1');assert page.locator('#quality').input_value()=='1080';
    page.evaluate("instances.at(-1).handlers.error(null,{fatal:true,type:'mediaError',details:'decodeError'})");assert page.evaluate('instances.at(-1).recovered')==1
    page.evaluate("instances.at(-1).handlers.error(null,{fatal:true,type:'mediaError',details:'decodeError'})");assert 'Не удалось' in page.locator('#playerStatus').inner_text();assert page.evaluate('instances.at(-1).recovered')==1
    page.locator('#lowerQuality').click();assert page.locator('#quality').input_value()=='720';assert page.evaluate('instances.at(-1).url.includes("720.m3u8")');page.evaluate("instances[0].handlers.error(null,{fatal:true,type:'networkError',details:'staleError'})");assert 'staleError' not in page.locator('#playerStatus').inner_text()
    page.locator('#retryVideo').click();assert page.locator('#quality').input_value()=='720';assert page.evaluate('instances.length')==3
    page.locator('#settingsOpen').click();page.locator('#autoNext').check();
    with page.expect_download() as dl: page.locator('#saveReport').click()
    report=json.loads(Path(dl.value.path()).read_text());assert report['quality']==720;assert 'secret' not in json.dumps(report);assert 'example.com' not in json.dumps(report);assert any(x['code']=='manual-retry' for x in report['events'])
    page.locator('#settings button.primary').click();page.evaluate("document.querySelector('#video').dispatchEvent(new Event('ended'))");assert '2' in page.locator('#epInfo').inner_text();page.evaluate("document.querySelector('#video').dispatchEvent(new Event('loadedmetadata'))");assert page.evaluate('playCalls')==1;assert not errors,errors;browser.close();print('PASS: retry failed episode list, bounded media recovery, downgrade, retry, stale callback guard, diagnostic download without stream URLs, autoplay next episode. HLS mocked.')
