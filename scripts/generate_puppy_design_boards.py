from pathlib import Path
import math
import random

from PIL import Image, ImageDraw, ImageFilter, ImageFont


ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "concepts" / "forest-puppy"
SPRITE_DIR = ROOT / "public" / "sprites" / "forest-dog"

SCALE = 2
W, H = 1600, 1000
random.seed(29)


def rgba(color):
    return tuple(color)


def s(points, ox=0, oy=0, scale=1.0):
    return [
        (
            int((x * scale + ox) * SCALE),
            int((y * scale + oy) * SCALE),
        )
        for x, y in points
    ]


def box(x0, y0, x1, y1, ox=0, oy=0, scale=1.0):
    return tuple(
        int(v * SCALE)
        for v in (
            x0 * scale + ox,
            y0 * scale + oy,
            x1 * scale + ox,
            y1 * scale + oy,
        )
    )


def layer(size=(W * SCALE, H * SCALE)):
    return Image.new("RGBA", size, (0, 0, 0, 0))


def paper_shape(draw, points, fill, outline=(255, 248, 226, 190), width=3, ox=0, oy=0, scale=1.0):
    draw.polygon(s(points, ox, oy, scale), fill=fill)
    draw.line(s(points + [points[0]], ox, oy, scale), fill=outline, width=max(1, int(width * SCALE * scale)), joint="curve")


def ellipse(draw, xy, fill, outline=(255, 248, 226, 180), width=3, ox=0, oy=0, scale=1.0):
    draw.ellipse(box(*xy, ox=ox, oy=oy, scale=scale), fill=fill, outline=outline, width=max(1, int(width * SCALE * scale)))


def tuft_points(x, y, r, tilt=0.0):
    pts = []
    for k in range(9):
        a = math.pi + k * math.pi / 8 + tilt
        rr = r * (0.58 if k % 2 else 1.0)
        pts.append((x + math.cos(a) * rr, y + math.sin(a) * rr * 0.72))
    pts.append((x + r * 0.95, y + r * 0.42))
    pts.append((x - r * 0.95, y + r * 0.42))
    return pts


def draw_background(img, palette):
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, W * SCALE, H * SCALE), fill=palette["paper"])

    for i in range(0, W, 46):
        alpha = 9 if i % 92 else 14
        d.line(((i * SCALE, 0), (i * SCALE, H * SCALE)), fill=(120, 100, 82, alpha), width=1)
    for j in range(0, H, 46):
        alpha = 8 if j % 92 else 13
        d.line(((0, j * SCALE), (W * SCALE, j * SCALE)), fill=(120, 100, 82, alpha), width=1)

    d.rounded_rectangle(
        (54 * SCALE, 54 * SCALE, (W - 54) * SCALE, (H - 54) * SCALE),
        radius=34 * SCALE,
        outline=palette["border"],
        width=3 * SCALE,
    )
    d.rounded_rectangle(
        (78 * SCALE, 78 * SCALE, (W - 78) * SCALE, (H - 78) * SCALE),
        radius=24 * SCALE,
        outline=(255, 245, 205, 70),
        width=1 * SCALE,
    )


def glow_blob(img, x, y, rx, ry, color, alpha=85):
    g = layer()
    gd = ImageDraw.Draw(g)
    gd.ellipse(box(x - rx, y - ry, x + rx, y + ry), fill=(*color, alpha))
    img.alpha_composite(g.filter(ImageFilter.GaussianBlur(26 * SCALE)))


