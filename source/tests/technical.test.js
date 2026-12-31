/* Session 03: clocks, daylight saving, calendar files, links, stale copies, saved filters, structured data, museum pages.
   Run from the site folder:  node tests/technical.test.js     then  python tests/test_ics.py
   "Fictional" museums are test data. Tests that say "real records" read data/free-days.js. */
const fs = require("fs"), path = require("path"), { ROOT, start, eq, ok } = require("./harness");
const OUT = path.join(__dirname, "results");
const M = (id, x = {}) => ({ id, name: "Fictional " + id.toUpperCase(), area: "Test", status: "dated", who: "il_resident", summary: "Fictional.", proof: "Test proof.",
  booking: "Test booking.", booking_need: "required", catch: "Test.", source: `https://${id}.example/`, book: `https://${id}.example/book`, checked: "2027-03-01", ...x });
const D = (museum, date, x = {}) => ({ id: `${museum}-${date}`, museum, date, start: "09:00", end: "17:00", basis: "listed_date", note: "", checked: "2027-03-01", recheck: "2028-01-01", status: "verified", ...x });
const F = (days, x = {}) => ({ fixture: true, museums: [M("fa"), M("fb", { who: "everyone" })], days, ...x });
const ids = p => p.$$eval(".entry", e => e.map(x => x.dataset.id));
const ld = p => p.$eval("#structured", n => JSON.parse(n.textContent).itemListElement.map(x => x.item));
const ev = (p, n) => p.evaluate(n => window.dataLayer.filter(e => e.event === n), n);
const NOW = "?now=2026-12-28T10:00";

