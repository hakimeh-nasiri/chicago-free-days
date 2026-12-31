"""Write index.html, pages/*.html, museums/*.html and marketing/TITLES_AND_META.csv from one template and the data files.

Run from the site folder after editing text here or after build_data.py:  python tools/build_pages.py
Nothing is typed twice: museum pages, the booking table and every "read on" date come from data/.

Private preview (default):  writes into this folder, with a private banner and noindex.
Public copy for upload:     python tools/build_public.py   (needs launch_settings.json filled in; it calls this file)
"""
import csv, hashlib, json, os
from urllib.parse import urlparse
from datetime import date
from html import escape as e
from pathlib import Path

import i18n

ROOT = Path(__file__).resolve().parent.parent
MUSEUMS = json.loads((ROOT / "data/institutions.json").read_text("utf-8"))
DAYS = [r for r in csv.DictReader(open(ROOT / "data/free_days.csv", encoding="utf-8")) if r["verification_status"] == "verified_official_page"]
NAV = [("index.html#calendar", "Calendar"), ("index.html#museums", "Museums"),
       ("pages/how-it-works.html", "How free days work"), ("pages/about.html", "About")]
NEED = {"required": "Required", "recommended": "Recommended", "optional": "Online or at the front desk",
        "check": "Not clearly stated. Check first", "none": "Not needed"}
META = []
# Set only by build_public.py. PUB holds the owner, contact, host and address that public pages must show.
PUB = json.loads(os.environ["CFD_PUBLIC"]) if os.environ.get("CFD_PUBLIC") else None
OUT = Path(os.environ["CFD_OUT"]) if PUB else ROOT
BASE = urlparse(PUB["site_address"]).path if PUB else "/"      # "/" on pages.dev, "/repository-name/" on github.io


LANGS = [i18n.Language(c) for c in (PUB or {}).get("languages", [])]


def ver(name):
    """Short content hash, so a browser never mixes a new page with an old cached list or script."""
    return hashlib.sha256((ROOT / name).read_bytes()).hexdigest()[:8]


def day(iso, year=True):
    x = date.fromisoformat(iso)
    return f"{x:%B} {x.day}" + (f", {x.year}" if year else "")


def clock(t):
    h, m = int(t[:2]), t[3:]
    return f"{h % 12 or 12}{'' if m == '00' else ':' + m} {'a.m.' if h < 12 else 'p.m.'}"


def hours(r):
    if r["start_time"] and r["end_time"]: return f"{clock(r['start_time'])} to {clock(r['end_time'])}"
    return f"until {clock(r['end_time'])}" if r["end_time"] else "hours not confirmed"


def switcher(path, up, here):
    """Links to the same page in each language, written in that language."""
    items = "".join(f'<li><a href="{up}{"" if c == "en" else c + "/"}{path}" lang="{lang}" hreflang="{lang}"{" aria-current=" + chr(34) + "true" + chr(34) if c == here else ""}>{i18n.NAMES[c]}</a></li>'
                    for c, lang in [("en", "en")] + [(x.code, x.meta["lang"]) for x in LANGS])
    return f'<ul class="langs" aria-label="Language">{items}</ul>'


