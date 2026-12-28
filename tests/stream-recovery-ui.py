"""Chromium: bounded DASH and direct-file recovery with position and quality."""
from pathlib import Path
import base64
import json
import re
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
dist = root / "direct-app" / "dist"


def data(mime, content):
    return "data:" + mime + ";base64," + base64.b64encode(content).decode()


media = data("text/javascript", (dist / "media-tools.mjs").read_bytes())
clip_url = data("video/webm", (dist / "test-video.webm").read_bytes())
controller = (dist / "controller.js").read_text().replace("./media-tools.mjs", media)
from module_data import module_bytes

for module in dist.glob("*.mjs"):
    if module.name not in ["boot.mjs", "media-tools.mjs"]:
        controller = controller.replace(
            "./" + module.name, data("text/javascript", module_bytes(module))
        )
boot = (dist / "boot.mjs").read_text().replace(
    "./controller.js", data("text/javascript", controller.encode())
)
html = (dist / "index.html").read_text()
html = re.sub(r'<meta http-equiv="Content-Security-Policy"[^>]+>', "", html)
html = html.replace(
    '<link rel="stylesheet" href="./style.css">',
    "<style>" + (dist / "style.css").read_text() + "</style>",
)
html = html.replace('<script src="./hls.min.js"></script>', "")
html = html.replace(
    '<script type="module" src="./boot.mjs"></script>',
    '<script type="module">' + boot + "</script>",
)

bridge = r"""
const anime = {id: 101, russian: 'Восстановление потока', name: 'Recovery', episodes: 1, image: {}};
window.anikai = {
  load: async () => ({settings: {autoReconnect: true, autoReserve: false}}),
  store: async () => {},
  catalogSnapshot: async () => ({list: [anime], hasMore: false, errors: [], cached: []}),
  details: async () => anime,
  related: async () => [],
  linkedDetails: async () => ({anime: {providerId: 5}, episodes: [{ordinal: 1, sources: [
    {id: 'dash', name: 'Тест DASH', type: 'dash', url: 'https://example.com/manifest.mpd', managed: true, timeline: 'same'},
    {id: 'file', name: 'Прямой файл', type: 'file', url: 'https://example.com/direct.webm', managed: true, timeline: 'same'}
  ]}]}),
  awake: async () => {}
};
window.dashInstances = [];
class MockDash {
  constructor() {
    this.handlers = {};
    this.representations = [{height: 480}, {height: 720}];
    this.selectedIndex = -1;
    window.dashInstances.push(this);
    window.dashNow = this;
  }
  on(event, handler) { this.handlers[event] = handler; }
  initialize(video, url) {
    this.video = video;
    this.url = url;
    video.src = CLIP;
    setTimeout(() => this.handlers.stream?.(), 0);
  }
  getRepresentationsByType(type) { return type === 'video' ? this.representations : []; }
  getTracksFor() { return []; }
  getCurrentTrackFor() { return null; }
  setTextTrack() {}
  updateSettings() {}
  setRepresentationForTypeByIndex(type, index) { if (type === 'video') this.selectedIndex = index; }
  destroy() { this.destroyed = true; }
  fail(status) { this.handlers.error?.({error: {code: 27, data: {response: {status}}}}); }
}
function MediaPlayer() { return {create: () => new MockDash()}; }
MediaPlayer.events = {STREAM_INITIALIZED: 'stream', FRAGMENT_LOADING_COMPLETED: 'fragment', ERROR: 'error'};
window.dashjs = {MediaPlayer};
window.directStarts = 0;
const srcProperty = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
Object.defineProperty(HTMLMediaElement.prototype, 'src', {
  configurable: true,
  get: srcProperty.get,
  set(value) {
    if (this.id === 'video' && String(value).includes('/direct.webm')) window.directStarts++;
    return srcProperty.set.call(this, value);
  }
});
window.syntheticMediaError = 0;
window.raiseDirectNetworkError = () => {
  const video = document.querySelector('#video');
  window.syntheticMediaError = 2;
  video.dispatchEvent(new Event('error'));
  window.syntheticMediaError = 0;
};
""".replace("CLIP", json.dumps(clip_url))

