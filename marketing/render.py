"""Render a TikTok slideshow from a JSON file.

    py render.py slideshows/a-notifications.json        # one slideshow
    py render.py slideshows/*.json                       # all of them
    py render.py slideshows/a.json --no-ai               # flat backgrounds, no API cost
    py render.py slideshows/a.json --reroll 2            # new background for slide 2

Output: output/<id>/01.png ..., caption.txt, preview.png (all slides in a row).
Generated backgrounds are cached in output/bg-cache, so a re-render costs nothing.
Each API call is logged with its token cost in output/cost-log.csv.
"""

import argparse
import base64
import csv
import datetime as dt
import glob
import hashlib
import json
import os
import sys
from pathlib import Path

import requests
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
REPO = HERE.parent
OUT = HERE / "output"
CACHE = OUT / "bg-cache"
FONTS = HERE / "fonts"
EMOJI_FONT = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts" / "seguiemj.ttf"
ICON = REPO / "assets" / "icon.png"

W, H = 1080, 1920
# TikTok's own UI covers the top bar, the right-side buttons and the caption.
SAFE = {"left": 80, "right": W - 150, "top": 230, "bottom": H - 470}
TEXT_MARGIN = 100  # text is centered on the frame; the right-side buttons sit below it

BG = (11, 12, 16)          # app background #0B0C10
TEXT = (242, 244, 248)     # #F2F4F8
MUTED = (160, 170, 188)    # #A0AABC

# Token prices for gpt-image-2, USD per 1M tokens (developers.openai.com/api/docs/pricing, 2026-11-12).
PRICE = {"text_in": 5.00, "image_in": 8.00, "image_out": 30.00}

STYLE_SUFFIX = (
    " Casual vertical phone photo taken by a regular person, like a snap sent to a friend. "
    "Ordinary real-world lighting, slightly off-center, realistic and unpolished, not cinematic, "
    "not a stock photo. Keep the upper half simple so text stays readable. "
    "Absolutely no text, letters, numbers, logos, signs, watermarks or screens showing content. "
    "No people."
)


# ---------- setup ----------

def load_env():
    env_file = HERE / ".env"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_font_cache = {}


def font(name, size):
    key = (name, size)
    if key not in _font_cache:
        path = EMOJI_FONT if name == "emoji" else FONTS / f"{name}.ttf"
        _font_cache[key] = ImageFont.truetype(str(path), size)
    return _font_cache[key]


# ---------- background ----------

def generate_bg(prompt, reroll=False):
    """Text-free background from the image model, cached by prompt."""
    model = os.environ.get("IMAGE_MODEL", "gpt-image-2")
    quality = os.environ.get("IMAGE_QUALITY", "medium")
    full = prompt.strip() + STYLE_SUFFIX
    key = hashlib.sha256(f"{model}|{quality}|{full}".encode()).hexdigest()[:16]
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / f"{key}.png"
    if path.exists() and not reroll:
        return Image.open(path).convert("RGB")

    api_key = os.environ.get("OPENAI_API_KEY")
    if not api_key:
        sys.exit("OPENAI_API_KEY is missing from marketing/.env")
    print(f"  generating background ({model}, {quality})...", flush=True)
    r = requests.post(
        "https://api.openai.com/v1/images/generations",
        headers={"Authorization": f"Bearer {api_key}"},
        json={"model": model, "prompt": full, "size": "1024x1536", "quality": quality, "n": 1},
        timeout=300,
    )
    if r.status_code != 200:
        sys.exit(f"Image API error {r.status_code}: {r.text[:500]}")
    data = r.json()
    img_bytes = base64.b64decode(data["data"][0]["b64_json"])
    path.write_bytes(img_bytes)
    log_cost(model, quality, data.get("usage") or {}, key)
    return Image.open(path).convert("RGB")


