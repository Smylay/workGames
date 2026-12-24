# The art of Space Rocks' Tin Toys look: a wind-up rocket, a tin saucer, printed tin rocks and the board
# they play on. See studio.py for how to run it.
#   toys   games/space-rocks/rocket.webp, key.webp, saucer.webp
#   print  games/space-rocks/rocks.webp   VARIANTS rocks in a row, printed but not lit: the game adds the light
#          games/space-rocks/space.webp   the backdrop, printed in four inks
#   cover  games/space-rocks/cover.webp
from studio import *
from mathutils import Matrix

RED, YELLOW, BLUE, CREAM, NAVY, TEAL = (0.70, 0.030, 0.020), (0.90, 0.48, 0.035), (0.030, 0.17, 0.46), (0.86, 0.76, 0.54), (0.012, 0.022, 0.085), (0.020, 0.34, 0.36)
VARIANTS = [((226, 104, 44), (255, 172, 84), (128, 40, 26)), ((64, 150, 146), (146, 214, 190), (18, 66, 84)), ((222, 168, 48), (255, 224, 130), (134, 78, 20)), ((168, 108, 156), (226, 178, 208), (78, 36, 88)), ((178, 186, 190), (232, 236, 230), (70, 82, 102))]


def star(cx, cy, r, points=5, inner=0.42, turn=-math.pi / 2):
    return [(cx + (r if i % 2 == 0 else r * inner) * math.cos(turn + i * math.pi / points), cy + (r if i % 2 == 0 else r * inner) * math.sin(turn + i * math.pi / points)) for i in range(points * 2)]


def srgb(c):
    return tuple(int(255 * v ** (1 / 2.2)) for v in c)


def worn(a, seed=3, amount=1.0):
    """Printed tin that has been played with: fine scratches and a little silver at the worst of them."""
    h, w = a.shape[:2]
    g = np.random.default_rng(seed)
    img = Image.new('L', (w, h), 0)
    d = ImageDraw.Draw(img)
    for _ in range(int(60 * amount)):
        x, y, t, r = g.uniform(0, w), g.uniform(0, h), g.normal(0.4, 0.7), abs(g.normal(0, w * 0.04))
        d.line([(x, y), (x + r * math.cos(t), y + r * math.sin(t))], fill=int(g.uniform(40, 170)))
    s = nd.gaussian_filter(np.asarray(img, float) / 255, 0.4)[..., None] * 0.5
    grime = noise(w, h, w / 8, 5, seed)[..., None]
    return np.clip(a[..., :3] * (1 + 0.035 * grime) * (1 - s) + np.array([0.78, 0.78, 0.76]) * s, 0, 1)


# ------------------------------------------------------------------ the rocket
def body_print(n=1400):
    """What is printed on the rocket, nose to the right: x from -1.05 to 1.05, y from -0.35 to 0.35."""
    k = n / 2.1
    img = Image.new('RGB', (n, int(k * 0.7)), srgb(CREAM))
    d = ImageDraw.Draw(img)
    X, Y = lambda x: (x + 1.05) * k, lambda y: (0.35 - y) * k
    rect = lambda x0, y0, x1, y1, c: d.rectangle((X(x0), Y(y1), X(x1), Y(y0)), fill=srgb(c))
    rect(0.52, -1, 1.1, 1, RED)
    rect(0.475, -1, 0.52, 1, YELLOW)
    rect(-1.1, -1, -0.62, 1, RED)
    rect(-0.62, -1, -0.58, 1, YELLOW)
    rect(-0.26, -1, -0.22, 1, BLUE)
    rect(-0.58, -1, -0.26, 1, CREAM)
    # A chequered belt.
    c = 0.056
    for i in range(3):
        for j in range(-7, 8):
            if (i + j) % 2 == 0:
                rect(-0.505 + i * c, j * c - c / 2, -0.505 + (i + 1) * c, j * c + c / 2, NAVY)
    # Portholes, each with somebody at it.
    for i, x in enumerate((-0.05, 0.155, 0.36)):
        for r, col in ((0.092, NAVY), (0.080, YELLOW), (0.064, (0.12, 0.42, 0.62))):
            d.ellipse((X(x - r), Y(r), X(x + r), Y(-r)), fill=srgb(col))
        d.pieslice((X(x - 0.064), Y(0.064), X(x + 0.064), Y(-0.064)), 200, 250, fill=(210, 238, 244))
        r = 0.034
        d.ellipse((X(x - r), Y(r - 0.012), X(x + r), Y(-r - 0.012)), fill=(244, 190, 150))
        d.pieslice((X(x - r * 1.12), Y(r * 1.12 - 0.010), X(x + r * 1.12), Y(-r * 1.12 - 0.010)), 180, 360, fill=srgb((RED, BLUE, TEAL)[i]))
    for y in (-0.21, 0.21):
        for x in np.arange(-0.10, 0.45, 0.103):
            d.polygon([(X(a), Y(b)) for a, b in star(x, y, 0.036)], fill=srgb(RED if y > 0 else BLUE))
    # Rows of rivets.
    for x in (0.55, 0.80, -0.20, -0.65):
        for y in np.arange(-0.30, 0.31, 0.055):
            d.ellipse((X(x - 0.008), Y(y + 0.008), X(x + 0.008), Y(y - 0.008)), fill=(120, 92, 60))
            d.ellipse((X(x - 0.006), Y(y + 0.009), X(x + 0.003), Y(y + 0.001)), fill=(252, 240, 206))
    return worn(to_float(img), 4, 1.4) ** 2.2


