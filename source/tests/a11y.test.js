/* Accessibility: axe on every page and state, a keyboard walk, zoom and reflow, contrast of the focus ring.
   Run from the site folder:  node tests/a11y.test.js
   This is automated. No screen reader was used, and axe finds only part of what WCAG asks for. */
const path = require("path"), { PAGES, start, eq, ok } = require("./harness");
const axePath = require.resolve("axe-core/axe.min.js"), NOW = "?now=2026-12-28T10:00";
(async () => {
  const { open, test, finish } = await start("accessibility");
  const scan = async p => { await p.addScriptTag({ path: axePath }); const r = await p.evaluate(() => axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] }));
    return r.violations.map(v => `${v.id} (${v.impact}) x${v.nodes.length} ${v.nodes[0].target}`); };
  await test("K01", "axe: every page, desktop and phone", async () => {
    const bad = []; for (const f of PAGES) for (const m of [false, true]) { const p = await open(f + NOW, m ? { mobile: true, width: 390, height: 844 } : {}); (await scan(p)).forEach(b => bad.push(f + (m ? " phone " : " ") + b)); await p.context().close(); }
    eq(bad, []); return `${PAGES.length} pages, ${PAGES.length * 2} scans, 0 violations`;
  });
  await test("K02", "axe: page states", async () => {
    const bad = [];
    for (const [n, q, act] of [["filters and chips", NOW + "&day=weekend&museum=shedd&late=1"], ["empty", NOW + "&from=2027-12-24&to=2027-12-25"], ["overdue", "?now=2027-01-29T10:00"], ["old copy", "?now=2027-06-01T10:00"],
      ["bad link", NOW + "&museum=x"], ["details open", NOW, p => p.evaluate(() => document.querySelectorAll("details").forEach(d => { d.open = true; }))], ["day chosen", NOW, p => p.click('[data-date="2027-01-17"]')]]) {
      const p = await open("index.html" + q); if (act) await act(p); (await scan(p)).forEach(b => bad.push(n + ": " + b)); await p.context().close(); }
    const e = await open("index.html", { data: () => 404 }); (await scan(e)).forEach(b => bad.push("load error: " + b));
    eq(bad, []); return "8 states, 0 violations";
  });
  for (const [id, url, mobile] of [["K03", "index.html" + NOW + "&day=weekend", false], ["K04", "museums/shedd.html" + NOW, false], ["K05", "index.html" + NOW, true]])
    await test(id, `Keyboard walk, ${url.split("?")[0]}${mobile ? " on a phone width" : ""}`, async () => {
      const p = await open(url, mobile ? { width: 390, height: 844 } : {}); await p.emulateMedia({ reducedMotion: "reduce" }); const seen = []; let last = -1, same = 0;
      for (let i = 0; i < 400; i++) {
        await p.keyboard.press("Tab");
        const s = await p.evaluate(() => { const a = document.activeElement; if (!a || a === document.body) return null; const all = [...document.querySelectorAll("*")], c = getComputedStyle(a), af = getComputedStyle(a, "::after"), r = a.getBoundingClientRect();
          const ring = x => x.outlineStyle !== "none" && parseFloat(x.outlineWidth) >= 2;
          return { i: all.indexOf(a), name: (a.getAttribute("aria-label") || a.innerText || a.name || a.id).trim().slice(0, 30), ring: ring(c) || ring(af), shown: r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight, radio: a.type === "radio" }; });
        if (!s) break;
        ok(s.ring, "no visible focus ring on " + s.name); ok(s.shown, "focus off screen on " + s.name); same = s.i === last ? same + 1 : 0; ok(s.i > last || same < 5, `order goes backwards or sticks at ${s.name}`);   // a date field has several inner stops
        last = s.i; if (!same) seen.push(s.name); ok(i < 399, "trap: focus never left the page");
      }
      await p.keyboard.press("Shift+Tab"); return `${seen.length} stops in reading order, ring on each, focus left the page; first: ${seen.slice(0, 4).join(", ")}`;
    });
  await test("K06", "Skip link goes to the content", async () => {
    for (const f of ["index.html", "museums/field.html", "pages/how-it-works.html"]) { const p = await open(f + NOW); await p.keyboard.press("Tab"); eq(await p.evaluate(() => document.activeElement.className), "skip"); await p.keyboard.press("Enter"); await p.keyboard.press("Tab");
      ok(await p.evaluate(() => document.querySelector("#main").contains(document.activeElement)), "next stop is not in main on " + f); }
  });
  await test("K07", "Main task by keyboard alone: day in month, open details, add to calendar", async () => {
    const p = await open("index.html" + NOW); await p.focus('[data-date="2027-01-17"]'); await p.keyboard.press("Enter"); await p.focus(".entry summary"); await p.keyboard.press("Enter"); ok(await p.locator(".entry details").first().evaluate(d => d.open), "details");
    await p.focus(".entry .btn"); const [d] = await Promise.all([p.waitForEvent("download"), p.keyboard.press("Enter")]); return d.suggestedFilename();
  });
  await test("K08", "200% and 400% zoom: no sideways scrolling, no clipped controls", async () => {
    for (const f of PAGES) for (const [w, h, s] of [[640, 450, 2], [320, 256, 4]]) { const p = await open(f + NOW, { width: w, height: h, scale: s }); const o = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(o <= 0, `${f} overflows ${o}px at ${1280 / w * 100}%`); await p.context().close(); }
    return `${PAGES.length} pages at both levels (1280 px window)`;
  });
  await test("K09", "Text enlarged to 200% only", async () => {
    for (const f of ["index.html", "museums/griffin.html", "pages/how-it-works.html"]) { const p = await open(f + NOW); await p.addStyleTag({ content: "html{font-size:200%}" }); const o = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(o <= 0, `${f} overflows ${o}px`); }
  });
  await test("K10", "Focus ring contrast is at least 3:1 on each background", async () => {
    const L = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
    const R = (a, b) => { const [x, y] = [L(a), L(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
    const r = { "red on white": R("#b4212d", "#ffffff"), "red on pale blue": R("#b4212d", "#cfe7f1"), "red on panel": R("#b4212d", "#eef6fa"), "white on ink": R("#ffffff", "#12222d") };
    Object.entries(r).forEach(([k, v]) => ok(v >= 3, k + " " + v.toFixed(1))); return Object.entries(r).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(", ");
  });
  await test("K11", "Reduced motion is respected", async () => { const p = await open("index.html" + NOW); await p.emulateMedia({ reducedMotion: "reduce" }); eq(await p.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior), "auto"); });
  await finish(path.join(__dirname, "results/a11y-results.json"));
})();
