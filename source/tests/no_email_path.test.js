/* The whole job without an email address: a first visit, a saved date, and a return visit. Run: node site/tests/no_email_path.test.js */
const path = require("path"), fs = require("fs"), H = require("./harness.js"); const { eq, ok } = H;
(async () => {
  const t = await H.start("no-email path"); const CLOCK = "2026-12-29T15:00:00Z"; let first, file;
  for (const [n, o] of [["desktop", {}], ["phone", { width: 390, height: 844, mobile: true }]]) {
    await t.test(`E1-${n}`, "First visit: a dated free day is on screen, with no sign-up asked", async () => {
      const p = await t.open("index.html", { clock: CLOCK, ...o }); const forms = await p.locator("input[type=email], input[type=password], input[type=tel]").count(); eq(forms, 0);
      const n = await p.evaluate(() => window.CFD_DATA.free_days ? window.CFD_DATA.free_days.length : Object.keys(window.CFD_DATA).length); ok(n > 0, "no data"); eq(p.problems, []); return "no email, password or phone field"; });
    await t.test(`E2-${n}`, "Save one date: a calendar file downloads and holds the date, place, proof and source", async () => {
      const p = await t.open("index.html", { clock: CLOCK, ...o }); const b = p.locator("button, a").filter({ hasText: /calendar/i }); ok(await b.count(), "no calendar control");
      const vis = []; for (let i = 0; i < await b.count(); i++) if (await b.nth(i).isVisible()) vis.push(b.nth(i)); ok(vis.length, "none visible");
      let dl; for (const x of vis.slice(0, 6)) { const w = p.waitForEvent("download", { timeout: 1500 }).catch(() => null); await x.click(); dl = await w; if (dl) break;
        const f = p.locator("button, a").filter({ hasText: /apple|outlook|\.ics|file/i }); for (let j = 0; j < await f.count() && !dl; j++) if (await f.nth(j).isVisible()) { const w2 = p.waitForEvent("download", { timeout: 1500 }).catch(() => null); await f.nth(j).click(); dl = await w2; } if (dl) break; }
      ok(dl, "no download"); const s = fs.readFileSync(await dl.path(), "utf8").replace(/\r\n /g, ""); for (const k of ["BEGIN:VCALENDAR", "DTSTART", "SUMMARY:Free day: ", "LOCATION:", "DESCRIPTION:", "URL:http"]) ok(s.includes(k), "missing " + k);
      ok(!/mailto:|ORGANIZER|ATTENDEE/.test(s), "asks for an address"); file = s.slice(s.indexOf("BEGIN:VEVENT")).match(/DTSTART[^\n]*/)[0].trim(); return dl.suggestedFilename() + " " + file; });
  }
  await t.test("E3", "Come back a month later: the same page shows later dates, not the old ones", async () => {
    const A = await t.open("index.html", { clock: CLOCK }); const a = await A.locator("main").innerText(); const B = await t.open("index.html", { clock: "2027-01-12T15:00:00Z" }); const b = await B.locator("main").innerText(); ok(a !== b, "page did not change"); return "content moves with the date"; });
  await t.test("E4", "The visitor is told where a wrong date can be reported", async () => { const p = await t.open("index.html", { clock: CLOCK }); ok(await p.locator("a[href*='corrections']").count(), "no link"); const q = await t.open("pages/corrections.html", {}); return (await q.locator("main").innerText()).match(/[^.]*(prototype|not|no)[^.]*\./i)?.[0].trim().slice(0, 130); });
  await t.test("E5", "Nothing leaves the browser during the visit", async () => { const p = await t.open("index.html", { clock: CLOCK }); const out = []; p.on("request", r => { if (!/^(http:\/\/127\.0\.0\.1|blob:|data:)/.test(r.url())) out.push(r.url()); }); await p.waitForTimeout(400); eq(out, []); });
  await t.finish(path.join(__dirname, "results", "no_email_path.json"));
})();
