# The art of Mine Field's Sounding look. See studio.py for how to run it.
#   mine    games/mine-field/mine.webp    a sea mine, for the squares that hold one
#   buoy    games/mine-field/buoy.webp    the marker buoy that is this look's flag
#   cover   games/mine-field/cover.webp
#   deep    games/mine-field/deep.webp    the dark water behind the chart
from studio import *
from mathutils import Matrix


def steel(name, a, b, rough=0.55, metal=0.5):
    """Painted steel, worn and rusting."""
    m = material(name, a, rough=rough, metal=metal)
    mottled(m, a, b, 2.4, 0.8, 0.44, 0.66)
    t, out = noise_node(m, 3.2, 8, 0.5)
    ramp = t.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.35, 0.7
    ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = (0.35, 0.35, 0.35, 1), (0.85, 0.85, 0.85, 1)
    t.links.new(out, ramp.inputs[0])
    t.links.new(ramp.outputs[0], bsdf(m).inputs['Roughness'])
    return bumpy(m, 14, 0.35, 0.03)


def sea_mine(loc, r=1.0, turn=0.0, chain=0, seed=0, body=None, horn=None):
    """A round steel mine: horns all over, a weld round the middle, and a chain below."""
    g = np.random.default_rng(seed)
    body = body or steel('hull', (0.045, 0.065, 0.068), (0.26, 0.10, 0.035))
    horn = horn or steel('horn', (0.13, 0.12, 0.10), (0.34, 0.13, 0.04), 0.4, 0.8)
    x, y, z = loc
    frame = Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, 'Z') @ Matrix.Rotation(0.16, 4, 'X') @ Matrix.Scale(r, 4)
    put = lambda o, m: setattr(o, 'matrix_world', frame @ m)
    put(primitive('uv_sphere', body, segments=96, ring_count=48, radius=1.0), Matrix.Identity(4))
    put(tube([(1.0 * math.cos(TAU * i / 60), 1.0 * math.sin(TAU * i / 60), 0) for i in range(60)], 0.035, body, closed=True), Matrix.Identity(4))
    for i in range(28):
        a = TAU * (i + 0.5) / 28
        put(primitive('uv_sphere', horn, segments=12, ring_count=8, radius=0.026), Matrix.Translation((1.02 * math.cos(a), 1.02 * math.sin(a), 0.085)))
        put(primitive('uv_sphere', horn, segments=12, ring_count=8, radius=0.026), Matrix.Translation((1.02 * math.cos(a), 1.02 * math.sin(a), -0.085)))
    spots = [(math.pi / 2, 0)] + [(0.86, TAU * k / 5) for k in range(5)] + [(0.27, TAU * (k + 0.5) / 7) for k in range(7)] + [(-0.36, TAU * k / 7) for k in range(7)] + [(-0.95, TAU * (k + 0.5) / 4) for k in range(4)]
    for up, a in spots:
        d = Vector((math.cos(up) * math.cos(a), math.cos(up) * math.sin(a), math.sin(up)))
        o = lathe([(0.0, 0.94), (0.20, 0.94), (0.20, 1.00), (0.17, 1.03), (0.135, 1.04), (0.115, 1.09), (0.052, 1.30), (0.050, 1.31), (0.034, 1.36), (0, 1.375)], horn, 6)
        put(o, d.to_track_quat('Z', 'Y').to_matrix().to_4x4())
    if chain:
        put(tube([(0.13 * math.cos(TAU * i / 20), 0, -1.12 + 0.13 * math.sin(TAU * i / 20)) for i in range(20)], 0.045, horn, closed=True), Matrix.Identity(4))
        swing = g.normal(0, 0.02)
        for k in range(chain):
            pts = []
            for i in range(18):
                a = TAU * i / 18
                pts.append((0.085 * math.cos(a), 0, 0.085 * math.sin(a) + (0.085 if math.sin(a) > 0 else -0.085)))
            link = tube(pts, 0.036, horn, closed=True, res=3)
            put(link, Matrix.Translation((swing * k + 0.05 * math.sin(k * 0.2), 0, -1.38 - k * 0.262)) @ Matrix.Rotation(math.pi / 2 * (k % 2) + 0.2, 4, 'Z'))


