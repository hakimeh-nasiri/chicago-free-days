/* Browser tests for the prototype.
   Needs Node.js 18+, then once:  npm install playwright axe-core && npx playwright install chromium
   Run from the site folder:      node tests/site.test.js [folder for results] */
const http = require("http"), fs = require("fs"), path = require("path"), { pathToFileURL } = require("url");
const { chromium } = require("playwright");
const axePath = require.resolve("axe-core/axe.min.js");
const ROOT = path.resolve(__dirname, ".."), OUT = path.resolve(process.argv[2] || path.join(__dirname, "results"));
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const PAGES = ["index.html", ...["pages", "museums"].flatMap(d => fs.readdirSync(path.join(ROOT, d)).filter(f => f.endsWith(".html")).map(f => d + "/" + f))];
const FIXTURE = fs.readFileSync(path.join(__dirname, "fixtures/fictional-days.js"), "utf8");
const results = [];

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

  async function open(url, { fixture = false, mobile = false } = {}) {
    const ctx = await browser.newContext({ acceptDownloads: true, viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }, hasTouch: mobile, isMobile: mobile });
    const page = await ctx.newPage();
    page.problems = []; page.external = [];
    page.on("pageerror", e => page.problems.push(e.message));
    page.on("console", m => { if (m.type() === "error") page.problems.push(m.text()); });
    // Outside pages are answered locally, so tests never touch a museum's site.
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => { page.external.push(r.request().url()); return r.fulfill({ body: "stub" }); });
    if (fixture) await ctx.route("**/data/free-days.js*", r => r.fulfill({ contentType: "text/javascript", body: FIXTURE }));
    await page.goto(url.startsWith("file:") ? url : base + url);
    return page;
  }
  const events = p => p.evaluate(() => window.dataLayer);
  const last = async (p, name) => bare((await events(p)).filter(e => e.event === name).pop());
  const count = p => p.locator("#count").textContent();
  // Session 02 added bookkeeping fields to every event; Session 01 payload checks ignore them.
  const STRIP = ["local_session_id", "event_seq", "first_in_session"];
  const bare = e => e && Object.fromEntries(Object.entries(e).filter(([k]) => !STRIP.includes(k)));
  const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
  const ok = (v, m) => { if (!v) throw new Error(m); };
  async function test(id, name, expected, fn) {
    let status = "PASS", actual;
    try { actual = await fn() || "As expected"; } catch (e) { status = "FAIL"; actual = e.message.split("\n")[0]; }
    for (const c of browser.contexts()) await c.close();
    results.push({ id, name, expected, actual, status });
    console.log(status, id, name, "|", actual);
  }

  await test("W01", "Every page loads and every internal link resolves", "No script errors, no broken links or anchors", async () => {
    let links = 0;
    for (const f of PAGES) {
      const p = await open(f);
      eq(p.problems, []);
      for (const href of await p.$$eval("a[href]", as => as.map(a => a.href))) {
        if (!href.startsWith(base)) continue;
        const u = new URL(href), file = path.join(ROOT, u.pathname);
        ok(fs.existsSync(file) && fs.statSync(file).isFile(), `${f} links to missing ${u.pathname}`);
        if (u.hash) { const q = await p.context().newPage(); await q.goto(href); ok(await q.locator(u.hash).count(), `${f} links to missing ${u.hash}`); await q.close(); }
        links++;
      }
    }
    return `${PAGES.length} pages, ${links} internal links`;
  });
  await test("W02", "Opens by double-click from disk", "Calendar works from a file address", async () => {
    const p = await open(pathToFileURL(path.join(ROOT, "index.html")).href + "?today=2026-12-28");
    eq(p.problems, []); ok(await p.locator(".entry").count() > 0, "no entries");
    return await count(p);
  });
  await test("W03", "Page data matches the CSV", "Same records, sources and check dates", async () => {
    // Only verified and cancelled rows reach the page.
    const csv = fs.readFileSync(path.join(ROOT, "data/free_days.csv"), "utf8").trim().split(/\r?\n/).slice(1).filter(l => /,(verified_official_page|cancelled),/.test(l)).map(l => l.split(",")[0]);
    const p = await open("index.html?today=2026-12-28");
    const d = await p.evaluate(() => CFD_DATA);
    eq(d.days.map(x => x.id).sort(), csv.sort()); eq(d.fixture, false);
    const m = Object.fromEntries(d.museums.map(x => [x.id, x]));
    ok(d.days.every(x => m[x.museum].source.startsWith("https://") && x.checked && x.recheck && m[x.museum].status === "dated"), "row without source or check date");
    return `${csv.length} records`;
  });
  await test("W04", "Weekend and weekday filters", "Every result falls on the chosen kind of day; the two add up to the total", async () => {
    const p = await open("index.html?today=2026-12-28"), n = {};
    for (const v of ["any", "weekend", "weekday"]) {
      await p.check(`[name=day][value=${v}]`);
      const dates = await p.evaluate(() => cfdTest.matches(cfdTest.state()).map(d => d.date));
      n[v] = dates.length;
      if (v !== "any") ok(dates.every(d => [0, 6].includes(new Date(d + "T12:00Z").getUTCDay()) === (v === "weekend")), "wrong weekday in results");
    }
    eq(n.weekend + n.weekday, n.any); return JSON.stringify(n);
  });
  await test("W05", "Residency filter", "Only free-for-everyone museums remain", async () => {
    const p = await open("index.html?today=2026-12-28");
    await p.check("[name=who][value=everyone]");
    eq(await p.evaluate(() => [...new Set(cfdTest.matches(cfdTest.state()).map(d => d.museum))]), ["awm"]);
    return await count(p);
  });
  await test("W06", "Museum filter and card button", "Results show the chosen museum only", async () => {
    const p = await open("index.html?today=2026-12-28");
    await p.click("#museum-nature button");
    ok((await p.$$eval(".entry", e => e.map(x => x.dataset.museum))).every(x => x === "nature"), "other museum shown");
    ok(p.url().includes("museum=nature"), "address not updated"); return await count(p);
  });
  await test("W07", "Date range filter, fictional data", "Two results between January 5 and 6, 2030", async () => {
    const p = await open("index.html?today=2030-01-02", { fixture: true });
    await p.fill("[name=from]", "2030-01-05"); await p.fill("[name=to]", "2030-01-06"); await p.locator("[name=to]").blur();
    eq(await count(p), "2 museum listings on 2 dates");
  });
  await test("W08", "Evening filter, fictional data", "Only days that close after 6 p.m.", async () => {
    const p = await open("index.html?today=2030-01-02", { fixture: true });
    await p.check("[name=late]"); eq(await count(p), "2 museum listings on 2 dates");
  });
  await test("W09", "Empty results and recovery", "A clear message, then a full list after clearing", async () => {
    const p = await open("index.html?today=2026-12-28&from=2027-12-20&to=2027-12-25");
    ok(await p.locator("#empty").isVisible(), "no empty message"); eq(await count(p), "No free days match");
    await p.click("#empty-reset"); ok(await p.locator("#empty").isHidden() && await p.locator(".entry").count() > 0, "did not recover");
  });
  await test("W10", "Start date after end date", "The message explains the mistake", async () => {
    const p = await open("index.html?today=2026-12-28&from=2027-03-01&to=2027-02-01");
    ok((await p.textContent("#empty-reason")).includes("start date is after"), "no explanation");
  });
  await test("W11", "Past dates drop off", "Nothing before today is listed", async () => {
    const p = await open("index.html?today=2027-06-01");
    ok(await p.evaluate(() => cfdTest.matches(cfdTest.state()).every(d => d.date >= "2027-06-01")), "past date shown"); return await count(p);
  });
  await test("W12", "Overdue checks are flagged", "A record is flagged only on the day after its own recheck_by", async () => {
    const q = await open("index.html?today=2026-12-28");
    const { recheck: due, id } = await q.evaluate(() => CFD_DATA.days.filter(d => d.date > d.recheck).sort((a, b) => a.recheck < b.recheck ? -1 : 1)[0]);
    const next = new Date(due + "T12:00:00Z"); next.setUTCDate(next.getUTCDate() + 1); const after = next.toISOString().slice(0, 10);
    let p = await open(`index.html?today=${due}`);
    ok(await p.evaluate(i => cfdTest.recState(CFD_DATA.days.find(d => d.id === i)), id) === "current", "flagged on its deadline");
    p = await open(`index.html?today=${after}`);
    ok(await p.evaluate(i => cfdTest.recState(CFD_DATA.days.find(d => d.id === i)), id) === "overdue", "not flagged after deadline");
    ok(await p.locator("#stale").isVisible(), "banner hidden");
    return `${id}: current on ${due}, overdue on ${after}`;
  });
  await test("W13", "Calendar file, fictional data", "Valid lines, right times, escaped text, all-day when the opening time is unknown", async () => {
    const p = await open("index.html?today=2030-01-02", { fixture: true });
    const [dl] = await Promise.all([p.waitForEvent("download"), p.locator(".entry .btn").first().click()]);
    eq(dl.suggestedFilename(), "free-day-testa-1.ics");
    const text = fs.readFileSync(await dl.path(), "utf8"), flat = text.replace(/\r\n /g, "");
    for (const s of ["DTSTART;TZID=America/Chicago:20300104T090000", "DTEND;TZID=America/Chicago:20300104T170000", "with comma\\; and semicolon"]) ok(flat.includes(s) || flat.includes(s.replace("with comma", "Test proof\\, with comma")), "missing " + s);
    ok(text.split("\r\n").every(l => Buffer.byteLength(l) <= 75), "line over 75 bytes");
    const allDay = await p.evaluate(() => cfdTest.ics(CFD_DATA.days[1]));
    ok(allDay.includes("DTSTART;VALUE=DATE:20300105") && allDay.includes("DTEND;VALUE=DATE:20300106"), "all-day event wrong");
  });
  await test("W14", "Keyboard only", "Skip link, filters, date button and card details all work without a mouse", async () => {
    const p = await open("index.html?today=2026-12-28");
    await p.keyboard.press("Tab"); eq(await p.evaluate(() => document.activeElement.className), "skip");
    await p.focus("[name=day][value=any]"); await p.keyboard.press("ArrowDown");
    eq(await p.evaluate(() => cfdTest.state().day), "weekend");
    await p.focus("#museum-field summary"); await p.keyboard.press("Enter"); ok(await p.locator("#museum-field details").evaluate(d => d.open), "details did not open");
    await p.focus(".tile button"); await p.keyboard.press("Enter"); ok(p.url().includes("from="), "day tile did not filter");
    ok(await p.evaluate(() => { const b = document.querySelector("#share"); b.focus(); return getComputedStyle(b).outlineStyle !== "none"; }), "no focus ring");
  });
  await test("W15", "Phone layout at 390 and 320 pixels", "No sideways scrolling; menu opens and closes; filters start folded", async () => {
    for (const f of PAGES) for (const w of [390, 320]) {
      const p = await open(f, { mobile: true }); await p.setViewportSize({ width: w, height: 800 });
      const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(over <= 0, `${f} overflows by ${over}px at ${w}`);
      await p.context().close();
    }
    const p = await open("index.html?today=2026-12-28", { mobile: true });
    ok(!(await p.locator("#filters details").evaluate(d => d.open)), "filters open");
    await p.click("#menu-btn"); ok(await p.locator("#nav a").first().isVisible(), "menu closed");
    await p.keyboard.press("Escape"); ok(await p.locator("#nav a").first().isHidden(), "menu stayed open");
  });
  await test("W16", "Automated accessibility scan (axe-core)", "No violations on any page, desktop and phone", async () => {
    const found = []; let version;
    for (const f of PAGES) for (const mobile of [false, true]) {
      const p = await open(f, { mobile }); await p.addScriptTag({ path: axePath });
      const r = await p.evaluate(async () => { const x = await axe.run(); return { v: axe.version, bad: x.violations.map(v => v.id + " x" + v.nodes.length + " " + v.nodes[0].target) }; });
      version = r.v; r.bad.forEach(b => found.push(`${f}${mobile ? " phone" : ""}: ${b}`));
    }
    eq(found, []); return `axe-core ${version}, ${PAGES.length * 2} scans, 0 violations`;
  });
  await test("W17", "Text at 200 percent", "No sideways scrolling at double text size", async () => {
    const p = await open("index.html?today=2026-12-28"); await p.addStyleTag({ content: "html{font-size:200%}" });
    const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(over <= 0, `overflows by ${over}px`);
  });
  await test("W18", "Corrections form", "Writes a note on the page and sends nothing", async () => {
    const p = await open("pages/corrections.html");
    await p.fill("[name=museum]", "Test Museum"); await p.fill("[name=problem]", "Wrong date"); await p.click("button[type=submit]");
    ok((await p.inputValue("#correction-out")).includes("Wrong date"), "no note"); eq(p.external, []); eq(await events(p), []);
  });

  await test("A01", "view_calendar", "Fires once when the calendar comes into view, not on load", async () => {
    const p = await open("index.html?today=2026-12-28"); await p.waitForTimeout(200);
    eq((await events(p)).length, 0);
    await p.locator("#results-title").scrollIntoViewIfNeeded(); await p.mouse.wheel(0, 500); await p.waitForTimeout(400); await p.mouse.wheel(0, -900); await p.mouse.wheel(0, 900); await p.waitForTimeout(300);
    const v = (await events(p)).filter(e => e.event === "view_calendar"); eq(v.length, 1); return JSON.stringify(v[0]);
  });
  await test("A02", "apply_filter, three tries", "One event per change, with the result count shown on screen", async () => {
    const p = await open("index.html?today=2030-01-02", { fixture: true });
    for (const v of ["weekend", "weekday", "any"]) await p.check(`[name=day][value=${v}]`);
    await p.waitForTimeout(100);
    const e = (await events(p)).filter(x => x.event === "apply_filter");
    eq(e.map(x => [x.filter_type, x.filter_value, x.result_count]), [["day_type", "weekend", 2], ["day_type", "weekday", 2], ["day_type", "any", 4]]);
  });
  for (const [id, name, sel, want, mobile] of [
    ["A03", "view_museum", "#museum-testa summary", { museum_id: "testa", museum_status: "dated", surface: "directory" }],
    ["A04", "click_official_source", ".entry a:has-text('Museum page')", { museum_id: "testa", free_date: "2030-01-04", link_location: "calendar" }],
    ["A05", "click_reservation", ".entry a:has-text('Reserve')", { museum_id: "testa", free_date: "2030-01-04", link_location: "calendar" }],
    ["A06", "add_to_calendar", ".entry .btn", { museum_id: "testa", free_date: "2030-01-04", days_ahead: 2, calendar_method: "ics" }],
    ["A07", "add_to_calendar", ".entry a:has-text('Google Calendar')", { museum_id: "testa", free_date: "2030-01-04", days_ahead: 2, calendar_method: "google" }]])
    await test(id, `${name} (${want.calendar_method || "click"}), three tries on desktop and phone`, "Exactly one event per action, right parameters, marked internal", async () => {
      for (const mobile of [false, true]) for (let i = 1; i <= 3; i++) {
        const p = await open("index.html?today=2030-01-02", { fixture: true, mobile });
        await p.locator(sel).first().click(); await p.waitForTimeout(150);
        const e = (await events(p)).filter(x => x.event === name); eq(e.length, 1); eq(bare(e[0]), { event: name, traffic_type: "internal", ...want });
        await p.context().close();
      }
      return "6 of 6 correct: " + JSON.stringify({ event: name, ...want });
    });
  await test("A08", "share_guide", "Copies a link with filters, drops test settings, fires once", async () => {
    const p = await open("index.html?today=2030-01-02&debug=1&day=weekend", { fixture: true });
    await p.evaluate(() => { Object.defineProperty(navigator, "share", { value: undefined }); Object.defineProperty(navigator, "clipboard", { value: { writeText: t => { window.copied = t; return Promise.resolve(); } } }); });
    await p.click("#share"); await p.waitForTimeout(100);
    ok((await p.evaluate(() => copied)).endsWith("index.html?day=weekend#calendar"), "wrong link: " + await p.evaluate(() => copied));
    eq((await last(p, "share_guide")).share_scope, "filtered");
  });
  await test("A09", "Personal data guard", "Email, phone, unknown events and unknown parameters are dropped", async () => {
    const p = await open("index.html", { fixture: true });
    const r = await p.evaluate(() => [cfdAnalytics.track("apply_filter", { filter_type: "a@b.co", filter_value: "312-555-0100", result_count: 1, email: "x" }), cfdAnalytics.track("made_up", {})]);
    eq([bare(r[0]), r[1]], [{ event: "apply_filter", traffic_type: "internal", result_count: 1 }, null]);
  });
  await test("A10", "Nothing leaves the page", "No outside request while using filters, cards and calendar files", async () => {
    const p = await open("index.html?today=2026-12-28&debug=1");
    await p.check("[name=day][value=weekend]"); await p.click("#museum-field summary"); await p.locator(".entry .btn").first().click(); await p.waitForTimeout(300);
    eq(p.external, []); ok(await p.locator(".debug li").count() >= 3, "debug panel empty");
  });
  await test("A11", "Test traffic switch on a non-local host", "A normal visitor is 'visitor'; ?internal=1 marks the browser until cleared", async () => {
    // Serve the site under a made-up host name so the local rule does not apply.
    const ctx = await browser.newContext(); const p = await ctx.newPage(), seen = [];
    await ctx.route("https://site.example/**", async r => { const f = path.join(ROOT, new URL(r.request().url()).pathname); return r.fulfill({ path: f, contentType: TYPES[path.extname(f)] }); });
    for (const q of ["", "?internal=1", "", "?internal=0"]) { await p.goto("https://site.example/index.html" + q); seen.push(await p.evaluate(() => cfdAnalytics.track("view_calendar", {}).traffic_type)); }
    eq(seen, ["visitor", "internal", "internal", "visitor"]);
  });

  fs.writeFileSync(path.join(OUT, "browser-test-results.json"), JSON.stringify({ run_at: new Date().toISOString(), browser: "Chromium " + browser.version(), platform: process.platform, results }, null, 1));
  await browser.close(); server.close();
  const failed = results.filter(r => r.status === "FAIL").length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
