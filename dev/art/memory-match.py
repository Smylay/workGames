# The art of Memory Match's Night Garden look: a deck drawn here with a pen of code and stamped in gold
# foil, then photographed in a garden for the cover. See studio.py for how to run it.
#   deck    games/memory-match/deck.webp   twelve faces, 6 to a row, in the order of FACES
#           games/memory-match/foil.css    where the gold is on each of them, for the glint
#           games/memory-match/back.webp   the back of every card
#   cover   games/memory-match/cover.webp
#   garden  games/memory-match/garden.webp the garden behind the table
import base64
import io

from studio import *
from mathutils import Matrix

W, H = 300, 400  # a card, in the units everything below is drawn in
UP = 3 if QUALITY >= 0.3 else 2  # drawn this much bigger


def spline(pts, closed=False, n=14):
    """A smooth line through the points."""
    p = np.array(pts, float)
    if len(p) < 3:
        return p
    p = np.vstack([p[-1], p, p[0], p[1]]) if closed else np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    t = np.linspace(0, 1, n, endpoint=False)[:, None]
    out = [0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3) for a, b, c, d in zip(p, p[1:], p[2:], p[3:])]
    return np.vstack(out + ([] if closed else [p[-2:-1]]))


class Card:
    def __init__(self, ground, w=W, h=H):
        self.w, self.h, self.ground = w, h, ground
        self.ink = Image.new('RGB', (w * UP, h * UP), ground)
        self.foil = Image.new('L', (w * UP, h * UP), 0)
        self.pens = ImageDraw.Draw(self.ink), ImageDraw.Draw(self.foil)

    def _poly(self, pts, colour, gold):
        q = [(float(x) * UP, float(y) * UP) for x, y in pts]
        if colour is not None:
            self.pens[0].polygon(q, fill=colour)
        self.pens[1].polygon(q, fill=gold)

    def shape(self, pts, colour='gold', both=False, sharp=False, line=0):
        """A filled shape in gold or a colour; both draws its mirror image too, line puts a gold edge on it."""
        q = np.array(pts, float) if sharp else spline(pts, True)
        for m in ((0, 1) if both else (0,)):
            r = q * [-1, 1] + [self.w, 0] if m else q
            self._poly(r, None if colour == 'gold' else colour, 255 if colour == 'gold' else 0)
            if line:
                self.line(np.vstack([r, r[:1]]), line, raw=True)

    def line(self, pts, w0=2.0, w1=None, both=False, raw=False, colour='gold', swell=False):
        """A pen line that goes from w0 wide to w1, or with swell from nothing to w0 and back."""
        q = np.array(pts, float) if raw else spline(pts)
        d = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]
        n = max(2, int(d[-1] * 1.6))
        t = np.linspace(0, d[-1], n)
        x, y = np.interp(t, d, q[:, 0]), np.interp(t, d, q[:, 1])
        k = t / max(d[-1], 1e-6)
        w = np.sin(np.pi * k) ** 0.6 * w0 + 0.3 if swell else w0 + ((w0 if w1 is None else w1) - w0) * k
        for m in ((0, 1) if both else (0,)):
            for a, b, r in zip(self.w - x if m else x, y, w / 2):
                box = [(a - r) * UP, (b - r) * UP, (a + r) * UP, (b + r) * UP]
                if colour != 'gold':
                    self.pens[0].ellipse(box, fill=self.ground if colour == 'cut' else colour)
                self.pens[1].ellipse(box, fill=255 if colour == 'gold' else 0)

    def dot(self, x, y, r, colour='gold', both=False, line=0):
        for a in ((x, self.w - x) if both else (x,)):
            box = lambda r: [(a - r) * UP, (y - r) * UP, (a + r) * UP, (y + r) * UP]
            if line:
                self.pens[1].ellipse(box(r + line), fill=255)
            if colour != 'gold':
                self.pens[0].ellipse(box(r), fill=self.ground if colour == 'cut' else colour)
            self.pens[1].ellipse(box(r), fill=255 if colour == 'gold' else 0)

    def leaf(self, x, y, a, size, colour='gold', both=False, wide=0.32, vein=True, line=0):
        """A pointed leaf that grows from (x, y) in the direction a (0 is up, clockwise)."""
        t = np.linspace(0, 1, 26)
        half = np.sin(np.pi * t**0.8) ** 0.9 * wide * size / 2
        bend = np.sin(t * np.pi) * size * 0.06
        pts = np.vstack([np.c_[bend + half, -t * size], np.c_[bend - half, -t * size][::-1]])
        c, s = math.cos(a), math.sin(a)
        put = lambda q: np.c_[x + q[:, 0] * c - q[:, 1] * s, y + q[:, 0] * s + q[:, 1] * c]
        self.shape(put(pts), colour, both, sharp=True, line=line)
        if vein:
            self.line(put(np.c_[bend, -t * size][2:-4]), size * 0.03 + 0.5, 0.4, both, raw=True, colour='cut' if colour == 'gold' else 'gold')

    def sprig(self, pts, size=16, n=7, both=False, colour='gold', w=1.8, wide=0.34):
        """A stem with leaves down both sides, smaller towards its tip."""
        q = spline(pts)
        self.line(pts, w, 0.8, both)
        for i in range(n):
            k = (i + 1) / (n + 0.6)
            j = min(len(q) - 2, int(k * len(q)))
            d = q[j + 1] - q[j]
            a = math.atan2(d[0], -d[1])
            self.leaf(*q[j], a + (0.85 if i % 2 else -0.85), size * (1.15 - 0.6 * k), colour, both, wide)
        d = q[-1] - q[-3]
        self.leaf(*q[-1], math.atan2(d[0], -d[1]), size * 0.6, colour, both, wide)

    def star(self, x, y, r, both=False):
        """A four-pointed twinkle."""
        t = np.arange(8) * TAU / 8
        k = np.where(np.arange(8) % 2, 0.20, 1.0) * r
        self.shape(np.c_[x + np.sin(t) * k, y - np.cos(t) * k], both=both, sharp=True)

    def frame(self):
        for inset, w, r in ((9, 2.6, 13), (15, 0.9, 9)):
            a, b, c, d = inset, inset, self.w - inset, self.h - inset
            t = np.linspace(0, math.pi / 2, 12)
            q = [(c - r + r * math.sin(u), b + r - r * math.cos(u)) for u in t] + [(c - r + r * math.cos(u), d - r + r * math.sin(u)) for u in t]
            q += [(a + r - r * math.sin(u), d - r + r * math.cos(u)) for u in t] + [(a + r - r * math.cos(u), b + r - r * math.sin(u)) for u in t]
            self.line(q + q[:1], w, raw=True)

    def finish(self, seed=0):
        """Press the gold in and print the rest: the finished card and its foil mask."""
        k = UP
        m = np.asarray(self.foil, float) / 255
        ink = np.asarray(self.ink, float) / 255
        h, w = m.shape
        g = noise(w, h, 90 * k, 4, seed)
        grain = noise(w, h, 1.4 * k, 2, seed + 1)
        # Card stock: a little uneven, darker towards the edges.
        y, x = np.mgrid[0:h, 0:w]
        edge = np.hypot((x / w - 0.5) * 1.1, y / h - 0.5)
        stock = ink * (1.06 + 0.05 * g + 0.035 * grain - 0.55 * np.clip(edge - 0.25, 0, 1))[..., None]
        # Colours are enamel: rounded at their edges, next to the gold.
        flat = np.abs(ink - np.array(self.ground) / 255).sum(2) > 0.02
        dome = nd.gaussian_filter((flat & (m < 0.5)).astype(float), 3.2 * k)
        gy, gx = np.gradient(dome)
        stock += (np.clip(-(gx + gy) * 9 * k, -0.35, 0.5) * flat)[..., None] * np.array([1.0, 0.98, 0.9])
        # Gold: pressed metal under a warm lamp, its bands bent by the relief and by the paper below.
        high = nd.gaussian_filter(m, 1.0 * k) * 1.6 + nd.gaussian_filter(m, 0.35 * k) * 0.5
        gy, gx = np.gradient(high)
        bend = np.clip((-gx - gy) * 2.0 * k, -1, 1)
        band = 0.5 + 0.22 * np.sin((x * 0.55 + y) / (95 * k) * TAU / 2 + g * 1.5) + 0.05 * grain + bend * 0.62
        ramp = np.array([[0.24, 0.11, 0.03], [0.56, 0.32, 0.09], [0.86, 0.60, 0.22], [0.99, 0.84, 0.46], [1.0, 0.97, 0.80]])
        band = np.clip(band, 0, 1) * 4
        gold = np.dstack([np.interp(band, range(5), ramp[:, i]) for i in range(3)])
        press = nd.gaussian_filter(m, 1.6 * k)
        stock *= (1 - 0.45 * np.clip(nd.shift(press, (1.2 * k, 1.0 * k)) - m, 0, 1))[..., None]
        out = stock * (1 - m[..., None]) + gold * m[..., None]
        return np.clip(out, 0, 1), m


