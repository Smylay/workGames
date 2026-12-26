# Trees and undergrowth, each seen from the side. Writes trees-colour, trees-shape, brush-colour, brush-shape (webp).
#   colour: what it is painted, with alpha.   shape: slope x, slope y, and how open to the sky it is.
from kit import *
from scipy import ndimage as nd
WHAT = sys.argv[2] if len(sys.argv) > 2 else 'all'
A = np.array

def tube(points, radii, sides=6):
    P = A(points, float); n = len(P); v, f = [], []
    for i in range(n):
        t = P[min(n - 1, i + 1)] - P[max(0, i - 1)]; t /= np.linalg.norm(t) + 1e-9
        a = np.cross(t, [0.3, 0.9, 0.1]); a /= np.linalg.norm(a); b = np.cross(t, a)
        for k in range(sides):
            u = 2 * math.pi * k / sides; v.append(P[i] + radii[i] * (math.cos(u) * a + math.sin(u) * b))
    for i in range(n - 1):
        for k in range(sides):
            p, q = i * sides + k, i * sides + (k + 1) % sides
            f += [[p, q, p + sides], [q, q + sides, p + sides]]
    return A(v), A(f)

class Heap:
    def __init__(s): s.v, s.f, s.c, s.n = [], [], [], 0
    def add(s, v, f, c):
        v = A(v, float).reshape(-1, 3); s.v.append(v); s.f.append(A(f).reshape(-1, 3) + s.n); s.n += len(v)
        c = A(c, float); s.c.append(np.broadcast_to(c, v.shape).copy())
    def tris(s, base, tip, side, width, colour):
        """many thin triangles at once: needles and blades"""
        n = len(base); v = np.stack([base - side * width, base + side * width, tip], 1).reshape(-1, 3)
        s.add(v, np.arange(n * 3).reshape(-1, 3), np.repeat(colour, 3, 0))
    def mesh(s, name): return mesh(name, np.concatenate(s.v), np.concatenate(s.f), np.concatenate(s.c))

def unit(v): return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-9)

def spruce_branch(seed, green, droop=0.35, length=2.0):
    """grows along +x, up is z"""
    r = np.random.default_rng(seed); h = Heap()
    t = np.linspace(0, 1, 14)
    stem = np.c_[t * length, 0.05 * np.sin(t * 5 + seed) * t, -droop * length * 0.5 * np.sin(t * 2.2) + 0.16 * length * t ** 3]
    h.add(*tube(stem, 0.016 * (1 - t * 0.85), 5), (0.16, 0.11, 0.075))
    at = lambda q: np.stack([np.interp(q, t, stem[:, k]) for k in range(3)], -1)
    for i, q in enumerate(np.linspace(0.06, 1, 60)):
        side = 1 if i % 2 else -1
        L = length * (0.10 + 0.26 * math.sin(min(1, q * 1.25) * math.pi * 0.78 + 0.25)) * r.uniform(0.7, 1.12) if q < 0.98 else 0.2
        d = unit(A([0.75 + q * 0.5, side * (1.0 - q * 0.35), -0.28 + r.normal(0, 0.12)]))
        if q >= 0.98: d = unit(A([1, 0, 0.25]))
        u = np.linspace(0, 1, 7)[:, None]
        tw = at(q) + d * u * L + A([0, 0, -0.32]) * L * u ** 2
        h.add(*tube(tw, 0.0045 * (1 - u[:, 0] * 0.6), 3), (0.2, 0.135, 0.08))
        # smaller twigs on the twig, then needles on all of them
        lines = [tw]
        for j, w in enumerate(np.linspace(0.18, 0.92, max(2, int(L / 0.055)))):
            s2 = 1 if j % 2 else -1
            perp = unit(np.cross(d, [0, 0, 1])) * s2
            l2 = L * 0.42 * (1 - w * 0.75) * r.uniform(0.7, 1.2)
            p0 = np.stack([np.interp(w, u[:, 0], tw[:, k]) for k in range(3)])
            lines.append(p0 + (d * 0.75 + perp * 0.8 + A([0, 0, -0.25])) * u * l2)
        for li in lines:
            n = max(10, int(np.linalg.norm(li[-1] - li[0]) / 0.0042))
            w = r.uniform(0, 1, n); b = np.stack([np.interp(w, u[:, 0], li[:, k]) for k in range(3)], -1)
            ax = unit(li[-1] - li[0]); rnd = unit(r.normal(size=(n, 3)) + A([0, 0, 0.35]))
            dirn = unit(rnd - (rnd @ ax)[:, None] * ax * 0.8 + ax * 0.75)
            tip = b + dirn * r.uniform(0.014, 0.024, (n, 1))
            sd = unit(np.cross(dirn, r.normal(size=(n, 3))))
            fresh_ = np.clip((w - 0.6) * 1.6, 0, 1)[:, None] * r.uniform(0.2, 1)
            c = A(green) * r.uniform(0.72, 1.25, (n, 1)) * (1 - fresh_) + A(green) * A([1.75, 1.6, 1.1]) * fresh_
            h.tris(b, tip, sd, 0.0021, c)
    return h.mesh(f'branch{seed}')