def page(path, title, desc, body, data=False, museum="", row=None):
    META.append((path, title, desc))
    up = BASE if path == "404.html" else "../" if "/" in path else ""   # a missing page can be at any depth
    items = "".join(f'<li><a href="{up}{h}"{" aria-current=" + chr(34) + "page" + chr(34) if h == path else ""}>{t}</a></li>' for h, t in NAV)
    lib = f'<script src="{up}data/free-days.js?v={ver("data/free-days.js")}" defer></script>\n' if data else ""
    attrs = (f' data-up="{up}"' if up else "") + (f' data-museum="{museum}"' if museum else "")
    address = PUB["site_address"] + ("" if path == "index.html" else path) if PUB else ""
    top = (f"""<link rel="canonical" href="{e(address)}">
<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(desc)}">
<meta property="og:type" content="website">
<meta property="og:url" content="{e(address)}">""" if PUB else '<meta name="robots" content="noindex, nofollow">')
    if path == "404.html": top = '<meta name="robots" content="noindex">'
    langs = LANGS if path != "404.html" else []
    if langs:
        rel = "" if path == "index.html" else path
        top += "".join(f'\n<link rel="alternate" hreflang="{h}" href="{e(PUB["site_address"] + pre + rel)}">'
                       for h, pre in [("en", "")] + [(x.meta["lang"], x.code + "/") for x in langs] + [("x-default", "")])
    note = "Dates and rules can change. Confirm on the museum's own page before you travel." if PUB else "Private prototype under a working name. Not published. Confirm dates before you travel."
    (OUT / path).parent.mkdir(parents=True, exist_ok=True)
    html = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
{top}
<title>{e(title)}</title>
<meta name="description" content="{e(desc)}">
<link rel="icon" href="{up}assets/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="{up}styles.css?v={ver("styles.css")}">
</head>
<body{attrs}>
<a class="skip" href="#main">Skip to content</a>
<header><p class="topnote">{note}</p>{"<!--langs-->" if langs else ""}<div class="wrap">
<a class="brand" href="{up}index.html">Chicago <b>Free</b> Days</a>
<button id="menu-btn" type="button" aria-expanded="false" aria-controls="nav">Menu</button>
<nav id="nav" aria-label="Main"><ul>{items}</ul></nav>
</div></header>
<main id="main">
{body}
</main>
<footer><div class="wrap">
<div><p>An independent guide. Not affiliated with, or endorsed by, any museum or the City of Chicago. Museums can change dates and rules at any time.</p>
<!--machine--></div>
<ul>
<li><a href="{up}pages/how-it-works.html">How free days work</a></li>
<li><a href="{up}pages/corrections.html">Report a wrong date</a></li>
<li><a href="{up}pages/privacy.html">Privacy</a></li>
<li><a href="{up}pages/about.html">About</a></li>
</ul>
</div></footer>
{lib}<script src="{up}analytics.js?v={ver("analytics.js")}" defer></script>
<script src="{up}script.js?v={ver("script.js")}" defer></script>
</body>
</html>
"""
    (OUT / path).write_text(html.replace("<!--langs-->", switcher(path, up, "en")).replace("<!--machine-->", ""), "utf-8")
    for x in langs:
        extra = {"email": PUB["contact_email"], "host": PUB["host_name"], "site": PUB["site_address"]}
        if row: x.text[title] = x.text["title: " + row["status"]].replace("{m}", x.text.get(row["name"], row["name"]))
        file = OUT / x.code / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(x.page(html, path, extra, row and row["name"]).replace("<!--langs-->", switcher(path, "../" + up, x.code).replace('"Language"', f'"{x.tr("Language")}"'))
                        .replace("<!--machine-->", '<p class="machine">' + x.meta["machine_note"].replace("<a>", f'<a href="{up}pages/corrections.html">') + "</p>"), "utf-8")


def load_error(links):
    return f"""<div id="load-error" class="notice"><h3>The list of dates has not loaded</h3>
<p>Reload the page, and check that JavaScript is on. Until then, use the museums' own pages:</p><ul>{links}</ul></div>"""


NOTICES = """<div id="old-copy" class="notice" hidden><p id="old-copy-text"></p><button class="btn plain small" id="reload" type="button">Reload</button></div>
<p id="stale" class="notice" hidden></p>"""

official = "".join(f'<li><a href="{m["source"]}">{e(m["name"])}</a></li>' for m in MUSEUMS if m["status"] == "dated")
always = " and ".join(f'<a href="museums/{m["id"]}.html">{e(m["name"])}</a>' for m in MUSEUMS if m["status"] == "always_free")
dows = "".join(f'<th scope="col"><abbr title="{n}">{n[:3]}</abbr></th>' for n in ("Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"))