NIGHT, PLUM, PINE, TEAL, WINE, SLATE = (15, 21, 52), (44, 16, 54), (10, 42, 36), (6, 44, 58), (56, 12, 34), (24, 28, 44)


def ground_sprigs(c, colour='gold'):
    c.sprig([(150, 374), (118, 368), (84, 356), (46, 332)], 20, 6, True, colour)
    c.sprig([(150, 374), (122, 380), (84, 379), (44, 372)], 14, 6, True, colour)


def moon():
    c = Card(NIGHT)
    c.dot(150, 178, 92)
    c.dot(192, 172, 76, 'cut')
    for r in range(24):
        t = TAU * r / 24 + 0.13
        c.line([(150 + 106 * math.cos(t), 178 + 106 * math.sin(t)), (150 + (126 if r % 2 else 117) * math.cos(t), 178 + (126 if r % 2 else 117) * math.sin(t))], 2.2, 0.6)
    # A sleeping face on the inside of the crescent.
    c.line([(98, 164), (106, 171), (117, 166)], 2.4, 1.2, colour='cut')
    for x, y in ((99, 170), (106, 175), (113, 172)):
        c.line([(x, y), (x - 2, y + 6)], 1.6, 0.6, colour='cut')
    c.line([(104, 214), (112, 217), (121, 211)], 2.2, 1.0, colour='cut')
    c.line([(92, 148), (102, 143), (114, 147)], 2.0, 0.8, colour='cut')
    c.dot(92, 196, 8, (232, 150, 96))
    c.star(196, 150, 22); c.star(226, 200, 13); c.star(188, 218, 10); c.star(214, 118, 7)
    for x, y, r in ((60, 62, 2.6), (238, 74, 2.2), (246, 270, 2.6), (52, 284, 2), (150, 44, 2.6), (206, 180, 2), (92, 316, 2), (214, 308, 2)):
        c.dot(x, y, r)
    for y, s in ((322, 1), (342, 0.72)):
        c.shape([(150 - 96 * s, y + 8), (150 - 84 * s, y - 6), (150 - 56 * s, y - 8), (150 - 36 * s, y - 24 * s), (150, y - 28 * s), (150 + 30 * s, y - 18 * s), (150 + 60 * s, y - 14), (150 + 92 * s, y + 2), (150 + 96 * s, y + 8), (150, y + 12)], (70, 86, 150) if s == 1 else (104, 124, 190), line=1.8)
    return c


def flower(c, x, y, r, petals, colour, turn=0.0, wide=0.62, heart=(250, 206, 90), line=1.6, notch=False):
    for i in range(petals):
        c.leaf(x, y, turn + TAU * i / petals, r, colour, wide=wide, line=line)
    c.dot(x, y, r * 0.15, heart, line=1.4)


