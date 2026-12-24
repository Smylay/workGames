# The art of Sliding Puzzle's Clockwork look. See studio.py for how to run it.
#   plate   games/sliding-puzzle/plate.webp    the engraved dial that the plates are cut from
#   gears   games/sliding-puzzle/gear-*.webp   the wheels that turn in the gap: 32, 20 and 12 teeth
#   cover   games/sliding-puzzle/cover.webp
#   bench   games/sliding-puzzle/bench.webp    the watchmaker's bench behind the case
from studio import *
from mathutils import Matrix


def engraving(n):
    """The dial as a height map n pixels square: 0 is the polished plate, less is cut into it."""
    y, x = np.mgrid[0:n, 0:n] / n * 2 - 1
    r, a = np.hypot(x, y), np.arctan2(y, x)
    cut = np.zeros((n, n))
    px = 2 / n
    line = lambda d, w: smooth(w + 1.5 * px, w - 0.5 * px, np.abs(d))
    band = lambda lo, hi: (smooth(lo - px, lo + px, r) * smooth(hi + px, hi - px, r))
    # Engine turning: fine waves cut round and round, a different pattern in each ring.
    wave = lambda f, amp, m, ph=0.0: 0.5 + 0.5 * np.cos(f * (r + amp * np.cos(m * a + ph)) * TAU)
    cut += band(0.09, 0.30) * wave(46, 0.018, 12) * 0.55
    cut += band(0.33, 0.52) * (0.5 + 0.5 * np.cos(24 * a + 9 * np.sin((r - 0.33) / 0.19 * math.pi) * 1.4)) * (0.5 + 0.5 * np.cos(60 * r * TAU)) * 0.55
    cut += band(0.74, 0.90) * wave(40, 0.012, 48) * 0.45
    # The rays of a sun in the middle.
    ray = np.abs(((a / TAU * 24) % 1) - 0.5) * 2
    cut = np.where((r > 0.09) & (r < 0.30) & (ray > 0.25 + (r - 0.09) * 3.3), 0.05, cut)
    # The rings, and the hours and minutes between them.
    for ring, w in ((0.09, 0.006), (0.30, 0.005), (0.33, 0.003), (0.52, 0.005), (0.545, 0.003), (0.72, 0.003), (0.74, 0.005), (0.90, 0.005), (0.93, 0.008)):
        cut = np.maximum(cut, line(r - ring, w))
    minute = np.abs(((a / TAU * 60 + 0.5) % 1) - 0.5) / 60 * TAU * r
    cut = np.maximum(cut, line(minute, 0.0028) * band(0.685, 0.72))
    hour = np.abs(((a / TAU * 12 + 0.5) % 1) - 0.5) / 12 * TAU * r
    wedge = 0.004 + (r - 0.56) * 0.10
    cut = np.maximum(cut, smooth(wedge + px, wedge - px, hour) * band(0.565, 0.675))
    for k in range(12):  # a star between every two hours
        t = TAU * (k + 0.5) / 12
        dx, dy = x - 0.62 * math.cos(t), y - 0.62 * math.sin(t)
        d, b = np.hypot(dx, dy), np.arctan2(dy, dx) - t
        cut = np.maximum(cut, smooth(px, -px, d - 0.030 * (0.36 + 0.64 * np.abs(np.cos(b * 2)) ** 5)))
    # Small dials in the corners, each with a moon in another phase, on a ground of diamond hatching.
    out = smooth(0.93, 0.95, r)
    hatch = np.maximum(0.5 + 0.5 * np.cos((x + y) * 34 * TAU), 0.5 + 0.5 * np.cos((x - y) * 34 * TAU)) ** 3
    cut = np.maximum(cut, out * hatch * 0.40)
    for i, (sx, sy) in enumerate(((-1, -1), (1, -1), (1, 1), (-1, 1))):
        dx, dy = x - sx * 0.775, y - sy * 0.775
        d, b = np.hypot(dx, dy), np.arctan2(dy, dx)
        inside = smooth(0.185 + px, 0.185 - px, d)
        own = np.maximum(line(d - 0.178, 0.005), line(d - 0.150, 0.003))
        tick = np.abs(((b / TAU * 24 + 0.5) % 1) - 0.5) / 24 * TAU * d
        own = np.maximum(own, line(tick, 0.0025) * (d > 0.152) * (d < 0.176))
        own = np.maximum(own, (d < 0.148) * (0.5 + 0.5 * np.cos(64 * d * TAU + 3 * np.cos(8 * b))) * 0.4)
        moon = smooth(px, -px, d - 0.082)
        shade = smooth(px, -px, np.hypot(dx - (0.03 + 0.03 * i), dy) - 0.082) if i < 3 else 0
        own = np.where(d < 0.09, 0, own)
        own = np.maximum(own, moon * (0.25 + 0.75 * shade * (0.6 + 0.4 * np.cos(dy * 60 * TAU))))
        cut = cut * (1 - inside) + own * inside
    edge = np.maximum(np.abs(x), np.abs(y))
    cut = np.maximum(cut, np.maximum(line(edge - 0.975, 0.004), line(edge - 0.955, 0.002)))
    return -cut, r, a