page("index.html", "Chicago free museum days: checked dates and rules",
     "Upcoming free museum days in Chicago, read on each museum's own page, with residency, proof and booking rules. Filter by weekend, date or museum.",
f"""<section class="hero"><div class="wrap">
<div class="opening"><h1>Go to the museum for free. <br>Know the rules first.</h1>
<p class="lede">Upcoming free days at Chicago museums, each one read on the museum's own page. See who qualifies, what proof to bring and whether to book.</p>
<div class="hero-actions"><a class="btn" href="#calendar">Find a free day</a>
<button class="btn plain" id="weekend-btn" type="button" data-needs-list hidden>Only show weekends</button></div>
<p class="always">Free every open day, for everyone: {always}.</p></div>
<section id="weekend" aria-labelledby="weekend-label" hidden><h2 id="weekend-label" class="small-title">Next free weekend day</h2>
<div id="weekend-sheet"></div><ul id="weekend-next" aria-label="Later weekend days"></ul></section>
<div class="week-strip" data-needs-list hidden><h2 class="small-title">The next seven days. Choose a day to see the details.</h2>
<ul id="week"></ul></div>
</div></section>

<section class="wrap calendar" id="calendar">
<div class="head"><div><h2 id="results-title" tabindex="-1">Upcoming free days</h2>
<p>Read on the museums' own pages <strong id="checked-on"></strong>.</p></div>
<button class="btn plain" id="share" type="button" data-needs-list hidden>Share this view</button></div>
{load_error(official)}
<section id="month" aria-labelledby="month-title" data-needs-list hidden>
<div class="month-head"><button id="prev-month" type="button" aria-label="Previous month">&lsaquo;</button><h3 id="month-title" aria-live="polite"></h3><button id="next-month" type="button" aria-label="Next month">&rsaquo;</button>
<p class="key"><span class="k-res">Illinois residents</span><span class="k-all">Everyone</span></p></div>
<table><thead><tr>{dows}</tr></thead><tbody id="month-grid"></tbody></table>
</section>
<form id="filters" class="panel" aria-label="Filter free days" data-needs-list hidden><details open><summary>Filters<span id="filter-count"></span></summary>
<fieldset><legend>Who is going?</legend>
<label class="check"><input type="radio" name="who" value="resident" checked><span>Illinois residents</span></label>
<label class="check"><input type="radio" name="who" value="everyone"><span>Someone from outside Illinois</span></label></fieldset>
<fieldset><legend>Which days?</legend>
<label class="check"><input type="radio" name="day" value="any" checked><span>Any day</span></label>
<label class="check"><input type="radio" name="day" value="weekend"><span>Weekends</span></label>
<label class="check"><input type="radio" name="day" value="weekday"><span>Weekdays</span></label>
<label class="check"><input type="checkbox" name="late"><span>Open after 6 p.m.</span></label></fieldset>
<fieldset><legend>Dates</legend>
<label class="field">From<input type="date" name="from"></label>
<label class="field">To<input type="date" name="to"></label></fieldset>
<fieldset><legend>Museums</legend><div id="museum-options"></div></fieldset>
<button class="btn plain" id="clear-filters" type="button">Clear filters</button>
<label class="check remember"><input type="checkbox" name="remember"><span>Remember these filters in this browser</span></label>
</details></form>
<div id="results" data-needs-list hidden>
<div id="saved" class="notice" hidden><p>These are the filters you saved last time.</p><button class="btn plain small" id="forget" type="button">Forget them</button></div>
<p id="bad-link" class="notice" hidden></p>
{NOTICES}
<div id="active" hidden><p class="active-label">Showing only:</p><ul id="active-list"></ul><button class="link" id="active-clear" type="button">Clear all</button></div>
<p id="count" role="status"></p>
<ol id="days"></ol>
<div id="empty" hidden><h3>No free days match these filters</h3><p id="empty-reason"></p>
<p class="actions"><button class="btn" id="empty-next" type="button" hidden></button><button class="btn plain" id="empty-reset" type="button">Clear filters</button></p>
<p>Free every open day: {always}.</p></div>
<button class="btn plain" id="more" type="button">Show more dates</button>
</div></section>

<section class="museums" id="museums"><div class="wrap">
<h2>The rules, museum by museum</h2>
<p class="intro">Most free days are for Illinois residents only. Where a date could not be confirmed on the museum's own page, it is left out.</p>
<h3>With confirmed dates</h3><ul id="museums-dated"></ul>
<h3>Free every open day</h3><ul id="museums-always_free"></ul>
<h3>On hold: dates not confirmed</h3><ul id="museums-held"></ul>
</div></section>

<section class="wrap trust"><h2>Why some museums have no dates here</h2>
<div><p>Free-day lists get copied from site to site, and mistakes travel with them. While checking this calendar we found a widely read guide that differed from a museum's own page on two dates.</p>
<p>So a date appears here only after it was read on the museum's own page. If the page gives no year, or could not be opened, the museum stays on hold. <a href="pages/how-it-works.html#checking">See how dates are checked</a> or <a href="pages/corrections.html">report a wrong date</a>.</p></div></section>
<div id="status" role="status"></div>""", data=True)

