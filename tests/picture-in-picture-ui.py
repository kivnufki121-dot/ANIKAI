"""Keep the same video in Picture-in-Picture while changing episodes."""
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
window.pipAvailable = true;
window.pipEvents = [];
let pipElement = null;
Object.defineProperty(document, 'pictureInPictureEnabled', {configurable: true, get: () => window.pipAvailable});
Object.defineProperty(document, 'pictureInPictureElement', {configurable: true, get: () => pipElement});
const leavePip = () => {
  if (!pipElement) return;
  const old = pipElement;
  pipElement = null;
  window.pipEvents.push('leave');
  old.dispatchEvent(new Event('leavepictureinpicture'));
};
HTMLVideoElement.prototype.requestPictureInPicture = async function () {
  if (!window.pipAvailable || !this.videoWidth) throw Error('unsupported');
  pipElement = this;
  window.pipEvents.push('enter');
  this.dispatchEvent(new Event('enterpictureinpicture'));
  return {};
};
document.exitPictureInPicture = async () => leavePip();
const nativeLoad = HTMLMediaElement.prototype.load;
HTMLMediaElement.prototype.load = function () {
  if (pipElement === this && !this.hasAttribute('src')) leavePip();
  return nativeLoad.call(this);
};
const anime = {id: 101, russian: 'Тестовый сезон', name: 'Test Season', episodes: 2, image: {}};
window.anikai = {
  load: async () => ({}),
  store: async () => {},
  catalogSnapshot: async () => ({list: [anime], hasMore: false, errors: [], cached: []}),
  details: async () => anime,
  related: async () => [],
  linkedDetails: async () => ({anime: {providerId: 5}, episodes: [
    {ordinal: 1, sources: [{id: 'source-1', name: 'Серия 1', type: 'hls', url: 'https://example.com/one.m3u8', managed: true}]},
    {ordinal: 2, sources: [{id: 'source-2', name: 'Серия 2', type: 'hls', url: 'https://example.com/two.m3u8', managed: true}]}
  ]}),
  awake: async () => {}
};
class MockHls {
  static isSupported() { return true; }
  static Events = {MANIFEST_PARSED: 'manifest', FRAG_BUFFERED: 'frag', AUDIO_TRACKS_UPDATED: 'audio', SUBTITLE_TRACKS_UPDATED: 'subs', AUDIO_TRACK_SWITCHED: 'switch', ERROR: 'error'};
  constructor() { this.handlers = {}; this.levels = []; this.audioTracks = []; this.subtitleTracks = []; this.subtitleTrack = -1; }
  on(event, handler) { this.handlers[event] = handler; }
  loadSource(url) { this.url = url; if (this.video) this.ready(); }
  attachMedia(video) { this.video = video; if (this.url) this.ready(); }
  ready() { this.video.src = CLIP; this.handlers.manifest?.(); }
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
    page = browser.new_page(viewport={"width": 1360, "height": 900})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(12000)
    content = html.replace('<script type="module">', '<script>' + bridge + '</script><script type="module">', 1)
    page.set_content(content, wait_until="domcontentloaded")
    page.wait_for_function("document.querySelectorAll('.tile').length === 1")
    page.locator("#cards .tile .poster").click()
    page.wait_for_function("document.querySelector('#dub')?.value === 'source-1' && document.querySelector('#video').videoWidth > 0")
    page.locator("#playerPlay").click()
    page.wait_for_function("!document.querySelector('#video').paused")
    page.locator("#playerPip").click()
    page.wait_for_function("document.pictureInPictureElement === document.querySelector('#video')")
    assert page.locator("#pip").inner_text() == "Вернуться в плеер"

    page.locator("#playerNext").click()
    page.wait_for_function("document.querySelector('#dub')?.value === 'source-2' && document.querySelector('#video').videoWidth > 0")
    assert page.evaluate("document.pictureInPictureElement === document.querySelector('#video')")
    assert page.evaluate("JSON.stringify(window.pipEvents)") == '["enter"]'
    page.wait_for_function("!document.querySelector('#video').paused")

    page.locator("#playerPip").click()
    page.wait_for_function("document.pictureInPictureElement === null")
    assert page.locator("#pip").inner_text() == "Картинка в картинке"
    assert page.locator("#dub").input_value() == "source-2"
    page.evaluate("window.pipAvailable = false; document.querySelector('#video').dispatchEvent(new Event('resize'))")
    assert page.locator("#playerPip").is_disabled()
    assert "не поддерживается" in page.locator("#pipHint").inner_text()
    assert page.locator("#pipHint").is_visible()
    assert not errors, errors
    browser.close()
    print("PASS: Picture-in-Picture survives episode change, exits to the player and explains unsupported devices.")