def log_cost(model, quality, usage, key):
    details = usage.get("input_tokens_details") or {}
    text_in = details.get("text_tokens", usage.get("input_tokens", 0))
    image_in = details.get("image_tokens", 0)
    out_tokens = usage.get("output_tokens", 0)
    cost = (text_in * PRICE["text_in"] + image_in * PRICE["image_in"] + out_tokens * PRICE["image_out"]) / 1e6
    log = OUT / "cost-log.csv"
    new = not log.exists()
    with log.open("a", newline="") as f:
        w = csv.writer(f)
        if new:
            w.writerow(["time", "model", "quality", "input_tokens", "output_tokens", "usd", "cache_key"])
        w.writerow([dt.datetime.now().isoformat(timespec="seconds"), model, quality,
                    text_in + image_in, out_tokens, f"{cost:.4f}", key])
    print(f"  cost ${cost:.4f} ({out_tokens} output tokens)")


def cover(img, w=W, h=H):
    """Scale and center-crop to fill w x h."""
    scale = max(w / img.width, h / img.height)
    img = img.resize((round(img.width * scale), round(img.height * scale)), Image.LANCZOS)
    left, top = (img.width - w) // 2, (img.height - h) // 2
    return img.crop((left, top, left + w, top + h))


def shade(img, strength=0.55):
    """Darken the whole frame, more at the top and bottom, so white text reads."""
    column = Image.new("L", (1, H))
    for y in range(H):
        t = y / H
        edge = max(0.0, 1 - min(t, 1 - t) * 3.2)  # 1 at the edges, 0 in the middle
        column.putpixel((0, y), int(255 * min(1.0, strength + 0.3 * edge)))
    overlay = column.resize((W, H))
    black = Image.new("RGB", (W, H), (0, 0, 0))
    return Image.composite(black, img, overlay)


def make_bg(slide, args, idx):
    bg = slide.get("bg", {})
    if "prompt" in bg and not args.no_ai:
        img = cover(generate_bg(bg["prompt"], reroll=idx in args.reroll))
        return shade(img, bg.get("shade", 0.25))
    if "image" in bg:
        return shade(cover(Image.open(REPO / bg["image"]).convert("RGB")), bg.get("shade", 0.5))
    # flat brand background with a soft glow
    img = Image.new("RGB", (W, H), BG)
    glow = Image.new("RGB", (W, H), (0, 0, 0))
    ImageDraw.Draw(glow).ellipse((-200, 300, W + 200, 1500), fill=(30, 38, 58))
    return Image.blend(img, glow.filter(ImageFilter.GaussianBlur(220)), 0.6)


# ---------- text with emoji ----------

def is_emoji(ch):
    o = ord(ch)
    return (0x1F000 <= o <= 0x1FAFF or 0x2600 <= o <= 0x27BF or 0x2300 <= o <= 0x23FF
            or 0x2B00 <= o <= 0x2BFF or o in (0xFE0F, 0x200D, 0x2B50, 0x2705))


def runs(text):
    """Split text into (is_emoji, chunk) runs."""
    out = []
    for ch in text.replace("️", ""):
        e = is_emoji(ch)
        if out and out[-1][0] == e:
            out[-1][1] += ch
        else:
            out.append([e, ch])
    return out


def run_font(e, name, size):
    return font("emoji", int(size * 0.9)) if e else font(name, size)


def text_w(text, name, size):
    return sum(run_font(e, name, size).getlength(c) for e, c in runs(text))


def wrap(text, name, size, max_w):
    lines = []
    for para in text.split("\n"):
        line = ""
        for word in para.split(" "):
            test = (line + " " + word).strip()
            if text_w(test, name, size) <= max_w or not line:
                line = test
            else:
                lines.append(line)
                line = word
        lines.append(line)
    return lines


def draw_line(draw, x, y, text, name, size, fill, stroke=0):
    for e, chunk in runs(text):
        f = run_font(e, name, size)
        if e:
            draw.text((x, y + size * 0.08), chunk, font=f, embedded_color=True)
        else:
            draw.text((x, y), chunk, font=f, fill=fill, stroke_width=stroke, stroke_fill=(0, 0, 0))
        x += f.getlength(chunk)


