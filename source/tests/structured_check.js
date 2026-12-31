// Every JSON-LD event on the home page must match a record that the page itself lists (date, museum, hours).
const fs = require('fs'), path = require('path'), { chromium } = require('playwright');
(async () => {
  let b; try { b = await chromium.launch(); } catch (e) { b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); }
  const p = await b.newPage(), root = path.resolve(__dirname, '..');
  await p.goto('file://' + root + '/index.html?today=2026-12-28'); await p.waitForTimeout(500);
  while (await p.locator('#more').isVisible()) await p.locator('#more').click();
  const ld = await p.$eval('#structured', n => JSON.parse(n.textContent).itemListElement.map(x => x.item));
  const shown = await p.$$eval('#days .entry', els => els.map(e => ({ id: e.dataset.id, text: e.innerText })));
  const data = fs.readFileSync(path.join(root, 'data/free_days.csv'), 'utf8').trim().split(/\r?\n/);
  const head = data[0].split(','), bad = [];
  const rows = Object.fromEntries(data.slice(1).map(l => { const c = l.match(/("[^"]*"|[^,]*)(,|$)/g).map(x => x.replace(/,$/, '').replace(/^"|"$/g, '')); const r = Object.fromEntries(head.map((h, i) => [h, c[i]])); return [r.record_id, r]; }));
  for (const e of ld) {
    const id = e['@id'].slice(1), r = rows[id], s = shown.find(x => x.id === id);
    if (!r || !s || !s.text.includes(r.institution_name) || !e.startDate.startsWith(r.date) || (r.start_time && !e.startDate.startsWith(r.date + 'T' + r.start_time))) bad.push(id);
  }
  console.log(`${ld.length - bad.length} of ${ld.length} structured events match a visible listing and the data file (${shown.length} listings shown)`);
  console.log(bad.length || !ld.length ? 'FAIL ' + bad.join(' ') : 'PASS');
  console.log(`${bad.length || !ld.length ? 0 : 1} passed, ${bad.length || !ld.length ? 1 : 0} failed`);
  await b.close(); process.exit(bad.length ? 1 : 0);
})();
