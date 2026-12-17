"""Exercise the actual UI files from a built APK with a synthetic catalog and profile."""

import json
import mimetypes
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

base = Path(__file__).resolve().parents[1]
z = zipfile.ZipFile(sys.argv[1])
title = {
    "id": 10317,
    "name": {"main": "Тестовый сериал"},
    "year": 2020,
    "shikimori": {"id": 40748},
    "episodes": [
        {"ordinal": n, "hls_720": "https://cdn.libria.fun/test.m3u8"}
        for n in range(1, 4)
    ],
}
for episode in (title["episodes"][0], title["episodes"][2]):
    episode["hls_1080"] = "https://cdn.libria.fun/test-high.m3u8"
alternate = {
    **title,
    "id": 10318,
    "name": {"main": "Тестовый сериал — другой релиз"},
    "episodes": [
        {"ordinal": 2, "hls_480": "https://cdn.libria.fun/alternate.m3u8"},
        {"ordinal": 4, "hls_1080": "https://cdn.libria.fun/alternate4.m3u8"},
    ],
}
wrong = {**alternate, "id": 10319, "shikimori": {"id": 999}}
blocked = {**alternate, "id": 10320, "is_blocked_by_copyrights": True}
invalid = {**alternate, "id": 10321, "episodes": [
    {"ordinal": 2, "hls_720": "https://example.invalid/not-a-stream.m3u8"}
]}
errors = []


def route(r):
    u = urlparse(r.request.url)
    if u.hostname == "aniliberty.top":
        r.fulfill(body=z.read("assets/art/32281.jpg"), content_type="image/jpeg")
        return
    if u.hostname != "appassets.androidplatform.net":
        r.abort()
        return
    if u.path == "/api/catalog":
        r.fulfill(
            body=json.dumps({"data": [title, wrong, blocked] if "page=2" not in u.query else [alternate, invalid],
                             "meta":{"pagination":{"total_pages":2}}}),
            content_type="application/json",
        )
        return
    if u.path.startswith("/api/releases/"):
        for release in [title, alternate, wrong, blocked, invalid]:
            if u.path == "/api/releases/" + str(release["id"]):
                r.fulfill(body=json.dumps(release), content_type="application/json")
                return
    key = "assets" + u.path + ("index.html" if u.path == "/" else "")
    if key not in z.namelist():
        r.fulfill(status=404, body="missing")
        return
    r.fulfill(
        body=z.read(key),
        content_type=mimetypes.guess_type(key)[0],
        headers={
            "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' https://aniliberty.top; media-src blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-src 'none'"
        },
    )


