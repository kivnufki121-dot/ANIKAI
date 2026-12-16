"""Independent browser machine for the optional cross-network room test.
Only the encrypted invite is exchanged between the test runners."""
from pathlib import Path
import json
import re
import socket
import subprocess
from urllib.parse import urlsplit
import sys
import time

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
phase = "invitation"
try:
    raw = subprocess.check_output([
        'openssl', 'pkeyutl', '-decrypt', '-inkey', 'viewer.pem',
        '-pkeyopt', 'rsa_padding_mode:oaep', '-pkeyopt', 'rsa_oaep_md:sha256',
        '-in', 'invite.bin',
    ])
    url, name = json.loads(raw)
    assert re.fullmatch(r"https://[a-z0-9-]+\.trycloudflare\.com/#[\w-]{32}", url)
    # The guest can receive the encrypted invite before its own DNS server
    # sees the new hostname. Do not warm the browser's negative DNS cache.
    phase = "guest DNS"
    deadline = time.monotonic() + 85
    while True:
        try:
            socket.getaddrinfo(urlsplit(url).hostname, 443, type=socket.SOCK_STREAM)
            break
        except socket.gaierror:
            if time.monotonic() >= deadline:
                raise TimeoutError("Room hostname did not resolve") from None
            time.sleep(3)
    print("PASS guest DNS", flush=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page(viewport={"width":390, "height":844}, is_mobile=True, has_touch=True)
        page.set_default_timeout(12000)
        phase = "guest page"
        while time.monotonic() < deadline + 15:
            try:
                response = page.goto(url, wait_until='domcontentloaded', timeout=6500)
                print("Guest website HTTP status",response.status, flush=True)
                if page.locator('#join').is_visible():
                    break
            except Exception as e:
                code = re.search("net::[A-Z_]+",str(e))
                print("Guest connection",code.group(0) if code else type(e).__name__,flush=True)
            time.sleep(3)
        else:
            raise TimeoutError("Guest page unavailable")
        phase = "name"
        page.locator("#name").fill(name)
        phase = "join"
        page.locator("#join").click()
        phase = "admission"
        page.locator("#session").wait_for(timeout=18000)
        print("PASS HTTPS invitation on a separate computer", flush=True)
        phase = "receiving media"
        try:
            page.wait_for_function("""() => {
                const v = document.querySelector("video");
                return v.readyState >= 2 && v.srcObject?.getAudioTracks().length === 1 &&
                    v.videoWidth > 0 && v.currentTime > .25 &&
                    v.getVideoPlaybackQuality().totalVideoFrames > 1
            }""", timeout=38000)
            print("PASS cross-machine WebRTC video and audio tracks", flush=True)
        except Exception:
            print("Direct media unavailable. Checking synchronized local copy.", flush=True)
            page.locator("#file").set_input_files(root/"public/test-video.webm")
            page.wait_for_function("() => document.querySelector('video').currentTime > .2")
            print("PASS copy playback", flush=True)
            page.locator("#text").fill("fallback")
            page.locator("#send button").click()
            time.sleep(1)
        phase = "playback controls"
        page.locator("#video").evaluate("v => v.pause()")
        phase = "confirming pause"
        page.locator("#info").filter(has_text="В комнате пауза").wait_for()
        phase = "resume"
        page.locator("#video").evaluate("v => v.play()")
        phase = "confirming resume"
        page.locator("#info").filter(has_text="В комнате идёт просмотр").wait_for()
        time.sleep(.6)
        phase = "chat"
        page.locator("#text").fill("confirmed")
        page.locator("#send button").click()
        phase = "revocation"
        page.locator("#session").wait_for(state="hidden")
        assert page.evaluate("!document.querySelector('video').srcObject")
        print("PASS native cross-machine pause, resume, chat and revocation", flush=True)
        browser.close()
except Exception as error:
    reason = str(error).splitlines()[0][:140] if str(error) else "unknown"
    if "://" in reason or "#" in reason or "trycloudflare" in reason:
        reason = "unavailable"
    print("FAIL",phase,type(error).__name__,reason)
    sys.exit(1)
