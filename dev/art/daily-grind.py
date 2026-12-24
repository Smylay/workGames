# The art of Daily Grind's Chalkboard look. See studio.py for how to run it. The drawings themselves are in
# games/daily-grind/doodles.js: the game draws them stroke by stroke, and the cover has them on its board.
#   board  games/daily-grind/board.webp   the slate, wiped but not quite clean
#          games/daily-grind/chalk.webp   how chalk catches on slate, as a tile of alpha
#          games/daily-grind/frame.webp   the wooden frame, for border-image
#   tray   games/daily-grind/tray.webp    the ledge with the chalk and the wiper on it
#   cover  games/daily-grind/cover.webp
import json

from studio import *
from mathutils import Matrix

CHALK = {'w': (0.93, 0.93, 0.89), 'y': (0.99, 0.84, 0.42), 'o': (0.80, 0.56, 0.36), 'r': (0.95, 0.50, 0.46), 'b': (0.52, 0.77, 0.93), 'g': (0.60, 0.85, 0.58), 'p': (0.77, 0.64, 0.92)}
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../games/daily-grind/doodles.js')).read()
DOODLES = json.loads(src[src.index('{', src.index('.doodles =')):src.rindex('}') + 1])


def through(pts, n=8):
    """A smooth line through points (Catmull-Rom)."""
    p = [pts[0]] + list(pts) + [pts[-1]]
    out = []
    for i in range(1, len(p) - 2):
        a, b, c, d = map(np.array, p[i - 1:i + 3])
        for t in np.linspace(0, 1, n, endpoint=False):
            out.append(tuple(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3)))
    return out + [tuple(p[-2])]


def path(kind, n):
    if kind == 'e':
        x, y, rx, ry, a, b = n
        return [(x + rx * math.cos(t * TAU - 1.6), y + ry * math.sin(t * TAU - 1.6)) for t in np.linspace(a, b, 40)]
    pts = list(zip(n[0::2], n[1::2]))
    return through(pts) if kind == 's' else pts


def grain(w, h, seed=1):
    """How much chalk stays where the stick passes: 0 to 1."""
    g = np.random.default_rng(seed)
    a = nd.gaussian_filter(g.standard_normal((h, w)), 0.9, mode='wrap')
    b = nd.gaussian_filter(g.standard_normal((h, w)), (1.4, 3.2), mode='wrap')
    a = a / a.std() * 0.75 + b / b.std() * 0.65
    return np.clip(0.80 + 0.42 * a, 0.05, 1)


def chalk(board, name, x, y, size, seed=1, fat=1.0):
    """Draw a doodle on a board (an array), standing at (x, y) in pixels."""
    h, w = board.shape[:2]
    g = np.random.default_rng(seed)
    tooth = grain(w, h, 3)
    for c, kind, wide, *n in DOODLES[name]:
        pts = [(x + a * size, y + b * size) for a, b in path(kind, n)]
        m = Image.new('L', (w, h), 0)
        d = ImageDraw.Draw(m)
        if kind == 'f':
            d.polygon(pts, fill=255)
            soft = nd.gaussian_filter(np.asarray(m, float) / 255, 2.5 * size)
            cover_ = soft * 0.30 * tooth * (0.8 + 0.2 * np.sin((np.mgrid[0:h, 0:w][0] + np.mgrid[0:h, 0:w][1]) / size / 1.6))
        else:
            j = g.normal(0, 0.35 * size, (len(pts), 2))
            pts = [(a + q[0], b + q[1]) for (a, b), q in zip(pts, nd.gaussian_filter1d(j, 1.2, axis=0))]
            r = wide * size * 0.62 * fat
            d.line(pts, fill=255, width=max(1, int(2 * r)), joint='curve')
            for a, b in pts:
                d.ellipse((a - r, b - r, a + r, b + r), fill=255)
            line = nd.gaussian_filter(np.asarray(m, float) / 255, 0.7)
            cover_ = np.clip(line * tooth * 1.05 + 0.13 * nd.gaussian_filter(line, r * 1.5), 0, 1)
        board[...] = board * (1 - cover_[..., None]) + np.array(CHALK[c]) * cover_[..., None]
    return board


