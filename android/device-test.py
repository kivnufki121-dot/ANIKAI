"""Install smoke test for the signed Android release. Optional cross-machine mode uses an encrypted synthetic invitation."""

import json
import os
import re
import sys
import subprocess as sp
import time
import xml.etree.ElementTree as ET
from pathlib import Path

remote = "--remote" in sys.argv
pkg = "app.anikai.mobile.next"
activity = pkg + "/app.anikai.mobile.MainActivity"
screens = Path("android/screens")
screens.mkdir(exist_ok=True)


def shell(*args):
    return sp.check_output(["adb", "shell", *args], text=True, timeout=22).strip()


def screen(name):
    (screens / (name + ".png")).write_bytes(
        sp.check_output(["adb", "exec-out", "screencap", "-p"], timeout=20)
    )


def ui(label):
    output = []
    for attempt in range(9 if remote else 5):
        time.sleep(1.6)
        try:
            path = f"/sdcard/view-{time.monotonic_ns()}.xml"
            shell("uiautomator", "dump", path)
            tree = ET.fromstring(shell("cat", path))
        except (ET.ParseError, sp.CalledProcessError, sp.TimeoutExpired):
            continue
        # During initial boot the launcher can briefly obscure the app.
        if any(n.get("text") == "Pixel Launcher isn't responding" for n in tree.iter("node")):
            wait = next((n for n in tree.iter("node") if n.get("text") == "Wait"), None)
            if wait is not None:
                x, y, x1, y1 = map(int, re.findall(r"\d+", wait.get("bounds")))
                shell("input", "tap", str((x + x1) // 2), str((y + y1) // 2))
                continue
        output = []
        for node in tree.iter("node"):
            text = (node.get("text", "") + " " + node.get("content-desc", "")).strip()
            if text:
                output.append(text[:40])
            if label in text or (label == "Поле ввода" and node.get("class") == "android.widget.EditText"):
                coords = list(map(int, re.findall(r"\d+", node.get("bounds", ""))))
                if len(coords) == 4:
                    print("PASS", label, flush=True)
                    return coords
    if not remote:
        print("Visible", output[:25])
    else:
        hints = ("Войти", "Запросить", "Подключаемся", "Соединение", "Нет видео", "Комната", "Ожидаем", "В эфире", "В комнате", "Пауза", "Отключено", "Не удалось", "Проверьте")
        print("Status", [x for x in output if x.startswith(hints)])
    raise AssertionError("Missing " + label)


def tap(label):
    a, b, c, d = ui(label)
    shell("input", "tap", str((a + c) // 2), str((b + d) // 2))


def remote_room():
    temp = Path(os.environ["RUNNER_TEMP"])
    raw = sp.check_output([
        "openssl", "pkeyutl", "-decrypt", "-inkey", str(temp / "viewer.pem"),
        "-pkeyopt", "rsa_padding_mode:oaep", "-pkeyopt", "rsa_oaep_md:sha256",
        "-in", str(temp / "invite.bin"),
    ])
    url, name = json.loads(raw)
    if not re.fullmatch(r"https://[a-z0-9-]+\.trycloudflare\.com/#[\w-]{32}", url):
        raise ValueError("Invalid invitation")
    if not re.fullmatch(r"Guest-[0-9a-f]{8}", name):
        raise ValueError("Invalid name")
    # Keep both the playback buttons and the chat accessible to UI Automator.
    shell("wm", "size", "1080x2820")
    shell("wm", "density", "340")
    shell("am", "start", "-W", "-n", activity, "-a", "android.intent.action.SEND",
          "-t", "text/plain", "--es", "android.intent.extra.TEXT", url)
    tap("Войти в комнату")
    tap("Поле ввода")
    shell("input", "text", name)
    tap("Запросить вход")
    ui("В эфире")
    tap("Пауза для всех")
    ui("В комнате пауза")
    tap("Продолжить")
    ui("В комнате идёт просмотр")
    tap("Поле ввода")
    shell("input", "text", "confirmed")
    tap("Отправить")
    ui("Отключено")
    print("PASS signed Android client, shared pause, resume, chat and revocation")


if remote:
    try:
        remote_room()
    except Exception as e:
        # Keep invitations, tokens, private keys and the adb command out of logs.
        print("FAIL Android room", type(e).__name__, str(e) if isinstance(e, AssertionError) else "")
        sys.exit(1)
    sys.exit(0)


try:
    shell("am", "start", "-W", "-n", activity)
    time.sleep(8)
    screen("home")
    ui("Смотреть вместе")
    tap("Подробнее")
    time.sleep(1)
    screen("detail")
    ui("AniStar")
    shell("input", "keyevent", "KEYCODE_BACK")
    ui("Смотреть вместе")
    shell(
        "am",
        "start",
        "-W",
        "-n",
        activity,
        "-a",
        "android.intent.action.SEND",
        "-t",
        "text/plain",
        "--es",
        "android.intent.extra.TEXT",
        "https://demo-android-room.trycloudflare.com/#" + "a" * 32,
    )
    ui("Вход в комнату")
    screen("room")
    tap("Войти по коду")
    ui("Смотреть вдвоём")
    ui("Создать ответ")
    screen("pair")
    shell("input", "keyevent", "KEYCODE_BACK")
    ui("Вход в комнату")
    print("PASS bundled direct guest screen and return")
    shell("am", "start", "-W", "-n", activity, "-a", "android.intent.action.SEND",
          "-t", "text/plain", "--es", "android.intent.extra.TEXT", "ANI1."+"x"*2470)
    ui("Код вставлен")
    tap("Создать ответ")
    ui("Код неполный")
    shell("input", "keyevent", "KEYCODE_BACK")
    ui("Вход в комнату")
    print("PASS long direct invitation via share, manual action required and invalid code rejected")
    shell("am", "start", "-W", "-n", activity, "-a", "android.intent.action.SEND",
          "-t", "text/plain", "--es", "android.intent.extra.TEXT", "https://demo-android-room.trycloudflare.com/#" + "a" * 32)
    ui("Вход в комнату")
    tap("Войти в комнату")
    ui("Запросить вход")
    screen("guest")
    shell("input", "keyevent", "KEYCODE_BACK")
    ui("Вход в комнату")
    shell("input", "keyevent", "KEYCODE_BACK")
    ui("Смотреть вместе")
    assert pkg in shell("dumpsys", "activity", "activities")
    print(
        "PASS Android installation, signed APK, home, details, Android share, invitation and Back"
    )
except Exception:
    screen("failure")
    print(
        shell("logcat", "-d", "-t", "600", "AndroidRuntime:E", "chromium:E", "*:S")[
            -2400:
        ]
    )
    raise
