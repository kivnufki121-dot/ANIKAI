"""Production direct room, tested between clean browser contexts or separate CI machines."""
from pathlib import Path
import mimetypes, os, shutil, subprocess, sys, tempfile, time, zipfile
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
dist = root / "dist"
android_peer = os.getenv("ANIKAI_ANDROID") == "yes"
def until(page, condition, label, timeout=16):
    deadline=time.monotonic()+timeout
    while not page.evaluate(condition):
        if time.monotonic()>deadline:
            raise TimeoutError(label)
        page.wait_for_timeout(80)

# Keep the browser's normal ICE gathering for the loopback test.  The Windows
# runner may expose no host candidate when iceServers is forcibly emptied,
# making the production SDP validator (correctly) reject the offer.
isolated = ""
def diagnostics(page):
    # Log transport types and counters only. No addresses, codes, URLs, or keys.
    def log(msg):
        if msg.text.startswith("PAIR "):print(msg.text,flush=True)
    page.on("console",log)
    page.add_init_script("""
        const Peer = window.RTCPeerConnection;
        window.RTCPeerConnection = class extends Peer {
          constructor(opts){
            super(opts);
            window.testConnection = this;
            const states=()=>console.log("PAIR "+[this.signalingState,this.iceConnectionState,this.connectionState].join("/"));
            for(const event of ["signalingstatechange","iceconnectionstatechange","connectionstatechange"])this.addEventListener(event,states);
            this.addEventListener("icecandidate",e=>{
              if(e.candidate)console.log("PAIR "+e.candidate.protocol+" "+e.candidate.type);
            });
            const poll=setInterval(async()=>{
              if(this.connectionState==="closed"){clearInterval(poll);return;}
              const rows=Array.from((await this.getStats()).values());
              const pairs=rows.filter(x=>x.type==="candidate-pair").map(x=>[x.state,x.requestsSent,x.responsesReceived]);
              console.log("PAIR checks "+JSON.stringify(pairs.slice(0,8)));
            },6000);
          }
        };
    """)

def make_host(browser,remote=False):
    host=browser.new_page(viewport={"width":1280,"height":920})
    host.set_default_timeout(12000)
    host.on("pageerror", lambda e: print("PAGEERROR", type(e).__name__, flush=True))
    def route(r):
        u=urlparse(r.request.url)
        path=(dist/u.path.lstrip("/")).resolve()
        if u.hostname!="app.test" or not path.is_relative_to(dist) or not path.is_file():
            return r.abort()
        mime="text/javascript" if path.suffix in [".mjs",".js"] else mimetypes.guess_type(path.name)[0]
        r.fulfill(path=path,content_type=mime or "application/octet-stream")
    host.route("**/*",route)
    if not remote:host.add_init_script(isolated)
    else:diagnostics(host)
    host.add_init_script("""
        window.anikai={room:async(cmd)=>{
          if(cmd==='addresses')return ['127.0.0.1'];
          if(cmd==='info')return null;
          throw Error("No signaling HTTP server in a direct room");
        }};
    """)
    host.goto("https://app.test/index.html")
    l=host.locator
    l("#offlineDemo").evaluate("btn=>btn.click()")
    until(host,"document.querySelector('#video').readyState>=2","demo")
    until(host,"document.querySelector('#video').videoWidth>0","demo dimensions",42)
    l("#video").evaluate("v=>{v.loop=true;return v.play()}")
    l("#watchParty").click()
    l("#pairMode").click()
    l("#connect").get_by_text("Создать код",exact=True).click()
    # A cold Windows runner may spend several seconds starting the fake-media
    # capture and ICE stack before the local offer is encoded.  Keep this
    # bounded, but allow the same margin used by the subsequent connection
    # handshake instead of failing a healthy room on runner startup noise.
    try:
        until(host,"document.querySelector('#connect input[readonly]').value.startsWith('ANI1.')","offer",42)
    except TimeoutError:
        print("ROOM DEBUG", host.locator("#connect").inner_text()[:400], flush=True)
        raise
    assert not l("#roomQR").is_visible()
    return host,l("#connect input[readonly]").input_value()

def make_guest(browser,mode,remote=False):
    page=browser.new_page(viewport={"width":390,"height":844},is_mobile=True,has_touch=True)
    page.set_default_timeout(12000)
    if not remote:page.add_init_script(isolated)
    else:diagnostics(page)
    if mode=="apk":
        apk=zipfile.ZipFile(os.environ["ANIKAI_TEST_APK"])
        def assets(r):
            u=urlparse(r.request.url)
            name=u.path.lstrip("/") or "direct.html"
            if u.hostname!="direct.anikai.invalid" or name not in ("direct.html","direct.js","playback.js","icon.svg","guest.css"):return r.abort()
            r.fulfill(body=apk.read("assets/guest/"+name),content_type=mimetypes.guess_type(name)[0])
        page.route("**/*",assets)
        page.goto("https://direct.anikai.invalid/")
    else:
        page.goto((dist/"ANIKAI-Guest.html").as_uri())
    page.locator("#pairInput").fill("ANI1.malformed")
    page.locator("#join").click()
    page.locator("#directStatus").filter(has_text="Код неполный").wait_for()
    return page

