"""Contact sheet of search thumbnails, numbered like the search list.
   python3 tools/sheet.py <role>  -> assets-src/thumbs/<role>_sheet.jpg"""
import sys, os, glob
from PIL import Image, ImageDraw, ImageFont

role = sys.argv[1]
root = os.path.join(os.path.dirname(__file__), '..', 'assets-src', 'thumbs')
files = sorted(glob.glob(os.path.join(root, role, '*.jpg')))
W, H, cols = 320, 180, 6
rows = (len(files) + cols - 1) // cols
sheet = Image.new('RGB', (W * cols, H * rows), (20, 20, 20))
d = ImageDraw.Draw(sheet)
try:
    font = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 28)
except Exception:
    font = ImageFont.load_default()
for i, f in enumerate(files):
    try:
        im = Image.open(f).convert('RGB')
    except Exception:
        continue
    im.thumbnail((W, H))
    x, y = (i % cols) * W, (i // cols) * H
    sheet.paste(im, (x + (W - im.width) // 2, y + (H - im.height) // 2))
    n = os.path.basename(f)[:2]
    d.rectangle([x, y, x + 44, y + 34], fill=(0, 0, 0))
    d.text((x + 5, y + 2), n, fill=(255, 220, 0), font=font)
out = os.path.join(root, f'{role}_sheet.jpg')
sheet.save(out, quality=82)
print(out)