# ---------- One page per museum ----------
TITLES = {"field": "Field Museum free days 2027", "shedd": "Shedd Aquarium free days 2027", "griffin": "Griffin MSI free days 2027",
          "chm": "Chicago History Museum free days 2027", "nature": "Nature Museum Chicago free days 2027", "obama": "Obama Center Museum free Tuesdays",
          "mca": "MCA Chicago free Tuesday nights", "awm": "American Writers Museum free days 2027", "nmma": "Museum of Mexican Art: always free",
          "lpz": "Lincoln Park Zoo: always free", "adler": "Adler free days: not confirmed",
          "aic": "Art Institute free days: not confirmed", "dusable": "DuSable Museum free days: not confirmed"}
for m in MUSEUMS:
    rows = [r for r in DAYS if r["institution_id"] == m["id"]]
    who = "Everyone" if m["who"] == "everyone" else "Illinois residents, with proof"
    rules = f"""<dl class="rules"><dt>Who gets in free</dt><dd>{who}.</dd><dt>Proof</dt><dd>{e(m["proof"])}</dd><dt>Booking</dt><dd>{e(m["booking"])}</dd><dt>Good to know</dt><dd>{e(m["catch"])}</dd></dl>"""
    src = f'<p class="source">Source: <a href="{m["source"]}" target="_blank" rel="noopener">{e(m["name"])}\'s own page<span class="sr">, opens in a new tab</span></a>, read {day(m["checked"])}.</p>'
    if rows:
        static = "".join(f'<li>{date.fromisoformat(r["date"]):%A}, {day(r["date"])}, {hours(r)}</li>' for r in rows)
        dates = f"""<section class="dates"><div class="head"><h2 id="results-title" tabindex="-1">Free dates</h2>
<button class="btn plain" id="share" type="button" data-needs-list hidden>Share this page</button></div>
{load_error(f'<li><a href="{m["source"]}">{e(m["name"])}</a></li>')}
<div data-needs-list hidden>{NOTICES}<p id="count" role="status"></p></div>
<ol id="days"></ol><button class="btn plain" id="more" type="button" hidden>Show more dates</button>
<noscript><h3>Dates as read on {day(max(r["date_accessed"] for r in rows))}</h3><ul class="plain-dates">{static}</ul></noscript></section>"""
    elif m["status"] == "always_free":
        dates = '<section class="dates"><h2>No date needed</h2><p>Go on any open day. This guide lists no separate free days here because every open day is free.</p></section>'
    else:
        dates = f'<section class="dates"><h2>No confirmed dates</h2><p>{e(m.get("held_why") or m["catch"])}</p><p>Use the museum\'s own page for now, or <a href="../index.html#calendar">see museums with confirmed dates</a>.</p></section>'
    title = TITLES[m["id"]] + " | Chicago Free Days"
    desc = {"dated": f"Free days at {m['name']} for {'everyone' if m['who'] == 'everyone' else 'Illinois residents'}: dates, proof, booking and what it leaves out, from the museum's own page.",
            "always_free": f"{m['name']} is free for everyone on every open day. Hours, closures and extra costs, read on its own page.",
            "held": f"Why this guide lists no free dates for {m['name']} yet, what its own page says, and where to check before you travel."}[m["status"]]
    page(f"museums/{m['id']}.html", title, desc,
         f"""<article class="wrap museum-page"><p class="crumb"><a href="../index.html#museums">All museums</a></p>
<header class="museum-head"><h1>{e(m["name"])}</h1><p class="area">{e(m["area"])}</p><p class="lede">{e(m["summary"])}</p></header>
<div class="museum-cols">{dates}<aside><h2>Before you go</h2>{rules}{src}<p class="source"><a href="../pages/corrections.html">Report a wrong date</a></p></aside></div></article>
<div id="status" role="status"></div>""", data=bool(rows), museum=m["id"] if rows else "", row=m)

