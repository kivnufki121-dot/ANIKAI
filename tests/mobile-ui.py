"""Start a real local ANIKAI room and exercise its mobile interface with Chromium."""
from pathlib import Path
import subprocess,os,json,shutil,tempfile
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
server=r"""
const {room}=require("./electron/room.cjs"),{seal}=require("./electron/cloud.cjs"),path=require("node:path"),fs=require("node:fs");
const r=room({mobile:path.resolve("mobile"),send:m=>{
 if(m.cmd==='pause'||m.cmd==='play')r.invoke('state',{title:'Демонстрация',time:.35,episode:2,paused:m.cmd==='pause',speed:1});
},ask:async()=>({file:path.resolve("public/test-video.webm")})});
(async()=>{
const info=await r.invoke("start",{host:"127.0.0.1",control:true,share:"demo"});
await r.invoke("state",{title:"Демонстрация",time:.35,episode:2,paused:true,speed:1});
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
            print("PASS mobile playback, timing, chat, mobile decryption and library")
    finally:
        proc.terminate()
        proc.wait(timeout=10)
