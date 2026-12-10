"""Android paints the non-transparent notification glyph as a silhouette."""
from make_icons import render_icon

if __name__ == "__main__":
    render_icon(96, "badge-96.png", monochrome=True)
