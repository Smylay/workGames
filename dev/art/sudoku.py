# The art of Sudoku's Ink look: painted with a brush made of bristles, one line for each. See studio.py
# for how to run it.
#   grid    games/sudoku/grid.webp    the brushed lines of the grid, on nothing
#           games/sudoku/ring.webp    the circle painted behind a finished box
#           games/sudoku/seal.webp    a blank vermilion seal
#   page    games/sudoku/page.webp    the sheet it is painted on
#   scroll  games/sudoku/scroll.webp  the landscape behind the page
#   cover   games/sudoku/cover.webp
from studio import *
from mathutils import Matrix

INK = np.array([0.075, 0.075, 0.095])
SEAL = np.array([0.76, 0.13, 0.08])


def spline(pts, n=24):
    p = np.array(pts, float)
    if len(p) < 3:
        return np.linspace(p[0], p[-1], n)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    t = np.linspace(0, 1, n, endpoint=False)[:, None]
    out = [0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3) for a, b, c, d in zip(p, p[1:], p[2:], p[3:])]
    return np.vstack(out + [p[-2:-1]])


def brush(sheet, pts, width, seed=0, dry=0.35, dark=1.0, press=None, wobble=0.04):
    """One stroke. Every bristle leaves its own line, carries its own ink and may run dry towards the end.
    press(t) is how hard the brush is pushed down along the way, which is how wide it spreads."""
    g = np.random.default_rng(seed)
    q = spline(pts)
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]
    n = max(8, int(d[-1] / 0.7))
    t = np.linspace(0, 1, n)
    x, y = np.interp(t * d[-1], d, q[:, 0]), np.interp(t * d[-1], d, q[:, 1])
    tx, ty = np.gradient(x), np.gradient(y)
    k = np.hypot(tx, ty) + 1e-9
    nx, ny = -ty / k, tx / k
    push = press(t) if press else np.minimum(1, (t / 0.035 + 0.25) ** 0.5) * np.minimum(1, ((1 - t) / 0.05 + 0.12) ** 0.6)
    push = push * (1 + wobble * nd.gaussian_filter1d(g.normal(0, 1, n), max(1, n / 30)) * 6)
    nb = max(6, int(width * 1.5))
    u = np.linspace(-1, 1, nb)
    load = nd.gaussian_filter1d(g.uniform(0, 1, nb), 1.2) * 0.8 + 0.2
    scratch = nd.gaussian_filter(g.normal(0, 1, (nb, n)), (0.7, min(60, n / 14)))
    scratch /= scratch.std() + 1e-9
    wet = 1.25 - dry * (0.4 + 1.9 * t[None, :] ** 1.4) * (1.5 - load[:, None]) * 1.5 - 0.25 * np.abs(u[:, None]) ** 3 * dry * 3
    a = np.clip(wet + scratch * 0.42 * dry * 2.2, 0, 1) * dark * (0.86 + 0.14 * load[:, None])
    off = u[:, None] * push[None, :] * width / 2
    px, py = np.rint(x[None, :] + nx[None, :] * off).astype(int), np.rint(y[None, :] + ny[None, :] * off).astype(int)
    h, w = sheet.shape
    ok = (px >= 0) & (px < w) & (py >= 0) & (py < h)
    one = np.zeros_like(sheet)
    np.maximum.at(one, (py[ok], px[ok]), a[ok])
    one = nd.gaussian_filter(one, 0.75)
    sheet[:] = 1 - (1 - sheet) * (1 - np.clip(one * 1.06, 0, 1))
    return sheet


