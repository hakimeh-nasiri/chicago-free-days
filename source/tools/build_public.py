"""Make the folder that goes on the web: only public files, no banner, no tests, tools or working data.

1. Fill in launch_settings.json:
     site_address       the full public address, ending in /   e.g. https://NAME.pages.dev/ or https://USER.github.io/REPOSITORY/
     owner_intro        one or two sentences shown on the About page: who runs the guide
     contact_email      an address somebody reads (it will be public)
     privacy_changed    the date you publish, YYYY-MM-DD
     languages          optional, translated copies to publish: any of "es", "fa", "ar", "ur", "zh" (texts in i18n/, see tools/i18n.py)
     owner_reads_pages  true only when a person really rereads the museum pages each Monday
2. Run from the site folder:  python tools/build_public.py [output folder, default ../docs]
3. Commit the docs folder. The host publishes it. This script never uploads anything.

It stops if a setting is missing, if a private note is left in any page, or if the museum pages were last read over 7 days ago.
"""
import json, os, re, shutil, subprocess, sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main():
    dest = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT.parent / "docs"
    s = json.loads((Path(os.environ.get("CFD_SETTINGS") or ROOT / "launch_settings.json")).read_text("utf-8-sig"))
    need = [k for k in ("site_address", "owner_intro", "contact_email", "host_name", "host_privacy_url", "privacy_changed") if not str(s.get(k, "")).strip()]
    if need: sys.exit("Not built. Fill in launch_settings.json: " + ", ".join(need))
    if not re.fullmatch(r"https://[^\s/]+(/\S*)?/", s["site_address"]): sys.exit("Not built. site_address must start with https:// and end with /")
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", s["contact_email"]): sys.exit("Not built. contact_email does not look like an email address.")
    try: date.fromisoformat(s["privacy_changed"])
    except ValueError: sys.exit("Not built. privacy_changed must be a date such as 2027-01-04.")
    s.setdefault("owner_reads_pages", False)
    for c in s.setdefault("languages", []):
        if not (ROOT / "i18n" / f"{c}.json").exists(): sys.exit(f"Not built. No translation file for language {c}.")

    run = lambda f, **env: subprocess.run([sys.executable, str(ROOT / "tools" / f)], check=True, env={**os.environ, **env})
    run("build_data.py")
    text = (ROOT / "data/free-days.js").read_text("utf-8")
    built = date.fromisoformat(re.search(r'"built":"([\d-]+)"', text)[1])
    today = date.fromisoformat(os.environ["CFD_TODAY"]) if os.environ.get("CFD_TODAY") else date.today()
    if (today - built).days > 7: sys.exit(f"Not built. The museum pages were last read on {built}. Reread them first: python tools/maintain.py week")

    if dest.exists():
        if not (dest / "index.html").exists() and any(dest.iterdir()): sys.exit(f"Not built. {dest} holds other files.")
        shutil.rmtree(dest)
    (dest / "data").mkdir(parents=True)
    for f in ("styles.css", "script.js", "analytics.js", "data/free-days.js"): shutil.copy2(ROOT / f, dest / f)
    shutil.copytree(ROOT / "assets", dest / "assets")
    run("build_pages.py", CFD_PUBLIC=json.dumps(s), CFD_OUT=str(dest))
    (dest / ".nojekyll").write_text("", "utf-8")            # GitHub Pages: serve the files as they are
    pages = sorted(p for p in dest.rglob("*.html"))
    (dest / "robots.txt").write_text(f"User-agent: *\nAllow: /\nSitemap: {s['site_address']}sitemap.xml\n", "utf-8")
    urls = "".join(f"<url><loc>{s['site_address']}{re.sub('(^|/)index.html$', r'\1', p.relative_to(dest).as_posix())}</loc><lastmod>{built}</lastmod></url>" for p in pages if p.name != "404.html")
    (dest / "sitemap.xml").write_text(f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{urls}</urlset>\n', "utf-8")

    bad = [f"{p.name}: {w}" for p in pages for w in ('class="todo"', "efore launch", "Private prototype", "prototype", "working name") if w in p.read_text("utf-8")]
    bad += [p.name for p in pages if "noindex" in p.read_text("utf-8") and p.name != "404.html"]
    if bad: sys.exit("Not ready, private text left in: " + "; ".join(bad))
    print(f"Ready in {dest} ({sum(1 for p in dest.rglob('*') if p.is_file())} files, {len(pages)} pages, dates read on {built}). Nothing was published.")


if __name__ == "__main__":
    main()
