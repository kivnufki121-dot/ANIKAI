from pathlib import Path
import base64
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox']);page=browser.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    clip='data:video/webm;base64,'+base64.b64encode((root/'public/test-video.webm').read_bytes()).decode()
    html=(root/'tests/preview.html').read_text().replace('./test-video.webm',clip).replace('<body>','<body><script>window.fetch=()=>Promise.reject(Error("offline test"))</script>',1)
    page.set_content(html);page.locator('#offlineDemo').click();page.wait_for_function("document.querySelector('#video').readyState>=2",timeout=10000);page.evaluate("document.querySelector('#video').play()");page.wait_for_function("document.querySelector('#video').currentTime>0.5",timeout=10000);assert page.evaluate("document.querySelector('#video').videoWidth") ==480;assert not errors,errors;browser.close();print('PASS: actual locally generated WebM decoded and played in Chromium via data URI test harness; no third-party content or live HLS tested.')