def washi(w, h, seed=0, tint=(0.955, 0.925, 0.855)):
    """Handmade paper: cloudy, with long fibres in it."""
    g = np.random.default_rng(seed)
    a = np.ones((h, w, 3)) * np.array(tint)
    a += (noise(w, h, w / 6, 5, seed) * 0.014 + noise(w, h, 2.2, 3, seed + 1) * 0.010)[..., None] * np.array([1, 1.02, 1.15])
    img = Image.new('L', (w, h), 0)
    d = ImageDraw.Draw(img)
    for _ in range(int(w * h / 5200)):
        x, y, t, r = g.uniform(0, w), g.uniform(0, h), g.uniform(0, TAU), g.uniform(14, 60)
        b = g.normal(0, 0.8)
        pts = [(x + r * s * math.cos(t + b * s), y + r * s * math.sin(t + b * s)) for s in np.linspace(0, 1, 8)]
        d.line(pts, fill=int(g.uniform(40, 150)))
    f = nd.gaussian_filter(np.asarray(img, float) / 255, 0.6)
    g2 = np.where(noise(w, h, w / 9, 3, seed + 3) > 0, 1, -0.8)
    return a + (f * 0.10 * g2)[..., None] * np.array([1.0, 0.98, 0.9])


def lay(paper, ink, colour=INK):
    """Ink soaks in: what is under it shows through by the amount left over."""
    ink = np.clip(ink, 0, 1)[..., None]
    return paper * (1 - ink) + np.array(colour) * ink * (0.9 + 0.1 * paper)


