"""Check the real guest page without creating a public tunnel or publishing media."""
import os
import zipfile
import mimetypes
import shutil
import subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
server = r"""
const path = require('node:path');
const room = require('./electron/internet.cjs').inviteRoom({
  mobile:path.resolve('mobile'), ask:async()=>true, send:m=>{
    if (m.cmd==='play' || m.cmd==='pause') set(m.cmd==='pause');
  },
  tunnel:async port=>'http://127.0.0.1:'+port
});
function set(paused) {
  return room.invoke('state',{title:'Тестовая серия',episode:2,paused,time:.6,speed:1});
}
(async()=>{
  const info=await room.invoke("start",{live:false,control:false});
  await set(true);
  await room.invoke('say','Привет!');
  require('node:readline').createInterface({input:process.stdin}).on('line',async cmd=>{
    if (cmd==='play') return set(false);
    if (cmd==='grant') return room.invoke('control',true);
    if (cmd==='revoke') return room.invoke('control',false);
    const {list}=await room.invoke('info');
    if(list[0]) await room.invoke(cmd,{id:list[0].id});
  });
  console.log(info.url);
})();"""
process = subprocess.Popen(["node","-e",server],cwd=root,text=True,stdin=subprocess.PIPE,stdout=subprocess.PIPE)
try:
    url = process.stdout.readline().strip()
    assert url.startswith("http://127.0.0.1:")
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or shutil.which("chromium"))
        page = browser.new_page(viewport={"width":390, "height":844},is_mobile=True,has_touch=True)
        page.set_default_timeout(10000)
        errors = []
        page.on("pageerror",lambda e: errors.append(str(e)))
        if os.getenv("ANIKAI_TEST_APK"):
            apk = zipfile.ZipFile(os.environ["ANIKAI_TEST_APK"])
            def serve(request):
                suffix = request.request.url.split("/")[-1] or "guest.html"
                if suffix == "room":
                    request.continue_()
                    return
                key = "assets/guest/" + suffix
                request.fulfill(body=apk.read(key),content_type=mimetypes.guess_type(key)[0])
            page.route("**/*",serve)
        page.goto(url)
        assert not page.evaluate("location.hash")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
        if os.getenv("ROOM_SCREENSHOT"):
            page.screenshot(path=os.environ["ROOM_SCREENSHOT"],full_page=True)
        for action in ["remove","admit"]:
            page.locator("#name").fill("Лена")
            page.locator("#join").click()
            page.get_by_text("Ожидаем входа").wait_for()
            assert not page.locator("#session").is_visible()
            assert not page.locator("#messages").text_content()
            process.stdin.write(action+"\n")
            process.stdin.flush()
            if action == "remove":
                page.get_by_text("Отключено").wait_for()
                page.goto("about:blank")
                page.goto(url)
        page.get_by_text("Тестовая серия").wait_for()
        assert not page.locator("#controls").is_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
        page.locator("#file").set_input_files(root/"public/test-video.webm")
        page.wait_for_function("""() => {
          const v = document.querySelector("video");
          return v.readyState>=2 && v.paused && Math.abs(v.currentTime-.6)<.12;
        }""")
        def host(cmd):
            process.stdin.write(cmd+"\n")
            process.stdin.flush()
        host("play")
        video = page.locator("#video")
        page.wait_for_function("() => !document.querySelector('video').paused")
        video.press("Space")
        page.wait_for_timeout(2100)
        assert video.evaluate("v => v.paused")
        assert "только у вас" in page.locator("#rights").inner_text()
        assert "идёт просмотр" in page.locator("#info").inner_text()
        page.locator("#personal").tap()
        page.wait_for_function("() => !document.querySelector('video').paused")
        host("grant")
        page.locator("#controls").wait_for()
        video.press("Space")
        page.locator("#info").filter(has_text="В комнате пауза").wait_for()
        assert video.evaluate("v => v.paused")
        if os.getenv("PAUSE_SCREENSHOT"):
            page.screenshot(path=os.environ["PAUSE_SCREENSHOT"], full_page=True)
        for w in [320,390,768,1024]:
            page.set_viewport_size({"width":w,"height":844})
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
            assert page.evaluate('[...document.querySelectorAll("#controls button,#send button")].every(b=>b.scrollWidth<=b.clientWidth+1)')
        page.set_viewport_size({"width":390,"height":844})
        video.press("Space")
        page.locator("#info").filter(has_text="идёт просмотр").wait_for()
        page.locator("[data-cmd=pause]").tap()
        page.locator("#info").filter(has_text="В комнате пауза").wait_for()
        page.locator("[data-cmd=play]").tap()
        page.locator("#info").filter(has_text="идёт просмотр").wait_for()
        host("revoke")
        page.locator("#personal").wait_for()
        assert not page.locator("#controls").is_visible()
        print("PASS private pause, granting and revoking shared control, native controls and touch buttons")
        page.locator("#text").fill("Мой ответ")
        page.locator("#send button").click()
        page.get_by_text("Мой ответ",exact=False).wait_for()
        page.locator("#leave").click()
        page.get_by_text("Отключено").wait_for()
        assert page.evaluate("!document.querySelector('video').getAttribute('src')")
        assert not errors,errors
        print("PASS guest phone UI, waiting, denial, readmission, private playback, controls and chat")
        browser.close()
finally:
    process.terminate()
    process.wait(timeout=5)