def jasmine():
    c = Card(PINE)
    c.line([(150, 372), (138, 300), (158, 236), (150, 150)], 4.4, 2.2)
    c.line([(146, 262), (196, 236), (222, 190)], 3, 1.6)
    c.line([(150, 300), (104, 284), (76, 236)], 3, 1.6)
    for x, y, a, s in ((142, 326, 1.2, 58), (140, 330, -1.3, 58), (152, 240, -1.1, 46), (190, 240, 1.9, 44), (106, 286, -2.0, 42), (152, 200, 1.2, 40), (82, 250, 1.0, 34)):
        c.leaf(x, y, a, s, (48, 128, 92), wide=0.44, line=1.6)
    pale = (246, 242, 224)
    flower(c, 150, 124, 62, 5, pale, 0.1, 0.60)
    flower(c, 226, 176, 40, 5, pale, 0.5, 0.60)
    flower(c, 74, 218, 44, 5, pale, -0.2, 0.60)
    for x, y, a in ((212, 262, 0.9), (92, 318, -0.8), (102, 170, -0.4)):
        c.line([(x - 12 * math.sin(a), y + 12 * math.cos(a)), (x, y)], 1.8)
        c.leaf(x, y, a, 26, pale, wide=0.5, line=1.4)
    for x, y, r in ((52, 80, 9), (246, 84, 11), (250, 316, 8), (46, 344, 6)):
        c.star(x, y, r)
    return c


def bleeding():
    c = Card(WINE)
    c.line([(60, 372), (58, 250), (92, 130), (170, 74), (256, 92)], 5, 1.8)
    for x, y, a, s in ((58, 330, 0.9, 62), (58, 330, -0.75, 34), (62, 260, 1.0, 58), (72, 206, -0.7, 36), (60, 360, 1.35, 74)):
        c.leaf(x, y, a, s, (40, 110, 80), wide=0.42, line=1.6)
    for x, y, s in ((112, 118, 1.0), (152, 96, 1.08), (194, 86, 0.92), (230, 90, 0.68)):
        drop = 34 * s
        c.line([(x, y - 14), (x + 1, y), (x, y + drop)], 1.8)
        t = np.linspace(0, TAU, 60)
        hx, hy = 16 * np.sin(t) ** 3, -(13 * np.cos(t) - 5 * np.cos(2 * t) - 2 * np.cos(3 * t) - np.cos(4 * t))
        k = 2.0 * s
        cy = y + drop + 14 * k
        c.shape(np.c_[x + hx * k, cy + hy * k], (236, 78, 122), sharp=True, line=2.0)
        c.shape([(x, cy + 14 * k), (x - 5 * k, cy + 22 * k), (x - 2 * k, cy + 27 * k), (x, cy + 24 * k), (x + 2 * k, cy + 27 * k), (x + 5 * k, cy + 22 * k)], (255, 236, 232), line=1.4)
        c.line([(x - 9 * k, cy - 7 * k), (x - 11 * k, cy - 2 * k), (x - 8 * k, cy + 4 * k)], 2.2 * s, 0.8, colour=(255, 196, 208))
        c.line([(x, cy - 7 * k), (x, cy + 10 * k)], 1.4, 0.8)
    for x, y, r in ((238, 236, 12), (212, 330, 9), (254, 300, 6), (60, 66, 10), (112, 52, 6)):
        c.star(x, y, r)
    return c


def dragonfly():
    c = Card(TEAL)
    c.sprig([(40, 372), (52, 300), (40, 232), (54, 170)], 22, 9, True)
    for y, a, s in ((146, 1.30, 118), (160, 1.86, 104)):
        c.leaf(150, y, a, s, (120, 214, 222), True, 0.27, line=2.2)
        for k in np.linspace(0.3, 0.88, 7):
            px, py = 150 + math.sin(a) * s * k, y - math.cos(a) * s * k
            w = 11 * math.sin(math.pi * k**0.8)
            c.line([(px - math.cos(a) * w, py - math.sin(a) * w), (px + math.cos(a) * w, py + math.sin(a) * w)], 0.9, both=True)
        c.leaf(150 + math.sin(a) * s * 0.80, y - math.cos(a) * s * 0.80 - 4, a, 13, both=True, vein=False, wide=0.5)
    c.shape([(150, 122), (163, 136), (164, 160), (156, 178), (150, 182), (144, 178), (136, 160), (137, 136)])
    for i in range(9):
        y = 184 + i * 14.5
        w = 6.6 - i * 0.32 + (1.8 if i > 6 else 0)
        c.shape([(150 - w, y), (150 - w * 0.86, y + 12), (150 + w * 0.86, y + 12), (150 + w, y)], 'gold' if i % 2 else (28, 150, 160), line=1.2)
    c.line([(150, 312), (142, 328)], 2.4, 1, both=True)
    c.dot(138, 114, 10, (232, 92, 60), True, 1.8)
    c.dot(150, 120, 8)
    for y in (140, 150, 162):
        c.line([(140, y), (150, y + 5), (160, y)], 1.4, colour='cut')
    c.star(150, 60, 16); c.star(92, 62, 7, True); c.star(150, 350, 9)
    return c


def beetle():
    c = Card(PLUM)
    for pts in ([(112, 168), (78, 142), (64, 104), (74, 86)], [(104, 214), (60, 206), (36, 226), (30, 246)], [(112, 262), (74, 282), (62, 322), (72, 344)]):
        c.line(pts, 6, 2.4, True)
        for x, y in pts[1:3]:
            c.dot(x, y, 4, both=True)
    c.line([(136, 96), (112, 76), (106, 46), (124, 30)], 8, 2.6, True)
    c.line([(110, 62), (124, 58)], 5, 1.4, True)
    c.shape([(150, 82), (172, 88), (176, 106), (150, 116), (124, 106), (128, 88)], (26, 120, 104), line=2.4)
    c.dot(127, 98, 5, 'gold', True)
    c.shape([(150, 108), (186, 114), (200, 140), (190, 158), (150, 164), (110, 158), (100, 140), (114, 114)], (30, 164, 128), line=2.8)
    c.line([(150, 112), (150, 160)], 1.6)
    c.dot(126, 136, 7, 'gold', True); c.dot(126, 136, 3.4, 'cut', True)
    wing = [(148, 168), (110, 166), (92, 196), (92, 240), (108, 288), (148, 322)]
    c.shape(wing, (24, 186, 138), True, line=2.8)
    for k in (0.28, 0.52, 0.76):
        c.line([(150 - (150 - x) * k, 200 + (y - 200) * 0.92) for x, y in ((112, 176), (94, 204), (96, 244), (118, 296))], 1.5, 0.8, True)
    c.dot(120, 206, 9, (246, 196, 74), True, 1.6); c.dot(118, 248, 7, (246, 196, 74), True, 1.6); c.dot(130, 282, 5, (246, 196, 74), True, 1.4)
    c.star(150, 356, 11); c.star(44, 60, 9, True); c.star(44, 372, 5, True); c.star(150, 44, 7)
    return c


