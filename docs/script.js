/* Chicago Free Days (working name): calendar, filters, museum list and calendar files.
   Plain JavaScript, no libraries, no network calls. */
(function () {
  "use strict";
  var $ = function (s, root) { return (root || document).querySelector(s); };
  /* Other languages: data/fa.js sets window.CFD_I18N. The English text is the key, so English pages need no file. */
  var I18N = window.CFD_I18N || { locale: "en-US", ui: {}, museums: {}, notes: {} }, OTHER = !!I18N.clock, STOP = I18N.stop || ". ";
  function t(en, values) {
    return (I18N.ui[en] || en).replace(/\{(\w+)\}/g, function (all, k) { return values && k in values ? values[k] : all; });
  }
  function num(n) { return OTHER ? new Intl.NumberFormat(I18N.locale, { useGrouping: false }).format(n) : String(n); }
  var track = window.cfdAnalytics ? window.cfdAnalytics.track : function () {};

  /* Mobile menu, on every page */
  var menuBtn = $("#menu-btn"), nav = $("#nav");
  if (menuBtn) {
    var setMenu = function (open) {
      menuBtn.setAttribute("aria-expanded", String(open));
      nav.classList.toggle("open", open);
    };
    menuBtn.addEventListener("click", function () { setMenu(menuBtn.getAttribute("aria-expanded") !== "true"); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && nav.classList.contains("open")) { setMenu(false); menuBtn.focus(); }
    });
  }
  if ($("#correction-form")) initCorrections($("#correction-form"));
  var list = $("#days");
  if (!list) return;                                    // text-only page
  var DATA = window.CFD_DATA, loadError = $("#load-error");
  if (!DATA || !Array.isArray(DATA.days) || !Array.isArray(DATA.museums)) return;   // the load message stays on screen
  loadError.hidden = true;
  document.querySelectorAll("[data-needs-list]").forEach(function (n) { n.hidden = false; });

  /* ---------- Dates: plain YYYY-MM-DD strings in Chicago time ---------- */
  var params = new URLSearchParams(location.search);
  var isLocal = location.protocol === "file:" || /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var ISO = /^\d{4}-\d{2}-\d{2}$/;
  // Local test copies accept ?now=YYYY-MM-DDTHH:MM or ?today=YYYY-MM-DD.
  var testClock = isLocal && (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(params.get("now") || "") || ISO.test(params.get("today") || ""));
  function deviceNow() {
    var parts = {};
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).forEach(function (p) { parts[p.type] = p.value; });
    return { date: parts.year + "-" + parts.month + "-" + parts.day, time: parts.hour + ":" + parts.minute };
  }
  function clockBehind() { return !testClock && !!DATA.built && deviceNow().date < DATA.built; }
  function chicagoNow() {
    if (testClock) {
      var n = params.get("now") || params.get("today") + "T00:00";
      return { date: n.slice(0, 10), time: n.slice(11) };
    }
    // A device clock set before the last source check cannot be right, so it never brings an ended day back.
    return clockBehind() ? { date: DATA.built, time: "00:00" } : deviceNow();
  }
  function utc(iso) { return new Date(iso + "T12:00:00Z"); }
  function fmt(iso, opts) { return new Intl.DateTimeFormat(I18N.locale, Object.assign({ timeZone: "UTC" }, opts)).format(utc(iso)); }
  var LONG = { weekday: "long", month: "long", day: "numeric" }, SHORT = { month: "short", day: "numeric" };
  function plus(iso, n) { var d = utc(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function daysBetween(a, b) { return Math.round((utc(b) - utc(a)) / 864e5); }
  function weekday(iso) { return utc(iso).getUTCDay(); }
  function isWeekend(iso) { return weekday(iso) % 6 === 0; }
  function isDate(s) { return ISO.test(s || "") && !isNaN(utc(s)) && utc(s).toISOString().slice(0, 10) === s; }
  function clock(time) {
    var h = +time.slice(0, 2), m = time.slice(3);
    if (OTHER) {
      var part = I18N.clock.parts.filter(function (p) { return h < p[0]; })[0][1];
      return (m === "00" ? I18N.clock.hour : I18N.clock.minute).replace("{p}", part).replace("{t}", num(h % 12 || 12) + (m === "00" ? "" : ":" + num(+m[0]) + num(+m[1])));
    }
    return (h % 12 || 12) + (m === "00" ? "" : ":" + m) + (h < 12 ? " a.m." : " p.m.");
  }
  function hours(d) {
    if (d.start && d.end) return t("{a} to {b}", { a: clock(d.start), b: clock(d.end) });
    if (d.end) return t("Until {b}", { b: clock(d.end) });
    return t("Hours not confirmed. Check with the museum.");
  }
  function host(url) { return url.replace(/^https?:\/\/(www\.)?/, "").split("/")[0]; }

  var museums = {};
  DATA.museums = DATA.museums.map(function (m) {
    return I18N.museums[m.id] ? Object.assign({}, m, I18N.museums[m.id], { name_en: m.name }) : m;
  });
  DATA.museums.forEach(function (m) { museums[m.id] = m; });
  function note(d) { return I18N.notes[d.note] || d.note; }
  /* A translated page also shows the name on the museum's own signs and website. */
  function original(m) { return m.name_en ? el("span", { class: "original", lang: "en", dir: "ltr", text: m.name_en }) : null; }
  var DAYS = DATA.days.filter(function (d) { return museums[d.museum] && isDate(d.date); });
  function sourceOf(d) { return d.source || museums[d.museum].source; }

  /* Record status at this moment, in Chicago time.
     ended     the date is past, or it is today and the listed end time has passed
     cancelled the museum cancelled it (shown, never exportable)
     overdue   past its recheck deadline (shown with a warning, export paused)
     current   checked recently enough to export */
  function recState(d, at) {
    at = at || chicagoNow();
    if (d.date < at.date || (d.date === at.date && d.end && at.time >= d.end)) return "ended";
    if (d.status === "cancelled") return "cancelled";
    if (at.date > d.recheck) return "overdue";
    return "current";
  }
  function exportable(d) { return recState(d) === "current"; }
  var now, today, upcoming;
  function readClock() {
    now = chicagoNow(); today = now.date;
    upcoming = DAYS.filter(function (d) { return recState(d, now) !== "ended"; });
    return today + "|" + upcoming.map(function (d) { return d.id + recState(d, now); }).join();
  }
  var signature = readClock();

  function el(tag, attrs) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k];
      else if (k === "class") n.className = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) if (arguments[i]) n.append(arguments[i]);
    return n;
  }
  function outLink(text, href, event, museum, date, where) {
    var a = el("a", { href: href, target: "_blank", rel: "noopener", text: text });
    a.append(el("span", { class: "sr", text: " " + t("for {m}, opens in a new tab", { m: museum.name }) }));
    a.addEventListener("click", function () { track(event, { museum_id: museum.id, free_date: date, link_location: where }); });
    return a;
  }
  /* Changing language keeps the filters and the place on the page. */
  document.querySelectorAll(".langs a").forEach(function (a) {
    a.addEventListener("click", function () { a.href = a.getAttribute("href").split(/[?#]/)[0] + location.search + location.hash; });
  });
  var guideBase = document.body.dataset.up || "";
  function guidePage(m) { return m.guide === false || DATA.fixture ? null : guideBase + "museums/" + m.id + ".html"; }
  function say(text) { $("#status").textContent = text; clearTimeout(say.t); say.t = setTimeout(function () { $("#status").textContent = ""; }, 9000); }

  /* ---------- Calendar files ---------- */
  function icsEscape(t) { return t.replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/\n/g, "\\n"); }
  function fold(line) {
    // Calendar lines are limited to 75 bytes, counted in UTF-8.
    var out = "", size = 0, enc = new TextEncoder();
    Array.from(line).forEach(function (ch) {
      var n = enc.encode(ch).length;
      if (size + n > 74) { out += "\r\n "; size = 1; }
      out += ch; size += n;
    });
    return out;
  }
  function who(m) { return t(m.who === "everyone" ? "Free for everyone" : "Illinois residents, with proof"); }
  function details(d) {
    var m = museums[d.museum];
    return (m.who === "everyone" ? t("Free for everyone") + STOP.trim() : t("Free for Illinois residents. Proof: {x}", { x: m.proof })) +
      "\n" + t("Booking") + ": " + m.booking + "\n" + t("Good to know") + ": " + m.catch + (d.note ? "\n" + t("Note") + ": " + note(d) : "") +
      "\n" + t("Checked {d}. Confirm before you go: {url}", { d: fmt(d.checked, { month: "short", day: "numeric", year: "numeric" }), url: sourceOf(d) });
  }
  function eventTitle(m) { return t("Free day: {m}", { m: m.name + (m.name_en ? " (" + m.name_en + ")" : "") }); }
  function compact(d) {
    var day = d.date.replace(/-/g, "");
    return d.start && d.end ? { timed: true, from: day + "T" + d.start.replace(":", "") + "00", to: day + "T" + d.end.replace(":", "") + "00" }
      : { timed: false, from: day, to: plus(d.date, 1).replace(/-/g, "") };
  }
  function ics(d) {
    var m = museums[d.museum], c = compact(d), kind = c.timed ? ";TZID=America/Chicago:" : ";VALUE=DATE:";
    var stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, "");
    return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Chicago Free Days//Calendar//EN", "CALSCALE:GREGORIAN",
      "BEGIN:VTIMEZONE", "TZID:America/Chicago",
      "BEGIN:DAYLIGHT", "TZOFFSETFROM:-0600", "TZOFFSETTO:-0500", "TZNAME:CDT", "DTSTART:20070311T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU", "END:DAYLIGHT",
      "BEGIN:STANDARD", "TZOFFSETFROM:-0500", "TZOFFSETTO:-0600", "TZNAME:CST", "DTSTART:20071104T020000", "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU", "END:STANDARD",
      "END:VTIMEZONE", "BEGIN:VEVENT", "UID:" + d.id + "@chicago-free-days.example", "DTSTAMP:" + stamp,
      "DTSTART" + kind + c.from, "DTEND" + kind + c.to,
      "SUMMARY:" + icsEscape(eventTitle(m)), "LOCATION:" + icsEscape((m.name_en || m.name) + ", Chicago"),
      "DESCRIPTION:" + icsEscape(details(d)), "URL:" + sourceOf(d), "TRANSP:TRANSPARENT", "END:VEVENT", "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
  }
  function googleUrl(d) {
    var m = museums[d.museum], c = compact(d);
    return "https://calendar.google.com/calendar/render?" + new URLSearchParams({ action: "TEMPLATE", text: eventTitle(m),
      dates: c.from + "/" + c.to, ctz: "America/Chicago", location: (m.name_en || m.name) + ", Chicago", details: details(d) });
  }
  function calendarAction(d, method) {
    ensureExposure("implied_by_action");
    track("add_to_calendar", { museum_id: d.museum, free_date: d.date, days_ahead: daysBetween(today, d.date), calendar_method: method });
  }
  function pausedText(d) {
    var st = recState(d), m = museums[d.museum];
    return st === "ended" ? t("This free day has ended, so it can no longer be added to a calendar.")
      : st === "cancelled" ? t("{m} cancelled this free day.", { m: m.name })
      : t("Calendar export is paused for {m} on {d} until we reread the museum's page. Check the museum's page before you go.", { m: m.name, d: fmt(d.date, { month: "long", day: "numeric" }) });
  }
  function blocked(d) {
    // Checked again at the click, because the page may have been open for hours.
    if (exportable(d)) return false;
    var text = pausedText(d); tick(); say(text); return true;
  }
  function download(d) {
    if (blocked(d)) return;
    var url = URL.createObjectURL(new Blob([ics(d)], { type: "text/calendar;charset=utf-8" }));
    var a = el("a", { href: url, download: "free-day-" + d.id + ".ics" });
    document.body.append(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    calendarAction(d, "ics");
    say(t("Calendar file downloaded for {m}, {d}. Open it to add the day.", { m: museums[d.museum].name, d: fmt(d.date, { month: "long", day: "numeric" }) }));
  }

  /* ---------- One free day ---------- */
  var NEED = { required: "Booking required", recommended: "Booking recommended", optional: "Book online or at the desk", check: "Booking rule not stated clearly", none: "No booking needed" };
  function entry(d) {
    var m = museums[d.museum], st = recState(d, now), page = guidePage(m), actions = el("p", { class: "actions" });
    if (st === "current") {
      var add = el("button", { type: "button", class: "btn", text: t("Add to calendar") });
      add.append(el("span", { class: "sr", text: ": " + m.name + ", " + fmt(d.date, { month: "long", day: "numeric" }) }));
      // A double-click is one intention: only its first click counts.
      add.addEventListener("click", function (e) { if (e.detail < 2) download(d); });
      var g = el("a", { href: googleUrl(d), target: "_blank", rel: "noopener", text: "Google Calendar" });
      g.append(el("span", { class: "sr", text: ": " + t("{m}, opens in a new tab", { m: m.name }) }));
      g.addEventListener("click", function (e) {
        if (e.detail > 1 || blocked(d)) { e.preventDefault(); return; }
        calendarAction(d, "google");
      });
      actions.append(add, g);
      if (m.book && m.booking_need !== "check") actions.append(outLink(t("Reserve"), m.book, "click_reservation", m, d.date, "calendar"));
    }
    actions.append(outLink(t(st === "current" ? "Museum page" : "Confirm on the museum's page"), sourceOf(d), "click_official_source", m, d.date, "calendar"));
    var badge = st === "overdue" ? el("p", { class: "flag overdue", text: t("Needs a recheck. Calendar export is paused until we reread the museum's page.") })
      : st === "cancelled" ? el("p", { class: "flag cancelled", text: t("Cancelled by the museum. Do not plan a visit for this date.") }) : null;
    var more = null;
    if (!fixed) {
      more = el("details", { class: "bring" }, el("summary", { text: t("What to bring and know") }), rules(m));
      more.addEventListener("toggle", function () { if (more.open) track("view_museum", { museum_id: m.id, museum_status: m.status, surface: "calendar" }); });
    }
    return el("li", { class: "entry " + st, "data-museum": m.id, "data-id": d.id, "data-state": st },
      fixed ? el("h4", { class: "hours", text: hours(d) }) : el("h4", {}, page ? el("a", { href: page, text: m.name }) : document.createTextNode(m.name), original(m)),
      badge,
      fixed ? null : el("p", { class: "hours", text: hours(d) }),
      el("ul", { class: "facts" },
        el("li", { class: m.who === "everyone" ? "open-to-all" : "residents", text: who(m) }),
        el("li", { text: t(NEED[m.booking_need]) })),
      d.note ? el("p", { class: "note", text: note(d) }) : null,
      more, actions,
      el("p", { class: "checked" + (st === "overdue" ? " overdue" : ""), text: t("Source: {site}, read {d}", { site: OTHER ? "\u2068" + host(sourceOf(d)) + "\u2069" : host(sourceOf(d)), d: fmt(d.checked, { month: "short", day: "numeric", year: "numeric" }) }) +
        (d.basis === "recurring_rule" ? " " + t("(weekly rule)") : "") + STOP +
        t(st === "current" ? "Next check by {d}." : "Recheck was due {d}.", { d: fmt(d.recheck, SHORT) }) }));
  }
  function rules(m) {
    return el("dl", {}, el("dt", { text: t("Who gets in free") }), el("dd", { text: who(m) + STOP.trim() }), el("dt", { text: t("Proof") }), el("dd", { text: m.proof }),
      el("dt", { text: t("Booking") }), el("dd", { text: m.booking }), el("dt", { text: t("Good to know") }), el("dd", { text: m.catch }));
  }

  /* ---------- State: from the filter form, or fixed on a museum page ---------- */
  var fixed = document.body.dataset.museum || "", form = $("#filters"), more = $("#more"), countBox = $("#count");
  var PAGE = 12, shown = PAGE, month = "", KEY = "cfd_filters";
  if (form) DATA.museums.filter(function (m) { return m.status === "dated"; }).forEach(function (m) {
    $("#museum-options").append(el("label", { class: "check" }, el("input", { type: "checkbox", name: "museum", value: m.id }), el("span", { text: m.name })));
  });
  function state() {
    if (fixed) return { from: "", to: "", day: "any", who: "resident", late: false, museums: [fixed] };
    return {
      from: isDate(form.from.value) ? form.from.value : "", to: isDate(form.to.value) ? form.to.value : "",
      day: form.day.value, who: form.who.value, late: form.late.checked,
      museums: Array.from(form.querySelectorAll("[name=museum]:checked"), function (i) { return i.value; })
    };
  }
  function matches(s) {
    return upcoming.filter(function (d) {
      return (!s.from || d.date >= s.from) && (!s.to || d.date <= s.to) &&
        (s.day === "any" || (s.day === "weekend") === isWeekend(d.date)) &&
        (s.who === "resident" || museums[d.museum].who === "everyone") &&
        (!s.late || d.end > "18:00") &&
        (!s.museums.length || s.museums.indexOf(d.museum) >= 0);
    });
  }
  function anyDate(s) { return Object.assign({}, s, { from: "", to: "" }); }
  function byDate(found) {
    var out = [];
    found.forEach(function (d) {
      var last = out[out.length - 1];
      if (last && last.date === d.date) last.items.push(d); else out.push({ date: d.date, items: [d] });
    });
    return out;
  }

  function render() {
    var s = state(), found = matches(s), groups = byDate(found);
    list.replaceChildren();
    groups.slice(0, shown).forEach(function (g) {
      var ul = el("ul", { class: "entries" });
      g.items.forEach(function (d) { ul.append(entry(d)); });
      list.append(el("li", { class: "day" + (isWeekend(g.date) ? " weekend" : "") },
        el("h3", { class: "date" },
          el("span", { class: "dow", text: g.date === today ? t("Today, {d}", { d: fmt(g.date, { weekday: "short" }) }) : fmt(g.date, { weekday: "long" }) }),
          el("span", { class: "num", text: num(+g.date.slice(8)) }),
          el("span", { class: "mon", text: fmt(g.date, { month: "long", year: "numeric" }) })), ul));
    });
    more.hidden = groups.length <= shown;
    var many = { n: num(found.length), days: num(groups.length) };
    countBox.textContent = found.length === 0 ? t(fixed ? "No upcoming free days listed" : "No free days match")
      : fixed ? t(groups.length === 1 ? "{days} free date" : "{days} free dates", many)
      : t(found.length === 1 ? "{n} museum listing on {days} date" : groups.length === 1 ? "{n} museum listings on {days} date" : "{n} museum listings on {days} dates", many);
    freshness(found);
    if (form) { drawEmpty(s, found); showActive(s); drawMonth(s); }
    structured(found);
    return found.length;
  }
  function drawEmpty(s, found) {
    $("#empty").hidden = found.length > 0;
    if (found.length) return;
    $("#empty-reason").textContent = s.from && s.to && s.from > s.to ? t("The start date is after the end date. Swap them, or clear the filters.")
      : s.who === "everyone" ? t("Most Chicago free days are for Illinois residents only. Two places on this page are free for everyone, every open day.")
      : t("Try a wider date range, include weekdays, or choose more museums.");
    var next = matches(anyDate(s)).find(function (d) { return d.date >= (s.from || today) && recState(d, now) !== "cancelled"; });
    var btn = $("#empty-next");
    btn.hidden = !next || !(s.from || s.to);
    if (next) { btn.textContent = t("Next match: {d}, {m}", { d: fmt(next.date, { weekday: "short", month: "short", day: "numeric" }), m: museums[next.museum].name }); btn.dataset.date = next.date; }
  }

  /* Freshness summary for what is on screen */
  function freshness(found) {
    var over = found.filter(function (d) { return recState(d, now) === "overdue"; }).length;
    var canc = found.filter(function (d) { return recState(d, now) === "cancelled"; }).length;
    var box = $("#stale");
    box.hidden = over === 0 && canc === 0;
    box.textContent = over && over === found.length - canc ? t("Every date shown is past its recheck deadline. Calendar buttons are paused until we reread the museums' pages. Use each museum's page to confirm.")
      : (over ? t(over === 1 ? "{n} listing is past the recheck deadline. Their calendar buttons are paused until we reread the museum's page."
          : "{n} listings are past the recheck deadline. Their calendar buttons are paused until we reread the museum's page.", { n: num(over) }) + " " : "") +
        (canc ? t(canc === 1 ? "{n} listing was cancelled by the museum." : "{n} listings were cancelled by the museum.", { n: num(canc) }) : "");
    var oldCopy = $("#old-copy"), age = DATA.built ? daysBetween(DATA.built, today) : 0;
    oldCopy.hidden = !(clockBehind() || age > 10);
    $("#old-copy-text").textContent = clockBehind() ? t("Your device's clock shows {a}, which is before this list was last checked. We are using {b} instead.",
        { a: fmt(deviceNow().date, { month: "long", day: "numeric", year: "numeric" }), b: fmt(DATA.built, { month: "long", day: "numeric", year: "numeric" }) })
      : t("No museum page has been reread in the {n} days since this copy was made. Reload to look for a newer one.", { n: num(age) });
  }

  /* Structured data: rebuilt from the same records at every render, so it cannot disagree with the page.
     Only current records in the next 60 days are described. Ended, overdue and cancelled ones are left out. */
  function offset(iso, time) {
    var guess = new Date(iso + "T" + time + ":00Z");
    var tz = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", timeZoneName: "longOffset" }).formatToParts(new Date(guess.getTime() + 6 * 36e5));
    return tz.find(function (p) { return p.type === "timeZoneName"; }).value.replace("GMT", "");
  }
  function structured(found) {
    var node = $("#structured") || document.head.appendChild(el("script", { type: "application/ld+json", id: "structured" }));
    var items = found.filter(function (d) { return recState(d, now) === "current" && daysBetween(today, d.date) <= 60; }).map(function (d, i) {
      var m = museums[d.museum], ev = { "@type": "Event", "@id": "#" + d.id, name: t(m.who === "everyone" ? "Free day at {m}" : "Free day at {m} for Illinois residents", { m: m.name }),
        startDate: d.start ? d.date + "T" + d.start + ":00" + offset(d.date, d.start) : d.date,
        eventStatus: "https://schema.org/EventScheduled", eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
        location: { "@type": "Place", name: m.name_en || m.name, address: { "@type": "PostalAddress", addressLocality: "Chicago", addressRegion: "IL", addressCountry: "US" } },
        organizer: { "@type": "Organization", name: m.name_en || m.name, url: sourceOf(d) }, url: sourceOf(d),
        description: who(m) + STOP + t(NEED[m.booking_need]) + STOP + t("Read on the museum's page {d}.", { d: d.checked }) };
      if (d.end && d.start) ev.endDate = d.date + "T" + d.end + ":00" + offset(d.date, d.end);
      if (m.who === "everyone") ev.isAccessibleForFree = true;
      else ev.offers = { "@type": "Offer", price: "0", priceCurrency: "USD", eligibleRegion: { "@type": "State", name: "Illinois" }, url: m.book || sourceOf(d) };
      return { "@type": "ListItem", position: i + 1, item: ev };
    });
    node.textContent = JSON.stringify({ "@context": "https://schema.org", "@type": "ItemList", name: document.title, numberOfItems: items.length, itemListElement: items });
  }

  /* ---------- Calendar exposure: the denominator of the primary rate ----------
     Fired once per page load, by whichever comes first:
       seen              the results heading entered the top three-quarters of the screen
       scrolled_past     a fast scroll jumped over it (checked when scrolling stops)
       implied_by_action a calendar action happened with no exposure yet (reported separately) */
  var seen = false, title = $("#results-title");
  function ensureExposure(method) {
    if (seen) return;
    seen = true; track("view_calendar", { result_count: matches(state()).length, exposure_method: method, surface: fixed ? "museum_page" : "home" });
  }

  /* ---------- The clock moves while the page is open ---------- */
  function tick() {
    var next = readClock(), behind = clockBehind();
    if (next === signature && behind === tick.behind) return false;
    var focused = document.activeElement, inside = list.contains(focused) && focused.closest(".entry"), id = inside && inside.dataset.id;
    signature = next; tick.behind = behind;
    drawAll();
    if (id) { var back = $('[data-id="' + id + '"] button, [data-id="' + id + '"] .actions a'); (back || title).focus({ preventScroll: true }); }
    say(t("The list was updated for {d}.", { d: fmt(today, LONG) }));
    return true;
  }
  tick.behind = clockBehind();
  setInterval(tick, 30000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) tick(); });
  window.addEventListener("pageshow", function (e) { if (e.persisted) tick(); });
  window.addEventListener("focus", tick);

  more.addEventListener("click", function () {
    var firstNew = shown;
    shown += PAGE; render();
    var target = list.children[firstNew] && $("button, a", list.children[firstNew]);
    if (target) target.focus();
  });
  $("#reload").addEventListener("click", function () { location.reload(); });

  var drawAll = render;
  if (form) initHome();
  else if (museums[fixed]) track("view_museum", { museum_id: fixed, museum_status: museums[fixed].status, surface: "museum_page" });
  $("#share").addEventListener("click", share);
  drawAll();

  if (matches(state()).length || !fixed) {
    var io = new IntersectionObserver(function (entries) {
      if (entries.some(function (e) { return e.isIntersecting; })) { ensureExposure("seen"); io.disconnect(); }
    }, { rootMargin: "0px 0px -25% 0px" });
    io.observe(title);
    var scrollTimer;
    window.addEventListener("scroll", function () {
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(function () { if (!seen && title.getBoundingClientRect().top < 0) { ensureExposure("scrolled_past"); io.disconnect(); } }, 150);
    }, { passive: true });
  }

  /* Sharing: a link that keeps the filters and drops test settings */
  function share() {
    var qs = form ? filterUrl(state()).toString() : "";
    var url = location.href.split(/[?#]/)[0] + (qs ? "?" + qs : "") + (form ? "#calendar" : ""), scope = fixed ? "museum" : qs ? "filtered" : "whole_guide";
    if (navigator.share) {
      navigator.share({ title: document.title, url: url }).then(function () { track("share_guide", { share_method: "device_share", share_scope: scope }); }, function () { /* closed without sharing */ });
    } else {
      (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () {
        track("share_guide", { share_method: "copy_link", share_scope: scope }); say(t(qs ? "Link copied. It keeps your filters." : "Link copied."));
      }, function () { say(t("Copying is blocked here. Copy the address from your browser instead.")); });
    }
  }
  function filterUrl(s) {
    var p = new URLSearchParams();
    if (s.from) p.set("from", s.from);
    if (s.to) p.set("to", s.to);
    if (s.day !== "any") p.set("day", s.day);
    if (s.who !== "resident") p.set("who", s.who);
    if (s.late) p.set("late", "1");
    if (s.museums.length) p.set("museum", s.museums.join(","));
    return p;
  }

  window.cfdTest = { ics: ics, matches: matches, state: state, recState: recState, exportable: exportable, googleUrl: googleUrl, tick: tick, download: download,
    get now() { return now; }, get today() { return today; } };

  /* ================= Home page only ================= */
  /* The month grid leaves out weeks that are over. Near the end of a month it runs on into the next one. */
  function nextMonth(ym, n) { var d = utc(ym + "-15"); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); }
  function drawMonth(s) {
    var base = matches(anyDate(s)), thisMonth = today.slice(0, 7), first = month || (s.from || (base[0] ? base[0].date : today)).slice(0, 7);
    var lastMonth = DAYS.reduce(function (a, d) { return d.date > a ? d.date : a; }, today).slice(0, 7);
    if (first < thisMonth) first = thisMonth;
    if (first > lastMonth) first = lastMonth;
    var from = first === thisMonth ? today : first + "-01", day = plus(from, -weekday(from)), start = day, last = first;
    var weeks = Math.ceil((daysBetween(day, nextMonth(first, 1) + "-01")) / 7);
    if (weeks < 3 && first < lastMonth) { last = nextMonth(first, 1); weeks = Math.ceil(daysBetween(day, nextMonth(last, 1) + "-01") / 7); }
    var grid = $("#month-grid"), groups = {};
    byDate(base.filter(function (d) { return recState(d, now) !== "cancelled"; })).forEach(function (g) { groups[g.date] = g.items; });
    var name = fmt(first + "-01", { month: "long", year: "numeric" });
    $("#month-title").textContent = last === first ? name : t("{a} and {b}", { a: fmt(first + "-01", first.slice(0, 4) === last.slice(0, 4) ? { month: "long" } : { month: "long", year: "numeric" }), b: fmt(last + "-01", { month: "long", year: "numeric" }) });
    $("#prev-month").disabled = first <= thisMonth; $("#next-month").disabled = last >= lastMonth;
    $("#month").dataset.first = first; $("#month").dataset.last = last;
    grid.replaceChildren();
    for (var w = 0; w < weeks; w++) {
      var row = el("tr");
      for (var i = 0; i < 7; i++, day = plus(day, 1)) {
        var td = el("td", { class: (i % 6 === 0 ? "we " : "") + (day === today ? "today" : "") });
        if (day.slice(0, 7) < first || day.slice(0, 7) > last) { td.className = "out"; row.append(td); continue; }
        var items = groups[day], named = day.slice(8) === "01" || day === start, mon = named ? fmt(day, { month: "short" }) : "",
            label = I18N.dayFirst ? num(+day.slice(8)) + (named ? " " + mon : "") : (named ? mon + (OTHER ? "" : " ") : "") + num(+day.slice(8)) + (named && I18N.dayWord || "");
        var dayNo = el("span", { class: "d", text: label });
        if (!items) td.append(dayNo);
        else {
          var on = s.from === day && s.to === day, names = items.map(function (d) { return museums[d.museum].name; });
          var b = el("button", { type: "button", "data-date": day, "aria-pressed": String(on) }, dayNo,
            el("span", { class: "sr", text: " " + (OTHER ? fmt(day, { weekday: "long" }) + I18N.comma + fmt(day, { month: "long" }) : fmt(day, { weekday: "long", month: "long" })) + STOP + t("Free: {x}", { x: names.join(t(", ")) }) }),
            el("span", { class: "names", "aria-hidden": "true" }), el("span", { class: "n", "aria-hidden": "true", text: num(items.length) }));
          items.forEach(function (d) { $(".names", b).append(el("span", { class: museums[d.museum].who === "everyone" ? "all" : "", text: museums[d.museum].short || museums[d.museum].name })); });
          td.append(b);
        }
        row.append(td);
      }
      grid.append(row);
    }
  }

  /* Active filters: visible even when the panel is folded; each one is a remove button */
  function showActive(s) {
    var chips = [], box = $("#active-list");
    if (s.who === "everyone") chips.push([t("Visitors from outside Illinois"), "residency", function () { form.who.value = "resident"; }]);
    if (s.day !== "any") chips.push([t(s.day === "weekend" ? "Weekends" : "Weekdays"), "day_type", function () { form.day.value = "any"; }]);
    if (s.late) chips.push([t("Open after 6 p.m."), "evening", function () { form.late.checked = false; }]);
    if (s.from && s.from === s.to) chips.push([fmt(s.from, { weekday: "short", month: "short", day: "numeric" }), "date_from", function () { form.from.value = form.to.value = ""; }]);
    else {
      if (s.from) chips.push([t("From {d}", { d: fmt(s.from, SHORT) }), "date_from", function () { form.from.value = ""; }]);
      if (s.to) chips.push([t("To {d}", { d: fmt(s.to, SHORT) }), "date_to", function () { form.to.value = ""; }]);
    }
    s.museums.forEach(function (id) { chips.push([museums[id].name, "museum", function () { $('[name=museum][value="' + id + '"]', form).checked = false; }]); });
    box.replaceChildren.apply(box, chips.map(function (c, i) {
      var b = el("button", { type: "button", "aria-label": t("Remove filter: {x}", { x: c[0] }), text: c[0] });
      b.addEventListener("click", function () {
        c[2](); applied(c[1], "removed");
        var left = box.querySelectorAll("button"); (left[Math.min(i, left.length - 1)] || title).focus({ preventScroll: true });
      });
      return el("li", {}, b);
    }));
    $("#active").hidden = chips.length === 0;
    $("#filter-count").textContent = chips.length ? " " + t("({n} on)", { n: num(chips.length) }) : "";
  }

  function saveUrl(s) {
    var p = filterUrl(s);
    ["today", "now", "debug"].forEach(function (k) { if (params.get(k)) p.set(k, params.get(k)); });
    var qs = p.toString();
    try { history.replaceState(null, "", location.pathname + (qs ? "?" + qs : "") + location.hash); } catch (e) { /* some browsers block this for local files */ }
  }

  /* Saved filters: off unless the visitor ticks the box. Kept in this browser only. Dates are never saved. */
  function savedFilters() { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } }
  function remember() {
    if (!form.remember.checked) return;
    var s = state();
    try { localStorage.setItem(KEY, JSON.stringify({ day: s.day, who: s.who, late: s.late, museums: s.museums })); }
    catch (e) { form.remember.checked = false; say(t("This browser does not allow saving, so your filters will not be remembered.")); }
  }
  function forget() { try { localStorage.removeItem(KEY); } catch (e) { /* nothing was saved */ } form.remember.checked = false; $("#saved").hidden = true; }

  /* Every filter change ends here: redraw, address, saved copy, one event */
  function applied(type, value) {
    shown = PAGE; month = "";
    var n = render(); saveUrl(state()); remember();
    track("apply_filter", { filter_type: type, filter_value: value, result_count: n });
    return n;
  }
  /* A shortcut (day tile, museum, weekend) replaces the filters; changes.keep only replaces the dates. */
  function pick(changes, type, value) {
    if (!changes.keep) { var saving = form.remember.checked; form.reset(); form.remember.checked = saving; }
    form.from.value = changes.from || ""; form.to.value = changes.to || "";
    if (changes.day) form.day.value = changes.day;
    if (changes.museum) $('[name=museum][value="' + changes.museum + '"]', form).checked = true;
    applied(type, value);
    $(changes.from ? "#results" : "#calendar").scrollIntoView();
    title.focus({ preventScroll: true });
  }

  function drawWeek() {
    var week = $("#week"); week.replaceChildren();
    [0, 1, 2, 3, 4, 5, 6].forEach(function (i) {
      var date = plus(today, i);
      var names = upcoming.filter(function (d) { return d.date === date && recState(d, now) !== "cancelled"; })
        .map(function (d) { return museums[d.museum].name + (recState(d, now) === "overdue" ? " " + t("(needs recheck)") : ""); });
      var head = [el("span", { class: "dow", text: date === today ? t("Today") : fmt(date, { weekday: "short" }) }),
                  el("span", { class: "num", text: num(+date.slice(8)) }), el("span", { class: "mon", text: fmt(date, { month: "short" }) })];
      var li = el("li", { class: "tile" + (names.length ? "" : " none") }), into = li;
      if (names.length) {
        into = el("button", { type: "button" }); li.append(into);
        into.addEventListener("click", function () { pick({ from: date, to: date }, "week_tile", date); });
      }
      head.forEach(function (h) { into.append(h); });
      into.append(el("span", { class: "who", text: names.length ? names.join(t(", ")) : t("None confirmed") }));
      week.append(li);
    });
  }

  function drawWeekend() {
    var groups = byDate(upcoming.filter(function (d) { return isWeekend(d.date) && recState(d, now) === "current"; })), box = $("#weekend");
    box.hidden = !groups.length;
    if (!groups.length) return;
    var g = groups[0], d = g.items[0], m = museums[d.museum], sat = plus(today, (6 - weekday(today) + 7) % 7);
    var thisWeekend = g.date <= (weekday(today) === 0 ? today : plus(sat, 1));
    $("#weekend-label").textContent = t(thisWeekend ? "Free this weekend" : "Next free weekend day");
    var b = el("button", { type: "button" }, el("span", { class: "dow", text: fmt(g.date, { weekday: "long" }) }), el("span", { class: "num", text: num(+g.date.slice(8)) }),
      el("span", { class: "mon", text: fmt(g.date, { month: "long" }) }),
      el("span", { class: "who" }, el("strong", { text: g.items.map(function (x) { return museums[x.museum].name; }).join(t(" and ")) }),
        g.items.length === 1 ? el("span", { text: hours(d).replace(/[.۔。]$/, "") + STOP + who(m) + STOP.trim() }) : null));
    b.addEventListener("click", function () { pick({ from: g.date, to: g.date }, "weekend_sheet", g.date); });
    $("#weekend-sheet").replaceChildren(b);
    $("#weekend-next").replaceChildren.apply($("#weekend-next"), groups.slice(1, 4).map(function (x) {
      var a = el("button", { type: "button", class: "link", text: fmt(x.date, { weekday: "short", month: "short", day: "numeric" }) });
      a.addEventListener("click", function () { pick({ from: x.date, to: x.date }, "weekend_sheet", x.date); });
      return el("li", {}, a, el("span", { text: x.items.map(function (y) { return museums[y.museum].name; }).join(t(", ")) }));
    }));
  }

  function drawMuseums() {
    ["dated", "always_free", "held"].forEach(function (status) {
      var ul = $("#museums-" + status); ul.replaceChildren();
      DATA.museums.filter(function (m) { return m.status === status; }).forEach(function (m) {
        var next = upcoming.find(function (d) { return d.museum === m.id && recState(d, now) !== "cancelled"; }), page = guidePage(m);
        var det = el("details", {}, el("summary", { text: t("Residency, booking and catches") }), rules(m));
        det.addEventListener("toggle", function () { if (det.open) track("view_museum", { museum_id: m.id, museum_status: m.status, surface: "directory" }); });
        var links = el("p", { class: "actions" });
        if (next && status === "dated") {
          var b = el("button", { type: "button", class: "link", text: t("See all dates") });
          b.append(el("span", { class: "sr", text: " " + t("for {m}", { m: m.name }) }));
          b.addEventListener("click", function () { pick({ museum: m.id }, "museum", m.id); });
          links.append(b);
        }
        links.append(outLink(t("Museum page"), m.source, "click_official_source", m, "", "museum_card"));
        ul.append(el("li", { class: "museum", id: "museum-" + m.id },
          el("div", {}, el("h4", {}, page ? el("a", { href: page, text: m.name }) : document.createTextNode(m.name), original(m)), el("p", { class: "area", lang: "en", text: m.area })),
          el("div", {}, status === "dated" ? el("p", { class: "next", text: next ? t("Next: {d}", { d: fmt(next.date, { weekday: "short", month: "short", day: "numeric" }) }) : t("No upcoming dates listed") }) : null,
            el("p", { text: m.summary }), det),
          el("div", {}, links, el("p", { class: "checked", text: t("Read {d}", { d: fmt(m.checked, { month: "short", day: "numeric", year: "numeric" }) }) }))));
      });
    });
  }

  function initHome() {
    form.from.min = form.to.min = today;
    // Small screens start with the filters folded away so dates come first.
    if (window.matchMedia("(max-width: 60rem)").matches) $("#filters details").open = false;

    // Address first, then saved filters, then defaults.
    var asked = ["from", "to", "day", "who", "late", "museum", "when"].some(function (k) { return params.has(k); });
    var saved = savedFilters(), src = asked || !saved ? null : saved, unknown = [];
    if (src) {
      form.day.value = /^(weekend|weekday)$/.test(src.day) ? src.day : "any";
      form.who.value = src.who === "everyone" ? "everyone" : "resident"; form.late.checked = src.late === true;
      (Array.isArray(src.museums) ? src.museums : []).forEach(function (id) { var i = form.querySelector('[name=museum][value="' + CSS.escape(id) + '"]'); if (i) i.checked = true; });
      $("#saved").hidden = false;
    } else if (asked) {
      if (isDate(params.get("from"))) form.from.value = params.get("from"); else if (params.get("from")) unknown.push(t("start date"));
      if (isDate(params.get("to"))) form.to.value = params.get("to"); else if (params.get("to")) unknown.push(t("end date"));
      if (params.get("when") === "weekend") {            // ?when=weekend: Saturday and Sunday of this week, or what is left of them
        var sat = weekday(today) === 0 ? today : plus(today, 6 - weekday(today));
        form.from.value = sat; form.to.value = weekday(sat) === 0 ? sat : plus(sat, 1);
      }
      if (/^(weekend|weekday)$/.test(params.get("day"))) form.day.value = params.get("day");
      if (params.get("who") === "everyone") form.who.value = "everyone";
      form.late.checked = params.get("late") === "1";
      (params.get("museum") || "").split(",").filter(Boolean).forEach(function (id) {
        var i = form.querySelector('[name=museum][value="' + CSS.escape(id) + '"]'); if (i) i.checked = true; else unknown.push(t("museum"));
      });
      if (unknown.length) { $("#bad-link").hidden = false; $("#bad-link").textContent = t("Part of this link was not recognised ({x}), so it was ignored.", { x: unknown.join(t(", ")) }); }
    }
    form.remember.checked = !!saved;

    var timer;
    form.addEventListener("change", function (e) {
      var box = e.target;
      if (box.name === "remember") { if (box.checked) { remember(); if (box.checked) say(t("Saved in this browser only. Dates are not saved.")); } else { forget(); say(t("Saved filters removed.")); } return; }
      var value = box.type === "checkbox" ? (box.name === "museum" ? box.value : "on") + (box.checked ? "" : "_off") : box.value;
      var type = { from: "date_from", to: "date_to", day: "day_type", who: "residency", late: "evening", museum: "museum" }[box.name];
      shown = PAGE; month = "";
      var n = render(); saveUrl(state()); remember();
      clearTimeout(timer);
      // Date fields can change several times while someone types, so wait briefly.
      timer = setTimeout(function () { track("apply_filter", { filter_type: type, filter_value: value || "cleared", result_count: n }); }, box.type === "date" ? 600 : 0);
    });
    form.addEventListener("submit", function (e) { e.preventDefault(); });
    function reset() { var keep = form.remember.checked; form.reset(); form.remember.checked = keep; applied("reset", "all"); }
    $("#clear-filters").addEventListener("click", reset);
    $("#active-clear").addEventListener("click", function () { reset(); title.focus(); });
    $("#empty-reset").addEventListener("click", function () { reset(); title.focus(); });
    $("#empty-next").addEventListener("click", function () { var x = this.dataset.date; pick({ from: x, to: x, keep: true }, "next_match", x); });
    $("#forget").addEventListener("click", function () { forget(); reset(); title.focus(); say(t("Saved filters removed.")); });
    $("#weekend-btn").addEventListener("click", function () { pick({ day: "weekend" }, "day_type", "weekend_shortcut"); });

    function turn(n) { month = nextMonth(n < 0 ? $("#month").dataset.first : $("#month").dataset.last, n); drawMonth(state()); }
    $("#prev-month").addEventListener("click", function () { turn(-1); if (this.disabled) $("#next-month").focus(); });
    $("#next-month").addEventListener("click", function () { turn(1); if (this.disabled) $("#prev-month").focus(); });
    $("#month-grid").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      var x = b.dataset.date, on = b.getAttribute("aria-pressed") === "true";
      form.from.value = form.to.value = on ? "" : x;
      applied("month_day", on ? "removed" : x);
      var again = $('#month-grid [data-date="' + x + '"]'); if (again) again.focus({ preventScroll: true });
    });

    drawAll = function () { form.from.min = form.to.min = today; drawWeek(); drawWeekend(); drawMuseums(); render(); };
    var oldest = DAYS.reduce(function (a, d) { return d.checked < a ? d.checked : a; }, "9999"), newest = DAYS.reduce(function (a, d) { return d.checked > a ? d.checked : a; }, "");
    $("#checked-on").textContent = !newest ? t("not yet") : oldest === newest ? t("on {d}", { d: fmt(newest, { month: "long", day: "numeric", year: "numeric" }) })
      : t("between {a} and {b}", { a: fmt(oldest, { month: "long", day: "numeric" }), b: fmt(newest, { month: "long", day: "numeric", year: "numeric" }) });
  }

  function initCorrections(f) {
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var out = $("#correction-out");
      out.value = t("Correction for Chicago Free Days") + "\n" + t("Museum") + ": " + f.museum.value + "\n" + t("Date affected") + ": " + (f.date.value || t("not given")) +
        "\n" + t("What is wrong") + ": " + f.problem.value + "\n" + t("Museum page that shows it") + ": " + (f.link.value || t("not given"));
      $("#correction-result").hidden = false;
      out.focus(); out.select();
    });
  }
})();
