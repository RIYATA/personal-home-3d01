from pathlib import Path
import math
import random

from PIL import Image, ImageDraw, ImageFilter


ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "sprites" / "forest-dog" / "firefly-low-crawl-puppy.png"

SCALE = 3
W, H = 1200, 720
random.seed(17)


def s(points):
    return [(int(x * SCALE), int(y * SCALE)) for x, y in points]


def box(x0, y0, x1, y1):
    return tuple(int(v * SCALE) for v in (x0, y0, x1, y1))


def layer():
    return Image.new("RGBA", (W * SCALE, H * SCALE), (0, 0, 0, 0))


def draw_glow(base, shape_mask, color=(96, 255, 221), strength=120, blur=36):
    glow = Image.new("RGBA", base.size, (0, 0, 0, 0))
    alpha = shape_mask.filter(ImageFilter.GaussianBlur(blur * SCALE))
    glow.putalpha(alpha.point(lambda a: int(a * strength / 255)))
    color_layer = Image.new("RGBA", base.size, (*color, 255))
    glow = Image.composite(color_layer, glow, glow.getchannel("A"))
    base.alpha_composite(glow)


def paper_shape(base, points, fill, outline=(255, 248, 226, 190), width=3):
    d = ImageDraw.Draw(base)
    d.polygon(s(points), fill=fill)
    d.line(s(points + [points[0]]), fill=outline, width=width * SCALE, joint="curve")


def ellipse(base, xy, fill, outline=(255, 248, 226, 180), width=3):
    d = ImageDraw.Draw(base)
    d.ellipse(box(*xy), fill=fill, outline=outline, width=width * SCALE)


def add_texture(base, mask, opacity=18):
    tex = Image.new("RGBA", base.size, (0, 0, 0, 0))
    pix = tex.load()
    mask_pix = mask.load()
    for _ in range(42000):
        x = random.randrange(base.size[0])
        y = random.randrange(base.size[1])
        if mask_pix[x, y] > 10:
            v = random.randrange(-18, 22)
            a = random.randrange(3, opacity)
            color = (255, 255, 255, a) if v >= 0 else (115, 96, 74, a)
            pix[x, y] = color
    tex = tex.filter(ImageFilter.GaussianBlur(0.45 * SCALE))
    base.alpha_composite(tex)


def main():
    OUT.parent.mkdir(parents=True, exist_ok=True)

    img = layer()
    body_mask = Image.new("L", img.size, 0)
    md = ImageDraw.Draw(body_mask)

    # Main silhouette: low long body, head near ground, arched back/ear.
    body = [
        (116, 470), (152, 438), (206, 416), (278, 406),
        (336, 360), (420, 316), (548, 292), (690, 292),
        (810, 326), (910, 386), (990, 438), (1048, 468),
        (1002, 506), (880, 528), (728, 538), (560, 540),
        (390, 536), (236, 518), (140, 494),
    ]
    md.polygon(s(body), fill=210)

    head = [(72, 500), (42, 486), (36, 454), (74, 426), (142, 412), (226, 418),
            (264, 454), (234, 496), (146, 512)]
    md.polygon(s(head), fill=210)

    glow_mask = body_mask.copy()
    draw_glow(img, glow_mask, strength=105, blur=34)

    shadow = layer()
    sd = ImageDraw.Draw(shadow)
    sd.ellipse(box(90, 492, 1038, 592), fill=(0, 24, 25, 32))
    shadow = shadow.filter(ImageFilter.GaussianBlur(16 * SCALE))
    img.alpha_composite(shadow)

    dog = layer()
    paper_shape(dog, body, fill=(244, 239, 218, 205), width=4)
    paper_shape(dog, head, fill=(248, 244, 226, 215), width=4)

    # Chest, belly, and tail glow stains.
    stain = layer()
    ellipse(stain, (252, 404, 610, 560), (72, 255, 219, 48), outline=(0, 0, 0, 0), width=0)
    ellipse(stain, (640, 390, 1010, 548), (72, 255, 219, 38), outline=(0, 0, 0, 0), width=0)
    ellipse(stain, (62, 420, 246, 520), (72, 255, 219, 42), outline=(0, 0, 0, 0), width=0)
    stain = stain.filter(ImageFilter.GaussianBlur(14 * SCALE))
    dog.alpha_composite(stain)

    # Large floppy ear and shaggy arch, following the user's sketch.
    ear = [
        (590, 294), (638, 208), (744, 172), (854, 190), (924, 252),
        (952, 342), (910, 420), (806, 432), (700, 390), (626, 338),
    ]
    paper_shape(dog, ear, fill=(242, 238, 222, 178), width=4)

    # Fur tufts layered like cut paper.
    tuft_fill = (255, 251, 235, 185)
    for i, (x, y, r, tilt) in enumerate([
        (322, 394, 58, -0.4), (398, 352, 74, -0.2), (496, 318, 84, 0.1),
        (618, 300, 86, 0.18), (742, 316, 74, 0.35), (860, 384, 56, 0.1),
        (238, 460, 50, -0.35), (176, 450, 46, -0.22), (520, 510, 68, 0.0),
        (682, 514, 74, 0.0), (830, 502, 64, 0.0),
    ]):
        pts = []
        for k in range(9):
            a = math.pi + k * math.pi / 8 + tilt
            rr = r * (0.58 if k % 2 else 1.0)
            pts.append((x + math.cos(a) * rr, y + math.sin(a) * rr * 0.72))
        pts.append((x + r * 0.95, y + r * 0.42))
        pts.append((x - r * 0.95, y + r * 0.42))
        paper_shape(dog, pts, fill=tuft_fill, outline=(255, 248, 226, 125), width=2)

    # Face: sleepy/helpless, kept small so it reads like a cave sprite.
    d = ImageDraw.Draw(dog)
    d.ellipse(box(130, 444, 158, 472), fill=(54, 42, 31, 225))
    d.ellipse(box(136, 448, 146, 458), fill=(255, 255, 248, 220))
    d.ellipse(box(56, 460, 86, 480), fill=(138, 106, 82, 215))
    d.arc(box(105, 476, 170, 512), 10, 150, fill=(92, 72, 58, 150), width=3 * SCALE)

    # Tiny paws, nearly hidden by fur.
    ellipse(dog, (342, 516, 462, 562), (235, 230, 210, 190), width=2)
    ellipse(dog, (786, 514, 918, 562), (235, 230, 210, 178), width=2)

    # Fireflies around the puppy.
    for x, y, r in [(104, 340, 9), (258, 344, 7), (1010, 332, 8), (928, 236, 6), (716, 214, 5)]:
        glow = layer()
        gd = ImageDraw.Draw(glow)
        gd.ellipse(box(x - r * 4, y - r * 4, x + r * 4, y + r * 4), fill=(88, 255, 220, 44))
        glow = glow.filter(ImageFilter.GaussianBlur(9 * SCALE))
        img.alpha_composite(glow)
        d2 = ImageDraw.Draw(img)
        d2.ellipse(box(x - r, y - r, x + r, y + r), fill=(255, 235, 124, 230))

    add_texture(dog, body_mask)
    img.alpha_composite(dog)

    img = img.resize((W, H), Image.Resampling.LANCZOS)
    img.save(OUT)
    print(OUT)


if __name__ == "__main__":
    main()
