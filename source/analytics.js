/* Local analytics debugging layer.
   Events go to window.dataLayer and stay in this tab. Nothing is sent anywhere.
   When Tag Manager is approved, it reads the same dataLayer without code changes.
   ?debug=1    show the event panel      ?debug=0    hide it
   ?internal=1 mark this browser as test ?internal=0 clear the mark */
(function () {
  "use strict";
  // Only these parameters may leave the page code. Anything else is dropped.
  var ALLOWED = {
    view_calendar: ["result_count", "exposure_method", "surface"],
    apply_filter: ["filter_type", "filter_value", "result_count"],
    view_museum: ["museum_id", "museum_status", "surface"],
    click_official_source: ["museum_id", "free_date", "link_location"],
    click_reservation: ["museum_id", "free_date", "link_location"],
    add_to_calendar: ["museum_id", "free_date", "days_ahead", "calendar_method"],
    share_guide: ["share_method", "share_scope"]
  };
  var LOOKS_PERSONAL = /@|\d{3}[\s.-]?\d{3}[\s.-]?\d{4}/;

  function store(area, key, value) {
    try {
      if (value === undefined) return window[area].getItem(key);
      if (value === null) window[area].removeItem(key); else window[area].setItem(key, value);
    } catch (e) { /* storage can be blocked; tracking then uses defaults */ }
    return null;
  }
  var q = new URLSearchParams(location.search);
  if (q.get("internal") === "1") store("localStorage", "cfd_internal", "1");
  if (q.get("internal") === "0") store("localStorage", "cfd_internal", null);
  if (q.get("debug") === "1") store("sessionStorage", "cfd_debug", "1");
  if (q.get("debug") === "0") store("sessionStorage", "cfd_debug", null);

  var isLocal = location.protocol === "file:" || /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  function trafficType() {
    return isLocal || store("localStorage", "cfd_internal") === "1" ? "internal" : "visitor";
  }

  // A random id for this browser tab, kept in sessionStorage. It lets local QA and the
  // rate script count unique sessions. It is not a person id, holds no personal data,
  // and the Tag Manager plan does not forward it to GA4 (GA4 uses its own ga_session_id).
  var sid = store("sessionStorage", "cfd_sid");
  if (!sid) { sid = Math.random().toString(36).slice(2, 10); store("sessionStorage", "cfd_sid", sid); }
  // Event counter and "first time in this session" flags survive a page refresh in the same tab.
  var seq = +(store("sessionStorage", "cfd_seq") || 0), firsts = {};
  try { firsts = JSON.parse(store("sessionStorage", "cfd_firsts") || "{}"); } catch (e) { firsts = {}; }
  window.dataLayer = window.dataLayer || [];
  var log = [];
  function track(name, params) {
    var allowed = ALLOWED[name];
    if (!allowed) { console.warn("[analytics] unknown event dropped:", name); return null; }
    var row = { event: name, traffic_type: trafficType(), local_session_id: sid, event_seq: ++seq,
                first_in_session: !firsts[name] };
    firsts[name] = true;
    store("sessionStorage", "cfd_seq", String(seq));
    store("sessionStorage", "cfd_firsts", JSON.stringify(firsts));
    allowed.forEach(function (key) {
      var v = params && params[key];
      if (v === undefined || v === null || v === "") return;
      v = typeof v === "number" ? v : String(v).slice(0, 100);
      if (typeof v === "string" && LOOKS_PERSONAL.test(v)) { console.warn("[analytics] value dropped:", key); return; }
      row[key] = v;
    });
    window.dataLayer.push(row);
    log.push({ at: new Date().toLocaleTimeString("en-US"), row: row });
    draw();
    return row;
  }

  var panel;
  function draw() {
    if (store("sessionStorage", "cfd_debug") !== "1" || !document.body) return;
    if (!panel) {
      panel = document.createElement("section");
      panel.className = "debug";
      panel.setAttribute("aria-label", "Analytics debug panel");
      document.body.appendChild(panel);
    }
    panel.replaceChildren();
    var h = document.createElement("h2");
    h.textContent = "Event log: " + log.length + " (nothing is sent)";
    var list = document.createElement("ol");
    log.slice(-8).reverse().forEach(function (e) {
      var li = document.createElement("li");
      li.textContent = e.at + "  " + JSON.stringify(e.row);
      list.appendChild(li);
    });
    panel.append(h, list);
  }
  window.cfdAnalytics = { track: track, log: log };
  document.addEventListener("DOMContentLoaded", draw);
})();