with sync_playwright() as playwright:
    chromium = Path("/usr/bin/chromium")
    launch = {"headless": True}
    if chromium.exists() and Path("/usr/lib/chromium/chromium").exists():
        launch.update(executable_path=str(chromium), args=["--no-sandbox"])
    browser = playwright.chromium.launch(**launch)
    page = browser.new_page(viewport={"width": 1360, "height": 900})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(12000)
    clip = (dist / "test-video.webm").read_bytes()

    def serve_video(route):
        request_range = route.request.headers.get("range", "")
        headers = {"Access-Control-Allow-Origin": "*", "Accept-Ranges": "bytes", "Content-Type": "video/webm"}
        if request_range.startswith("bytes="):
            start_text, end_text = request_range[6:].split("-", 1)
            start = int(start_text or 0)
            end = min(int(end_text) if end_text else len(clip) - 1, len(clip) - 1)
            headers["Content-Range"] = f"bytes {start}-{end}/{len(clip)}"
            route.fulfill(status=206, headers=headers, body=clip[start : end + 1])
        else:
            route.fulfill(status=200, headers=headers, body=clip)

    page.route("https://example.com/direct.webm", serve_video)
    content = html.replace(
        '<script type="module">', '<script>' + bridge + '</script><script type="module">', 1
    )
    page.set_content(content, wait_until="domcontentloaded")
    page.wait_for_function("document.querySelectorAll('.tile').length === 1")
    page.locator("#cards .tile .poster").click()
    page.wait_for_function(
        "document.querySelector('#dub')?.value === 'dash' && window.dashInstances.length === 1 && document.querySelector('#video').readyState >= 2"
    )
    page.locator("#quality").select_option("1")
    page.locator("#playerPlay").click()
    page.wait_for_function("document.querySelector('#video').currentTime > .5")
    saved = page.evaluate(
        """() => {
          const video = document.querySelector('#video');
          video.playbackRate = 0;
          dashNow.fail(503);
          dashNow.fail(503);
          return video.currentTime;
        }"""
    )
    page.wait_for_function(
        "window.dashInstances.length === 2 && document.querySelector('#video').readyState >= 2 && !document.querySelector('#video').paused",
        timeout=7000,
    )
    assert abs(page.evaluate("document.querySelector('#video').currentTime") - saved) < 0.25
    assert page.locator("#quality").input_value() == "1"
    assert page.evaluate("dashInstances[1].selectedIndex") == 1
    assert page.evaluate("dashInstances[0].destroyed")
    page.evaluate("dashNow.fail(503)")
    page.wait_for_function("document.querySelector('#playerStatus').textContent.includes('Ошибка MPEG-DASH')")
    page.wait_for_timeout(2200)
    assert page.evaluate("dashInstances.length") == 2

    page.locator("#dub").select_option("file")
    page.wait_for_function(
        "window.directStarts === 1 && document.querySelector('#video').readyState >= 2"
    )
    page.evaluate(
        """() => {
          const video = document.querySelector('#video');
          Object.defineProperty(video, 'error', {configurable: true, get: () => window.syntheticMediaError ? {code: window.syntheticMediaError} : null});
          video.playbackRate = 1;
          return video.play();
        }"""
    )
    page.wait_for_function("document.querySelector('#video').currentTime > .5")
    saved = page.evaluate(
        """() => {
          const video = document.querySelector('#video');
          video.playbackRate = 0;
          raiseDirectNetworkError();
          raiseDirectNetworkError();
          return video.currentTime;
        }"""
    )
    page.wait_for_function(
        "window.directStarts === 2 && document.querySelector('#video').readyState >= 2 && !document.querySelector('#video').paused",
        timeout=7000,
    )
    assert abs(page.evaluate("document.querySelector('#video').currentTime") - saved) < 0.25
    page.evaluate("raiseDirectNetworkError()")
    page.wait_for_function("document.querySelector('#playerStatus').textContent.includes('Видео не загрузилось')")
    page.wait_for_timeout(2200)
    assert page.evaluate("window.directStarts") == 2
    assert not errors, errors
    browser.close()
    print("PASS: DASH and direct files reconnect once, preserve position and DASH quality, then stop.")
