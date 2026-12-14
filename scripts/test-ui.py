"""Run desktop and mobile UI regression tests against an existing local build."""
from pathlib import Path
import subprocess
import sys

project = Path(__file__).resolve().parents[1]
cases = sorted((project / "tests").glob("*-ui.py"))
if len(sys.argv) > 1:
    requested = set(sys.argv[1:])
    cases = [case for case in cases if case.stem in requested]
    unknown = requested - {case.stem for case in cases}
    if unknown:
        sys.exit("Unknown test: " + ", ".join(sorted(unknown)))
if not (project / "dist/index.html").exists():
    sys.exit("Run npm run build first")
subprocess.run([sys.executable, "scripts/build-test-preview.py"], cwd=project, check=True)
failed = []
for case in cases:
    print("Running", case.stem, flush=True)
    try:
        subprocess.run([sys.executable, str(case)], cwd=project, check=True, timeout=100)
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
        failed.append(case.stem)
print(f"{len(cases)-len(failed)}/{len(cases)} UI suites passed")
if failed:
    sys.exit("Failed: " + ", ".join(failed))