def brass(high, r, a, seed=1):
    """Light a height map as polished brass: the cuts catch the light on one side and hold tarnish."""
    n = len(high)
    g = noise(n, n, n / 7, 5, seed)
    fine = noise(n, n, 1.6, 2, seed + 1)
    gy, gx = np.gradient(nd.gaussian_filter(high, n / 1600)) if n > 700 else np.gradient(high)
    slope = np.clip((gx + gy) * n / 260, -1, 1)
    y, x = np.mgrid[0:n, 0:n] / n
    # Turned metal shows two bright fans of light, opposite each other.
    fan = 0.5 + 0.5 * np.cos(2 * (a - 0.9) + 0.6 * g)
    band = 0.40 + 0.20 * fan * smooth(0.0, 0.25, r) + 0.07 * g + 0.03 * fine + 0.10 * (1 - y) + 0.55 * slope + 0.20 * high
    ramp = np.array([[0.13, 0.065, 0.02], [0.40, 0.23, 0.07], [0.72, 0.49, 0.18], [0.93, 0.75, 0.38], [1.0, 0.95, 0.76]])
    band = np.clip(band, 0, 1) * 4
    out = np.dstack([np.interp(band, range(5), ramp[:, i]) for i in range(3)])
    tarnish = np.clip(g * 0.35 - 0.12, 0, 0.4)[..., None]
    return np.clip(out * (1 - tarnish) + np.array([0.30, 0.21, 0.12]) * tarnish, 0, 1)


def plate():
    n = 2400 if QUALITY >= 0.3 else 1200
    save(to_image(brass(*engraving(n))).resize((1200, 1200), Image.LANCZOS), 'plate.webp', 82)


def wheel(teeth, mat, module=0.1, depth=0.12, spokes=5, hub=0.22, hole=0.07, rim=0.24):
    """A gear lying flat, cut out as a wheelwright would: teeth, rim, spokes and a hole for the axle."""
    R = module * teeth / 2
    outer = []
    for i in range(teeth):
        for f, k in ((-0.25, -1.15), (-0.20, -0.9), (-0.13, 0.75), (-0.08, 1.0), (0.08, 1.0), (0.13, 0.75), (0.20, -0.9), (0.25, -1.15)):
            t = TAU * (i + f) / teeth
            outer.append(((R + module * k) * math.cos(t), (R + module * k) * math.sin(t)))
    loops = [outer, [(hole * math.cos(TAU * i / 24), hole * math.sin(TAU * i / 24)) for i in range(24)]]
    hi = R - module * 1.15 - rim
    if spokes and hi > hub + 0.15:
        for s in range(spokes):
            half = lambda q: min(0.45 * TAU / spokes, 0.07 / q + 0.02)
            a0, a1 = TAU * s / spokes, TAU * (s + 1) / spokes
            loop = [(hi * math.cos(t), hi * math.sin(t)) for t in np.linspace(a0 + half(hi), a1 - half(hi), 24)]
            loop += [(hub * math.cos(t), hub * math.sin(t)) for t in np.linspace(a1 - half(hub), a0 + half(hub), 14)]
            loops.append(loop)
    c = bpy.data.curves.new('wheel', 'CURVE')
    c.dimensions, c.fill_mode, c.extrude, c.bevel_depth, c.bevel_resolution = '2D', 'BOTH', depth / 2, 0.012, 2
    for pts in loops:
        s = c.splines.new('POLY')
        s.points.add(len(pts) - 1)
        for p, (px, py) in zip(s.points, pts):
            p.co = (px, py, 0, 1)
        s.use_cyclic_u = True
    c.materials.append(mat)
    o = bpy.data.objects.new('wheel', c)
    bpy.context.scene.collection.objects.link(o)
    return o