def spruce(seed, H=12.0, spread=2.15, green=(0.062, 0.098, 0.040), bare=0.05, gap=0.27):
    r = np.random.default_rng(seed)
    kinds = [spruce_branch(seed * 10 + k, green, 0.30 + 0.10 * k) for k in range(4)]
    z = np.linspace(0, H, 24); lean = r.normal(0, 0.05, 2)
    c = np.c_[lean[0] * np.sin(z / H * 3) , lean[1] * np.sin(z / H * 2.4), z]
    v, f = tube(c, 0.17 * (1 - z / H) ** 0.8 + 0.008, 10)
    bark = A([0.135, 0.10, 0.078]) * r.uniform(0.7, 1.3, (len(v), 1))
    obj(mesh('trunk', v, f, bark))
    y = bare * H
    while y < H * 0.985:
        k = 1 - y / H
        n = 6 if k > 0.12 else 5
        a0 = r.uniform(0, 6.28)
        R = spread * (k ** 0.82) * r.uniform(0.80, 1.10) + 0.10
        for j in range(n):
            L = R * r.uniform(0.72, 1.12)
            s = L / 2.0
            tilt = 0.08 + 0.55 * (y / H) ** 2.2
            obj(kinds[r.integers(4)], (c[:, 0][min(23, int(y / H * 23))], 0, y + r.uniform(-0.09, 0.09)), (r.normal(0, 0.12), -tilt + r.normal(0, 0.07), a0 + j * 6.283 / n + r.normal(0, 0.18)), (s, s * 1.05, s * r.uniform(0.9, 1.15)))
        y += gap * (0.55 + 0.65 * k) * r.uniform(0.8, 1.2)
    return H

def leaves(h, r, p, n, size, col, spread):
    b = p[r.integers(len(p), size=n)] + r.normal(0, spread, (n, 3))
    d = unit(r.normal(size=(n, 3)) + A([0, 0, -0.5])); s = unit(np.cross(d, r.normal(size=(n, 3)))); w = size * r.uniform(0.7, 1.3, (n, 1))
    v = np.stack([b, b + d * w * 0.5 + s * w * 0.4, b + d * w, b + d * w * 0.5 - s * w * 0.4], 1).reshape(-1, 3)
    i = np.arange(n)[:, None] * 4; f = np.concatenate([i + A([[0, 1, 2]]), i + A([[0, 2, 3]])])
    c = A(col)[r.integers(len(col), size=n)] * r.uniform(0.7, 1.25, (n, 1))
    h.add(v, f, np.repeat(c, 4, 0))

def birch(seed, H=11.0):
    r = np.random.default_rng(seed); h = Heap(); z = np.linspace(0, H, 30)
    c = np.c_[0.25 * np.sin(z / H * 3.2), 0.1 * np.cos(z / H * 4), z]
    v, f = tube(c, 0.12 * (1 - z / H) ** 0.9 + 0.006, 10)
    # birch bark: pale, with short dark bars
    bar = (np.sin(v[:, 2] * 23 + 3 * np.sin(v[:, 2] * 3.1)) + r.normal(0, 0.7, len(v)) > 1.15)[:, None]
    h.add(v, f, np.where(bar, A([0.10, 0.09, 0.08]), A([0.56, 0.53, 0.47]) * r.uniform(0.75, 1.1, (len(v), 1))) * np.clip(0.35 + v[:, 2:3] / 1.6, 0.4, 1))
    tips = []
    for y in np.linspace(H * 0.24, H * 0.97, 46):
        k = 1 - y / H; a = r.uniform(0, 6.28); L = (0.5 + 2.3 * math.sin(min(1, k * 1.5 + 0.12) * math.pi * 0.62)) * r.uniform(0.7, 1.1)
        u = np.linspace(0, 1, 9)[:, None]; o = np.stack([np.interp(y, z, c[:, q]) for q in range(3)])
        d = A([math.cos(a), math.sin(a), 0])
        b = o + d * u * L * 0.8 + A([0, 0, 1]) * (u * L * 0.85 - u ** 2.4 * L * 0.62)
        h.add(*tube(b, 0.02 * k ** 0.5 * (1 - u[:, 0] * 0.8) + 0.002, 4), (0.12, 0.085, 0.07))
        for q in r.uniform(0.3, 1, 9):
            p = np.stack([np.interp(q, u[:, 0], b[:, e]) for e in range(3)])
            hang = p + (d * 0.25 + unit(r.normal(size=3)) * 0.35) * u * 0.7 + A([0, 0, -0.55]) * u ** 1.5
            h.add(*tube(hang, np.full(9, 0.003), 3), (0.1, 0.07, 0.06)); tips.append(hang)
    leaves(h, r, np.concatenate(tips), 26000, 0.055, [(0.20, 0.20, 0.045), (0.30, 0.25, 0.04), (0.15, 0.185, 0.04), (0.42, 0.30, 0.04)], 0.07)
    obj(h.mesh('birch')); return H

