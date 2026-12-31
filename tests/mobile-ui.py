"""Start a real local ANIKAI room and exercise its mobile interface with Chromium."""
from pathlib import Path
import subprocess,os,json,shutil,tempfile
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
server=r"""
const {room}=require("./electron/room.cjs"),{seal}=require("./electron/cloud.cjs"),path=require("node:path"),fs=require("node:fs");
const view={title:"Демонстрация",time:.35,episode:2,paused:true,speed:1,media:45,duration:5};
const r=room({mobile:path.resolve("mobile"),send:m=>{
 if(m.cmd==='pause'||m.cmd==='play'){view.paused=m.cmd==='pause';r.invoke('state',view);}
 if(m.cmd==='seek'){view.time=m.time;r.invoke('state',view);}
},ask:async()=>({file:path.resolve("public/test-video.webm")})});
(async()=>{
const info=await r.invoke("start",{host:"127.0.0.1",control:true,share:"demo"});
await r.invoke("state",view);
const backup=await seal({version:1,favorites:{1:{id:1,name:"Аниме на телефоне"}}},"test-password-8");
fs.writeFileSync(process.argv[1],backup);console.log(info.url);
})();"""
with tempfile.TemporaryDirectory() as tmp:
    path=str(Path(tmp)/'test.anikai')
    proc=subprocess.Popen(["node","-e",server,path],cwd=root,text=True,stdout=subprocess.PIPE)
    try:
        url=proc.stdout.readline().strip()
        assert url.startswith('http://127.0.0.1:')
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or shutil.which('chromium'))
            page=browser.new_page(viewport={"width":390,"height":844},is_mobile=True,has_touch=True)
            errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.set_default_timeout(10000)
            def wait_for(expression):
                for i in range(100):
                    if page.evaluate(expression): return
                    page.wait_for_timeout(100)
                raise AssertionError((expression,page.locator('#info').inner_text(),errors))
            page.goto(url)
            page.get_by_text("Демонстрация",exact=True).wait_for()
            page.locator('#join').click()
            wait_for('document.querySelector("video").readyState>=2')
            wait_for('Math.abs(document.querySelector("video").currentTime-.35)<.12 && document.querySelector("video").paused')
            page.locator('[data-cmd=play]').click()
            page.locator("#info").filter(has_text="идёт просмотр").wait_for()
            page.locator("video").press("Space")
            page.locator("#info").filter(has_text="В комнате пауза").wait_for()
            page.wait_for_timeout(1200)
            assert page.locator("video").evaluate("v => v.paused")
            page.locator("video").press("Space")
            page.locator("#info").filter(has_text="идёт просмотр").wait_for()
            page.locator('[data-cmd=pause]').tap()
            page.locator("#info").filter(has_text="В комнате пауза").wait_for()
            print("PASS Wi-Fi player native media controls, shared pause and resume")
            bar=page.locator("#roomSeek")
            bar.press("Home")
            bar.press("ArrowRight")
            bar.press("ArrowRight")
            assert bar.input_value()=="2"
            wait_for('Math.abs(document.querySelector("video").currentTime-2)<.11 && document.querySelector("#roomClock").innerText==="Пауза"')
            assert page.locator("#roomPosition").inner_text()=="0:02"
            print("PASS rapid Wi-Fi scrubbing, exact position and paused state")
            page.locator('#text').fill("Всем привет")
            page.locator('#send button').click()
            page.get_by_text("Гость · Всем привет",exact=True).wait_for()
            page.locator('#backup').set_input_files(path)
            page.locator('#pass').fill("test-password-8")
            page.locator('#decrypt').click()
            page.locator('#rows button').first.wait_for()
            assert 'Аниме на телефоне' in page.locator('#rows').inner_text()
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            assert not errors,errors
            page.set_viewport_size({"width":844,"height":390})
            page.wait_for_timeout(120)
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            assert page.locator(".watchgrid").evaluate("(e) => getComputedStyle(e).gridTemplateColumns.split(' ').length === 1")
            assert page.locator(".screen").evaluate("(e) => getComputedStyle(e).maxHeight !== 'none'")
            print("PASS landscape mobile layout, single-column player and bounded controls")
            print("PASS mobile playback, timing, chat, mobile decryption and library")
    finally:
        proc.terminate()
        proc.wait(timeout=10)