def draw_puppy(img, ox, oy, scale=0.55, pose="low", mood="sad", glow=(82, 255, 220), ghost=False, day=False):
    body_alpha = 138 if ghost else (230 if day else 198)
    ear_alpha = 120 if ghost else (226 if day else 168)
    fur = (246, 243, 226, body_alpha) if not day else (252, 248, 232, 246)
    outline = (255, 250, 232, 150 if ghost else 210)

    if pose == "curl":
        body = [
            (150, 488), (198, 446), (282, 418), (370, 416), (448, 352),
            (570, 302), (720, 286), (850, 318), (948, 388), (994, 466),
            (952, 526), (820, 558), (636, 560), (456, 548), (292, 526), (180, 506),
        ]
        head = [(82, 506), (54, 482), (64, 450), (112, 426), (180, 428), (248, 456), (262, 492), (204, 518), (124, 522)]
        ear = [(512, 350), (562, 238), (682, 178), (810, 190), (920, 250), (982, 350), (954, 452), (836, 480), (704, 440), (586, 386)]
    elif pose == "alert":
        body = [
            (128, 486), (176, 446), (246, 422), (332, 420), (404, 374),
            (506, 330), (628, 304), (760, 310), (874, 354), (982, 420),
            (1060, 472), (1018, 512), (870, 538), (688, 542), (494, 536), (300, 518), (154, 500),
        ]
        head = [(70, 488), (46, 456), (72, 420), (130, 396), (214, 404), (286, 434), (306, 474), (250, 506), (142, 508)]
        ear = [(574, 312), (634, 210), (748, 166), (858, 186), (928, 250), (942, 336), (882, 414), (760, 420), (650, 366)]
    else:
        body = [
            (112, 486), (158, 450), (232, 428), (322, 424), (392, 384),
            (496, 340), (626, 324), (760, 334), (870, 376), (972, 432),
            (1084, 482), (1036, 520), (884, 542), (686, 546), (480, 542), (278, 526), (140, 504),
        ]
        head = [(62, 512), (34, 494), (34, 466), (78, 438), (150, 428), (232, 438), (270, 468), (236, 504), (138, 520)]
        ear = [(622, 332), (670, 226), (784, 186), (902, 204), (966, 276), (960, 372), (898, 442), (780, 432), (690, 386)]

    mask = Image.new("L", img.size, 0)
    md = ImageDraw.Draw(mask)
    md.polygon(s(body, ox, oy, scale), fill=215)
    md.polygon(s(head, ox, oy, scale), fill=215)
    if not day:
        g = layer(img.size)
        gd = ImageDraw.Draw(g)
        gd.bitmap((0, 0), mask, fill=(*glow, 110 if not ghost else 145))
        img.alpha_composite(g.filter(ImageFilter.GaussianBlur(int(32 * SCALE * scale))))

    d = ImageDraw.Draw(img)
    paper_shape(d, body, fur, outline=outline, width=4, ox=ox, oy=oy, scale=scale)
    paper_shape(d, head, (250, 247, 230, min(250, body_alpha + 12)), outline=outline, width=4, ox=ox, oy=oy, scale=scale)

    if not day:
        glow_blob(img, ox / scale + 445, oy / scale + 490, 225 * scale, 64 * scale, glow, alpha=42)
        stain = layer(img.size)
        sd = ImageDraw.Draw(stain)
        ellipse(sd, (220, 404, 620, 565), (*glow, 46 if not ghost else 66), outline=(0, 0, 0, 0), width=0, ox=ox, oy=oy, scale=scale)
        ellipse(sd, (650, 395, 1040, 555), (*glow, 40 if not ghost else 60), outline=(0, 0, 0, 0), width=0, ox=ox, oy=oy, scale=scale)
        img.alpha_composite(stain.filter(ImageFilter.GaussianBlur(int(12 * SCALE * scale))))

    paper_shape(d, ear, (244, 240, 222, ear_alpha), outline=outline, width=4, ox=ox, oy=oy, scale=scale)

    tuft_fill = (255, 252, 238, 130 if ghost else (198 if not day else 238))
    for x, y, r, tilt in [
        (318, 414, 54, -0.38), (414, 374, 74, -0.14), (532, 336, 84, 0.06),
        (666, 324, 86, 0.2), (804, 354, 74, 0.32), (916, 418, 56, 0.12),
        (220, 474, 48, -0.28), (520, 526, 66, 0), (708, 534, 72, 0), (870, 518, 62, 0),
    ]:
        paper_shape(d, tuft_points(x, y, r, tilt), tuft_fill, outline=(255, 248, 226, 100), width=2, ox=ox, oy=oy, scale=scale)

    eye = (132, 456, 158, 482) if pose != "alert" else (142, 430, 172, 460)
    nose = (56, 476, 88, 496) if pose != "alert" else (62, 438, 94, 458)
    smile = (104, 490, 172, 526) if pose != "alert" else (116, 462, 184, 500)
    d.ellipse(box(*eye, ox=ox, oy=oy, scale=scale), fill=(54, 42, 31, 230))
    ex0, ey0, _, _ = eye
    d.ellipse(box(ex0 + 7, ey0 + 5, ex0 + 17, ey0 + 15, ox=ox, oy=oy, scale=scale), fill=(255, 255, 248, 220))
    d.ellipse(box(*nose, ox=ox, oy=oy, scale=scale), fill=(138, 106, 82, 215))
    d.arc(box(*smile, ox=ox, oy=oy, scale=scale), 10, 150, fill=(92, 72, 58, 150), width=max(1, int(3 * SCALE * scale)))

    if not day:
        for fx, fy, rr in [(92, 354, 8), (288, 350, 6), (980, 320, 7)]:
            glow_blob(img, ox / scale + fx, oy / scale + fy, rr * 6 * scale, rr * 6 * scale, glow, alpha=70)
            d.ellipse(box(fx - rr, fy - rr, fx + rr, fy + rr, ox=ox, oy=oy, scale=scale), fill=(255, 235, 124, 230))