def balanced_wrap(text, name, size, max_w):
    """Same line count as a greedy wrap, but lines of even length."""
    lines = wrap(text, name, size, max_w)
    w = max_w
    while w > 200:
        trial = wrap(text, name, size, w - 20)
        if len(trial) > len(lines):
            break
        w -= 20
        lines = trial
    return lines


def fit_text(text, name, max_size, min_size, max_w, max_h, line_gap=1.12):
    size = max_size
    while size > min_size:
        lines = balanced_wrap(text, name, size, max_w)
        if len(lines) * size * line_gap <= max_h:
            return size, lines
        size -= 4
    return min_size, balanced_wrap(text, name, min_size, max_w)


def draw_block(img, text, y_top, y_bottom, anchor="center", name="Inter_800ExtraBold",
               max_size=104, min_size=56, fill=TEXT, align="center"):
    """Draw wrapped text inside the safe area. Returns the block's (top, bottom)."""
    draw = ImageDraw.Draw(img)
    max_w = W - 2 * TEXT_MARGIN
    size, lines = fit_text(text, name, max_size, min_size, max_w, y_bottom - y_top)
    lh = size * 1.12
    block_h = lh * len(lines)
    if anchor == "top":
        y = y_top
    elif anchor == "bottom":
        y = y_bottom - block_h
    else:
        y = y_top + (y_bottom - y_top - block_h) / 2
    top = y
    stroke = max(3, size // 14)
    for line in lines:
        lw = text_w(line, name, size)
        x = TEXT_MARGIN + ((max_w - lw) / 2 if align == "center" else 0)
        draw_line(draw, x, y, line, name, size, fill, stroke)
        y += lh
    return top, y


# ---------- parts ----------

def rounded(img, radius):
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, *img.size), radius, fill=255)
    out = img.convert("RGBA")
    out.putalpha(mask)
    return out


def app_icon(size):
    return rounded(Image.open(ICON).convert("RGBA").resize((size, size), Image.LANCZOS), int(size * 0.225))


def notification(img, y, title, body, when="now", app="ACCOUNTABUILD"):
    """iOS-style lock screen card. Returns the card's bottom y."""
    x0, x1 = 60, W - 60
    pad, icon_s = 34, 76
    tw = x1 - x0 - pad * 3 - icon_s
    body_lines = wrap(body, "Inter_400Regular", 38, tw) if body else []
    title_lines = wrap(title, "Inter_700Bold", 38, tw) if title else []
    h = pad * 2 + 40 + 50 * len(title_lines) + 50 * len(body_lines)
    box = (x0, int(y), x1, int(y + h))

    # frosted glass: blur what is behind the card, then tint it
    region = img.crop(box).filter(ImageFilter.GaussianBlur(30))
    region = Image.blend(region, Image.new("RGB", region.size, (60, 64, 72)), 0.55)
    img.paste(rounded(region, 44), box[:2], rounded(region, 44))

    draw = ImageDraw.Draw(img)
    ix, iy = x0 + pad, int(y) + pad
    icon = app_icon(icon_s)
    img.paste(icon, (ix, iy), icon)
    tx = ix + icon_s + pad
    draw.text((tx, iy - 2), app, font=font("Inter_600SemiBold", 26), fill=(200, 205, 214))
    draw.text((x1 - pad - font("Inter_400Regular", 26).getlength(when), iy - 2), when,
              font=font("Inter_400Regular", 26), fill=(200, 205, 214))
    ty = iy + 40
    for line in title_lines:
        draw_line(draw, tx, ty, line, "Inter_700Bold", 38, TEXT)
        ty += 50
    for line in body_lines:
        draw_line(draw, tx, ty, line, "Inter_400Regular", 38, TEXT)
        ty += 50
    return box[3]


