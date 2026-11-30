import importlib.util
from pathlib import Path
import unittest
spec = importlib.util.spec_from_file_location('importer', Path(__file__).with_name('import-penny-svg.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
class RigImportTests(unittest.TestCase):
 def test_finite_motion(self):
  source = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><style>.anim-wave g { animation: wave .8s ease infinite .4s; }</style><g /></svg>'
  result = module.compile_svg(source, 'anim-wave')
  self.assertIn('animation: wave .8s ease 3 .4s;', result)
  self.assertNotIn('infinite', result)
 def test_rejects_active_or_external_content(self):
  for child in ['<script />', '<foreignObject />', '<image href="https://example.com/a.png" />', '<g onclick="run()" />', '<style>@import "https://example.com/a.css";</style>']:
   with self.subTest(child=child), self.assertRaises(ValueError):
    module.compile_svg('<svg xmlns="http://www.w3.org/2000/svg">'+child+'</svg>', '')
 def test_rejects_entities(self):
  with self.assertRaises(ValueError): module.compile_svg('<!DOCTYPE svg><svg />', '')
if __name__ == '__main__': unittest.main()
