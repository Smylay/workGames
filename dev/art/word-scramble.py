# The art of Word Scramble's Soup of the Day look: alphabet pasta, the bowl and the diner counter it stands
# on. See studio.py for how to run it.
#   letters  games/word-scramble/letters.webp   A to Z in squares, SHEET to a row
#   bowl     games/word-scramble/bowl.webp      the bowl of tomato soup from above
#   counter  games/word-scramble/counter.webp   the counter and what stands around the bowl
#   cover    games/word-scramble/cover.webp
from studio import *
from mathutils import Matrix

SHEET = (7, 4)
HERE = os.path.dirname(os.path.abspath(__file__))
FACE = font_in(os.path.join(HERE, '../../games/tic-tac-toe/stitchwork.css'))  # Baloo 2, round enough for pasta


def pasta(name='pasta'):
    m = material(name, (0.95, 0.52, 0.10), rough=0.34, coat=0.35, sss=0.25, sss_radius=(0.5, 0.24, 0.05))
    mottled(m, (0.90, 0.42, 0.055), (1.0, 0.60, 0.15), 3.5, 0.6)
    return m


def letter(c, mat, loc=(0, 0, 0), rot=(0, 0, 0), size=1.0, depth=0.085):
    """A letter as thick as a noodle, centred on its own middle."""
    o = letters(c, mat, FACE, 1.18, depth, 0.055)
    o.data.bevel_resolution = 4
    bpy.context.view_layer.update()
    lo, hi = (Vector(o.bound_box[0]), Vector(o.bound_box[6]))
    mid = (lo + hi) / 2
    k = size * min(1, 0.90 / max(hi.x - lo.x, 0.01))
    m = Matrix.Translation(loc)
    for i, a in enumerate(rot):
        m = m @ Matrix.Rotation(a, 4, 'XYZ'[i])
    o.matrix_world = m @ Matrix.Scale(k, 4) @ Matrix.Translation((-mid.x, -mid.y, 0))
    return o


