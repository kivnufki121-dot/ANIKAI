"""Resolve nested relative imports when a browser fixture uses data URLs."""
import base64
import re
from functools import lru_cache

@lru_cache(maxsize=None)
def module_bytes(path):
    def substitute(match):
        child = path.parent / match[2]
        data = base64.b64encode(module_bytes(child)).decode('ascii')
        return match[1] + 'data:text/javascript;base64,' + data
    source = re.sub(r"""(from\s+['"])\./([\w-]+\.mjs)""", substitute, path.read_text(encoding="utf-8"))
    return source.encode("utf-8")
