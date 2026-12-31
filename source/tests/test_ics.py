"""Independent check of the calendar files and Google links the page produced (tests/results/ics_samples.json).

Run after technical.test.js:  pip install icalendar tzdata  then  python tests/test_ics.py
The files are parsed by the icalendar library and times are converted with Python's own time zone data,
so a mistake in the page's JavaScript cannot hide itself.
"""
import csv, json, re, sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from zoneinfo import ZoneInfo
import icalendar

ROOT = Path(__file__).resolve().parent.parent
S = json.loads((ROOT / "tests/results/ics_samples.json").read_text("utf-8"))
CHI, UTC, fails, n = ZoneInfo("America/Chicago"), timezone.utc, [], 0
rows = {r["record_id"]: r for r in csv.DictReader(open(ROOT / "data/free_days.csv", encoding="utf-8"))}


def check(name, good, detail=""):
    global n; n += 1
    print("PASS" if good else "FAIL", name, detail)
    if not good: fails.append(name)


def event(x):
    cal = icalendar.Calendar.from_ical(x["ics"])
    ev = [c for c in cal.walk() if c.name == "VEVENT"]
    assert len(ev) == 1
    return cal, ev[0]


bad = {k: [] for k in ("parse", "lines", "times", "timezone", "required", "google", "text")}
for x in S["real"]:
    d, r = x["d"], rows[x["d"]["id"]]
    try: cal, ev = event(x)
    except Exception as err: bad["parse"].append(f"{d['id']} {err}"); continue
    raw = x["ics"]
    if not raw.endswith("\r\n") or re.search(r"(?<!\r)\n", raw) or any(len(l.encode()) > 75 for l in raw.split("\r\n")): bad["lines"].append(d["id"])
    if not all(ev.get(k) for k in ("UID", "DTSTAMP", "DTSTART", "DTEND", "SUMMARY", "URL")) or cal.get("VERSION") != "2.0" or not cal.get("PRODID"): bad["required"].append(d["id"])
    day, s, e = date.fromisoformat(r["date"]), ev["DTSTART"].dt, ev["DTEND"].dt
    if r["start_time"] and r["end_time"]:
        want = [datetime.combine(day, datetime.strptime(t, "%H:%M").time(), CHI).astimezone(UTC) for t in (r["start_time"], r["end_time"])]
        if [s.astimezone(UTC), e.astimezone(UTC)] != want: bad["times"].append(d["id"])
        if ev["DTSTART"].params.get("TZID") != "America/Chicago": bad["timezone"].append(d["id"])
    elif [s, e] != [day, day + timedelta(days=1)]: bad["times"].append(d["id"])
    q = parse_qs(urlparse(x["google"]).query); a, b = q["dates"][0].split("/")
    if "T" in a:
        want = [f"{day:%Y%m%d}T{r[k].replace(':', '')}00" for k in ("start_time", "end_time")]
    else: want = [f"{day:%Y%m%d}", f"{day + timedelta(days=1):%Y%m%d}"]
    if [a, b] != want or q["ctz"] != ["America/Chicago"] or q["action"] != ["TEMPLATE"] or not x["google"].startswith("https://calendar.google.com/calendar/render?"): bad["google"].append(d["id"])
    if x["name"] not in str(ev["SUMMARY"]) or r["official_source_url"] not in str(ev["DESCRIPTION"]) or r["official_source_url"] not in q["details"][0]: bad["text"].append(d["id"])
N = len(S["real"])
for k, label in [("parse", "all parse with the icalendar library"), ("required", "required fields present"), ("lines", "CRLF line ends, no line over 75 bytes"), ("times", "start and end equal the CSV, converted to UTC"),
                 ("timezone", "timed events carry TZID America/Chicago"), ("google", "Google links: dates, time zone, action"), ("text", "museum and official source in both")]:
    check(f"{N} real records: {label}", not bad[k], str(bad[k][:3]) if bad[k] else "")
check("UIDs are unique", len({str(event(x)[1]["UID"]) for x in S["real"]}) == N)
check("Largest Google link stays under 2,000 characters", max(len(x["google"]) for x in S["real"]) < 2000, str(max(len(x["google"]) for x in S["real"])))

dst = {x["d"]["id"]: x for x in S["dst"]}
for rid, utc in [("fb-2027-03-13", 15), ("fa-2027-03-14", 14), ("fa-2027-11-07", 15), ("fb-2027-11-08", 15)]:
    _, ev = event(dst[rid]); got = ev["DTSTART"].dt.astimezone(UTC)
    check(f"{rid}: 9 a.m. in Chicago is {utc}:00 UTC", got.hour == utc and got.minute == 0, got.isoformat())
_, ev = event(dst["allday"]); check("All-day event on the 25-hour day covers one date", ev["DTEND"].dt - ev["DTSTART"].dt == timedelta(days=1))
# The file carries its own time zone rules. Apply them by hand for 2027 and compare with the system's.
cal, _ = event(dst["fa-2027-03-14"]); tz = next(c for c in cal.walk() if c.name == "VTIMEZONE"); got = {}
for part in tz.subcomponents:
    rule = part["RRULE"]; m, nth = rule["BYMONTH"][0], int(str(rule["BYDAY"][0])[0]); d = date(2027, m, 1)
    d += timedelta(days=(6 - d.weekday()) % 7 + 7 * (nth - 1)); got[part.name] = (d.isoformat(), part["TZOFFSETTO"].td.total_seconds() / 3600)
check("VTIMEZONE rules give March 14 and November 7, 2027", got == {"DAYLIGHT": ("2027-03-14", -5.0), "STANDARD": ("2027-11-07", -6.0)}, str(got))
sysz = [datetime(2027, 3, 14, 12, tzinfo=CHI).utcoffset(), datetime(2027, 11, 7, 12, tzinfo=CHI).utcoffset()]
check("System time zone data agrees", [x.total_seconds() / 3600 for x in sysz] == [-5, -6])
print(f"{n - len(fails)} passed, {len(fails)} failed"); sys.exit(bool(fails))
