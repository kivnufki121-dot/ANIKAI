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
    page=start()
    loc=page.locator
    loc('#settingsOpen').click()
    loc('[data-jump=checkSection]').click()
    loc('#offlineDemo').click()
    wait_until(page,'document.querySelector("video").readyState>=2')
    loc('#cinemaOpen').click()
    loc('#cinema input[type=range]').first.fill('155')
    loc('#cinema select').select_option('4/3')
    page.keyboard.press('Escape')
    loc('#moment').click()
    loc('#markDialog input').fill('Пример')
    loc('#markDialog input').press('Enter')
    assert 'Пример' in loc('#moments').inner_text()
    loc('#sleepTimer').click()
    loc('#timerDialog').get_by_text('20 мин',exact=True).click()
    assert '20 мин' in loc('#sleepTimer').inner_text()
    loc('#miniToggle').click()
    assert loc('#video').is_visible() and loc('#catalogView').is_visible()
    loc('#miniRestore').click()
    assert loc('#video').is_visible() and loc('#catalogView').is_hidden()
    assert not errors,errors
    print('PASS cinema controls')
    browser.close()