def sheet():
    m = pasta()
    for i, c in enumerate('ABCDEFGHIJKLMNOPQRSTUVWXYZ'):
        letter(c, m, (i % SHEET[0] + 0.5, -(i // SHEET[0]) - 0.5, 0), size=0.94)
    light('AREA', (SHEET[0] / 2 - 5, 4, 8), 1100, (1.0, 0.93, 0.80), 2.5, (SHEET[0] / 2, -2, 0))
    light('AREA', (SHEET[0] + 5, -6, 6), 260, (1.0, 0.72, 0.5), 4, (SHEET[0] / 2, -2, 0))
    world((0.75, 0.66, 0.55), 0.55)
    ortho(SHEET[0] / 2, -SHEET[1] / 2, SHEET[0])
    n = 132
    save(render(n * SHEET[0], n * SHEET[1], 200, transparent=True, exposure=0.25), 'letters.webp', 86)


def soup_picture(n, seed=3):
    """Tomato soup from above: cloudy, with oil, herbs and pepper on it. Colour, and how high it stands."""
    g = np.random.default_rng(seed)
    y, x = np.mgrid[0:n, 0:n] / n * 2 - 1
    swirl = noise(n, n, n / 5, 6, seed)
    a = np.arctan2(y, x) + np.hypot(x, y) * 3 + swirl * 0.25
    streak = nd.gaussian_filter(np.sin(a * 5 + swirl * 1.4) * 0.5 + swirl * 0.5, n / 160)
    c = np.array([0.74, 0.075, 0.010]) + streak[..., None] * np.array([0.075, 0.045, 0.010])
    high = swirl * 0.10
    # Oil: pale rings that touch one another.
    for _ in range(95):
        r = abs(g.normal(0, 0.026)) + 0.008
        t, d = g.uniform(0, TAU), 0.90 * g.uniform(0, 1) ** 0.5
        q = np.hypot(x - d * math.cos(t), y - d * math.sin(t))
        c = c * (1 - 0.15 * smooth(r, r * 0.9, q)[..., None]) + np.array([0.98, 0.36, 0.04]) * 0.15 * smooth(r, r * 0.9, q)[..., None]
        rim = np.exp(-(((q - r) / 0.0035) ** 2))
        c = c + np.array([0.35, 0.18, 0.05]) * rim[..., None] * 0.6
        high = high + smooth(r, r * 0.6, q) * 0.25
    herb = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(herb)
    for _ in range(210):
        t, q = g.uniform(0, TAU), 0.93 * g.uniform(0, 1) ** 0.5
        X, Y, s, b = (q * math.cos(t) + 1) * n / 2, (q * math.sin(t) + 1) * n / 2, n * g.uniform(0.003, 0.011), g.uniform(0, TAU)
        if g.random() < 0.6:
            pts = [(X + s * math.cos(b + k) * (1 + 0.5 * (i % 2)), Y + s * 0.62 * math.sin(b + k) * (1 + 0.5 * (i % 2))) for i, k in enumerate(np.linspace(0, TAU, 9)[:-1])]
            d.polygon(pts, fill=(int(g.uniform(35, 80)), int(g.uniform(95, 140)), 28, 255))
        else:
            d.ellipse((X - s * 0.3, Y - s * 0.3, X + s * 0.3, Y + s * 0.3), fill=(35, 16, 8, 230))
    h = to_float(herb)
    lin = h[..., :3] ** 2.2
    c = c * (1 - h[..., 3:]) + lin * h[..., 3:]
    high = high + nd.gaussian_filter(h[..., 3], 1) * 0.4
    return np.clip(c, 0, 1), high


def bowl_model(level=0.62, n=1400):
    """A diner bowl, 2 across at the rim, cream with two green lines, and soup in it."""
    glaze = material('glaze', (0.88, 0.84, 0.74), rough=0.10, coat=1)
    green, red = material('green', (0.020, 0.25, 0.17), rough=0.10, coat=1), material('red', (0.60, 0.02, 0.02), rough=0.1, coat=1)
    out = [(0.0, 0.0), (0.42, 0.0), (0.46, 0.04), (0.44, 0.09), (0.62, 0.20), (0.78, 0.40), (0.86, 0.64), (0.90, 0.72)]
    rim = [(0.90, 0.72), (0.99, 0.755), (1.0, 0.77), (0.99, 0.785)]
    inn = [(0.88, 0.745), (0.82, 0.66), (0.74, 0.44), (0.58, 0.24), (0.36, 0.13), (0.0, 0.10)]
    lathe(out, glaze, 160)
    lathe(rim + [(0.965, 0.782)], glaze, 160)
    lathe([(0.965, 0.782), (0.945, 0.775)], green, 160)
    lathe([(0.945, 0.775), (0.925, 0.766)], glaze, 160)
    lathe([(0.925, 0.766), (0.915, 0.761)], red, 160)
    lathe([(0.915, 0.761)] + inn, glaze, 160)
    r = float(np.interp(level, [0.44, 0.66], [0.74, 0.82]))
    c, high = soup_picture(n if QUALITY >= 0.3 else 700)
    m = material('soup', (1, 1, 1), rough=0.14, coat=0.6, sss=0.12, sss_radius=(0.4, 0.06, 0.02))
    painted(m, as_image(c, 'soup'), box=(-r, -r, r, r))
    painted(m, as_image(np.repeat(np.clip(high * 0.3 + 0.5, 0, 1)[..., None], 3, 2), 'soup-h'), box=(-r, -r, r, r), bump=0.010)
    lathe([(0, level), (r - 0.02, level), (r - 0.006, level + 0.004), (r + 0.004, level + 0.012)], m, 160)
    return r


def bowl():
    bowl_model()
    light('AREA', (-2.6, 2.8, 3.6), 130, (1.0, 0.93, 0.82), 0.9, (0, 0, 0.5))
    light('AREA', (3, -1, 3), 30, (0.8, 0.9, 1.0), 2.0, (0, 0, 0.5))
    world((0.62, 0.64, 0.66), 0.55)
    ortho(0, 0, 2.12)
    a = to_float(render(1100, 1100, 200, transparent=True, exposure=0.1))
    save(to_image(a), 'bowl.webp', 84)


def formica(w, h, k, seed=2):
    """The counter: mint laminate with the boomerangs it was sold with."""
    g = np.random.default_rng(seed)
    big = 2
    img = Image.new('RGB', (w * big, h * big), (152, 214, 196))
    d = ImageDraw.Draw(img)
    inks = [(236, 112, 88), (246, 236, 214), (46, 122, 120), (244, 190, 92), (120, 188, 172)]
    spots = []
    s = k * big
    tries = 0
    while tries < 6000:
        tries += 1
        x, y = g.uniform(0, w * big), g.uniform(0, h * big)
        if any(math.hypot(x - a, y - b) < s * 0.62 for a, b in spots):
            continue
        spots.append((x, y))
        t, bend = g.uniform(0, TAU), g.uniform(0.6, 0.9)
        arm = s * g.uniform(0.20, 0.27)
        pts = []
        for i in range(25):
            u = i / 24 * 2 - 1
            pts.append((x + arm * (u * math.cos(t) - abs(u) ** 1.7 * bend * math.sin(t)), y + arm * (u * math.sin(t) + abs(u) ** 1.7 * bend * math.cos(t))))
        ink = inks[int(g.integers(0, len(inks)))]
        for i, (a, b) in enumerate(pts):
            r = s * (0.020 + 0.040 * (1 - abs(i / 24 * 2 - 1) ** 2))
            d.ellipse((a - r, b - r, a + r, b + r), fill=ink)
    a = to_float(img.resize((w, h), Image.LANCZOS))
    return np.clip(a + noise(w, h, 3, 3, 4)[..., None] * 0.012, 0, 1) ** 2.2


def cup(loc, turn=0.4):
    glaze = material('cup', (0.88, 0.84, 0.74), rough=0.10, coat=1)
    green = material('cupline', (0.020, 0.25, 0.17), rough=0.10, coat=1)
    coffee = material('coffee', (0.055, 0.018, 0.006), rough=0.05, coat=1)
    parts = [
        lathe([(0, 0.02), (0.40, 0.02), (0.46, 0.05), (0.72, 0.10), (0.80, 0.14), (0.79, 0.155), (0.70, 0.125), (0.40, 0.07), (0, 0.07)], glaze, 120),
        lathe([(0.745, 0.142), (0.725, 0.134)], green, 120),
        lathe([(0, 0.08), (0.26, 0.08), (0.30, 0.14), (0.42, 0.34), (0.46, 0.60), (0.445, 0.615), (0.43, 0.60), (0.40, 0.40), (0, 0.38)], glaze, 120),
        lathe([(0, 0.52), (0.418, 0.52)], coffee, 120),
        tube([(0.44, 0, 0.53), (0.62, 0, 0.55), (0.70, 0, 0.42), (0.58, 0, 0.28), (0.40, 0, 0.25)], 0.045, glaze),
    ]
    move = Matrix.Translation(loc) @ Matrix.Rotation(turn, 4, 'Z')
    for p in parts:
        p.matrix_world = move @ p.matrix_basis


def shaker(loc, lid, holes=7, fill=(0.85, 0.85, 0.83)):
    glass = material('shaker', fill, rough=0.12, coat=1)
    parts = [lathe([(0, 0), (0.22, 0), (0.24, 0.03), (0.20, 0.55), (0, 0.55)], glass, 10, smooth=False), lathe([(0.215, 0.52), (0.225, 0.62), (0.20, 0.72), (0.12, 0.79), (0, 0.81)], lid, 64)]
    dark = material('hole', (0.01, 0.01, 0.01), rough=0.9)
    for i in range(holes):
        a, r = (i - 1) / max(1, holes - 1) * TAU, 0 if i == 0 else 0.085
        parts.append(lathe([(0, 0.004), (0.014, 0.004)], dark, 12, (r * math.cos(a), r * math.sin(a), 0.806 - r * 0.16)))
    for p in parts:
        p.matrix_world = Matrix.Translation(loc) @ p.matrix_basis


def spoon(steel, loc, turn, tilt=0.0, scale=1.0):
    """A soup spoon along +y, its bowl at the origin."""
    v, f = [], []
    n, m = 32, 10
    for thick in (0, 1):
        for j in range(m + 1):
            q = j / m
            for i in range(n):
                a = i / n * TAU
                x, y = 0.30 * math.cos(a) * q, 0.40 * math.sin(a) * q * (1 + 0.10 * math.sin(a))
                v.append((x, y, 0.13 * (q**2.2) - 0.02 * thick * (1 - q**6)))
    for thick in (0, 1):
        o = thick * (m + 1) * n
        for j in range(m):
            for i in range(n):
                a, b = o + j * n + i, o + j * n + (i + 1) % n
                f.append((a, b, b + n, a + n) if not thick else (a, a + n, b + n, b))
    parts = [mesh('spoon', v, f, steel)]
    w = [0.050, 0.042, 0.040, 0.046, 0.062, 0.085, 0.092, 0.06]
    path = [(0, 0.42, 0.12), (0, 0.62, 0.19), (0, 0.95, 0.24), (0, 1.35, 0.23), (0, 1.75, 0.18), (0, 2.1, 0.14), (0, 2.25, 0.13), (0, 2.33, 0.13)]
    v, f = [], []
    for (x, y, z), r in zip(path, w):
        v += [(x + r * math.cos(a), y, z + 0.020 * math.sin(a)) for a in np.linspace(0, TAU, 17)[:-1]]
    for j in range(len(path) - 1):
        f += [(j * 16 + i, j * 16 + (i + 1) % 16, (j + 1) * 16 + (i + 1) % 16, (j + 1) * 16 + i) for i in range(16)]
    f += [tuple(range(16)), tuple(range((len(path) - 1) * 16, len(path) * 16))]
    parts.append(mesh('handle', v, f, steel, subdiv=2))
    move = Matrix.Translation(loc) @ Matrix.Rotation(turn, 4, 'Z') @ Matrix.Rotation(tilt, 4, 'X') @ Matrix.Scale(scale, 4)
    for p in parts:
        p.matrix_world = move @ p.matrix_basis
    return move


def cracker(loc, turn, mat, tilt=(0, 0)):
    o = extrude([(-0.27, -0.27), (0.27, -0.27), (0.27, 0.27), (-0.27, 0.27)], 0.055, mat, bevel=0.02)
    move = Matrix.Translation(loc) @ Matrix.Rotation(turn, 4, 'Z') @ Matrix.Rotation(tilt[0], 4, 'X') @ Matrix.Rotation(tilt[1], 4, 'Y')
    o.matrix_world = move
    dark = material('dimple', (0.34, 0.16, 0.05), rough=0.9)
    for i in range(3):
        for j in range(3):
            p = lathe([(0, 0.057), (0.018, 0.057)], dark, 12)
            p.matrix_world = move @ Matrix.Translation(((i - 1) * 0.15, (j - 1) * 0.15, 0.0005))


def napkin(loc, turn, colour=(0.86, 0.84, 0.80)):
    n = 400
    y, x = np.mgrid[0:n, 0:n] / n * 12
    c = np.where(((np.floor(x) % 2) + (np.floor(y) % 2))[..., None] == 0, np.array(colour), np.where(((np.floor(x) % 2) + (np.floor(y) % 2))[..., None] == 2, np.array([0.62, 0.04, 0.03]), np.array([0.80, 0.30, 0.26])))
    m = material('gingham', (1, 1, 1), rough=0.95)
    painted(m, as_image(c, 'gingham'), box=(-1, -1, 1, 1))
    for i, r in enumerate((0.0, 0.05)):
        o = extrude([(-1, -1), (1, -1), (1, 1), (-1, 1)], 0.02, m, bevel=0.008)
        o.matrix_world = Matrix.Translation((loc[0], loc[1], loc[2] + i * 0.021)) @ Matrix.Rotation(turn + r, 4, 'Z')


def table_top(x0, y0, x1, y1, per=150):
    m = material('formica', (1, 1, 1), rough=0.12, coat=0.7)
    w, h = int((x1 - x0) * per), int((y1 - y0) * per)
    painted(m, as_image(formica(w, h, per * 0.62), 'formica'), box=(x0, y0, x1, y1))
    mesh('top', [(x0, y0, 0), (x1, y0, 0), (x1, y1, 0), (x0, y1, 0)], [(0, 1, 2, 3)], m, False)


def counter():
    table_top(-5.4, -3.2, 5.4, 3.2)
    steel = material('steel', (0.80, 0.81, 0.83), rough=0.13, metal=1)
    crisp = material('cracker', (0.82, 0.50, 0.19), rough=0.75)
    mottled(crisp, (0.72, 0.37, 0.11), (0.90, 0.64, 0.30), 4, 0.8)
    cup((-4.15, 1.75, 0), 2.6)
    shaker((4.35, 2.05, 0), steel, 7)
    shaker((3.75, 2.25, 0), material('lid', (0.70, 0.03, 0.02), rough=0.2, coat=1), 4, (0.10, 0.09, 0.085))
    napkin((-4.0, -1.7, 0), 0.35)
    spoon(steel, (-4.3, -2.2, 0.06), -0.10, 0, 0.95)
    for x, y, t, a in ((4.2, -2.0, 0.3, 0.0), (4.55, -1.55, 1.1, 0.16), (3.7, -2.35, -0.4, 0.0)):
        cracker((x, y, 0.0 + a * 0.45), t, crisp, (a, -a))
    light('AREA', (-5, 5, 6.5), 620, (1.0, 0.93, 0.82), 1.8, (0, 0, 0))
    light('AREA', (5, -3, 6), 120, (0.8, 0.9, 1.0), 4, (0, 0, 0))
    world((0.62, 0.64, 0.66), 0.5)
    ortho(0, 0, 9.6)
    a = to_float(render(1600, 900, 130, exposure=-0.35))
    save(to_image(vignette(a, 0.35, floor=0.2)), 'counter.webp', 78)


def cover():
    table_top(-9, -5, 9, 13, 90)
    r = bowl_model(0.62, 2200)
    m = pasta()
    g = np.random.default_rng(8)
    spots = [('A', -0.30, -0.40, 0.3), ('W', 0.10, -0.46, -0.2), ('E', -0.02, -0.12, 0.12), ('S', -0.38, -0.02, -0.4), ('R', 0.36, -0.20, 0.35), ('O', -0.16, 0.24, 0.0), ('T', 0.20, 0.16, -0.25), ('M', -0.52, 0.26, 0.5), ('K', 0.52, 0.18, -0.5), ('B', 0.06, 0.48, 0.2), ('Z', -0.26, 0.56, -0.3), ('U', 0.36, 0.52, 0.6), ('G', 0.58, -0.10, 0.9), ('N', -0.60, -0.22, 0.2)]
    for c, x, y, t in spots:
        letter(c, m, (x, y, 0.628), (g.normal(0, 0.10), g.normal(0, 0.10), t), size=0.235)
    for i in range(34):  # small stars among the letters
        a, q = g.uniform(0, TAU), r * 0.95 * g.uniform(0, 1) ** 0.5
        x, y = q * math.cos(a), q * math.sin(a)
        if min(math.hypot(x - b, y - d) for _, b, d, _ in spots) < 0.145:
            continue
        pts = [((0.034 if k % 2 else 0.017) * math.cos(k * math.pi / 5 + a), (0.034 if k % 2 else 0.017) * math.sin(k * math.pi / 5 + a)) for k in range(10)]
        extrude(pts, 0.016, m, (x, y, 0.617), bevel=0.004)
    steel = material('steel', (0.80, 0.81, 0.83), rough=0.10, metal=1)
    crisp = material('cracker', (0.82, 0.50, 0.19), rough=0.75)
    mottled(crisp, (0.72, 0.37, 0.11), (0.90, 0.64, 0.30), 4, 0.8)
    spoon(steel, (1.42, -0.55, 0.03), 0.15, 0, 0.85)
    cracker((-1.45, -0.55, 0.0), 0.5, crisp)
    cracker((-1.30, -0.30, 0.10), 0.1, crisp, (0.2, 0.25))
    cup((-2.0, 1.75, 0), 2.4)
    shaker((1.75, 2.1, 0), steel, 7)
    shaker((2.35, 1.9, 0), material('lid', (0.70, 0.03, 0.02), rough=0.2, coat=1), 4, (0.10, 0.09, 0.085))
    napkin((2.05, -0.1, 0), 0.25)
    # The diner behind: red seats and lamps, far out of focus.
    seat, lamp, wall = material('seat', (0.50, 0.015, 0.02), rough=0.3, coat=0.8), material('lamp', (0, 0, 0), glow=9, glow_colour=(1.0, 0.72, 0.36)), material('wall', (0.05, 0.20, 0.19), rough=0.7)
    box(wall, (40, 0.2, 14), (0, 16, 0))
    for x in np.arange(-10, 11, 2.5):
        box(seat, (2.1, 0.8, 3.0), (x, 13.4, -0.3), bevel=0.3)
        primitive('uv_sphere', lamp, (x + 1.2, 12, 3.6), scale=0.42)
    light('AREA', (-3.4, 3.4, 4.4), 330, (1.0, 0.90, 0.76), 1.1, (0, 0, 0.6))
    light('AREA', (3.5, -3, 3), 60, (0.8, 0.9, 1.0), 2.5, (0, 0, 0.6))
    world((0.50, 0.50, 0.52), 0.5)
    camera((0.10, -2.95, 3.05), (0.0, -0.10, 0.50), lens=50, fstop=1.6, focus=(0, -0.2, 0.62))
    a = to_float(render(1920, 1080, 140, exposure=0.0))
    # Steam.
    h, w = a.shape[:2]
    y, x = np.mgrid[0:h, 0:w]
    k = w / 1920
    curl = noise(w, h, 260 * k, 5, 6)
    veil = np.clip(noise(w, h, 210 * k, 4, 9) * 0.5 + 0.1, 0, 1) * np.exp(-(((x - w * 0.5 + curl * 40 * k) / (w * 0.17)) ** 2)) * smooth(h * 0.62, h * 0.20, y) * smooth(-h * 0.15, h * 0.15, y)
    a = a + (1 - a) * (nd.gaussian_filter(veil, 6 * k) * 0.30)[..., None]
    grey = a.mean(2, keepdims=True)
    save(to_image(vignette(np.clip(grey + (a - grey) * 1.15, 0, 1), 0.42, floor=0.35)), 'cover.webp', 85)


{'letters': sheet, 'bowl': bowl, 'counter': counter, 'cover': cover}[WHAT]()
