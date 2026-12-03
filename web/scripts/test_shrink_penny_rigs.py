import base64, importlib.util, io, re
from pathlib import Path
import unittest

from PIL import Image

spec = importlib.util.spec_from_file_location('shrink', Path(__file__).with_name('shrink-penny-rigs.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def layer(px):
  out = io.BytesIO()
  Image.new('RGBA', (px, px), (230, 140, 200, 128)).save(out, 'WEBP')
  return base64.b64encode(out.getvalue()).decode('ascii')


RIG = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" class="astro-pig anim-wave">'
       '<style>.astro-pig * { animation-fill-mode: both; }\n@media (prefers-reduced-motion: reduce) { * { animation: none !important; } }</style>'
       '<g id="pig"><image href="data:image/webp;base64,{}" x="0" y="0" width="1024" height="1024" /></g></svg>')


class ShrinkTests(unittest.TestCase):
  def test_resamples_layers_and_keeps_the_markup(self):
    small = module.shrink_svg(RIG.replace('{}', layer(1024)))
    data = re.search(r'base64,([^"]+)"', small).group(1)
    self.assertEqual(Image.open(io.BytesIO(base64.b64decode(data))).size, (256, 256))
    strip = lambda s: re.sub(r'href="data:[^"]*"', 'href=X', s)
    self.assertIn('width="1024" height="1024"', small)
    self.assertEqual(small.count('animation-fill-mode: both'), 1)
    self.assertIn('class="astro-pig anim-wave"', strip(small))

  def test_leaves_small_layers_at_their_size(self):
    small = module.shrink_svg(RIG.replace('{}', layer(100)))
    data = re.search(r'base64,([^"]+)"', small).group(1)
    self.assertEqual(Image.open(io.BytesIO(base64.b64decode(data))).size, (100, 100))

  def test_still_rejects_active_content(self):
    with self.assertRaises(ValueError):
      module.shrink_svg(RIG.replace('{}', layer(64)).replace('<g id="pig">', '<g id="pig" onclick="run()">'))


if __name__ == '__main__':
  unittest.main()