def toadstool():
    c = Card(NIGHT)
    def cap(x, y, s, stem):
        c.shape([(x - 12 * s, y), (x - 10 * s, y + stem * 0.5), (x - 17 * s, y + stem), (x + 17 * s, y + stem), (x + 11 * s, y + stem * 0.5), (x + 12 * s, y)], (240, 230, 206), line=2)
        c.shape([(x - 20 * s, y + 13 * s), (x - 14 * s, y + 25 * s), (x, y + 21 * s), (x + 14 * s, y + 25 * s), (x + 20 * s, y + 13 * s), (x, y + 8 * s)], (214, 200, 172), line=1.6)
        t = np.linspace(math.pi, TAU, 40)
        top = np.c_[x + np.cos(t) * 64 * s, y + np.sin(t) * 66 * s]
        low = np.c_[np.linspace(x + 64 * s, x - 64 * s, 30), y + 13 * s * np.sin(np.linspace(0, math.pi, 30))]
        c.shape(np.vstack([top, low]), (214, 46, 44), sharp=True, line=2.6)
        for k in np.linspace(-0.86, 0.86, 13):
            c.line([(x + 62 * s * k, y + 12 * s * math.cos(k * 1.5)), (x + 12 * s * k, y + 3 * s)], 1.0)
        for dx, dy, r in ((-34, -20, 8), (-6, -46, 9), (26, -26, 11), (-10, -16, 6), (47, -9, 6), (12, -8, 4)):
            c.dot(x + dx * s, y + dy * s, r * s, (252, 240, 214), line=1.4)
    c.sprig([(150, 366), (196, 318), (240, 300), (258, 232)], 26, 8)
    c.sprig([(110, 366), (66, 330), (46, 280), (44, 220)], 26, 8)
    cap(214, 258, 0.62, 98)
    cap(82, 288, 0.46, 72)
    cap(150, 178, 1.34, 182)
    c.line([(36, 366), (100, 358), (200, 360), (264, 366)], 4)
    for x in range(40, 264, 9):
        c.line([(x, 368), (x + (x % 5) - 2, 354 - (x * 7 % 11))], 2.0, 0.6)
    c.star(60, 74, 11); c.star(244, 80, 13); c.star(150, 50, 8); c.star(250, 178, 6); c.star(38, 160, 6)
    return c


def snail():
    c = Card(PINE)
    c.leaf(28, 330, 1.42, 250, (46, 132, 84), wide=0.34, line=2.6)
    for k in np.linspace(0.16, 0.84, 9):
        px, py = 28 + 250 * k * math.sin(1.42), 330 - 250 * k * math.cos(1.42)
        w = 36 * math.sin(math.pi * k**0.8)
        c.line([(px, py + 6), (px + 18, py + 6 - w * 0.7)], 1.4, 0.5)
        c.line([(px, py + 6), (px + 18, py + 6 + w * 0.7)], 1.4, 0.5)
    c.shape([(42, 288), (86, 268), (140, 264), (196, 266), (226, 240), (232, 206), (252, 198), (262, 216), (256, 254), (232, 286), (180, 298), (96, 298)], (226, 190, 150), line=2.4)
    c.line([(244, 200), (240, 168), (248, 150)], 3.2, 2); c.line([(254, 202), (264, 176), (274, 164)], 3.2, 2)
    c.dot(248, 148, 5); c.dot(275, 162, 5)
    c.line([(248, 236), (256, 238), (261, 232)], 1.8, 1)
    c.dot(138, 196, 80, (158, 70, 130), line=3)
    t = np.linspace(0, 5.2 * math.pi, 220)
    r = 78 * (1 - t / t[-1]) ** 0.82
    c.line(np.c_[138 + r * np.cos(t + 0.9), 196 + r * np.sin(t + 0.9)], 7, 2.4, raw=True)
    for i in range(34):
        a = 0.9 + i * 0.2 * (1 + i * 0.006)
        rr = 78 * (1 - (a - 0.9) / t[-1]) ** 0.82
        r2 = 78 * (1 - min(1, (a - 0.9 + TAU) / t[-1])) ** 0.82
        c.line([(138 + rr * 0.94 * math.cos(a), 196 + rr * 0.94 * math.sin(a)), (138 + (rr * 0.45 + r2 * 0.55) * math.cos(a + 0.07), 196 + (rr * 0.45 + r2 * 0.55) * math.sin(a + 0.07))], 1.8, 0.5)
    c.sprig([(262, 372), (200, 378), (120, 366), (44, 376)], 15, 11)
    for x, y, k in ((60, 72, 14), (150, 62, 8), (226, 84, 12), (256, 120, 6), (40, 130, 6)):
        c.star(x, y, k)
    return c


