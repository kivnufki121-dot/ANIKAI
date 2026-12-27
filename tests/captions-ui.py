"""Persist and restore safe subtitle appearance options in Chromium."""
from pathlib import Path
import base64, json, re
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
dist = root / "direct-app" / "dist"

def data(mime, content):
    return "data:" + mime + ";base64," + base64.b64encode(content).decode()

media = data("text/javascript", (dist / "media-tools.mjs").read_bytes())
clip = data("video/webm", (dist / "test-video.webm").read_bytes())
controller = (dist / "controller.js").read_text().replace("./media-tools.mjs", media)
from module_data import module_bytes
for module in dist.glob("*.mjs"):
    if module.name not in ["boot.mjs", "media-tools.mjs"]:
        controller = controller.replace("./" + module.name, data("text/javascript", module_bytes(module)))
boot = (dist / "boot.mjs").read_text().replace("./controller.js", data("text/javascript", controller.encode()))
html = (dist / "index.html").read_text()
html = re.sub(r'<meta http-equiv="Content-Security-Policy"[^>]+>', "", html)
html = html.replace('<link rel="stylesheet" href="./style.css">', '<style>' + (dist / "style.css").read_text() + '</style>')
html = html.replace('<script src="./hls.min.js"></script>', "")
html = html.replace('<script type="module" src="./boot.mjs"></script>', '<script type="module">' + boot + '</script>')

bridge = r'''
window.saved = {};
window.sample = [
  {id: 101, russian: 'Первый сезон', name: 'First', episodes: 1, image: {}},
  {id: 102, russian: 'Второй сезон', name: 'Second', episodes: 1, image: {}}
];
window.anikai = {
  load: async () => window.initialData,
  store: async (key, value) => { window.saved[key] = JSON.parse(JSON.stringify(value)); },
  catalogSnapshot: async () => ({list: window.sample, hasMore: false, errors: [], cached: []}),
  details: async id => window.sample.find(item => item.id === id),
  related: async () => [],
  linkedDetails: async id => ({anime: {providerId: id.id}, episodes: [{ordinal: 1, sources: [{id: 'source-' + id.id, name: 'Тест', type: 'hls', url: 'https://example.com/test.m3u8', managed: true}]}]}),
  awake: async () => {}
};
class MockHls {
  static isSupported() { return true; }
  static Events = {MANIFEST_PARSED: 'manifest', FRAG_BUFFERED: 'frag', AUDIO_TRACKS_UPDATED: 'audio', SUBTITLE_TRACKS_UPDATED: 'subs', AUDIO_TRACK_SWITCHED: 'switch', ERROR: 'error'};
  constructor() { this.handlers = {}; this.levels = []; this.audioTracks = []; this.subtitleTracks = []; this.subtitleTrack = -1; }
  on(event, handler) { this.handlers[event] = handler; }
  loadSource() { if (this.video) this.ready(); }
  attachMedia(video) { this.video = video; this.ready(); }
  ready() { if (!this.video.src) this.video.src = CLIP; this.handlers.manifest?.(); }
  destroy() {}
}
window.Hls = MockHls;
'''.replace("CLIP", json.dumps(clip))

with sync_playwright() as playwright:
    chromium = Path("/usr/bin/chromium")
    launch = {"headless": True}
    if chromium.exists():
        launch.update(executable_path=str(chromium), args=["--no-sandbox"])
    browser = playwright.chromium.launch(**launch)
    errors = []

    def start(initial):
        page = browser.new_page(viewport={"width": 1360, "height": 900})
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_default_timeout(10000)
        content = html.replace('<script type="module">', '<script>window.initialData=' + json.dumps(initial) + ';' + bridge + '</script><script type="module">', 1)
        page.set_content(content, wait_until="domcontentloaded")
        page.wait_for_function("document.querySelectorAll('.tile').length === 2")
        return page

    invalid = {"settings": {"captionSize": "huge", "captionColor": "red", "captionBackground": "url(x)", "titlePrefs": {"101": {"captionBackground": "bad"}}}}
    page = start(invalid)
    page.locator("#cards .tile").first.locator(".poster").click()
    page.wait_for_function("document.querySelector('#video').readyState >= 2")
    assert page.locator("#captionSize").input_value() == "normal"
    assert page.locator("#captionColor").input_value() == "white"
    assert page.locator("#captionBackground").input_value() == "translucent"
    page.locator("#captionSize").select_option("large")
    page.locator("#captionColor").select_option("cyan")
    page.locator("#captionBackground").select_option("transparent")
    page.wait_for_function("window.saved.settings?.titlePrefs?.['101']?.captionBackground === 'transparent'")
    assert page.locator("#video").get_attribute("data-caption-size") == "large"
    assert page.locator("#video").get_attribute("data-caption-color") == "cyan"
    assert page.locator("#video").get_attribute("data-caption-background") == "transparent"
    saved = page.evaluate("window.saved")
    page.close()

    page = start(saved)
    page.locator("#cards .tile").first.locator(".poster").click()
    page.wait_for_function("document.querySelector('#video').dataset.captionBackground === 'transparent'")
    assert page.locator("#captionSize").input_value() == "large"
    assert page.locator("#captionColor").input_value() == "cyan"
    page.locator("#back").click()
    page.locator("#cards .tile").nth(1).locator(".poster").click()
    page.wait_for_function("document.querySelector('#video').dataset.captionBackground === 'transparent'")
    assert not errors, errors
    browser.close()
    print("PASS: subtitle size, color and background validate, save per title and restore globally.")
