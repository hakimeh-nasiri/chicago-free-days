# Chicago Free Days

A guide to free museum days in Chicago: which museum is free on the day you have, who qualifies, what proof to bring and whether to book.

**Live site:** https://hakimeh-nasiri.github.io/chicago-free-days/

## The problem
Free-day lists get copied from site to site, and mistakes travel with them. Most lists also leave out the rules that turn people away at the door, such as proof of Illinois residency or a ticket that must be booked online.

## What it does
- Shows a date only after it was read on the museum's own page, with a link and the day it was read.
- Filters by residency, weekend, late opening, date and museum.
- Adds a free day to a calendar, with the proof and booking rules in the entry.
- Pauses its own calendar buttons when a museum's page is overdue for a recheck.
- Reads in English, Spanish, Persian, Arabic, Urdu and Simplified Chinese, right to left where the language needs it. If an English rule changes, the old translation is dropped and the new rule shows in English until it is translated.
- Stores nothing about visitors: no accounts, analytics or outside scripts.

## How it is kept true
`source/tools/maintain.py` lists the pages due each Monday and logs every read in `source/data/source_checks.csv`. A date moves only when the live page was opened. A search result or a stored copy does not count.

## How it was made
Built with AI assistance. The museum pages have been read with an AI tool so far, and every read is logged with who made it.

The Spanish, Persian, Arabic, Urdu and Chinese texts were translated with an AI tool. They were then translated back into English with a Mozilla engine, and the most important sentences also with Google and Microsoft, and compared with the original. No professional translator has reviewed them. They are in `source/i18n/`.

## Folders
| Folder | Contents |
|---|---|
| `docs/` | The published site, plain HTML, CSS and JavaScript |
| `source/` | Data, page builder, maintenance tool and tests |

Not affiliated with any museum or the City of Chicago.

## License
Code and original text: [MIT](LICENSE), Copyright (c) 2026 Hakimeh Nasiri.

Not covered by the MIT license:
- **Fonts** in `assets/fonts` stay under the SIL Open Font License, with their license files beside them.
- **Museum names and linked pages** belong to the museums. The dates and rules are facts read from those pages on the day shown. They change, so check the museum's page before you rely on them.