def answer(page,code):
    page.locator("#pairInput").fill(code)
    page.locator("#join").click()
    until(page,"document.querySelector('#answer').value.startsWith('ANS1.')","answer")
    assert not page.locator("#session").is_visible()
    return page.locator("#answer").input_value()

def accept(host,code):
    l=host.locator
    l("#pairAnswer").fill("ANS1.bad")
    l("#pairAccept").click()
    l("#connect .room-warning").filter(has_text="Код неполный").wait_for()
    l("#pairAnswer").fill(code)
    l("#pairAccept").click()
    until(host,"document.querySelector('#connect .room-status').innerText.includes('В эфире')","host link",42)
    assert l("#pairAnswer").input_value()==""
    assert l("#connect input[readonly]").input_value()==""

def check_guest(page):
    until(page,"document.querySelector('video').videoWidth>0 && document.querySelector('video').srcObject?.getAudioTracks().length>0","guest video and audio",43)
    l=page.locator
    assert l("#answer").input_value()==""
    assert not l("#controls").is_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
    if l("#listen").is_visible():l("#listen").tap()
    l("#text").fill("готово")
    l("#send button").tap()
    l("#messages").filter(has_text="готово").wait_for()
    print("PASS guest video, audio, private controls and chat",flush=True)

def check_guest_microphone(host, guest):
    """Exercise the explicit consent path with a real WebRTC sender/receiver."""
    guest.wait_for_function("() => !document.querySelector('#microphone').hidden")
    guest.evaluate("""() => {
      const media = navigator.mediaDevices;
      const original = media.getUserMedia.bind(media);
      window.__micCalls = 0;
      window.__denyMic = true;
      media.getUserMedia = constraints => {
        window.__micCalls++;
        if (window.__denyMic)
          return Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
        return original(constraints);
      };
    }""")
    guest.locator("#microphone").tap()
    guest.locator("#error, #info").filter(has_text="Не удалось включить микрофон").wait_for()
    assert guest.evaluate("window.__micCalls") == 1
    assert guest.locator("#muteMicrophone").is_hidden()
    guest.evaluate("window.__denyMic=false")
    guest.locator("#microphone").tap()
    guest.locator("#muteMicrophone").wait_for()
    guest.wait_for_function("""() =>
      window.testConnection?.getSenders().some(s => s.track?.kind === 'audio' && s.track.readyState === 'live')
    """)
    host.wait_for_function("""() => [...document.querySelectorAll('audio')].some(a =>
      a.srcObject?.getAudioTracks().some(t => t.readyState === 'live'))
    """, timeout=20000)
    assert guest.evaluate("window.__micCalls") == 2
    guest.locator("#muteMicrophone").tap()
    guest.locator("#muteMicrophone").filter(has_text="Включить звук микрофона").wait_for()
    assert guest.evaluate("() => window.testConnection.getSenders().find(s => s.track?.kind === 'audio').track.enabled === false")
    print("PASS microphone denial, opt-in capture, guest sender and host receiver",flush=True)

def enable_controls(host):
    if android_peer:
        # Check the receiver's RTCP reports for audio and video before enabling
        # group controls. Never log routing details or room descriptions.
        until(host, """async () => {
          const stats = [...(await window.testConnection.getStats()).values()];
          return ['audio','video'].every(kind => stats.some(r =>
            r.type === 'remote-inbound-rtp' && r.kind === kind &&
            r.roundTripTimeMeasurements > 0));
        }""", "Android media reports", 35)
        print("PASS Android acknowledged audio and video",flush=True)
    else:
        host.locator("#connect .chat-scroll").filter(has_text="готово").wait_for(timeout=28000)
    host.locator("#guestControl").check()

def check_av_sync(host, guest):
    """Measure host/guest media clocks after pause, resume and a shared seek."""
    def drift():
        return guest.evaluate("""() => {
          const host = window.__syncHostTime;
          const value = document.querySelector('#video')?.currentTime;
          return Number.isFinite(host) && Number.isFinite(value) ? Math.abs(value - host) : null;
        }""")
    def sample_host():
        host_time = host.locator("#video").evaluate("v=>v.currentTime")
        guest.evaluate("t=>window.__syncHostTime=t", host_time)
        return host_time
    guest.wait_for_function("() => document.querySelector('#video').readyState >= 2")
    guest.wait_for_timeout(900)
    sample_host()
    assert drift() is not None and drift() < .75
    guest.locator("[data-cmd=pause]").tap()
    guest.locator("#info").filter(has_text="В комнате пауза").wait_for()
    host.wait_for_function("() => document.querySelector('#video').paused")
    guest.wait_for_timeout(350)
    sample_host()
    assert drift() < .25
    guest.locator("[data-cmd=play]").tap()
    guest.locator("#info").filter(has_text="идёт просмотр").wait_for()
    host.wait_for_function("() => !document.querySelector('#video').paused")
    guest.wait_for_timeout(900)
    sample_host()
    assert drift() < .75
    guest.locator("[data-cmd=pause]").tap()
    guest.locator("#info").filter(has_text="В комнате пауза").wait_for()
    host.wait_for_function("() => document.querySelector('#video').paused")
    guest.locator("#roomSeek:enabled").wait_for()
    guest.evaluate("""() => {
      const seek = document.querySelector('#roomSeek');
      seek.value = '1';
      seek.dispatchEvent(new Event('input', { bubbles: true }));
      seek.dispatchEvent(new Event('change', { bubbles: true }));
    }""")
    host.wait_for_function("() => Math.abs(document.querySelector('#video').currentTime - 1) < .35", timeout=10000)
    guest.wait_for_function("() => Math.abs(document.querySelector('#video').currentTime - 1) < .35", timeout=10000)
    sample_host()
    assert drift() < .25
    assert guest.evaluate("() => document.querySelector('video').srcObject?.getAudioTracks().some(t => t.readyState === 'live')")
    print("PASS A/V clock drift after pause, resume and shared seek",flush=True)

