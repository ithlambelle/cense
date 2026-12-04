"""Make the small Penny rigs (public/mascot/astro-pig/rigs/sm) from the full ones.

Each full rig holds about 21 artwork layers, each a 1024 x 1024 WebP drawn
across the whole 1024-unit canvas. Shown at 48 to 128 CSS px, a phone never
uses more than 256 device pixels across, so the small rigs keep the same
markup, motion and layout and only resample each layer to 256 x 256. A rig
drops from about 920 KB to about 65 KB; at those sizes it looks the same.

Run after scripts/import-penny-svg.py, with Pillow installed:
  /usr/bin/python3 scripts/shrink-penny-rigs.py
The output goes through the importer's own checks (compile_svg), so a small
rig is held to the same rules as a full one.
"""
from pathlib import Path
import base64, importlib.util, io, re, sys

from PIL import Image

LAYER_PX = 256
QUALITY = 85

HERE = Path(__file__).resolve().parent
RIGS = HERE.parent / 'public/mascot/astro-pig/rigs'
SMALL = RIGS / 'sm'

spec = importlib.util.spec_from_file_location('importer', HERE / 'import-penny-svg.py')
importer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(importer)

DATA = re.compile(r'(href=")data:image/(webp|png);base64,([A-Za-z0-9+/=]+)(")')


def shrink_layer(raw: bytes, px: int = LAYER_PX) -> bytes:
  image = Image.open(io.BytesIO(raw))
  image.load()
  if image.mode not in ('RGBA', 'RGB'):
    image = image.convert('RGBA')
  if max(image.size) > px:
    scale = px / max(image.size)
    image = image.resize((max(1, round(image.width * scale)), max(1, round(image.height * scale))), Image.LANCZOS)
  out = io.BytesIO()
  image.save(out, 'WEBP', quality=QUALITY, method=6)
  return out.getvalue()


def shrink_svg(text: str, px: int = LAYER_PX) -> str:
  def replace(match):
    small = shrink_layer(base64.b64decode(match.group(3), validate=True), px)
    return match.group(1) + 'data:image/webp;base64,' + base64.b64encode(small).decode('ascii') + match.group(4)
  result = DATA.sub(replace, text)
  # Same checks as an imported rig; the classes are already on the root.
  root_class = re.search(r'<svg[^>]*\bclass="astro-pig ([^"]*)"', result)
  checked = importer.compile_svg(result, root_class.group(1) if root_class else '')
  # compile_svg prepends the fill-mode rule; the full rig already has it.
  return checked.replace('.astro-pig * { animation-fill-mode: both; }\n.astro-pig * { animation-fill-mode: both; }', '.astro-pig * { animation-fill-mode: both; }', 1)


if __name__ == '__main__':
  SMALL.mkdir(parents=True, exist_ok=True)
  for pose in importer.POSES:
    full = (RIGS / (pose + '.svg')).read_text()
    small = shrink_svg(full)
    (SMALL / (pose + '.svg')).write_text(small)
    print(f'{pose}: {len(full):,} -> {len(small):,} bytes', file=sys.stderr)
