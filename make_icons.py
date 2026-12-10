"""Rasterize the geometric kfit mark from the favicon at PWA icon sizes."""
from pathlib import Path
from xml.etree import ElementTree

from PIL import Image, ImageDraw

PUBLIC = Path(__file__).resolve().parent / "public"


def render_icon(size, filename, monochrome=False):
    svg = ElementTree.parse(PUBLIC / "favicon.svg").getroot()
    background = svg.find("{*}rect").get("fill")
    mark = svg.find("{*}g")
    glyph_color = "white" if monochrome else mark.get("fill")
    scale = size * 4 / 96
    image = Image.new("RGBA", (size * 4, size * 4), (0, 0, 0, 0) if monochrome else background)
    draw = ImageDraw.Draw(image)
    for polygon in mark.findall("{*}polygon"):
        points = [tuple(float(n) * scale for n in p.split(",")) for p in polygon.get("points").split()]
        draw.polygon(points, fill=glyph_color)
    image.resize((size, size), Image.Resampling.LANCZOS).save(PUBLIC / filename)


if __name__ == "__main__":
    for size in (192, 512):
        render_icon(size, f"pwa-{size}.png")