def check_pause(page):
    l=page.locator
    l("[data-cmd=pause]").tap()
    l("#info").filter(has_text="В комнате пауза").wait_for()
    page.wait_for_timeout(600)
    assert l("#video").evaluate("v=>v.paused")
    l("[data-cmd=play]").tap()
    l("#info").filter(has_text="идёт просмотр").wait_for()

def check_host(host):
    until(host,"document.querySelector('#video').paused","host pause",50 if android_peer else 25)
    until(host,"!document.querySelector('#video').paused","host resume",45 if android_peer else 20)
    if android_peer:
        host.locator("#connect .chat-scroll").filter(has_text="fromandroid").wait_for(timeout=60000)
        print("PASS Android chat delivered to Windows",flush=True)
    host.locator("#connect").get_by_text("Закрыть комнату",exact=True).click()
    print("PASS host confirmed shared pause, resume and shutdown",flush=True)

def loopback(browser,mode):
    host,code=make_host(browser)
    guest=make_guest(browser,mode)
    reply=answer(guest,code)
    print("Signal sizes",len(code),len(reply),flush=True)
    accept(host,reply)
    check_guest(guest)
    check_guest_microphone(host,guest)
    enable_controls(host)
    check_av_sync(host,guest)
    guest.locator("[data-cmd=pause]").tap()
    guest.locator("#info").filter(has_text="В комнате пауза").wait_for()
    assert host.locator("#video").evaluate("v=>v.paused")
    guest.locator("[data-cmd=play]").tap()
    guest.locator("#info").filter(has_text="идёт просмотр").wait_for()
    assert host.locator("#video").evaluate("v=>!v.paused")
    host.locator("#guestControl").uncheck()
    guest.locator("#controls").wait_for(state="hidden")
    host.locator("#connect").get_by_text("Закрыть комнату",exact=True).click()
    guest.locator("#session").wait_for(state="hidden")
    print("PASS direct "+mode+" playback, chat, shared controls, revocation and exit",flush=True)
    host.close()
    guest.close()

def remote(role, folder):
    # Only the local action can read the descriptions. Never print codes or browser logs.
    phase="launch"
    def outgoing(code):
        (folder/"pending").write_text(code,encoding="ascii")
        (folder/"pending").rename(folder/"outgoing")
    try:
        with sync_playwright() as pw:
            browser=pw.chromium.launch(channel="chrome",headless=True)
            if role=="host":
                phase="offer"
                host,code=make_host(browser,True)
                outgoing(code)
                print("PASS host generated invite",len(code),flush=True)
                phase="exchange"
                for _ in range(380 if android_peer else 300):
                    if (folder/"incoming").exists():break
                    host.wait_for_timeout(500)
                phase="direct connection"
                accept(host,(folder/"incoming").read_text(encoding="ascii"))
                print("PASS two computers connected",flush=True)
                phase="controls"
                enable_controls(host)
                check_host(host)
            else:
                phase="guest response"
                guest=make_guest(browser,"file",True)
                code=answer(guest,(folder/"incoming").read_text(encoding="ascii"))
                outgoing(code)
                print("PASS standalone HTML generated answer",len(code),flush=True)
                phase="media and chat"
                check_guest(guest)
                phase="pause"
                check_pause(guest)
                guest.locator("#session").wait_for(state="hidden")
                print("PASS remote pause, play, host shutdown",flush=True)
            browser.close()
    except Exception as e:
        print("FAIL",phase,type(e).__name__,flush=True)
        sys.exit(1)

if __name__=="__main__" and len(sys.argv)==3:
    remote(sys.argv[1],Path(sys.argv[2]))
elif __name__=="__main__":
    subprocess.run(["node","scripts/build-guest.cjs","dist"],cwd=root,check=True)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or shutil.which("chromium"),args=[
            "--disable-features=WebRtcHideLocalIpsWithMdns",
            "--force-webrtc-ip-handling-policy=default_public_and_private_interfaces",
            "--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream",
        ])
        loopback(browser,"file")
        if os.getenv("ANIKAI_TEST_APK"):loopback(browser,"apk")
        browser.close()