def draw_rocks(img, ox, oy, scale=1.0):
    d = ImageDraw.Draw(img)
    rocks = [
        [(0, 90), (26, 28), (86, 0), (134, 38), (118, 104), (48, 128)],
        [(142, 118), (174, 68), (230, 62), (270, 104), (252, 154), (186, 160)],
        [(74, 174), (118, 132), (176, 154), (190, 216), (126, 236), (66, 216)],
    ]
    for pts in rocks:
        paper_shape(d, pts, (70, 78, 72, 230), outline=(152, 146, 128, 160), width=3, ox=ox, oy=oy, scale=scale)


def draw_cave(img, ox, oy, scale=1.0):
    d = ImageDraw.Draw(img)
    arch = [(0, 210), (0, 96)]
    for i in range(18):
        a = math.pi - math.pi * i / 17
        arch.append((math.cos(a) * 150 + 150, 96 + math.sin(a) * 112))
    arch.append((300, 210))
    paper_shape(d, arch, (76, 78, 70, 238), outline=(160, 148, 126, 180), width=4, ox=ox, oy=oy, scale=scale)
    inner = [(72, 210), (72, 130)]
    for i in range(16):
        a = math.pi - math.pi * i / 15
        inner.append((math.cos(a) * 78 + 150, 130 + math.sin(a) * 68))
    inner.append((228, 210))
    paper_shape(d, inner, (14, 20, 22, 245), outline=(32, 42, 42, 130), width=2, ox=ox, oy=oy, scale=scale)


def board(title, subtitle, filename, draw_content):
    palette = {
        "paper": (21, 28, 28, 255),
        "border": (220, 198, 145, 110),
    }
    img = Image.new("RGBA", (W * SCALE, H * SCALE), (0, 0, 0, 0))
    draw_background(img, palette)
    d = ImageDraw.Draw(img)
    font = ImageFont.truetype("/System/Library/Fonts/PingFang.ttc", 42 * SCALE)
    subfont = ImageFont.truetype("/System/Library/Fonts/PingFang.ttc", 24 * SCALE)
    d.text((112 * SCALE, 98 * SCALE), title, fill=(240, 232, 204, 235), font=font)
    d.text((116 * SCALE, 156 * SCALE), subtitle, fill=(159, 215, 204, 195), font=subfont)
    draw_content(img)
    path = OUT_DIR / filename
    img = img.resize((W, H), Image.Resampling.LANCZOS)
    img.save(path)
    return path


