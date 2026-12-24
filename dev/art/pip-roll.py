# The art of Pip Roll's Pop-Up Book look: everything is cut from paper. See studio.py for how to run it.
#   sheet  games/pip-roll/popups.webp, popups.js   every pop-up, and where each one is in the picture
#          games/pip-roll/paper.webp               the grain of the paper, a tile the game tints
#   cover  games/pip-roll/cover.webp
from studio import *

K = 2.2  # pixels in the sheet per unit of the game's world
CREAM, WHITE, INK = (250, 241, 218), (253, 250, 240), (52, 44, 66)
GREEN, LEAF, PINE, MOSS = (118, 166, 92), (150, 190, 104), (56, 112, 92), (84, 134, 86)
RED, CORAL, PINK, ORANGE, MUSTARD, SAND = (204, 70, 54), (232, 118, 92), (240, 168, 152), (226, 128, 52), (236, 182, 72), (232, 206, 150)
TEAL, SKY, BLUE, NAVY = (70, 148, 150), (156, 206, 214), (74, 122, 172), (46, 64, 104)
PLUM, LILAC, BROWN, BARK, GREY = (106, 60, 100), (166, 128, 176), (150, 100, 66), (112, 74, 56), (176, 180, 188)


# ------------------------------------------------------------------ cutting and gluing
class Cut:
    """A pop-up, w by h world units, standing on y = 0 with x = 0 in the middle. Later layers lie on top."""

    def __init__(s, w, h, seed=1):
        s.w, s.h, s.k = w, h, K * 2
        s.W, s.H = int(round(w * K)) * 2, int(round(h * K)) * 2
        s.rgb, s.a = np.zeros((s.H, s.W, 3)), np.zeros((s.H, s.W))
        s.g = np.random.default_rng(seed)
        s.grain = 0.5 * noise(s.W, s.H, 7, 3, seed) + 0.5 * noise(s.W, s.H, 60, 3, seed + 1)

    def mask(s, shapes):
        img = Image.new('L', (s.W, s.H), 0)
        d = ImageDraw.Draw(img)
        P = lambda x, y: ((x + s.w / 2) * s.k, s.H - y * s.k)
        for sh in shapes if isinstance(shapes, list) else [shapes]:
            if sh[0] == 'ell':
                _, x, y, rx, ry = sh
                (x0, y0), (x1, y1) = P(x - rx, y + ry), P(x + rx, y - ry)
                d.ellipse((x0, y0, x1, y1), fill=255)
            elif sh[0] == 'rect':
                (x0, y0), (x1, y1) = P(sh[1], sh[4]), P(sh[3], sh[2])
                d.rectangle((x0, y0, x1, y1), fill=255)
            elif sh[0] == 'line':
                pts = [P(*p) for p in sh[1]]
                d.line(pts, fill=255, width=max(1, int(sh[2] * s.k)), joint='curve')
                r = sh[2] * s.k / 2
                for x, y in pts:
                    d.ellipse((x - r, y - r, x + r, y + r), fill=255)
            else:
                d.polygon([P(*p) for p in sh[1]], fill=255)
        return np.asarray(img, float) / 255

    def add(s, shapes, colour, lift=2.4, inside=None, flat=False):
        """Glue a piece on. inside keeps it within another shape; flat prints it instead of gluing."""
        m = s.mask(shapes)
        if inside is not None:
            m = m * s.mask(inside)
        c = np.array(colour, float) / 255
        k = s.k
        if not flat:
            sh = nd.gaussian_filter(nd.shift(m, (lift * k * 0.8, lift * k * 0.5), order=0), lift * k * 0.45)
            s.rgb *= (1 - 0.42 * sh * (1 - m))[..., None]
        y = np.linspace(0, 1, s.H)[:, None]
        paper = c * (1 + 0.030 * s.grain[..., None]) * (1.04 - 0.10 * y)[..., None]
        if not flat:
            e = max(1, 0.42 * k)
            hi, lo = np.clip(m - nd.shift(m, (e, e), order=1), 0, 1), np.clip(m - nd.shift(m, (-e, -e), order=1), 0, 1)
            paper = paper + (np.array([1, 0.985, 0.94]) - paper) * (0.55 * hi)[..., None]
            paper = paper * (1 - 0.22 * lo)[..., None]
        s.rgb = s.rgb * (1 - m[..., None]) + paper * m[..., None]
        s.a = np.maximum(s.a, m)
        return s

    def done(s, border=2.0):
        """Lay it all on a slightly bigger piece of white card, so it stands out wherever it is put."""
        if border:
            r = border * s.k
            far = nd.distance_transform_edt(s.a < 0.5)
            card = np.clip(r - far + 0.5, 0, 1)
            e = 0.5 * s.k
            lo = np.clip(card - nd.shift(card, (-e, -e), order=1), 0, 1)
            under = nd.gaussian_filter(nd.shift(s.a, (s.k * 0.6, s.k * 0.4), order=0), s.k * 0.5)
            white = np.array(WHITE) / 255 * (1 + 0.02 * s.grain[..., None]) * (1 - 0.30 * lo - 0.16 * under)[..., None]
            s.rgb = s.rgb * s.a[..., None] + white * (1 - s.a[..., None])
            s.a = np.maximum(card, s.a)
        a = np.dstack([np.clip(s.rgb, 0, 1) * s.a[..., None], s.a])
        a = (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4
        a[..., :3] = a[..., :3] / np.maximum(a[..., 3:], 1e-3)
        return a


E = lambda x, y, rx, ry=None: ('ell', x, y, rx, ry or rx)
R = lambda x0, y0, x1, y1: ('rect', x0, y0, x1, y1)
P = lambda *p: ('poly', list(p))
L = lambda w, *p: ('line', list(p), w)


def blob(cx, cy, rx, ry, n, bump=0.13, turn=0.0):
    """A round leafy shape with n scallops."""
    t = np.linspace(0, TAU, 240, endpoint=False)
    q = 1 - bump + bump * np.abs(np.sin((t + turn) * n / 2)) * 1.6
    return P(*zip(cx + rx * q * np.cos(t), cy + ry * q * np.sin(t)))


def starred(cx, cy, r, points=5, inner=0.45, turn=math.pi / 2):
    return P(*[(cx + (r if i % 2 == 0 else r * inner) * math.cos(turn + i * math.pi / points), cy + (r if i % 2 == 0 else r * inner) * math.sin(turn + i * math.pi / points)) for i in range(points * 2)])


def leaf(cx, y0, y1, w, lean=0.0):
    t = np.linspace(0, 1, 40)
    side = w / 2 * np.sin(np.pi * t**0.75) ** 0.9
    left = [(cx - a + lean * b, y0 + (y1 - y0) * b) for a, b in zip(side, t)]
    return P(*(left + [(cx + a + lean * b, y0 + (y1 - y0) * b) for a, b in list(zip(side, t))[::-1]]))


# ------------------------------------------------------------------ the pop-ups
S = {}


def popup(w, h, border=2.0):
    def keep(f):
        def make():
            c = Cut(w, h, len(f.__name__) * 7 + w)
            f(c)
            return c.done(border)
        S[f.__name__] = (w, h, make)
        return f
    return keep


def oak_in(c, a, b, d, fruit):
    c.add(P((-9, 0), (9, 0), (6, 60), (22, 92), (14, 96), (0, 74), (-14, 98), (-22, 92), (-6, 58)), BARK)
    c.add(blob(-26, 92, 34, 30, 9), a).add(blob(28, 88, 32, 28, 9, turn=0.4), a)
    c.add(blob(0, 120, 44, 38, 12), b).add(blob(-8, 130, 27, 23, 9, turn=0.2), d)
    for x, y in ((-34, 88), (30, 82), (18, 118), (-22, 112), (4, 138), (-4, 100)):
        c.add(E(x, y, 4.4), fruit, 1.2)


@popup(136, 168)
def oak(c): oak_in(c, MOSS, GREEN, LEAF, RED)


@popup(136, 168)
def autumn(c): oak_in(c, (190, 88, 44), ORANGE, MUSTARD, (150, 50, 40))


@popup(58, 176)
def poplar(c):
    c.add(R(-4, 0, 4, 40), BARK).add(leaf(0, 18, 172, 48), PINE).add(leaf(0, 26, 158, 30), MOSS)
    c.add([L(1.6, (0, 24), (0, 146))] + [L(1.3, (0, y), (s * 10, y + 13)) for y in range(40, 128, 15) for s in (-1, 1)], LEAF, flat=True)


def pine_in(c, tones, tip=None):
    c.add(R(-6, 0, 6, 30), BARK)
    for i, (y, w, h) in enumerate(((18, 50, 58), (52, 41, 52), (84, 32, 46), (114, 22, 46))):
        n = 7 - i
        saw = [(-w + 2 * w * k / (2 * n), y + (0 if k % 2 == 0 else 7)) for k in range(2 * n + 1)]
        c.add(P(*saw, (0, y + h)), tones[i % 2])
        if tip:
            f = 0.46
            cap = [(-w * f + 2 * w * f * k / 6, y + h * (1 - f) + (0 if k % 2 else 5)) for k in range(7)]
            c.add(P(*cap, (0, y + h)), tip, 1.4)


@popup(112, 170)
def pine(c): pine_in(c, (PINE, MOSS))


@popup(112, 170)
def snowpine(c): pine_in(c, ((74, 112, 128), (96, 138, 148)), WHITE)


@popup(176, 168)
def cottage(c):
    c.add(R(34, 84, 50, 132), CORAL).add(R(31, 128, 53, 136), RED)
    c.add(P((42, 142), (50, 150), (44, 158), (56, 165), (64, 160), (56, 154), (62, 146), (52, 138)), WHITE, 1.2)
    c.add(P((-58, 0), (58, 0), (58, 72), (0, 112), (-58, 72)), CREAM)
    c.add([L(3, (-58, 34), (58, 34)), L(3, (-30, 0), (-30, 72)), L(3, (30, 0), (30, 72))], BROWN, 0.8)
    c.add(P((-82, 56), (0, 140), (82, 56), (62, 56), (0, 112), (-62, 56)), RED)
    for i in range(8):
        for s in (-1, 1):
            c.add(E(s * (10 + i * 9), 120 - i * 8.6, 6.2, 5), CORAL if i % 2 else (184, 58, 46), 1.0)
    c.add([R(-12, 0, 12, 36), E(0, 36, 12, 12)], TEAL).add(E(7, 20, 1.8), MUSTARD, 0.6)
    for x in (-44, 44):
        c.add(R(x - 9, 42, x + 9, 62), WHITE).add(R(x - 7, 44, x + 7, 60), SKY, 0.8).add([L(1.6, (x, 44), (x, 60)), L(1.6, (x - 7, 52), (x + 7, 52))], WHITE, 0.4)
        c.add([E(x - 6, 41, 3), E(x, 40, 3.4), E(x + 6, 41, 3)], PINK, 0.8)
    c.add(E(0, 84, 9), WHITE).add(starred(0, 84, 7), MUSTARD, 0.8)


@popup(176, 226)
def windmill(c):
    c.add(P((-34, 0), (34, 0), (23, 118), (-23, 118)), CREAM)
    for y in (26, 58, 90):
        c.add(P((-34 + y * 0.09, y), (34 - y * 0.09, y), (33.4 - y * 0.09, y + 7), (-33.4 + y * 0.09, y + 7)), PINK, 0.5, flat=True)
    c.add([R(-10, 0, 10, 28), E(0, 28, 10)], RED).add(E(0, 68, 9), WHITE).add(E(0, 68, 7), SKY, 0.7)
    c.add([E(0, 118, 25, 24), R(-27, 112, 27, 119)], TEAL)
    for i in range(4):
        a = 0.42 + i * math.pi / 2
        u, v = (math.cos(a), math.sin(a)), (-math.sin(a), math.cos(a))
        q = lambda r, t: (r * u[0] + t * v[0], 128 + r * u[1] + t * v[1])
        c.add(P(q(18, 1), q(84, 1), q(84, 21), q(24, 21)), WHITE)
        c.add([L(1.4, q(r, 2), q(r, 20)) for r in range(30, 84, 11)] + [L(1.4, q(24, 11), q(83, 11))], BROWN, flat=True)
        c.add(L(4, q(0, 0), q(86, 0)), BROWN)
    c.add(E(0, 128, 8), MUSTARD).add(E(0, 128, 3), BROWN, 0.8)


@popup(120, 82)
def haystack(c):
    c.add(leaf(0, -70, 76, 110), MUSTARD).add(R(-56, 0, 56, 2), MUSTARD)
    c.add([L(1.5, (x, 6 + abs(x) * 0.1), (x * 0.72, 30 + (40 - abs(x)) * 0.5)) for x in range(-46, 50, 9)], (196, 140, 44), flat=True)
    c.add(P((-52, 26), (52, 26), (50, 34), (-50, 34)), ORANGE, 1.4)


@popup(66, 52)
def pumpkin(c):
    c.add(P((-3, 36), (4, 36), (9, 49), (3, 50)), PINE)
    c.add([E(-17, 20, 14, 19), E(17, 20, 14, 19)], (204, 104, 38)).add([E(-8, 20, 13, 20), E(9, 20, 13, 20)], ORANGE, 1.4).add(E(0, 20, 8, 20), (240, 154, 74), 1.2)


@popup(62, 128)
def sunflower(c):
    c.add(L(4, (0, 0), (2, 50), (0, 94)), PINE).add(P((0, 34), (24, 52), (22, 38), (8, 28)), GREEN).add(P((0, 50), (-24, 66), (-22, 52), (-8, 44)), GREEN)
    c.add(starred(0, 98, 28, 14, 0.62), ORANGE).add(starred(0, 98, 26, 14, 0.62, turn=0.2), MUSTARD, 1.4).add(E(0, 98, 12), BROWN).add([E(4 * math.cos(i * 2.4) * i**0.5, 98 + 4 * math.sin(i * 2.4) * i**0.5, 1) for i in range(7)], SAND, flat=True)


@popup(130, 134)
def toadstool(c):
    c.add(P((-15, 0), (15, 0), (10, 40), (13, 72), (-13, 72), (-10, 40)), CREAM).add(P((-26, 58), (26, 58), (18, 48), (0, 53), (-18, 48)), SAND, 1.4)
    t = np.linspace(0, math.pi, 40)
    c.add(P(*zip(60 * np.cos(t), 62 + 66 * np.sin(t)), (-40, 56), (0, 62), (40, 56)), RED)
    for x, y, r in ((0, 104, 12), (-30, 86, 9), (30, 90, 10), (-12, 74, 6), (17, 72, 6), (47, 72, 5), (-47, 70, 5), (-20, 114, 5), (22, 117, 5)):
        c.add(E(x, y, r, r * 0.86), WHITE, 1.2)


@popup(74, 74)
def mushrooms(c):
    for x, h, r, col in ((-18, 26, 17, ORANGE), (18, 20, 14, CORAL), (0, 42, 22, MUSTARD)):
        c.add(P((x - 5, 0), (x + 5, 0), (x + 4, h + 3), (x - 4, h + 3)), CREAM)
        t = np.linspace(0, math.pi, 30)
        c.add(P(*zip(x + r * np.cos(t), h + r * 1.1 * np.sin(t)), (x, h + 3)), col)
        c.add([E(x - r * 0.4, h + r * 0.5, 2.4), E(x + r * 0.3, h + r * 0.7, 2.8), E(x + r * 0.55, h + r * 0.25, 2)], WHITE, 0.6)


@popup(170, 138)
def bramble(c):
    for x0, x1, h, w, col in ((-74, 34, 92, 8, PLUM), (-30, 78, 122, 9, (82, 46, 84)), (-60, 66, 62, 7, (134, 76, 116))):
        t = np.linspace(0, math.pi, 30)
        pts = [((x0 + x1) / 2 - (x1 - x0) / 2 * math.cos(q), h * math.sin(q) ** 0.8) for q in t]
        thorns = []
        for i in range(2, 28, 3):
            (ax, ay), (bx, by) = pts[i], pts[i + 1]
            d = math.hypot(bx - ax, by - ay)
            nx, ny = -(by - ay) / d, (bx - ax) / d
            s = 1 if i % 2 else -1
            thorns.append(P((ax - 0.0, ay), (bx, by), ((ax + bx) / 2 + s * nx * (w + 5), (ay + by) / 2 + s * ny * (w + 5))))
        c.add([L(w, *pts)] + thorns, col)
    for x, y, r in ((-18, 88, 11), (44, 112, 12), (-46, 54, 9), (30, 58, 9)):
        c.add(blob(x, y, r, r, 7), RED).add(blob(x, y, r * 0.62, r * 0.62, 5), CORAL, 1.0).add(E(x, y, r * 0.25), MUSTARD, 0.6)


@popup(160, 196)
def deadtree(c):
    c.add([P((-13, 0), (15, 0), (8, 60), (10, 104), (-7, 104), (-5, 56)), L(11, (1, 96), (-18, 128), (-46, 142)), L(9, (2, 98), (24, 134), (30, 168)), L(6, (-18, 126), (-20, 160), (-34, 182)), L(6, (14, 118), (46, 126), (66, 148)), L(4, (-40, 140), (-62, 132), (-70, 146)), L(4, (46, 127), (68, 118)), L(4, (28, 150), (48, 176)), L(4, (4, 70), (-28, 84), (-38, 78))], (84, 58, 92))
    c.add([E(2, 48, 6, 9)], INK, 0.8)
    c.add([P((34, 134), (44, 134), (48, 144), (45, 150), (42, 146), (36, 146), (33, 150), (30, 144))], MUSTARD).add([E(36, 140, 2.2), E(42, 140, 2.2)], INK, flat=True)


@popup(150, 156, 1.6)
def boat(c):
    c.add(L(4, (0, 20), (0, 146)), BROWN).add(P((4, 34), (4, 138), (58, 38)), WHITE).add(P((-4, 34), (-4, 120), (-44, 38)), CORAL)
    c.add([P((4, 60), (4, 78), (37, 77), (47, 60))], RED, 0.4, inside=P((4, 34), (4, 138), (58, 38)), flat=True)
    c.add(P((0, 146), (0, 156), (20, 150)), RED, 1.0).add(P((-62, 30), (66, 30), (48, 0), (-46, 0)), NAVY).add(P((-60, 26), (63, 26), (60, 20), (-57, 20)), WHITE, 0.6)


@popup(110, 236)
def lighthouse(c):
    c.add(P((-50, 0), (50, 0), (36, 18), (12, 26), (-20, 24), (-40, 14)), GREY)
    body = P((-25, 16), (25, 16), (15, 164), (-15, 164))
    c.add(body, WHITE)
    for y in (38, 82, 126):
        c.add(R(-40, y, 40, y + 22), RED, 0.6, inside=body)
    c.add([R(-7, 16, 7, 34), E(0, 34, 7)], NAVY, 1.0).add([R(-22, 160, 22, 168)], NAVY).add(R(-12, 168, 12, 194), MUSTARD).add([L(2, (-4, 168), (-4, 194)), L(2, (5, 168), (5, 194))], NAVY, 0.4)
    c.add(P((-20, 192), (20, 192), (0, 220)), RED).add(E(0, 222, 4), MUSTARD)


@popup(70, 104)
def reeds(c):
    for x, h, lean in ((-22, 74, -5), (-8, 96, -2), (8, 84, 3), (22, 66, 7)):
        c.add(L(2.6, (x, 0), (x + lean, h)), PINE).add(L(7, (x + lean * 0.75, h * 0.76), (x + lean * 0.95, h * 0.94)), BROWN)
    for x, h, lean in ((-15, 60, -14), (0, 70, 8), (17, 54, 14)):
        c.add(leaf(x, 0, h, 8, lean), GREEN)


@popup(290, 290)
def castle(c):
    stone, dark = (206, 196, 206), (170, 158, 180)

    def tower(x, w, y1, col, cone, r):
        c.add(R(x - w, 0, x + w, y1), col)
        c.add([R(x - w - 5, y1 - 4, x + w + 5, y1 + 6)] + [R(x - w - 5 + i * (2 * w + 10) / 5, y1 + 4, x - w - 5 + (i + 0.55) * (2 * w + 10) / 5, y1 + 13) for i in range(5)], dark if col == stone else stone)
        if cone:
            c.add(P((x - w - 7, y1 + 10), (x + w + 7, y1 + 10), (x, y1 + 10 + cone)), r)
            c.add(L(2, (x, y1 + 6 + cone), (x, y1 + 32 + cone)), BROWN, 1).add(P((x, y1 + 32 + cone), (x, y1 + 20 + cone), (x + 22, y1 + 25 + cone)), MUSTARD, 1)
        for yy in range(34, int(y1) - 14, 44):
            c.add([R(x - 4, yy, x + 4, yy + 11), E(x, yy + 11, 4)], NAVY, 0.8)
    tower(-62, 20, 164, dark, 58, TEAL)
    tower(66, 20, 146, dark, 54, TEAL)
    tower(4, 28, 188, stone, 66, RED)
    c.add([R(-104, 0, 104, 78)] + [R(-104 + i * 26, 76, -90 + i * 26, 90) for i in range(8)] + [R(90, 76, 104, 90)], stone)
    tower(-112, 22, 108, stone, 50, RED)
    tower(114, 22, 108, stone, 50, RED)
    c.add([R(-24, 0, 24, 38), E(0, 38, 24, 22)], dark).add([R(-18, 0, 18, 38), E(0, 38, 18, 17)], BARK, 1.2)
    c.add([L(1.8, (x, 0), (x, 52)) for x in (-10, 0, 10)] + [L(1.8, (-17, y), (17, y)) for y in (12, 26, 40)], (74, 48, 40), flat=True)
    for x in (-62, 62):
        c.add(P((x - 9, 68), (x + 9, 68), (x + 9, 32), (x, 24), (x - 9, 32)), RED, 1.4).add(starred(x, 48, 6), MUSTARD, 0.7)


@popup(74, 176)
def pennant(c):
    c.add(L(4, (0, 0), (0, 168)), BROWN).add(E(0, 170, 5), MUSTARD)
    c.add(P((-28, 150), (28, 150), (28, 76), (0, 58), (-28, 76)), RED).add(P((-28, 150), (28, 150), (28, 140), (-28, 140)), MUSTARD, 1).add(starred(0, 106, 15), CREAM, 1.2)


@popup(84, 110)
def snowman(c):
    c.add(L(3, (-18, 46), (-38, 66)), BARK).add(L(3, (18, 46), (38, 62)), BARK)
    c.add(E(0, 22, 28, 24), WHITE).add(E(0, 54, 20, 18), WHITE).add(E(0, 80, 15), WHITE)
    c.add([P((-17, 68), (17, 68), (16, 61), (-16, 61)), P((8, 66), (18, 64), (20, 40), (11, 41))], RED).add([R(-20, 90, 20, 94), R(-13, 92, 13, 108)], NAVY)
    c.add([E(-5, 83, 2), E(5, 83, 2), E(0, 52, 2.4), E(0, 42, 2.4)], INK, 0.4).add(P((0, 80), (0, 75), (17, 75)), ORANGE, 0.8)


@popup(190, 176)
def tent(c):
    roof, wall = P((-86, 88), (0, 152), (86, 88)), P((-74, 0), (74, 0), (80, 90), (-80, 90))
    c.add(wall, CREAM)
    c.add([P((x * 0.92, 0), ((x + 15) * 0.92, 0), (x + 15.6, 90), (x, 90)) for x in np.arange(-78, 70, 31.2)], CORAL, inside=wall, flat=True)
    c.add(P((-22, 0), (22, 0), (0, 72)), PLUM, 1.6)
    c.add(roof, RED)
    c.add([P((x, 86), (x + 17, 86), (0, 154)) for x in (-69, -34, 0, 34)], CREAM, inside=roof, flat=True)
    c.add([E(-79 + i * 17.6, 88, 9.4, 9) for i in range(10)], MUSTARD)
    c.add(L(3, (0, 148), (0, 174)), BROWN).add(P((0, 175), (0, 161), (26, 168)), TEAL)


@popup(236, 250)
def bigwheel(c):
    cx, cy, r = 0, 134, 88
    c.add([L(6, (0, cy), (-52, 0)), L(6, (0, cy), (52, 0)), L(4, (-34, 46), (34, 46))], BROWN)
    t = np.linspace(0, TAU, 80)
    ring = lambda q, w: L(w, *[(cx + q * math.cos(a), cy + q * math.sin(a)) for a in t])
    c.add([L(2.6, (cx, cy), (cx + r * math.cos(a), cy + r * math.sin(a))) for a in np.arange(8) * TAU / 8 + 0.2] + [ring(r, 5), ring(r * 0.62, 3)], CREAM)
    for i, a in enumerate(np.arange(8) * TAU / 8 + 0.2):
        x, y = cx + r * math.cos(a), cy + r * math.sin(a)
        c.add([P((x - 13, y - 4), (x + 13, y - 4), (x + 9, y - 20), (x - 9, y - 20))], (RED, MUSTARD, TEAL, CORAL)[i % 4], 1.6)
        c.add([P((x - 15, y + 2), (x + 15, y + 2), (x, y + 13))], WHITE, 1.0)
    c.add(starred(cx, cy, 17, 8, 0.6), RED).add(E(cx, cy, 7), MUSTARD, 1)


@popup(124, 50)
def fence(c):
    c.add([R(-58, 14, 58, 20), R(-58, 30, 58, 36)], SAND)
    for x in range(-50, 55, 20):
        c.add(P((x - 6, 0), (x + 6, 0), (x + 6, 38), (x, 46), (x - 6, 38)), CREAM, 1.6)


@popup(116, 66)
def bush(c):
    c.add([blob(-26, 18, 28, 24, 9), blob(28, 16, 26, 22, 9)], MOSS).add([blob(0, 28, 34, 32, 11), R(-50, 0, 50, 6)], GREEN)
    for x, y in ((-30, 24), (-6, 40), (14, 28), (34, 18), (-14, 16)):
        c.add(blob(x, y, 5, 5, 5), PINK, 1).add(E(x, y, 1.8), MUSTARD, 0.4)


@popup(90, 58)
def flowers(c):
    for x, h, col in ((-32, 32, CORAL), (-16, 46, MUSTARD), (2, 36, PINK), (18, 48, RED), (34, 30, LILAC)):
        c.add(L(2.4, (x * 0.8, 0), (x, h)), PINE, 1).add(leaf(x * 0.86, 0, h * 0.6, 7, 8), GREEN, 1.2).add(blob(x, h, 9, 9, 6, 0.2), col, 1.6).add(E(x, h, 3), CREAM, 0.6)


@popup(90, 52)
def stones(c):
    c.add(P((-40, 0), (-34, 20), (-16, 32), (2, 24), (8, 0)), GREY).add(P((-6, 0), (0, 26), (18, 38), (34, 24), (40, 0)), (150, 154, 168)).add(P((-34, 20), (-16, 32), (-20, 16)), WHITE, 0.4, flat=True)


@popup(196, 80)
def cloud1(c):
    c.add([E(-50, 26, 40, 24), E(52, 24, 38, 22), E(0, 26, 60, 24)], SKY).add([E(-34, 38, 32, 28), E(16, 42, 38, 33), E(56, 28, 28, 20), E(-66, 24, 24, 17), R(-66, 8, 60, 28)], WHITE)


@popup(140, 60)
def cloud2(c):
    c.add([E(-24, 28, 28, 24), E(16, 30, 30, 26), E(44, 20, 22, 14), E(-46, 18, 20, 13), R(-46, 6, 46, 20)], WHITE)


@popup(150, 150)
def sun(c):
    c.add(starred(0, 75, 72, 14, 0.70), ORANGE).add(starred(0, 75, 64, 14, 0.74, turn=0.2), MUSTARD).add(E(0, 75, 40), (246, 206, 104))
    c.add([E(-14, 82, 4, 5), E(14, 82, 4, 5)], BROWN, flat=True).add([E(-24, 68, 7, 5), E(24, 68, 7, 5)], CORAL, flat=True)
    c.add(L(3, *[(x, 66 - 9 * math.cos(x / 14 * 1.4)) for x in range(-13, 14, 2)]), BROWN, flat=True)


@popup(120, 130)
def moon(c):
    t = np.linspace(0.55, TAU - 0.55, 60)
    a = [(6 + 52 * math.cos(q), 65 + 52 * math.sin(q)) for q in t]
    t = np.linspace(TAU - 0.92, 0.92, 50)
    b = [(26 + 42 * math.cos(q), 65 + 40 * math.sin(q)) for q in t]
    c.add(P(*a, *b), (246, 226, 160)).add(L(3, (-30, 76), (-25, 72), (-20, 76)), BROWN, flat=True).add(E(-26, 56, 5, 4), CORAL, flat=True)


@popup(108, 154)
def balloon(c):
    c.add([L(1.6, (-22, 64), (-10, 28)), L(1.6, (22, 64), (10, 28)), L(1.6, (0, 60), (0, 28))], BROWN, 0.6)
    env = E(0, 104, 48)
    c.add([env, P((-34, 72), (34, 72), (13, 52), (-13, 52))], RED)
    for x, w, col in ((0, 14, CREAM), (-31, 9, MUSTARD), (31, 9, MUSTARD)):
        c.add(E(x, 104, w, 50), col, 1.2, inside=E(0, 104, 46))
    c.add(P((-12, 28), (12, 28), (9, 8), (-9, 8)), BROWN).add(R(-14, 26, 14, 31), SAND, 1)


@popup(70, 34, 1.2)
def birds(c):
    for x, y, s in ((-16, 12, 1), (18, 20, 0.7)):
        c.add(P((x - 16 * s, y + 10 * s), (x - 5 * s, y + 9 * s), (x, y), (x + 5 * s, y + 9 * s), (x + 16 * s, y + 10 * s), (x + 4 * s, y - 2 * s), (x, y - 6 * s), (x - 4 * s, y - 2 * s)), NAVY)


# ---------------------------------------------- what is buried in the ground
@popup(92, 60, 0)
def mole(c):
    c.add(E(0, 28, 42, 26), (62, 44, 52)).add([E(4, 24, 24, 17), E(22, 22, 13, 10)], (120, 104, 124)).add(E(34, 23, 4), PINK).add([L(1.8, (22, 27), (28, 27))], INK, flat=True).add([E(10, 10, 6, 4), E(-6, 10, 6, 4)], PINK, 1)
    c.add([P((-14, 34), (4, 42), (20, 32), (10, 28)), E(-16, 31, 4)], RED)


@popup(60, 60, 0)
def fossil(c):
    t = np.linspace(0, 3.2 * TAU, 160)
    c.add(E(0, 30, 27), SAND)
    c.add(L(2.6, *[((3 + 1.05 * q) * math.cos(q), 30 + (3 + 1.05 * q) * math.sin(q)) for q in t]), BROWN, flat=True)


@popup(52, 26, 0)
def bone(c): c.add([L(6, (-14, 13), (14, 13)), E(-18, 17, 5), E(-18, 9, 5), E(18, 17, 5), E(18, 9, 5)], CREAM)


@popup(40, 56, 0)
def key(c):
    c.add([L(4, (0, 6), (0, 34)), R(0, 6, 9, 10), R(0, 14, 7, 18)], MUSTARD).add([L(4, *[(9 * math.cos(q), 42 + 9 * math.sin(q)) for q in np.linspace(0, TAU, 30)])], MUSTARD)


@popup(44, 40, 0)
def gem(c):
    c.add(P((-18, 24), (-9, 36), (9, 36), (18, 24), (0, 3)), TEAL).add(P((-18, 24), (-7, 24), (0, 3)), SKY, 0, flat=True).add(P((-9, 36), (-7, 24), (7, 24), (9, 36)), (196, 232, 230), flat=True)


@popup(26, 60, 0)
def carrot(c): c.add(P((-9, 56), (9, 56), (1, 4)), ORANGE).add([L(1.3, (-5, 44), (1, 43)), L(1.3, (0, 32), (5, 33)), L(1.3, (-3, 22), (1, 22))], (180, 84, 30), flat=True)


# ---------------------------------------------- what Pip meets
@popup(78, 78, 0)
def crate(c):
    c.add(R(-35, 4, 35, 74), (206, 152, 96)).add([L(1.2, (-35, y), (35, y)) for y in range(10, 74, 5)], (190, 134, 80), flat=True)
    c.add([R(-35, 4, -26, 74), R(26, 4, 35, 74)], (184, 124, 72), 1.2).add([R(-35, 65, 35, 74), R(-35, 4, 35, 13)], (184, 124, 72), 1.2)
    c.add([L(9, (-24, 15), (24, 63))], (196, 138, 82), 1.6).add(R(-10, 4, 10, 74), (240, 220, 172), 1.0)
    c.add([P((0, 58), (-7, 48), (-2.5, 48), (-2.5, 36), (2.5, 36), (2.5, 48), (7, 48))], RED, flat=True)
    c.add([E(-30.5, 69.5, 2), E(30.5, 69.5, 2), E(-30.5, 8.5, 2), E(30.5, 8.5, 2)], MUSTARD, 0.6)


@popup(52, 48, 1.2)
def square(c):
    a, b, m = (-22, 4), (22, 4), (0, 22)
    c.add(R(-22, 4, 22, 44), (122, 78, 176))
    c.add(P(a, b, m), (84, 48, 128), 0, flat=True).add(P(b, (22, 44), m), (104, 62, 152), 0, flat=True).add(P((-22, 44), (22, 44), m), (160, 116, 206), 0, flat=True)
    c.add([P((-22, 44), (-6, 44), (-22, 30)), P((22, 44), (6, 44), (22, 30))], (96, 54, 142), 1.6)


@popup(34, 34, 1.0)
def spike(c):
    c.add(P((-14, 3), (0, 3), (0, 30)), (226, 62, 50), 0).add(P((0, 3), (14, 3), (0, 30)), (150, 28, 38), 0)
    c.add([L(1.1, (-9.5, 11), (0, 9)), L(1.1, (-5.5, 19), (0, 17.5))], (250, 190, 160), flat=True).add([L(1.1, (9.5, 11), (0, 9)), L(1.1, (5.5, 19), (0, 17.5))], (204, 74, 70), flat=True)


@popup(46, 46, 1.2)
def star(c):
    c.add(starred(0, 22, 19, 5, 0.50), (238, 178, 44))
    for i in range(5):
        a = math.pi / 2 + i * TAU / 5
        c.add(P((0, 22), (19 * math.cos(a), 22 + 19 * math.sin(a)), (9.5 * math.cos(a + 0.628), 22 + 9.5 * math.sin(a + 0.628))), (255, 226, 122), 0, flat=True)


@popup(50, 50, 0)
def pip(c):
    """The paper ball from the side it rolls on: eight gores, light and dark green, one of them cream."""
    disc = E(0, 25, 22)
    c.add(disc, (44, 178, 138))
    for i in range(8):
        a = i * TAU / 8
        q = [(24 * math.cos(a + t), 25 + 24 * math.sin(a + t)) for t in np.linspace(0, TAU / 8, 8)]
        c.add(P((0, 25), *q), ((44, 178, 138), (112, 214, 172))[i % 2] if i != 2 else (250, 236, 190), 0, inside=disc, flat=True)
    c.add([L(0.8, (0, 25), (22 * math.cos(i * TAU / 8), 25 + 22 * math.sin(i * TAU / 8))) for i in range(8)], (20, 120, 92), flat=True)
    c.add(E(0, 25, 5.4), (250, 236, 190), 0.8).add(starred(0, 25, 3.6), RED, flat=True)


@popup(230, 214)
def home(c):
    """The gate at the end of a level."""
    c.add([R(-84, 0, -52, 128), R(52, 0, 84, 128)], CREAM)
    for x in (-68, 68):
        c.add([R(x - 16, y, x + 16, y + 9) for y in range(12, 124, 24)], CORAL, inside=R(-84, 0, 84, 128), flat=True)
        c.add([R(x - 20, 122, x + 20, 134)], MUSTARD).add(P((x - 23, 132), (x + 23, 132), (x, 176)), TEAL).add(L(2, (x, 174), (x, 196)), BROWN, 1).add(P((x, 197), (x, 185), (x + 20, 191)), RED, 1)
    t = np.linspace(0, math.pi, 30)
    arch = [(66 * math.cos(q), 112 + 58 * math.sin(q)) for q in t]
    c.add(P(*arch, *[(50 * math.cos(q), 108 + 42 * math.sin(q)) for q in t[::-1]]), RED)
    c.add([E(58 * math.cos(q), 111 + 50 * math.sin(q), 3.4) for q in np.linspace(0.2, math.pi - 0.2, 9)], MUSTARD, 0.8)
    c.add(E(0, 170, 19), MUSTARD).add(starred(0, 170, 14), WHITE, 1.2)
    for i, x in enumerate(np.linspace(-46, 46, 7)):
        y = 116 - 13 * (1 - (x / 46) ** 2)
        c.add(P((x - 6.5, y), (x + 6.5, y), (x, y - 14)), (RED, TEAL, MUSTARD)[i % 3], 1)


def sheet():
    items = [(n, w, h, f()) for n, (w, h, f) in S.items()]
    items.sort(key=lambda i: -i[3].shape[0])
    wide, x, y, row = 2048, 0, 0, 0
    at = {}
    for n, w, h, a in items:
        H, V = a.shape[1], a.shape[0]
        if x + H > wide:
            x, y, row = 0, y + row + 2, 0
        at[n] = (x, y, H, V, w, h)
        x, row = x + H + 2, max(row, V)
    out = np.zeros((y + row, wide, 4))
    for n, w, h, a in items:
        X, Y, H, V, _, _ = at[n]
        out[Y:Y + V, X:X + H] = a
    save(to_image(out), 'popups.webp', 88)
    with open(os.path.join(OUT, 'popups.js'), 'w') as f:
        f.write('// Where each pop-up is in popups.webp: x, y, width and height in pixels, then its size in the world.\n// Made by dev/art/pip-roll.py; change that, not this.\nWorkGames.pipRoll = WorkGames.pipRoll || {};\nWorkGames.pipRoll.popups = {\n')
        f.writelines(f"  {n}: [{', '.join(map(str, at[n]))}],\n" for n in sorted(at))
        f.write('};\n')
    # The paper itself: fibres and tooth, repeating.
    n = 512
    g = np.random.default_rng(4)
    a = nd.gaussian_filter(g.standard_normal((n, n)), 0.8, mode='wrap') * 1.4 + nd.gaussian_filter(g.standard_normal((n, n)), 5, mode='wrap') * 5 + nd.gaussian_filter(g.standard_normal((n, n)), 26, mode='wrap') * 20
    f = Image.new('L', (n, n), 0)
    d = ImageDraw.Draw(f)
    for _ in range(420):
        x, y, t, r = g.uniform(0, n), g.uniform(0, n), g.uniform(0, TAU), g.uniform(4, 13)
        for ox in (-n, 0, n):
            for oy in (-n, 0, n):
                d.line([(x + ox, y + oy), (x + ox + r * math.cos(t), y + oy + r * math.sin(t)), (x + ox + 1.6 * r * math.cos(t + 0.5), y + oy + 1.6 * r * math.sin(t + 0.5))], fill=int(g.uniform(30, 110)))
    a = 0.945 + 0.020 * a / a.std() - 0.10 * np.asarray(f, float) / 255
    save(to_image(np.dstack([a] * 3)), 'paper.webp', 70)


# ------------------------------------------------------------------ the cover: the book, standing open
def cover():
    rng = np.random.default_rng(5)
    white = material('card', (0.88, 0.84, 0.74), rough=0.8)

    def stand(name, x, y, size=1.0, lean=0.0, z=0.0, turn=0.0):
        """A pop-up standing on the page at (x, y); its height is its size in the world over 100, times size."""
        w, h, make = S[name]
        a = make()
        a = np.dstack([a[..., :3] ** 2.2, a[..., 3]])
        W, H = w / 100 * size, h / 100 * size
        m = material(name, (1, 1, 1), rough=0.82)
        tex = painted(m, as_image(a, name), box=(-W / 2, 0, W / 2, H), plane='xz', extend='CLIP')
        m.node_tree.links.new(tex.outputs[1], bsdf(m).inputs['Alpha'])
        for d in (0.0, 0.012):
            mesh(name, [(-W / 2, d, 0), (W / 2, d, 0), (W / 2, d, H), (-W / 2, d, H)], [(0, 1, 2, 3)], m, False, (x, y, z), (lean, 0, turn))

    def hills(y, base, amp, colour, seed, scallop=0.0):
        g = np.random.default_rng(seed)
        ph = g.uniform(0, TAU, 3)
        xs = np.linspace(-6.2, 6.2, 260)
        top = [base + amp * (0.6 * math.sin(x * 0.8 + ph[0]) + 0.3 * math.sin(x * 1.9 + ph[1])) + scallop * abs(math.sin(x * 9)) for x in xs]
        m = bumpy(material(f'hill{seed}', tuple((c / 255) ** 2.2 for c in colour), rough=0.85), 60, 0.25, 0.01)
        extrude([(-6.2, 0)] + list(zip(xs, top)) + [(6.2, 0)], 0.03, m, (0, y, 0), (math.pi / 2, 0, 0), 0.006)

    # The upright page: a printed sky.
    w, h = 1800, 900
    y, x = np.mgrid[0:h, 0:w]
    a = np.ones((h, w, 3)) * np.array([150, 206, 214]) / 255
    cream = smooth(0.15, 1.0, y / h)[..., None]
    a = a * (1 - cream) + np.array([252, 232, 190]) / 255 * cream
    r, t = np.hypot(x - 1230, y - 420), np.arctan2(y - 420, x - 1230)
    a = np.where(((np.sin(t * 16) > 0) & (r > 100))[..., None], a * (1 - 0.35 * np.exp(-r / 520))[..., None] + np.array([255, 226, 140]) / 255 * (0.35 * np.exp(-r / 520))[..., None], a)
    a = a * (1 + 0.02 * noise(w, h, 6, 3, 3)[..., None])
    m = material('sky', (1, 1, 1), rough=0.85)
    painted(m, as_image(a**2.2, 'sky'), box=(-6.6, 0, 6.6, 6.6), plane='xz')
    mesh('sky', [(-6.6, 0, 0), (6.6, 0, 0), (6.6, 0, 6.6), (-6.6, 0, 6.6)], [(0, 1, 2, 3)], m, False, (0, 2.6, 0), (-0.05, 0, 0))
    # The page it stands on: a meadow with a path.
    w, h = 1800, 1000
    y, x = np.mgrid[0:h, 0:w]
    a = np.ones((h, w, 3)) * np.array(GREEN) / 255
    stripe = np.sin((y + 26 * np.sin(x / 130)) / 17) > 0.2
    a = np.where(stripe[..., None], a, a * 0.93)
    path = np.abs(y - (560 + 120 * np.sin(x / 330 + 0.6)))
    a = np.where((path < 118)[..., None], np.array([184, 206, 120]) / 255, a)
    a = np.where((path < 100)[..., None], np.array([240, 214, 160]) / 255, a)
    a = a * (1 + 0.02 * noise(w, h, 6, 3, 4)[..., None])
    m = material('page', (1, 1, 1), rough=0.85)
    painted(m, as_image(a**2.2, 'page'), box=(-6.6, -4.4, 6.6, 2.7))
    mesh('page', [(-6.6, -4.4, 0), (6.6, -4.4, 0), (6.6, 2.7, 0), (-6.6, 2.7, 0)], [(0, 1, 2, 3)], m, False)
    hills(2.25, 1.55, 0.42, (150, 196, 186), 3)
    hills(1.75, 1.05, 0.36, (112, 172, 140), 4, 0.05)
    hills(1.15, 0.55, 0.24, MOSS, 6, 0.06)
    stand('castle', -1.55, 1.98, 1.12)
    stand('sun', 2.5, 2.42, 1.15, z=2.3)
    stand('cloud1', -3.7, 2.32, 1.0, z=3.1)
    stand('cloud2', 0.75, 2.20, 0.95, z=3.05)
    stand('balloon', 0.95, 1.6, 0.82, z=1.75)
    stand('windmill', 3.15, 1.35, 1.05, z=0.2)
    stand('oak', -3.75, 0.95, 1.22)
    stand('poplar', -2.75, 1.05, 1.15, z=0.1)
    stand('cottage', 4.6, 0.55, 1.2)
    stand('toadstool', -2.9, -0.55, 0.95)
    stand('mushrooms', -2.05, -0.75, 0.8)
    stand('bush', 2.35, 0.55, 0.95)
    stand('fence', 1.2, 0.72, 0.9)
    stand('flowers', 2.75, -0.95, 0.9)
    stand('sunflower', 3.45, -0.55, 1.05)
    stand('sunflower', 3.95, -0.85, 0.85)
    stand('flowers', -3.9, -1.5, 1.0)
    # Gold stars on threads.
    foil = material('foil', (0.95, 0.62, 0.12), rough=0.28, metal=0.9)
    thread = material('thread', (0.75, 0.70, 0.60), rough=0.8)
    for x, y, z, s, q in ((-0.62, 0.25, 2.35, 0.21, 0.4), (0.38, 0.05, 2.72, 0.24, -0.3), (1.36, -0.05, 2.22, 0.21, 0.5)):
        pts = [((s if i % 2 == 0 else s * 0.5) * math.cos(math.pi / 2 + i * math.pi / 5), (s if i % 2 == 0 else s * 0.5) * math.sin(math.pi / 2 + i * math.pi / 5)) for i in range(10)]
        v = [(a, b, 0) for a, b in pts] + [(0, 0, s * 0.3), (0, 0, -s * 0.3)]
        mesh('star', v, [(i, (i + 1) % 10, 10) for i in range(10)] + [((i + 1) % 10, i, 11) for i in range(10)], foil, False, (x, y, z), (math.pi / 2, 0, q))
        tube([(x, y, z + s), (x, y, 7)], 0.006, thread)
    # Pip: a paper ball of eight gores, rolling along the path.
    n = 1024
    y, x = np.mgrid[0:512, 0:n]
    i = (x / n * 10).astype(int) % 10
    a = np.where((i % 2 == 0)[..., None], np.array([0.045, 0.46, 0.27]), np.array([0.20, 0.68, 0.42]))
    a = np.where(np.isin(i, (3, 8))[..., None], np.array([0.94, 0.80, 0.48]), a)
    a = np.where((np.abs((x / n * 10) % 1 - 0.0) < 0.03)[..., None], a * 0.55, a)
    a = np.where((np.abs(y - 256) > 218)[..., None], np.array([0.94, 0.80, 0.48]), a)
    m = bumpy(material('pip', (1, 1, 1), rough=0.55, coat=0.15), 40, 0.12, 0.01)
    painted(m, as_image(a * (1 + 0.03 * noise(n, 512, 8, 3, 6)[..., None]), 'pip'))
    c = Vector((0.1, -1.25, 0.66))
    primitive('uv_sphere', m, c, (1.15, 0.5, 0.35), 0.66, segments=96, ring_count=48)
    eye, dark, shine = material('eye', (0.93, 0.92, 0.88), rough=0.5), material('pupil', (0.012, 0.012, 0.02), rough=0.15, coat=1), material('shine', (1, 1, 1), glow=1.0)
    for s in (-1, 1):
        d = Vector((0.10 + s * 0.30, -1.0, 0.26)).normalized()
        q = d.to_track_quat('Z', 'Y').to_euler()
        primitive('cylinder', eye, c + d * 0.655, q, (0.185, 0.215, 0.022), bevel=0.01, radius=1, depth=2, vertices=64)
        e = Vector((0.18 + s * 0.29, -1.0, 0.25)).normalized()
        primitive('cylinder', dark, c + e * 0.695, q, (0.095, 0.118, 0.012), bevel=0.004, radius=1, depth=2, vertices=48)
        f = Vector((0.13 + s * 0.29, -1.0, 0.31)).normalized()
        primitive('cylinder', shine, c + f * 0.715, q, (0.03, 0.035, 0.006), radius=1, depth=2, vertices=24)
    # The table, and the edges of the pages.
    primitive('plane', mottled(material('table', (0.20, 0.08, 0.04), rough=0.35, coat=0.3), (0.12, 0.045, 0.022), (0.30, 0.13, 0.06), 1.5, stretch=(1, 9, 1)), (0, 0, -0.42), scale=20)
    for i in range(7):
        box(white, (13.2 + 0.03 * i, 7.1, 0.035), (0.02 * i, -0.88 - 0.022 * i, -0.022 - 0.045 * i))
    box(material('cover', (0.42, 0.03, 0.03), rough=0.6), (13.9, 7.7, 0.10), (0, -0.95, -0.37), bevel=0.03)
    light('AREA', (-4.2, -5.2, 7.0), 820, (1.0, 0.90, 0.76), 0.8, (0, 0.4, 0.8))
    light('AREA', (5.5, -5, 4.5), 120, (0.70, 0.84, 1.0), 4, (0, 0.5, 1))
    world((0.55, 0.52, 0.50), 0.30)
    camera((0.15, -9.9, 3.75), (0.1, 0.0, 1.30), lens=47, fstop=2.0, focus=(0.1, -1.8, 0.7))
    a = to_float(render(1920, 1080, 150, exposure=0.12, look='AgX - High Contrast'))
    grey = a.mean(2, keepdims=True)
    save(to_image(vignette(np.clip(grey + (a - grey) * 1.32, 0, 1), 0.30, floor=0.62)), 'cover.webp', 85)


{'sheet': sheet, 'cover': cover}[WHAT]()
