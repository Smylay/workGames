# The ground, straight from above, 2 m across and seamless. Two pictures for each: colour, and shape (slope x, slope y, height).
from kit import *
from scipy import ndimage as nd
WHAT = sys.argv[2] if len(sys.argv) > 2 else 'all'
N, W = 1024, 2.0
A = np.array

def noise(scale, seed, octaves=5, gain=0.5, n=N):
    """seamless, about -1 to 1. scale: blobs across the tile"""
    r = np.random.default_rng(seed); out = np.zeros((n, n)); a = 1.0; t = 0
    fy, fx = np.meshgrid(np.fft.fftfreq(n) * n, np.fft.fftfreq(n) * n, indexing='ij'); q = np.hypot(fx, fy)
    for o in range(octaves):
        f = scale * 2 ** o
        if f > n / 2.2: break
        w = np.exp(-((q - f) / (f * 0.45)) ** 2); z = np.fft.ifft2(np.fft.fft2(r.normal(size=(n, n))) * w).real
        out += a * z / (z.std() * 2.2); t += a; a *= gain
    return out / t * 1.4

def ridged(scale, seed, octaves=4): return 1 - np.abs(noise(scale, seed, octaves)) * 2
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def blur(a, s): return nd.gaussian_filter(a, s, mode='wrap')
def mix(a, b, t): t = np.asarray(t)[..., None] if np.ndim(t) == 2 else t; return A(a) * (1 - t) + A(b) * t

def cells(count, seed):
    """seamless stones: distance to the nearest and the second nearest point, and which point it is"""
    from scipy.spatial import cKDTree
    r = np.random.default_rng(seed); p = r.uniform(0, 1, (count, 2)); q = np.concatenate([p + [i, j] for i in (-1, 0, 1) for j in (-1, 0, 1)])
    y, x = np.meshgrid((np.arange(N) + 0.5) / N, (np.arange(N) + 0.5) / N, indexing='ij')
    d, i = cKDTree(q).query(np.c_[x.ravel(), y.ravel()], k=2, workers=-1); s = math.sqrt(1 / count)
    return d[:, 0].reshape(N, N) / s, d[:, 1].reshape(N, N) / s, (i[:, 0] % count).reshape(N, N)

def slopes(h, metres=1.0):
    """h in metres"""
    k = N / W * metres; gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k / 2; gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k / 2
    l = np.sqrt(gx * gx + gy * gy + 1); return -gx / l, -gy / l

def write(name, colour, h=None, slope=None, span=None, shade=1.0, q=84):
    """colour is linear light; shade darkens hollows"""
    sx, sy = slope if slope else slopes(h)
    lo, hi = span or (np.percentile(h, 0.5), np.percentile(h, 99.5))
    if np.isscalar(shade): cave = np.clip((blur(h, 6) - h) / 0.006, -0.5, 1) * 0.35 * shade; shade = 1 - np.clip(cave, 0, 1)
    save(np.sqrt(np.clip(colour * shade[..., None], 0, 1)), f'ground-{name}-colour.webp', q)
    save(np.dstack([sx * 0.5 + 0.5, sy * 0.5 + 0.5, np.clip((h - lo) / (hi - lo), 0, 1)]), f'ground-{name}-shape.webp', q)

# ---------------------------------------------------------------- stones and blades, made as solids and seen from above
def rock(r, sub):
    import bmesh
    b = bmesh.new(); bmesh.ops.create_icosphere(b, subdivisions=sub, radius=1); v = A([q.co[:] for q in b.verts]); f = A([[q.index for q in p.verts] for p in b.faces]); b.free()
    for _ in range(9): # cut flat faces, as broken stone has
        n = r.normal(size=3); n /= np.linalg.norm(n); d = r.uniform(0.62, 0.95); o = np.maximum(0, v @ n - d); v = v - o[:, None] * n * 0.92
    return v * r.uniform(0.7, 1.15, 3), f

def scatter(sizes, sink, colours, seed, soil, lump=0.006, sub=2):
    """sizes: radius in metres for every stone. sink: how deep they sit. soil: colour below"""
    r = np.random.default_rng(seed); kinds = [rock(r, sub) for _ in range(14)]
    V, F, C, n = [], [], [], 0
    base = noise(5, seed + 1, 6) * lump
    for R in sizes:
        v, f = kinds[r.integers(14)]; a = r.uniform(0, 6.28); c, s = math.cos(a), math.sin(a)
        x, y = r.uniform(0, W, 2); g = base[int(y / W * N) % N, int(x / W * N) % N]
        q = v * [1, 1, r.uniform(0.5, 0.8)] @ A([[c, s, 0], [-s, c, 0], [0, 0, 1]]) * R + [0, 0, g + R * r.uniform(*sink)]
        col = A(colours[r.integers(len(colours))]) * r.uniform(0.62, 1.28)
        for dx in (-W, 0, W):
            for dy in (-W, 0, W):
                if -R * 1.3 < x + dx < W + R * 1.3 and -R * 1.3 < y + dy < W + R * 1.3:
                    V.append(q + [x + dx, y + dy, 0]); F.append(f + n); C.append(np.tile(col, (len(q), 1))); n += len(q)
    fresh(); obj(mesh('stones', np.concatenate(V), np.concatenate(F), np.concatenate(C)))
    return bed(base, soil, seed)

