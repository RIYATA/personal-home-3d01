from pathlib import Path
import math
import random

from PIL import Image, ImageDraw, ImageFilter


ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "sprites" / "forest-dog"
CONTACT = OUT_DIR / "firefly-low-puppy-variants-preview.png"

SCALE = 3
W, H = 1200, 720


def s(points):
    return [(int(x * SCALE), int(y * SCALE)) for x, y in points]


def box(x0, y0, x1, y1):
    return tuple(int(v * SCALE) for v in (x0, y0, x1, y1))


def layer():
    return Image.new("RGBA", (W * SCALE, H * SCALE), (0, 0, 0, 0))


def paper_shape(base, points, fill, outline=(255, 248, 226, 190), width=3):
    d = ImageDraw.Draw(base)
    d.polygon(s(points), fill=fill)
    d.line(s(points + [points[0]]), fill=outline, width=width * SCALE, joint="curve")


def ellipse(base, xy, fill, outline=(255, 248, 226, 180), width=3):
    d = ImageDraw.Draw(base)
    d.ellipse(box(*xy), fill=fill, outline=outline, width=width * SCALE)


def draw_glow(base, mask, color, strength=110, blur=34):
    glow_alpha = mask.filter(ImageFilter.GaussianBlur(blur * SCALE))
    glow_alpha = glow_alpha.point(lambda a: int(a * strength / 255))
    glow = Image.new("RGBA", base.size, (*color, 0))
    glow.putalpha(glow_alpha)
    base.alpha_composite(glow)


def texture(base, mask, seed, opacity=18):
    random.seed(seed)
    tex = Image.new("RGBA", base.size, (0, 0, 0, 0))
    pix = tex.load()
    mask_pix = mask.load()
    for _ in range(36000):
        x = random.randrange(base.size[0])
        y = random.randrange(base.size[1])
        if mask_pix[x, y] > 8:
            pale = random.random() > 0.42
            color = (255, 255, 255, random.randrange(3, opacity)) if pale else (110, 92, 70, random.randrange(3, opacity))
            pix[x, y] = color
    base.alpha_composite(tex.filter(ImageFilter.GaussianBlur(0.45 * SCALE)))


def tuft_points(x, y, r, tilt=0.0, flip=False):
    points = []
    start = math.pi if not flip else 0.0
    for k in range(9):
        a = start + k * math.pi / 8 + tilt
        rr = r * (0.58 if k % 2 else 1.0)
        points.append((x + math.cos(a) * rr, y + math.sin(a) * rr * 0.72))
    points.append((x + r * 0.95, y + r * 0.42))
    points.append((x - r * 0.95, y + r * 0.42))
    return points


