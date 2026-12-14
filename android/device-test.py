"""Install smoke test for the signed Android release. Does not use real invitations."""

import re
import subprocess as sp
import time
import xml.etree.ElementTree as ET
from pathlib import Path

pkg = "app.anikai.mobile"
activity = pkg + "/.MainActivity"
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
    for attempt in range(5):
        time.sleep(1.6)
        try:
            path = f"/sdcard/view-{time.monotonic_ns()}.xml"
            shell("uiautomator", "dump", path)
            tree = ET.fromstring(shell("cat", path))
        except (ET.ParseError, sp.CalledProcessError, sp.TimeoutExpired):
            continue
        output = []
        for node in tree.iter("node"):
            text = (node.get("text", "") + " " + node.get("content-desc", "")).strip()
            if text:
                output.append(text[:40])
            if label in text:
                coords = list(map(int, re.findall(r"\d+", node.get("bounds", ""))))
                if len(coords) == 4:
                    print("PASS", label, flush=True)
                    return coords
    print("Visible", output[:25])
    raise AssertionError("Missing " + label)


def tap(label):
    a, b, c, d = ui(label)
    shell("input", "tap", str((a + c) // 2), str((b + d) // 2))


try:
    shell("am", "start", "-W", "-n", activity)
    time.sleep(8)
    screen("home")
    ui("Смотреть вместе")
    tap("Подробнее")
    time.sleep(1)
    screen("detail")
    ui("Найти озвучку")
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
