"""Build reviewed, self-contained image assets without executing source markup.
Usage: /usr/bin/python3 scripts/import-penny-svg.py /path/to/astro-pigs/svg
"""
from pathlib import Path
import base64, math, re, sys
import xml.etree.ElementTree as ET

POSES = {
 'hello': ('floating', 'anim-wave anim-tilt anim-blink anim-ears anim-float'),
 'proud': ('thumbs-up', 'anim-thumb anim-nod anim-twinkle'),
 'thinking': ('star-chaser-front', 'anim-reach anim-star-drift anim-blink anim-twinkle'),
 'sparkle': ('star-chaser-front', 'anim-star-spin anim-star-glow anim-twinkle anim-float anim-blink'),
 'wiggle': ('top-down', 'anim-tumble anim-swim anim-squish anim-shine'),
 'sleepy': ('floating', 'eyes-closed ears-down no-motion anim-nod anim-float'),
 'happy': ('standing', 'eyes-squint anim-bounce anim-tail anim-kick anim-ears'),
 'idle': ('standing', 'anim-float anim-blink anim-tail anim-shine'),
 'sad': ('standing', 'eyes-sad ears-down anim-float anim-blink'),
 'swim': ('floating', 'anim-kick anim-tail anim-float anim-blink'),
 'zoomies': ('standing-front', 'anim-spin anim-kick anim-tail'),
}

def compile_svg(text, classes):
 if '<!DOCTYPE' in text.upper() or '<!ENTITY' in text.upper():
  raise ValueError('XML declarations/entities are not allowed')
 root = ET.fromstring(text)
 ns = '{http://www.w3.org/2000/svg}'
 for node in root.iter():
  if node.tag not in {ns + name for name in ['svg', 'g', 'image', 'style']}:
   raise ValueError('Unexpected SVG element: ' + node.tag)
  for name, value in node.attrib.items():
   local = name.rsplit('}', 1)[-1].lower()
   if local.startswith('on'):
    raise ValueError('Event handlers are not allowed')
   if local in ('href', 'src'):
    if node.tag != ns + 'image' or not value.startswith(('data:image/png;base64,', 'data:image/webp;base64,')):
     raise ValueError('Only embedded PNG/WebP artwork is allowed')
    raw = base64.b64decode(value.split(',', 1)[1], validate=True)
    if not (raw.startswith(b'\x89PNG\r\n\x1a\n') or (raw[:4] == b'RIFF' and raw[8:12] == b'WEBP')):
     raise ValueError('Invalid embedded artwork')
   elif re.search(r'url\s*\(|javascript:|expression\s*\(', value, re.I):
    raise ValueError('External/active attribute content is not allowed')
  if node.tag == ns + 'style':
   css = node.text or ''
   if re.search(r'@import|url\s*\(|expression\s*\(', css, re.I):
    raise ValueError('External CSS resources are not allowed')
   def finite(match):
    duration = float(match.group(2))
    count = max(1, math.floor(2.4 / duration + 1e-6))
    return match.group(1) + match.group(2) + 's' + match.group(3).replace('infinite', str(count)) + ';'
   css = re.sub(r'(animation:\s*[\w-]+\s+)([\d.]+)s([^;{}]*);', finite, css)
   if 'infinite' in css:
    raise ValueError('Unconverted infinite animation')
   node.text = '.astro-pig * { animation-fill-mode: both; }\n' + css
 root.set('class', 'astro-pig ' + classes)
 ET.register_namespace('', 'http://www.w3.org/2000/svg')
 ET.register_namespace('xlink', 'http://www.w3.org/1999/xlink')
 return ET.tostring(root, encoding='unicode')

if __name__ == '__main__':
 source = Path(sys.argv[1])
 output = Path(__file__).resolve().parents[1] / 'public/mascot/astro-pig/rigs'
 output.mkdir(parents=True, exist_ok=True)
 for pose, (rig, classes) in POSES.items():
  svg = compile_svg((source / (rig + '.svg')).read_text(), classes)
  (output / (pose + '.svg')).write_text(svg)
  still_classes = ' '.join(c for c in classes.split() if not c.startswith('anim-'))
  (output / (pose + '-still.svg')).write_text(compile_svg((source / (rig + '.svg')).read_text(), still_classes))
  print(pose, len(svg))
 (output / 'avatar.svg').write_text(compile_svg((source / 'floating.svg').read_text(), ''))