VARIANTS = [
    {
        "name": "v1-flat-cave",
        "glow": (88, 255, 220),
        "body_alpha": 198,
        "ear_alpha": 168,
        "body": [
            (112, 486), (158, 450), (232, 428), (322, 424),
            (392, 384), (496, 340), (626, 324), (760, 334),
            (870, 376), (972, 432), (1084, 482), (1036, 520),
            (884, 542), (686, 546), (480, 542), (278, 526), (140, 504),
        ],
        "head": [(62, 512), (34, 494), (34, 466), (78, 438), (150, 428), (232, 438), (270, 468), (236, 504), (138, 520)],
        "ear": [(622, 332), (670, 226), (784, 186), (902, 204), (966, 276), (960, 372), (898, 442), (780, 432), (690, 386)],
        "eye": (132, 460, 158, 486),
        "nose": (56, 476, 88, 496),
        "smile": (104, 490, 172, 526),
        "paws": [(340, 530, 470, 574), (790, 528, 930, 574)],
        "stains": [(236, 428, 610, 574, 50), (664, 410, 1036, 560, 44), (58, 438, 250, 526, 50)],
        "fireflies": [(94, 356, 9), (270, 364, 7), (1018, 342, 8), (900, 244, 6)],
        "tufts": [(320, 414, 56, -0.45), (418, 374, 74, -0.15), (548, 340, 86, 0.08), (700, 342, 86, 0.25), (846, 398, 66, 0.15), (218, 478, 50, -0.32), (548, 526, 70, 0), (738, 534, 76, 0), (890, 518, 64, 0)],
    },
    {
        "name": "v2-curled-hidden",
        "glow": (110, 250, 225),
        "body_alpha": 210,
        "ear_alpha": 182,
        "body": [
            (154, 490), (196, 446), (272, 418), (350, 418),
            (434, 350), (560, 294), (710, 280), (840, 308),
            (942, 376), (996, 452), (964, 516), (850, 552),
            (664, 560), (478, 550), (302, 528), (188, 508),
        ],
        "head": [(80, 506), (52, 482), (62, 450), (108, 426), (174, 426), (244, 454), (260, 492), (206, 520), (124, 522)],
        "ear": [(500, 354), (552, 234), (680, 168), (818, 178), (930, 238), (986, 348), (960, 454), (842, 486), (696, 440), (574, 386)],
        "eye": (132, 456, 156, 482),
        "nose": (74, 466, 104, 486),
        "smile": (112, 486, 176, 522),
        "paws": [(354, 532, 496, 578), (726, 534, 878, 580)],
        "stains": [(252, 406, 620, 570, 42), (612, 382, 954, 558, 50), (78, 438, 254, 520, 38)],
        "fireflies": [(150, 350, 7), (1000, 312, 9), (878, 222, 6), (320, 312, 5)],
        "tufts": [(320, 430, 60, -0.35), (444, 360, 82, -0.12), (570, 306, 90, 0.06), (712, 296, 94, 0.2), (848, 344, 80, 0.35), (910, 434, 62, 0.15), (222, 480, 54, -0.3), (512, 536, 72, 0), (686, 544, 78, 0), (830, 526, 70, 0)],
    },
    {
        "name": "v3-ghost-thin",
        "glow": (72, 255, 235),
        "body_alpha": 158,
        "ear_alpha": 132,
        "body": [
            (114, 474), (170, 440), (252, 424), (340, 418),
            (416, 370), (538, 330), (666, 312), (806, 326),
            (946, 390), (1088, 468), (1046, 506), (880, 526),
            (660, 532), (452, 526), (260, 508), (138, 492),
        ],
        "head": [(54, 500), (32, 480), (42, 452), (86, 428), (164, 420), (244, 440), (278, 470), (244, 500), (142, 512)],
        "ear": [(616, 326), (676, 212), (790, 180), (898, 204), (954, 272), (948, 354), (878, 412), (774, 404), (688, 366)],
        "eye": (130, 452, 156, 478),
        "nose": (50, 466, 80, 486),
        "smile": (104, 484, 172, 516),
        "paws": [(346, 512, 460, 556), (802, 512, 920, 556)],
        "stains": [(160, 412, 550, 560, 72), (560, 378, 1040, 546, 62)],
        "fireflies": [(90, 346, 10), (242, 346, 8), (1040, 326, 9), (920, 250, 7), (710, 226, 6)],
        "tufts": [(310, 410, 54, -0.4), (402, 374, 72, -0.16), (520, 338, 82, 0.06), (650, 324, 82, 0.18), (790, 344, 76, 0.3), (920, 412, 58, 0.08), (206, 470, 48, -0.28), (520, 510, 66, 0), (708, 518, 70, 0), (870, 502, 60, 0)],
    },
    {
        "name": "v4-alert-crawl",
        "glow": (95, 235, 255),
        "body_alpha": 205,
        "ear_alpha": 168,
        "body": [
            (128, 486), (176, 446), (246, 422), (332, 420),
            (404, 374), (506, 330), (628, 304), (760, 310),
            (874, 354), (982, 420), (1060, 472), (1018, 512),
            (870, 538), (688, 542), (494, 536), (300, 518), (154, 500),
        ],
        "head": [(70, 488), (46, 456), (72, 420), (130, 396), (214, 404), (286, 434), (306, 474), (250, 506), (142, 508)],
        "ear": [(574, 312), (634, 210), (748, 166), (858, 186), (928, 250), (942, 336), (882, 414), (760, 420), (650, 366)],
        "eye": (142, 430, 172, 460),
        "nose": (62, 438, 94, 458),
        "smile": (116, 462, 184, 500),
        "paws": [(336, 520, 470, 568), (790, 522, 928, 568)],
        "stains": [(230, 398, 600, 562, 48), (636, 386, 1024, 552, 44), (62, 412, 260, 506, 38)],
        "fireflies": [(100, 338, 8), (282, 342, 7), (1030, 320, 8), (906, 228, 6), (724, 206, 5)],
        "tufts": [(322, 410, 54, -0.36), (414, 372, 76, -0.12), (532, 326, 84, 0.08), (662, 306, 88, 0.2), (800, 330, 78, 0.34), (914, 392, 62, 0.12), (222, 462, 52, -0.26), (524, 520, 66, 0), (706, 526, 74, 0), (870, 512, 64, 0)],
    },
]


