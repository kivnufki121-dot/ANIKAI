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
    page.close()
    page=start("""window.anikai={
        room:async(cmd)=>cmd==='addresses'?['127.0.0.1']:cmd==='start'?{internet:true,live:false,control:false,url:'https://example.invalid/#mock',until:Date.now()+3600000}:cmd==='state',
        onRoom:cb=>window.receive=cb
    }""")
    loc=page.locator
    loc("#offlineDemo").evaluate("btn=>btn.click()")
    loc("#watchParty").click()
    loc("#connect").get_by_text('Через интернет',exact=True).click()
    loc('#connect input[aria-label^="Передавать видео"]').uncheck()
    loc('#connect').get_by_text('Создать комнату',exact=True).click()
    loc('#connect').get_by_text('Свои копии · через интернет',exact=True).wait_for()
    page.keyboard.press('Escape')
    page.evaluate("document.getElementById('playerStage').requestFullscreen()")
    page.evaluate("window.receive({cmd:'members',list:[{name:'Лена',id:'1',approved:false}]})")
    loc("#playerStage .room-toast").click()
    loc("#connect").get_by_text('Впустить',exact=True).wait_for()
    assert not page.evaluate("!!document.fullscreenElement")
    loc("#connect").get_by_text('Закрыть комнату',exact=True).click()
    assert not errors,errors
    print("PASS fullscreen request and host controls")
    page.close()
    # An unverified Cloudflare address must stay private until a successful
    # retry or an explicit override. Retrying must keep the original room.
    page=start("""window.starts = 0; window.rechecks = 0;
      window.anikai={
        room:async cmd=>{
          if(cmd==='addresses')return ['127.0.0.1'];
          if(cmd==='start'){
            window.starts++;
            return {internet:true,live:false,control:true,linkStatus:'dns',
              url:'https://example.invalid/#mock',until:Date.now()+3600000};
          }
          if(cmd==='checkLink')return ++window.rechecks===1?'page':'ok';
          return cmd==='state';
        },
        onRoom:cb=>window.receive=cb
      }""")
    loc=page.locator
    loc("#offlineDemo").evaluate("btn=>btn.click()")
    loc("#watchParty").click()
    loc('#connect').get_by_text('Через интернет',exact=True).click()
    loc('#connect input[aria-label^="Передавать видео"]').uncheck()
    loc('#connect').get_by_text('Создать комнату',exact=True).click()
    loc('#roomBackup').wait_for()
    loc('#connect').get_by_text('Компьютер пока не находит адрес комнаты.',exact=True).wait_for()
    link=loc('#connect input[readonly]')
    assert not link.is_visible() and link.input_value() == ''
    assert not loc('#roomQR').is_visible()
    loc('#roomRecheck').click()
    loc('#connect').get_by_text('По ссылке пока не открывается эта комната.',exact=True).wait_for()
    assert not link.is_visible() and link.input_value() == ''
    loc('#roomRecheck').click()
    link.wait_for()
    assert link.input_value() == 'https://example.invalid/#mock'
    assert not loc('#roomBackup').is_visible()
    assert loc('#guestControl').is_checked()
    assert page.evaluate("document.querySelector('#guestControl').parentElement.textContent.includes('Передать')")
    assert page.evaluate('starts===1 && rechecks===2')
    loc('#connect').get_by_text('Закрыть комнату',exact=True).click()
    assert not errors,errors
    print('PASS DNS and wrong-page warnings, same-room retry, invitation visibility and controls')
    page.close()
    # Make the missing-address failure and its retry deterministic on isolated
    # runners. tests/direct-room.py checks the full, unmodified media connection.
    page=start(r"""window.calls=[];window.available=false;
      const Peer=window.RTCPeerConnection;
      window.RTCPeerConnection=class extends Peer {
        constructor(opts){super({...opts,iceServers:[]});}
        get localDescription(){
          const original = super.localDescription;
          if (!original) return null;
          const sdp=original.sdp.replace(/^a=candidate:.*\r\n/gm,'');
          const example='a=candidate:1 1 udp 2122260223 192.0.2.1 54321 typ host\r\n';
          return {type:original.type,sdp:sdp+(window.available?example:'')};
        }
      };
      window.anikai={
        room:async cmd=>{
          calls.push(cmd);
          if(cmd==='addresses')return ['127.0.0.1'];
          if(cmd==='start')return {internet:true,live:true,control:true,voiceControl:true,
            linkStatus:'dns',url:'https://example.invalid/#mock',until:Date.now()+3600000};
          if(cmd==='info')return null;
          return true;
        },
        onRoom:cb=>window.receive=cb
      }""")
    loc=page.locator
    loc("#offlineDemo").evaluate("btn=>btn.click()")
    wait_until(page,"document.querySelector('#video').readyState>=2")
    loc("#video").evaluate("v=>{v.loop=true;return v.play()}")
    loc("#watchParty").click()
    loc('#connect').get_by_text('Через интернет',exact=True).click()
    loc('#connect').get_by_text('Создать комнату',exact=True).click()
    page.evaluate("window.available=true")
    loc('#roomBackup').click()
    loc('#saveGuest').wait_for()
    wait_until(page,"document.querySelector('#guestVoice').checked")
    assert loc('#guestControl').is_checked()
    assert loc('#connect input[readonly]').input_value().startswith('ANI1.')
    assert not loc('#roomQR').is_visible()
    loc('#saveGuest').click()
    assert page.evaluate("calls.includes('saveGuest') && calls.filter(c=>c==='end').length===1")
    loc('#connect').get_by_text('Закрыть комнату',exact=True).click()
    page.evaluate("window.available=false")
    loc('#pairMode').click()
    loc('#connect').get_by_text('Создать код',exact=True).click()
    loc('#connect .room-warning').filter(has_text='Нет сетевого адреса').wait_for()
    assert not loc('#saveGuest').is_visible()
    assert loc('#connect input[readonly]').input_value() == ''
    assert loc('#connect').get_by_text('Создать код',exact=True).is_enabled()
    assert not errors,errors
    print('PASS direct fallback, saved guest file request, pause and voice permissions')
    browser.close()
