"""Use the built desktop interface with a simulated update service."""
import mimetypes
import os
import shutil
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import expect, sync_playwright

dist = Path(__file__).resolve().parents[1] / "dist"


def assets(route):
    url = urlparse(route.request.url)
    file = (dist / url.path.lstrip("/")).resolve()
    if url.hostname != "app.test" or not file.is_relative_to(dist) or not file.is_file():
        return route.abort()
    # Match the packaged protocol even when Windows has no .mjs association.
    mime = {".js": "text/javascript", ".mjs": "text/javascript",
            ".css": "text/css", ".html": "text/html"}.get(file.suffix)
    if not mime:
        mime = mimetypes.guess_type(file.name)[0]
    route.fulfill(path=file, content_type=mime or "application/octet-stream")


bridge = """
window.saved = {};
window.calls = [];
window.anikai = {
  load: async () => ({}),
  store: async (k, v) => { saved[k] = JSON.parse(JSON.stringify(v)); },
  catalogSnapshot: async () => ({list: []}),
  checkUpdates: async repo => {
    calls.push(repo);
    if (repo) return {available:null};
    return {official:true,available:{version:'v9.0.0',url:'https://example.test/release',
      file:{name:'ANIKAI-Portable-9.0.0.exe',kind:'portable',size:224000000,sha256:'a'.repeat(64)}}};
  },
  versions: async (op, tag) => {
    if (op === 'progress') return {bytes:112000000,verifying:false};
    if (op === 'cancel') return window.finish('cancelled');
    if (tag !== 'v9.0.0') throw Error('Wrong tag');
    if (op === 'verify') return 'mismatch';
    if (op === 'reveal') return 'missing';
    return new Promise(resolve => { window.finish=resolve; });
  }
};
"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM") or shutil.which("chromium"))
    page = browser.new_page(viewport={"width": 1360, "height": 900})
    page.set_default_timeout(10000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: print(m.text[:300]) if m.type == "error" else None)
    page.route("**/*", assets)
    page.add_init_script(bridge)
    page.goto("https://app.test/index.html")
    loc = page.locator
    expect(loc("#updateVersion")).to_contain_text("ANIKAI")
    assert not errors, errors
    loc("#settingsOpen").click()
    loc("#jumpUpdates").click()
    assert page.evaluate("calls.length === 0")
    loc("#updateCheck").click()
    loc("#updatePackage").wait_for()
    assert page.evaluate("calls.length === 1 && calls[0] === ''")
    assert "Portable" in loc("#updateFile").inner_text()
    assert "Portable" in loc("#updateSteps").inner_text()
    loc("#updateDownload").click()
    expect(loc("#updateProgress")).to_have_js_property("value", 112000000)
    assert loc("#updateCheck").is_disabled()
    loc("#updateCancel").click()
    expect(loc("#updateResult")).to_contain_text("отменена")
    loc("#updateVerify").click()
    assert "Не запускайте" in loc("#updateResult").inner_text()
    loc("#updateDownload").click()
    page.evaluate("finish('downloaded')")
    expect(loc("#updateResult")).to_contain_text("совпадает")
    expect(loc("#updateDownload")).to_have_text("Показать в папке")
    loc("#updateDownload").click()
    expect(loc("#updateDownload")).to_have_text("Скачать и проверить")
    loc("#updatePackage summary").click()
    assert loc("#updateHash").inner_text() == "a" * 64
    for width in [1360, 390]:
        page.set_viewport_size({"width":width, "height":900})
        loc("#jumpUpdates").click()
        assert loc("#settings").evaluate("el => el.scrollWidth <= el.clientWidth + 1")
    loc("#updateAdvanced summary").click()
    loc("#updateRepo").fill("owner/project")
    assert loc("#updatePackage").is_hidden()
    loc("#updateCheck").click()
    assert "Более новых" in loc("#updateStatus").inner_text()
    assert page.evaluate("saved.settings.updateRepo === 'owner/project'")
    assert not errors, errors
    browser.close()
    print("PASS default channel, portable download, progress, cancel, integrity, repository switch")
