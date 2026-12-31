"""Run every site test and save one log.  From the site folder:  python tests/run_all.py"""
import re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

here = Path(__file__).resolve().parent
suites = [("site", ["node", "tests/site.test.js"]), ("technical", ["node", "tests/technical.test.js"]),
          ("freshness", ["node", "tests/freshness.test.js"]), ("accessibility", ["node", "tests/a11y.test.js"]),
          ("structured data", ["node", "tests/structured_check.js"]), ("calendar files", [sys.executable, "tests/test_ics.py"]),
          ("maintenance", [sys.executable, "tests/test_maintenance.py"]), ("primary rate", [sys.executable, "tests/test_primary_rate.py"]), ("public copy", ["node", "tests/public.test.js"])]
lines, tp, tf = [f"Site tests, run {datetime.now(timezone.utc):%Y-%m-%d %H:%M} UTC, Chromium on Linux", ""], 0, 0
run = lambda s: subprocess.run(s[1], cwd=here.parent, capture_output=True, text=True, timeout=600)
with ThreadPoolExecutor(4) as pool:                      # calendar files reads what technical wrote, so it runs last
    first = [s for s in suites if s[0] != "calendar files"]
    done = dict(zip([s[0] for s in first], pool.map(run, first)))
done["calendar files"] = run(next(s for s in suites if s[0] == "calendar files"))
for name, cmd in suites:
    r = done[name]
    found = re.findall(r"(\d+) passed, (\d+) failed", r.stdout)
    p, f = map(int, found[-1]) if found else (0, 1)
    tp, tf = tp + p, tf + f
    lines.append(f"{name}: {p} passed, {f} failed  [{' '.join(Path(c).name if i == 0 else c for i, c in enumerate(cmd))}]")
    lines += ["  " + l for l in r.stdout.splitlines() if l.startswith("FAIL")]
lines += ["", f"TOTAL: {tp} passed, {tf} failed"]
(here / "results/summary.log").write_text("\n".join(lines) + "\n", "utf-8")
print("\n".join(lines))
sys.exit(1 if tf else 0)
