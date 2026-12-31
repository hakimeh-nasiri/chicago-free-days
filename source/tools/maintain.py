"""Source-based maintenance for the free-day calendar.

One source page is read once; the result is applied to every record that relies on it.
Run from the site folder:

  python tools/maintain.py week                     this week's checks, as a checklist
  python tools/maintain.py status                   what is current, overdue, unverified
  python tools/maintain.py plan --weeks 12          workload forecast -> ../maintenance/plan_12_weeks.csv
  python tools/maintain.py check --source awm --by Hana --how live --outcome unchanged --note "12 dates match"
  python tools/maintain.py check --source shedd --by Hana --how live --outcome changed --not-seen shedd-20270211 --note "Feb 11 gone"

Add --today YYYY-MM-DD to look at another day. After any check: python tools/build_data.py

Rules the tool enforces
  * A verification date moves only through `check`, only with --how live, and only for the records the page confirmed.
    A stored copy, a search snippet or an unreadable page is logged and moves nothing.
  * A record that was on the list and is no longer seen (--not-seen) keeps its old date. --cancel marks it cancelled.
  * No future dates and no backdating.
Recheck deadline, set at each live check
  Checks happen on Mondays. The last Monday before a visit is its final check, so every visit is backed by a
  read at most 7 days old. Between checks, a source is reread at least every `window_days` (data/sources.csv).
  Records whose source has not been reread since Session 02 keep their old, earlier deadline.
"""
import argparse, csv, json, os, sys
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(os.environ.get("CFD_ROOT") or Path(__file__).resolve().parent.parent)
DAYS, SOURCES, CHECKS, INST = (ROOT / "data" / n for n in ("free_days.csv", "sources.csv", "source_checks.csv", "institutions.json"))
LOG_MIN, WEEK_FIXED_MIN, CHANGE_MIN = 2, 10, 10     # planning assumptions, minutes: log one check; build+test+look; handle one change
RULE_AHEAD = 63                                      # weekly rules are listed 9 weeks ahead, no further
d = date.fromisoformat
monday = lambda x: x - timedelta(days=x.weekday())


