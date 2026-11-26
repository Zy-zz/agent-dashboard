from pathlib import Path
from shutil import copy2


root = Path(__file__).resolve().parent
source = root / "src"
output = root / "dist"
output.mkdir(exist_ok=True)

css = (source / "style.css").read_text()
model = (source / "model.mjs").read_text().replace("export ", "")
layout = (source / "layout.mjs").read_text().replace("export ", "")
app = "\n".join(
    line for line in (source / "app.js").read_text().splitlines()
    if not line.startswith("import ")
)
html = (source / "index.html").read_text()
html = html.replace('<link rel="stylesheet" href="style.css">', f"<style>{css}</style>")
html = html.replace('<script type="module" src="app.js"></script>', "")
html = html.replace(
    "</body>", f'<script type="module">\n{model}\n{layout}\n{app}\n</script>\n</body>'
)
(output / "index.html").write_text(html)
for name in ("design.html", "design.css"):
    copy2(source / name, output / name)
print("Built dist/index.html and design reference.")
