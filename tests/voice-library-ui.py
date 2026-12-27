"""Measure the two decoded tones from the MKV and verify a local folder import."""
import mimetypes
import os
import shutil
import time
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

dist = Path(__file__).resolve().parents[1] / 'dist'
errors = []

def route(r):
    url = urlparse(r.request.url)
    path = (dist / url.path.lstrip('/')).resolve()
    if url.hostname != "app.test" or not path.is_relative_to(dist) or not path.is_file():
        return r.abort()
    mime = 'video/x-matroska' if path.suffix=='.mkv' else mimetypes.guess_type(path.name)[0]
    r.fulfill(path=path,content_type=mime or 'application/octet-stream')

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or shutil.which('chromium'),
        args=['--enable-blink-features=AudioVideoTracks'])
    page=browser.new_page(viewport={'width':1360,'height':930})
    page.set_default_timeout(12000)
    page.route('**/*',route)
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('dialog',lambda d:(errors.append(d.message),d.dismiss()))
    page.add_init_script("""
      window.saved={};
      const title={id:40748,name:"Jujutsu Kaisen",russian:"Магическая битва",
        aired_on:"2020-10-03",kind:"tv",episodes:24,score:8};
      window.anikai={
        load:async()=>({sources:{'40748:1':[{url:'https://app.test/test-video.webm',id:'local',
          name:'Видеофайл',type:'file'}]}}),
        store:async(k,v)=>saved[k]=structuredClone(v),
        catalogSnapshot:async()=>({list:[title],hasMore:false,errors:[],cached:[]}),
        details:async()=>title, linkedDetails:async()=>null,openVoice:async()=>true,
        pickVideos:async()=>[],
        pickVideo:async()=>({name:'01.webm',url:'https://app.test/test-video.webm?AnimeVost1'}),
        pickVoiceFolder:async options=>{
          if(options.total!==24)throw Error('Missing episode limit');
          return {files:['AniDub','AnimeVost'].flatMap(studio=>[1,2].map(number=>({
            studio,number,name:'0'+number+'.webm',
            url:'https://app.test/test-video.webm?'+studio+number
          }))),skipped:{unknown:1}};
        }
      };
    """)
    page.goto('https://app.test/index.html')
    loc=page.locator
    def wait(expr):
        deadline=time.monotonic()+10
        while not page.evaluate(expr):
            if time.monotonic()>deadline:
                raise AssertionError((expr,errors,loc('#playerStatus').inner_text(),page.evaluate('window.tone?.()')))
            page.wait_for_timeout(60)
    wait("document.querySelector('#heroTitle')?.textContent==='Магическая битва'")
    loc('#featuredOpen').click()
    loc('#voiceFolder').click()
    loc('#voiceReport').filter(has_text='Добавлено файлов — 4').wait_for()
    assert loc('#dub option').count()==3
    assert loc('#dub').input_value()=='local'
    loc('#localVideo').click()
    wait("document.querySelector('#dub').selectedOptions[0]?.textContent==='AnimeVost · 01.webm'")
    loc('#dub').evaluate("e=>e.addEventListener('change',()=>window.reselected=true)")
    loc('#localVideo').click()
    assert not page.evaluate("window.reselected")
    assert loc('#dub option').count()==3
    assert page.evaluate("saved.sources['40748:1'].length===3")
    loc('#sourceShortcuts').get_by_text('AniDub',exact=True).click()
    loc('#sourceShortcuts').get_by_text('AnimeVost',exact=True).click()
    wait("document.querySelector('#sourceShortcuts [aria-pressed=true]')?.innerText==='AnimeVost'")
    if os.getenv('LIBRARY_SHOT'):
        loc('#voiceLibrary').evaluate("e=>e.scrollIntoView({block:'center'})")
        page.wait_for_timeout(400)
        loc('#voiceLibrary').screenshot(path=os.getenv('LIBRARY_SHOT'))
    loc('#nextEp').click()
    wait("document.querySelector('#dub').selectedOptions[0]?.textContent==='AnimeVost · 02.webm'")
    loc('#voiceFolder').click()
    loc('#voiceReport').filter(has_text='уже в медиатеке — 4').wait_for()
    assert loc('#dub option').count()==2
    for width in [760,1024,1360]:
        page.set_viewport_size({'width':width,'height':900})
        assert loc('#voiceLibrary').evaluate('n=>n.scrollWidth<=n.clientWidth+1')
    loc('#undoVoices').click()
    assert page.evaluate("Object.keys(saved.sources).length===1 && saved.sources['40748:1'][0].id==='local'")
    assert loc('#sourceShortcuts').is_hidden()
    assert not errors,errors
    print('PASS folder import, selection across episodes, duplicate prevention, layout and undo')
    loc('#offlineAudio').evaluate("b=>b.click()")
    wait("document.querySelector('#audio').options.length===2")
    assert loc('#voiceLibrary').is_hidden()
    assert '440' in loc('#audio').inner_text() and '880' in loc('#audio').inner_text()
    page.evaluate("""async()=>{
      const v=document.querySelector('#video'), ctx=new AudioContext(), node=ctx.createMediaElementSource(v);
      const a=ctx.createAnalyser(),silence=ctx.createGain();
      a.fftSize=4096;a.smoothingTimeConstant=0;
      silence.gain.value=0;
      node.connect(a);a.connect(silence);silence.connect(ctx.destination);
      const buf=new Float32Array(a.frequencyBinCount);
      window.tone=()=>{
        a.getFloatFrequencyData(buf);
        const peak=Math.max(...buf);
        return peak < -70 ? 0 : buf.indexOf(peak)*ctx.sampleRate/a.fftSize;
      };
      v.volume=1;v.muted=false;v.loop=true;await ctx.resume();await v.play();
    }""")
    wait("Math.abs(tone()-440)<22")
    loc('#trackShortcuts button').nth(1).click()
    wait("Math.abs(tone()-880)<22")
    loc('#audio').select_option('0')
    wait("Math.abs(tone()-440)<22")
    assert not errors,errors
    print('PASS real MKV playback and audible track changes 440 → 880 → 440 Hz')
    browser.close()