def bed(base, soil, seed):
    m = 257; t = np.linspace(0, W, m); y, x = np.meshgrid(t, t, indexing='ij'); at = lambda a: a[(y / W * N).astype(int) % N, (x / W * N).astype(int) % N]
    i = np.arange((m - 1) * m).reshape(m - 1, m)[:, :-1].ravel(); col = mix(soil[0], soil[1], np.clip(0.5 + noise(9, seed + 5, 6), 0, 1))
    obj(mesh('bed', np.c_[x.ravel(), y.ravel(), at(base).ravel()], np.r_[np.c_[i, i + 1, i + m + 1], np.c_[i, i + m + 1, i + m]], at(col).reshape(-1, 3), True))
    return col

def above(ao=0.05, samples=16):
    """colour, height, slopes and shade of what stands there"""
    camera((W / 2, W / 2, 5), (0, 0, 0), W, N, N, samples)
    c = shot(colour_mat(), 'c')[..., :3]; nrm = shot(vector_mat('n', 'Normal', (.5, .5, .5), (.5, .5, .5)), 'n'); z = shot(vector_mat('z', 'Position', (0, 0, 5), (0, 0, .5)), 'z')[..., 2]; a = shot(ao_mat(ao, 8), 'a')[..., 0]
    # pictures run downwards, y runs up
    return c, (z - 0.5) / 5, (nrm[..., 0] * 2 - 1, -(nrm[..., 1] * 2 - 1)), a

def gravel():
    r = np.random.default_rng(3)
    s = np.concatenate([r.uniform(0.018, 0.034, 200), r.uniform(0.010, 0.018, 1900), r.uniform(0.005, 0.010, 11000), r.uniform(0.0028, 0.005, 12000)])
    scatter(s, (0.05, 0.5), [(0.30, 0.265, 0.225), (0.24, 0.225, 0.205), (0.36, 0.31, 0.25), (0.20, 0.17, 0.145), (0.29, 0.23, 0.175)], 3, [(0.21, 0.155, 0.105), (0.30, 0.235, 0.165)], 0.008, 1)
    c, h, s, a = above(0.03); fine = noise(180, 9, 2) * 0.10 + 1; write('gravel', c * fine[..., None], h, s, shade=0.42 + 0.58 * a)

def hardpack():
    r = np.random.default_rng(4)
    s = np.concatenate([r.uniform(0.012, 0.026, 120), r.uniform(0.006, 0.012, 700), r.uniform(0.003, 0.006, 3600)])
    scatter(s, (-0.72, -0.28), [(0.31, 0.27, 0.22), (0.26, 0.235, 0.20), (0.22, 0.18, 0.14)], 4, [(0.245, 0.18, 0.12), (0.325, 0.25, 0.175)], 0.005, 1)
    c, h, s, a = above(0.02); g = noise(140, 19, 3); h = h + g * 0.0006; q = slopes(g * 0.0006); write('hardpack', c * (1 + g * 0.16)[..., None], h, (s[0] + q[0], s[1] + q[1]), shade=0.55 + 0.45 * a)

def tarmac():
    d1, d2, i = cells(26000, 5); r = np.random.default_rng(5); edge = d2 - d1; top = smooth(0.02, 0.42, edge); lift = r.uniform(0, 1, 26000)[i]
    h = (top * (0.35 + 0.65 * lift)) * 0.0022; tone = r.uniform(0.045, 0.125, 26000)[i]; warm = r.uniform(-1, 1, 26000)[i]
    c = mix((0.022, 0.022, 0.024), np.dstack([tone * (1 + 0.10 * warm), tone, tone * (1 - 0.10 * warm)]), top * (0.25 + 0.75 * smooth(0.25, 0.7, lift)))
    c *= (1 + noise(3, 6, 5) * 0.22)[..., None]; crack = smooth(0.965, 0.995, ridged(2.2, 8, 5)) * smooth(-0.1, 0.35, noise(2, 11, 2))
    write('tarmac', c * (1 - 0.7 * crack)[..., None], h - crack * 0.004, shade=1 - 0.3 * (1 - top))

def mud():
    big = noise(3, 21, 6, 0.52); clod = ridged(9, 22, 5); h = big * 0.016 + clod * 0.010 + noise(40, 23, 4) * 0.0022; wet = smooth(0.1, -0.35, h / 0.02)
    c = mix((0.17, 0.115, 0.07), (0.050, 0.032, 0.021), np.clip(0.55 - h / 0.045, 0, 1)) * (1 + noise(30, 24, 5) * 0.28)[..., None]
    write('mud', c, h, shade=1 - 0.35 * smooth(0, 0.012, blur(h, 9) - h))