booking = "".join(f'<tr><th scope="row"><a href="../museums/{m["id"]}.html">{e(m["name"])}</a></th><td>{NEED[m["booking_need"]]}</td><td>{e(m["booking"])}</td></tr>'
                  for m in sorted((m for m in MUSEUMS if m["status"] == "dated"), key=lambda m: list(NEED).index(m["booking_need"])))
page("pages/how-it-works.html", "Illinois resident free museum days: proof and booking",
     "What counts as proof of Illinois residency, when to book, and what a free museum day in Chicago does not cover.",
f"""<article class="wrap prose">
<h1>How free museum days work</h1>
<p>Many Chicago museums waive general admission for Illinois residents on set days. The rules differ by museum, and these are the parts that catch people out.</p>
<h2>Bring proof that you live in Illinois</h2>
<p>An Illinois driver's license or state ID works at every museum here that lists what it accepts. If you do not have one, the Field Museum and the Obama Presidential Center Museum both accept a valid photo ID together with one of these:</p>
<ul><li>an Illinois lease</li><li>an Illinois library card</li><li>an Illinois student ID with a photo</li><li>an Illinois utility bill</li><li>an Illinois work ID with a check stub</li></ul>
<p>The Shedd Aquarium asks for a state ID or driver's license. Several museums do not say what they accept, so check before you go.</p>
<h2>Book when the museum lets you</h2>
<div class="scroll" tabindex="0" role="region" aria-label="Booking rules by museum"><table><thead><tr><th scope="col">Museum</th><th scope="col">Booking</th><th scope="col">What its page says</th></tr></thead><tbody>
{booking}</tbody></table></div>
<h2>Free means general admission</h2>
<p>Special exhibitions, films and add-ons can still cost money. Examples: Giant Dome Theater films at the Griffin Museum of Science and Industry, and the $5 butterfly haven at the Nature Museum. Parking is extra too.</p>
<h2>If you live outside Illinois</h2>
<p>Most free days will not apply to you. These do: the American Writers Museum on the third Sunday of each month, and the National Museum of Mexican Art and Lincoln Park Zoo on any open day.</p>
<h2>Visiting with children</h2>
<p>Children may already be free. The Chicago History Museum admits Illinois residents 18 and under free every day it is open, and the Museum of Contemporary Art admits anyone 18 and under.</p>
<h2 id="checking">How dates are checked</h2>
<ol><li>The date is read on the museum's own page. Other guides are only leads.</li>
<li>The page address and the day it was read are recorded and shown with every date.</li>
<li>Where a museum gives a weekly rule instead of dates, only the next nine weeks are listed, and they are labeled.</li>
<li>Each date has its own recheck deadline. Pages are reread on Mondays, and the last read before a visit is at most seven days old.</li>
<li>If a deadline passes without a new read, the date stays visible with a warning and its calendar buttons stop working.</li>
<li>If a page is unclear, has no year or cannot be opened, the dates are held back.</li></ol>
</article>""")

