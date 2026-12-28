"""Production renderer and HLS.js with generated test media, no external services."""
from pathlib import Path
import mimetypes
import os
import shutil
import subprocess
import tempfile
import time
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

room_test = bool(os.getenv("ANIKAI_ROOM_TEST"))
dist = Path(__file__).resolve().parents[1] / "dist"
errors, dialogs, requests = [], [], []


def streams(folder):
    def generate(source, name, *codec):
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", source, "-t", "48" if room_test else "15",
                        *codec, "-hls_time", "2", "-hls_list_size", "0", "-f", "hls", name],
                       cwd=folder, check=True)

    generate("testsrc2=s=160x90:r=25", "video.m3u8", "-an", "-c:v", "libx264",
             "-preset", "ultrafast", "-g", "50", "-threads", "1")
    playlist = ["#EXTM3U"]
    for i, label in enumerate(["AniDub", "AniStar", "Студийная Банда"]):
        default = "YES" if i == 0 else "NO"
        generate("sine=frequency=" + str(400 + i * 200), f"a{i}.m3u8", "-c:a", "aac")
        playlist.append('#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="dub",NAME="' + label +
                        '",DEFAULT=' + default + ',AUTOSELECT=YES,LANGUAGE="ru",URI="a' + str(i) + '.m3u8"')
    playlist.extend(['#EXT-X-STREAM-INF:BANDWIDTH=400000,RESOLUTION=160x90,CODECS="avc1.42c00b,mp4a.40.2",AUDIO="dub"', 'video.m3u8'])
    (folder / "main.m3u8").write_text("\n".join(playlist) + "\n", encoding="utf-8")


def route(r):
    url = urlparse(r.request.url)
    if url.hostname != "app.test":
        return r.abort()
    requests.append(url.path)
    if url.path.startswith("/hls/"):
        path = media / Path(url.path).name
    else:
        path = (dist / url.path.lstrip("/")).resolve()
        if not path.is_relative_to(dist):
            return r.abort()
    if not path.is_file():
        return r.fulfill(status=404, body="missing")
    r.fulfill(path=path, content_type=mimetypes.guess_type(path.name)[0] or "application/octet-stream")


init = """
window.saved={};
const title={id:40748,name:"Jujutsu Kaisen",russian:"Магическая битва",aired_on:"2020-10-03",kind:"tv",episodes:3,score:8};
const sources={};
if (window.testHls) for (const n of [1,2])
  sources['40748:'+n]=[{id:'test'+n,name:'Тестовый поток',type:'hls',url:'https://app.test/hls/main.m3u8?episode='+n}];
window.anikai={
  load:async()=>({sources}),
  store:async(k,v)=>saved[k]=structuredClone(v),
  catalogSnapshot:async()=>({list:[title],hasMore:false,errors:[],cached:[]}),
  details:async()=>title,
  linkedDetails:async()=>null,
  openVoice:async(site,path)=>window.opened=[site,path],
  pickVideos:async()=>['S01E01 [StudioBand].webm','S01E02 [StudioBand].webm','S01E03 [StudioBand].webm','[AniStar] 01.webm','[AniStar] 03.webm','S01E01 [AniDub].webm','Unknown.webm','[AniDub] S01E25.webm']
    .map((name,i)=>({name,url:'https://app.test/test-video.webm?'+i}))
};
"""
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    media = Path(tmp)
    hls = bool(shutil.which("ffmpeg"))
    if room_test and not hls:
        raise RuntimeError("FFmpeg required for room test")
    if hls:
        streams(media)
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or shutil.which("chromium"),
        args=["--disable-features=WebRtcHideLocalIpsWithMdns"] if room_test else [])
    page = browser.new_page(viewport={"width": 1360, "height": 900})
    page.route("**/*", route)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: (dialogs.append(d.message), d.dismiss()))
    page.set_default_timeout(12000)
    if room_test:
        import room_audio
        import atexit
        room = room_audio.Room()
        atexit.register(room.close)
        page.expose_function("ipc", room.invoke)
        init += room_audio.bridge
    page.add_init_script("window.testHls=" + str(hls).lower() + ";" + init)
    page.goto("https://app.test/index.html")
    loc = page.locator

    def wait_until(expression):
        until = time.monotonic() + 14
        while not page.evaluate(expression):
            if time.monotonic() >= until:
                raise AssertionError((expression,errors,requests[-10:],loc("#playerStatus").text_content()))
            page.wait_for_timeout(40)

    wait_until("document.querySelector('#heroTitle')?.textContent==='Магическая битва'")
    loc("#featuredOpen").click()
    loc("#voicePanel").wait_for()
    assert loc("#voicePanel button").all_text_contents() == ["AniDub ↗", "AniStar ↗"]
    loc("#voicePanel button").first.click()
    assert page.evaluate("window.opened")[0] == "AniDub"
    if hls:
        loc("#trackShortcuts button").first.wait_for()
        assert loc("#trackShortcuts button").all_text_contents() == ["AniDub", "AniStar", "StudioBand"]
        page.evaluate("document.getElementById('video').play()")
        wait_until("document.getElementById('video').currentTime > 0.1")
        loc("#trackShortcuts").get_by_text("StudioBand").click()
        wait_until("window.saved.settings?.titlePrefs?.['40748']?.voiceTrack==='StudioBand'")
        wait_until("document.querySelector('#audio').value==='2' && document.querySelector('#video').currentTime > 0.45")
        wait_until("document.querySelector('#video').currentTime > 1")
        assert "/hls/a2.m3u8" in requests and any(s.startswith("/hls/a2") and s.endswith(".ts") for s in requests), requests[-15:]
        if room_test:
            room_audio.verify(browser,page,wait_until)
        if os.getenv("VOICE_SHOT"):
            page.evaluate("document.getElementById('video').pause()")
            loc("#voicePanel").evaluate("n=>n.scrollIntoView({block:'center'})")
            page.wait_for_timeout(350)
            page.screenshot(path=os.getenv("VOICE_SHOT"))
        loc("#nextEp").click()
        wait_until("document.querySelector('#dub').value==='test2' && document.querySelector('#audio').value==='2'")
        page.wait_for_timeout(400)
        assert loc("#audio").input_value() == "2"
        loc("#prevEp").click()
    loc("#voiceFiles").evaluate("btn=>btn.click()")
    wait_until("window.saved.sources?.['40748:2']?.some(s=>s.studio==='StudioBand')")
    assert page.evaluate("Object.values(saved.sources).flat().filter(x=>x.studio).length") == 6
    assert "StudioBand" in loc("#dub").inner_text()
    loc("#dub").select_option(label="AniStar · [AniStar] 01.webm")
    loc("#nextEp").click()
    wait_until("!document.querySelector('#dub').selectedOptions[0].textContent.includes('AniStar')")
    assert "серию 2" in loc("#voicePanel").inner_text()
    loc("#nextEp").click()
    wait_until("document.querySelector('#dub').selectedOptions[0].textContent.includes('AniStar')")
    assert "серию 3" in loc("#voicePanel").inner_text()
    assert not errors and not dialogs, (errors, dialogs)
    browser.close()
    print("PASS automatic studio links, local import, episode matching, no prompts. HLS playback and track restoration:", hls)