def landscape(w, h, seed=2, sun=(0.70, 0.27, 0.085)):
    """Mountains in mist, a red sun, bamboo in the foreground."""
    k = w / 1600
    paper = washi(w, h, seed)
    y, x = np.mgrid[0:h, 0:w]
    ink = np.zeros((h, w))
    red = np.zeros((h, w))
    sx, sy, sr = sun[0] * w, sun[1] * h, sun[2] * w
    grain = noise(w, h, 26 * k, 5, seed + 9)
    red = smooth(sr + 2.5 * k, sr - 2.5 * k, np.hypot(x - sx, y - sy) + grain * 2 * k) * (0.86 + 0.10 * grain)
    g = np.random.default_rng(seed)
    for i, (base, tall, dark, wide) in enumerate([(0.46, 0.17, 0.16, 330), (0.55, 0.24, 0.25, 260), (0.66, 0.23, 0.42, 220), (0.80, 0.20, 0.66, 200)]):
        line = noise(w, 1, wide * k, 7, seed + 20 + i)[0]
        peak = np.abs(noise(w, 1, wide * 1.6 * k, 3, seed + 40 + i)[0])
        hold = 0.55 + 0.45 * np.cos((np.arange(w) / w * 2 - [1.7, 0.35, 1.9, 0.2][i]) * math.pi)
        ridge = h * (base - tall * (0.10 + 0.34 * peak + 0.13 * line) * (0.35 + hold))
        depth = (y - ridge[None, :]) / h
        streak = noise(w, h, 90 * k, 4, seed + 60 + i)
        folds = np.repeat(noise(w, h // 5 + 1, 7 * k, 5, seed + 70 + i), 5, 0)[:h]
        fade = np.exp(-np.maximum(depth, 0) / np.clip(0.085 + 0.012 * streak + 0.022 * i, 0.03, 0.3))
        a = np.clip(dark * fade * (1 + 0.13 * streak + 0.30 * np.maximum(folds, -1.5) * smooth(0, 0.03, depth)), 0, 1) * (depth > 0)
        a = nd.gaussian_filter(a, 1.2 * k)
        edge = np.exp(-(np.maximum(depth, 0) * h / (3.5 * k)) ** 2) * (depth > -0.001) * dark * 0.55 * np.clip(0.7 + 0.5 * streak, 0, 1)
        a = np.clip(a + nd.gaussian_filter(edge, 0.7 * k), 0, 1)
        ink = np.where(depth > 0, ink * smooth(0, 0.16, depth) * 0.0 + ink * (1 - np.clip(depth / 0.02, 0, 1)), ink)
        ink = 1 - (1 - ink) * (1 - a)
        red *= 1 - np.clip(depth / 0.004, 0, 1)
    # Still water, and a boat's reflection of nothing in particular.
    for i in range(16):
        yy = h * (0.86 + 0.13 * (i / 16) ** 1.3)
        x0 = g.uniform(0.2, 0.8) * w
        L = g.uniform(0.08, 0.3) * w
        brush(ink, [(x0 - L / 2, yy), (x0, yy + g.normal(0, 2) * k), (x0 + L / 2, yy)], 3.5 * k, seed + 100 + i, 0.9, 0.35, press=lambda t: np.sin(math.pi * t) ** 0.7)
    # Geese.
    for i, (bx, by, s) in enumerate([(0.44, 0.17, 1.0), (0.475, 0.145, 0.85), (0.505, 0.175, 0.8), (0.41, 0.135, 0.7), (0.535, 0.13, 0.65)]):
        X, Y, s = bx * w, by * h, 17 * s * k
        brush(ink, [(X - s, Y - s * 0.45), (X - s * 0.4, Y - s * 0.55), (X, Y)], 3.2 * k, i, 0.2, 0.85, press=lambda t: 0.2 + t)
        brush(ink, [(X, Y), (X + s * 0.45, Y - s * 0.6), (X + s, Y - s * 0.35)], 3.2 * k, i + 9, 0.2, 0.85, press=lambda t: 1.2 - t)
    # Bamboo at both sides.
    def cane(x0, lean, width, dark, s):
        yb, step = h * 1.02, h * 0.175
        j = 0
        while yb > -h * 0.1:
            top = yb - step * (1 + 0.1 * math.sin(j + s))
            xa, xb = x0 + lean * (h - yb) / h, x0 + lean * (h - top) / h
            brush(ink, [(xa, yb - 4 * k), ((xa + xb) / 2 + 1.5 * k, (yb + top) / 2), (xb, top + 4 * k)], width, s * 10 + j, 0.5, dark, press=lambda t: 0.80 + 0.35 * np.abs(2 * t - 1) ** 5)
            brush(ink, [(xb - width * 0.62, top + 1 * k), (xb, top + 3 * k), (xb + width * 0.62, top)], 4.5 * k, s * 10 + j + 5, 0.1, min(1, dark * 1.3))
            yb = top
            j += 1
    def leaves(X, Y, n, size, dark, s, turn):
        r = np.random.default_rng(s)
        for i in range(n):
            a = turn + (i - (n - 1) / 2) * 0.42 + r.normal(0, 0.1)
            L = size * r.uniform(0.75, 1.15)
            ex, ey = X + math.sin(a) * L, Y + math.cos(a) * L
            bx, by = X + math.sin(a) * L * 0.5 + r.normal(0, 4) * k, Y + math.cos(a) * L * 0.5 - L * 0.04
            brush(ink, [(X, Y), (bx, by), (ex, ey)], size * 0.15, s * 31 + i, 0.35, dark, press=lambda t: np.clip(np.sin(math.pi * np.clip(t * 0.94 + 0.06, 0, 1) ** 0.72) * 1.15, 0.03, 1))
    cane(w * 0.055, w * 0.030, 27 * k, 0.80, 1)
    cane(w * 0.125, w * -0.012, 17 * k, 0.42, 2)
    cane(w * 0.955, w * -0.022, 23 * k, 0.72, 3)
    for X, Y, n, size, dark, s, turn in [(0.085, 0.13, 5, 150, 0.95, 1, 0.5), (0.115, 0.30, 4, 130, 0.9, 2, 0.75), (0.06, 0.40, 4, 120, 0.6, 3, -0.5), (0.10, 0.56, 4, 130, 0.85, 4, 0.6), (0.14, 0.12, 4, 110, 0.4, 5, 0.9), (0.935, 0.10, 5, 140, 0.9, 6, -0.6), (0.93, 0.33, 4, 125, 0.85, 7, -0.8), (0.95, 0.22, 4, 110, 0.5, 8, 0.4), (0.925, 0.60, 4, 110, 0.75, 9, -0.5), (0.03, 0.72, 4, 110, 0.55, 10, 0.7)]:
        leaves(X * w, Y * h, n, size * k, dark, s, turn)
    out = lay(paper, red, SEAL)
    return lay(out, ink)


def grid_ink(n, over=0.045):
    """The lines of the grid, with the brush running a little past the edge. Black on nothing."""
    ink = np.zeros((n, n))
    m = over / (1 + 2 * over) * n
    s = n - 2 * m
    g = np.random.default_rng(6)
    for i in range(10):
        if i % 3 == 0:
            continue
        p = m + s * i / 9
        j = lambda: g.normal(0, 0.0007) * n
        brush(ink, [(m + j(), p + j()), (n / 2, p + j()), (n - m + j(), p + j())], n * 0.0032, 100 + i, 0.30, 0.66)
        brush(ink, [(p + j(), m + j()), (p + j(), n / 2), (p + j(), n - m + j())], n * 0.0032, 200 + i, 0.30, 0.66)
    for i in range(0, 10, 3):
        p = m + s * i / 9
        a, b = (g.uniform(0.25, 0.95) * m for _ in range(2))
        j = lambda: g.normal(0, 0.0012) * n
        wide = n * (0.0125 if i % 9 == 0 else 0.0095)
        flip = 1 if i % 2 else -1
        brush(ink, [(m - a, p + j()), (n * 0.35, p + j()), (n * 0.7, p + j()), (n - m + b, p + j())][::flip], wide, 300 + i, 0.32, 0.97)
        a, b = (g.uniform(0.25, 0.95) * m for _ in range(2))
        brush(ink, [(p + j(), m - a), (p + j(), n * 0.35), (p + j(), n * 0.7), (p + j(), n - m + b)], wide, 400 + i, 0.32, 0.97)
    return ink


def ensho(n, seed=3, dry=0.75):
    """A circle in one breath."""
    ink = np.zeros((n, n))
    a = np.linspace(2.2, 2.2 + TAU * 0.965, 22)
    r = n * (0.395 + 0.012 * np.sin(a * 2 + 1))
    return brush(ink, np.c_[n / 2 + r * np.cos(a), n / 2 + r * np.sin(a)], n * 0.105, seed, dry, 0.95, press=lambda t: np.clip(0.55 + 0.6 * np.sin(math.pi * (0.12 + t * 0.8)), 0, 1.2) * np.minimum(1, ((1 - t) / 0.06 + 0.2) ** 0.7))


def seal_face(n, seed=1):
    """A carved stone's print: a full square, worn at the edges, with a thin border cut out of it."""
    y, x = np.mgrid[0:n, 0:n] / n * 2 - 1
    r = 0.24
    q = np.hypot(np.maximum(np.abs(x) - 0.88 + r, 0), np.maximum(np.abs(y) - 0.88 + r, 0)) - r
    rough = noise(n, n, n / 14, 5, seed)
    a = smooth(0.02, -0.02, q + rough * 0.020)
    a *= 1 - smooth(0.030, 0.012, np.abs(q + 0.135 + rough * 0.008)) * 0.92
    a *= 1 - smooth(1.7, 2.4, noise(n, n, n / 40, 3, seed + 1)) * 0.75
    return a * (0.90 + 0.08 * rough)


def cut_out(ink, colour, name, size, quality=80):
    a = np.dstack([np.ones_like(ink)[..., None] * np.array(colour), np.clip(ink, 0, 1)[..., None]])
    save(to_image(a).resize((size, size), Image.LANCZOS), name, quality)


def grid():
    cut_out(grid_ink(2400), INK, 'grid.webp', 1200)
    cut_out(ensho(900), SEAL, 'ring.webp', 300)
    cut_out(seal_face(600), SEAL, 'seal.webp', 200)


def page():
    """The sheet the grid is painted on, with a torn edge and its shadow. The sheet is the inner 90%."""
    n = 1200
    y, x = np.mgrid[0:n, 0:n]
    edge = n * 0.45 - np.maximum(np.abs(x - n / 2), np.abs(y - n / 2)) + noise(n, n, 26, 6, 4) * 1.6
    sheet = smooth(-1.2, 1.2, edge)
    shade = nd.gaussian_filter(np.roll(sheet, 14, 0), 16) * 0.42 + nd.gaussian_filter(np.roll(sheet, 3, 0), 3) * 0.25
    paper = washi(n, n, 21, (0.972, 0.945, 0.880)) + (smooth(9, 0, edge) * 0.05)[..., None]
    a = sheet + (1 - sheet) * np.clip(shade, 0, 1)
    c = (paper * sheet[..., None] + np.array([0.12, 0.09, 0.07]) * (a - sheet)[..., None]) / np.maximum(a, 1e-6)[..., None]
    save(to_image(np.dstack([c, a])), 'page.webp', 78)


def scroll():
    save(to_image(landscape(1600, 900)), 'scroll.webp', 80)


def sheet_of_cover(n):
    """The page on the cover: the grid, half filled in, and a seal."""
    face = font_in(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../games/sudoku/ink.css'))
    paper = washi(n, n, 12)
    m = n * 0.115
    s = n - 2 * m
    lines = grid_ink(int(s * 1.09))
    o = int(m - s * 0.045)
    ink, red = np.zeros((n, n)), np.zeros((n, n))
    ink[o:o + len(lines), o:o + len(lines)] = lines
    a = Image.new('L', (n, n), 0)
    b = Image.new('L', (n, n), 0)
    f = ImageFont.truetype(face, int(s / 9 * 0.86))
    solved = '534678912672195348198342567859761423426853791713924856961537284287419635345286179'
    shown = '110010000100111000011000010100010001100101001100010001010000110000111001000010011'
    mine = {31, 40, 49, 32, 41, 50, 39, 48, 30}
    for i, v in enumerate(solved):
        x, y = m + s * (i % 9 + 0.5) / 9, m + s * (i // 9 + 0.5) / 9
        if i in mine:
            ImageDraw.Draw(b).text((x, y), v, font=f, fill=255, anchor='mm')
        elif shown[i] == '1':
            ImageDraw.Draw(a).text((x, y), v, font=f, fill=255, anchor='mm')
    g = 0.88 + 0.10 * noise(n, n, 9, 4, 3)
    ink = np.maximum(ink, np.asarray(a, float) / 255 * g)
    blue = np.asarray(b, float) / 255 * g
    c = int(s / 3 * 1.02)
    ring = np.asarray(Image.fromarray((np.clip(ensho(900), 0, 1) * 255).astype('uint8')).resize((c, c), Image.LANCZOS), float) / 255
    q = (n - c) // 2
    red[q:q + c, q:q + c] = np.maximum(red[q:q + c, q:q + c], ring * 0.95)
    out = lay(paper, red, SEAL)
    out = lay(out, ink)
    return lay(out, blue, (0.10, 0.16, 0.42)), np.maximum(ink, blue)


def cover():
    n = 1800 if QUALITY > 0.3 else 1000
    page, wet = sheet_of_cover(n)
    m = material('page', (1, 1, 1), rough=0.85)
    painted(m, as_image(page ** 2.2, 'page'), box=(-3.6, -3.6, 3.6, 3.6))
    # The sheet, not quite flat.
    k = 60
    g = noise(k, k, 22, 3, 5)
    v = [((i / (k - 1) - 0.5) * 7.2, (j / (k - 1) - 0.5) * 7.2, 0.15 + 0.03 * np.clip(g[j, i], -2, 2) + 0.10 * (abs(i / (k - 1) - 0.5) * 2) ** 6 * (j / (k - 1))) for j in range(k) for i in range(k)]
    mesh('page', v, [(j * k + i, j * k + i + 1, (j + 1) * k + i + 1, (j + 1) * k + i) for j in range(k - 1) for i in range(k - 1)], m)
    # Under it, the ink landscape on a dark felt.
    land = material('land', (1, 1, 1), rough=0.9)
    painted(land, as_image(landscape(1600, 900, 2, (0.86, 0.30, 0.06)) ** 2.2, 'land'), box=(-11, -5.2, 11, 7.2))
    mesh('land', [(-11, -5.2, -0.01), (11, -5.2, -0.01), (11, 7.2, -0.01), (-11, 7.2, -0.01)], [(0, 1, 2, 3)], land, False)
    # Brush.
    cane = material('cane', (0.30, 0.13, 0.045), rough=0.32, coat=0.5)
    mottled(cane, (0.20, 0.075, 0.025), (0.46, 0.24, 0.09), 2.0, 0.4, stretch=(6, 6, 0.6))
    horn, hair, black = material('horn', (0.02, 0.015, 0.015), rough=0.25, coat=0.6), material('hair', (0.42, 0.30, 0.18), rough=0.7), material('wetink', (0.008, 0.008, 0.012), rough=0.08, coat=1)
    lay_down = Matrix.Translation((3.05, 0.6, 0.42)) @ Matrix.Rotation(-0.42, 4, 'Z') @ Matrix.Rotation(math.pi / 2, 4, 'X')
    for o in (lathe([(0, 5.6), (0.10, 5.58), (0.13, 5.45), (0.15, 1.5), (0.17, 1.2), (0, 1.2)], cane, 40), lathe([(0.17, 1.25), (0.215, 1.0), (0.235, 0.78), (0, 0.78)], horn, 40), lathe([(0.215, 0.8), (0.255, 0.45), (0.22, 0.0), (0.13, -0.45), (0.0, -0.95)], hair, 40), lathe([(0.226, 0.02), (0.14, -0.45), (0.05, -0.85), (0.0, -1.0)], black, 40)):
        o.matrix_world = lay_down
    tube([(0, 0, 5.55), (0.05, 0.08, 5.95), (0.0, 0.0, 6.15), (-0.05, -0.05, 5.95), (0, 0, 5.55)], 0.02, material('cord', (0.6, 0.05, 0.03)), closed=False).matrix_world = lay_down
    # Ink stone with a pool of ink.
    stone = material('stone', (0.035, 0.037, 0.045), rough=0.55)
    bumpy(stone, 18, 0.25, 0.02)
    lathe([(0, 0.0), (1.25, 0.0), (1.32, 0.08), (1.32, 0.40), (1.24, 0.47), (1.10, 0.47), (1.03, 0.38), (0.98, 0.20), (0, 0.17)], stone, 96, (5.15, 1.9, 0))
    lathe([(0, 0.275), (1.0, 0.275)], black, 96, (5.15, 1.9, 0))
    # Seal, and its box of paste.
    jade = material('jade', (0.55, 0.72, 0.55), rough=0.18, sss=0.3, coat=0.7)
    mottled(jade, (0.38, 0.60, 0.42), (0.80, 0.86, 0.72), 1.4, 1.5)
    box(jade, (0.86, 0.86, 1.9), (-4.75, -0.6, 0.43), (0, math.pi / 2, 0.5), bevel=0.06)
    paste = material('paste', (0.72, 0.05, 0.02), rough=0.5)
    end = Matrix.Translation((-4.75, -0.6, 0.43)) @ Matrix.Rotation(0.5, 4, 'Z')
    o = box(paste, (0.03, 0.80, 0.80), bevel=0.01)
    o.matrix_world = end @ Matrix.Translation((0.955, 0, 0))
    glaze = material('glaze', (0.88, 0.90, 0.90), rough=0.12, coat=1)
    lathe([(0, 0.0), (0.86, 0.0), (1.0, 0.12), (1.04, 0.40), (0.97, 0.44), (0.92, 0.36), (0, 0.30)], glaze, 96, (-5.2, 1.75, 0))
    lathe([(0, 0.42), (0.55, 0.40), (0.86, 0.33), (0.92, 0.30)], bumpy(paste, 7, 0.6, 0.08), 96, (-5.2, 1.75, 0))
    light('AREA', (-6, 6, 7), 1500, (1.0, 0.93, 0.82), 2.2, (0, 0, 0))
    light('AREA', (7, 2, 6), 160, (0.75, 0.86, 1.0), 4, (0, 0, 0))
    world((0.35, 0.34, 0.33), 0.55)
    camera((0.0, -8.0, 8.8), (0.0, -0.45, 0), lens=43, fstop=5.6, focus=(0, -0.3, 0))
    a = to_float(render(1920, 1080, 130, exposure=0.55, look='AgX - Medium High Contrast'))
    grey = a.mean(2, keepdims=True)
    a = np.clip(grey + (a - grey) * 1.2, 0, 1)
    save(to_image(vignette(a, 0.45, floor=0.35)), 'cover.webp', 85)


{'grid': grid, 'page': page, 'scroll': scroll, 'cover': cover}[WHAT]()