def rocket():
    """Lying along +x, seen from above (+z). 2.1 long."""
    m = material('print', (1, 1, 1), rough=0.22, coat=0.8, metal=0.0)
    painted(m, as_image(body_print(1400 if QUALITY >= 0.3 else 800), 'print'), box=(-1.05, -0.35, 1.05, 0.35))
    prof = [(1.05, 0.0), (1.035, 0.035), (0.98, 0.075), (0.88, 0.128), (0.74, 0.185), (0.56, 0.240), (0.34, 0.278), (0.10, 0.292), (-0.16, 0.285), (-0.40, 0.258), (-0.62, 0.215), (-0.78, 0.175)]
    z = [p[0] for p in prof][::-1]
    fine = np.linspace(-0.78, 1.05, 90)
    r = np.interp(fine, z, [p[1] for p in prof][::-1])
    r = nd.gaussian_filter1d(r, 2)
    r[-1] = 0
    n = 72
    v = [(x, q * math.cos(TAU * i / n), q * math.sin(TAU * i / n)) for x, q in zip(fine, r) for i in range(n)]
    f = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(len(fine) - 1) for i in range(n)]
    parts = [mesh('body', v, [t[::-1] for t in f], m)]
    tin, brass = material('tin', (0.72, 0.73, 0.74), rough=0.22, metal=1), material('brass', (0.92, 0.60, 0.20), rough=0.22, metal=1)
    # The seam round the middle, where the two halves are crimped together.
    for s in (-1, 1):
        parts.append(tube([(x, s * (q + 0.004), 0) for x, q in zip(fine[2:-2:3], r[2:-2:3])], 0.012, tin))
    exhaust = lathe([(0, 0.0), (0.15, 0.0), (0.175, -0.03), (0.13, -0.09), (0.175, -0.22), (0.16, -0.22), (0.11, -0.10), (0, -0.10)], brass, 48)
    exhaust.matrix_world = Matrix.Translation((-0.77, 0, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
    parts.append(exhaust)
    tip = lathe([(0.030, -0.03), (0.034, 0.0), (0.022, 0.04), (0.010, 0.10), (0.022, 0.12), (0.022, 0.145), (0, 0.155)], brass, 32)
    tip.matrix_world = Matrix.Translation((1.02, 0, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
    parts.append(tip)
    # Fins: two flat, one standing up on the back.
    blue, yellow = material('fin', BLUE, rough=0.2, coat=0.8), material('edge', YELLOW, rough=0.2, coat=0.8)
    shape = [(-0.28, 0.20), (-0.52, 0.42), (-0.86, 0.66), (-1.02, 0.66), (-0.94, 0.40), (-0.80, 0.14)]
    inner = [(-0.36, 0.20), (-0.56, 0.37), (-0.86, 0.57), (-0.93, 0.575), (-0.87, 0.38), (-0.76, 0.16)]
    for a in (0, math.pi, -math.pi / 2):
        for pts, mat, t, up in ((shape, yellow, 0.035, 0), (inner, blue, 0.055, 0)):
            o = extrude(pts, t, mat, bevel=0.008)
            o.matrix_world = Matrix.Rotation(a, 4, 'X') @ Matrix.Translation((0, 0, -t / 2))
            parts.append(o)
    # Wheels, as on every one of these.
    rubber, hub = material('rubber', (0.02, 0.02, 0.022), rough=0.6), material('hub', RED, rough=0.25, coat=0.6)
    for x in (0.30, -0.42):
        for s in (-1, 1):
            for mat, prof2 in ((rubber, [(0, -0.05), (0.105, -0.05), (0.125, -0.03), (0.125, 0.03), (0.105, 0.05), (0, 0.05)]), (hub, [(0, 0.056), (0.055, 0.052), (0.065, 0.040)])):
                o = lathe(prof2, mat, 40)
                o.matrix_world = Matrix.Translation((x, s * (0.335 if x > 0 else 0.33), -0.23)) @ Matrix.Rotation(-s * math.pi / 2, 4, 'X')
                parts.append(o)
    return parts


def key(up=0.29):
    """The key on the rocket's back: a post and two wings."""
    brass = material('keybrass', (0.95, 0.62, 0.20), rough=0.18, metal=1)
    parts = [lathe([(0, 0), (0.035, 0), (0.035, 0.20), (0.05, 0.21), (0.05, 0.25), (0, 0.26)], brass, 32, (0, 0, up - 0.02))]
    for s in (-1, 1):
        ring = [(s * (0.135 + 0.098 * math.cos(t)), 0, up + 0.27 + 0.078 * math.sin(t)) for t in np.linspace(0, TAU, 20, endpoint=False)]
        parts.append(tube(ring, 0.034, brass, closed=True))
    return parts


def saucer(tilt=0.0):
    """A tin flying saucer about 2 across, with a clear dome and a driver."""
    n = 1200 if QUALITY >= 0.3 else 700
    img = Image.new('RGB', (n, n), srgb(TEAL))
    d = ImageDraw.Draw(img)
    c = n / 2
    for r, col in ((1.0, RED), (0.93, CREAM), (0.90, TEAL), (0.60, YELLOW), (0.57, RED), (0.42, CREAM)):
        d.ellipse((c - r * c, c - r * c, c + r * c, c + r * c), fill=srgb(col))
    for i in range(12):
        a = i / 12 * TAU
        x, y = c + 0.755 * c * math.cos(a), c + 0.755 * c * math.sin(a)
        for r, col in ((0.088, NAVY), (0.074, YELLOW), (0.052, (0.95, 0.86, 0.50))):
            d.ellipse((x - r * c, y - r * c, x + r * c, y + r * c), fill=srgb(col))
        b = a + TAU / 24
        x, y = c + 0.755 * c * math.cos(b), c + 0.755 * c * math.sin(b)
        d.polygon(star(x, y, 0.055 * c, turn=b), fill=srgb(CREAM))
    for i in range(48):
        a = i / 48 * TAU
        x, y = c + 0.965 * c * math.cos(a), c + 0.965 * c * math.sin(a)
        d.ellipse((x - 3, y - 3, x + 3, y + 3), fill=(250, 214, 150))
    m = material('disc', (1, 1, 1), rough=0.22, coat=0.8)
    painted(m, as_image(worn(to_float(img), 8, 1.4) ** 2.2, 'disc'), box=(-1, -1, 1, 1))
    tin = material('tin', (0.72, 0.73, 0.74), rough=0.22, metal=1)
    parts = [lathe([(0.0, 0.30), (0.40, 0.27), (0.60, 0.20), (0.82, 0.08), (0.97, 0.0), (1.0, -0.02)], m, 120), lathe([(1.0, -0.02), (1.02, -0.035), (1.0, -0.05)], tin, 120), lathe([(1.0, -0.05), (0.7, -0.17), (0.35, -0.22), (0, -0.22)], material('under', RED, rough=0.25, coat=0.6), 96)]
    glass = material('dome', (0.75, 0.95, 0.97), rough=0.03, coat=1, alpha=0.16)
    parts.append(lathe([(0.36 * math.cos(t), 0.27 + 0.40 * math.sin(t)) for t in np.linspace(0, math.pi / 2, 20)], glass, 72))
    parts.append(lathe([(0.36, 0.26), (0.39, 0.27), (0.39, 0.30), (0.36, 0.31)], tin, 72))
    skin, eye = material('alien', (0.18, 0.55, 0.12), rough=0.4, coat=0.4), material('eye', (0.01, 0.01, 0.012), rough=0.1, coat=1)
    head = primitive('uv_sphere', skin, (0, 0, 0.42), scale=(0.17, 0.15, 0.17), segments=32, ring_count=16)
    parts.append(head)
    for s in (-1, 1):
        parts.append(primitive('uv_sphere', eye, (s * 0.068, -0.125, 0.44), scale=(0.040, 0.03, 0.055), segments=16, ring_count=8))
        parts.append(tube([(s * 0.05, 0, 0.57), (s * 0.08, 0, 0.62)], 0.012, skin))
        parts.append(primitive('uv_sphere', material('knob', RED, rough=0.3), (s * 0.08, 0, 0.625), scale=0.022, segments=12, ring_count=8))
    if tilt:
        for p in parts:
            p.matrix_world = Matrix.Rotation(tilt, 4, 'X') @ p.matrix_basis
    return parts


def toy_light(k=1.0):
    light('AREA', (-3, 3.4, 4.5), 330 * k, (1.0, 0.95, 0.86), 1.1, (0, 0, 0))
    light('AREA', (3, -2, 4), 80 * k, (0.7, 0.85, 1.0), 2.5, (0, 0, 0))
    world((0.55, 0.56, 0.60), 0.6)


def toys():
    clear()
    rocket()
    toy_light()
    ortho(0, 0, 2.4)
    img = render(480, 480, 220, transparent=True, exposure=0.25)
    h = img.size[1]
    save(img.crop((0, h // 5, img.size[0], h - h // 5)), 'rocket.webp', 90)
    clear()
    key(0)
    toy_light()
    ortho(0, 0, 0.6)
    img = render(128, 128, 220, transparent=True, exposure=0.25)
    save(img, 'key.webp', 90)
    clear()
    saucer(-0.82 + math.pi / 2 - 0.9)
    toy_light()
    ortho(0, 0.12, 2.2)
    img = render(400, 400, 260, transparent=True, exposure=0.25)
    save(img, 'saucer.webp', 90)


# ------------------------------------------------------------------ printed things
def rock_print(n, seed, inks):
    """One rock from above: colour and cover. The craters and their shading are printed on it."""
    base, light_, dark = (np.array(c, float) / 255 for c in inks)
    g = np.random.default_rng(seed)
    y, x = np.mgrid[0:n, 0:n] / n * 2 - 1
    a, r = np.arctan2(y, x), np.hypot(x, y)
    edge = 0.885 + sum(g.normal(0, 0.030 / (1 + 0.25 * k)) * np.cos(a * k + g.uniform(0, TAU)) for k in range(2, 9))
    px = 2 / n
    c = np.ones((n, n, 3)) * base
    # Halftone: dots of the light ink on one side and of the dark one on the other.
    pitch = 0.040
    u, v = (x + y) / pitch / 1.414, (x - y) / pitch / 1.414
    dot = np.hypot(u % 1 - 0.5, v % 1 - 0.5)
    lean = (x * math.cos(seed) + y * math.sin(seed)) / edge
    c = np.where((dot < 0.52 * np.clip(lean, 0, 1) ** 0.8)[..., None], light_, c)
    c = np.where((dot < 0.55 * np.clip(-lean - 0.1, 0, 1) ** 0.8)[..., None], base * 0.45 + dark * 0.55, c)
    spots = []
    for want in (0.27, 0.21, 0.17, 0.13, 0.11, 0.09, 0.08, 0.07, 0.07, 0.06, 0.05, 0.05):
        for _ in range(200):
            q, t = g.uniform(0, 0.80) , g.uniform(0, TAU)
            X, Y = q * math.cos(t), q * math.sin(t)
            if q + want < 0.83 and all(math.hypot(X - b, Y - d) > want + e + 0.035 for b, d, e in spots):
                spots.append((X, Y, want))
                break
    for X, Y, R in spots:
        d = np.hypot(x - X, y - Y)
        inside = smooth(R + px, R - px, d)[..., None]
        c = c * (1 - inside) + dark * inside
        ring = smooth(R * 0.90 + px, R * 0.90 - px, d)[..., None]
        c = c * (1 - ring) + light_ * ring
        floor = smooth(R * 0.76 + px, R * 0.76 - px, np.hypot(x - X - R * 0.07, y - Y - R * 0.07))[..., None]
        c = c * (1 - floor) + (base * 0.62 + dark * 0.38) * floor
        low = (smooth(R * 0.62 + px, R * 0.62 - px, np.hypot(x - X - R * 0.18, y - Y - R * 0.18)) * smooth(R * 0.76 + px, R * 0.76 - px, d))[..., None]
        c = c * (1 - low) + (base * 0.9 + light_ * 0.1) * low
    # The rolled edge, bright tin where the paint has gone from it.
    line = np.exp(-(((edge - r - 0.055) / 0.010) ** 2))[..., None]
    c = c * (1 - 0.75 * line) + dark * 0.75 * line
    bare = np.clip(noise(n, n, n / 12, 5, seed) - 0.7, 0, 1)[..., None] * smooth(0.055, 0.02, edge - r)[..., None]
    c = c * (1 - bare) + np.array([0.80, 0.80, 0.78]) * bare
    c = worn(np.clip(c, 0, 1), seed, 1.3)
    return np.dstack([c, smooth(-px, px, edge - r)])


def space(w=1600, h=900, seed=6, strong=0.30):
    """The board: night printed in navy, teal, orange and yellow, with the dots showing."""
    k = w / 1600
    big = 2
    g = np.random.default_rng(seed)
    y, x = np.mgrid[0:h * big, 0:w * big] / big / k
    glow = np.exp(-(((x - 1130) / 620) ** 2 + ((y - 300) / 420) ** 2)) + 0.55 * np.exp(-(((x - 260) / 460) ** 2 + ((y - 760) / 300) ** 2))
    navy, blue, teal = np.array([14, 20, 52]) / 255, np.array([28, 44, 100]) / 255, np.array([32, 92, 118]) / 255
    pitch = 9.0
    u, v = (x + y) / pitch / 1.414, (x - y) / pitch / 1.414
    dot = np.hypot(u % 1 - 0.5, v % 1 - 0.5)
    cloud = noise(w * big, h * big, 420 * k * big, 4, seed)
    a = np.ones((h * big, w * big, 3)) * navy
    a = np.where((dot < 0.78 * np.clip(glow * 1.1 + cloud * 0.10, 0, 1) ** 0.7)[..., None], blue, a)
    a = np.where((dot < 0.55 * np.clip(glow * 1.25 - 0.42 + cloud * 0.12, 0, 1) ** 0.8)[..., None], teal * 0.72, a)
    img = Image.fromarray((a * 255).astype('uint8'))
    d = ImageDraw.Draw(img)
    s = k * big
    P = lambda *p: tuple(q * s for q in p)
    ink = {'orange': (204, 96, 52), 'cream': (226, 206, 160), 'yellow': (218, 164, 64), 'red': (160, 46, 44), 'teal': (62, 138, 140), 'line': (20, 26, 60), 'plum': (92, 50, 98)}

    def planet(cx, cy, r, base, shade, bands=(), ring=None):
        if ring:
            for q, c in ((2.05, ink['line']), (2.0, ring), (1.72, ink['line']), (1.67, ink['cream']), (1.5, ink['line'])):
                d.arc(P(cx - r * q, cy - r * q * 0.32, cx + r * q, cy + r * q * 0.32), 175, 365, fill=c, width=int(r * 0.17 * s) if c != ink['line'] else int(3 * s))
        d.ellipse(P(cx - r - 3, cy - r - 3, cx + r + 3, cy + r + 3), fill=ink['line'])
        layer = Image.new('RGB', img.size, base)
        e = ImageDraw.Draw(layer)
        for by, bh, c in bands:
            e.ellipse(P(cx - r * 1.3, cy + by * r - bh * r, cx + r * 1.3, cy + by * r + bh * r), fill=c)
        mask = Image.new('L', img.size, 0)
        ImageDraw.Draw(mask).ellipse(P(cx - r, cy - r, cx + r, cy + r), fill=255)
        img.paste(layer, (0, 0), mask)
        for i in range(int(2 * r / 7)):
            for j in range(int(2 * r / 7)):
                X, Y = cx - r + i * 7 + (j % 2) * 3.5, cy - r + j * 7
                q = ((X - cx) * 0.75 + (Y - cy) * 0.66) / r
                if math.hypot(X - cx, Y - cy) < r - 3 and q > 0.05:
                    t = 4.6 * min(1, (q - 0.05) * 1.25) ** 0.6
                    d.ellipse(P(X - t, Y - t, X + t, Y + t), fill=shade)
        if ring:
            for q, c in ((2.05, ink['line']), (2.0, ring), (1.72, ink['line']), (1.67, ink['cream']), (1.5, ink['line'])):
                d.arc(P(cx - r * q, cy - r * q * 0.32, cx + r * q, cy + r * q * 0.32), 0, 180, fill=c, width=int(r * 0.17 * s) if c != ink['line'] else int(3 * s))

    plain = img.copy()
    planet(1290, 215, 92, ink['orange'], ink['red'], [(-0.45, 0.12, ink['yellow']), (0.10, 0.15, ink['yellow']), (0.62, 0.10, ink['cream'])], ink['teal'])
    planet(215, 700, 128, ink['teal'], (28, 74, 98), [(-0.2, 0.10, (98, 176, 164)), (0.35, 0.16, (98, 176, 164))])
    planet(505, 170, 44, ink['cream'], (170, 134, 104))
    planet(1440, 735, 58, ink['plum'], (54, 30, 70), [(0.0, 0.16, (150, 92, 142))])
    # A comet.
    for i, c in enumerate((ink['red'], ink['orange'], ink['yellow'], ink['cream'])):
        t = 17 - i * 4
        d.polygon([q * s for p in ((818, 700 - t), (818 - 0, 700 + t), (560 + i * 45, 640 - i * -12)) for q in p], fill=c)
    d.polygon([q * s for p in star(820, 700, 34, 6, 0.5) for q in p], fill=ink['yellow'])
    d.polygon([q * s for p in star(820, 700, 20, 6, 0.5) for q in p], fill=ink['cream'])
    # On the board the planets are printed faintly, or they would pass for rocks.
    img = Image.blend(plain, img, strong)
    d = ImageDraw.Draw(img)
    clear_of = lambda X, Y: all(math.hypot(X - a, (Y - b) * c) > r for a, b, r, c in ((1290, 215, 196, 1.9), (215, 700, 132, 1), (505, 170, 48, 1), (1440, 735, 62, 1), (820, 700, 40, 1)))
    for _ in range(420):
        X, Y, r = g.uniform(0, 1600), g.uniform(0, 900), abs(g.normal(0, 1.1)) + 0.7
        if clear_of(X, Y):
            d.ellipse(P(X - r, Y - r, X + r, Y + r), fill=ink['cream'] if g.random() < 0.8 else ink['yellow'])
    for _ in range(46):
        X, Y, r = g.uniform(0, 1600), g.uniform(0, 900), g.uniform(6, 15)
        if clear_of(X, Y):
            d.polygon([q * s for p in star(X, Y, r, 4, 0.20) for q in p], fill=ink['cream'] if g.random() < 0.6 else ink['yellow'])
    a = to_float(img.resize((w, h), Image.LANCZOS))
    a = worn(a, 5, 2.2)
    sheen = 1 + 0.10 * np.exp(-(((np.mgrid[0:h, 0:w][1] / w - 0.25 - np.mgrid[0:h, 0:w][0] / h * 0.25) / 0.10) ** 2))
    return np.clip(a * 0.80 * sheen[..., None], 0, 1)


def prints():
    n = 300 if QUALITY >= 0.3 else 160
    row = [np.asarray(to_image(rock_print(n * 2, 11 + i * 7, v)).resize((n, n), Image.LANCZOS)) for i, v in enumerate(VARIANTS)]
    save(Image.fromarray(np.hstack(row)), 'rocks.webp', 86)
    save(to_image(space()), 'space.webp', 78)


def tin_rock(seed, inks, loc, size, turn=(0, 0, 0)):
    n = 900 if QUALITY >= 0.3 else 500
    p = rock_print(n, seed, inks)
    c = p[..., :3] * p[..., 3:] + np.array(inks[2]) / 255 * (1 - p[..., 3:])
    m = material(f'rock{seed}', (1, 1, 1), rough=0.24, coat=0.8)
    painted(m, as_image(c ** 2.2, f'rock{seed}'), box=(-1, -1, 1, 1))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=128, ring_count=64)
    o = bpy.context.object
    g = np.random.default_rng(seed)
    dents = [(Vector(g.normal(0, 1, 3)).normalized(), g.uniform(0.25, 0.5), g.uniform(-0.09, 0.07)) for _ in range(26)]
    for v in o.data.vertices:
        d = v.co.normalized()
        k = 0.92 + sum(h * math.exp(-((d - q).length / w) ** 2) for q, w, h in dents)
        v.co = d * k
    o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))
    o.data.materials.append(m)
    place(o, loc, turn, size)
    return o


def cover():
    back = as_image(space(2400, 1350, 9, 0.9) ** 2.2, 'space')
    m = material('board', (1, 1, 1), rough=0.75)
    painted(m, back, box=(-9.6, -5.4, 9.6, 5.4))
    mesh('board', [(-9.6, -5.4, 0), (9.6, -5.4, 0), (9.6, 5.4, 0), (-9.6, 5.4, 0)], [(0, 1, 2, 3)], m, False, loc=(0, 0.4, -4.2), scale=1.12)
    for p in rocket() + key():
        p.matrix_world = Matrix.Translation((-0.25, 0.10, 0.4)) @ Matrix.Rotation(0.62, 4, 'Z') @ Matrix.Rotation(-0.50, 4, 'X') @ Matrix.Rotation(-0.22, 4, 'Y') @ Matrix.Scale(1.62, 4) @ p.matrix_basis
    for p in saucer():
        p.matrix_world = Matrix.Translation((2.75, 1.55, -1.1)) @ Matrix.Rotation(0.95, 4, 'X') @ Matrix.Rotation(-0.22, 4, 'Y') @ Matrix.Scale(0.95, 4) @ p.matrix_basis
    for i, (x, y, z, s) in enumerate([(-3.05, 1.45, -0.9, 1.05), (2.35, -1.05, -0.2, 0.92), (-2.35, -1.45, 0.3, 0.62), (0.95, 1.95, -1.6, 0.62), (4.35, -0.1, -1.8, 0.8), (-4.6, -0.4, -2.0, 0.7), (0.55, -1.75, 0.6, 0.34), (-1.15, 2.05, -1.2, 0.30), (3.5, -2.1, 0.7, 0.42)]):
        tin_rock(30 + i * 7, VARIANTS[i % 5], (x, y, z), s, (0.4 * math.sin(i * 2.1), 0.4 * math.cos(i * 1.3), i * 1.1))
    # Sparks from the exhaust, as from the flint wheel inside.
    g = np.random.default_rng(3)
    spark = material('spark', (0, 0, 0), glow=1.5, glow_colour=(1.0, 0.36, 0.03))
    back_ = Vector((-math.cos(0.62), -math.sin(0.62), -0.1))
    at = Vector((-0.25, 0.10, 0.4)) + back_ * 1.62
    for _ in range(90):
        q = abs(g.normal(0, 0.55)) + 0.05
        o = primitive('uv_sphere', spark, at + back_ * q + Vector(g.normal(0, 0.055 + q * 0.17, 3)), scale=float(g.uniform(0.008, 0.030)), segments=8, ring_count=6)
    primitive('uv_sphere', material('flame', (0, 0, 0), glow=1.1, glow_colour=(1.0, 0.26, 0.02)), at + back_ * 0.02, scale=0.13, segments=24, ring_count=12)
    light('AREA', (-4.5, 4.5, 6), 620, (1.0, 0.94, 0.84), 1.6, (0, 0, 0))
    light('AREA', (5, -3, 5), 170, (0.55, 0.75, 1.0), 3, (0, 0, 0))
    light('POINT', tuple(at + back_ * 0.25 + Vector((0, 0, 0.5))), 30, (1.0, 0.45, 0.12), 0.2)
    world((0.40, 0.42, 0.50), 0.45)
    camera((0, -0.5, 8.2), (0, 0.0, 0), lens=46, fstop=2.4, focus=(-0.2, 0, 0.6))
    a = bloom(to_float(render(1920, 1080, 150, exposure=0.1)), 0.80, 20, 0.45)
    grey = a.mean(2, keepdims=True)
    save(to_image(vignette(np.clip(grey + (a - grey) * 1.18, 0, 1), 0.45, floor=0.35)), 'cover.webp', 85)


{'toys': toys, 'print': prints, 'cover': cover}[WHAT]()