def studio_light():
    light('AREA', (-4, -5, 7), 700, (0.85, 0.97, 1.0), 3, (0, 0, 0))
    light('AREA', (5, -3, 1), 260, (0.30, 0.80, 1.0), 3, (0, 0, 0))
    light('AREA', (0, 5, 5), 420, (0.5, 1.0, 0.95), 3, (0, 0, 0))
    world((0.10, 0.20, 0.26), 0.6)


def mine():
    sea_mine((0, 0, 0), turn=0.35)
    studio_light()
    camera((0, -9.4, 3.2), (0, 0, 0), lens=100)
    save(render(320, 320, 160, transparent=True, exposure=0.7), 'mine.webp', 90)


def buoy():
    red, white = material('red', (0.86, 0.05, 0.03), rough=0.35, coat=0.6), material('white', (0.88, 0.88, 0.84), rough=0.4, coat=0.5)
    dark = material('dark', (0.03, 0.035, 0.04), rough=0.5, metal=0.6)
    lamp = material('lamp', (1, 0.35, 0.2), glow=7, glow_colour=(1.0, 0.16, 0.05))
    lathe([(0, -0.62), (0.72, -0.62), (0.86, -0.50), (0.90, -0.30), (0.86, -0.10), (0.74, 0.0), (0.4, 0.02)], red, 64)
    lathe([(0.52, 0.0), (0.44, 0.34)], white, 64)
    lathe([(0.44, 0.34), (0.34, 0.74)], red, 64)
    lathe([(0.34, 0.74), (0.26, 1.06), (0, 1.06)], white, 64)
    lathe([(0, 1.05), (0.30, 1.05), (0.30, 1.12), (0, 1.12)], dark, 48)
    lathe([(0, 1.12), (0.19, 1.12), (0.21, 1.30), (0.15, 1.46), (0, 1.52)], lamp, 48)
    for k in range(4):
        a = TAU * k / 4 + 0.4
        tube([(0.24 * math.cos(a), 0.24 * math.sin(a), 1.1), (0.27 * math.cos(a), 0.27 * math.sin(a), 1.34), (0, 0, 1.62)], 0.022, dark)
    tube([(0.905 * math.cos(TAU * i / 60), 0.905 * math.sin(TAU * i / 60), -0.30) for i in range(60)], 0.05, dark, closed=True)
    studio_light()
    camera((0, -9.4, 4.2), (0, 0, 0.42), lens=112)
    save(render(260, 320, 160, transparent=True, exposure=0.5), 'buoy.webp', 90)