def owl():
    c = Card(SLATE)
    c.line([(22, 316), (90, 306), (190, 314), (278, 300)], 11, 6)
    c.line([(60, 308), (40, 280)], 4, 1.4); c.line([(236, 306), (262, 282)], 4, 1.4)
    for x, y, a, s in ((40, 284, -0.4, 34), (262, 284, 0.5, 34), (58, 312, -2.4, 30), (244, 306, 2.4, 30), (28, 318, -1.9, 26)):
        c.leaf(x, y, a, s, (54, 122, 96), wide=0.42, line=1.4)
    c.shape([(150, 318), (122, 372), (150, 384), (178, 372)], (120, 84, 60), line=2)
    for x in (138, 150, 162):
        c.line([(150 + (x - 150) * 0.5, 322), (x, 372)], 1.6)
    c.shape([(150, 72), (196, 84), (214, 130), (218, 210), (196, 284), (150, 312), (104, 284), (82, 210), (86, 130), (104, 84)], (142, 98, 70), line=3)
    c.shape([(150, 168), (186, 192), (188, 250), (150, 304), (112, 250), (114, 192)], (226, 196, 154), line=1.8)
    for row in range(6):
        n = 5 - (row > 3) - (row > 4)
        for i in range(n):
            x, y = 150 + (i - (n - 1) / 2) * 15 + (7 if row % 2 else 0) * (1 if n > 3 else 0), 196 + row * 17
            if abs(x - 150) < 36 - row * 3:
                c.line([(x - 6, y), (x, y + 8), (x + 6, y)], 2.0, 1.4)
    c.shape([(88, 168), (76, 224), (92, 284), (112, 296), (120, 236), (110, 180)], (104, 66, 54), True, line=2.4)
    for i in range(4):
        c.line([(86 + i * 3, 206 + i * 20), (100, 220 + i * 20), (116 - i, 210 + i * 20)], 2.2, 1.2, True)
    c.shape([(100, 100), (92, 56), (124, 80), (150, 104), (128, 112)], (112, 72, 58), True, line=2.2)
    c.dot(119, 132, 31, (232, 206, 164), True, 2.4)
    for i in range(20):
        a = TAU * i / 20
        c.line([(119 + 20 * math.cos(a), 132 + 20 * math.sin(a)), (119 + 29 * math.cos(a), 132 + 29 * math.sin(a))], 1.8, 0.8, True)
    c.dot(119, 132, 17, (250, 176, 40), True, 2); c.dot(119, 132, 9.5, (14, 14, 26), True); c.dot(115.5, 128, 3.2, (255, 255, 255), False); c.dot(177.5, 128, 3.2, (255, 255, 255), False)
    c.shape([(150, 138), (160, 150), (150, 172), (140, 150)], line=0)
    for x in (126, 136, 146):
        c.line([(x, 308), (x, 322)], 5, 4, True)
    c.star(48, 60, 11, True); c.star(38, 150, 6, True); c.star(56, 232, 5, True); c.star(150, 44, 6)
    return c


def moth(c=None, x=150, y=196, s=1.0, plain=False):
    own = c is None
    c = c or Card(PLUM)
    T = lambda pts: [(x + (a - 150) * s, y + (b - 196) * s) for a, b in pts]
    low = (118, 190, 156) if not plain else 'gold'
    up = (164, 220, 176) if not plain else 'gold'
    c.shape(T([(146, 206), (110, 214), (86, 240), (92, 276), (104, 304), (92, 346), (98, 368), (112, 340), (122, 300), (138, 262), (148, 236)]), low, True, line=0 if plain else 2.4 * s)
    c.shape(T([(146, 170), (116, 128), (70, 100), (26, 104), (22, 116), (44, 138), (50, 172), (66, 208), (100, 222), (146, 208)]), up, True, line=0 if plain else 2.6 * s)
    cut = 'cut' if plain else 'gold'
    c.line(T([(144, 176), (112, 142), (72, 114), (30, 108)]), (1.8 if plain else 5) * s, 1.4 * s, True, colour=cut)
    for pts in ([(144, 188), (108, 166), (54, 150)], [(144, 196), (108, 186), (56, 180)], [(144, 202), (112, 206), (76, 208)], [(140, 222), (112, 240), (98, 280)], [(144, 230), (122, 262), (108, 312)]):
        c.line(T(pts), 1.6 * s, 0.7 * s, True, colour=cut)
    ex, ey = T([(88, 152)])[0]
    c.dot(ex, ey, 12 * s, 'gold' if not plain else 'cut', True); c.dot(ex, ey, 8.5 * s, (226, 84, 96) if not plain else 'gold', True); c.dot(ex, ey, 3.6 * s, 'gold' if not plain else 'cut', True)
    ex, ey = T([(106, 246)])[0]
    c.dot(ex, ey, 9 * s, 'gold' if not plain else 'cut', True); c.dot(ex, ey, 6 * s, (226, 84, 96) if not plain else 'gold', True)
    c.shape(T([(150, 150), (161, 164), (161, 204), (156, 246), (150, 258), (144, 246), (139, 204), (139, 164)]), (250, 238, 214) if not plain else 'gold', line=2 * s)
    for k in range(5):
        c.line(T([(141 + k * 0.6, 200 + k * 10), (150, 204 + k * 10), (159 - k * 0.6, 200 + k * 10)]), 1.8 * s, colour=cut)
    c.dot(*T([(150, 146)])[0], 9 * s, (250, 238, 214) if not plain else 'gold', line=1.8 * s)
    c.line(T([(146, 140), (134, 118), (114, 110)]), 2.4 * s, 1 * s, True)
    for k in np.linspace(0.25, 0.95, 7):
        a, b = 146 - 32 * k, 140 - 24 * k - 6 * math.sin(k * 3)
        c.line(T([(a, b), (a + 5, b - 9 * (1.1 - k))]), 1.4 * s, 0.6 * s, True); c.line(T([(a, b), (a - 8, b + 5 * (1.1 - k))]), 1.4 * s, 0.6 * s, True)
    if own:
        c.star(150, 62, 17); c.star(96, 58, 7, True); c.star(48, 262, 9, True); c.star(150, 330, 10); c.star(56, 330, 5, True)
        c.dot(150, 90, 2.4); c.dot(66, 78, 2, both=True); c.dot(40, 220, 2.2, both=True)
    return c


def dahlia():
    c = Card(TEAL)
    c.line([(150, 372), (146, 330), (150, 270)], 5, 4)
    c.leaf(148, 358, -1.15, 84, (40, 124, 100), True, 0.4, line=1.8)
    c.leaf(148, 326, -0.95, 60, (40, 124, 100), True, 0.4, line=1.6)
    rings = [(112, 20, (184, 44, 86)), (94, 18, (212, 64, 98)), (75, 16, (234, 98, 110)), (56, 13, (246, 140, 122)), (38, 10, (252, 184, 142)), (22, 7, (255, 220, 172))]
    for k, (r, n, col) in enumerate(rings):
        for i in range(n):
            c.leaf(150, 170, TAU * (i + (k % 2) * 0.5) / n, r, col, wide=6.4 / n, line=1.5)
    c.dot(150, 170, 6)
    c.star(44, 330, 8, True); c.star(40, 48, 7, True)
    return c


