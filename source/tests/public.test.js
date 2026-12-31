/* Builds a throwaway public copy with SAMPLE owner details and checks what would go on the web. Nothing is uploaded.
   Run from the site folder: node tests/public.test.js */
const fs = require("fs"), os = require("os"), path = require("path"), http = require("http"), { spawnSync } = require("child_process");
const { chromium } = require("playwright"), axePath = require.resolve("axe-core/axe.min.js");
const ROOT = path.resolve(__dirname, ".."), TMP = fs.mkdtempSync(path.join(os.tmpdir(), "cfd-")), PUB = path.join(TMP, "public");
const PY = process.platform === "win32" ? "python" : "python3";
const GOOD = { site_address: "https://sample.example/", owner_intro: "SAMPLE INTRO.", contact_email: "sample@example.com", host_name: "Sample Host",
  host_privacy_url: "https://sample.example/privacy", privacy_changed: "2027-01-04", owner_reads_pages: false };
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".txt": "text/plain", ".xml": "application/xml" };
const built = fs.readFileSync(path.join(ROOT, "data/free-days.js"), "utf8").match(/"built":"([\d-]+)"/)[1];
const plus = n => { const d = new Date(built + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
let pass = 0, fail = 0;
const ok = (v, m) => { if (!v) throw new Error(m); };
async function test(name, fn) { try { const d = await fn(); pass++; console.log("PASS", name, d ? "| " + d : ""); } catch (e) { fail++; console.log("FAIL", name, "|", e.message.split("\n")[0]); } }
function build(change, today = built) {
  const f = path.join(TMP, "s.json"); fs.writeFileSync(f, JSON.stringify({ ...GOOD, ...change }));
  return spawnSync(PY, ["tools/build_public.py", PUB], { cwd: ROOT, encoding: "utf8", env: { ...process.env, CFD_SETTINGS: f, CFD_TODAY: today } });
}
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
(async () => {
  await test("Refuses to build without owner, contact, address or date", () => {
    for (const k of ["site_address", "owner_intro", "contact_email", "privacy_changed"]) { const r = build({ [k]: "" }); ok(r.status && r.stderr.includes(k) && !fs.existsSync(PUB), k + " was not required"); }
  });
  await test("Refuses to build when museum pages were last read over 7 days ago", () => { ok(build({}, plus(8)).status, "8 days was accepted"); });
  await test("Builds with complete settings", () => { const r = build({}); ok(r.status === 0, r.stderr); return r.stdout.trim().split("\n").pop().replace(TMP, ""); });
  const files = walk(PUB), rel = files.map(f => path.relative(PUB, f).replace(/\\/g, "/")), pages = rel.filter(f => f.endsWith(".html"));
  await test("Holds public files only", () => { const bad = rel.filter(f => /test|tools|\.csv|\.json|\.py|\.md|node_modules/.test(f)); ok(!bad.length, bad.join()); return rel.length + " files"; });
  await test("Obama Center says booking is required, on its page, the rules table and the calendar data", () => {
    const t = f => fs.readFileSync(path.join(PUB, f), "utf8");
    ok(/Free Day tickets must be acquired online/.test(t("museums/obama.html")), "museum page"); ok(/obama\.html">[^<]*<\/a><\/th><td>Required</.test(t("pages/how-it-works.html")), "table");
    const o = JSON.parse(t("data/free-days.js").match(/= (.*);\s*$/s)[1]).museums.find(m => m.id === "obama"); ok(o.booking_need === "required" && !/encourages/.test(JSON.stringify(o)), "data");
  });
  const server = http.createServer((q, r) => { let p = decodeURIComponent(new URL(q.url, "http://x").pathname); if (p.endsWith("/")) p += "index.html"; let f = path.join(PUB, p), code = 200;
    if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { f = path.join(PUB, "404.html"); code = 404; } r.writeHead(code, { "Content-Type": TYPES[path.extname(f)] || "text/plain" }); fs.createReadStream(f).pipe(r); }).listen(0, "127.0.0.1");
  await new Promise(r => server.once("listening", r)); const base = `http://127.0.0.1:${server.address().port}/`, b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const ctx = await b.newContext({ timezoneId: "America/Chicago" }), p = await ctx.newPage(), out = [], errs = []; await p.clock.install({ time: new Date(built + "T18:00:00Z") });
  p.on("request", q => { if (!q.url().startsWith(base) && !/^(data|blob):/.test(q.url())) out.push(q.url()); }); p.on("pageerror", e => errs.push(e.message));
  await test("Every page loads, links resolve, and automated accessibility rules pass", async () => {
    const bad = []; let links = 0;
    for (const f of pages) { await p.goto(base + f); await p.addScriptTag({ path: axePath }); const r = await p.evaluate(() => axe.run()); r.violations.forEach(v => bad.push(f + ": " + v.id));
      for (const h of await p.$$eval("a[href]", a => a.map(x => x.href))) if (h.startsWith(base)) { links++; if (!fs.existsSync(path.join(PUB, new URL(h).pathname))) bad.push(f + " -> " + h); } }
    ok(!bad.length, bad.join("; ")); return `${pages.length} pages, ${links} internal links`;
  });
  await test("A mistyped deep address shows a working error page", async () => { const r = await p.goto(base + "museums/x/y.html"); ok(r.status() === 404, "status"); await p.click("main a"); ok(p.url().includes("/index.html#calendar"), p.url()); ok(await p.locator(".entry").count(), "no entries"); });
  await test("Works in a repository subfolder, as on github.io, error page included", async () => {
    const r = build({ site_address: "https://sample.example/repo/" }); ok(r.status === 0, r.stderr);
    const sub = path.join(TMP, "sub"); fs.mkdirSync(sub); fs.renameSync(PUB, path.join(sub, "repo"));
    const s2 = http.createServer((q, w) => { const u = decodeURIComponent(new URL(q.url, "http://x").pathname); let f = path.join(sub, u.endsWith("/") ? u + "index.html" : u), code = 200;
      if (!f.startsWith(sub) || !fs.existsSync(f)) { f = path.join(sub, "repo/404.html"); code = 404; } w.writeHead(code, { "Content-Type": TYPES[path.extname(f)] || "text/plain" }); fs.createReadStream(f).pipe(w); }).listen(0, "127.0.0.1");
    await new Promise(r => s2.once("listening", r)); const b2 = `http://127.0.0.1:${s2.address().port}/repo/`, q = await ctx.newPage(), bad = []; await q.clock.install({ time: new Date(built + "T18:00:00Z") });
    q.on("response", x => { if (x.status() >= 400 && !x.url().endsWith("y.html")) bad.push(x.url()); });
    await q.goto(b2 + "museums/x/y.html"); ok(await q.evaluate(() => getComputedStyle(document.querySelector(".topnote")).color) === "rgb(255, 255, 255)", "error page has no styles");
    await q.click("main a"); ok(await q.locator(".entry").count(), "no entries"); await q.goto(b2 + "museums/obama.html"); ok(await q.locator(".entry").count(), "museum page empty"); await q.close(); s2.close(); ok(!bad.length, bad.join());
  });
  await test("Pages load nothing from other companies and raise no script errors", () => { ok(!out.length, out.join()); ok(!errs.length, errs.join()); });
  await b.close(); server.close(); fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