def metals():
    m = {
        'brass': material('brass', (0.78, 0.50, 0.16), rough=0.26, metal=1.0),
        'copper': material('copper', (0.80, 0.33, 0.17), rough=0.28, metal=1.0),
        'steel': material('steel', (0.55, 0.60, 0.68), rough=0.25, metal=1.0),
        'blue': material('blue', (0.05, 0.11, 0.42), rough=0.2, metal=1.0),
        'ruby': material('ruby', (0.85, 0.02, 0.10), rough=0.05, trans=0.5, glow=0.35, coat=1),
        'dark': material('dark', (0.10, 0.065, 0.035), rough=0.45, metal=1.0),
    }
    for k in ('brass', 'copper', 'steel'):
        bumpy(m[k], 9, 0.08, 0.02, 4)
    return m


def axle(m, r=0.16, loc=(0, 0, 0), up=0.16):
    x, y, z = loc
    lathe([(0, up), (r, up), (r * 1.1, up - 0.03), (r * 1.1, 0)], m['brass'], 40, loc)
    lathe([(0, up + 0.045), (r * 0.42, up + 0.03), (r * 0.55, up)], m['ruby'], 32, loc)


def gears():
    for teeth, metal, spokes in ((32, 'brass', 6), (20, 'copper', 5), (12, 'steel', 0)):
        clear()
        m = metals()
        wheel(teeth, m[metal], spokes=spokes, hub=0.30, rim=0.22)
        axle(m, 0.17, (0, 0, 0.04))
        if spokes:
            R = teeth * 0.05
            for ring in (R - 0.18, R - 0.30):
                tube([(ring * math.cos(TAU * i / 60), ring * math.sin(TAU * i / 60), 0.07) for i in range(60)], 0.012, m['dark'], closed=True)
        # Lit the same from every side, so it can be turned without its shine turning with it.
        world((0.05, 0.045, 0.04), 1.0, top=(0.62, 0.58, 0.50))
        light('AREA', (0, 0, 7), 60, (1.0, 0.95, 0.85), 5, (0, 0, 0))
        size = (teeth / 2 + 1.4) * 0.1 * 2
        cam = ortho(0, 0, size)
        px = 150 * size
        a = to_float(render(px, px, 90, transparent=True, exposure=-0.7, look='AgX - High Contrast'))
        grey = a[..., :3].mean(2, keepdims=True)
        a[..., :3] = np.clip(grey + (a[..., :3] - grey) * 1.7, 0, 1)
        save(to_image(a), f'gear-{teeth}.webp', 86)


