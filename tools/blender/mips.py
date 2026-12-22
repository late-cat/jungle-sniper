# Coverage-preserving mip chain for an alpha-tested card atlas (reviewer R1 grass).
# Each level is a premultiplied 2x2 box of the one above; its alpha is then scaled per atlas cell so the share of texels
# passing the alpha test equals full size (Castano), so distant tufts keep their density instead of turning into solid
# cut-outs. Colour under transparent texels is filled by float push-pull, so filtering never pulls in black.
# python3 mips.py <atlas.png> <out_dir> <name> <cols> <rows> [alpha_ref]
import sys, os, numpy as np
from PIL import Image
src, out, name, cols, rows = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), int(sys.argv[5])
ref = float(sys.argv[6]) if len(sys.argv) > 6 else 0.38
os.makedirs(out, exist_ok=True)
A = np.asarray(Image.open(src).convert('RGBA')).astype(np.float64) / 255.0
def down(x):  # 2x2 box (sizes are powers of two)
    if x.shape[0] == 1 and x.shape[1] == 1: return x
    h, w = max(1, x.shape[0] // 2), max(1, x.shape[1] // 2)
    if x.shape[0] == 1: return 0.5 * (x[:, 0::2] + x[:, 1::2])
    if x.shape[1] == 1: return 0.5 * (x[0::2] + x[1::2])
    return 0.25 * (x[0::2, 0::2] + x[1::2, 0::2] + x[0::2, 1::2] + x[1::2, 1::2])
def up(x, shape):
    return np.repeat(np.repeat(x, shape[0] // x.shape[0], 0), shape[1] // x.shape[1], 1)
def pushpull(rgb, a):  # fill colour where a == 0 from coverage-weighted coarser levels
    pm, w = rgb * a[..., None], a.copy(); levels = [(pm, w)]
    while levels[-1][1].shape[0] > 1 or levels[-1][1].shape[1] > 1:
        p, ww = levels[-1]; levels.append((down(p) * 4, down(ww) * 4))
    p, ww = levels[-1]; fill = p / np.maximum(ww, 1e-12)[..., None]
    for p, ww in reversed(levels[:-1]):
        fill = up(fill, ww.shape); has = ww > 1e-9
        fill = np.where(has[..., None], p / np.maximum(ww, 1e-12)[..., None] * np.minimum(ww, 1)[..., None] + fill * (1 - np.minimum(ww, 1))[..., None], fill)
    return np.where((a > 0)[..., None], rgb, fill)
def coverage(a, s): return (np.clip(a * s, 0, 1) > ref).mean()
def fit(a, target):
    if target <= 0: return 1.0
    lo, hi = 0.25, 16.0
    for _ in range(24):
        mid = (lo * hi) ** 0.5
        if coverage(a, mid) < target: lo = mid
        else: hi = mid
    return (lo * hi) ** 0.5
rgb0, a0 = A[..., :3], A[..., 3]
H, W = a0.shape; ch0, cw0 = H // rows, W // cols
targets = [[(a0[r*ch0:(r+1)*ch0, c*cw0:(c+1)*cw0] > ref).mean() for c in range(cols)] for r in range(rows)]
gtarget = (a0 > ref).mean()
pm, araw = rgb0 * a0[..., None], a0.copy()
lvl = 0
while True:
    rgb = pm / np.maximum(araw, 1e-12)[..., None]
    a = araw.copy(); h, w = a.shape; ch, cw = h // rows, w // cols
    if lvl > 0:
        if ch >= 2 and cw >= 2:
            for r in range(rows):
                for c in range(cols):
                    blk = a[r*ch:(r+1)*ch, c*cw:(c+1)*cw]; a[r*ch:(r+1)*ch, c*cw:(c+1)*cw] = np.clip(blk * fit(blk, targets[r][c]), 0, 1)
        elif a.size >= 64: a = np.clip(a * fit(a, gtarget), 0, 1)
    rgb = pushpull(np.where((araw > 0)[..., None], rgb, 0), np.where(araw > 0, np.maximum(araw, 1e-6), 0))
    img = np.concatenate([np.clip(rgb, 0, 1), a[..., None]], 2)
    Image.fromarray((img * 255 + 0.5).astype(np.uint8), 'RGBA').save(f'{out}/{name}_{lvl}.png')
    print(lvl, a.shape, 'cov', round(float((a > ref).mean()), 3), 'raw', round(float((araw > ref).mean()), 3))
    if h == 1 and w == 1: break
    pm, araw = down(pm), down(araw); lvl += 1
