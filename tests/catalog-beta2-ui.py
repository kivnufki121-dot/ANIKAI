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
    page = start()
    loc = page.locator
    wait_until(page, "document.querySelector('#catalogStatus').textContent.includes('Офлайн')")
    assert loc('#cards .tile').count() == 18 and loc('#cards').bounding_box()['y'] < 650
    assert page.evaluate('document.querySelector("#heroArt img").naturalWidth > 1000')
    loc('#featuredNext').click()
    label = loc('#heroTitle').inner_text()
    loc('#featuredFav').click()
    assert loc('#heroTitle').inner_text() == label and loc('#featuredFav').get_attribute('aria-pressed') == 'true'
    loc('#state').select_option('released')
    assert loc('.tile').count() == 17
    loc('#genre').select_option('action')
    loc('#categoriesOpen').click()
    loc('#genreMode').select_option('exclude')
    loc('[data-genre=drama]').click()
    assert 0 < loc('.tile').count() < 17
    loc('#resetFilters').click()
    assert loc('.tile').count() == 18
    loc('#studioPage').select_option('MAPPA')
    assert loc('.tile').count() == 4
    loc('#resetFilters').click()
    page.keyboard.press('Control+k')
    assert page.evaluate("document.activeElement.id === 'search'")
    loc('#search').fill('Дороро')
    page.keyboard.press('Enter')
    assert loc('.tile .fav').get_attribute('data-id') == '37520'
    loc('.poster').click()
    loc('#markWatched').click()
    loc('#back').click()
    assert loc('#search').input_value() == 'Дороро' and loc('.tile').count() == 1
    page.reload()
    loc('[data-view=favorites]').click()
    assert loc('.tile h3').inner_text() == label
    loc('[data-view=history]').click()
    assert loc('.tile h3').inner_text() == 'Дороро'
    loc('#settingsOpen').click()
    loc('[data-jump=checkSection]').click()
    loc('#offlineDemo').click()
    assert loc('#settings').is_hidden()
    wait_until(page, 'document.querySelector("video").readyState>=2')
    loc('#back').click()
    loc('.logo').click()
    widths = [1920,1360,1181,1024,991,840,750,601,600,551,550,500,390,360]
    for sidebar in [False, True]:
        if sidebar:
            page.set_viewport_size({'width':1360,'height':900})
            loc('#settingsOpen').click()
            loc('#sidebarMode').check()
            page.keyboard.press('Escape')
            wait_until(page,"document.body.classList.contains('side-nav')")
        for width in widths:
            page.set_viewport_size({'width':width,'height':800})
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),(sidebar,width)
            header = loc('header').bounding_box()
            main = loc('main').bounding_box()
            if sidebar and width > 600:
                assert main['x'] >= header['width']-1,(width,header,main)
            elif sidebar:
                assert header['width'] >= width-1 and main['x'] < 1,(width,header,main)
    page.close()
    print('PASS: offline artwork, filters, keyboard search, favorites, history, diagnostics, 14 widths in both navigation modes')

    page = start("""window.calls=0; window.anikai={
      load:async()=>({}), store:async()=>{throw Error('write failed')},
      catalogSnapshot:async(mode,q)=>{window.calls++;return {list:Array.from({length:18},(_,i)=>({id:9000+i,name:'Test '+q.page+' '+i})),hasMore:q.page==='1'}},
      details:async()=>({}),related:async()=>[]
    }""")
    loc = page.locator
    loc('#search').fill('Test')
    loc('#search').press('Enter')
    loc('#next').click()
    wait_until(page, "document.querySelector('h3:not(.category-heading h3)') && document.querySelector('.tile h3').textContent==='Test 2 0'")
    loc('.tile .fav').first.click()
    assert loc('#saveWarning').is_visible()
    loc('.poster').nth(14).scroll_into_view_if_needed()
    page.wait_for_timeout(200)
    y = page.evaluate('scrollY')
    loc('.poster').nth(14).click()
    loc('#back').click()
    assert page.evaluate('window.calls') == 3
    assert loc('#pageLabel').inner_text() == 'Страница 2'
    assert loc('#search').input_value() == 'Test'
    assert y > 0 and abs(page.evaluate('scrollY')-y)<5
    assert not errors, errors
    print('PASS: pagination and scroll position on return, no refetch, visible save error')
    browser.close()
