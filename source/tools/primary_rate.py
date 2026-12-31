"""Primary rate from an exported event log (JSON list of dataLayer rows).

    python tools/primary_rate.py events.json

Definition (P5_MEASUREMENT_PLAN.md, Session 02 revision):
  eligible session  = a non-test session with at least one view_calendar event
  converting session = an eligible session with at least one add_to_calendar
  primary rate      = converting sessions / eligible sessions
Rules:
  - Repeat clicks in one session count once (unique sessions, not events).
  - Internal/test traffic (traffic_type == "internal") is excluded from both.
  - add_to_calendar with no earlier view_calendar in the same session is reported
    separately as "unmatched" and is NOT added to the numerator.
    (The page fires an implied exposure first, so this should stay 0; a non-zero
    count means tagging is broken.)
  - view_calendar exposures fired by exposure_method "implied_by_action" are
    reported so their share can be checked.
  - Zero eligible sessions gives rate = None (undefined), never 0.
"""
import json, sys

def summarize(rows):
    rows = sorted(rows, key=lambda r: (r.get("local_session_id", ""), r.get("event_seq", 0)))
    sessions = {}
    for r in rows:
        if r.get("traffic_type") != "visitor":
            continue
        s = sessions.setdefault(r.get("local_session_id"), {"exposed": False, "converted": False, "unmatched": False, "implied": False})
        if r["event"] == "view_calendar":
            s["exposed"] = True
            if r.get("exposure_method") == "implied_by_action": s["implied"] = True
        elif r["event"] == "add_to_calendar":
            if s["exposed"]: s["converted"] = True
            else: s["unmatched"] = True
    eligible = sum(s["exposed"] for s in sessions.values())
    converting = sum(s["exposed"] and s["converted"] for s in sessions.values())
    return {
        "eligible_sessions": eligible,
        "converting_sessions": converting,
        "primary_rate": None if eligible == 0 else converting / eligible,
        "unmatched_action_sessions": sum(s["unmatched"] for s in sessions.values()),
        "implied_exposure_sessions": sum(s["implied"] for s in sessions.values()),
        "calendar_action_events": sum(1 for r in rows if r["event"] == "add_to_calendar" and r.get("traffic_type") == "visitor"),
        "excluded_internal_events": sum(1 for r in rows if r.get("traffic_type") != "visitor"),
    }

if __name__ == "__main__":
    print(json.dumps(summarize(json.load(open(sys.argv[1]))), indent=1))
