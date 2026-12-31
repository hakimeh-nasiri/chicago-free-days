/* Shared by technical.test.js, a11y.test.js and tools that take screenshots: a local server, a browser and a result log.
   Set CHROME_PATH to use an installed Chrome or Edge instead of Playwright's Chromium. */
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const ROOT = path.resolve(__dirname, "..");
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
exports.ROOT = ROOT;
exports.PAGES = ["index.html", ...["pages", "museums"].flatMap(d => fs.readdirSync(path.join(ROOT, d)).filter(f => f.endsWith(".html")).map(f => d + "/" + f))];
exports.eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m ? m + ": " : ""}expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`.slice(0, 400)); };
exports.ok = (v, m) => { if (!v) throw new Error(m); };
exports.start = async function (name) {
  const server = http.createServer((req, res) => {
    const file = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "text/plain" }); fs.createReadStream(file).pipe(res);
  }).listen(0, "127.0.0.1");
  await new Promise(r => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const results = [];
  /* data: a fixture object, or a function called for each request of the data file. clock: ISO time for a fake device clock. */
  async function open(url, { data, clock, tz = "America/Chicago", width = 1280, height = 900, mobile = false, scale = 1, ctx } = {}) {
    ctx = ctx || await browser.newContext({ acceptDownloads: true, timezoneId: tz, viewport: { width, height }, deviceScaleFactor: scale, hasTouch: mobile, isMobile: mobile });
    const p = await ctx.newPage(); p.problems = [];
    p.on("pageerror", e => p.problems.push(e.message));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.fulfill({ body: "stub" }));       // outside sites are never contacted
    if (data) await ctx.route("**/data/free-days.js*", r => {
      const d = typeof data === "function" ? data() : data;
      return typeof d === "number" ? r.fulfill({ status: d }) : r.fulfill({ contentType: "text/javascript", body: typeof d === "string" ? d : "window.CFD_DATA = " + JSON.stringify(d) + ";" });
    });
    if (clock) await p.clock.install({ time: new Date(clock) });
    await p.goto(base + url); return p;
  }
  async function test(id, title, fn) {
    let status = "PASS", detail;
    try { detail = await fn() || ""; } catch (e) { status = "FAIL"; detail = e.message.split("\n")[0]; }
    for (const c of browser.contexts()) await c.close();
    results.push({ id, title, status, detail }); console.log(status, id, title, detail ? "| " + detail : "");
  }
  async function finish(out) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const failed = results.filter(r => r.status === "FAIL").length;
    fs.writeFileSync(out, JSON.stringify({ suite: name, run_at: new Date().toISOString(), browser: "Chromium " + browser.version(), passed: results.length - failed, total: results.length, results }, null, 1));
    await browser.close(); server.close();
    console.log(`\n${results.length - failed} passed, ${failed} failed`); process.exitCode = failed ? 1 : 0;
  }
  return { base, browser, open, test, finish };
};
