# The art of Four in a Row's Night Market look: paper lanterns, the rack they hang in, and the street
# behind it. See studio.py for how to run it.
#   lanterns  games/four-in-a-row/lantern-1.webp, lantern-2.webp   one square of the rack each, lit
#   rack      games/four-in-a-row/rack.webp      the rack, see RACK for how much is around the squares
#   street    games/four-in-a-row/street.webp    the market at night, out of focus
#   cover     games/four-in-a-row/cover.webp
from studio import *
from mathutils import Matrix

COLS, ROWS = 7, 6
RACK = (0.62, 0.66, 0.40)  # squares of margin at the sides, above the row the next lantern waits in, and below


def blossom(x, y, r):
    """Five petals with a notch each: 1 inside."""
    a = np.arctan2(x, y)
    k = np.abs(((a / TAU * 5) % 1) * 2 - 1)  # 0 at the middle of a petal, 1 between two
    edge = r * (0.42 + 0.58 * np.sqrt(np.clip(1 - k**2.2, 0, 1)) - 0.16 * np.exp(-((k / 0.16) ** 2)))
    d = np.hypot(x, y)
    a = smooth(0.012, -0.012, d - edge)
    return a * (1 - smooth(0.012, -0.012, d - r * 0.15) * 0.0), smooth(0.012, -0.012, np.abs(d - r * 0.30) - r * 0.035) + smooth(0.01, -0.01, d - r * 0.12)


def crescent(x, y, r):
    return smooth(0.012, -0.012, np.hypot(x, y) - r) * smooth(-0.012, 0.012, np.hypot(x - r * 0.42, y - r * 0.18) - r * 0.82)


def paper(kind, w, h, n=900):
    """What is printed on the paper, seen from the front, with the candle behind it."""
    y, x = np.mgrid[0:n, 0:n]
    x, y = (x + 0.5) / n * 2 - 1, 1 - (y + 0.5) / n * 2
    X, Y = x * w, y * h
    if kind == 1:
        base, deep, motif = np.array([1.0, 0.13, 0.045]), np.array([0.62, 0.012, 0.012]), np.array([1.0, 0.86, 0.62])
        m, mid = blossom(X, Y, 0.215)
        m = np.clip(m - mid * 0.8, 0, 1)
    else:
        base, deep, motif = np.array([1.0, 0.66, 0.14]), np.array([0.86, 0.27, 0.012]), np.array([0.10, 0.045, 0.16])
        m = crescent(X + 0.02, Y, 0.185)
        for sx, sy, sr in ((0.105, 0.075, 0.034), (0.15, -0.045, 0.024)):
            u, v = np.abs(X - sx), np.abs(Y - sy)
            m = np.maximum(m, smooth(0.01, -0.01, (u**0.62 + v**0.62) ** (1 / 0.62) - sr * 1.9))
    fibre = noise(n, n, 60, 6, kind) * 0.05 + noise(n, n, 5, 3, kind + 4) * 0.03
    hot = np.exp(-((X / (w * 0.62)) ** 2) - ((Y + h * 0.12) / (h * 0.66)) ** 2)
    c = deep + (base - deep) * np.clip(0.25 + hot * 0.95 + fibre, 0, 1)[..., None]
    c = c * (1 - m[..., None]) + motif * m[..., None] * (0.55 + 0.6 * hot[..., None] if kind == 1 else 1.0)
    band = smooth(h * 0.80, h * 0.84, np.abs(Y))
    c = c * (1 - band[..., None] * 0.55)
    return np.clip(c, 0, 1), hot


