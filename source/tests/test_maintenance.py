"""Tests for tools/maintain.py on a throwaway copy of the data.  Run from the site folder: python tests/test_maintenance.py"""
import csv, os, shutil, subprocess, sys, tempfile
from datetime import date, timedelta
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools")); import maintain as m
fails = n = 0


def check(name, good, detail=""):
    global fails, n; n += 1; fails += not good; print("PASS" if good else "FAIL", name, detail)


class Copy:
    def __enter__(self):
        self.dir = Path(tempfile.mkdtemp()); shutil.copytree(ROOT / "data", self.dir / "site/data"); return self
    def __exit__(self, *a): shutil.rmtree(self.dir)
    def run(self, *args): return subprocess.run([sys.executable, str(ROOT / "tools/maintain.py"), *args], env={**os.environ, "CFD_ROOT": str(self.dir / "site")}, capture_output=True, text=True)
    def rows(self, src=None):
        r = m.read(self.dir / "site/data/free_days.csv")
        return {x["record_id"]: x for x in r if not src or x["institution_id"] == src}


T = "2027-01-04"
with Copy() as c:
    a = c.rows(); out = c.run("check", "--by", "test", "--today", T, "--source", "nature", "--how", "live", "--outcome", "unchanged", "--note", "test"); b = c.rows()
    moved = {k for k in a if a[k]["date_accessed"] != b[k]["date_accessed"]}
    check("One live check updates every record of that source and no other", moved == {k for k in a if k.startswith("nature")}, f"{len(moved)} records")
    check("The check is logged once with its count", m.read(c.dir / "site/data/source_checks.csv")[-1]["dates_advanced"] == "52")
with Copy() as c:
    a = c.rows()
    for how in ("stored_copy", "snippet"): c.run("check", "--by", "test", "--today", T, "--source", "nature", "--how", how, "--outcome", "unchanged", "--note", "test")
    c.run("check", "--by", "test", "--today", T, "--source", "nature", "--how", "live", "--outcome", "unreadable")
    check("Stored copy, snippet and unreadable page move no date", c.rows() == a); check("They are still logged", len(m.read(c.dir / "site/data/source_checks.csv")) == len(m.read(ROOT / "data/source_checks.csv")) + 3)
with Copy() as c:
    a = c.rows(); c.run("check", "--by", "test", "--today", T, "--source", "shedd", "--how", "live", "--outcome", "changed", "--not-seen", "shedd-20270211", "--cancel", "shedd-20270126", "--note", "test"); b = c.rows()
    check("A record not seen keeps its old check date and deadline", a["shedd-20270211"] == b["shedd-20270211"])
    check("A cancelled record is marked", b["shedd-20270126"]["verification_status"] == "cancelled"); check("The rest advance", b["shedd-20270127"]["date_accessed"] == T)
with Copy() as c:
    a = c.rows()
    r = c.run("check", "--today", T, "--source", "awm", "--how", "live", "--outcome", "unchanged"); check("A check without the reader's name is refused", r.returncode != 0 and "--by" in (r.stderr or ""))
    check("A future date is refused", c.run("check", "--by", "test", "--today", T, "--source", "awm", "--date", "2027-01-05", "--how", "live", "--outcome", "unchanged").returncode != 0)
    check("Backdating is refused", c.run("check", "--by", "test", "--today", T, "--source", "awm", "--date", "2026-12-01", "--how", "live", "--outcome", "unchanged").returncode != 0)
    check("An unknown source or record is refused", c.run("check", "--by", "test", "--today", T, "--source", "x", "--how", "live", "--outcome", "unchanged").returncode != 0 and c.run("check", "--by", "test", "--today", T, "--source", "awm", "--how", "live", "--outcome", "changed", "--not-seen", "nope").returncode != 0)
    c.run("week", "--today", T); c.run("plan", "--today", T, "--out", str(c.dir / "p.csv")); c.run("status")
    check("Planning and printing change no record", c.rows() == a)
with Copy() as c:
    held = {k for k, r in c.rows("chm").items() if r["verification_status"] == "unconfirmed_no_year"}
    c.run("check", "--by", "test", "--today", T, "--source", "chm", "--how", "live", "--outcome", "unchanged", "--note", "still no year")
    check("Unverified rows stay unverified after a live read", len(held) == 25 and all(c.rows("chm")[k]["verification_status"] == "unconfirmed_no_year" for k in held))
with Copy() as c:
    c.run("check", "--by", "test", "--today", "2027-02-22", "--source", "obama", "--how", "live", "--outcome", "unchanged", "--closed", "2027-04-11..2027-04-15", "--note", "test"); k = set(c.rows("obama"))
    check("A weekly rule rolls nine weeks ahead and skips the closure", {"obama-20270302", "obama-20270420"} <= k and "obama-20270413" not in k and "obama-20270427" not in k)
worst = 0
for w in (21, 28, 42):
    for start in range(0, 7):
        for ahead in range(0, 120):
            read = date(2027, 1, 4) + timedelta(days=start); e = read + timedelta(days=ahead); on = read
            while True:                                   # follow the Monday routine up to the visit
                dl = m.deadline(on, e, w); assert on <= dl <= e, (on, e, dl)
                if dl == e: break
                assert dl.weekday() == 0 and dl > on; on = dl
            worst = max(worst, (e - on).days)
check("Following the deadlines, no visit rests on a read older than 7 days", worst <= 7, f"worst case {worst} days over 2,520 cases")
rows, src, chk = m.read(ROOT / "data/free_days.csv"), m.read(ROOT / "data/sources.csv"), m.read(ROOT / "data/source_checks.csv")
check("Every record belongs to a listed source and every source has an owner field", len(m.source_of(rows, src)) == len(rows) and all(s["owner"] for s in src))
log = [(c["source_id"], c["checked_chicago_date"]) for c in chk if c["how_read"] == "live" or c["check_id"].startswith("S01")]
sid = m.source_of(rows, src); base = {(s["source_id"], "2026-12-27") for s in src}
check("Every verification date in the data has a matching logged read", all((sid[r["record_id"]], r["date_accessed"]) in set(log) | ({(sid[r["record_id"]], "2026-12-27")} & base if r["last_check_ref"].startswith("S02") else set()) for r in rows))
print(f"{n - fails} passed, {fails} failed"); sys.exit(bool(fails))
