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
    loc('#search').fill('Атака титнов')
    loc('#suggestions button').first.wait_for()
    assert 'Атака титанов' in loc('#suggestions').inner_text()
    loc('#search').press('ArrowDown')
    loc('#search').press('Enter')
    loc('#similarOpen').click()
    loc('#selection .pick-title').first.wait_for()
    page.keyboard.press('Escape')
    loc('#franchiseOpen').click()
    loc('#selection .pick-title').first.wait_for()
    page.keyboard.press('Escape')
    loc('#navMore').click()
    loc('#byMood').click()
    loc('#selection button').filter(has_text='За один вечер').click()
    loc('#selection .pick-title').first.wait_for()
    assert not errors,errors
    print('PASS search & recommendations')