def slate(w, h, seed=2, dust=1.0):
    """A blackboard that has been wiped many times."""
    g = np.random.default_rng(seed)
    a = np.ones((h, w, 3)) * np.array([0.118, 0.150, 0.142])
    a *= (1 + 0.05 * noise(w, h, w / 3, 4, seed) + 0.030 * g.standard_normal((h, w)))[..., None]
    wipe = np.zeros((h, w))
    for _ in range(26):
        x, y, t, r = g.uniform(0, w), g.uniform(0, h), g.normal(0.15, 0.5), g.uniform(0.10, 0.3) * w
        m = Image.new('L', (w // 4, h // 4), 0)
        q = np.linspace(-1, 1, 24)
        pts = [((x + r * math.cos(t) * k - 0.25 * r * math.sin(t) * (1 - k * k)) / 4, (y + r * math.sin(t) * k + 0.25 * r * math.cos(t) * (1 - k * k)) / 4) for k in q]
        ImageDraw.Draw(m).line(pts, fill=255, width=int(w * 0.045 / 4), joint='curve')
        wipe += np.asarray(m.resize((w, h), Image.BILINEAR), float) / 255 * g.uniform(0.2, 1)
    streak = nd.gaussian_filter(g.standard_normal((h, w)), (1.0, 34))
    wipe = nd.gaussian_filter(wipe, 5) * (1 + 0.5 * streak / streak.std())
    a += (np.clip(wipe, 0, 3) * 0.021 * dust)[..., None] * np.array([1, 1, 0.96])
    a += np.clip(noise(w, h, w / 5, 5, seed + 5) - 0.2, 0, 2)[..., None] * 0.016 * dust
    return np.clip(a, 0, 1)


def boards():
    a = slate(1920, 1080)
    save(to_image(a), 'board.webp', 72)
    t = grain(256, 256)
    save(to_image(np.dstack([np.ones((256, 256, 3)), t])), 'chalk.webp', 60)
    # The frame: four planks, mitred. 40 pixels wide on a square of 240.
    n, r = 240, 40
    y, x = np.mgrid[0:n, 0:n]
    g = np.random.default_rng(3)
    long = nd.gaussian_filter(g.standard_normal((n, n)), (0.8, 26), mode='wrap')
    long = long / long.std()
    e = np.minimum.reduce([x, y, n - 1 - x, n - 1 - y])
    side = np.where((x < y) & (x < n - 1 - y) | (n - 1 - x < y) & (n - 1 - x < n - 1 - y), 1, 0)
    wood = np.where(side == 1, long.T, long)
    c = np.array([0.50, 0.31, 0.17]) * (1 + 0.13 * wood[..., None])
    prof = 0.72 + 0.55 * np.sin(np.clip(e / r, 0, 1) * math.pi) ** 0.8
    lit = np.select([(y == e), (x == e), (n - 1 - x == e)], [1.16, 1.03, 0.88], 0.72)
    c = c * (prof * lit)[..., None]
    c = c * (1 - 0.6 * np.exp(-((np.abs(np.minimum(np.abs(x - y), np.abs(x - (n - 1 - y)))) / 0.9) ** 2)))[..., None]
    inside = e >= r
    shade = 0.55 * np.exp(-(e - r) / 5.0) * np.select([(y == e), (x == e)], [1.0, 0.8], 0.25)
    save(to_image(np.dstack([np.where(inside[..., None], 0, c), np.where(inside, shade, 1)])), 'frame.webp', 88)


def stick(colour, length, loc, turn, worn=0.75):
    m = bumpy(material('chalk', tuple(c**2.2 for c in colour), rough=0.95), 26, 0.35, 0.01)
    r = 0.085
    prof = [(0, 0), (r * 0.9, 0.0), (r, 0.02), (r, length - 0.08), (r * worn, length - 0.01), (r * 0.4, length), (0, length)]
    o = lathe(prof, m, 40)
    o.matrix_world = Matrix.Translation(loc) @ Matrix.Rotation(turn, 4, 'Z') @ Matrix.Rotation(math.pi / 2, 4, 'Y')
    return o


def wiper(loc, turn=0.0):
    wood, felt = mottled(material('wiper', (0.4, 0.2, 0.08), rough=0.45, coat=0.2), (0.30, 0.14, 0.05), (0.52, 0.28, 0.12), 3, stretch=(1, 9, 9)), bumpy(material('felt', (0.16, 0.16, 0.17), rough=1), 60, 0.8, 0.02)
    box(felt, (1.35, 0.46, 0.20), (loc[0], loc[1], loc[2] + 0.10), (0, 0, turn), 0.03)
    box(wood, (1.40, 0.44, 0.17), (loc[0], loc[1], loc[2] + 0.29), (0, 0, turn), 0.06, True)


def ledge(width, y=0.0, z=0.0, deep=0.75):
    wood = mottled(material('ledge', (0.4, 0.2, 0.08), rough=0.5, coat=0.15), (0.20, 0.085, 0.030), (0.40, 0.19, 0.075), 2.2, stretch=(0.5, 9, 9))
    box(wood, (width, deep, 0.13), (0, y - deep / 2, z - 0.065), bevel=0.02)
    box(wood, (width, 0.09, 0.26), (0, y - deep, z - 0.02), bevel=0.03)
    dust = material('dust', (0.75, 0.75, 0.72), rough=1)
    g = np.random.default_rng(4)
    for _ in range(260):
        primitive('uv_sphere', dust, (g.uniform(-width / 2 + 0.2, width / 2 - 0.2), y - g.uniform(0.05, deep - 0.1), z + 0.004), scale=float(g.uniform(0.004, 0.016)), segments=6, ring_count=4)


def coffee_bean(loc, turn, size=0.13):
    m = mottled(material('bean', (0.05, 0.02, 0.01), rough=0.32, coat=0.3), (0.030, 0.011, 0.005), (0.075, 0.030, 0.012), 6)
    o = primitive('uv_sphere', m, loc, turn, (size, size * 0.72, size * 0.52), segments=32, ring_count=20)
    for v in o.data.vertices:
        v.co.z -= 0.35 * math.exp(-((v.co.y + 0.14 * math.sin(v.co.x * 2.6)) / 0.13) ** 2) * (v.co.z > 0)
    return o


def tray():
    clear()
    ledge(19)
    wiper((-7.4, -0.36, 0), 0.05)
    for c, ln, x, y, t in (('w', 0.95, -6.1, -0.30, 0.06), ('y', 0.7, -4.8, -0.42, -0.12), ('r', 0.8, -4.0, -0.24, 0.10), ('b', 0.55, -0.6, -0.40, 0.18), ('w', 0.4, 0.4, -0.26, -0.3), ('g', 0.75, 1.0, -0.42, 0.04), ('p', 0.7, 5.6, -0.3, 0.08), ('w', 0.9, 6.6, -0.44, -0.05), ('o', 0.5, 7.9, -0.3, 0.2)):
        stick(CHALK[c], ln, (x, y, 0.085), t)
    light('AREA', (-6, -5, 7), 900, (1.0, 0.90, 0.76), 2.4, (-2, 0, 0))
    light('AREA', (7, -5, 6), 500, (1.0, 0.92, 0.82), 3, (4, 0, 0))
    world((0.45, 0.42, 0.40), 0.4)
    cam = camera((0, -9.5, 4.6), (0, -0.2, 0.16), lens=50)
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = 19.2
    img = render(2000, 120, 200, transparent=True, exposure=0.1)
    save(img.crop(img.getbbox()), 'tray.webp', 88)


def cover():
    w, h = (2400, 1500) if QUALITY >= 0.3 else (1200, 750)
    k = w / 2400
    a = slate(w, h, 9, 0.8)
    chalk(a, 'cup', (1200 - 345) * k, 500 * k, 3.45 * k, 1, 0.95)
    # Steam, rising into the rest of it.
    DOODLES['steam'] = [['w', 's', 4, 0, 0, -26, -34, 16, -72, -20, -112, 22, -150, -6, -190], ['w', 's', 4, 46, 6, 20, -30, 62, -66, 28, -108, 66, -146, 40, -196], ['w', 's', 3.4, -46, 6, -70, -26, -34, -58, -64, -92, -32, -120]]
    chalk(a, 'steam', 1200 * k, 700 * k, 1.75 * k, 2)
    for i, (n, x, y, s) in enumerate((('cafe', 520, 1190, 2.5), ('ship', 1960, 1165, 2.35), ('farm', 505, 760, 2.2), ('exchange', 1925, 770, 2.05), ('lab', 720, 420, 1.95), ('roastery', 1700, 415, 1.75), ('barista', 170, 1190, 2.1), ('intern', 150, 740, 1.8), ('intern', 230, 430, 1.6), ('espresso', 2140, 420, 1.6), ('barista', 2290, 1180, 1.9), ('drip', 905, 330, 1.3), ('bean', 1455, 330, 2.6), ('star', 1330, 250, 2.6), ('star', 1040, 210, 2.0), ('star', 2230, 660, 2.0))):
        chalk(a, n, x * k, y * k, s * k, 5 + i)
    m = bumpy(material('slate', (1, 1, 1), rough=0.62, coat=0.06), 90, 0.10, 0.004)
    painted(m, as_image(a**2.2, 'slate'), box=(-4.8, 0, 4.8, 6.0), plane='xz')
    mesh('slate', [(-4.8, 0, 0), (4.8, 0, 0), (4.8, 0, 6.0), (-4.8, 0, 6.0)], [(0, 1, 2, 3)], m, False)
    wood = mottled(material('frame', (0.4, 0.2, 0.08), rough=0.42, coat=0.25), (0.17, 0.065, 0.022), (0.36, 0.16, 0.06), 1.8, stretch=(9, 9, 0.5))
    flat = mottled(material('frame2', (0.4, 0.2, 0.08), rough=0.42, coat=0.25), (0.17, 0.065, 0.022), (0.36, 0.16, 0.06), 1.8, stretch=(0.5, 9, 9))
    for s in (-1, 1):
        box(wood, (0.42, 0.30, 7.0), (s * 5.0, -0.06, 3.0), bevel=0.05)
    box(flat, (10.4, 0.30, 0.42), (0, -0.06, 6.2), bevel=0.05)
    ledge(10.4, 0.0, 0.0, 1.0)
    wiper((-2.75, -0.45, 0), 0.12)
    for c, ln, x, y, t in (('w', 1.0, -1.45, -0.42, 0.10), ('y', 0.8, 0.95, -0.55, -0.14), ('r', 0.7, 1.75, -0.32, 0.22), ('b', 0.8, 2.55, -0.58, 0.05), ('g', 0.5, 3.6, -0.36, -0.4)):
        stick(CHALK[c], ln, (x, y, 0.085), t)
    g = np.random.default_rng(8)
    for x, y in ((-0.25, -0.42), (0.02, -0.62), (0.22, -0.34), (-0.05, -0.28), (0.52, -0.66), (-3.75, -0.6), (-3.95, -0.35), (3.35, -0.7), (4.15, -0.55), (-0.42, -0.70)):
        coffee_bean((x, y, 0.07), (float(g.normal(0, 0.2)), float(g.normal(0, 0.2)), float(g.uniform(0, 6))))
    light('AREA', (-3.4, -5.4, 7.6), 1150, (1.0, 0.86, 0.66), 1.1, (0, 0, 2.6))
    light('AREA', (5, -6, 4), 260, (0.72, 0.84, 1.0), 4, (0, 0, 2))
    world((0.36, 0.30, 0.26), 0.35)
    camera((0.5, -12.0, 3.0), (0.0, 0, 2.72), lens=42, fstop=2.8, focus=(0, 0, 2.8))
    a = bloom(to_float(render(1920, 1080, 130, exposure=0.95)), 0.86, 18, 0.25)
    grey = a.mean(2, keepdims=True)
    save(to_image(vignette(np.clip(grey + (a - grey) * 1.25, 0, 1), 0.45, floor=0.35)), 'cover.webp', 85)


{'board': boards, 'tray': tray, 'cover': cover}[WHAT]()