with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = b.new_page(
        viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True
    )
    p.set_default_timeout(6000)
    p.route("**/*", route)
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto("https://appassets.androidplatform.net/")

    def shot(s):
        p.wait_for_timeout(350)
        assert p.locator("main > section:visible").count() == 1
        assert p.evaluate("document.documentElement.scrollWidth <= innerWidth+1"), s

    shot("home")
    assert not errors
    p.locator("#featureSave").click()
    p.locator("#feature").click()
    p.locator("#voicePanel").get_by_text("AniStar ↗").wait_for()
    assert p.locator("#voicePanel button").count() == 1
    shot("detail")
    p.get_by_text("Найти озвучку").click()
    p.locator("#matches .tile").first.click()
    p.locator("#episode").wait_for()
    shot("episode")
    assert p.locator("#voicePanel button").all_text_contents() == ["AniDub ↗","AniStar ↗"]
    assert "серию 1" in p.locator("#voicePanel").inner_text()
    p.get_by_text("Найдено версий — 2.", exact=False).wait_for()
    assert p.get_by_text("evil.invalid").count() == 0
    assert p.locator("#dubEdition option").count() == 1
    assert p.locator("#dubEdition").is_disabled()
    p.locator("#quality").select_option("1080")
    assert p.evaluate("localStorage.getItem('video-height')") == "1080"
    p.locator("#episode").select_option("2")
    assert p.locator("#quality").input_value() == "720"
    p.locator("#episode").select_option("3")
    assert p.locator("#quality").input_value() == "1080"
    print("PASS Android quality preference survives a lower-resolution episode")
    p.locator("#episode").select_option("2")
    assert "серию 2" in p.locator("#voicePanel").inner_text()
    assert p.locator("#dubEdition option").count() == 2
    assert p.locator("#quality").input_value() == "720"
    p.locator("#dubEdition").select_option("10318")
    assert p.locator("#quality").input_value() == "480"
    assert p.evaluate("localStorage.getItem('dub-edition:al-10317')") == "10318"
    p.locator("#episode").select_option("3")
    assert p.locator("#dubEdition").input_value() == "10317"
    p.locator("#episode").select_option("4")
    assert p.locator("#dubEdition").input_value() == "10318"
    assert p.locator("#quality").input_value() == "1080"
    p.locator("#episode").select_option("2")
    assert p.locator("#dubEdition").input_value() == "10318"
    p.locator("#dubEdition").select_option("10317")
    assert p.locator("#quality").input_value() == "720"
    p.evaluate(
        """window.progress({id:'al-10317',title:'Тест',ep:'2',ms:70000,duration:300000,finished:false})"""
    )
    p.get_by_text("Продолжить с 1:10").wait_for()
    p.locator("#episode").select_option("3")
    p.evaluate("""window.progress({id:'al-10317',title:'Тест',ep:'3',ms:33000,duration:300000,finished:false})""")
    p.get_by_text("Продолжить с 0:33").wait_for()
    p.locator("#episode").select_option("2")
    p.get_by_text("Продолжить с 1:10").wait_for()
    p.locator("#dubEdition").select_option("10318")
    assert p.locator("#detail .panel button.primary").inner_text() == "Смотреть"
    p.locator("#dubEdition").select_option("10317")
    p.evaluate("""window.progress({id:'al-10317',title:'Тест',ep:'2',ms:70000,duration:300000,finished:false})""")
    p.locator("[data-tab=mine]").click()
    p.locator("#library").get_by_text("Серия 2 · 1:10").wait_for()
    p.locator("#favoritesTab").click()
    assert "Твоё имя" in p.locator("#library").inner_text()
    p.locator("#importTab").click()
    p.locator("#backup").set_input_files(
        {
            "name": "test.json",
            "mimeType": "application/json",
            "buffer": json.dumps(
                {
                    "version": 1,
                    "history": {
                        "3": {"anime": {"name": "Перенос"}, "episode": 3, "time": 625}
                    },
                }
            ).encode(),
        }
    )
    p.get_by_text("Серия 3 · 10:25").wait_for()
    encrypted = subprocess.check_output(
        [
            "node",
            "-e",
            'require("./electron/cloud.cjs").seal({version:1,favorites:{4:{name:"Лунный свет"}}},"test-only-password").then(b=>process.stdout.write(b))',
        ],
        cwd=base,
    )
    p.locator("#backup").set_input_files(
        {
            "name": "profile.anikai",
            "mimeType": "application/octet-stream",
            "buffer": encrypted,
        }
    )
    p.locator("#pass").fill("wrong")
    p.locator("#decrypt button").click()
    p.get_by_text("Проверьте пароль и файл.", exact=False).wait_for()
    p.locator("#pass").fill("test-only-password")
    p.locator("#decrypt button").click()
    p.locator("#library").get_by_text("Лунный свет").wait_for()
    assert p.locator("#pass").input_value() == ""
    p.locator("[data-tab=rooms]").click()
    shot("room")
    p.locator("#link").fill("https://bad.example.com/#123456")
    p.get_by_role("button", name="Войти по коду", exact=True).wait_for()
    p.get_by_role("button", name="Войти в комнату", exact=True).click()
    assert "Вставьте" in p.locator("#roomError").inner_text()
    p.evaluate(
        """window.invitation("https://demo-android-room.trycloudflare.com/#"+"a".repeat(32))"""
    )
    assert p.locator("#link").input_value().endswith("a" * 32)
    p.locator("[data-tab=main]").click()
    p.reload()
    p.locator("#recent").wait_for()
    for w in [320, 360, 412, 520, 720, 922]:
        p.set_viewport_size({"width": w, "height": 815})
        for tab in ["main", "mine", "rooms", "catalog"]:
            p.locator("[data-tab=" + tab + "]").click()
            assert p.evaluate("document.documentElement.scrollWidth <= innerWidth+1"), (
                tab,
                w,
            )
    # A built-in film with an exact season match acquires a playable release
    # without clicking the manual search button or accepting a dialog.
    p.set_viewport_size({"width":390,"height":844})
    title["shikimori"] = {"id":32281}
    title["id"] = 10444
    title["episodes"] = title["episodes"][:1]
    title["year"] = 2016
    title["name"] = {"main":"Твоё имя"}
    p.on("dialog",lambda d:(errors.append(d.message),d.dismiss()))
    p.reload()
    p.locator("#feature").click()
    p.locator("#episode").wait_for()
    assert p.locator("#dubEdition").input_value()=="10444"
    assert p.locator("#voicePanel button").count()==1
    assert not errors, errors
    print(
        "PASS home, search, details, episodes, quality, history, favorites, import, invites and 6 widths"
    )
    b.close()