def read(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def write(path, rows):
    with open(path, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)


def deadline(read_on, event, window):
    """Last day a record may be exported without another read of its source."""
    final = monday(event - timedelta(days=1))        # the last Monday strictly before the visit
    if read_on >= final:
        return event
    return min(monday(read_on + timedelta(days=window)), final)


def needs_read(r, end):
    """True when the deadline falls by `end` and the final read before the visit has not happened yet."""
    return d(r["recheck_by"]) <= end and d(r["date_accessed"]) < monday(d(r["date"]) - timedelta(days=1))


def source_of(rows, sources):
    by_url = {s["url"]: s["source_id"] for s in sources}
    return {r["record_id"]: by_url[r["official_source_url"]] for r in rows}


def state(r, today):
    if r["verification_status"] == "cancelled": return "cancelled"
    if d(r["date"]) < today: return "past"
    if r["verification_status"] != "verified_official_page": return "unverified"
    return "overdue" if today > d(r["recheck_by"]) else "current"


def last_tried(checks):
    out = {}
    for c in checks:
        key = c["source_id"]
        out[key] = max(out.get(key, ""), c["checked_chicago_date"])
    return out


def due_this_week(rows, sources, checks, today):
    """Every source with a record deadline before next Monday, plus held/always-free pages past their window."""
    end = monday(today) + timedelta(days=6)
    src, tried, out = source_of(rows, sources), last_tried(checks), []
    for s in sources:
        live = [r for r in rows if src[r["record_id"]] == s["source_id"] and state(r, today) in ("current", "overdue")]
        need = [r for r in live if needs_read(r, end)]
        if need:
            out.append((min(r["recheck_by"] for r in need), s, len(need), len(live)))
        elif s["role"] in ("held", "always_free"):
            t = tried.get(s["source_id"])
            by = monday(d(t) + timedelta(days=int(s["window_days"]))) if t else today
            if by <= end:
                held = sum(1 for r in rows if src[r["record_id"]] == s["source_id"] and state(r, today) == "unverified")
                out.append((by.isoformat(), s, 0, held))
    return sorted(out, key=lambda x: (x[0], x[1]["source_id"]))


def minutes(items, change_rate):
    m = sum(int(s["read_minutes"]) + LOG_MIN for _, s, _, _ in items)
    return round(m + WEEK_FIXED_MIN + change_rate * len(items) * CHANGE_MIN)


def change_rate(checks):
    tried = [c for c in checks if c["outcome"] in ("changed", "unchanged")]
    return sum(c["outcome"] == "changed" for c in tried) / len(tried) if tried else 0


def cmd_week(a, today):
    rows, sources, checks = read(DAYS), read(SOURCES), read(CHECKS)
    items = due_this_week(rows, sources, checks, today)
    start = monday(today)
    print(f"# Checks for the week of {start:%B} {start.day}, {start.year} (run on {today})\n")
    print(f"{len(items)} pages to read, {sum(i[3] for i in items)} records covered, about {minutes(items, change_rate(checks))} minutes (planning estimate).\n")
    for by, s, need, live in items:
        flag = " OVERDUE" if d(by) < today else ""
        what = f"{need} of {live} records reach their deadline" if need else (f"{live} records on hold" if live else "no dated records")
        print(f"- [ ] {s['source_id']}  due {by}{flag}  ({what})  owner: {s['owner']}\n      {s['url']}\n      Confirm: {s['what_to_confirm']}\n"
              f"      Log it: python tools/maintain.py check --source {s['source_id']} --by \"Hana\" --how live --outcome unchanged --note \"...\"")
    print("\n- [ ] python tools/build_public.py, then commit the docs folder\n- [ ] python tools/build_data.py && python tools/build_pages.py (updates the private preview)\n- [ ] node tests/site.test.js, then open the home page and read the first screen\n- [ ] Note the real minutes spent in maintenance/MAINTENANCE_PROCESS.md")


def cmd_status(a, today):
    n = defaultdict(int)
    rows = read(DAYS)
    for r in rows: n[state(r, today)] += 1
    print(f"{today}: {len(rows)} records, " + ", ".join(f"{v} {k}" for k, v in sorted(n.items())))
    by = defaultdict(int)
    for r in rows:
        if state(r, today) in ("current", "overdue"): by[r["recheck_by"]] += 1
    top = sorted(by.items(), key=lambda x: -x[1])[:5]
    print("Largest shared deadlines: " + ", ".join(f"{k} ({v})" for k, v in top))


def cmd_check(a, today):
    rows, sources, checks = read(DAYS), read(SOURCES), read(CHECKS)
    s = next((x for x in sources if x["source_id"] == a.source), None)
    if not s: sys.exit(f"Unknown source {a.source}. Known: " + ", ".join(x["source_id"] for x in sources))
    on = d(a.date) if a.date else today
    if on > today: sys.exit("A check cannot be dated in the future.")
    if a.how != "live" and a.outcome != "unreadable" and not a.note: sys.exit("Say what the stored copy showed: --note")
    src = source_of(rows, sources)
    mine = [r for r in rows if src[r["record_id"]] == a.source and d(r["date"]) >= on]
    if any(d(r["date_accessed"]) > on for r in mine): sys.exit("A later check is already recorded. Backdating is refused.")
    split = lambda t: {x for x in (t or "").split(",") if x}
    gone, cancel = split(a.not_seen), split(a.cancel)
    unknown = (gone | cancel) - {r["record_id"] for r in mine}
    if unknown: sys.exit("Not upcoming records of this source: " + ", ".join(sorted(unknown)))
    if (gone or cancel) and a.outcome != "changed": sys.exit("--not-seen and --cancel need --outcome changed.")
    if cancel and a.how != "live": sys.exit("Only a live read can cancel a date.")
    advanced = 0
    if a.how == "live" and a.outcome in ("changed", "unchanged"):
        for r in mine:
            if r["record_id"] in cancel:
                r["verification_status"], r["date_accessed"] = "cancelled", on.isoformat()
            elif r["record_id"] in gone or r["verification_status"] != "verified_official_page":
                continue
            else:
                r["date_accessed"] = on.isoformat()
                r["recheck_by"] = deadline(on, d(r["date"]), int(s["window_days"])).isoformat()
                advanced += 1
        if s["role"] == "weekly_rule" and advanced:
            extend_rule(rows, mine[-1], on, s, a.closed)
        insts = json.loads(INST.read_text("utf-8"))
        for i in insts:
            if i["id"] == s["institution_id"] and s["role"] != "held": i["checked"] = max(i["checked"], on.isoformat())
        INST.write_text(json.dumps(insts, indent=1, ensure_ascii=False) + "\n", "utf-8")
    ref = f"{on:%Y%m%d}-{a.source}"
    n = sum(c["check_id"].startswith(ref) for c in checks)
    ref += f"-{n + 1}" if n else ""
    if advanced:
        for r in mine:
            if r["date_accessed"] == on.isoformat(): r["last_check_ref"] = ref
    checks.append(dict(check_id=ref, source_id=a.source, official_source_url=s["url"], checked_at_utc=a.at or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
                       checked_chicago_date=on.isoformat(), checked_by=a.by, how_read=a.how, outcome=a.outcome,
                       records_covered=len(mine), dates_advanced=advanced, result=a.note or ""))
    write(DAYS, sorted(rows, key=lambda r: (r["date"], r["institution_name"]))); write(CHECKS, checks)
    print(f"{ref}: {a.how}, {a.outcome}. {advanced} of {len(mine)} upcoming records moved to {on}." +
          ("" if a.how == "live" else " Not a live read, so no date moved."))


def extend_rule(rows, like, on, s, closed):
    """A weekly rule confirmed live is listed up to RULE_AHEAD days ahead. Days in --closed A..B are skipped."""
    have = {r["record_id"] for r in rows}
    skip = [tuple(d(x) for x in c.split("..")) for c in closed or []]
    day = d(like["date"]) + timedelta(days=7)
    while day <= on + timedelta(days=RULE_AHEAD):
        rid = f"{like['institution_id']}-{day:%Y%m%d}"
        if rid not in have and not any(a <= day <= b for a, b in skip):
            rows.append(dict(like, record_id=rid, date=day.isoformat(), date_note="", date_accessed=on.isoformat(),
                             recheck_by=deadline(on, day, int(s["window_days"])).isoformat()))
        day += timedelta(days=7)


def simulate(rows, sources, checks, start, weeks, per_record=False):
    """Forecast only: assumes every planned check happens on its Monday and finds the page unchanged. Writes no dates."""
    rows = [dict(r) for r in rows]; checks = [dict(c) for c in checks]
    src, win = source_of(rows, sources), {s["source_id"]: int(s["window_days"]) for s in sources}
    out = []
    for w in range(weeks):
        day = max(start, monday(start) + timedelta(days=7 * w))
        items = due_this_week(rows, sources, checks, day)
        single = 0
        for r in rows:
            sid = src[r["record_id"]]
            if state(r, day) not in ("current", "overdue"): continue
            hit = needs_read(r, monday(day) + timedelta(days=6)) if per_record else any(i[1]["source_id"] == sid for i in items)
            if hit:
                single += 1
                r["date_accessed"], r["recheck_by"] = day.isoformat(), deadline(day, d(r["date"]), win[sid]).isoformat()
        for i in items: checks.append(dict(source_id=i[1]["source_id"], checked_chicago_date=day.isoformat()))
        for i in items:                                  # weekly rules roll forward as checks happen
            if i[1]["role"] == "weekly_rule":
                like = max((r for r in rows if src[r["record_id"]] == i[1]["source_id"]), key=lambda r: r["date"])
                before = len(rows); extend_rule(rows, like, day, i[1], ["2027-04-11..2027-04-15"] if i[1]["source_id"] == "obama" else [])
                for r in rows[before:]: src[r["record_id"]] = i[1]["source_id"]
        out.append((day, items, single))
    return out


def cmd_plan(a, today):
    rows, sources, checks = read(DAYS), read(SOURCES), read(CHECKS)
    rate = change_rate(checks)
    plan = simulate(rows, sources, checks, today, a.weeks)
    alone = simulate(rows, sources, checks, today, a.weeks, per_record=True)
    out = [dict(week_of=monday(x[0]).isoformat(), pages_to_read=len(x[1]), records_covered=x[2], record_by_record_checks=y[2],
                minutes_planned=minutes(x[1], rate), sources=" ".join(i[1]["source_id"] for i in x[1])) for x, y in zip(plan, alone)]
    path = Path(a.out) if a.out else ROOT.parent / "maintenance" / f"plan_{a.weeks}_weeks.csv"
    path.parent.mkdir(exist_ok=True); write(path, out)
    for o in out: print(o["week_of"], o["pages_to_read"], "pages", o["minutes_planned"], "min", f"({o['records_covered']} records; {o['record_by_record_checks']} separate checks otherwise)", o["sources"])
    m = [o["minutes_planned"] for o in out]
    print(f"Total {sum(o['pages_to_read'] for o in out)} page reads in {a.weeks} weeks against {sum(o['record_by_record_checks'] for o in out)} record-by-record checks. "
          f"Minutes a week: {min(m)} to {max(m)}, average {sum(m) / len(m):.0f}. Change allowance uses the logged change rate {rate:.0%}.")


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("command", choices=["week", "status", "plan", "check"])
    p.add_argument("--today"); p.add_argument("--weeks", type=int, default=12); p.add_argument("--out")
    p.add_argument("--source"); p.add_argument("--date"); p.add_argument("--at"); p.add_argument("--by")
    p.add_argument("--how", choices=["live", "stored_copy", "snippet", "none"]); p.add_argument("--outcome", choices=["unchanged", "changed", "unreadable"])
    p.add_argument("--not-seen"); p.add_argument("--cancel"); p.add_argument("--closed", action="append"); p.add_argument("--note")
    a = p.parse_args(argv)
    try:
        from zoneinfo import ZoneInfo; now = datetime.now(ZoneInfo("America/Chicago")).date()
    except Exception: now = date.today()                 # Windows without tzdata: uses the computer's date
    today = d(a.today) if a.today else now
    if a.command == "check" and not (a.source and a.how and a.outcome and a.by): p.error("check needs --source, --how, --outcome and --by (who read the page)")
    globals()["cmd_" + a.command](a, today)


if __name__ == "__main__":
    main()
