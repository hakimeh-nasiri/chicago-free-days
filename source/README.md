# Source

The published site is in `../docs`. It is generated, so edit here and rebuild.

| To change | Edit | Then run, in this folder |
|---|---|---|
| Dates | log a check: `python tools/maintain.py week` | `python tools/build_public.py` |
| Museum rules | `data/institutions.json` | same |
| Page text | `tools/build_pages.py` | same |
| Owner, contact, address | `launch_settings.json` | same |
| Look | `styles.css` | same |

`python tools/build_pages.py` refreshes the private preview in this folder. Double-click `index.html` to open it. `?today=2027-02-01` previews another day, on your own computer only.

**Tests:** `npm install --no-save playwright axe-core`, `npx playwright install chromium`, `pip install icalendar tzdata`, then `python tests/run_all.py`. The log is `tests/results/summary.log`. Fictional test data is in `tests/fixtures`; the site never loads it.