def make_boards():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    paths = []

    def trapped(img):
        draw_cave(img, 130, 610, 0.78)
        draw_rocks(img, 1000, 596, 0.72)
        draw_puppy(img, 325, 458, 0.68, pose="curl", glow=(86, 255, 218))
        draw_puppy(img, 1040, 430, 0.38, pose="low", glow=(86, 255, 218), ghost=True)

    paths.append(board(
        "萤火小狗 · 洞窟受困版",
        "趴伏、蜷缩、低声求救；夜里只露出蓝绿荧光轮廓",
        "puppy-design-01-trapped-cave.png",
        trapped,
    ))

    def ghost(img):
        draw_puppy(img, 176, 374, 0.74, pose="low", glow=(66, 255, 236), ghost=True)
        draw_puppy(img, 760, 392, 0.62, pose="alert", glow=(66, 255, 236), ghost=True)
        for x, y, scale in [(1260, 690, 0.22), (1200, 535, 0.16), (1330, 510, 0.12)]:
            draw_puppy(img, x, y, scale, pose="low", glow=(66, 255, 236), ghost=True)

    paths.append(board(
        "萤火小狗 · 夜晚误认版",
        "恐惧把善意看成幽灵；它其实只是在引路",
        "puppy-design-02-ghost-read.png",
        ghost,
    ))

    def dawn(img):
        glow_blob(img, 500, 590, 420, 120, (255, 210, 120), alpha=36)
        draw_puppy(img, 245, 410, 0.72, pose="alert", day=True)
        draw_puppy(img, 900, 420, 0.52, pose="low", day=True)
        d = ImageDraw.Draw(img)
        # Simple dawn grass plate.
        d.rounded_rectangle((190 * SCALE, 700 * SCALE, 1350 * SCALE, 810 * SCALE), radius=35 * SCALE, fill=(100, 128, 78, 210), outline=(200, 190, 140, 120), width=2 * SCALE)

    paths.append(board(
        "萤火小狗 · 天亮真身版",
        "蓝绿光褪去后，它就是毛茸茸的白色小狗",
        "puppy-design-03-dawn-true-form.png",
        dawn,
    ))

    def companion(img):
        draw_puppy(img, 120, 420, 0.58, pose="alert", day=True)
        draw_puppy(img, 650, 422, 0.58, pose="low", glow=(95, 235, 255))
        draw_puppy(img, 1050, 420, 0.46, pose="curl", glow=(95, 235, 255))
        d = ImageDraw.Draw(img)
        for x, y in [(516, 740), (576, 725), (642, 708), (710, 690), (784, 672), (858, 652), (936, 628)]:
            d.ellipse((x * SCALE, y * SCALE, (x + 24) * SCALE, (y + 14) * SCALE), fill=(104, 255, 220, 96))

    paths.append(board(
        "萤火小狗 · 同行伙伴版",
        "获救后保留一点萤火光，能带路、安慰、提醒危险",
        "puppy-design-04-companion.png",
        companion,
    ))

    contact = Image.new("RGBA", (W * SCALE, H * SCALE), (12, 18, 20, 255))
    for i, path in enumerate(paths):
        image = Image.open(path).convert("RGBA")
        image.thumbnail((720 * SCALE, 420 * SCALE), Image.Resampling.LANCZOS)
        x = (92 + (i % 2) * 740) * SCALE
        y = (70 + (i // 2) * 460) * SCALE
        contact.alpha_composite(image, (x, y))
    contact_path = OUT_DIR / "puppy-design-contact-sheet.png"
    contact.resize((W, H), Image.Resampling.LANCZOS).save(contact_path)
    paths.append(contact_path)
    return paths


if __name__ == "__main__":
    for path in make_boards():
        print(path)