def snow():
    h = noise(3, 31, 5, 0.42) * 0.010 + noise(16, 32, 4) * 0.0028 + np.maximum(0, noise(60, 33, 3) - 0.25) * 0.003
    c = mix((0.80, 0.85, 0.92), (0.93, 0.95, 0.97), np.clip(0.5 + h / 0.02, 0, 1)); dirt = smooth(0.35, 0.9, noise(5, 34, 6)) * 0.13
    write('snow', mix(c, (0.45, 0.40, 0.34), dirt), h, shade=1 - 0.12 * smooth(0, 0.006, blur(h, 8) - h))

def ice():
    d1, d2, _ = cells(16, 41); e1, e2, _ = cells(70, 47); w = noise(20, 48, 4) * 0.02; crack = np.maximum(smooth(0.045, 0.006, d2 - d1 + w), 0.6 * smooth(0.05, 0.01, e2 - e1 + w) * smooth(0, 0.5, noise(3, 49, 3))); haze = np.clip(noise(4, 42, 6) * 0.5 + 0.35, 0, 1); bub = smooth(0.55, 0.9, noise(70, 43, 2))
    c = mix((0.055, 0.13, 0.165), (0.36, 0.50, 0.56), haze * 0.75); c = mix(c, (0.80, 0.88, 0.92), np.clip(crack * 0.75 + bub * 0.25, 0, 1)); f = smooth(0.25, 0.7, noise(3, 44, 6)); c = mix(c, (0.80, 0.85, 0.90), f * 0.55)
    write('ice', c, noise(4, 46, 3) * 0.0012 + crack * 0.0006 + f * 0.001, shade=np.ones((N, N)))

def turf(name, n, cols, long, flat, soil, seed, moss=None):
    r = np.random.default_rng(seed); fresh(); base = noise(4, seed, 5) * 0.012; V, F, C = [], [], []
    x, y = r.uniform(0, W, (2, n)); a = r.uniform(0, 6.283, n); L = r.uniform(0.5, 1.2, n) * long; k = r.uniform(0.6, 1.35, n); c = A(cols)[r.integers(len(cols), size=n)] * k[:, None]
    d = np.c_[np.cos(a), np.sin(a)]; w = np.c_[-d[:, 1], d[:, 0]] * r.uniform(0.0010, 0.0024, n)[:, None]; z0 = base[(y / W * N).astype(int) % N, (x / W * N).astype(int) % N]; up = r.uniform(*flat, n) * L
    rows = []
    for u, wd, dark in ((0, 1, 0.45), (0.45, 0.9, 0.85), (1, 0.05, 1.2)):
        p = np.c_[x, y] + d * (L * u ** 1.3)[:, None]; z = z0 + up * math.sin(u * 1.75)
        for s in (-1, 1): rows.append((np.c_[p + w * s * wd, z], c * dark))
    for dx in (-W, 0, W):
        for dy in (-W, 0, W):
            keep = (x + dx > -long) & (x + dx < W + long) & (y + dy > -long) & (y + dy < W + long); m = int(keep.sum())
            if not m: continue
            b = sum(len(q) for q in V); idx = np.arange(m)
            for p, q in rows: V.append(p[keep] + [dx, dy, 0]); C.append(q[keep])
            for t in ((0, 1, 2), (1, 3, 2), (2, 3, 4), (3, 5, 4)): F.append(np.c_[[idx + b + m * e for e in t]].T)
    obj(mesh('blades', np.concatenate(V), np.concatenate(F), np.concatenate(C))); bed(base, soil, seed)
    c, h, s, a = above(0.05); g = 0.55; write(name, c * (1 + noise(5, seed + 3, 4) * 0.25)[..., None], h, (s[0] * g, s[1] * g), shade=0.28 + 0.72 * a, q=80)

def grass(): turf('grass', 110000, [(0.085, 0.115, 0.032), (0.12, 0.135, 0.04), (0.06, 0.09, 0.028), (0.22, 0.18, 0.08), (0.30, 0.24, 0.125)], 0.075, (0.15, 0.9), [(0.05, 0.045, 0.025), (0.075, 0.06, 0.035)], 51)
def floor_(): turf('floor', 90000, [(0.145, 0.085, 0.042), (0.20, 0.12, 0.06), (0.10, 0.06, 0.035), (0.065, 0.085, 0.03), (0.09, 0.115, 0.035)], 0.03, (0.02, 0.25), [(0.055, 0.038, 0.024), (0.05, 0.065, 0.02)], 61)

ALL = dict(gravel=gravel, hardpack=hardpack, tarmac=tarmac, mud=mud, snow=snow, ice=ice, grass=grass, floor=floor_)
for k in (ALL if WHAT == 'all' else WHAT.split(',')): ALL[k]()