who_runs = (f'<p>{e(PUB["owner_intro"])}</p>\n<p>Contact: <a href="mailto:{e(PUB["contact_email"])}">{e(PUB["contact_email"])}</a></p>' if PUB else
            '<p class="todo">To complete before launch, in launch_settings.json: a one-sentence introduction and a contact address.</p>')
read_by = ("The museum pages are read with an AI tool, and the date of each read is shown beside every listing." if not PUB or not PUB["owner_reads_pages"] else
           "The first reads were made with an AI tool. The pages are now reread by a person each Monday.")
page("pages/about.html", "About this guide | Chicago Free Days",
     "An independent guide to free museum days in Chicago: what it covers, what it does not do, and how it was made.",
f"""<article class="wrap prose">
<h1>About this guide</h1>
<p>Chicago Free Days is {"" if PUB else "a working name for "}a guide that answers one question: which museum can I visit for free on the day I have, and what do I need to bring?</p>
<p>It covers a small set of museums and checks them often, instead of listing everything once a year.</p>
<h2>What it does not do</h2>
<ul><li>It does not sell tickets or earn commission from links.</li><li>It is not run by, or partnered with, any museum.</li><li>It does not promise that a museum will have tickets left.</li></ul>
<h2>Who runs it</h2>
{who_runs}
<h2>How it was made</h2>
<p>This guide was built with AI assistance. {read_by}</p>
</article>""")

send_to = (f'<p>Send it to <a id="correction-mail" href="mailto:{e(PUB["contact_email"])}">{e(PUB["contact_email"])}</a>.</p>' if PUB else
           '<p class="todo">Before launch: add a contact address in launch_settings.json. Until then there is nowhere to send the note.</p>')
page("pages/corrections.html", "Report a wrong date | Chicago Free Days",
     "How to report a wrong date, a changed rule or a broken link, and what happens to your note.",
f"""<article class="wrap prose">
<h1>Something wrong? Tell us.</h1>
<p>Fill in what you know and this page will write a short note for you to copy and email. Nothing you type on this page is sent or stored.</p>
{send_to}
<form id="correction-form">
<label class="field">Museum<input name="museum" required autocomplete="off"></label>
<label class="field">Date affected (optional)<input type="date" name="date"></label>
<label class="field">What is wrong?<textarea name="problem" rows="4" required></textarea></label>
<label class="field">Link to the museum page that shows it (optional)<input type="url" name="link" placeholder="https://" autocomplete="off"></label>
<p><button class="btn" type="submit">Write my note</button></p>
</form>
<div id="correction-result" hidden><label class="field">Your note, ready to copy<textarea id="correction-out" rows="6" readonly></textarea></label></div>
<h2>What happens to a correction</h2>
{"" if PUB else "<p>This is the planned process. It starts when the guide has an owner and a contact address.</p>"}
<ol><li>The museum's own page is opened the same day your note is read, or the next day.</li>
<li>If the date is wrong or unclear, it comes off the calendar straight away.</li>
<li>It is fixed, the "read" date changes and the correction is recorded.</li>
<li>If two published dates are wrong in the same month, the calendar pauses until every source is reread.</li></ol>
</article>""")

