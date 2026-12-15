"""Verify the installed Android player's audio selector using a generated MP4."""
import re
import subprocess as sp
import time
from pathlib import Path
from xml.etree import ElementTree as ET
import imageio_ffmpeg

sample = Path("anikai-two-tracks.mp4")
sp.run([imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-f", "lavfi", "-i",
        "color=c=purple:size=320x180:rate=5", "-f", "lavfi", "-i", "sine=frequency=400",
        "-f", "lavfi", "-i", "sine=frequency=800", "-t", "120",
        "-map", "0:v", "-map", "1:a", "-map", "2:a", "-c:v", "libx264",
        "-pix_fmt", "yuv420p", "-preset", "ultrafast", "-c:a", "aac",
        "-metadata:s:a:0", "language=rus", "-metadata:s:a:1", "language=eng",
        "-movflags", "+faststart", "-y", str(sample)], check=True)


def shell(*args):
    return sp.check_output(["adb", "shell", *args], timeout=25, text=True)


def find(needle, tap=False, attempts=6):
    items = []
    for attempt in range(attempts):
        time.sleep(1.0)
        try:
            path = "/sdcard/voices.xml"
            shell("uiautomator", "dump", path)
            items = list(ET.fromstring(shell("cat", path)).iter("node"))
        except (ET.ParseError, sp.CalledProcessError, sp.TimeoutExpired):
            continue
        # During initial boot the launcher can briefly obscure the app.
        if any(n.get("text") == "Pixel Launcher isn't responding" for n in items):
            wait = next((n for n in items if n.get("text") == "Close app"), None)
            if wait is not None:
                x, y, x1, y1 = map(int, re.findall(r"\d+", wait.get("bounds")))
                shell("input", "tap", str((x + x1) // 2), str((y + y1) // 2))
                continue
        # A fresh Pixel emulator shows Android's full-screen tutorial
        # on first playback. Dismiss only this specific system overlay.
        if any(n.get("text")=="Viewing full screen" and n.get("package") in ("com.android.systemui","android") for n in items):
            got_it=next((n for n in items if n.get("text")=="Got it" and n.get("package") in ("com.android.systemui","android")),None)
            if got_it is not None:
                x,y,x1,y1=map(int,re.findall(r"\d+", got_it.get("bounds")))
                shell("input","tap",str((x+x1)//2),str((y+y1)//2))
                continue
        choices = [i for i in items if i.get("checkable") == "true"]
        for item in items:
            text = item.get("text", "") + " " + item.get("content-desc", "")
            if isinstance(needle, int):
                if len(choices) != 2 or item is not choices[needle]:
                    continue
            elif needle not in text:
                continue
            if tap:
                x, y, x1, y1 = map(int, re.findall(r"\d+", item.get("bounds")))
                shell("input", "tap", str((x+x1)//2), str((y+y1)//2))
            return item
    print("Visible",[(n.get("text","") or n.get("content-desc",""))[:45] for n in items if n.get("text") or n.get("content-desc")][:18])
    raise AssertionError("Missing element " + str(needle))


remote = "/sdcard/Download/" + sample.name
sp.run(["adb", "push", str(sample), remote], check=True)
for _ in range(6):
    shell("am", "broadcast", "-a", "android.intent.action.MEDIA_SCANNER_SCAN_FILE", "-d", "file://" + remote)
    time.sleep(2)
    if sample.name in shell("content","query","--uri","content://media/external/video/media","--projection","_display_name"):
        print("PASS test MP4 indexed by Android")
        break
try:
    find("Открыть видео с телефона", True)
    try:
        find("anikai-two", True, attempts=3)
    except AssertionError:
        # DocumentsUI may show an empty Recents root during first boot.
        find("Show roots", True)
        find("Downloads", True)
        find("anikai-two", True)
    print("PASS opened local MP4 from Android DocumentsUI")
    find("Выбрать аудиодорожку", True)
    find(1, True)
    find("Выбрать аудиодорожку", True)
    assert find(1).get("checked") == "true"
    print("PASS Android native media player selected the second audio track")
finally:
    print(shell("logcat","-d","-t","1200","AnikaiAudio:D","MediaPlayerNative:W","*:S")[-1600:])
    Path("android/screens/audio.png").write_bytes(
        sp.check_output(["adb", "exec-out", "screencap", "-p"], timeout=20))