def pine(seed, H=12.0):
    r = np.random.default_rng(seed); z = np.linspace(0, H, 30)
    c = np.c_[0.2 * np.sin(z / H * 2.7), 0 * z, z]; v, f = tube(c, 0.16 * (1 - z / H) ** 0.6 + 0.02, 12)
    k = np.clip(v[:, 2:3] / H * 1.7 - 0.25, 0, 1)
    obj(mesh('trunk', v, f, (A([0.13, 0.10, 0.085]) * (1 - k) + A([0.36, 0.185, 0.095]) * k) * r.uniform(0.65, 1.3, (len(v), 1))))
    kinds = [spruce_branch(seed * 10 + q, (0.085, 0.125, 0.068), 0.0) for q in range(3)]
    for y in np.concatenate([np.linspace(H * 0.36, H * 0.97, 15) + r.normal(0, 0.16, 15), np.linspace(H * 0.80, H * 0.985, 9)]): # loose storeys with sky between them
        q = np.clip((y / H - 0.36) / 0.62, 0, 1); R = 2.55 * (1 - q) ** 0.55 * (0.55 + 0.45 * min(1, q * 4)) + 0.45
        for j in range(4 if q > 0.6 else 3):
            a = r.uniform(0, 6.28); s = R * r.uniform(0.45, 1.15) / 2
            obj(kinds[r.integers(3)], (np.interp(y, z, c[:, 0]), 0, y), (r.normal(0, 0.3), -0.25 - 0.5 * q + r.normal(0, 0.18), a), (s, s * 1.3, s * 1.6))
    return H

def grass(seed, n, tall, col, tipcol, lean=0.3, wide=0.0042, foot=0.16, heads=False):
    r = np.random.default_rng(seed); h = Heap()
    for _ in range(n):
        p = A([r.normal(0, foot), r.normal(0, foot * 0.5), 0]); L = tall * r.uniform(0.45, 1.08); a = r.uniform(0, 6.28)
        d = A([math.cos(a), math.sin(a) * 0.6, 0]) * lean * r.uniform(0.2, 1.7) + A([p[0] * 1.1, 0, 0]); u = np.linspace(0, 1, 7)[:, None]
        q = p + A([0, 0, 1]) * L * (u - 0.18 * u ** 3 * np.linalg.norm(d) * 2) + d * L * u ** 2.1
        s = unit(A([1, r.normal(0, 0.5), 0])) * wide * r.uniform(0.7, 1.4)
        w = (1 - u ** 2.2) * 1.0 + 0.05; v = np.concatenate([q - s * w, q + s * w]); f = []
        for i in range(6): f += [[i, i + 1, i + 7], [i + 1, i + 8, i + 7]]
        k = r.uniform(0.7, 1.3); c = (A(col) * (1 - u) + A(tipcol) * u) * k * (0.45 + 0.55 * np.clip(u * 3, 0, 1)); h.add(v, f, np.concatenate([c, c]))
        if heads and r.random() < 0.35:
            m = 26; w2 = r.uniform(0.78, 1.0, m); b = np.stack([np.interp(w2, u[:, 0], q[:, e]) for e in range(3)], -1)
            dd = unit(r.normal(size=(m, 3)) + A([0, 0, 1.2])); h.tris(b, b + dd * 0.02, unit(np.cross(dd, [0, 1, 0.1])), 0.0028, np.tile(A(tipcol) * k * 1.05, (m, 1)))
    obj(h.mesh('grass'))

def fern(seed, col):
    r = np.random.default_rng(seed); h = Heap()
    for i in range(11):
        a = i * 0.571 * 2 + r.normal(0, 0.2); L = r.uniform(0.45, 0.72); u = np.linspace(0, 1, 30)[:, None]; d = A([math.cos(a), math.sin(a) * 0.7, 0])
        q = d * L * u * 0.85 + A([0, 0, 1]) * L * (1.05 * u - 0.82 * u ** 2.2); h.add(*tube(q[::3], np.linspace(0.004, 0.001, 10), 3), A(col) * 0.7)
        sd = unit(np.cross(d, [0, 0, 1])); n = 30; w = 0.17 * np.sin(np.clip(u * 0.94 + 0.08, 0, 1) * math.pi) ** 0.8 * L / 0.6
        for s in (-1, 1):
            tip = q + sd * s * w + d * 0.03 + A([0, 0, -0.03]) * u; h.tris(q, tip, np.tile(d, (n, 1)), 0.0085, A(col) * r.uniform(0.75, 1.3, (n, 1)))
    obj(h.mesh('fern'))