def lantern(kind, glow=1.0, tassel=True):
    """One lantern, hung so that the middle of its square is the origin. Returns its parts."""
    w, h, mid = (0.375, 0.300, 0.02) if kind == 1 else (0.285, 0.330, 0.03)
    c, hot = paper(kind, w * 1.02, h * 1.02)
    m = material(f'paper{kind}', (1, 1, 1), rough=0.75)
    img = as_image(c ** 1.7, f'paper{kind}')
    at = (-w * 1.02, mid - h * 1.02, w * 1.02, mid + h * 1.02)
    painted(m, img, box=at, plane='xz')
    painted(m, img, into='Emission Color', box=at, plane='xz')
    bsdf(m).inputs['Emission Strength'].default_value = 1.5 * glow
    black, gold = material('lacquer', (0.012, 0.008, 0.008), rough=0.2, coat=1), material('gold', (0.95, 0.58, 0.16), rough=0.28, metal=1)
    ribs, prof = 11, []
    n = 160
    for i in range(n + 1):
        t = i / n * 2 - 1
        r = w * (1 - abs(t) ** 2.3 * 0.90) ** 0.5 if kind == 1 else w * (1 - abs(t) ** 5 * 0.72) ** 0.5
        r += 0.010 * abs(math.cos(t * math.pi / 2 * ribs)) ** 0.8 - 0.005
        prof.append((max(0.05, r), mid + t * h))
    parts = [lathe(prof, m, 96)]
    top = prof[-1][0] * 1.0
    for s in (1, -1):
        z = mid + s * h
        R = top * 1.04
        parts.append(lathe([(0, -0.03), (R, -0.03), (R * 1.03, 0.0), (R, 0.032), (R * 0.75, 0.04), (0, 0.04)], black, 64, (0, 0, z + s * 0.018)))
        parts.append(lathe([(R * 1.0, -0.006), (R * 1.055, -0.006), (R * 1.055, 0.006), (R * 1.0, 0.006)], gold, 64, (0, 0, z + s * 0.018)))
    cord = material('cord', (0.55, 0.03, 0.02), rough=0.8)
    parts.append(tube([(-0.055, 0, mid + h + 0.05), (0, 0, mid + h + 0.115), (0.055, 0, mid + h + 0.05)], 0.008, gold))
    if tassel:
        z = mid - h - 0.05
        silk = material(f'silk{kind}', (0.75, 0.05, 0.02) if kind == 1 else (0.16, 0.06, 0.30), rough=0.7)
        parts.append(lathe([(0, 0.0), (0.018, 0.0), (0.024, -0.016), (0.018, -0.032), (0.026, -0.055), (0.030, -0.098), (0, -0.098)], silk, 24, (0, 0, z)))
    return parts


def lanterns():
    for kind in (1, 2):
        clear()
        lantern(kind)
        light('AREA', (-2, -4, 3), 60, (1.0, 0.75, 0.5), 1.5, (0, 0, 0))
        light('AREA', (3, -2, 2), 40, (0.5, 0.5, 1.0), 1.5, (0, 0, 0))
        world((0.10, 0.07, 0.14), 0.7)
        ortho(0, 0, 1.0, z=6, top=False)
        a = to_float(render(256, 256, 260, transparent=True, transform='Standard'))
        save(to_image(a), f'lantern-{kind}.webp', 90)


