"""Preview frames without pausing playback and retain time for unsupported files."""
from pathlib import Path
import base64
import re
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
dist = root / "direct-app" / "dist"


def data(mime, content):
    return "data:" + mime + ";base64," + base64.b64encode(content).decode()


media = data("text/javascript", (dist / "media-tools.mjs").read_bytes())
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
window.previewLoads = 0;
const nativeLoad = HTMLMediaElement.prototype.load;
HTMLMediaElement.prototype.load = function () {
  if (this.id !== 'video') window.previewLoads++;
  return nativeLoad.call(this);
};
const anime = {id: 101, russian: 'Предпросмотр', name: 'Preview', episodes: 2, image: {}};
window.anikai = {
  load: async () => ({settings: {remotePreview: true}}),
  store: async () => {},
  catalogSnapshot: async () => ({list: [anime], hasMore: false, errors: [], cached: []}),
  details: async () => anime,
  related: async () => [],
  linkedDetails: async () => ({anime: {providerId: 5}, episodes: [
    {ordinal: 1, sources: [{id: 'supported', name: 'WebM', type: 'file', url: 'https://example.com/episode.webm', managed: true}]},
    {ordinal: 2, sources: [{id: 'unsupported', name: 'Неизвестный контейнер', type: 'file', url: 'https://example.com/episode.mkv', managed: true}]}
  ]}),
  awake: async () => {}
};
"""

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
        headers = {
            "Access-Control-Allow-Origin": "*",
            "Accept-Ranges": "bytes",
            "Content-Type": "video/webm",
        }
        if request_range.startswith("bytes="):
            start_text, end_text = request_range[6:].split("-", 1)
            start = int(start_text or 0)
            end = min(int(end_text) if end_text else len(clip) - 1, len(clip) - 1)
            headers["Content-Range"] = f"bytes {start}-{end}/{len(clip)}"
            route.fulfill(status=206, headers=headers, body=clip[start : end + 1])
        else:
            route.fulfill(status=200, headers=headers, body=clip)

    page.route(re.compile(r"https://example\.com/episode\.(?:webm|mkv)"), serve_video)
    content = html.replace(
        '<script type="module">', '<script>' + bridge + '</script><script type="module">', 1
    )
    page.set_content(content, wait_until="domcontentloaded")
    page.wait_for_function("document.querySelectorAll('.tile').length === 1")
    page.locator("#cards .tile .poster").click()
    page.wait_for_function(
        "document.querySelector('#dub')?.value === 'supported' && document.querySelector('#video').readyState >= 2"
    )
    page.locator("#playerPlay").click()
    page.wait_for_function(
        "!document.querySelector('#video').paused && document.querySelector('#video').currentTime > .1"
    )

    seek = page.locator("#playerSeek")
    seek.scroll_into_view_if_needed()
    bounds = seek.bounding_box()
    before = page.evaluate("document.querySelector('#video').currentTime")
    page.mouse.move(bounds["x"] + bounds["width"] * 0.55, bounds["y"] + bounds["height"] / 2)
    page.wait_for_function("!document.querySelector('#seekCanvas').hidden")
    page.wait_for_timeout(300)
    assert not page.locator("#video").evaluate("video => video.paused")
    assert page.evaluate("document.querySelector('#video').currentTime") > before
    assert page.evaluate("window.previewLoads") > 0
    page.mouse.move(10, 10)
    page.wait_for_function("document.querySelector('#seekPreview').hidden")

    page.get_by_role("button", name="Серия 2").click()
    page.wait_for_function(
        "document.querySelector('#dub')?.value === 'unsupported' && document.querySelector('#video').readyState >= 2"
    )
    if page.locator("#video").evaluate("video => video.paused"):
        page.locator("#playerPlay").click()
    loads = page.evaluate("window.previewLoads")
    bounds = seek.bounding_box()
    page.mouse.move(bounds["x"] + bounds["width"] * 0.65, bounds["y"] + bounds["height"] / 2)
    page.wait_for_function("!document.querySelector('#seekPreview').hidden")
    page.wait_for_timeout(500)
    assert page.locator("#seekCanvas").is_hidden()
    assert re.fullmatch(r"\d+:\d{2}", page.locator("#seekPreviewTime").inner_text())
    assert page.evaluate("window.previewLoads") == loads
    assert not page.locator("#video").evaluate("video => video.paused")
    assert not errors, errors
    browser.close()
    print(
        "PASS: preview frame and time do not pause playback; unsupported files retain time without a decoder."
    )
