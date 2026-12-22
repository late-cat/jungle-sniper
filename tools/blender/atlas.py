# Packs baked tuft PNGs into one atlas with colour bled into the transparent area (no dark fringes when alpha-tested or mipped).
# python3 atlas.py <in_dir> <out.png> <cols> <rows> name1 name2 ...
import sys, json
from PIL import Image, ImageFilter
ind, out, cols, rows, names = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), sys.argv[5:]
cells = [Image.open(f'{ind}/{n}.png').convert('RGBA') for n in names]
cw, ch = cells[0].size; A = Image.new('RGBA', (cw * cols, ch * rows), (0, 0, 0, 0))
for i, c in enumerate(cells): A.paste(c, ((i % cols) * cw, (i // cols) * ch))
# bleed: repeatedly spread colour of covered pixels outwards (premultiplied blur), keep original alpha
rgb = A.copy(); a = A.getchannel('A')
import numpy as np
arr = np.asarray(A).astype(np.float32) / 255; col = arr[..., :3] * arr[..., 3:4]; w = arr[..., 3:4].copy()
filled = col.copy(); fw = w.copy()
for r in [1, 2, 4, 8, 16, 32, 64]:
    P = Image.fromarray(np.clip(np.concatenate([filled, fw], 2) * 255, 0, 255).astype(np.uint8), 'RGBA')
    B = np.asarray(P.filter(ImageFilter.BoxBlur(r))).astype(np.float32) / 255
    bc, bw = B[..., :3], B[..., 3:4]
    m = fw < 0.999
    filled = np.where(m, np.where(bw > 1e-4, bc / np.maximum(bw, 1e-4), filled), filled); fw = np.where(m, np.maximum(fw, (bw > 1e-4).astype(np.float32)), fw)
outc = np.where(w > 0.004, arr[..., :3], filled)
res = np.concatenate([outc, arr[..., 3:4]], 2)
Image.fromarray(np.clip(res * 255, 0, 255).astype(np.uint8), 'RGBA').save(out)
print('atlas', out, A.size)
