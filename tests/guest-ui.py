"""Check the real guest page without creating a public tunnel or publishing media."""
import os
import shutil
import subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
server = r"""
const path = require('node:path');
const room = require('./electron/internet.cjs').inviteRoom({
  mobile:path.resolve('mobile'), ask:async()=>true, send:()=>{},
  tunnel:async port=>'http://127.0.0.1:'+port
});
(async()=>{
  const info=await room.invoke("start",{live:false,control:false});
  await room.invoke('state',{title:'Тестовая серия',episode:2,paused:true,time:.6,speed:1});
  await room.invoke('say','Привет!');
  require('node:readline').createInterface({input:process.stdin}).on('line',async cmd=>{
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