def rack_model(open_top=True):
    """The rack. Square (c, r) is one unit wide around (c - 3, r - 2.5); the waiting row is above it."""
    wood = material('wood', (0.16, 0.022, 0.014), rough=0.28, coat=0.7)
    mottled(wood, (0.085, 0.010, 0.008), (0.24, 0.036, 0.020), 2.2, 0.5, stretch=(6, 6, 0.8))
    beam = material('beam', (0.10, 0.030, 0.018), rough=0.4, coat=0.3)
    mottled(beam, (0.050, 0.014, 0.010), (0.13, 0.042, 0.022), 2.2, 0.5, stretch=(0.8, 6, 6))
    brass = material('brass', (0.95, 0.60, 0.20), rough=0.25, metal=1)
    tile = material('tile', (0.045, 0.055, 0.085), rough=0.3, coat=0.4)
    mottled(tile, (0.030, 0.036, 0.060), (0.075, 0.090, 0.125), 3, 0.5)
    L, R, B, T = -3.5, 3.5, -3.0, 4.0
    for i in range(COLS + 1):
        x = L + i
        end = i in (0, COLS)
        if end:
            box(wood, (0.20, 0.20, T - B + 0.42), (x + (-0.10 if i == 0 else 0.10), 0, (T + B) / 2 + 0.02), bevel=0.025)
            for z in (B - 0.02, 3.0):
                box(brass, (0.225, 0.225, 0.12), (x + (-0.10 if i == 0 else 0.10), 0, z), bevel=0.02)
        else:
            box(wood, (0.075, 0.10, 6.0), (x, 0.02, 0.0), bevel=0.018)
            lathe([(0, 0), (0.055, 0), (0.06, 0.03), (0.045, 0.07), (0.025, 0.09), (0.035, 0.13), (0, 0.17)], brass, 32, (x, 0.02, 3.0))
    for j in range(ROWS + 1):
        z = B + j
        if j == 0:
            box(wood, (7.0 + 0.62, 0.30, 0.22), (0, 0, z - 0.11), bevel=0.03)
            for s in (-1, 1):
                box(brass, (0.07, 0.32, 0.24), (s * 3.79, 0, z - 0.11), bevel=0.02)
        else:
            box(beam, (7.0, 0.06, 0.055), (0, 0.10, z), bevel=0.012)
            for c in range(COLS):
                x = c - 3
                tube([(x, 0.05, z - 0.02), (x, -0.02, z - 0.055), (x + 0.03, -0.02, z - 0.085), (x, -0.02, z - 0.115), (x - 0.025, -0.02, z - 0.095)], 0.009, brass)
    # The rail the waiting lantern hangs from, and the eaves.
    box(wood, (7.0 + 0.4, 0.12, 0.12), (0, 0, T + 0.04), bevel=0.02)
    wide = 4.05
    n = 30
    lift = lambda x: 0.16 * abs(x / wide) ** 3
    for i in range(n):
        x = (i + 0.5) / n * 2 * wide - wide
        z = T + 0.15 + lift(x)
        slope = math.atan(3 * 0.16 * abs(x / wide) ** 2 / wide) * (1 if x > 0 else -1)
        o = lathe([(0.062, 0), (0.062, 0.62)], tile, 20)
        o.matrix_world = Matrix.Translation((x, -0.42, z)) @ Matrix.Rotation(-slope, 4, 'Y') @ Matrix.Rotation(-math.radians(62), 4, 'X') @ Matrix.Scale(1, 4)
        cap = lathe([(0, 0.0), (0.068, 0.0), (0.074, 0.012), (0.068, 0.030), (0, 0.030)], tile, 24)
        cap.matrix_world = Matrix.Translation((x, -0.43, z)) @ Matrix.Rotation(math.pi / 2, 4, 'X')
        dot = lathe([(0, 0.03), (0.030, 0.03), (0.022, 0.045), (0, 0.048)], brass, 20)
        dot.matrix_world = cap.matrix_world.copy()
    pts = [(-wide - 0.12 + i / 40 * 2 * (wide + 0.12)) for i in range(41)]
    tube([(x, -0.12, T + 0.40 + lift(x) * 1.25) for x in pts], 0.085, tile)
    tube([(x, -0.40, T + 0.07 + lift(x)) for x in pts], 0.035, wood)
    for s in (-1, 1):
        e = s * (wide + 0.12)
        tube([(e, -0.12, T + 0.40 + lift(e) * 1.25), (e + s * 0.10, -0.12, T + 0.50 + lift(e) * 1.25), (e + s * 0.13, -0.12, T + 0.62 + lift(e) * 1.25)], 0.05, brass)


def rack():
    rack_model()
    a, top, below = RACK
    w, h = 7 + 2 * a, 7 + top + below
    light('AREA', (-4, -7, 6), 700, (1.0, 0.72, 0.45), 3, (0, 0, 1))
    light('AREA', (5, -5, 5), 260, (0.55, 0.50, 1.0), 3, (0, 0, 1))
    light('AREA', (0, -5, -4), 160, (1.0, 0.45, 0.25), 4, (0, 0, 0))
    world((0.14, 0.10, 0.20), 0.6)
    ortho(0, (-3 - below + 4 + top) / 2, w, z=12, top=False)
    save(render(1200, round(1200 * h / w), 220, transparent=True, exposure=0.5), 'rack.webp', 84)


