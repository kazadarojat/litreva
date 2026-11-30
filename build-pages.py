"""Publish the local UI and browser storage adapter to GitHub Pages."""
from pathlib import Path
import shutil

root = Path(__file__).resolve().parent
source, destination = root / "static", root / "docs"
destination.mkdir(exist_ok=True)
shutil.copytree(source, destination, dirs_exist_ok=True)
shutil.copyfile(root / "pages" / "browser-api.js", destination / "browser-api.js")

index = destination / "index.html"
html = index.read_text(encoding="utf-8").replace('src="/', 'src="./').replace('href="/', 'href="./')
html = html.replace('<script src="./team.js"></script>', '<script src="./browser-api.js"></script><script src="./team.js"></script>')
index.write_text(html, encoding="utf-8")
fonts = destination / "fonts" / "families.css"
fonts.write_text(fonts.read_text(encoding="utf-8").replace("url(/fonts/", "url(./"), encoding="utf-8")
(destination / ".nojekyll").touch()