(async () => {
  const { open, test, finish, browser } = await start("technical");
  const chicago = t => t;   // readability: times below carry their own offset

  await test("X01", "Every real record exports; samples saved for the Python check", async () => {
    const p = await open("index.html" + NOW);
    const real = await p.evaluate(() => CFD_DATA.days.map(d => ({ d, name: CFD_DATA.museums.find(m => m.id === d.museum).name, ics: cfdTest.ics(d), google: cfdTest.googleUrl(d) })));
    const dst = F([D("fa", "2027-03-14"), D("fa", "2027-11-07"), D("fb", "2027-03-13"), D("fb", "2027-11-08"), D("fb", "2027-11-07", { id: "allday", start: "", end: "" })]);
    const q = await open("index.html?now=2027-03-01T10:00", { data: dst });
    const fict = await q.evaluate(() => CFD_DATA.days.map(d => ({ d, name: CFD_DATA.museums.find(m => m.id === d.museum).name, ics: cfdTest.ics(d), google: cfdTest.googleUrl(d) })));
    fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, "ics_samples.json"), JSON.stringify({ real, dst: fict }));
    return `${real.length} real, ${fict.length} fictional`;
  });
  await test("X02", "Page left open past midnight", async () => {
    const p = await open("index.html", { data: F([D("fa", "2027-04-10", { end: "" }), D("fa", "2027-04-11"), D("fb", "2027-04-18")]), clock: chicago("2027-04-10T23:50:00-05:00") });
    eq(await ids(p), ["fa-2027-04-10", "fa-2027-04-11", "fb-2027-04-18"]);
    await p.clock.fastForward("20:00");
    eq(await ids(p), ["fa-2027-04-11", "fb-2027-04-18"], "list"); eq((await p.locator(".tile").first().locator(".num").textContent()), "11", "strip");
    eq((await ld(p)).length, 2, "structured data"); eq(await p.locator("#month td.today button").getAttribute("data-date"), "2027-04-11", "month");
    return await p.locator("#status").textContent();
  });
  await test("X03", "Keyboard focus survives an update while the page is open", async () => {
    const p = await open("index.html", { data: F([D("fa", "2027-04-10", { end: "17:00" }), D("fb", "2027-04-11")]), clock: "2027-04-10T16:58:00-05:00" });
    await p.focus('[data-id="fb-2027-04-11"] .btn'); await p.clock.fastForward("05:00");
    eq(await ids(p), ["fb-2027-04-11"]); eq(await p.evaluate(() => document.activeElement.closest(".entry").dataset.id), "fb-2027-04-11");
  });
  await test("X04", "Device clock set back does not revive ended days", async () => {
    const data = F([D("fa", "2027-04-05"), D("fa", "2027-04-20")], { built: "2027-04-12" });
    const p = await open("index.html", { data, clock: "2027-01-03T12:00:00-06:00" });
    eq(await ids(p), ["fa-2027-04-20"]); ok(await p.locator("#old-copy").isVisible(), "no clock warning");
    return (await p.locator("#old-copy-text").textContent()).slice(0, 90);
  });
  await test("X05", "Device clock jumps ahead while open: exports stop", async () => {
    const p = await open("index.html", { data: F([D("fa", "2027-04-20", { recheck: "2027-04-14" })]), clock: "2027-04-12T12:00:00-05:00" });
    eq(await p.locator(".entry .btn").count(), 1); await p.clock.setFixedTime(new Date("2027-04-16T12:00:00-05:00"));
    await p.evaluate(() => window.dispatchEvent(new Event("focus")));
    eq(await p.locator(".entry .btn").count(), 0); eq((await ld(p)).length, 0); ok(await p.locator("#stale").isVisible(), "no banner");
  });
  await test("X06", "Old saved copy says so, and Reload fetches the newer list", async () => {
    let n = 0; const data = () => F([D("fa", n++ ? "2027-05-02" : "2027-05-01")], { built: n > 1 ? "2027-04-26" : "2027-04-12" });
    const p = await open("index.html", { data, clock: "2027-04-26T12:00:00-05:00" });
    const text = await p.locator("#old-copy-text").textContent(); ok(text.includes("14 days"), text);
    await Promise.all([p.waitForNavigation(), p.click("#reload")]);
    ok(await p.locator("#old-copy").isHidden(), "still flagged"); eq(await ids(p), ["fa-2027-05-02"]);
  });
  await test("X07", "List missing or damaged: message with museum links, no dead controls", async () => {
    for (const bad of [404, "window.CFD_DATA = {", "window.CFD_DATA = {days: 3};"]) for (const f of ["index.html", "museums/shedd.html"]) {
      const p = await open(f, { data: () => bad });
      ok(await p.locator("#load-error").isVisible(), "no message on " + f); ok(await p.locator("#load-error a").count() > 0, "no links"); ok(await p.locator("#share").isHidden(), "dead share button");
      if (f === "index.html") ok(await p.locator("#filters").isHidden() && await p.locator("#month").isHidden(), "dead filters");
      await p.context().close();
    }
    return "404, cut-off file and wrong shape, on 2 pages";
  });
  await test("X08", "JavaScript off: message or plain dates", async () => {
    const ctx = await browser.newContext({ javaScriptEnabled: false }); let p = await open("index.html", { ctx }); ok(await p.locator("#load-error").isVisible(), "home silent");
    p = await open("museums/awm.html", { ctx }); eq(await p.locator(".plain-dates li").count(), 12); return "museum page lists 12 plain dates";
  });
  await test("X09", "?when=weekend resolves on a Monday, a Saturday and a Sunday", async () => {
    const got = [];
    for (const n of ["2027-01-11", "2027-01-16", "2027-01-17"]) { const p = await open(`index.html?when=weekend&today=${n}`); got.push(await p.evaluate(() => [cfdTest.state().from, cfdTest.state().to].join("/"))); }
    eq(got, ["2027-01-16/2027-01-17", "2027-01-16/2027-01-17", "2027-01-17/2027-01-17"]);
  });
  await test("X10", "Links with wrong values are explained and ignored", async () => {
    const p = await open("index.html" + NOW + "&from=2027-02-31&museum=louvre,shedd&day=never");
    eq(await p.evaluate(() => { const s = cfdTest.state(); return [s.from, s.day, s.museums]; }), ["", "any", ["shedd"]]);
    eq(p.problems, []); return await p.locator("#bad-link").textContent();
  });
  await test("X11", "Refresh keeps filters; the address and the list agree", async () => {
    const p = await open("index.html" + NOW); await p.check("[name=day][value=weekend]"); await p.check('[name=museum][value="shedd"]');
    const a = await ids(p), n = await p.locator("#count").textContent(); await p.reload(); eq(await ids(p), a); eq(await p.locator("#count").textContent(), n); ok(a.length === 2, "count " + a.length); return a.join(", ");
  });
  await test("X12", "Each active filter is removed with one tap", async () => {
    const p = await open("index.html" + NOW + "&day=weekday&from=2027-01-05&to=2027-02-10&museum=shedd,field&late=1", { mobile: true, width: 390, height: 844 });
    const seen = [await p.locator("#active-list li").allTextContents()]; ok((await p.locator("#filters summary").textContent()).includes("6 on"), "summary count");
    for (let i = 6; i > 0; i--) { await p.locator("#active-list button").first().tap(); eq(await p.locator("#active-list li").count(), i - 1); }
    ok(await p.locator("#active").isHidden(), "bar still shown"); ok(!/from|museum|late|day=/.test(p.url()), p.url()); ok(await p.evaluate(() => document.activeElement.id) === "results-title", "focus lost");
    return seen[0].join(" / ");
  });
  await test("X13", "Double-click: one file, one event, one Google tab", async () => {
    const p = await open("index.html" + NOW); let files = 0, tabs = 0; p.on("download", () => files++); p.context().on("page", () => tabs++);
    await p.locator(".entry .btn").first().dblclick(); await p.locator(".entry a:has-text('Google Calendar')").first().dblclick(); await p.waitForTimeout(500);
    eq([files, tabs, (await ev(p, "add_to_calendar")).map(e => e.calendar_method)], [1, 1, ["ics", "google"]]);
  });
  await test("X14", "Month grid matches the records (real records, every month)", async () => {
    const p = await open("index.html" + NOW); const seen = {};
    for (let i = 0; i < 14; i++) {
      for (const [d, n] of await p.$$eval("#month-grid button", b => b.map(x => [x.dataset.date, +x.querySelector(".n").textContent]))) seen[d] = n;
      if (await p.locator("#next-month").isDisabled()) break; await p.click("#next-month");
    }
    const want = await p.evaluate(() => CFD_DATA.days.reduce((a, d) => (a[d.date] = (a[d.date] || 0) + 1, a), {}));
    eq(Object.entries(seen).sort(), Object.entries(want).sort()); return Object.keys(seen).length + " dates";
  });
  await test("X15", "Choosing a day in the month filters; choosing it again clears", async () => {
    const p = await open("index.html" + NOW); const b = p.locator('[data-date="2027-01-17"]');
    await b.click(); eq(await ids(p), ["awm-20270117", "shedd-20270117"]); eq(await b.getAttribute("aria-pressed"), "true"); eq(await p.evaluate(() => document.activeElement.dataset.date), "2027-01-17");
    await b.click(); eq(await p.evaluate(() => cfdTest.state().from), ""); eq((await ev(p, "apply_filter")).map(e => e.filter_type), ["month_day", "month_day"]);
  });
  await test("X16", "Saved filters: opt-in, no dates, link wins, forgotten on request", async () => {
    const p = await open("index.html" + NOW); const read = () => p.evaluate(() => localStorage.getItem("cfd_filters"));
    await p.check("[name=day][value=weekend]"); eq(await read(), null, "saved without consent");
    await p.fill("[name=from]", "2027-01-01"); await p.check("[name=remember]"); eq(JSON.parse(await read()), { day: "weekend", who: "resident", late: false, museums: [] });
    await p.goto(p.url().split("?")[0] + NOW); ok(await p.locator("#saved").isVisible(), "no notice"); eq(await p.evaluate(() => [cfdTest.state().day, cfdTest.state().from]), ["weekend", ""]);
    await p.goto(p.url().split("?")[0] + NOW + "&museum=awm"); eq(await p.evaluate(() => [cfdTest.state().day, cfdTest.state().museums]), ["any", ["awm"]]); ok(await p.locator("#saved").isHidden(), "notice on a link");
    await p.goto(p.url().split("?")[0] + NOW); await p.click("#forget"); eq(await read(), null, "not forgotten"); eq(await p.evaluate(() => cfdTest.state().day), "any");
  });
  await test("X17", "Structured data equals the current records on the page within 60 days (real records)", async () => {
    const out = [];
    for (const q of ["2026-12-28T10:00", "2026-12-29T17:00", "2027-01-20T09:00", "2027-03-01T09:00"]) for (const f of ["", "&day=weekend", "&museum=awm"]) {
      const p = await open(`index.html?now=${q}${f}`);
      const want = await p.evaluate(n => { const lim = new Date(n.slice(0, 10) + "T12:00Z"); lim.setUTCDate(lim.getUTCDate() + 60); const l = lim.toISOString().slice(0, 10);
        return cfdTest.matches(cfdTest.state()).filter(d => cfdTest.recState(d) === "current" && d.date <= l).map(d => "#" + d.id); }, q);
      eq((await ld(p)).map(x => x["@id"]), want, q + f); out.push(want.length); await p.context().close();
    }
    return "event counts " + out.join(", ");
  });
  await test("X18", "Structured data leaves out ended, overdue and cancelled days and has the right UTC offset", async () => {
    const p = await open("index.html?now=2027-03-08T10:00", { data: F([D("fa", "2027-03-07"), D("fa", "2027-03-10", { recheck: "2027-03-01" }), D("fa", "2027-03-11", { status: "cancelled" }), D("fa", "2027-03-13"), D("fa", "2027-03-14"), D("fb", "2027-03-15", { start: "", end: "" })]) });
    eq((await ld(p)).map(x => [x.startDate, x.endDate || ""]), [["2027-03-13T09:00:00-06:00", "2027-03-13T17:00:00-06:00"], ["2027-03-14T09:00:00-05:00", "2027-03-14T17:00:00-05:00"], ["2027-03-15", ""]]);
    const q = await open("index.html?now=2027-11-01T10:00", { data: F([D("fa", "2027-11-06"), D("fa", "2027-11-07")]) });
    eq((await ld(q)).map(x => x.startDate), ["2027-11-06T09:00:00-05:00", "2027-11-07T09:00:00-06:00"]);
    eq((await ld(p)).map(x => [!!x.isAccessibleForFree, !!x.offers]), [[false, true], [false, true], [true, false]], "resident-only days must not be marked free for all");
  });
  await test("X19", "Same-day rule holds in every place a date appears", async () => {
    const data = F([D("fa", "2027-04-10"), D("fb", "2027-04-10", { id: "open", end: "" })]); const at = async t => { const p = await open(`index.html?now=2027-04-10T${t}`, { data });
      return [await ids(p), (await ld(p)).length, await p.locator('#month-grid [data-date="2027-04-10"] .n').textContent(), (await p.locator(".tile .who").first().textContent())]; };
    eq(await at("16:59"), [["fa-2027-04-10", "open"], 2, "2", "Fictional FA, Fictional FB"]); eq(await at("17:00"), [["open"], 1, "1", "Fictional FB"]);
    return "at 17:00 the 5 p.m. day leaves the list, month, strip and structured data; a day with no closing time stays";
  });
  await test("X20", "Museum pages show exactly their own records (real records)", async () => {
    let n = 0; const all = await (await open("index.html" + NOW)).evaluate(() => CFD_DATA);
    for (const m of all.museums) {
      const p = await open(`museums/${m.id}.html${NOW}`); eq(p.problems, []); eq((await p.locator("h1").textContent()), m.name);
      if (m.status === "dated") {
        while (await p.locator("#more").isVisible()) await p.click("#more");
        eq(await ids(p), all.days.filter(d => d.museum === m.id).map(d => d.id), m.id); eq((await ev(p, "view_museum")).map(e => e.surface), ["museum_page"]); n++;
      } else ok(!(await p.locator(".entry").count()), "dates on a held page");
      await p.context().close();
    }
    return `${n} pages with dates, ${all.museums.length - n} without`;
  });
  await test("X21", "Weekend sheet names the next current weekend day", async () => {
    const p = await open("index.html" + NOW); const a = await p.locator("#weekend").innerText(); ok(/Next free weekend day/.test(a) && /16/.test(a) && /Shedd/.test(a), a);
    const q = await open("index.html?now=2027-01-16T09:00", { data: F([D("fa", "2027-01-17", { recheck: "2027-02-01" })]) }); eq(await q.locator("#weekend-label").textContent(), "Free this weekend");
    const r = await open("index.html?now=2027-01-16T09:00", { data: F([D("fa", "2027-01-17", { recheck: "2027-01-10" })]) }); ok(await r.locator("#weekend").isHidden(), "overdue day promoted");
  });
  await test("X22", "Nothing on the chosen date: offers the next match", async () => {
    const p = await open("index.html" + NOW + "&from=2027-01-02&to=2027-01-03&museum=shedd"); eq(await p.locator("#empty-next").textContent(), "Next match: Mon, Jan 4, Shedd Aquarium");
    await p.click("#empty-next"); eq(await ids(p), ["shedd-20270104"]);
  });
  await test("X23", "Back button after leaving the page (restored page checks the clock)", async () => {
    const p = await open("index.html", { data: F([D("fa", "2027-04-10"), D("fa", "2027-04-12")]), clock: "2027-04-10T12:00:00-05:00" });
    await p.clock.setFixedTime(new Date("2027-04-11T08:00:00-05:00")); await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    eq(await ids(p), ["fa-2027-04-12"]);
  });
  await test("X24", "Exposure when a jump skips the heading", async () => {
    const p = await open("index.html" + NOW); await p.evaluate(() => { document.documentElement.style.scrollBehavior = "auto"; window.scrollTo(0, document.body.scrollHeight); }); await p.waitForTimeout(400);
    const v = await ev(p, "view_calendar"); eq(v.map(e => e.exposure_method), ["scrolled_past"]);
  });
  await test("X25", "Share from a museum page and from a filtered view", async () => {
    const stub = () => { Object.defineProperty(navigator, "share", { value: undefined }); Object.defineProperty(navigator, "clipboard", { value: { writeText: t => { window.copied = t; return Promise.resolve(); } } }); };
    let p = await open("museums/shedd.html" + NOW); await p.evaluate(stub); await p.click("#share"); await p.waitForTimeout(50); ok((await p.evaluate(() => copied)).endsWith("/museums/shedd.html"), "museum link");
    p = await open("index.html" + NOW + "&who=everyone"); await p.evaluate(stub); await p.click("#share"); await p.waitForTimeout(50); ok((await p.evaluate(() => copied)).endsWith("index.html?who=everyone#calendar"), "filtered link");
    const blocked = await open("index.html" + NOW); await blocked.evaluate(() => { Object.defineProperty(navigator, "share", { value: undefined }); Object.defineProperty(navigator, "clipboard", { value: undefined }); });
    await blocked.click("#share"); await blocked.waitForTimeout(50); ok((await blocked.locator("#status").textContent()).includes("Copy the address"), "no fallback");
  });
  await finish(path.join(OUT, "technical-results.json"));
})();
