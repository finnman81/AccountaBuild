"""Draw the 12-sided weight plate rank art into assets/ranks/ at the sizes the app shows.

    py scripts/export-rank-plates.py [marketing folder] [folder for full-size masters]

Three cuts of each plate, so no size carries lettering it cannot show:
  <tier>-card.png   196 dp  the stamped plate on the rank card (3x only)
  <tier>.png        108 dp  the same stamped plate
  <tier>-small.png   48 dp  same metal and light, no lettering, heavier rim and hub
  <tier>-tiny.png    18 dp  the same again, heavier still, for text-height marks
Metals, light and lettering come from marketing/emblems.py. Only the shape is drawn here.
"""

import math
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

REPO = Path(__file__).resolve().parent.parent
MARKETING = Path(sys.argv[1]) if len(sys.argv) > 1 else REPO / "marketing"
sys.path.insert(0, str(MARKETING))
import emblems as E  # noqa: E402

HOLE = (11, 12, 16)  # colors.background
OUT = REPO / "assets" / "ranks"
SIDES = 12
# rim, hub and hole radius out of a 462 plate, brightness, facet contrast, rim fill light
CUTS = {
    "full": (392, 128, 50, 1, 1, .34),
    "small": (372, 158, 58, 1.12, .6, .46),
    "tiny": (350, 190, 84, 1.25, .45, .46),
}


def facet(x, y, turn=0.0):
    """How far out each point is, measured square to its nearest side, and which side that is."""
    angles = [2 * math.pi * s / SIDES + turn for s in range(SIDES)]
    d = np.stack([x * math.sin(a) - y * math.cos(a) for a in angles])
    return d.max(0), d.argmax(0)


def centered(im):
    y, x = np.mgrid[0:im.height, 0:im.width]
    return x - (im.width - 1) / 2, y - (im.height - 1) / 2


def trim_edge(im):
    """The renderer smears its last few pixels of rim. Cut them off with clean straight sides."""
    out, _ = facet(*centered(im))
    a = np.asarray(im).copy()
    a[..., 3] = (a[..., 3] * np.clip(im.width / 2 - 8 - out + .5, 0, 1)).astype(np.uint8)
    im = Image.fromarray(a, "RGBA")
    return im.crop(im.getbbox())


def fill_hole(im, radius):
    """Small plates sit on the rank-colored page, where a see-through hole vanishes."""
    x, y = centered(im)
    k = np.clip(radius - np.hypot(x, y) + .5, 0, 1)[..., None]
    a = np.asarray(im).copy()
    a[..., :3] = (a[..., :3] * (1 - k) + np.array(HOLE) * k).astype(np.uint8)
    return Image.fromarray(a, "RGBA")


def step(r, radius, width, height):
    """A round-shouldered disc. Worked out from the radius, so small circles stay round."""
    t = np.clip((radius - r) / width, 0, 1)
    return height * np.sqrt(1 - (1 - t) ** 2)


def plate(key, cut):
    rim, hub, hole, gain, contrast, fill = CUTS[cut]
    full = cut == "full"
    body, trim, rough = E.MAT[key]
    x, y = E.U * E.N / 2, E.V * E.N / 2
    r = np.hypot(x, y)
    # The rim is cut like a stone: a row of flats, and a second row turned half a step.
    p, i = facet(x, y)
    q, j = facet(x, y, math.pi / SIDES)
    first, second = (462 - p) * .95, (462 - q) * .52 + 9
    mask = p < 462
    h = np.where(mask, np.minimum(np.minimum(first, second), 34 if full else 30), 0)
    h = h - np.clip((rim - q) * 1.1, 0, 22)  # the faceted step down to the face
    h = h + step(r, hub, 14, 18)
    on_rim = q > rim
    bright = on_rim | (r < hub)
    if full:
        h = h - step(r, 200, 18, 12) - 60 * (r < hole)
        name = {"plat": "PLATINUM"}.get(key, key.upper())
        letters = E.arc_text(name, 292, 130, 0) | E.arc_text("ACCOUNTABUILD", 300, 66, math.pi, True)
        h = h + E.raised(letters, 7, 13)
        bright = (bright & (r > hole)) | letters
        mask = mask & (r >= hole)
    else:
        rough *= .6

    # Every facet of a cut stone returns its own amount of light.
    rng = np.random.default_rng(4)
    t1 = 1 + contrast * rng.uniform(-.2, .25, SIDES)
    t2 = 1 + contrast * rng.uniform(-.28, .18, SIDES)
    tone = np.where(on_rim, np.where(second < first, t2[j], t1[i]), 1)
    tone = E.blur(tone.astype(np.float32), 1)[..., None]

    metal = E.light(h, trim, rough * .6, 2) * gain * tone
    # Fill light in the rank's own color, so no facet goes black. Cast iron takes less.
    t = np.array(trim, np.float32)
    glow = (np.array(body, np.float32) + t) / 2 / 255 * fill * (1 - rough * .5) * tone
    # Where the light is too strong, fade to white. Clipping each channel turns gold lemon yellow.
    tint = metal * ((t / t.mean()) ** .7 if t[2] > t[0] else 1)
    peak = np.maximum(tint.max(-1, keepdims=True), 1)
    tint = tint / peak + (1 - tint / peak) * np.clip((peak - 1) * .6, 0, .7)
    lit = 1 - (1 - tint) * (1 - np.clip(glow, 0, 1))
    k = E.blur(on_rim.astype(np.float32), 1)[..., None]
    im = E.finish(mask, E.light(h, body, rough, 1) * gain * tone, metal * (1 - k) + lit * k, bright)
    return trim_edge(im if full else fill_hole(im, hole))


def save(im, name, dp, scales=(1, 2, 3)):
    pre = im.convert("RGBa")  # premultiplied: the color under clear pixels must not bleed in
    for scale in scales:
        px = dp * scale
        small = pre.resize((px, px), Image.LANCZOS).convert("RGBA")
        small.save(OUT / f"{name}{'' if scale == 1 else f'@{scale}x'}.png")


def shrink():
    """Cut every file to a dithered 256-color palette: a third of the size, same look."""
    js = """const sharp=require('sharp'),fs=require('fs');(async()=>{for(const f of process.argv.slice(1)){
      const b=await sharp(f).png({palette:true,quality:95,effort:10,dither:1}).toBuffer();fs.writeFileSync(f,b)}})()"""
    subprocess.run(["node", "-e", js, *map(str, OUT.glob("*.png"))], cwd=REPO, check=True)


def draw(key):
    art = plate(key, "full")
    save(art, key, 108)
    save(art, f"{key}-card", 196, (3,))
    save(plate(key, "small"), f"{key}-small", 48)
    save(plate(key, "tiny"), f"{key}-tiny", 18)
    if len(sys.argv) > 2:
        art.save(Path(sys.argv[2]) / f"{key}.png")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(4) as ex:
        list(ex.map(draw, E.TIERS))
    shrink()
    print(f"{sum(f.stat().st_size for f in OUT.glob('*.png')) / 1024:.0f} KB in {OUT}")


if __name__ == "__main__":
    main()
