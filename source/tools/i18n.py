"""Translate the finished English pages. Used by build_public.py for each language in launch_settings.json "languages".

source/i18n/LANG.json holds "meta" (direction, months, clock words) and "text" (English text -> translation).
The English text is the key. When an English rule changes, its old translation no longer matches, so the page shows
the new English rule until someone translates it. A changed rule can never sit behind an outdated translation.

See what still needs translating:  python tools/i18n.py            (all languages)
"""
import json, re, sys
from html import escape, unescape
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NAMES = {"en": "English", "es": "Español", "fa": "فارسی", "ar": "العربية", "ur": "اردو", "zh": "中文"}
MONTHS = ("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")
WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
FIELDS = ("name", "short", "summary", "proof", "booking", "catch", "held_why")
INLINE = {"a", "b", "strong", "br", "span"}
TOKEN = re.compile(r"(<!--.*?-->|<script.*?</script>|<[^>]+>)", re.S)
DATE = re.compile(rf"\b({'|'.join(MONTHS)}) (\d+), (\d{{4}})")
CLOCK = r"(\d+)(?::(\d\d))? ([ap])\.m\."


def script_strings():
    """Every English string that script.js passes to t()."""
    code, keys = (ROOT / "script.js").read_text("utf-8"), set()
    for m in re.finditer(r"\bt\(", code):
        depth, k, quote, arg = 0, m.end() - 1, False, ""
        while True:
            c = code[k]
            if quote:
                if c == "\\": arg += code[k:k + 2]; k += 2; continue
                quote = c != '"'
            elif c == '"': quote = True
            elif c == "(": depth += 1
            elif c == ")":
                depth -= 1
                if not depth: break
            elif c == "," and depth == 1: break
            arg += c; k += 1
        arg = re.sub(r'[=!]== "[^"]*"', "", arg)
        keys |= set(re.findall(r'"((?:[^"\\]|\\.)*)"', arg))
    return keys | set(re.findall(r'"([^"]+)"', re.search(r"var NEED = \{(.*?)\};", code)[1]))


