# Packs leaf-cluster bakes into one 4 x 2 atlas (each cell 512 px) and fills clear texels with the leaves' own colour
# (push-pull), so mip levels never blend black into the crowns.  python3 tools/leaf_atlas.py out.png a.png b.png ... (8)
import sys
import numpy as np
from PIL import Image
out, srcs = sys.argv[1], sys.argv[2:]
S = 512
A = np.zeros((S * 2, S * 4, 4), np.float32)
for i, f in enumerate(srcs):
    im = np.asarray(Image.open(f).convert('RGBA').resize((S, S), Image.LANCZOS), np.float32) / 255
    y, x = (i // 4) * S, (i % 4) * S
    A[y:y + S, x:x + S] = im
def pushpull(px):
    lv = [np.concatenate([px[..., :3] * px[..., 3:], px[..., 3:]], -1)]
    while min(lv[-1].shape[:2]) > 1:
        p = lv[-1]; h, w = p.shape[0] // 2 * 2, p.shape[1] // 2 * 2; p = p[:h, :w]
        n = p[0::2, 0::2] + p[1::2, 0::2] + p[0::2, 1::2] + p[1::2, 1::2]
        s = np.maximum(n[..., 3:], 1); n = np.where(n[..., 3:] > 1, n / s, n); lv.append(n)
    for l in range(len(lv) - 2, -1, -1):
        c, u = lv[l], lv[l + 1]
        up = np.repeat(np.repeat(u, 2, 0), 2, 1)
        up = np.pad(up, ((0, max(0, c.shape[0] - up.shape[0])), (0, max(0, c.shape[1] - up.shape[1])), (0, 0)), mode='edge')[:c.shape[0], :c.shape[1]]
        a = c[..., 3:]; uw = np.maximum(up[..., 3:], 1e-6)
        c[..., :3] = c[..., :3] + (1 - a) * up[..., :3] / uw; c[..., 3:] = 1
    rgb = lv[0][..., :3]
    a = px[..., 3:]
    return np.where(a > 0.98, px[..., :3], rgb)
rgb = pushpull(A.copy())
o = np.concatenate([np.clip(rgb, 0, 1), A[..., 3:]], -1)
Image.fromarray((o * 255 + 0.5).astype(np.uint8), 'RGBA').save(out)
print('atlas', out, o.shape)