def market(strings=True, seed=5):
    """A street of stalls along +y, wet from the rain, under strings of lanterns."""
    g = np.random.default_rng(seed)
    wet = material('wet', (0.020, 0.018, 0.030), rough=0.16, coat=0.3)
    bumpy(wet, 1.4, 0.35, 0.05)
    mesh('ground', [(-14, -6, -2.6), (14, -6, -2.6), (14, 70, -2.6), (-14, 70, -2.6)], [(0, 1, 2, 3)], wet, False)
    dark = material('dark', (0.030, 0.018, 0.030), rough=0.6)
    warm = [material(f'warm{i}', (0, 0, 0), glow=p, glow_colour=c) for i, (c, p) in enumerate([((1.0, 0.42, 0.10), 5), ((1.0, 0.60, 0.22), 6), ((1.0, 0.20, 0.10), 4), ((0.16, 0.75, 0.80), 2.6), ((0.95, 0.16, 0.45), 3)])]
    cloth = [material(f'cloth{i}', c, rough=0.8) for i, c in enumerate([(0.55, 0.05, 0.03), (0.06, 0.09, 0.30), (0.62, 0.30, 0.05), (0.05, 0.28, 0.24)])]
    glow = [material('lit1', (0, 0, 0), glow=9, glow_colour=(1.0, 0.13, 0.035)), material('lit2', (0, 0, 0), glow=9, glow_colour=(1.0, 0.50, 0.09)), material('lit3', (0, 0, 0), glow=8, glow_colour=(1.0, 0.72, 0.38))]
    for s in (-1, 1):
        y = 3.0
        while y < 60:
            d = g.uniform(3.4, 4.6)
            x = s * g.uniform(4.6, 5.3)
            hgt = g.uniform(3.0, 3.8)
            box(dark, (2.6, d * 0.96, hgt + 6), (x + s * 1.6, y + d / 2, hgt / 2 - 2.6 + 3))
            box(warm[int(g.integers(0, 3))], (0.05, d * 0.80, 1.5), (x + s * 0.25, y + d / 2, -0.55))
            box(dark, (1.2, d * 0.86, 0.95), (x - s * 0.3, y + d / 2, -2.1))
            o = box(cloth[int(g.integers(0, 4))], (1.7, d * 0.94, 0.05), (x - s * 0.55, y + d / 2, hgt - 2.5 + 0.35), (0, s * 0.42, 0))
            for _ in range(int(g.integers(2, 5))):
                primitive('uv_sphere', glow[int(g.integers(0, 3))], (x - s * 1.25, y + g.uniform(0.3, d - 0.3), hgt - 2.75 + g.uniform(-0.1, 0.1)), scale=0.17, segments=16, ring_count=8)
            if g.random() < 0.55:
                box(warm[int(g.integers(2, 5))], (0.06, 0.5, g.uniform(1.0, 1.8)), (x - s * 0.1, y + g.uniform(0.6, d - 0.6), hgt - 0.6))
            for _ in range(5):
                box(warm[int(g.integers(0, 2))], (0.05, 0.35, 0.5), (x + s * 0.28, y + g.uniform(0.4, d - 0.4), hgt + g.uniform(0.3, 2.6)))
            y += d
    if strings:
        for i in range(17):
            y = 2.2 + i * 2.7
            z = 3.1 + 0.5 * math.sin(i * 1.7)
            sag = 0.9 + 0.3 * math.sin(i * 2.3)
            for j in range(9):
                t = (j + 0.5) / 9 * 2 - 1
                primitive('uv_sphere', glow[(i + j) % 3], (t * 5.0, y + 0.3 * t, z - sag * (1 - t * t)), scale=(0.23, 0.23, 0.20), segments=16, ring_count=8)
    # A few people with nowhere to be.
    for _ in range(9):
        x, y = g.uniform(-2.8, 2.8), g.uniform(13, 44)
        primitive('uv_sphere', dark, (x, y, -1.7), scale=(0.30, 0.22, 0.95), segments=16, ring_count=12)
        primitive('uv_sphere', dark, (x, y, -0.60), scale=0.19, segments=16, ring_count=8)