def bat():
    c = Card(NIGHT)
    c.dot(150, 156, 88, (246, 218, 150), line=3.4)
    for x, y, r in ((118, 110, 13), (190, 128, 9), (176, 212, 15), (112, 206, 9), (150, 90, 6)):
        c.dot(x, y, r, (226, 188, 112))
    c.shape([(148, 172), (132, 146), (104, 128), (66, 126), (28, 158), (50, 162), (60, 190), (82, 182), (98, 208), (118, 200), (136, 226), (148, 230)], (88, 58, 128), True, line=2.8)
    for pts in ([(104, 130), (92, 156), (62, 188)], [(104, 130), (104, 166), (98, 204)], [(104, 130), (120, 162), (134, 222)], [(146, 176), (126, 150), (104, 129), (66, 127), (30, 157)]):
        c.line(pts, 2.6, 1.2, True)
    c.shape([(150, 144), (164, 158), (168, 186), (162, 214), (150, 230), (138, 214), (132, 186), (136, 158)], (120, 84, 160), line=2.4)
    c.shape([(136, 146), (128, 112), (146, 130)], (120, 84, 160), True, line=2)
    c.dot(150, 146, 17, (120, 84, 160), line=2.2)
    c.dot(143, 144, 3.4, (255, 214, 90), True); c.line([(145, 154), (150, 156), (155, 154)], 1.6)
    c.line([(145, 230), (143, 240)], 2.4, 1.2, True)
    for x, s in ((46, 1.0), (92, 0.72), (252, 0.9), (206, 0.66)):
        c.sprig([(x, 376), (x + 4, 340), (x - 4, 376 - 92 * s)], 20 * s, 9)
    c.star(48, 60, 10, True); c.star(150, 286, 9); c.star(40, 250, 6, True); c.star(150, 330, 5)
    return c


def lantern():
    c = Card(WINE)
    c.line([(150, 18), (150, 60)], 2.4)
    c.line([(118, 92), (122, 62), (150, 50), (178, 62), (182, 92)], 4)
    for r in range(20):
        a = TAU * r / 20 + 0.157
        c.line([(150 + 102 * math.cos(a), 196 + 118 * math.sin(a)), (150 + (122 if r % 2 else 112) * math.cos(a), 196 + (142 if r % 2 else 130) * math.sin(a))], 2.2, 0.7)
    c.shape([(110, 122), (150, 84), (190, 122)], sharp=True)
    c.shape([(98, 120), (202, 120), (208, 134), (92, 134)], sharp=True)
    c.shape([(104, 136), (196, 136), (206, 268), (94, 268)], (250, 170, 62), sharp=True, line=3)
    c.shape([(118, 146), (182, 146), (188, 260), (112, 260)], (255, 214, 120), sharp=True)
    c.shape([(150, 158), (170, 196), (174, 226), (150, 250), (126, 226), (134, 200), (144, 190)], (242, 92, 36), line=2.2)
    c.shape([(150, 196), (161, 220), (150, 242), (139, 222)], (255, 244, 190))
    c.line([(150, 246), (150, 268)], 5)
    for x in (126,):
        c.line([(x + 1, 136), (x - 5, 268)], 2.6, both=True)
    c.shape([(88, 268), (212, 268), (216, 284), (84, 284)], sharp=True)
    c.shape([(104, 286), (196, 286), (186, 302), (114, 302)], sharp=True)
    c.line([(108, 290), (192, 290)], 1.4, colour='cut'); c.line([(100, 127), (200, 127)], 1.6, colour='cut'); c.line([(92, 276), (208, 276)], 1.6, colour='cut')
    ground_sprigs(c)
    c.star(52, 58, 9, True)
    return c


# In the order they lie on the sheet; the names are the game's own for each face.
FACES = [('star', jasmine), ('heart', bleeding), ('moon', moon), ('bolt', dragonfly), ('gem', beetle), ('drop', toadstool), ('leaf', snail), ('sun', owl), ('note', moth), ('crown', dahlia), ('cloud', bat), ('flame', lantern)]


def back():
    c = Card((12, 32, 44))
    c.frame()
    # One quarter of the pattern, turned to make the rest, for the vines.
    q = Card((12, 32, 44))
    q.line([(150, 350), (112, 340), (70, 350), (42, 326), (52, 296), (78, 300), (76, 322), (62, 320)], 3.4, 1.4, True)
    q.sprig([(60, 330), (36, 290), (40, 240), (64, 206)], 22, 8, True)
    q.sprig([(112, 340), (104, 312), (120, 288), (112, 262)], 16, 6, True)
    q.line([(150, 366), (150, 330)], 2.4, 1.4)
    q.leaf(150, 336, 0, 40, wide=0.46)
    q.leaf(150, 340, 0.7, 30, both=True, wide=0.4)
    q.star(150, 284, 9); q.star(36, 366, 8, True); q.dot(88, 366, 2.4, both=True); q.dot(120, 366, 2.0, both=True); q.dot(28, 210, 2.4, both=True)
    a = np.asarray(q.foil)
    c.foil.paste(Image.fromarray(np.maximum(np.asarray(c.foil), np.maximum(a, a[::-1, ::-1]))))
    c.pens = ImageDraw.Draw(c.ink), ImageDraw.Draw(c.foil)
    c.dot(150, 200, 76, line=0)
    c.dot(150, 200, 73, 'cut')
    c.dot(150, 200, 69)
    c.dot(150, 200, 68, 'cut')
    moth(c, 150, 203, 0.50, True)
    for i in range(28):
        t = TAU * i / 28
        c.dot(150 + 84 * math.cos(t), 200 + 84 * math.sin(t), 1.6 if i % 2 else 2.6)
    return c


def finished(card, seed, w):
    """The card at w pixels wide, with rounded corners: colour and alpha, and its foil."""
    img, m = card.finish(seed)
    size = (w, w * card.h // card.w)
    mask = Image.new('L', (card.w * UP, card.h * UP), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, card.w * UP - 1, card.h * UP - 1], 17 * UP, fill=255)
    small = to_image(img).resize(size, Image.LANCZOS)
    small.putalpha(mask.resize(size, Image.LANCZOS))
    return small, Image.fromarray((m * 255).astype('uint8')).resize(size, Image.LANCZOS)