def render_variant(spec, out):
    random.seed(17)
    img = layer()
    mask = Image.new("L", img.size, 0)
    md = ImageDraw.Draw(mask)
    md.polygon(s(spec["body"]), fill=210)
    md.polygon(s(spec["head"]), fill=210)

    draw_glow(img, mask, spec["glow"], strength=110, blur=36)

    shadow = layer()
    sd = ImageDraw.Draw(shadow)
    sd.ellipse(box(84, 500, 1080, 596), fill=(0, 24, 25, 30))
    img.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(17 * SCALE)))

    dog = layer()
    paper_shape(dog, spec["body"], fill=(244, 239, 218, spec["body_alpha"]), width=4)
    paper_shape(dog, spec["head"], fill=(250, 246, 228, min(230, spec["body_alpha"] + 16)), width=4)

    stain = layer()
    for x0, y0, x1, y1, alpha in spec["stains"]:
        ellipse(stain, (x0, y0, x1, y1), (*spec["glow"], alpha), outline=(0, 0, 0, 0), width=0)
    dog.alpha_composite(stain.filter(ImageFilter.GaussianBlur(14 * SCALE)))

    paper_shape(dog, spec["ear"], fill=(244, 240, 222, spec["ear_alpha"]), width=4)

    for x, y, r, tilt in spec["tufts"]:
        paper_shape(
            dog,
            tuft_points(x, y, r, tilt),
            fill=(255, 251, 235, max(120, spec["body_alpha"] - 20)),
            outline=(255, 248, 226, 122),
            width=2,
        )

    d = ImageDraw.Draw(dog)
    d.ellipse(box(*spec["eye"]), fill=(54, 42, 31, 225))
    x0, y0, x1, y1 = spec["eye"]
    d.ellipse(box(x0 + 7, y0 + 5, x0 + 17, y0 + 15), fill=(255, 255, 248, 220))
    d.ellipse(box(*spec["nose"]), fill=(138, 106, 82, 215))
    d.arc(box(*spec["smile"]), 10, 150, fill=(92, 72, 58, 150), width=3 * SCALE)

    for paw in spec["paws"]:
        ellipse(dog, paw, (235, 230, 210, 175), width=2)

    for x, y, r in spec["fireflies"]:
        firefly_glow = layer()
        fd = ImageDraw.Draw(firefly_glow)
        fd.ellipse(box(x - r * 4, y - r * 4, x + r * 4, y + r * 4), fill=(*spec["glow"], 42))
        img.alpha_composite(firefly_glow.filter(ImageFilter.GaussianBlur(9 * SCALE)))
        ImageDraw.Draw(img).ellipse(box(x - r, y - r, x + r, y + r), fill=(255, 235, 124, 230))

    texture(dog, mask, seed=23 + len(spec["name"]), opacity=18)
    img.alpha_composite(dog)

    img = img.resize((W, H), Image.Resampling.LANCZOS)
    img.save(out)
    return img


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    renders = []
    for index, spec in enumerate(VARIANTS, start=1):
        out = OUT_DIR / f"firefly-low-crawl-puppy-{index:02d}-{spec['name']}.png"
        image = render_variant(spec, out)
        renders.append((spec["name"], out, image))
        print(out)

    cell_w, cell_h = 620, 400
    preview = Image.new("RGBA", (cell_w * 2, cell_h * 2), (9, 14, 18, 255))
    for index, (_, _, image) in enumerate(renders):
        thumb = image.copy()
        thumb.thumbnail((cell_w - 42, cell_h - 58), Image.Resampling.LANCZOS)
        x = (index % 2) * cell_w + (cell_w - thumb.width) // 2
        y = (index // 2) * cell_h + (cell_h - thumb.height) // 2 + 12
        preview.alpha_composite(thumb, (x, y))
    preview.save(CONTACT)
    print(CONTACT)


if __name__ == "__main__":
    main()