def water(hero):
    DEEP, SHALLOW = (0.004, 0.030, 0.055), (0.030, 0.300, 0.370)
    body = steel('hull', (0.045, 0.065, 0.068), (0.26, 0.10, 0.035))
    horn = steel('horn', (0.13, 0.12, 0.10), (0.34, 0.13, 0.04), 0.4, 0.8)
    if hero:
        sea_mine((0, 0, 0.15), 1.75, 0.35, 40, 1, body, horn)
    for i, (x, y, z, r) in enumerate([(-7.6, 5, 0.9, 1.5), (7.2, 7, -0.6, 1.5), (-4.4, 12, -1.8, 1.4), (13.5, 15, 3.0, 1.6), (4.4, 17, 2.8, 1.4), (-13.5, 18, 3.6, 1.6), (-1.6, 25, 0.6, 1.5), (9.5, 26, -1.5, 1.5), (-8.5, 28, 5.6, 1.5), (18, 30, 0, 1.6)]):
        sea_mine((x, y, z), r, i * 1.1, 34, i + 2, body, horn)
    # The sea bed, far down, with rocks on it.
    n = 160
    g = noise(n, n, 34, 6, 4)
    v = [((i / (n - 1) - 0.5) * 90, j / (n - 1) * 70 - 12, -8.2 + g[j, i] * 0.8 + 0.0016 * ((i / (n - 1) - 0.5) * 90) ** 2) for j in range(n) for i in range(n)]
    f = [(j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i) for j in range(n - 1) for i in range(n - 1)]
    bed = material('bed', (0.10, 0.13, 0.11), rough=0.9)
    mottled(bed, (0.04, 0.06, 0.05), (0.18, 0.19, 0.14), 0.7)
    mesh('bed', v, f, bumpy(bed, 3, 0.8, 0.2))
    # Open water behind everything, brighter towards the surface.
    back = material('back', (0, 0, 0), rough=1)
    mesh('back', [(-140, 90, -60), (140, 90, -60), (140, 90, 90), (-140, 90, 90)], [(0, 1, 2, 3)], back, False)
    in_fog(DEEP, 0.046, 6.0, SHALLOW, (-9, 26))
    light('SUN', (2, 1.5, 10), 5.0, (0.62, 0.95, 1.0), 0.12, (0, 0, 0))
    light('AREA', (-5, -7, 2), 420, (0.25, 0.85, 0.95), 5, (0, 0, 0))
    light('AREA', (6, 4, 6), 900, (0.5, 1.0, 1.0), 4, (0, 0, 0))
    world((0.010, 0.060, 0.085), 1.0, top=(0.12, 0.65, 0.75))
    camera((0, -11.5, -1.1), (0, 0, 0.05), lens=44)


def beams(a, seed=3, amount=0.5):
    """Shafts of daylight slanting down from the surface, broken up by the waves."""
    h, w = a.shape[:2]
    y, x = np.mgrid[0:h, 0:w] / h
    cx, cy = 0.62 * w / h, -0.75
    ang = np.arctan2(x - cx, y - cy)
    line = noise(4096, 1, 150, 5, seed)[0]
    k = np.interp(ang, np.linspace(-1.4, 1.4, 4096), line)
    k = smooth(0.1, 1.9, k) * np.exp(-1.5 * y)
    out = a.copy()
    out[..., :3] = 1 - (1 - a[..., :3]) * (1 - np.clip(k[..., None] * np.array([0.35, 0.85, 0.80]) * amount, 0, 1))
    return out


def specks(a, seed=8, n=420):
    """Drifting particles, some near and out of focus."""
    h, w = a.shape[:2]
    g = np.random.default_rng(seed)
    layer = np.zeros((h, w))
    for _ in range(n):
        x, y, r = g.uniform(0, w), g.uniform(0, h), w / 1920 * g.choice([1.0, 1.6, 2.6, 7.0], p=[0.5, 0.3, 0.16, 0.04])
        x0, x1, y0, y1 = int(max(0, x - r * 2)), int(min(w, x + r * 2 + 1)), int(max(0, y - r * 2)), int(min(h, y + r * 2 + 1))
        yy, xx = np.mgrid[y0:y1, x0:x1]
        layer[y0:y1, x0:x1] += np.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (r * r)) * g.uniform(0.15, 0.6) / (1 + r * 192 / w * 1.5)
    out = a.copy()
    out[..., :3] = 1 - (1 - a[..., :3]) * (1 - np.clip(layer[..., None] * np.array([0.6, 1.0, 0.95]), 0, 1))
    return out


def cover():
    water(True)
    a = to_float(render(1920, 1080, 150, exposure=0.55, look='AgX - High Contrast'))
    a = specks(beams(a, amount=0.62))
    save(to_image(vignette(bloom(a, 0.7, 24, 0.35), 0.45, floor=0.45)), 'cover.webp', 84)


def deep():
    water(False)
    a = to_float(render(1600, 900, 60, exposure=0.2, look='AgX - High Contrast'))
    a = specks(beams(a, amount=0.4), n=200)
    a = nd.gaussian_filter(a, (2.5 * SCALE, 2.5 * SCALE, 0))
    save(to_image(vignette(a * 0.8, 0.4)), 'deep.webp', 72)


{'mine': mine, 'buoy': buoy, 'cover': cover, 'deep': deep}[WHAT]()