def shrub(seed, col, H=0.42):
    r = np.random.default_rng(seed); h = Heap(); tips = []
    for _ in range(80):
        a = r.uniform(0, 6.28); u = np.linspace(0, 1, 6)[:, None]; L = H * r.uniform(0.6, 1.15); s = r.normal(0, 0.14)
        q = A([s, r.normal(0, 0.08), 0]) + A([math.cos(a) * 0.55 + s, math.sin(a) * 0.4, 1]) * u * L; h.add(*tube(q, np.linspace(0.004, 0.0015, 6), 3), (0.1, 0.06, 0.045)); tips.append(q[2:])
    leaves(h, r, np.concatenate(tips), 5200, 0.026, col, 0.022); obj(h.mesh('shrub'))

def outward(axis_up):
    """the slope of the whole crown, with some of each needle's own: kinder to light than needles alone"""
    def w(n, l, g):
        sep = n.new('ShaderNodeSeparateXYZ'); l.new(g.outputs['Position'], sep.inputs[0])
        com = n.new('ShaderNodeCombineXYZ'); l.new(sep.outputs[0], com.inputs[0]); l.new(sep.outputs[1], com.inputs[1]); com.inputs[2].default_value = axis_up
        a = n.new('ShaderNodeVectorMath'); a.operation = 'NORMALIZE'; l.new(com.outputs[0], a.inputs[0])
        s = n.new('ShaderNodeVectorMath'); s.operation = 'SCALE'; s.inputs['Scale'].default_value = 1.1; l.new(a.outputs[0], s.inputs[0])
        t = n.new('ShaderNodeVectorMath'); t.operation = 'ADD'; l.new(s.outputs[0], t.inputs[0]); l.new(g.outputs['Normal'], t.inputs[1])
        z = n.new('ShaderNodeVectorMath'); z.operation = 'NORMALIZE'; l.new(t.outputs[0], z.inputs[0]); return z.outputs[0]
    return w

def plate(build, wide, high, w, h, up, ao, samples=40):
    fresh(); build()
    camera((0, -60, high / 2), (math.pi / 2, 0, 0), wide, w, h, samples)
    col = shot(colour_mat(), 'c'); al = col[..., 3:4]
    nor = shot(vector_mat('slope', 'Normal', (0.5, 0.5, 0.5), (0.5, 0.5, 0.5), outward(up)), 'n')
    occ = shot(ao_mat(ao), 'a')
    rgb = np.sqrt(np.clip(col[..., :3], 0, 1))                      # stored as square roots
    shape = np.dstack([nor[..., 0], nor[..., 2], occ[..., 0]])      # x right, z up, open to the sky
    # carry the colours out into the empty part, so that edges do not turn dark when the picture is made smaller
    idx = nd.distance_transform_edt(al[..., 0] < 0.35, return_distances=False, return_indices=True)
    return np.dstack([rgb[idx[0], idx[1]], al[..., 0]]), shape[idx[0], idx[1]]

def sheet(cells, name, q):
    c = [plate(*a) for a in cells]
    save(np.concatenate([a for a, _ in c], 1), f'{name}-colour.webp', q, exact=True); save(np.concatenate([b for _, b in c], 1), f'{name}-shape.webp', q)

if WHAT in ('all', 'trees'):
    T = (6.2, 12.4, 512, 1024, 0.9, 0.9, 40)
    sheet([(lambda: spruce(1), *T), (lambda: spruce(2, spread=1.75, gap=0.24), *T), (lambda: spruce(3, spread=2.5, green=(0.075, 0.105, 0.045), bare=0.12, gap=0.33), *T), (lambda: pine(4), *T), (lambda: birch(5), *T)], 'trees', 80)
if WHAT in ('all', 'brush'):
    G = (1.0, 1.0, 512, 512, 0.6, 0.12, 48)
    sheet([(lambda: grass(1, 330, 0.62, (0.075, 0.105, 0.03), (0.16, 0.185, 0.055)), *G), (lambda: grass(2, 300, 0.85, (0.20, 0.155, 0.07), (0.44, 0.34, 0.17), 0.24, 0.003, 0.15, True), *G),
           (lambda: fern(3, (0.105, 0.14, 0.035)), *G), (lambda: shrub(4, [(0.07, 0.10, 0.03), (0.11, 0.13, 0.035), (0.20, 0.065, 0.03)]), *G)], 'brush', 82)
