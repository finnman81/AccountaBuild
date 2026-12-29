"""Export the weight plate rank art into assets/ranks/ at the sizes the app draws.

    py scripts/export-rank-plates.py [marketing folder]

Three cuts of each plate, so no size carries lettering it cannot show:
  <tier>-card.png   196 dp  the stamped plate on the rank card (3x only)
  <tier>.png        108 dp  the stamped plate, shrunk from marketing/ranks/
  <tier>-small.png   48 dp  same metal and light, no lettering, heavier rim and hub
  <tier>-tiny.png    18 dp  the same again, heavier still, for text-height marks
The simplified cuts are drawn with marketing/emblems.py, so they match the videos.
"""

import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image

REPO = Path(__file__).resolve().parent.parent
MARKETING = Path(sys.argv[1]) if len(sys.argv) > 1 else REPO / "marketing"
sys.path.insert(0, str(MARKETING))
import emblems as E  # noqa: E402

HOLE = (11, 12, 16)  # colors.background
OUT = REPO / "assets" / "ranks"
# rim inner/outer radius, hub radius, hole radius, brightness: out of a 462 plate
CUTS = {"small": (48, 384, 440, 158, 58, 1.12), "tiny": (18, 352, 446, 190, 84, 1.25)}


def trim_edge(im):
    """The renderer smears its last few pixels of rim. Cut them off with a clean circle."""
    n = im.width
    y, x = np.mgrid[0:n, 0:n] - (n - 1) / 2
    a = np.asarray(im).copy()
    r = n / 2 - 9
    edge = np.clip(r - np.hypot(x, y) + .5, 0, 1)
    a[..., 3] = (a[..., 3] * edge).astype(np.uint8)
    out = Image.fromarray(a, "RGBA")
    return out.crop(out.getbbox())


def step(r, radius, width, height):
    """A round-shouldered disc. Worked out from the radius, so small circles stay round."""
    t = np.clip((radius - r) / width, 0, 1)
    return height * np.sqrt(1 - (1 - t) ** 2)


def simple(key, inner, outer, hub, hole, gain):
    body, trim, rough = E.MAT[key]
    r = np.hypot(E.U, E.V) * E.N / 2
    disc = r < 462
    h = step(r, 462, 26, 26)
    h -= step(r, inner - 8, 20, 20) - step(r, hub + 40, 20, 20)
    h += step(r, hub, 16, 18)
    ring = (r < hub) | ((r > inner) & (r < outer))
    im = E.finish(disc, E.light(h, body, rough * .6, 1) * gain, E.light(h, trim, rough * .5, 2) * gain, ring)
    # The hole is filled dark. These sit on the rank-colored page, where a see-through hole vanishes.
    a = np.asarray(im).copy()
    y, x = np.mgrid[0:im.height, 0:im.width] - np.array([im.height - 1, im.width - 1]).reshape(2, 1, 1) / 2
    k = np.clip(hole - np.hypot(x, y) + .5, 0, 1)[..., None]
    a[..., :3] = (a[..., :3] * (1 - k) + np.array(HOLE) * k).astype(np.uint8)
    return Image.fromarray(a, "RGBA")


def save(im, name, dp, scales=(1, 2, 3)):
    pre = im.convert("RGBa")  # premultiplied: the color under clear pixels must not bleed in
    for scale in scales:
        px = dp * scale
        small = pre.resize((px, px), Image.LANCZOS).convert("RGBA")
        small.save(OUT / f"{name}{'' if scale == 1 else f'@{scale}x'}.png", optimize=True)


def shrink_cards():
    """Cut the big plates to a dithered 256-color palette: a third of the size, same look."""
    js = """const sharp=require('sharp'),fs=require('fs');(async()=>{for(const f of process.argv.slice(1)){
      const b=await sharp(f).png({palette:true,quality:95,effort:10,dither:1}).toBuffer();fs.writeFileSync(f,b)}})()"""
    subprocess.run(["node", "-e", js, *map(str, OUT.glob("*-card@3x.png"))], cwd=REPO, check=True)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for key in E.TIERS:
        art = trim_edge(Image.open(MARKETING / "ranks" / f"{key}.png").convert("RGBA"))
        save(art, key, 108)
        save(art, f"{key}-card", 196, (3,))
        for cut, (dp, *shape) in CUTS.items():
            save(trim_edge(simple(key, *shape)), f"{key}-{cut}", dp)
    shrink_cards()
    print(f"{sum(f.stat().st_size for f in OUT.glob('*.png')) / 1024:.0f} KB in {OUT}")


if __name__ == "__main__":
    main()
