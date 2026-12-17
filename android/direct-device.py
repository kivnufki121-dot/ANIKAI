"""Drive a signed ANIKAI guest on a disposable Android 15 emulator.

Only synthetic invitations from this test's encrypted channel are accepted.
No screenshots, view dumps, phone numbers, rooms or clipboard data are exported.
"""
import re
import subprocess as sp
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

ACTIVITY = 'app.anikai.mobile.next/app.anikai.mobile.MainActivity'
STATES = ('Войти по коду', 'Создать ответ', 'Ждём ведущего', 'Смотреть вдвоём',
          'Копировать ответ', 'Проверяем код', 'Создаём ответ', 'Код неполный',
          'Попробуйте другую сеть', 'Обновите браузер', 'Нет сетевого адреса',
          'Код истёк', 'В эфире', 'Подключено', 'В комнате пауза', 'Выйти',
          'Пауза для всех', 'Продолжить', 'Отправить', 'Ведущий закрыл комнату',
          'Не удалось подключиться', 'Нет прямой связи', 'Соединение закрыто')


def shell(*args, timeout=30):
    return sp.check_output(['adb', 'shell', *map(str, args)], text=True,
                           stderr=sp.DEVNULL, timeout=timeout).strip()


def tap(node):
    x, y, x1, y1 = map(int, re.findall(r'\d+', node.get('bounds', '')))
    assert x1 > x and y1 > y
    shell('input', 'tap', (x + x1) // 2, (y + y1) // 2)


def text_of(node):
    return (node.get('text', '') + ' ' + node.get('content-desc', '')).strip()


def wait_for(label, timeout=32, find=None):
    until = time.monotonic() + timeout
    status = []
    while time.monotonic() < until:
        time.sleep(0.55)
        try:
            path = '/data/local/tmp/anikai-view.xml'
            shell('uiautomator', 'dump', path, timeout=14)
            xml = shell('cat', path)
            nodes = list(ET.fromstring(xml).iter('node'))
        except (ET.ParseError, sp.SubprocessError):
            continue
        if any("Launcher isn't responding" in text_of(n) for n in nodes):
            for item in nodes:
                if text_of(item) == "Wait":
                    tap(item)
                    break
            continue
        status = [s for s in STATES if any(s in text_of(n) for n in nodes)]
        for node in nodes:
            if (find(node) if find else label in text_of(node)):
                print('PASS phone', label, flush=True)
                return node
    print('Phone status', status, flush=True)
    raise AssertionError(label)


def prepare():
    shell('wm', 'size', '1080x2820')
    shell('wm', 'density', 340)
    shell('am', 'start', '-W', '-n', ACTIVITY)
    wait_for("Смотреть вместе", 55)


def field(node):
    return node.get('class') == 'android.widget.EditText'


def accept(folder):
    code = (folder / 'incoming').read_text(encoding='ascii')
    if not re.fullmatch(r'ANI1\.[A-Za-z0-9_-]{80,65531}', code):
        raise AssertionError('offer format')
    # Send the complete offer as a messenger would, without simulating
    # thousands of keystrokes or leaving it in the device clipboard.
    shell("am", "start", "-W", "-n", ACTIVITY, "-a", "android.intent.action.SEND",
          "-t", "text/plain", "--es", "android.intent.extra.TEXT", code)
    wait_for("Код вставлен")
    filled = wait_for("invitation", find=field)
    entered = filled.get("text", "")
    print("PASS invitation through Android share, length",len(entered),"expected",len(code),
          "same",entered==code,flush=True)
    tap(wait_for('Создать ответ'))
    answer = wait_for('response ready', 38, find=lambda n: 'ANS1.' in text_of(n))
    print("Phone response length",len(text_of(answer)),flush=True)
    match = re.search(r'ANS1\.[A-Za-z0-9_-]{80,65531}', text_of(answer))
    if not match:
        raise AssertionError('answer format')
    pending = folder / 'pending'
    pending.write_text(match.group(0), encoding='ascii')
    pending.rename(folder / 'outgoing')
    print('PASS Android generated an answer', len(match.group(0)), flush=True)
    wait_for('Поделиться ответом', 16)
    wait_for('В эфире', 65)
    tap(wait_for('Пауза для всех', 45))
    wait_for('В комнате пауза')
    tap(wait_for('Продолжить'))
    wait_for('В комнате идёт просмотр')
    tap(wait_for('chat input', find=field))
    wait_for('chat focus', find=lambda n: field(n) and n.get('focused')=='true')
    shell('input', 'text', 'fromandroid')
    tap(wait_for('Отправить'))
    wait_for('Ведущий закрыл комнату', 40)
    print('PASS installed Android guest controls, chat and exit', flush=True)


if __name__ == '__main__':
    try:
        if sys.argv[1] == '--prepare':
            prepare()
        else:
            accept(Path(sys.argv[1]))
    except Exception as e:
        # Never include raw adb exceptions because they can contain an invite.
        print('FAIL Android', type(e).__name__, str(e) if isinstance(e, AssertionError) else '')
        sys.exit(1)
