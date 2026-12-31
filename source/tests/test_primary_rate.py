"""Unit tests for tools/primary_rate.py on synthetic event rows (no real data).
Run from the site folder:  python tests/test_primary_rate.py"""
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "tools"))
from primary_rate import summarize

def ev(sid, seq, name, **kw):
    return dict(event=name, local_session_id=sid, event_seq=seq, traffic_type=kw.pop("t", "visitor"), **kw)

CASES = [
    ("repeat clicks count once", [ev("a", 1, "view_calendar"), ev("a", 2, "add_to_calendar"), ev("a", 3, "add_to_calendar")], (1, 1, 1.0, 0)),
    ("exposed, no action", [ev("a", 1, "view_calendar")], (1, 0, 0.0, 0)),
    ("action before any view is unmatched, not converting", [ev("a", 1, "add_to_calendar"), ev("a", 2, "view_calendar")], (1, 0, 0.0, 1)),
    ("internal traffic excluded", [ev("a", 1, "view_calendar", t="internal"), ev("a", 2, "add_to_calendar", t="internal")], (0, 0, None, 0)),
    ("mixed sessions", [ev("a", 1, "view_calendar"), ev("a", 2, "add_to_calendar"), ev("b", 1, "view_calendar"), ev("c", 1, "view_calendar"),
                        ev("c", 2, "add_to_calendar"), ev("c", 3, "add_to_calendar"), ev("d", 1, "add_to_calendar")], (3, 2, 2 / 3, 1)),
    ("no data gives undefined, not zero", [], (0, 0, None, 0)),
    ("rows out of order are sorted by sequence", [ev("a", 2, "add_to_calendar"), ev("a", 1, "view_calendar")], (1, 1, 1.0, 0)),
]
fails = 0
for name, rows, (el, cv, rate, un) in CASES:
    s = summarize(rows)
    got = (s["eligible_sessions"], s["converting_sessions"], s["primary_rate"], s["unmatched_action_sessions"])
    good = got[:2] == (el, cv) and got[3] == un and (rate is None and got[2] is None or rate is not None and got[2] is not None and abs(got[2] - rate) < 1e-12)
    print("PASS" if good else "FAIL", name, "| expected", (el, cv, rate, un), "got", got)
    fails += not good
print(f"{len(CASES) - fails} passed, {fails} failed"); sys.exit(1 if fails else 0)