def phone_shot(img, path, top, max_h, crop_top=0.0):
    """Paste an app screenshot with rounded corners and a shadow.
    crop_top cuts the store headline off a framed store screenshot (fraction of height)."""
    shot = Image.open(REPO / path).convert("RGB")
    if crop_top:
        shot = shot.crop((0, int(shot.height * crop_top), shot.width, shot.height))
    h = int(max_h)
    w = int(shot.width * h / shot.height)
    if w > 760:
        w, h = 760, int(shot.height * 760 / shot.width)
    shot = rounded(shot.resize((w, h), Image.LANCZOS), 56)
    x = (W - w) // 2
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((x - 6, top + 24, x + w + 6, top + h + 30), 60, fill=(0, 0, 0, 170))
    shadow = shadow.filter(ImageFilter.GaussianBlur(28))
    base = img.convert("RGBA")
    base.alpha_composite(shadow)
    base.alpha_composite(shot, (x, int(top)))
    img.paste(base.convert("RGB"))


EMBLEMS = REPO / "Pictures" / "transparent"
RANKS = [("Iron", "iron"), ("Bronze", "bronze"), ("Silver", "silver"), ("Gold", "gold"),
         ("Platinum", "plat"), ("Diamond", "diamond"), ("Master", "master"), ("Challenger", "challenger")]


def emblem(key, height):
    im = Image.open(EMBLEMS / f"{key}_mmr.png").convert("RGBA")
    im = im.crop(im.getbbox())
    return im.resize((round(im.width * height / im.height), height), Image.LANCZOS)


def paste_center(img, part, cx, y, alpha=1.0):
    if alpha < 1:
        part = part.copy()
        part.putalpha(part.getchannel("A").point(lambda a: int(a * alpha)))
    img.paste(part, (int(cx - part.width / 2), int(y)), part)


