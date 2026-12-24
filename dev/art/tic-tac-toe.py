# The art of Tic-Tac-Toe's Stitchwork look: felt patches in an embroidery hoop, crosses sewn in wool and
# noughts that are buttons. See studio.py for how to run it.
#   marks  games/tic-tac-toe/x.webp, o.webp   one square each
#   hoop   games/tic-tac-toe/hoop.webp        the board: the squares are 1 wide, the picture is HOOP wide
#   table  games/tic-tac-toe/table.webp       the sewing table behind it
#          games/tic-tac-toe/felt.webp        a tile of grey felt to colour in the stylesheet
#   cover  games/tic-tac-toe/cover.webp
from studio import *
from mathutils import Matrix

HOOP = 4.3
RED, TEAL = (0.60, 0.006, 0.024), (0.004, 0.25, 0.29)


def fibres(n, seed=0, count=9000, length=0.09, tile=True):
    """Felt: short curly hairs lying every way, some lighter and some darker. It repeats at its edges."""
    g = np.random.default_rng(seed)
    img = Image.new('L', (n, n), 128)
    d = ImageDraw.Draw(img)
    for _ in range(count):
        x, y, t, r, b = g.uniform(0, n), g.uniform(0, n), g.uniform(0, TAU), g.uniform(0.3, 1) * length * n, g.normal(0, 1.6)
        pts = [(x, y)]
        for s in range(7):
            t += b / 7
            x, y = x + math.cos(t) * r / 7, y + math.sin(t) * r / 7
            pts.append((x, y))
        v = int(np.clip(128 + g.normal(0, 52), 0, 255))
        for ox in (-n, 0, n) if tile else (0,):
            for oy in (-n, 0, n) if tile else (0,):
                p = [(a + ox, c + oy) for a, c in pts]
                if max(a for a, _ in p) > 0 and min(a for a, _ in p) < n and max(c for _, c in p) > 0 and min(c for _, c in p) < n:
                    d.line(p, fill=v)
    return np.asarray(img, float) / 255


FELT = None


def felt(name, colour, seed=0, scale=1.4):
    """Wool felt in one colour: its hairs show in the colour and in the surface."""
    global FELT
    if FELT is None:
        FELT = nd.gaussian_filter(fibres(1000, 3, 26000, 0.075), 0.5, mode='wrap')
    a = FELT if not seed else np.roll(FELT, (seed * 137, seed * 311), (0, 1))
    m = material(name, colour, rough=0.95, sheen=0.6)
    c = np.array(colour) * (0.62 + 0.76 * a[..., None])
    box_ = (-scale / 2, -scale / 2, scale / 2, scale / 2)
    painted(m, as_image(np.clip(c, 0, 1), name), box=box_, extend='REPEAT')
    painted(m, as_image(np.repeat(a[..., None], 3, 2), name + '-h'), box=box_, bump=0.018, extend='REPEAT')
    return m


def linen(name='linen', scale=1.0, colour=(0.62, 0.50, 0.34)):
    """Plain weave, one thread over and one under."""
    n, threads = 1000, 44
    y, x = np.mgrid[0:n, 0:n] / n * threads
    over = (np.floor(x) + np.floor(y)) % 2
    u, v = x % 1 - 0.5, y % 1 - 0.5
    warp, weft = np.sqrt(np.clip(1 - (2 * u) ** 2, 0, 1)) * (0.55 + 0.45 * np.cos(math.pi * v)), np.sqrt(np.clip(1 - (2 * v) ** 2, 0, 1)) * (0.55 + 0.45 * np.cos(math.pi * u))
    z = np.where(over > 0, warp, weft)
    g = np.random.default_rng(4)
    tint = 1 + 0.10 * np.where(over > 0, g.normal(0, 1, threads)[np.floor(x).astype(int)], g.normal(0, 1, threads)[np.floor(y).astype(int)])
    m = material(name, colour, rough=0.9, sheen=0.3)
    at = (-scale / 2, -scale / 2, scale / 2, scale / 2)
    painted(m, as_image(np.clip(np.array(colour) * (tint * (0.35 + 0.75 * z))[..., None], 0, 1), name), box=at, extend='REPEAT')
    painted(m, as_image(np.repeat(z[..., None], 3, 2), name + '-h'), box=at, bump=0.012, extend='REPEAT')
    return m


