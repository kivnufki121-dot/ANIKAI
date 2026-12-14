from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1360,'height':900}); errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    preview=(root/'tests/preview.html').read_text(); shim="<script>window.__testStorage=window.__testStorage||{};Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>window.__testStorage[k]??null,setItem:(k,v)=>window.__testStorage[k]=v}});window.fetch=()=>Promise.reject(Error('offline test'));</script>"; html=preview.replace('<body>','<body>'+shim,1)
    page.set_content(html);page.wait_for_selector('.tile')
    page.wait_for_function("document.querySelector('#catalogStatus').textContent.includes('Онлайн-каталог недоступен')")
    assert page.locator('.tile').count()==18
    page.locator('#search').fill('Наруто');page.locator('#search').press('Enter');page.wait_for_timeout(300)
    assert page.locator('.tile').count()==1
    page.locator('.fav').click();page.locator('[data-view=favorites]').click();assert page.locator('.tile').count()==1
    page.locator('.poster').click();assert page.locator('#detailTop h1').inner_text()=='Наруто'
    page.locator('#detailTop select[aria-label="Статус в медиатеке"]').select_option('Смотрю');page.locator('#episodes button').nth(1).click();assert 'серия 2' in page.locator('#epInfo').inner_text().lower()
    page.locator('#addSource').click();page.locator('#sourceName').fill('Русский дубляж');page.locator('#sourceUrl').fill('https://example.com/video.mp4');page.locator('#sourceForm button[type=submit]').click();assert page.locator('#dub option').inner_text()=='Русский дубляж'
    assert page.locator('#quality').is_disabled()
    page.locator('#settingsOpen').click();page.locator('#theme').select_option('amoled');assert page.locator('body').get_attribute('data-theme')=='amoled';page.locator('#settings button.primary').click()
    page.locator('[data-view=library]').click();assert page.locator('.tile').count()==1
    saved=page.evaluate("window.__testStorage");page=browser.new_page(viewport={'width':1360,'height':900});page.on('pageerror',lambda e: errors.append(str(e)));page.evaluate("v=>window.__testStorage=v",saved);page.set_content(html);page.wait_for_selector('.tile');assert page.locator('body').get_attribute('data-theme')=='amoled';page.locator('[data-view=library]').click();assert page.locator('.tile').count()==1
    assert not errors,errors
    print('PASS: offline catalog, Russian search, favorites, title details, episode selection, source selection, actual quality constraint, theme, library and persistence. Video playback not tested.')
    page.locator('[data-view=catalog]').last.click();page.screenshot(path=str(root/'tests/interface.png'),full_page=False);browser.close()