if PUB:
    page("pages/privacy.html", "Privacy | Chicago Free Days",
         "What this guide stores in your browser, what its host may log, and how to get in touch.",
f"""<article class="wrap prose">
<h1>Privacy</h1>
<h2>What this site stores</h2>
<p>It has no accounts, sign-up form, advertising or analytics, and it loads nothing from other companies. If you tick "Remember these filters in this browser", your choices of residency, days and museums stay in your own browser until you untick the box or press "Forget them".</p>
<p>Actions such as filtering are noted in a temporary list inside your own browser tab, which disappears when you close it. Nothing is sent.</p>
<h2>Our host</h2>
<p>{e(PUB["host_name"])} delivers these pages and may log your IP address, browser and the page requested. We do not combine those logs with anything else. See <a href="{e(PUB["host_privacy_url"])}">its privacy policy</a>.</p>
<h2>Links to other sites</h2>
<p>Museum pages and Google Calendar have their own privacy rules. If you choose Google Calendar, the details of that free day are passed to Google in the link.</p>
<h2>Contact</h2>
<p>If you email <a href="mailto:{e(PUB["contact_email"])}">{e(PUB["contact_email"])}</a>, your message and address are used only to answer you and fix the listing.</p>
<p>Last changed {day(PUB["privacy_changed"])}.</p>
</article>""")
else:
    page("pages/privacy.html", "Privacy | Chicago Free Days",
     "What this guide records in your browser, what it never collects, and what would change if analytics were added.",
"""<article class="wrap prose">
<h1>Privacy</h1>
<p class="todo">Draft for review, not legal advice. Rewrite the second section before any analytics account is connected.</p>
<h2>What this prototype does today</h2>
<ul><li>It sends no analytics data and loads nothing from other companies.</li>
<li>It has no accounts, no sign-up form and no comments.</li>
<li>Actions such as filtering are written to a temporary log inside your own browser tab, for testing. A random number groups one tab's actions and disappears when you close it.</li>
<li>If you tick "Remember these filters in this browser", your choices of residency, days and museums are kept in this browser until you untick the box or press "Forget them". Dates are not saved. Nothing is sent.</li>
<li>If you open the site with a test setting, your browser remembers that setting until you clear it.</li></ul>
<h2>What would change if analytics is approved</h2>
<ul><li>We would count visits and actions, such as adding a date to a calendar, with Google Analytics.</li>
<li>We would not send names, email addresses or anything typed into the corrections page.</li>
<li>We would ask for your choice before analytics cookies are set, and the calendar would work either way.</li>
<li>This page would name the provider, how long data is kept and how to opt out.</li></ul>
<h2>Links to other sites</h2>
<p>Museum pages and Google Calendar have their own privacy rules. If you choose Google Calendar, the details of that free day are passed to Google in the link.</p>
</article>""")

if PUB:
    page("404.html", "Page not found | Chicago Free Days", "This page does not exist. Go to the calendar of free museum days.",
         f"""<article class="wrap prose"><h1>This page does not exist</h1><p>The address may be old or mistyped. <a href="{BASE}index.html#calendar">See upcoming free days</a>.</p></article>""")

for x in LANGS:
    (OUT / "data" / f"{x.code}.js").write_text(x.script({r["date_note"] for r in DAYS}), "utf-8")
    left = [k for k in x.missing if k != PUB["owner_intro"]]
    unused = [k for k in x.text if k not in x.used and not k.startswith("title: ")]
    print(f"{x.code}: {len(left)} texts not translated, shown in English" + "".join("\n  - " + k for k in left) + (f"; {len(unused)} unused translations" if unused else ""))
    if os.environ.get("CFD_KEYS"): Path(os.environ["CFD_KEYS"]).write_text(json.dumps(x.missing, ensure_ascii=False), "utf-8")

out = ROOT.parent / "marketing/TITLES_AND_META.csv"
if not PUB and out.parent.exists():
    with open(out, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f); w.writerow(["path", "title", "title_chars", "description", "description_chars", "in_page"])
        for p, t, d in META: w.writerow([p, t, len(t), d, len(d), "yes"])
print(len(META), "pages written; longest title", max(len(t) for _, t, _ in META), "longest description", max(len(d) for *_, d in META))