def night(a, k=0.5):
    """The sky above the roofs is not quite black."""
    h, w = a.shape[:2]
    y = np.linspace(0, 1, h)[:, None, None]
    lum = a.mean(2, keepdims=True)
    return a + np.array([0.10, 0.06, 0.20]) * k * (1 - y) * (1 - np.clip(lum * 3, 0, 1))


def street():
    market()
    world((0.035, 0.020, 0.075), 1.0)
    camera((0.0, -4.5, -0.3), (0, 20, 0.5), lens=30, fstop=0.22, focus=(0, -1.3, -0.3))
    a = night(to_float(render(1600, 900, 150, exposure=-1.5)))
    grey = a.mean(2, keepdims=True)
    a = np.clip(grey + (a - grey) * 1.9, 0, 1) * 0.86
    save(to_image(vignette(np.clip(nd.gaussian_filter(a, (2, 2, 0)), 0, 1), 0.4, floor=0.3)), 'street.webp', 76)


def cover():
    rack_model()
    # The square a lantern hangs in: 1 red, 2 gold. The four gold ones on the slant are the point of the picture.
    rows = ['1.2.1.2', '.121.12', '1212.21', '.1.21..', '....2..', '.......']
    line = {(1, 1), (2, 2), (3, 3), (4, 4)}
    rows = [list(r) for r in rows]
    for c, r in line:
        rows[r][c] = '2'
    for r in range(ROWS):
        for c in range(COLS):
            k = rows[r][c]
            if k == '.':
                continue
            lit = (c, r) in line
            if not lit and abs(c - r) < 3:
                k = '1'  # so nothing competes with the four
            parts = lantern(int(k), 1.5 if lit else 0.6)
            if lit:
                for p in parts[:1]:
                    p.data.materials[0].name = 'nofog-lit'
            place_all(parts, (c - 3, -0.18, r - 2.5), 0.10 * math.sin(c * 2.1 + r))
            if lit:
                light('POINT', (c - 3, -0.75, r - 2.5), 16, (1.0, 0.55, 0.18), 0.2)
    before = set(scene.objects)
    market(seed=7)
    for o in set(scene.objects) - before:
        o.location.y += 5.0
    light('AREA', (-5, -7, 3), 260, (1.0, 0.62, 0.35), 3, (0, 0, 0))
    light('AREA', (6, -5, 5), 200, (0.45, 0.45, 1.0), 3, (0, 0, 0))
    world((0.035, 0.020, 0.075), 1.0)
    camera((-2.9, -9.0, -1.1), (-0.45, 0, 0.0), lens=44, fstop=0.42, focus=(-0.5, -0.2, 0), roll=0.03)
    a = to_float(render(1920, 1080, 150, exposure=-0.35, look='AgX - Medium High Contrast'))
    a = bloom(night(a), 0.72, 26, 0.55)
    grey = a.mean(2, keepdims=True)
    save(to_image(vignette(np.clip(grey + (a - grey) * 1.55, 0, 1), 0.5, floor=0.35)), 'cover.webp', 85)


def place_all(parts, loc, turn):
    move = Matrix.Translation(loc) @ Matrix.Translation((0, 0, 0.44)) @ Matrix.Rotation(turn, 4, 'Y') @ Matrix.Translation((0, 0, -0.44))
    for p in parts:
        p.matrix_world = move @ p.matrix_basis


{'lanterns': lanterns, 'rack': rack, 'street': street, 'cover': cover}[WHAT]()
