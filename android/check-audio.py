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
            elif needle=="anikai-two" and needle not in item.get("text",""):
                # Tapping DocumentsUI's thumbnail opens QuickView instead of
                # returning the selected video to the requesting Activity.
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
        find("List view",True,attempts=2)
    except AssertionError:
        pass
    try:
        find("anikai-two", True, attempts=3)
    except AssertionError:
        # DocumentsUI may show an empty Recents root during first boot.
        find("Show roots", True)
        find("Downloads", True)
        find("anikai-two", True)
    time.sleep(2)
    def focus():
        return [s.strip() for s in shell("dumpsys","window","windows").splitlines() if "mCurrentFocus" in s or "mFocusedApp" in s]
    print("Activity after selecting MP4",focus())
    if any("documentsui" in f.lower() for f in focus()):
        shell("input","keyevent","KEYCODE_BACK")
        find("anikai-two",True)
    time.sleep(1)
    print("Player activity",focus())
    print(shell("logcat","-d","AnikaiAudio:V","MediaPlayerNative:W","*:S")[-2000:])
    if any("app.anikai.mobile" in f for f in focus()):
        print("PASS opened local MP4 in ANIKAI")
    else:
        print("Foreground activity",shell("dumpsys","activity","top").split("ACTIVITY ")[-1][:90])
    Path("android/screens/player.png").write_bytes(sp.check_output(["adb","exec-out","screencap","-p"],timeout=20))
    find("Скорость воспроизведения", True)
    find("1,25×", True)
    assert find("Скорость воспроизведения").get("text") == "1,25×"
    print("PASS Android player accepted 1.25x speed")
    find("Выбрать аудиодорожку", True)
    find(1, True)
    find("Выбрать аудиодорожку", True)
    assert find(1).get("checked") == "true"
    print("PASS Android native media player selected the second audio track")
finally:
    print(shell("logcat","-d","AnikaiAudio:V","MediaPlayerNative:W","MediaPlayer:W","NuPlayer:W","*:S")[-2600:])
    print([x.strip() for x in shell("dumpsys","activity","activities").splitlines() if "ResumedActivity" in x or "topResumedActivity" in x][:3])
    print([x.strip() for x in shell("dumpsys","media.player").splitlines() if "audio" in x.lower()][:12])
    Path("android/screens/audio.png").write_bytes(
        sp.check_output(["adb", "exec-out", "screencap", "-p"], timeout=20))

