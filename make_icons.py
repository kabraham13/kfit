"""Rasterize the SVG app mark on Linux using gdk-pixbuf-thumbnailer."""
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory
from xml.etree import ElementTree

PUBLIC = Path(__file__).resolve().parent / "public"


def render_icon(size, filename, monochrome=False):
    source = PUBLIC / "favicon.svg"
    with TemporaryDirectory() as directory:
        if monochrome:
            svg = ElementTree.parse(source)
            root = svg.getroot()
            root.remove(root.find("{*}rect"))
            for element in root.iter():
                for attr in ("stroke", "fill"):
                    if element.get(attr, "none") != "none":
                        element.set(attr, "white")
            source = Path(directory) / "badge.svg"
            svg.write(source)
        run(["gdk-pixbuf-thumbnailer", "-s", str(size), source, PUBLIC / filename], check=True)


if __name__ == "__main__":
    for size in (192, 512):
        render_icon(size, f"pwa-{size}.png")