def dial_plate(texture, bump, ix, iy, n, loc, m, lift=0.0, size=2.0, spin=0.0):
    """One plate cut from the dial, with a blued screw in each corner."""
    x, y, z = loc
    o = box(m['plate'], (size * 0.965, size * 0.965, 0.22), (x, y, z + lift), (0, 0, spin), bevel=0.03)
    layer = o.data.uv_layers.active or o.data.uv_layers.new()
    for loop in o.data.loops:
        c = o.data.vertices[loop.vertex_index].co
        layer.data[loop.index].uv = ((ix + 0.5 + c.x / size) / n, (iy + 0.5 + c.y / size) / n)
    for sx in (-1, 1):
        for sy in (-1, 1):
            p = Matrix.Translation((x, y, z + lift)) @ Matrix.Rotation(spin, 4, 'Z') @ Matrix.Translation((sx * size * 0.41, sy * size * 0.41, 0.11))
            s = lathe([(0, 0.05), (0.075, 0.045), (0.09, 0.02), (0.09, -0.02)], m['blue'], 24)
            s.matrix_world = p
            s = box(m['dark'], (0.15, 0.022, 0.02), (0, 0, 0))
            s.matrix_world = p @ Matrix.Translation((0, 0, 0.045)) @ Matrix.Rotation(ix * 2.1 + iy + sx, 4, 'Z')
    return o


def works(m, z=-0.55, seed=3, first=(0.0, 0.0, 32), scale=1.5):
    """A bed of gears, meshed with one another as far as they reach."""
    placed = [first]
    rng = np.random.default_rng(seed)
    for _ in range(900):
        x, y, t = placed[int(rng.integers(len(placed)))]
        k = int(rng.choice([12, 16, 20, 26, 32]))
        a = rng.uniform(0, TAU)
        d = (t + k) * 0.05 * scale
        nx, ny = x + d * math.cos(a), y + d * math.sin(a)
        if abs(nx) < 9 and abs(ny) < 7 and all(math.hypot(nx - q[0], ny - q[1]) > (k + q[2]) * 0.05 * scale * 0.985 + (0 if q[:2] == (x, y) else 0.16) for q in placed if q[:2] != (x, y)):
            placed.append((nx, ny, k))
    for i, (x, y, k) in enumerate(placed):
        o = wheel(k, m[['brass', 'copper', 'steel'][i % 3]], spokes=0 if k < 16 else 5, hub=0.3)
        o.location, o.scale, o.rotation_euler = (x, y, z), (scale,) * 3, (0, 0, i * 0.37)
        axle(m, 0.13 * scale, (x, y, z + 0.05), 0.2)
    return placed


def scene_of_plates():
    n = 1600 if QUALITY >= 0.3 else 800
    high, r, a = engraving(n)
    colour = brass(high, r, a)
    m = metals()
    p = material('plate', (1, 1, 1), rough=0.30, metal=1.0)
    t = p.node_tree
    uv = t.nodes.new('ShaderNodeTexCoord')
    img, bump = t.nodes.new('ShaderNodeTexImage'), t.nodes.new('ShaderNodeTexImage')
    img.image, bump.image = as_image(np.clip(colour * 1.1, 0, 1) ** 1.6, 'dial'), as_image(1 + high, 'cuts')
    b = t.nodes.new('ShaderNodeBump')
    b.inputs['Strength'].default_value, b.inputs['Distance'].default_value = 0.5, 0.05
    for node in (img, bump):
        t.links.new(uv.outputs['UV'], node.inputs[0])
    t.links.new(img.outputs[0], bsdf(p).inputs['Base Color'])
    t.links.new(bump.outputs[0], b.inputs['Height'])
    t.links.new(b.outputs[0], bsdf(p).inputs['Normal'])
    m['plate'] = p
    return m