def rank_grid(img, y, highlight=None):
    """All 8 rank emblems in a 4 x 2 grid. highlight dims the others."""
    draw = ImageDraw.Draw(img)
    cell_w, emb_h, row_h = (W - 120) / 4, 230, 360
    f = font("BarlowCondensed_800ExtraBold", 46)
    for i, (label, key) in enumerate(RANKS):
        cx = 60 + cell_w * (i % 4 + 0.5)
        ry = y + row_h * (i // 4)
        on = highlight is None or highlight.lower() == label.lower()
        paste_center(img, emblem(key, emb_h), cx, ry, 1.0 if on else 0.3)
        text = label.upper()
        draw.text((cx - f.getlength(text) / 2, ry + emb_h + 14), text, font=f, fill=TEXT if on else (110, 116, 130))
    return y + row_h * 2


# ---------- slides ----------

def render_slide(slide, args, idx):
    img = make_bg(slide, args, idx)
    kind = slide.get("type", "text")
    text = slide.get("text", "")
    top, bottom = SAFE["top"], SAFE["bottom"]

    if kind == "text":
        if slide.get("emblem"):
            emb = emblem(slide["emblem"], 560)
            paste_center(img, emb, W / 2, top + 60)
            draw_block(img, text, top + 680, bottom, "top", max_size=slide.get("size", 104))
        else:
            draw_block(img, text, top, bottom, slide.get("anchor", "center"),
                       max_size=slide.get("size", 104))

    elif kind == "ranks":
        _, y = draw_block(img, text, top, top + 330, "top", max_size=88, min_size=56)
        y = rank_grid(img, y + 70, slide.get("highlight"))
        if slide.get("text_after"):
            draw_block(img, slide["text_after"], y + 30, bottom + 120, "top", max_size=68, min_size=44)

    elif kind == "outro":
        icon = app_icon(220)
        img.paste(icon, ((W - 220) // 2, 520), icon)
        _, y = draw_block(img, text, 800, 1300, "top", max_size=84, min_size=52)
        small = slide.get("small", "free on the App Store")
        f = font("Inter_600SemiBold", 40)
        ImageDraw.Draw(img).text(((W - f.getlength(small)) / 2, y + 50), small, font=f, fill=MUTED)

    elif kind == "notifications":
        cards = slide.get("notifications", [])
        y = top
        if text:
            _, y = draw_block(img, text, top, top + 380, "top", max_size=84, min_size=56)
            y += 70
        else:
            y = top + 140
        for n in cards:
            y = notification(img, y, n.get("title", ""), n["body"], n.get("when", "now")) + 26
        if slide.get("text_after"):
            draw_block(img, slide["text_after"], y + 40, bottom, "top", max_size=72, min_size=48)

    elif kind == "screenshot":
        _, y = draw_block(img, text, top, top + 330, "top", max_size=80, min_size=52)
        phone_shot(img, slide["image"], y + 50, bottom + 300 - (y + 50), slide.get("crop_top", 0.0))

    elif kind == "cta":
        icon = app_icon(300)
        iy = 560
        img.paste(icon, ((W - 300) // 2, iy), icon)
        draw = ImageDraw.Draw(img)
        name = font("BarlowCondensed_800ExtraBold", 120)
        label = slide.get("title", "AccountaBuild")
        draw.text(((W - name.getlength(label)) / 2, iy + 340), label, font=name, fill=TEXT)
        sub = slide.get("text", "Nobody left behind.")
        draw_block(img, sub, iy + 500, iy + 640, "top", max_size=60, min_size=40)
        small = slide.get("small", "Free on the App Store")
        f = font("Inter_600SemiBold", 40)
        draw.text(((W - f.getlength(small)) / 2, iy + 680), small, font=f, fill=MUTED)

    else:
        sys.exit(f"Unknown slide type: {kind}")
    return img


def preview(paths, dest):
    thumbs = [Image.open(p).resize((W // 4, H // 4), Image.LANCZOS) for p in paths]
    gap = 16
    sheet = Image.new("RGB", (len(thumbs) * (W // 4 + gap) + gap, H // 4 + gap * 2), (40, 40, 44))
    for i, t in enumerate(thumbs):
        sheet.paste(t, (gap + i * (W // 4 + gap), gap))
    sheet.save(dest)


def render(path, args):
    spec = json.loads(Path(path).read_text(encoding="utf-8"))
    sid = spec["id"]
    dest = OUT / sid
    dest.mkdir(parents=True, exist_ok=True)
    for old in dest.glob("*.png"):
        old.unlink()
    print(f"{sid}: {len(spec['slides'])} slides")
    files = []
    for i, slide in enumerate(spec["slides"], 1):
        print(f" slide {i} ({slide.get('type', 'text')})")
        img = render_slide(slide, args, i)
        f = dest / f"{i:02d}.png"
        img.save(f, optimize=True)
        files.append(f)
    preview(files, dest / "preview.png")

    uses_ai = any("prompt" in s.get("bg", {}) for s in spec["slides"]) and not args.no_ai
    caption = spec.get("caption", "")
    tags = " ".join("#" + t.lstrip("#") for t in spec.get("hashtags", []))
    note = ("\n\n[Before you post] Turn ON TikTok's 'AI-generated content' label: "
            "the backgrounds are AI photos.") if uses_ai else ""
    (dest / "caption.txt").write_text(f"{caption}\n\n{tags}{note}\n", encoding="utf-8")
    print(f" -> {dest}")


def main():
    load_env()
    p = argparse.ArgumentParser()
    p.add_argument("files", nargs="+")
    p.add_argument("--no-ai", action="store_true", help="skip the image model; flat backgrounds")
    p.add_argument("--reroll", type=int, nargs="*", default=[], help="slide numbers to regenerate")
    args = p.parse_args()
    paths = [f for pattern in args.files for f in (glob.glob(pattern) or [pattern])]
    for f in paths:
        render(f, args)


if __name__ == "__main__":
    main()
