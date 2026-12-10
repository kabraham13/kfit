from PIL import Image, ImageDraw

def create_header_dumbbell_icon(size, filename):
    # Render at 4x resolution for supersampled anti-aliasing
    scale = 4
    high_res_size = size * scale

    # Solid obsidian background (#0a0a0b)
    img = Image.new("RGBA", (high_res_size, high_res_size), (10, 10, 11, 255))
    draw = ImageDraw.Draw(img)

    # Surface card (#131316) with hairline border (#27272a)
    margin = int(high_res_size * 0.05)
    box = [(margin, margin), (high_res_size - margin, high_res_size - margin)]
    radius = int(high_res_size * 0.22)
    border_w = max(2, int(high_res_size * 0.022))

    draw.rounded_rectangle(
        box,
        radius=radius,
        fill=(19, 19, 22, 255),
        outline=(39, 39, 42, 255),
        width=border_w,
    )

    # Draw Rotated Dumbbell (-45 deg): white bar & inner plates, amber outer plates
    db_img = Image.new("RGBA", (high_res_size, high_res_size), (0, 0, 0, 0))
    db_draw = ImageDraw.Draw(db_img)

    center = high_res_size / 2.0
    bar_len = high_res_size * 0.44
    bar_thick = int(high_res_size * 0.058)

    white = (244, 244, 245, 255)
    amber = (245, 158, 11, 255)

    # Horizontal bar
    db_draw.line(
        [(center - bar_len / 2.0, center), (center + bar_len / 2.0, center)],
        fill=white,
        width=bar_thick,
    )

    plate_w = int(high_res_size * 0.058)
    plate_h = int(high_res_size * 0.26)
    plate_r = int(high_res_size * 0.02)

    p1 = (center - bar_len / 2.0, center)
    p2 = (center + bar_len / 2.0, center)

    # Outer plates (amber)
    db_draw.rounded_rectangle(
        [(p1[0] - plate_w / 2.0, p1[1] - plate_h / 2.0), (p1[0] + plate_w / 2.0, p1[1] + plate_h / 2.0)],
        radius=plate_r,
        fill=amber,
    )
    db_draw.rounded_rectangle(
        [(p2[0] - plate_w / 2.0, p2[1] - plate_h / 2.0), (p2[0] + plate_w / 2.0, p2[1] + plate_h / 2.0)],
        radius=plate_r,
        fill=amber,
    )

    # Inner plates (white)
    inner_h = int(high_res_size * 0.19)
    offset = high_res_size * 0.082
    db_draw.rounded_rectangle(
        [(p1[0] + offset - plate_w / 2.0, p1[1] - inner_h / 2.0), (p1[0] + offset + plate_w / 2.0, p1[1] + inner_h / 2.0)],
        radius=plate_r,
        fill=white,
    )
    db_draw.rounded_rectangle(
        [(p2[0] - offset - plate_w / 2.0, p2[1] - inner_h / 2.0), (p2[0] - offset + plate_w / 2.0, p2[1] + inner_h / 2.0)],
        radius=plate_r,
        fill=white,
    )

    rotated_db = db_img.rotate(-45, resample=Image.BICUBIC, center=(center, center))
    img.paste(rotated_db, (0, 0), rotated_db)

    final_img = img.resize((size, size), Image.Resampling.LANCZOS)
    final_img.save(filename, "PNG")
    print(f"Generated {filename} ({size}x{size})")

create_header_dumbbell_icon(192, "public/pwa-192.png")
create_header_dumbbell_icon(512, "public/pwa-512.png")
