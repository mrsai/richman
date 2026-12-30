"""Build the offline HTML preview from source and local illustration assets."""
import base64
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def embed(path, mime):
    return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode("ascii")


html = (ROOT / "index.html").read_text(encoding="utf-8")
styles = (ROOT / "style.css").read_text(encoding="utf-8")
html = html.replace(
    '<link rel="stylesheet" href="style.css">',
    "<style>" + styles + "</style>",
).replace(
    "assets/home.svg",
    embed(ROOT / "assets/home.svg", "image/svg+xml"),
)
images = {
    p.stem: embed(p, "image/webp")
    for p in sorted((ROOT / "assets").glob("*.webp"))
}
app = "const images=" + json.dumps(images, ensure_ascii=False) + ";\n"
app += (ROOT / "app.js").read_text(encoding="utf-8")
app = app.replace("assets/${name}.webp", "${images[name]}")
for filename, source in [
    ("lessons.js", (ROOT / "lessons.js").read_text(encoding="utf-8")),
    ("learning.js", (ROOT / "learning.js").read_text(encoding="utf-8")),
    ("app.js", app),
]:
    html = html.replace(
        f'<script src="{filename}"></script>',
        "<script>\n" + source.replace("</script", "<\\/script") + "</script>",
    )
(ROOT / "output" / "家庭小富翁.html").write_text(html, encoding="utf-8")
print("Built output/家庭小富翁.html")
