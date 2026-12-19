"""Regenerate the tiny label font: pip install fonttools; pass original TTF and OFL.txt."""
import argparse, base64, hashlib, io, pathlib, re
from fontTools import subset
from fontTools.ttLib import TTFont

root = pathlib.Path(__file__).resolve().parent.parent / 'src'
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('font', type=pathlib.Path)
parser.add_argument('license', type=pathlib.Path)
args = parser.parse_args()
labels = re.findall(r"name: '([^']+)'", (root / 'features/home/stats-range.ts').read_text())
chars = ''.join(sorted(set(''.join(labels) + '0123456789年月日起 -')))
font = TTFont(args.font)
missing = set(map(ord, chars)) - set(font.getBestCmap())
if missing:
    raise ValueError('Missing source glyphs: ' + ''.join(map(chr, sorted(missing))))
options = subset.Options()
options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14, 16, 17, 18]
worker = subset.Subsetter(options=options)
worker.populate(text=chars)
worker.subset(font)
# Modified fonts must not retain the upstream reserved family name.
names = {1: 'MahjongTagKai', 2: 'Medium', 3: 'MahjongTagKai-Medium-subset',
         4: 'Mahjong Tag Kai Medium', 6: 'MahjongTagKai-Medium',
         16: 'MahjongTagKai', 17: 'Medium', 18: 'Mahjong Tag Kai Medium'}
for record in font['name'].names:
    if record.nameID in names:
        record.string = names[record.nameID].encode(record.getEncoding(), errors='replace')
font.flavor = 'woff'
out = io.BytesIO()
font.save(out)
data = out.getvalue()
if len(data) > 40000:
    raise ValueError('Font subset exceeds the intended 40KB limit')
encoded = base64.b64encode(data).decode('ascii')
css = ('/* LXGW WenKai Medium v1.530, OFL-1.1; renamed character subset.\n'
       ' * Source: https://github.com/lxgw/LxgwWenKai/releases/tag/v1.530\n'
       ' * License: tag-font.OFL.txt; regenerate with scripts/subset-tag-font.py.\n'
       f' * {len(chars)} characters, {len(data)} WOFF bytes; source SHA256: {hashlib.sha256(args.font.read_bytes()).hexdigest()}\n'
       ' */\n@font-face {\n  font-family: "MahjongTagKai";\n  font-style: normal;\n'
       '  font-weight: 500;\n  font-display: swap;\n'
       f'  src: url("data:font/woff;base64,{encoded}") format("woff");\n}}\n')
(root / 'styles/tag-font.wxss').write_text(css)
(root / 'styles/tag-font.OFL.txt').write_bytes(args.license.read_bytes())
print(f'Generated label font: {len(chars)} characters, {len(data)} WOFF bytes, {len(css.encode())} CSS bytes')
