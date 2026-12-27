from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
shim = r'''<script>
Object.defineProperty(window, 'localStorage', {configurable: true, value: {getItem: () => null, setItem: () => {}}});
const anime = {id: 123, russian: 'Тестовый сезон', name: 'Test Season', episodes: 2, image: {}, linkedLibria: 5};
const marked = {id: 'marked', name: 'Размеченная серия', studio: 'Тест', provider: 'Тест', type: 'hls', managed: true, url: 'https://example.com/one.m3u8', opening: {start: 0, stop: 60}, ending: {start: 100, stop: 110}};
const plain = {id: 'plain', name: 'Серия без разметки', studio: 'Тест', provider: 'Тест', type: 'hls', managed: true, url: 'https://example.com/two.m3u8'};
window.anikai = {
  multiCatalog: async () => ({list: [anime], hasMore: false, errors: []}),
  details: async () => anime,
  linkedDetails: async () => ({anime: {providerId: 5}, episodes: [
    {ordinal: 1, sources: [marked]},
    {ordinal: 2, sources: [plain]},
  ]}),
  store: async () => {},
  awake: async () => {},
  diagnostics: async () => [],
};
window.instances = [];
window.Hls = class {
  static isSupported() { return true; }
  static Events = {MANIFEST_PARSED: 'manifest', AUDIO_TRACKS_UPDATED: 'audio', SUBTITLE_TRACKS_UPDATED: 'subs', AUDIO_TRACK_SWITCHED: 'switch', ERROR: 'error'};
  constructor() { this.handlers = {}; this.levels = []; this.audioTracks = []; this.subtitleTracks = []; this.subtitleTrack = -1; instances.push(this); }
  on(key, fn) { this.handlers[key] = fn; }
  loadSource() {}
  attachMedia() { this.handlers.manifest?.(); }
  destroy() {}
};
let mediaTime = 0;
Object.defineProperty(HTMLMediaElement.prototype, 'duration', {get() { return 120; }});
Object.defineProperty(HTMLMediaElement.prototype, 'paused', {get() { return false; }});
Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {get() { return mediaTime; }, set(value) { mediaTime = value; }});
</script>'''

def setting(page, element_id, value):
    page.evaluate("([id, value]) => { const field = document.getElementById(id); field.checked = value; field.dispatchEvent(new Event('change', {bubbles: true})); }", [element_id, value])

def tick(page, value, seeking=False):
    page.evaluate("([value, seeking]) => { const video = document.getElementById('video'); video.currentTime = value; if (seeking) video.dispatchEvent(new Event('seeking')); video.dispatchEvent(new Event('timeupdate')); }", [value, seeking])
    return page.evaluate("document.getElementById('video').currentTime")

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/chromium', headless=True, args=['--no-sandbox'])
    page = browser.new_page(viewport={'width': 1360, 'height': 900})
    errors = []
    page.set_default_timeout(5000)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_content((root / 'tests/preview.html').read_text().replace('<body>', '<body>' + shim, 1))
    page.locator('.poster').click()
    page.wait_for_function("document.querySelector('#dub option:checked')?.value === 'marked'")

    setting(page, 'autoSkip', True)
    setting(page, 'autoSkipEnding', False)
    assert tick(page, 10) == 60
    assert tick(page, 10, seeking=True) == 10
    assert tick(page, 105) == 105

    setting(page, 'autoSkip', False)
    setting(page, 'autoSkipEnding', True)
    assert tick(page, 10) == 10
    assert tick(page, 105) == 110

    page.locator('#episodes').get_by_role('button', name='2', exact=True).click()
    page.wait_for_function("document.querySelector('#dub option:checked')?.value === 'plain'")
    assert tick(page, 10) == 10
    assert page.locator('#skipSegment').is_hidden()
    assert not errors, errors
    browser.close()
    print('PASS: independent opening/ending auto-skip, manual rewind and unmarked episode.')
