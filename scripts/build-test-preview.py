"""Build the inert IPC test harness used by multi-ui.py and libria-ui.py."""
from pathlib import Path
import re

root = Path(__file__).resolve().parents[1]
dist = root / 'direct-app' / 'dist'
html = (dist / 'index.html').read_text(encoding="utf-8")
html = re.sub(r'<meta http-equiv="Content-Security-Policy"[^>]+>', '', html)
html = html.replace('<link rel="stylesheet" href="./style.css">',
                    '<style>' + (dist / 'style.css').read_text(encoding="utf-8") + '</style>')
html = html.replace('<script src="./hls.min.js"></script>', '')

# Flatten the local renderer modules only for the two synthetic browser fixtures.
def inline(path):
    code = path.read_text(encoding="utf-8")
    code = re.sub(r'^import [\s\S]*?;\n', '', code, flags=re.MULTILINE)
    return re.sub(r'^export (?=(?:async )?function |const |let |class )', '', code, flags=re.MULTILINE)

modules = [dist / 'media-tools.mjs']
modules += [p for p in sorted(dist.glob('*.mjs')) if p.name not in ('boot.mjs', 'media-tools.mjs')]
modules.append(dist / 'controller.js')
script = '\n'.join(map(inline, modules))
if re.search(r'^(?:export|import)\s', script, re.MULTILINE):
    raise ValueError('Unresolved module declaration in browser fixture')
html = html.replace('<script type="module" src="./boot.mjs"></script>',
                    '<script>\n' + script + '\nmountController();</script>')
(root / 'tests' / 'preview.html').write_text(html, encoding="utf-8")