def yarn(paths, radius, mat, twist=5.0, strands=3, loc=(0, 0, 0)):
    """Twisted wool along each path: a few strands wound round one another, all in one object."""
    cu = bpy.data.curves.new('yarn', 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = radius * 0.62
    cu.bevel_resolution = 2
    cu.resolution_u = 1
    for k, path in enumerate(paths):
        p = np.array(path, float)
        d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
        n = max(8, int(d[-1] / radius * 1.8))
        t = np.linspace(0, d[-1], n)
        q = np.c_[np.interp(t, d, p[:, 0]), np.interp(t, d, p[:, 1]), np.interp(t, d, p[:, 2])]
        if len(p) > 2:
            q = nd.gaussian_filter1d(q, max(0.5, n / len(p) / 3), axis=0, mode='nearest')
        f = np.gradient(q, axis=0)
        f /= np.linalg.norm(f, axis=1, keepdims=True) + 1e-9
        side = np.cross(f, [0, 0, 1])
        side /= np.linalg.norm(side, axis=1, keepdims=True) + 1e-9
        up = np.cross(side, f)
        for s in range(strands):
            a = t / radius / twist * 2 + s / strands * TAU + k
            r = q + radius * 0.55 * (np.cos(a)[:, None] * side + np.sin(a)[:, None] * up)
            sp = cu.splines.new('POLY')
            sp.points.add(n - 1)
            sp.points.foreach_set('co', np.c_[r, np.ones(n)].ravel())
            sp.use_smooth = True
    cu.materials.append(mat)
    o = bpy.data.objects.new('yarn', cu)
    return place(o, loc)


def wool(name, colour):
    return material(name, colour, rough=0.85, sheen=0.8)


def stitch(a, b, high=0.035, low=-0.03):
    """One stitch from a to b: up out of the cloth, over and back into it."""
    a, b = np.array(a, float), np.array(b, float)
    return [(*(a + (b - a) * t), low + (high - low) * min(1, 2.6 * math.sin(math.pi * t) ** 0.6) if 0 < t < 1 else low) for t in np.linspace(0, 1, 9)]


def cross_paths(n=9, size=0.70, only=None):
    """The X, in little crosses. The slant that goes over is the same in all of them, as it should be."""
    cell = size / n
    out = []
    for j in range(n):
        for i in range(n):
            if abs(i - j) > 1 and abs(i + j - (n - 1)) > 1:
                continue
            if only and not only(i, j):
                continue
            x, y = (i - (n - 1) / 2) * cell, (j - (n - 1) / 2) * cell
            k = cell * 0.47
            out.append(stitch((x - k, y - k), (x + k, y + k), 0.018))
            out.append(stitch((x - k, y + k), (x + k, y - k), 0.040))
    return out


def button(colour=TEAL, r=0.36, holes=4, name='button', thread=None, loc=(0, 0, 0), rot=(0, 0, 0)):
    """A button: rim, dish, holes, and the thread that holds it down."""
    m = material(name, colour, rough=0.16, coat=1.0, sss=0.12)
    mottled(m, tuple(c * 0.72 for c in colour), tuple(min(1, c * 1.45 + 0.015) for c in colour), 3.2, 2.2)
    parts = [lathe([(0, 0.0), (r * 0.90, 0.0), (r, 0.03), (r, 0.075), (r * 0.955, 0.105), (r * 0.86, 0.110), (r * 0.78, 0.088), (r * 0.70, 0.070), (r * 0.30, 0.062), (0, 0.062)], m, 128)]
    dark = material(name + '-hole', (0.004, 0.006, 0.008), rough=0.9)
    at = [(math.cos(a) * r * 0.29, math.sin(a) * r * 0.29) for a in (np.arange(holes) + (0.5 if holes == 4 else 0)) / holes * TAU]
    for x, y in at:
        parts.append(lathe([(0, 0.0655), (r * 0.115, 0.0655), (r * 0.125, 0.064)], dark, 32, (x, y, 0)))
        parts.append(lathe([(r * 0.115, 0.064), (r * 0.135, 0.072), (r * 0.160, 0.066)], m, 32, (x, y, 0)))
    if thread:
        pairs = [(0, 2), (1, 3)] if holes == 4 else [(0, 1)]
        lines = []
        for a, b in pairs:
            for s in (-1, 1):
                p, q = np.array(at[a]), np.array(at[b])
                n = np.array([-(q - p)[1], (q - p)[0]]) / np.linalg.norm(q - p) * 0.013 * s
                lines.append([(*(p + n + (q - p) * t), 0.045 + (0.055 + 0.012 * (a == 1)) * min(1, 3 * math.sin(math.pi * t))) for t in np.linspace(0, 1, 9)])
        parts.append(yarn(lines, 0.017, thread))
    move = Matrix.Translation(loc)
    for i, k in enumerate(rot):
        move = move @ Matrix.Rotation(k, 4, 'XYZ'[i])
    for p in parts:
        p.matrix_world = move @ p.matrix_basis
    return parts


def round_square(half, r, n=14):
    pts = []
    for cx, cy, a0 in ((1, 1, 0), (-1, 1, 1), (-1, -1, 2), (1, -1, 3)):
        for i in range(n + 1):
            a = (a0 + i / n) * math.pi / 2
            pts.append((cx * (half - r) + r * math.cos(a), cy * (half - r) + r * math.sin(a)))
    return pts


def along(pts, step, fill=0.6):
    """Running stitches along a closed line: (start, end) of each."""
    p = np.array(pts + [pts[0]], float)
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    n = round(d[-1] / step)
    f = lambda t: (np.interp(t, d, p[:, 0]), np.interp(t, d, p[:, 1]))
    return [(f(i / n * d[-1]), f((i + fill) / n * d[-1])) for i in range(n)]


def hoop_model():
    cloth = linen()
    edge = round_square(1.96, 0.72)
    mesh('linen', [(*p, 0) for p in edge], [tuple(range(len(edge)))], cloth, False)
    cream, blush = felt('cream', (0.84, 0.70, 0.45)), felt('blush', (0.82, 0.30, 0.17), 2)
    white, plum = wool('white', (0.86, 0.80, 0.68)), wool('plum', (0.20, 0.025, 0.09))
    for j in range(3):
        for i in range(3):
            x, y = i - 1, j - 1
            pale = (i + j) % 2 == 0
            extrude(round_square(0.462, 0.10), 0.035, cream if pale else blush, (x, y, 0.0), bevel=0.014)
            yarn([stitch(a, b, 0.055, 0.02) for a, b in along(round_square(0.405, 0.07), 0.093)], 0.0105, plum if pale else white, loc=(x, y, 0))
    wood = material('hoopwood', (0.52, 0.27, 0.10), rough=0.38, coat=0.35)
    mottled(wood, (0.36, 0.16, 0.05), (0.62, 0.36, 0.15), 1.1, 0.6, stretch=(1, 1, 9))
    brass = material('brass', (0.90, 0.58, 0.20), rough=0.25, metal=1)
    for half, z, wide in ((1.83, 0.09, 0.075), (1.985, 0.075, 0.075)):
        ring = [Vector((*p, 0)) for p in round_square(half, 0.62 + (half - 1.83), 20)]
        n = len(ring)
        prof = [(-wide, -0.09), (-wide, 0.07), (-wide * 0.8, 0.095), (wide * 0.8, 0.095), (wide, 0.07), (wide, -0.09)]
        verts, faces = [], []
        for i, p in enumerate(ring):
            t = (ring[(i + 1) % n] - ring[i - 1]).normalized()
            out = Vector((t.y, -t.x, 0))
            verts += [tuple(p + out * a + Vector((0, 0, z + b))) for a, b in prof]
        k = len(prof)
        for i in range(n):
            for j in range(k - 1):
                faces.append((i * k + j, i * k + j + 1, ((i + 1) % n) * k + j + 1, ((i + 1) % n) * k + j))
        mesh('ring', verts, faces, wood, True, bevel=0.008)
    # The screw that closes the outer ring.
    for s in (-1, 1):
        box(brass, (0.07, 0.10, 0.17), (s * 0.13, 2.04, 0.08), bevel=0.012)
    o = lathe([(0, -0.30), (0.026, -0.30), (0.026, 0.24), (0.075, 0.24), (0.085, 0.26), (0.085, 0.36), (0.075, 0.38), (0, 0.38)], brass, 32)
    o.matrix_world = Matrix.Translation((0, 2.05, 0.11)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')


def lamps(k=1.0):
    light('AREA', (-4, 4.5, 5.5), 520 * k, (1.0, 0.90, 0.76), 1.6, (0, 0, 0))
    light('AREA', (5, -1, 5), 110 * k, (0.75, 0.84, 1.0), 3, (0, 0, 0))
    world((0.42, 0.40, 0.42), 0.55)


def marks():
    clear()
    yarn(cross_paths(), 0.0155, wool('red', RED))
    lamps()
    ortho(0, 0, 1.0)
    save(shadowed(render(320, 320, 220, transparent=True, exposure=0.3)), 'x.webp', 90)
    clear()
    button(thread=wool('thread', (0.90, 0.62, 0.10)))
    lamps()
    ortho(0, 0, 1.0)
    save(shadowed(render(320, 320, 260, transparent=True, exposure=0.3), 5, 0.6), 'o.webp', 90)


def shadowed(img, reach=2.2, amount=0.55):
    """The soft shadow a mark casts on the felt, down and to the right, as the lamp stands top left."""
    a = to_float(img)
    k = img.size[0] / 320
    s = nd.gaussian_filter(np.roll(a[..., 3], (int(round(reach * 1.4 * k)), int(round(reach * k))), (0, 1)), reach * 1.3 * k) * amount
    alpha = a[..., 3] + s * (1 - a[..., 3])
    rgb = (a[..., :3] * a[..., 3:] + np.array([0.16, 0.06, 0.05]) * (s * (1 - a[..., 3]))[..., None]) / np.maximum(alpha, 1e-6)[..., None]
    return to_image(np.dstack([rgb, alpha]))


def hoop():
    hoop_model()
    lamps()
    ortho(0, 0, HOOP)
    save(shadowed(render(1200, 1200, 150, transparent=True, exposure=0.3), 2, 0.6), 'hoop.webp', 84)


def spool(colour, loc, rot=(0, 0, 0), name='spool', scale=1.0):
    wood = material('spoolwood', (0.60, 0.36, 0.16), rough=0.45, coat=0.2)
    thread = wool(name, colour)
    parts = [lathe([(0, 0), (0.34, 0), (0.36, 0.03), (0.36, 0.08), (0.30, 0.13), (0.14, 0.16), (0.14, 0.90), (0.30, 0.93), (0.36, 0.98), (0.36, 1.03), (0.34, 1.06), (0.09, 1.06), (0.09, 0.9), (0, 0.9)], wood, 64)]
    turns, n = 26, 26 * 24
    t = np.linspace(0, 1, n)
    pts = [(0.275 * math.cos(a), 0.275 * math.sin(a), 0.17 + 0.72 * k) for a, k in zip(t * turns * TAU, t)]
    parts.append(lathe([(0.26, 0.15), (0.27, 0.17), (0.27, 0.90), (0.26, 0.92)], thread, 48))
    parts.append(tube(pts, 0.0155, thread, smooth='POLY'))
    move = Matrix.Translation(loc)
    for i, k in enumerate(rot):
        move = move @ Matrix.Rotation(k, 4, 'XYZ'[i])
    for p in parts:
        p.matrix_world = move @ Matrix.Scale(scale, 4) @ p.matrix_basis


def scissors(loc, turn, steel, handle, scale=1.0):
    parts = []
    for s in (-1, 1):
        a = 0.20 * s
        blade = extrude([(-0.05, -0.25), (0.09, -0.2), (0.085, 0.9), (0.0, 1.75), (-0.05, 1.0)] if s > 0 else [(0.05, -0.25), (0.05, 1.0), (0.0, 1.75), (-0.085, 0.9), (-0.09, -0.2)], 0.035, steel, bevel=0.01)
        ring = tube([(s * -0.05 + 0.27 * math.cos(t) - s * 0.10, -0.95 + 0.36 * math.sin(t), 0.02) for t in np.linspace(0, TAU, 24, endpoint=False)], 0.055, handle, closed=True)
        arm = tube([(0, -0.15, 0.02), (s * -0.06, -0.4, 0.02), (s * -0.12, -0.62, 0.02)], 0.06, handle)
        for p in (blade, ring, arm):
            p.matrix_world = Matrix.Translation(loc) @ Matrix.Rotation(turn + a, 4, 'Z') @ Matrix.Translation((0, 0, 0.03 * (s + 1))) @ Matrix.Scale(scale, 4) @ p.matrix_basis
    parts.append(lathe([(0, 0.13), (0.05, 0.12), (0.06, 0.09), (0.06, 0)], handle, 24, loc))


def scatter(seed, spots, lo=0.16, hi=0.34):
    g = np.random.default_rng(seed)
    hues = [(0.62, 0.02, 0.04), (0.010, 0.27, 0.30), (0.78, 0.42, 0.04), (0.80, 0.70, 0.52), (0.10, 0.12, 0.36), (0.66, 0.16, 0.20), (0.16, 0.30, 0.10)]
    for i, (x, y) in enumerate(spots):
        c = hues[int(g.integers(0, len(hues)))]
        button(c, g.uniform(lo, hi), int(g.choice([2, 4, 4])), f'b{seed}-{i}', None, (x, y, 0.0), (g.normal(0, 0.05), g.normal(0, 0.05), g.uniform(0, TAU)))


def table():
    save(Image.fromarray((np.clip(nd.gaussian_filter(fibres(512, 8, 30000, 0.06), 0.6, mode='wrap') * 0.34 + 0.72, 0, 1) * 255).astype('uint8')).convert('RGB').resize((384, 384), Image.LANCZOS), 'felt.webp', 60)
    base = felt('table', (0.045, 0.060, 0.115), scale=2.6)
    mesh('table', [(-9, -6, 0), (9, -6, 0), (9, 6, 0), (-9, 6, 0)], [(0, 1, 2, 3)], base, False)
    g = np.random.default_rng(12)
    spots = []
    while len(spots) < 44:
        x, y = g.uniform(-7.6, 7.6), g.uniform(-4.3, 4.3)
        if abs(x) < 3.4 + 0.9 * math.sin(y * 1.3) or min([math.hypot(x - a, y - b) for a, b in spots] + [9]) < 0.62:
            continue
        if any(math.hypot(x - a, y - b) < r for a, b, r in ((-5.6, 1.9, 1.5), (5.7, -1.7, 1.9), (6.2, 2.6, 1.4), (-5.9, -2.6, 1.3))):
            continue
        spots.append((x, y))
    scatter(4, spots)
    spool(RED, (-5.2, 2.3, 0.42), (0, math.pi / 2, 0.5), 'sred', 1.25)
    spool((0.78, 0.42, 0.04), (-6.0, 1.1, 0), (0, 0, 0), 'sgold', 1.25)
    spool(TEAL, (6.4, 2.3, 0.42), (0, math.pi / 2, 2.0), 'steal', 1.25)
    spool((0.80, 0.70, 0.52), (-6.2, -2.8, 0.42), (0, math.pi / 2, -0.7), 'scream', 1.25)
    scissors((5.6, -1.4, 0.03), 2.5, material('steel', (0.7, 0.72, 0.75), rough=0.2, metal=1), material('handle', (0.60, 0.05, 0.05), rough=0.25, coat=1), 1.3)
    yarn([[(-4.7, 2.6, 0.03), (-4.2, 3.4, 0.03), (-3.6, 2.9, 0.03), (-4.1, 1.7, 0.03), (-4.6, 0.4, 0.03), (-4.0, -0.8, 0.03), (-4.7, -2.0, 0.03), (-4.3, -3.4, 0.03), (-5.2, -4.8, 0.03)]], 0.035, wool('loose', RED))
    lamps(2.4)
    ortho(0, 0, 16)
    a = to_float(render(1600, 900, 130, exposure=0.0))
    save(to_image(vignette(a, 0.4, floor=0.3)), 'table.webp', 78)


def cover():
    base = felt('table', (0.045, 0.060, 0.115), scale=2.6)
    mesh('table', [(-14, -8, -0.03), (14, -8, -0.03), (14, 14, -0.03), (-14, 14, -0.03)], [(0, 1, 2, 3)], base, False)
    hoop_model()
    red, gold = wool('red', RED), wool('thread', (0.90, 0.62, 0.10))
    for c, r in ((-1, 1), (0, 0)):
        yarn(cross_paths(), 0.0155, red, loc=(c, r, 0.035))
    # The third cross is still being sewn.
    yarn(cross_paths(only=lambda i, j: j > 3 or (j == 3 and i < 6)), 0.0155, red, loc=(1, -1, 0.035))
    for i, (c, r) in enumerate(((0, 1), (1, 1), (-1, 0))):
        button(thread=gold, name=f'o{i}', loc=(c, r, 0.035), rot=(0.02 * i, 0.03, 0.3 + i))
    steel = material('steel', (0.80, 0.82, 0.86), rough=0.12, metal=1)
    tip, back = Vector((1.03, -1.12, 0.03)), Vector((1.75, -1.62, 1.15))
    d = (back - tip).normalized()
    o = lathe([(0, 0), (0.008, 0.10), (0.017, 0.35), (0.021, 0.9), (0.024, 1.18), (0.020, 1.34), (0.008, 1.40), (0, 1.40)], steel, 24)
    o.matrix_world = Matrix.Translation(tip) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    eye = tip + d * 1.24
    yarn([[(1.06, -1.12, 0.03), (0.94, -1.45, 0.20), (0.85, -1.75, 0.55), (1.15, -1.95, 1.00), tuple(eye + Vector((0, 0, 0.0))), (1.95, -1.25, 1.10), (2.25, -1.45, 0.65), (2.55, -2.0, 0.40)]], 0.0135, red)
    scatter(9, [(-3.1, 1.2), (-3.5, 0.2), (-2.75, -0.4), (-3.3, -1.3), (3.0, 0.7), (3.5, -0.3), (2.9, 1.7), (-2.8, 2.3), (3.6, 1.2), (-4.1, 1.6), (4.4, 0.4), (2.8, -1.1), (-4.0, -0.7), (0.9, 3.0), (-0.8, 3.3)], 0.2, 0.36)
    spool(RED, (3.7, 2.7, 0), (0, 0, 0), 'sred', 1.3)
    spool((0.78, 0.42, 0.04), (2.6, 3.5, 0), (0, 0, 0), 'sgold', 1.3)
    spool(TEAL, (-3.6, 3.2, 0.44), (0, math.pi / 2, 0.6), 'steal', 1.3)
    lamps(1.5)
    camera((0.35, -5.0, 5.4), (0.05, -0.12, 0), lens=46, fstop=2.2, focus=(0.2, -0.5, 0.1))
    a = to_float(render(1920, 1080, 130, exposure=0.15))
    grey = a.mean(2, keepdims=True)
    save(to_image(vignette(np.clip(grey + (a - grey) * 1.12, 0, 1), 0.42, floor=0.35)), 'cover.webp', 85)


{'marks': marks, 'hoop': hoop, 'table': table, 'cover': cover}[WHAT]()
