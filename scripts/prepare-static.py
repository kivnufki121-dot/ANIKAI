"""Compatibility wrapper: both distributions now use the same static build."""
from pathlib import Path
import subprocess
root=Path(__file__).resolve().parents[1]
subprocess.run(['node',str(root/'scripts/build-static.cjs')],check=True)