def faces():
    out = []
    for name, draw in FACES:
        c = draw()
        c.frame()
        out.append(c)
    return out


def deck():
    w, h = 330, 440
    sheet, gold = Image.new('RGBA', (6 * w, 2 * h)), Image.new('L', (6 * w, 2 * h))
    for i, c in enumerate(faces()):
        a, m = finished(c, i, w)
        sheet.paste(a, (i % 6 * w, i // 6 * h))
        gold.paste(m, (i % 6 * w, i // 6 * h))
    save(sheet, 'deck.webp', 84)
    white = Image.new('RGBA', gold.size, (255, 255, 255, 0))
    white.putalpha(gold)
    # A page opened from disk may not use a picture file as a mask, so this one goes inside a stylesheet.
    data = io.BytesIO()
    white.resize((gold.width * 3 // 8, gold.height * 3 // 8), Image.LANCZOS).save(data, 'WEBP', quality=30, alpha_quality=60, method=6)
    with open(os.path.join(OUT, 'foil.css'), 'w') as f:
        f.write('/* Where the gold is on the cards. Written by dev/art/memory-match.py. */\n')
        f.write(f"[data-theme='memory-match-new'] {{\n  --mm-foil: url(data:image/webp;base64,{base64.b64encode(data.getvalue()).decode()});\n}}\n")
    save(finished(back(), 40, w)[0], 'back.webp', 86)


def card_object(texture, foil, loc, rot, scale=1.0, name='card'):
    """A real card, 3 x 4, with real metal where the foil is."""
    m = material(name, (1, 1, 1), rough=0.45)
    t = m.node_tree
    uv = t.nodes.new('ShaderNodeTexCoord')
    a, g = t.nodes.new('ShaderNodeTexImage'), t.nodes.new('ShaderNodeTexImage')
    a.image, g.image = as_image((np.asarray(texture.convert('RGB'), float) / 255) ** 2.2, name), as_image(np.asarray(foil, float) / 255, name + 'foil')
    for n in (a, g):
        t.links.new(uv.outputs['UV'], n.inputs[0])
    t.links.new(a.outputs[0], bsdf(m).inputs['Base Color'])
    t.links.new(g.outputs[0], bsdf(m).inputs['Metallic'])
    r = t.nodes.new('ShaderNodeMapRange')
    r.inputs[3].default_value, r.inputs[4].default_value = 0.5, 0.26
    t.links.new(g.outputs[0], r.inputs[0])
    t.links.new(r.outputs[0], bsdf(m).inputs['Roughness'])
    side = material(name + 'side', (0.65, 0.42, 0.14), rough=0.3, metal=1.0)
    q = []
    for cx, cy, s in ((1.33, 1.83, 0), (-1.33, 1.83, 1), (-1.33, -1.83, 2), (1.33, -1.83, 3)):
        q += [(cx + 0.17 * math.cos((s + k / 8) * math.pi / 2), cy + 0.17 * math.sin((s + k / 8) * math.pi / 2)) for k in range(9)]
    n = len(q)
    v = [(x, y, 0.02) for x, y in q] + [(x, y, -0.02) for x, y in q]
    f = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i + n, (i + 1) % n + n, (i + 1) % n, i) for i in range(n)]
    o = mesh(name, v, f, m, False)
    o.data.materials.append(side)
    for i, face in enumerate(o.data.polygons):
        face.material_index = 0 if i < 2 else 1
    layer = o.data.uv_layers.new(name='UVMap')
    for loop in o.data.loops:
        x, y, _ = o.data.vertices[loop.vertex_index].co
        layer.data[loop.index].uv = (x / 3 + 0.5, y / 4 + 0.5)
    o.location, o.rotation_euler, o.scale = loc, rot, (scale,) * 3
    return o


def blade(mat, base, a, length, wide, droop, rng):
    """One long leaf, arching over."""
    t = np.linspace(0, 1, 12)
    way = np.array([math.cos(a), math.sin(a)])
    out = length * (0.55 * t + 0.25 * t**2) * droop
    up = length * (t - 0.62 * droop * t**2.2)
    w = wide * np.sin(np.pi * np.clip(t * 0.93 + 0.05, 0, 1)) ** 0.8
    side = np.array([-way[1], way[0]])
    v = []
    for k in range(12):
        mid = np.array([base[0] + way[0] * out[k], base[1] + way[1] * out[k], base[2] + up[k]])
        for s in (-1, 0, 1):
            v.append(tuple(mid + np.array([side[0] * s * w[k], side[1] * s * w[k], abs(s) * w[k] * 0.35])))
    f = [(i * 3 + j, i * 3 + j + 1, i * 3 + j + 4, i * 3 + j + 3) for i in range(11) for j in range(2)]
    return mesh('blade', v, f, mat)


def fern(mat, base, a, length, droop):
    """A frond: a stem with smaller leaves down both sides."""
    way, side = np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0])
    at = lambda t: np.array(base) + way * length * (0.5 * t + 0.35 * t * t) * droop + np.array([0, 0, length * (t - 0.6 * droop * t**2.2)])
    v, f = [], []
    for k in range(3, 34):
        t = k / 34
        p, d = at(t), at(t + 0.02) - at(t)
        d /= np.linalg.norm(d)
        size = length * 0.24 * math.sin(math.pi * (t * 0.86 + 0.12)) ** 0.9
        for s in (-1, 1):
            tip = p + side * s * size + d * size * 0.45 - np.array([0, 0, size * 0.18])
            n = len(v)
            v += [tuple(p), tuple((p + tip) / 2 + d * size * 0.12), tuple(tip), tuple((p + tip) / 2 - d * size * 0.12)]
            f.append((n, n + 1, n + 2, n + 3))
    mesh('fern', v, f, mat, False)
    tube([tuple(at(t)) for t in np.linspace(0, 0.98, 10)], length * 0.008, mat)


def garden_scene(cards):
    rng = np.random.default_rng(4)
    greens = [material(f'leaf{i}', c, rough=0.42, sss=0.0, coat=0.25) for i, c in enumerate([(0.012, 0.085, 0.060), (0.018, 0.120, 0.062), (0.010, 0.070, 0.085), (0.030, 0.150, 0.075)])]
    for i in range(150):
        x = rng.uniform(-11, 11)
        y = rng.uniform(1.2, 9)
        blade(greens[i % 4], (x, y, -3.4), rng.uniform(0, TAU), rng.uniform(2.4, 5.2) * (1 + abs(x) * 0.05), rng.uniform(0.18, 0.42), rng.uniform(0.35, 1.0), rng)
    for i in range(34):
        x = rng.choice([-1, 1]) * rng.uniform(2.6, 9.5)
        fern(greens[(i + 1) % 4], (x, rng.uniform(0.6, 5), -3.3), rng.uniform(0, TAU), rng.uniform(3.2, 5.6), rng.uniform(0.6, 1.1))
    for i in range(26):  # close to the lens, at the sides and along the bottom
        s = rng.choice([-1, 1])
        x = s * rng.uniform(4.0, 6.8)
        (fern if i % 2 else lambda m, b, a, l, d: blade(m, b, a, l, 0.26, d, rng))(greens[i % 4], (x, rng.uniform(-3.4, -1), -3.9), math.pi / 2 - s * 1.2 + rng.normal(0, 0.6), rng.uniform(2.0, 3.4), rng.uniform(0.7, 1.1))
    # Night flowers.
    petal, heart = material('petal', (0.42, 0.50, 0.75), rough=0.5, glow=0.12, glow_colour=(0.55, 0.70, 1.0)), material('heart', (1, 0.7, 0.2), glow=2.0)
    for x, y, z, s in ((-4.7, 0.9, -1.0, 0.75), (-6.3, 2.0, 0.7, 0.8), (4.8, 1.0, -1.5, 0.7), (6.2, 1.9, 0.3, 0.85), (-3.4, 1.8, 1.9, 0.55), (3.5, 2.2, 2.2, 0.6), (-7.6, 3, -1.2, 0.8), (7.7, 3, -1.4, 0.8)):
        tilt = Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.pi / 2 - 0.35 + rng.normal(0, 0.2), 4, 'X') @ Matrix.Rotation(rng.uniform(0, 1), 4, 'Z')
        for k in range(5):
            o = blade(petal, (0, 0, 0), TAU * k / 5, s, s * 0.30, 1.5, rng)
            o.matrix_world = tilt
        o = primitive('uv_sphere', heart, segments=16, ring_count=8, radius=s * 0.13)
        o.matrix_world = tilt @ Matrix.Translation((0, 0, 0.05))
    # Fireflies.
    fire = material('fire', (1, 0.8, 0.3), glow=9, glow_colour=(1.0, 0.42, 0.05))
    for i in range(46):
        x, y, z = rng.uniform(-7.5, 7.5), rng.uniform(-2.5, 6), rng.uniform(-2.6, 3.6)
        if cards and abs(x) < 3.4 and y < 0.6:
            continue
        primitive('uv_sphere', fire, (x, y, z), segments=10, ring_count=6, radius=rng.uniform(0.022, 0.045))
        if i % 4 == 0:
            light('POINT', (x, y, z), 14, (1.0, 0.65, 0.2), 0.05)
    moonlight = material('nofog moon', (0, 0, 0), glow=1.6, glow_colour=(0.80, 0.88, 1.0))
    primitive('uv_sphere', moonlight, (0.0, 26, 3.6), segments=64, ring_count=32, radius=5.4)
    in_fog((0.010, 0.036, 0.062), 0.10, 9.5, (0.030, 0.085, 0.16), (-3, 9))
    world((0.006, 0.016, 0.034), 1.0, top=(0.03, 0.07, 0.14))
    light('AREA', (0, 14, 9), 2600, (0.55, 0.72, 1.0), 5, (0, 0, 0))
    light('AREA', (-6, -5, 6), 520, (0.55, 0.75, 1.0), 4, (0, 0, 0))
    camera((0, -11.4, 0.5), (0, 0, 0.05), lens=50, fstop=2.2, focus=(0, -0.9, 0))


def cover():
    drawn = dict((n, d) for n, d in FACES)
    tex = {}
    for i, n in enumerate(['note', 'moon', 'gem', 'sun', 'drop']):
        c = drawn[n]()
        c.frame()
        img, m = c.finish(i)
        tex[n] = to_image(img).resize((900, 1200), Image.LANCZOS), Image.fromarray((m * 255).astype('uint8')).resize((900, 1200), Image.LANCZOS)
    up = math.pi / 2
    card_object(*tex['note'], (0, -0.9, 0.42), (up - 0.05, 0, 0), 0.77, 'c1')
    card_object(*tex['moon'], (-2.15, -0.2, 0.32), (up, 0.16, 0.30), 0.67, 'c2')
    card_object(*tex['drop'], (2.15, -0.2, 0.32), (up, -0.16, -0.30), 0.67, 'c3')
    card_object(*tex['sun'], (-4.15, 0.8, 0.12), (up, 0.30, 0.45), 0.66, 'c4')
    card_object(*tex['gem'], (4.15, 0.8, 0.12), (up, -0.30, -0.45), 0.66, 'c5')
    light('AREA', (-1.5, -7, 4.6), 330, (1.0, 0.80, 0.52), 2.5, (0, 0, 0.3))
    light('AREA', (3, -8, -2.5), 90, (1.0, 0.75, 0.45), 2.0, (0, 0, 0.3))
    garden_scene(True)
    a = to_float(render(1920, 1080, 170, exposure=0.7, look='AgX - High Contrast'))
    grey = a.mean(2, keepdims=True)
    a = np.clip(grey + (a - grey) * 1.25, 0, 1)
    save(to_image(vignette(bloom(a, 0.62, 22, 0.6), 0.45, floor=0.42)), 'cover.webp', 86)


def garden():
    garden_scene(False)
    a = to_float(render(1600, 900, 60, exposure=0.3, look='AgX - High Contrast'))
    a = nd.gaussian_filter(bloom(a, 0.6, 20, 0.7), (3.5 * SCALE, 3.5 * SCALE, 0))
    save(to_image(vignette(a * 0.62, 0.45)), 'garden.webp', 72)


{'deck': deck, 'cover': cover, 'garden': garden}[WHAT]()
