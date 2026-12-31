/* Browser tests from Session 02, updated in Session 03: data freshness, export rules, Chicago time, analytics exposure.
   Run from the site folder:  node tests/freshness.test.js [folder for results]
   Needs the same setup as site.test.js (playwright; CHROME_PATH optional).
   All data here is FICTIONAL and generated in this file. No museum site is contacted. */
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const ROOT = path.resolve(__dirname, ".."), OUT = path.resolve(process.argv[2] || path.join(__dirname, "results"));
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const results = [], sessions = {};

const M = (id, extra = {}) => Object.assign({ id, name: "Fictional " + id.toUpperCase(), area: "Test", status: "dated", who: "il_resident",
  summary: "Fictional.", proof: "Test proof.", booking: "Test booking.", booking_need: "required", catch: "Test.",
  source: `https://${id}.example/`, book: `https://${id}.example/book`, checked: "2030-03-01" }, extra);
const D = (id, museum, date, extra = {}) => Object.assign({ id, museum, date, start: "09:00", end: "17:00", basis: "listed_date",
  note: "", checked: "2030-03-01", recheck: "2030-03-05", status: "verified", risk: "medium" }, extra);
function fixture(days, museums) {
  return "// FICTIONAL TEST DATA\nwindow.CFD_DATA = " + JSON.stringify({ fixture: true, museums: museums || [M("fa"), M("fb", { booking_need: "recommended" }), M("fc", { booking_need: "check", who: "everyone" })], days }) + ";";
}
const BASE_DAYS = [
  D("fa-0310", "fa", "2030-03-10"),                                          // DST start day in Chicago
  D("fb-0310", "fb", "2030-03-10", { start: "", end: "" }),                  // missing hours
  D("fa-0320", "fa", "2030-03-20", { recheck: "2030-03-13" }),               // later deadline (partial refresh)
  D("fc-0311", "fc", "2030-03-11", { status: "cancelled" }),                 // cancelled
  D("fa-0302", "fa", "2030-03-02"),                                          // past by the test dates
];

