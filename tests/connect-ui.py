"""Regression checks with production CSP, real bundled media and isolated storage.
Run npm run build first. Set CHROMIUM to override the local executable.
"""
import mimetypes
import os
import time
import shutil
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
dist = root / 'dist'
origin = 'https://app.test/'
errors = []

def wait_until(page, expression):
    deadline = time.monotonic() + 10
    while not page.evaluate(expression):
        if time.monotonic() > deadline:
            raise AssertionError(expression)
        page.wait_for_timeout(40)

def route(request):
    url = urlparse(request.request.url)
    if url.hostname != 'app.test':
        return request.abort()
    path = (dist / url.path.lstrip('/')).resolve()
    if not path.is_relative_to(dist) or not path.is_file():
        return request.fulfill(status=404, body='missing')
    request.fulfill(path=path,content_type=mimetypes.guess_type(path.name)[0] or 'application/octet-stream')

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or shutil.which('chromium'))
    def start(script=None):
        page = browser.new_page(viewport={'width':1360, 'height':900})
        page.route('**/*', route)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.set_default_timeout(10000)
        if script:
            page.add_init_script(script)
        page.goto(origin+'index.html')
        wait_until(page, "document.querySelector('#cards .tile') !== null")
        return page
    page=start("""window.anikai={room:async(cmd)=>cmd==='addresses'?['127.0.0.1']:cmd==='start'?{url:'http://127.0.0.1:10241/#test',control:true}:cmd==='state',cloud:async cmd=>cmd==='choose'?{name:'Folder'}:{written:true},onRoom:cb=>window.receive=cb}""")
    loc=page.locator
    loc('#settingsOpen').click()
    loc('#settingsConnect').click()
    loc('#connect').get_by_text('Выбрать папку',exact=True).click()
    loc("#connect input[placeholder^='Пароль от']").fill("123456789012")
    loc('#connect').get_by_text('Сохранить в папку',exact=True).click()
    loc('#connect').get_by_text('Файл ANIKAI.anikai записан.',exact=False).wait_for()
    loc('#connect').get_by_text('Создать комнату',exact=True).click()
    loc('#connect').get_by_text('Комната активна',exact=False).wait_for()
    page.evaluate("window.receive({cmd:'chat',chat:[{name:'Тест',text:'Привет'}]})")
    loc('#connect').get_by_text('Тест · Привет').wait_for()
    loc('#connect').get_by_text('Закрыть комнату',exact=True).click()
    page.keyboard.press('Escape')
    page.keyboard.press('Escape')
    loc('#statsOpen').click()
    assert loc('#profileCalendar button').count()>=28
    page.keyboard.press('Escape')
    assert not errors,errors
    print('PASS desktop connections UI and calendar')