class Language:
    def __init__(self, code):
        d = json.loads((ROOT / "i18n" / f"{code}.json").read_text("utf-8"))
        self.code, self.meta, self.text, self.missing, self.used = code, d["meta"], d["text"], [], set()
        self.museums = json.loads((ROOT / "data/institutions.json").read_text("utf-8"))
        self.areas = {m["area"] for m in self.museums}

    def tr(self, en):
        self.used.add(en)
        if en in self.text: return self.text[en]
        if en not in self.missing: self.missing.append(en)
        return None

    def digits(self, s):
        return str(s).translate({48 + i: c for i, c in enumerate(self.meta.get("digits", "0123456789"))})

    def date(self, month, day, year):
        return self.digits(self.meta["date"].format(d=day, m=self.meta["months"][MONTHS.index(month)], y=year))

    def clock(self, h, m, half):
        h = int(h) % 12 + (12 if half == "p" else 0)
        c = self.meta["clock"]
        return self.digits((c["minute"] if m else c["hour"]).format(p=next(w for end, w in c["parts"] if h < end), t=f"{h % 12 or 12}" + (f":{m}" if m else "")))

    def plain(self, en, extra):
        """One run of text. Names, dates and addresses are lifted out first, so one translation serves every museum."""
        en = en.strip()
        if not re.search(r"[A-Za-z]", en) or en in self.areas: return en          # neighborhood names stay as on maps and signs
        if en in self.text: self.used.add(en); return self.text[en]
        s = re.fullmatch(rf"({'|'.join(WEEKDAYS)}), (\w+) (\d+), (\d{{4}}), (?:(?:{CLOCK} to |(until ))?{CLOCK}|hours not confirmed)", en)
        if s:
            g = s.groups(); end = self.clock(*g[8:11]) if g[8] else None
            span = (self.tr("{a} to {b}") or "{a}-{b}").format(a=self.clock(*g[4:7]), b=end) if g[4] else (self.tr("Until {b}") or "{b}").format(b=end) if end else self.tr("Hours not confirmed. Check with the museum.")
            return f"{self.meta['weekdays'][WEEKDAYS.index(g[0])]}{self.meta['comma']}{self.date(*g[1:4])}{self.meta['comma']}{span}"
        values, key = {}, en
        for k, v in sorted(extra.items(), key=lambda x: -len(x[1])):
            if v and v in key: key = key.replace(v, "{" + k + "}"); values[k] = v
        if DATE.search(key): values["date"] = self.date(*DATE.search(key).groups()); key = DATE.sub("{date}", key)
        for m in sorted(self.museums, key=lambda m: -len(m["name"])):
            if key != m["name"] and m["name"] in key and key.replace(m["name"], "{m}") in self.text:
                key = key.replace(m["name"], "{m}"); values["m"] = self.text.get(m["name"], m["name"]); break
        if re.fullmatch(r"\{(email|host)\}", key): return values[key[1:-1]]
        out = self.tr(key)
        if out is None: return en
        for k, v in values.items(): out = out.replace("{" + k + "}", v)
        return out

    def run(self, parts, extra):
        """A run of text and inline tags. Tags become <1>..</1> in the key, so a translation can move a link in its sentence."""
        lead, tail = [], []
        body = list(parts)
        while body and not re.search(r"[A-Za-z]", "".join(p for p in body if not p.startswith("<"))): return "".join(parts)
        while body and (not body[0].strip()): lead.append(body.pop(0))
        while body and (not body[-1].strip()): tail.insert(0, body.pop())
        while len(body) > 2 and body[0].startswith("<") and not body[0].startswith("</"):    # one tag round everything
            name, depth = re.match(r"<(\w+)", body[0])[1], 0
            for i, p in enumerate(body):
                if re.match(rf"<{name}\b", p): depth += 1
                elif p == f"</{name}>":
                    depth -= 1
                    if not depth: break
            if name == "br" or i != len(body) - 1: break
            lead.append(body.pop(0)); tail.insert(0, body.pop())
        tags, stack, key = {}, [], ""
        for p in body:
            if p.startswith("</"): t = "/" + stack.pop()
            elif p.startswith("<"):
                t = str(sum(not k.startswith("/") for k in tags) + 1)
                if not p.startswith("<br"): stack.append(t)
            else: key += unescape(p); continue
            tags[t] = p; key += f"<{t}>"
        out = self.plain(re.sub(r"\s+", " ", key), extra)
        out = "".join(tags.get(x[1:-1], x) if re.fullmatch(r"</?\d+>", x) else escape(x, quote=False) for x in re.split(r"(</?\d+>)", out))
        return "".join(lead) + out + "".join(tail)

    def page(self, html, path, extra, museum=None):
        """English page in, translated page out. Shared files sit one folder further up; pages keep their own relative links."""
        out, buf = [], []
        def flush():
            if buf: out.append(self.run(buf, extra)); buf.clear()
        for p in TOKEN.split(html):
            if not p: continue
            name = re.match(r"</?(\w+)", p)
            if not p.startswith("<") or (name and name[1] in INLINE): buf.append(self.attributes(p, extra) if p.startswith("<") else p)
            else: flush(); out.append(self.attributes(p, extra))
        flush()
        html, site = "".join(out), extra["site"]
        html = html.replace('<html lang="en">', f'<html lang="{self.meta["lang"]}" dir="{self.meta["dir"]}">')
        html = re.sub(r'((?:href|src)=")((?:\.\./)*)((?:assets/|data/|styles\.css|script\.js|analytics\.js))', r"\1\2../\3", html)
        for tag in ('rel="canonical" href="', 'property="og:url" content="'): html = html.replace(tag + site, f"{tag}{site}{self.code}/")
        html = html.replace('<p class="area">', '<p class="area" lang="en">')
        if museum: html = html.replace("</h1>", f'</h1><p class="original" lang="en" dir="ltr">{escape(museum)}</p>', 1)
        up = "../" * (path.count("/") + 1)
        return re.sub(r'(<script src="[^"]*analytics\.js)', rf'<script src="{up}data/{self.code}.js" defer></script>\n\1', html, count=1)

    def attributes(self, tag, extra):
        def one(m): return f'{m[1]}"{escape(self.plain(unescape(m[2]), extra))}"'
        if tag.startswith("<meta"):
            return re.sub(r'(content=)"([^"]*)"', one, tag) if re.search(r'name="description"|og:title|og:description', tag) else tag
        return re.sub(r'((?:aria-label|title|alt)=)"([^"]*)"', one, tag)

    def script(self, notes):
        """The file that gives script.js its translations."""
        ui = {k: v for k in sorted(script_strings()) if (v := self.tr(k))}
        museums = {m["id"]: {f: v for f in FIELDS if m.get(f) and (v := self.tr(m[f]))} for m in self.museums}
        data = {"locale": self.meta["locale"], "clock": self.meta["clock"], "dayFirst": self.meta["day_first"], "comma": self.meta["comma"], "stop": self.meta["stop"], "dayWord": self.meta["day_word"], "ui": ui, "museums": museums,
                "notes": {n: v for n in sorted(notes) if n and (v := self.tr(n))}}
        return "// Generated by tools/i18n.py from i18n/. Do not edit by hand.\nwindow.CFD_I18N = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n"


if __name__ == "__main__":          # a trial build in a temporary folder prints every text that has no translation
    import os, subprocess, tempfile
    with tempfile.TemporaryDirectory() as t:
        s = json.loads((ROOT / "launch_settings.json").read_text("utf-8-sig"))
        s["languages"] = sorted(p.stem for p in (ROOT / "i18n").glob("*.json"))
        (Path(t) / "s.json").write_text(json.dumps(s), "utf-8")
        sys.exit(subprocess.run([sys.executable, str(ROOT / "tools/build_public.py"), str(Path(t) / "out")], env={**os.environ, "CFD_SETTINGS": str(Path(t) / "s.json")}).returncode)