(async () => {
  const server = http.createServer((req, res) => {
    const file = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "text/plain" });
    fs.createReadStream(file).pipe(res);
  }).listen(0, "127.0.0.1");
  await new Promise(r => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});

  async function open(url, { days = BASE_DAYS, museums, mobile = false, tz = "America/Chicago", clock, host } = {}) {
    const ctx = await browser.newContext({ acceptDownloads: true, timezoneId: tz,
      viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, hasTouch: mobile, isMobile: mobile });
    const page = await ctx.newPage();
    page.problems = []; page.external = [];
    page.on("pageerror", e => page.problems.push(e.message));
    page.on("console", m => { if (m.type() === "error") page.problems.push(m.text()); });
    await ctx.route("**/data/free-days.js*", r => r.fulfill({ contentType: "text/javascript", body: fixture(days, museums) }));
    if (host) {  // serve the site from a non-local host name, so traffic is treated as a real visitor
      await ctx.route(`https://${host}/**`, r => {
        const f = path.join(ROOT, new URL(r.request().url()).pathname);
        if (r.request().url().includes("/data/free-days.js")) return r.fulfill({ contentType: "text/javascript", body: fixture(days, museums) });
        return fs.existsSync(f) && fs.statSync(f).isFile() ? r.fulfill({ path: f, contentType: TYPES[path.extname(f)] }) : r.fulfill({ status: 404 });
      });
    }
    await ctx.route(new RegExp(`^https?://(?!127\\.0\\.0\\.1${host ? "|" + host.replace(/\./g, "\\.") : ""})`), r => { page.external.push(r.request().url()); return r.fulfill({ body: "stub" }); });
    if (clock) await page.clock.install({ time: new Date(clock) });
    await page.goto(host ? `https://${host}/${url}` : base + url);
    return page;
  }
  const events = p => p.evaluate(() => window.dataLayer);
  const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
  const ok = (v, m) => { if (!v) throw new Error(m); };
  const stateOf = (p, id) => p.evaluate(i => cfdTest.recState(CFD_DATA.days.find(d => d.id === i)), id);
  const entry = (p, id) => p.locator(`.entry[data-museum="${id.split("-")[0]}"]`);
  async function test(id, name, expected, fn) {
    let status = "PASS", actual;
    try { actual = await fn() || "As expected"; } catch (e) { status = "FAIL"; actual = e.message.split("\n")[0]; }
    for (const c of browser.contexts()) await c.close();
    results.push({ id, name, expected, actual, status });
    console.log(status, id, name, "|", actual);
  }

  // ---------- Freshness and export rules ----------
  await test("F01", "Before the recheck deadline", "Record current; calendar file and Google link offered", async () => {
    const p = await open("index.html?now=2030-03-04T10:00");
    eq(await stateOf(p, "fa-0310"), "current");
    ok(await p.locator('.entry[data-state="current"] button:has-text("Add to calendar")').count() >= 1, "no calendar button");
    ok(!(await p.locator("#stale").textContent()).includes("recheck"), "overdue warning shown too early"); eq(p.problems, []);
    return "current, buttons shown, no warning";
  });
  await test("F02", "On the deadline day", "Still current on recheck_by itself", async () => {
    const p = await open("index.html?now=2030-03-05T23:59");
    eq(await stateOf(p, "fa-0310"), "current"); ok(!(await p.locator("#stale").textContent()).includes("recheck"), "overdue warning on deadline day");
  });
  await test("F03", "Day after the deadline", "Overdue: no calendar file, no Google link, museum link kept, warning shown", async () => {
    const p = await open("index.html?now=2030-03-06T00:00");
    eq(await stateOf(p, "fa-0310"), "overdue");
    const row = p.locator('.entry[data-state="overdue"]').first();
    eq(await row.locator('button:has-text("Add to calendar")').count(), 0);
    eq(await row.locator('a:has-text("Google Calendar")').count(), 0);
    ok(await row.locator('a:has-text("Confirm on the museum")').count() === 1, "museum link missing");
    ok(await row.locator(".flag.overdue").isVisible(), "no overdue badge");
    ok(await p.locator("#stale").isVisible(), "no banner");
    return await p.locator("#stale").textContent();
  });
  await test("F04", "Partial source refresh", "Only the records past their own deadline lose export", async () => {
    const p = await open("index.html?now=2030-03-07T09:00");
    eq([await stateOf(p, "fa-0310"), await stateOf(p, "fb-0310"), await stateOf(p, "fa-0320")], ["overdue", "overdue", "current"]);
    const text = await p.locator("#stale").textContent();
    ok(/^2 listings are past/.test(text), "banner count wrong: " + text);
    ok(await p.locator('.entry[data-state="current"] button:has-text("Add to calendar")').count() === 1, "current record lost its button");
    return text.trim();
  });
  await test("F05", "All records overdue", "Banner says every date is overdue; no calendar buttons anywhere", async () => {
    const p = await open("index.html?now=2030-03-14T09:00");
    eq(await p.locator('button:has-text("Add to calendar")').count(), 0);
    const text = await p.locator("#stale").textContent(); ok(text.startsWith("Every date shown"), text);
    return text.slice(0, 60) + "...";
  });
  await test("F06", "Empty calendar", "No records at all: empty state, no errors, strip says none confirmed", async () => {
    const p = await open("index.html?now=2030-03-04T10:00", { days: [] });
    eq(p.problems, []); ok(await p.locator("#empty").isVisible(), "no empty state");
    eq(await p.locator("#count").textContent(), "No free days match");
    eq(await p.locator("#week .tile.none").count(), 7); ok(await p.locator("#stale").isHidden(), "banner on empty");
    eq(await p.locator("#checked-on").textContent(), "not yet");
  });
  await test("F07", "Cancelled event", "Shown with a cancelled badge, never exportable, left out of the seven-day strip", async () => {
    const p = await open("index.html?now=2030-03-08T10:00");
    eq(await stateOf(p, "fc-0311"), "cancelled");
    const row = p.locator('.entry[data-state="cancelled"]');
    eq(await row.count(), 1); eq(await row.locator("button").count(), 0);
    ok((await row.locator(".flag").textContent()).startsWith("Cancelled"), "no badge");
    const strip = await p.locator("#week").textContent(); ok(!strip.includes("Fictional FC"), "cancelled shown in strip");
    ok(await p.evaluate(() => cfdTest.exportable(CFD_DATA.days.find(d => d.id === "fc-0311"))) === false, "exportable");
  });
  await test("F08", "Past event", "A date before today is not listed and not exportable", async () => {
    const p = await open("index.html?now=2030-03-04T10:00");
    eq(await stateOf(p, "fa-0302"), "ended");
    ok(!(await p.evaluate(() => cfdTest.matches(cfdTest.state()).map(d => d.id))).includes("fa-0302"), "past date listed");
  });
  await test("F09", "Same-day event before and after it ends", "Listed and exportable at 16:59; gone at 17:00", async () => {
    let p = await open("index.html?now=2030-03-10T16:59&museum=fa");
    eq(await stateOf(p, "fa-0310"), "overdue"); // deadline 03-05 has passed by 03-10: export paused anyway
    p = await open("index.html?now=2030-03-10T16:59", { days: [D("fa-0310", "fa", "2030-03-10", { recheck: "2030-03-10" })] });
    eq(await stateOf(p, "fa-0310"), "current"); ok(await p.locator('button:has-text("Add to calendar")').count() === 1, "button missing at 16:59");
    p = await open("index.html?now=2030-03-10T17:00", { days: [D("fa-0310", "fa", "2030-03-10", { recheck: "2030-03-10" })] });
    eq(await stateOf(p, "fa-0310"), "ended"); eq(await p.locator(".entry").count(), 0);
    return "16:59 current with button; 17:00 ended and hidden";
  });
  await test("F10", "Page left open past the end time", "Clicking Add to calendar after 17:00 exports nothing and explains why", async () => {
    const days = [D("fa-0310", "fa", "2030-03-10", { recheck: "2030-03-10" })];
    const p = await open("index.html", { days, clock: "2030-03-10T16:58:00-05:00" });
    ok(await p.locator('button:has-text("Add to calendar")').count() === 1, "button missing at 16:58");
    let downloaded = false; p.on("download", () => { downloaded = true; });
    // The click guard, before the page's own timer has noticed: call the button's action at 17:01.
    await p.clock.setFixedTime(new Date("2030-03-10T17:01:00-05:00"));
    await p.evaluate(() => document.querySelector(".entry .btn").click()); await p.waitForTimeout(300);
    ok(!downloaded, "file downloaded after the event ended");
    const msg = await p.locator("#status").textContent(); ok(msg.includes("has ended"), msg);
    eq(await p.locator(".entry").count(), 0);
    eq((await events(p)).filter(e => e.event === "add_to_calendar").length, 0);
    return msg;
  });
  await test("F11", "Missing hours", "Hours not confirmed text; calendar file is all-day", async () => {
    const p = await open("index.html?now=2030-03-04T10:00");
    const row = p.locator(".entry", { hasText: "Fictional FB" }).first();
    ok((await row.locator(".hours").textContent()).startsWith("Hours not confirmed"), "hours text");
    const ics = await p.evaluate(() => cfdTest.ics(CFD_DATA.days.find(d => d.id === "fb-0310")));
    ok(ics.includes("DTSTART;VALUE=DATE:20300310") && ics.includes("DTEND;VALUE=DATE:20300311"), "not all-day");
  });
  await test("F12", "Changed reservation requirement", "Label and Reserve link follow the museum's current booking rule", async () => {
    const before = await open("index.html?now=2030-03-04T10:00", { museums: [M("fa", { booking_need: "required" }), M("fb"), M("fc")] });
    const a = await before.locator(".entry", { hasText: "Fictional FA" }).first().locator(".facts").textContent();
    const after = await open("index.html?now=2030-03-04T10:00", { museums: [M("fa", { booking_need: "recommended" }), M("fb"), M("fc")] });
    const b = await after.locator(".entry", { hasText: "Fictional FA" }).first().locator(".facts").textContent();
    const check = await open("index.html?now=2030-03-04T10:00", { museums: [M("fa", { booking_need: "check" }), M("fb"), M("fc")] });
    const reserve = await check.locator(".entry", { hasText: "Fictional FA" }).first().locator('a:has-text("Reserve")').count();
    ok(a.includes("Booking required") && b.includes("Booking recommended") && reserve === 0, `${a} | ${b} | reserve=${reserve}`);
    return "required -> recommended label changes; 'check' hides the Reserve link";
  });
  await test("F13", "Seven-day strip follows the same rules", "Overdue tiles say needs recheck; cancelled and ended items are left out", async () => {
    const p = await open("index.html?now=2030-03-06T10:00");
    const t = await p.locator("#week").textContent();
    ok(t.includes("Fictional FA (needs recheck)"), "no recheck marker: " + t); ok(!t.includes("Fictional FC"), "cancelled shown");
    await p.locator("#week button").first().click();
    eq(await p.locator('.entry button:has-text("Add to calendar")').count(), 0);
    return "tile marked; filtered list has no export for overdue rows";
  });

  // ---------- Chicago time and daylight saving ----------
  await test("T01", "Chicago date near midnight, browser in Tokyo", "Date follows Chicago, not the browser's time zone", async () => {
    const p = await open("index.html", { tz: "Asia/Tokyo", clock: "2030-03-10T05:30:00Z", days: [] }); // 23:30 CST on 03-09
    eq(await p.evaluate(() => cfdTest.now), { date: "2030-03-09", time: "23:30" });
    const q = await open("index.html", { tz: "Asia/Tokyo", clock: "2030-03-10T06:30:00Z", days: [] }); // 00:30 CST on 03-10
    eq(await q.evaluate(() => cfdTest.now), { date: "2030-03-10", time: "00:30" });
  });
  await test("T02", "Spring forward (March 10, 2030)", "02:00 CST jumps to 03:00 CDT", async () => {
    const p = await open("index.html", { clock: "2030-03-10T07:59:00Z", days: [] });   // 01:59 CST
    const q = await open("index.html", { clock: "2030-03-10T08:00:00Z", days: [] });   // 03:00 CDT
    eq([await p.evaluate(() => cfdTest.now.time), await q.evaluate(() => cfdTest.now.time)], ["01:59", "03:00"]);
  });
  await test("T03", "Fall back (November 3, 2030)", "01:30 happens twice; date stays November 3", async () => {
    const a = await open("index.html", { clock: "2030-11-03T06:30:00Z", days: [] });   // 01:30 CDT
    const b = await open("index.html", { clock: "2030-11-03T07:30:00Z", days: [] });   // 01:30 CST
    eq([await a.evaluate(() => cfdTest.now), await b.evaluate(() => cfdTest.now)], [{ date: "2030-11-03", time: "01:30" }, { date: "2030-11-03", time: "01:30" }]);
  });
  await test("T04", "Calendar times across the DST change", "ICS uses TZID=America/Chicago local times with DST rules; Google link sets ctz", async () => {
    const p = await open("index.html?now=2030-03-04T10:00");
    const ics = (await p.evaluate(() => cfdTest.ics(CFD_DATA.days.find(d => d.id === "fa-0310")))).replace(/\r\n /g, "");
    for (const s of ["DTSTART;TZID=America/Chicago:20300310T090000", "DTEND;TZID=America/Chicago:20300310T170000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU", "TZOFFSETTO:-0500"]) ok(ics.includes(s), "missing " + s);
    const g = new URL(await p.evaluate(() => cfdTest.googleUrl(CFD_DATA.days.find(d => d.id === "fa-0310"))));
    eq([g.searchParams.get("dates"), g.searchParams.get("ctz")], ["20300310T090000/20300310T170000", "America/Chicago"]);
    return "9 a.m.-5 p.m. local on the spring-forward day in both formats";
  });

  // ---------- Analytics exposure and the primary rate ----------
  const freshDays = [D("fa-0310", "fa", "2030-03-10", { recheck: "2030-03-20" }), D("fb-0311", "fb", "2030-03-11", { recheck: "2030-03-20" })];
  const visitor = { host: "cfd.test", clock: "2030-03-04T10:00:00-06:00", days: freshDays };
  async function keep(name, p) { sessions[name] = await events(p); return sessions[name]; }

  await test("E01", "Repeat clicks in one session", "Two calendar events, flagged first/not-first; counted as one converting session", async () => {
    const p = await open("index.html#calendar", visitor);
    await p.waitForTimeout(200);
    await p.locator('.entry button:has-text("Add to calendar")').first().click();
    await p.locator('.entry button:has-text("Add to calendar")').first().click(); await p.waitForTimeout(200);
    const e = (await keep("repeat_clicks", p)).filter(x => x.event === "add_to_calendar");
    eq(e.map(x => [x.traffic_type, x.first_in_session]), [["visitor", true], ["visitor", false]]);
  });
  await test("E02", "Direct link to the calendar", "Deep link #calendar fires view_calendar (seen) once", async () => {
    const p = await open("index.html?museum=fa#calendar", visitor); await p.waitForTimeout(300);
    const v = (await keep("deep_link", p)).filter(x => x.event === "view_calendar");
    eq(v.map(x => x.exposure_method), ["seen"]);
  });
  await test("E03", "Fast scrolling past the calendar", "Exposure still recorded once", async () => {
    const p = await open("index.html", { ...visitor, days: freshDays.concat(Array.from({ length: 40 }, (_, i) => D("fa-x" + i, "fa", "2030-03-" + String(12 + (i % 15)).padStart(2, "0"), { recheck: "2030-03-30" }))) });
    await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await p.waitForTimeout(400);
    const v = (await keep("fast_scroll", p)).filter(x => x.event === "view_calendar");
    eq(v.length, 1); return "exposure_method=" + v[0].exposure_method;
  });
  await test("E04", "Filter usage", "apply_filter fires with type and count; does not create exposure by itself", async () => {
    const p = await open("index.html", visitor);
    await p.check("[name=day][value=weekend]"); await p.waitForTimeout(100);
    const e = await keep("filter_only", p);
    eq(e.filter(x => x.event === "apply_filter").map(x => x.filter_type), ["day_type"]);
  });
  await test("E05", "Internal test traffic", "?internal=1 marks the browser; events carry traffic_type=internal and are excluded", async () => {
    const p = await open("index.html?internal=1#calendar", visitor); await p.waitForTimeout(200);
    await p.locator('.entry button:has-text("Add to calendar")').first().click(); await p.waitForTimeout(100);
    const e = await keep("internal_traffic", p); ok(e.length >= 2 && e.every(x => x.traffic_type === "internal"), "not all internal");
  });
  await test("E06", "Calendar action with no exposure yet", "An implied view_calendar is fired first, so no unmatched action", async () => {
    const p = await open("index.html", visitor);
    await p.evaluate(() => document.querySelector(".entry .btn").click()); await p.waitForTimeout(100);
    const e = await keep("no_prior_view", p);
    eq(e.filter(x => ["view_calendar", "add_to_calendar"].includes(x.event)).map(x => x.event + ":" + (x.exposure_method || "")), ["view_calendar:implied_by_action", "add_to_calendar:"]);
  });
  await test("E07", "Mobile navigation", "Menu opens and closes with Escape; calendar exposure on phone", async () => {
    const p = await open("index.html", { ...visitor, mobile: true });
    await p.click("#menu-btn"); ok(await p.locator("#nav").evaluate(n => n.classList.contains("open")), "menu not open");
    await p.keyboard.press("Escape"); ok(!(await p.locator("#nav").evaluate(n => n.classList.contains("open"))), "menu not closed");
    await p.click("text=Find a free day"); await p.waitForTimeout(400);
    const v = (await keep("mobile", p)).filter(x => x.event === "view_calendar"); eq(v.length, 1);
    ok(await p.locator("#active").isHidden(), "active filter bar shown with no filters");
  });
  await test("E08", "Browser refresh", "Same local session after reload; second view_calendar is not first_in_session", async () => {
    const p = await open("index.html#calendar", visitor); await p.waitForTimeout(200);
    await p.reload(); await p.waitForTimeout(300);
    const e = (await keep("refresh", p)), v = e.filter(x => x.event === "view_calendar");
    // dataLayer is per page load, so read the post-reload row and compare its id with sessionStorage
    const sid = await p.evaluate(() => sessionStorage.getItem("cfd_sid"));
    eq([v.length, v[0].first_in_session, v[0].local_session_id === sid], [1, false, true]);
  });
  await test("E09", "Multiple calendar actions", "ICS then Google in one session: two events, one converting session", async () => {
    const p = await open("index.html#calendar", visitor); await p.waitForTimeout(200);
    await p.locator('.entry button:has-text("Add to calendar")').first().click();
    await p.locator('.entry a:has-text("Google Calendar")').first().click(); await p.waitForTimeout(300);
    const e = (await keep("multi_actions", p)).filter(x => x.event === "add_to_calendar");
    eq(e.map(x => x.calendar_method), ["ics", "google"]);
  });
  await test("E10", "Active filters on a phone with the panel folded", "Chips show the active filters and a visible Clear button resets them", async () => {
    const p = await open("index.html?day=weekend&museum=fa", { ...visitor, mobile: true });
    ok(!(await p.locator("#filters details").evaluate(d => d.open)), "panel not folded");
    ok(await p.locator("#active").isVisible(), "no chip bar");
    const chips = await p.locator("#active-list li").allTextContents(); eq(chips, ["Weekends", "Fictional FA"]);
    await p.click("#active-clear"); ok(await p.locator("#active").isHidden(), "chips not cleared");
    return chips.join(", ");
  });

  fs.writeFileSync(path.join(OUT, "freshness-test-results.json"), JSON.stringify(results, null, 1));
  fs.writeFileSync(path.join(OUT, "analytics-scenario-events.json"), JSON.stringify(sessions, null, 1));
  console.log(`\n${results.filter(r => r.status === "PASS").length} passed, ${results.filter(r => r.status === "FAIL").length} failed`);
  await browser.close(); server.close();
  process.exit(results.some(r => r.status === "FAIL") ? 1 : 0);
})();