def cover():
    m = scene_of_plates()
    works(m, -0.42, 3, (1.35, -1.25, 20), 0.85)
    under = material('under', (0.05, 0.03, 0.02), rough=0.5, metal=0.6)
    box(under, (8.6, 8.6, 0.1), (0, 0, -0.62))
    N, S = 4, 2.0
    for iy in range(N):
        for ix in range(N):
            if (ix, iy) == (2, 1):
                continue
            x, y = (ix - 1.5) * S, (iy - 1.5) * S
            lift = 0.0
            if (ix, iy) == (1, 1):  # this one is on its way into the gap
                x += 0.62
            dial_plate(None, None, ix, iy, N, (x, y, 0), m, lift, S)
    # A case of dark wood with a brass lip.
    wood = material('wood', (0.09, 0.028, 0.012), rough=0.3, coat=0.8)
    mottled(wood, (0.05, 0.014, 0.006), (0.16, 0.055, 0.022), 1.6, 1.6, stretch=(1, 9, 1))
    for s in (-1, 1):
        box(wood, (1.3, 11.4, 0.9), (s * 4.92, 0, -0.10), bevel=0.10)
        box(wood, (8.6, 1.3, 0.9), (0, s * 4.92, -0.10), bevel=0.10)
        box(m['brass'], (0.13, 8.6, 0.5), (s * 4.21, 0, 0.12), bevel=0.03)
        box(m['brass'], (8.6, 0.13, 0.5), (0, s * 4.21, 0.12), bevel=0.03)
    # Loose parts on the bench.
    table = material('bench', (0.030, 0.018, 0.014), rough=0.5)
    mesh('bench', [(-40, -40, -0.6), (40, -40, -0.6), (40, 40, -0.6), (-40, 40, -0.6)], [(0, 1, 2, 3)], mottled(table, (0.018, 0.010, 0.008), (0.05, 0.028, 0.02), 0.8, 1.0, stretch=(1, 8, 1)))
    for x, y, k, metal, tilt in ((-7.4, 1.6, 32, 'brass', 0.0), (-6.9, -2.6, 20, 'copper', 0.0), (7.3, -1.8, 26, 'copper', 0.0), (7.0, 2.6, 32, 'steel', 0.0), (-8.6, 5.2, 26, 'steel', 0.0), (8.6, 6.0, 20, 'brass', 0), (-7.6, -5.0, 12, 'steel', 0.0), (6.6, -4.9, 16, 'brass', 0)):
        o = wheel(k, m[metal], spokes=0 if k < 16 else 5, hub=0.3)
        o.location, o.scale, o.rotation_euler = (x, y, -0.5), (1.15,) * 3, (0, 0, x)
    light('POINT', (0.4, -0.3, -0.16), 9, (1.0, 0.50, 0.16), 0.1)
    light('AREA', (-6, 5, 8), 1500, (1.0, 0.82, 0.58), 3.5, (0, 0, 0))
    light('AREA', (7, 3, 6), 380, (0.45, 0.62, 1.0), 4, (0, 0, 0))
    world((0.05, 0.04, 0.035), 1.0, top=(0.55, 0.42, 0.30))
    camera((0.55, -11.8, 10.4), (0.42, -0.75, 0), lens=48, fstop=3.2, focus=(0.9, -1.4, 0.1))
    a = to_float(render(1920, 1080, 170, exposure=0.35, look='AgX - High Contrast'))
    grey = a.mean(2, keepdims=True)
    a = np.clip(grey + (a - grey) * 1.12, 0, 1)
    save(to_image(vignette(bloom(a, 0.74, 20, 0.35), 0.5, floor=0.45)), 'cover.webp', 85)


def bench():
    m = metals()
    works(m, 0, 5)
    light('AREA', (-6, 5, 7), 700, (1.0, 0.75, 0.48), 4, (0, 0, 0))
    light('AREA', (7, -3, 6), 300, (0.4, 0.55, 1.0), 4, (0, 0, 0))
    base = material('base', (0.02, 0.014, 0.012), rough=0.6)
    mesh('base', [(-20, -20, -0.4), (20, -20, -0.4), (20, 20, -0.4), (-20, 20, -0.4)], [(0, 1, 2, 3)], base)
    world((0.04, 0.03, 0.03), 1.0, top=(0.3, 0.24, 0.2))
    camera((0, -4.5, 13), (0, 0, 0), lens=38)
    a = to_float(render(1600, 900, 60, look='AgX - High Contrast'))
    a = nd.gaussian_filter(a, (4 * SCALE, 4 * SCALE, 0))
    save(to_image(vignette(a * 0.5, 0.5)), 'bench.webp', 70)


{'plate': plate, 'gears': gears, 'cover': cover, 'bench': bench}[WHAT]()
