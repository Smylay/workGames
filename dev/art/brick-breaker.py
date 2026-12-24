# The art of Brick Breaker's Cathedral look. See studio.py for how to run it.
#   nave    games/brick-breaker/nave.webp   the stone wall the window is set in, seen straight on
#   cover   games/brick-breaker/cover.webp
# One Blender unit is 40 units of the game's board, so the board is 22 x 15.
from studio import *


def stonework(w, h, ppu, courses=1.0, seed=1):
    """Height and shade of a wall of dressed blocks. Rows from the top."""
    y, x = np.mgrid[0:h, 0:w] / ppu
    row = np.floor(y / courses).astype(int)
    g = np.random.default_rng(seed)
    shift = g.random(200)[row % 200] * 2.2
    length = 1.9
    col = np.floor((x + shift) / length).astype(int)
    fx, fy = (x + shift) / length - col, y / courses - row
    ragged = noise(w, h, ppu * 0.35, 4, seed + 1) * 0.014
    edge = np.minimum(np.minimum(fx, 1 - fx) * length, np.minimum(fy, 1 - fy) * courses) + ragged
    block = g.normal(0, 1, (200, 400))[row % 200, col % 400]
    height = 0.05 * smooth(0.0, 0.07, edge) + block * 0.008 + noise(w, h, ppu * 0.8, 6, seed + 2) * 0.008 + noise(w, h, 3, 2, seed + 3) * 0.0016
    shade = 0.74 + block * 0.09 + noise(w, h, ppu * 1.6, 5, seed + 4) * 0.08 - 0.34 * (1 - smooth(-0.01, 0.05, edge))
    return height, shade


def stone(name, tint, box=None, w=1200, h=600, ppu=60, courses=1.0, seed=1):
    m = material(name, tint, rough=0.86)
    if box:
        height, shade = stonework(w, h, ppu, courses, seed)
        painted(m, as_image(np.clip(shade, 0.05, 1)[..., None] * np.array(tint), name), box=box, plane='xz')
        painted(m, as_image(height, name + 'h'), box=box, plane='xz', bump=1.0)
    else:
        mottled(m, tuple(c * 0.7 for c in tint), tuple(c * 1.15 for c in tint), 3)
        bumpy(m, 14, 0.5, 0.03)
    return m


def arch(x0, x1, spring, segs=14):
    """A pointed arch from (x0, spring) up to its tip and down to (x1, spring)."""
    r = (x1 - x0) * 0.98
    top = math.acos(((x1 - x0) / 2 - (x1 - x0) + r) / r)
    left = [(x0 + r - r * math.cos(top * i / segs), spring + r * math.sin(top * i / segs)) for i in range(segs + 1)]
    return left + [(x0 + x1 - x, z) for x, z in left[-2::-1]]


def nave():
    TINT = (0.42, 0.37, 0.34)
    X0, X1, Z0, Z1 = -11, 33, -2, 17  # what the picture shows
    ppu = 60
    wall = stone('wall', TINT, box=(X0, Z0, X1, Z1), w=int((X1 - X0) * ppu), h=int((Z1 - Z0) * ppu), ppu=ppu)
    plain = stone('plain', TINT)
    lead = material('lead', (0.03, 0.03, 0.035), rough=0.5, metal=0.6)
    win = (0.55, 7.2, 21.45, 13.75)  # the opening
    thick = 1.2

    def slab(x0, z0, x1, z1, y=0.0, mat=wall):
        v = [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1), (x0, y + thick, z0), (x1, y + thick, z0), (x1, y + thick, z1), (x0, y + thick, z1)]
        mesh('slab', v, [(0, 1, 2, 3), (0, 4, 5, 1), (3, 2, 6, 7), (1, 5, 6, 2), (0, 3, 7, 4)], mat, False)

    slab(X0 - 2, win[3], X1 + 2, Z1 + 2)
    slab(X0 - 2, 6.6, win[0], win[3])
    slab(win[2], 6.6, X1 + 2, win[3])
    slab(X0 - 2, Z0 - 2, X1 + 2, 6.9, y=0.55)  # the back of the blind arcade
    # A moulding round the window, stepping back to the glass.
    for off, r, y in [(0.0, 0.13, 0.02), (-0.18, 0.09, 0.25), (-0.3, 0.07, 0.5)]:
        x0, z0, x1, z1 = win[0] - off - 0.14, win[1] - off - 0.1, win[2] + off + 0.14, win[3] + off + 0.1
        tube([(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)], r, plain, closed=True, smooth='POLY')
    box(plain, (win[2] - win[0] + 1.6, 1.1, 0.34), (11, -0.1, win[1] - 0.42), bevel=0.1)  # the sill
    # The blind arcade under the window.
    n, foot, spring, top = 7, 0.6, 3.5, 6.7
    width = 22 / n
    for i in range(-4, n + 4):
        a, b = i * width, (i + 1) * width
        curve = arch(a + 0.34, b - 0.34, spring)
        half = len(curve) // 2
        mid = (a + b) / 2
        left = [(a, foot), (a, top), (mid, top)] + curve[half::-1] + [(a + 0.34, foot)]
        right = [(b, top), (b, foot), (b - 0.34, foot)] + curve[:half - 1:-1] + [(mid, top)]
        for part in (left, right):
            extrude(part, 0.55, wall, loc=(0, 0.55, 0), rot=(math.pi / 2, 0, 0))
        tube([(a + 0.34, 0.0, foot)] + [(x, 0.0, z) for x, z in curve] + [(b - 0.34, 0.0, foot)], 0.10, plain, smooth='POLY')
        tube([(x, 0.3, z) for x, z in arch(a + 0.5, b - 0.5, spring - 0.1)], 0.07, plain, smooth='POLY')
        for x in (a + 0.34, b - 0.34):
            lathe([(0.10, -0.25), (0.15, -0.14), (0.2, 0.0), (0.24, 0.05), (0.24, 0.12), (0, 0.12)], plain, 20, loc=(x, -0.02, spring))
            lathe([(0.24, 0), (0.24, 0.1), (0.16, 0.2), (0.12, 0.32)], plain, 20, loc=(x, -0.02, foot))
        # A little trefoil boss between arches.
        for k in range(3):
            an = math.pi / 2 + TAU * k / 3
            primitive('uv_sphere', plain, (a + math.cos(an) * 0.17, 0.02, 5.95 + math.sin(an) * 0.17), scale=(0.16, 0.09, 0.16), segments=16, ring_count=10)
    # Columns down both sides of the board, a beam across the top, and the plinth.
    for side in (0, 1):
        for dx, r, y in [(-0.42, 0.5, -0.55), (-0.98, 0.34, -0.3), (0.06, 0.29, -0.3)]:
            x = dx if side == 0 else 22 - dx
            lathe([(r * 1.5, -2), (r * 1.5, 0.2), (r * 1.35, 0.35), (r * 1.4, 0.45), (r * 1.12, 0.6), (r, 0.75), (r, 7.0), (r * 1.22, 7.08), (r * 1.22, 7.2), (r, 7.28), (r, 13.7), (r * 1.15, 13.8), (r * 1.3, 14.1), (r * 1.75, 14.5), (r * 1.75, 18)], plain, 40, loc=(x, y, 0))
    box(plain, (60, 1.5, 0.5), (11, -0.4, 14.92), bevel=0.12)
    box(plain, (60, 1.9, 0.5), (11, -0.4, 15.45), bevel=0.16)
    box(plain, (60, 1.0, 2.4), (11, 0.1, -0.72), bevel=0.1)
    # Candles on iron brackets, out past the columns.
    wax = material('wax', (0.9, 0.75, 0.5), rough=0.5, sss=0.6)
    fire = material('fire', (1, 0.55, 0.15), glow=22, glow_colour=(1, 0.5, 0.14))
    for x in (-5.5, 27.5):
        tube([(x, 0.2, 5.4), (x, -0.8, 5.2), (x, -1.0, 5.9)], 0.06, lead)
        tube([(x - 1.1, -1.0, 6.3), (x - 0.6, -1.0, 5.9), (x + 0.6, -1.0, 5.9), (x + 1.1, -1.0, 6.3)], 0.06, lead)
        for dx, z in ((-1.1, 6.3), (0, 5.95), (1.1, 6.3)):
            lathe([(0, 0), (0.24, 0.02), (0.27, 0.1)], lead, 20, loc=(x + dx, -1.0, z))
            lathe([(0.12, 0), (0.12, 0.7), (0.08, 0.74), (0, 0.72)], wax, 20, loc=(x + dx, -1.0, z))
            lathe([(0, 0), (0.06, 0.08), (0.07, 0.16), (0.03, 0.34), (0, 0.46)], fire, 16, loc=(x + dx, -1.0, z + 0.76))
        light('POINT', (x, -2.0, 7.2), 260, (1, 0.55, 0.24), 0.3)
    # Daylight outside: soft clouds behind the glass.
    w, h = 1500, 480
    y, x = np.mgrid[0:h, 0:w]
    t = (y / h)[..., None]
    sky = np.array([0.20, 0.42, 0.72]) * (1 - t) + np.array([0.75, 0.80, 0.78]) * t
    c = noise(w, h, 330, 6, 9) + 0.9 * (y / h) - 0.55 + nd.gaussian_filter(noise(w, h, 40, 4, 10), 1) * 0.10
    lit = np.clip(0.80 + 0.22 * (c - np.roll(c, -14, 0)), 0.55, 1.1)[..., None]
    sky = sky * (1 - smooth(-0.1, 1.1, c)[..., None] * 0.9) + np.array([1.0, 0.94, 0.82]) * lit * smooth(-0.1, 1.1, c)[..., None] * 0.9
    m = material('sky', (0, 0, 0), rough=1)
    painted(m, as_image(np.clip(sky, 0, 1)), into='Emission Color', box=(0, 6.6, 22, 14.2), plane='xz', strength=1.15)
    o = mesh('sky', [(-1, 1.6, 6), (23, 1.6, 6), (23, 1.6, 15), (-1, 1.6, 15)], [(0, 1, 2, 3)], m, False)
    o.visible_diffuse = o.visible_glossy = False
    world((0.10, 0.13, 0.24), 0.75)
    light('AREA', (11, -16, 20), 900, (0.75, 0.8, 1.0), 9, (11, 0, 6))
    light('AREA', (-14, -9, 9), 420, (0.5, 0.6, 1.0), 6, (6, 0, 6))
    ortho(11, 7.5, 42, 30, top=False)
    img = render(2560, 1097, 120, exposure=-0.15)
    save(img, 'nave.webp', 80)


# ------------------------------------------------------------------ the cover
RUBY, COBALT, EMERALD, AMBER, VIOLET, SKY, ROSE = (0.80, 0.03, 0.05), (0.02, 0.10, 0.72), (0.01, 0.46, 0.16), (1.0, 0.50, 0.03), (0.34, 0.04, 0.62), (0.10, 0.52, 0.86), (0.95, 0.26, 0.36)


def rose(size, extent):
    """A rose window: petals in rings, with lead between the pieces. Centred, extent units across."""
    y, x = np.mgrid[0:size, 0:size]
    x, y = ((x + 0.5) / size - 0.5) * extent, (0.5 - (y + 0.5) / size) * extent
    r, a = np.hypot(x, y), np.arctan2(x, y) % TAU
    out, lead = np.zeros((size, size, 3)), np.full((size, size), 9.0)
    g = np.random.default_rng(4)
    # Each ring: outer radius, pieces, how far the outer edge bulges, colours in turn.
    rings = [(0.55, 6, 0.0, [AMBER]), (1.5, 12, 0.28, [RUBY, COBALT]), (2.5, 12, 0.34, [EMERALD, AMBER]), (2.95, 24, 0.0, [SKY, COBALT]),
             (4.4, 24, 0.40, [RUBY, VIOLET, COBALT, AMBER]), (4.9, 48, 0.0, [EMERALD, SKY]), (6.6, 24, 0.5, [COBALT, ROSE]), (9.5, 36, 0.6, [VIOLET, COBALT, RUBY]), (30, 48, 0, [COBALT, EMERALD])]
    inner = np.zeros_like(r)
    for k, (outer, n, bulge, colours) in enumerate(rings):
        slot = a / TAU * n + (0.5 if k % 2 else 0)
        i = np.floor(slot).astype(int) % n
        f = slot - np.floor(slot)
        edge = outer - bulge * (np.abs(f - 0.5) * 2) ** 2
        here = (r >= inner) & (r < edge)
        tint = np.array(colours)[i % len(colours)] * (1 + g.normal(0, 0.16, (n, 1))[i])
        out[here] = tint[here]
        side = np.minimum(f, 1 - f) * TAU / n * r
        lead = np.where(here, np.minimum(np.minimum(side, edge - r), r - inner), lead)
        inner = edge
    streaks = 1 + 0.16 * noise(size, size, size / 22, 5, 5) + 0.08 * noise(size, size, size / 90, 3, 6)
    glow = 0.72 + 0.5 * smooth(0.02, 0.35, lead)
    out = np.clip(out * (streaks * glow)[..., None], 0, 1.2)
    out *= smooth(0.035, 0.055, lead)[..., None]
    return out


def cover():
    E = 20.0
    size = 2048 if QUALITY > 0.5 else 1024
    glass = as_image(np.clip(rose(size, E), 0, 1.2), 'rose')
    stay, fly = material('stay', (0.02, 0.02, 0.02), rough=0.25), material('fly', (0.04, 0.04, 0.04), rough=0.06, coat=1)
    # In place the panes glow with the sun behind them; the flying ones catch less of it.
    painted(stay, glass, into='Emission Color', box=(-E / 2, -E / 2, E / 2, E / 2), strength=1.15)
    painted(fly, glass, into='Emission Color', box=(-E / 2, -E / 2, E / 2, E / 2), strength=0.8)
    painted(fly, glass, into='Base Color', box=(-E / 2, -E / 2, E / 2, E / 2))
    rng = np.random.default_rng(21)
    pts = []
    for lo, hi, n in [(0, 1.1, 22), (1.1, 2.2, 44), (2.2, 3.6, 70), (3.6, 9.5, 150)]:
        r, a = np.sqrt(rng.uniform(lo**2, hi**2, n)), rng.uniform(0, TAU, n)
        pts += list(zip(r * np.cos(a), r * np.sin(a)))
    pts = [p for p in pts if abs(p[0]) < 9.8 and abs(p[1]) < 9.8]
    for (px, py), cell in zip(pts, shards(pts, (-10, -10, 10, 10))):
        r, a = math.hypot(px, py), math.atan2(py, px)
        hole = 2.05 + 0.75 * math.sin(3 * a + 0.6) + 0.5 * math.sin(7 * a)
        mid = np.array([px, py])
        grown = [tuple(mid + (c - mid) * (0.998 if r > 3.6 else 0.988)) for c in cell]
        if r > hole:
            tilt = 0.10 * max(0, 1 - (r - hole) / 1.3)
            o = extrude(grown, 0.05, stay)
            o.rotation_euler = (rng.normal(0, tilt), rng.normal(0, tilt), 0)
            continue
        # Thrown out towards us, the middle furthest.
        out = (1 - r / 3.4) * rng.uniform(2.2, 9.5) + rng.uniform(0.3, 1.2)
        spread = 1.0 + out * rng.uniform(0.16, 0.36)
        shrink = 0.80
        local = [((c[0] - px) * shrink, (c[1] - py) * shrink) for c in grown]
        o = extrude([(x + px, y + py) for x, y in local], 0.06, fly, bevel=0.012)
        turn = Vector((rng.normal(), rng.normal(), rng.normal())).normalized()
        from mathutils import Matrix
        o.matrix_world = Matrix.Translation((px * spread * 1.15 + math.cos(a) * 0.5, py * spread + math.sin(a) * 0.5 - out * 0.05, out)) @ Matrix.Rotation(rng.uniform(0.4, 2.4), 4, turn) @ Matrix.Translation((-px, -py, 0))
    # Tracery: stone rings and spokes in front of the glass, and iron bars.
    rock = material('rock', (0.30, 0.25, 0.23), rough=0.85)
    mottled(rock, (0.18, 0.15, 0.14), (0.42, 0.35, 0.31), 2.5)
    bumpy(rock, 9, 0.6, 0.05)
    ring = lambda r, w, z=0.1: tube([(r * math.cos(TAU * i / 72), r * math.sin(TAU * i / 72), z) for i in range(72)], w, rock, closed=True)
    ring(4.9, 0.20)
    ring(6.75, 0.34)
    ring(7.3, 0.30, 0.35)
    for k in range(12):
        a = TAU * (k + 0.5) / 12
        tube([(math.cos(a) * r, math.sin(a) * r, 0.12) for r in (4.9, 5.8, 6.75)], 0.13, rock)
    # The wall round it.
    ringed = [(7.2 * math.cos(TAU * i / 96), 7.2 * math.sin(TAU * i / 96)) for i in range(97)]
    v, f = [], []
    for x, y in ringed:
        v += [(x, y, 0.5), (x * 5, y * 5, 0.5), (x, y, -1)]
    for i in range(96):
        f += [(3 * i, 3 * i + 1, 3 * i + 4, 3 * i + 3), (3 * i, 3 * i + 3, 3 * i + 5, 3 * i + 2)]
    mesh('wall', v, f, rock, False)
    # The sky behind, the ball, and light.
    sky = material('sky', (0, 0, 0), glow=1.5, glow_colour=(1.0, 0.74, 0.36))
    mesh('sky', [(-30, -30, -5), (30, -30, -5), (30, 30, -5), (-30, 30, -5)], [(0, 1, 2, 3)], sky, False)
    ball = material('ball', (1.0, 0.62, 0.14), rough=0.16, metal=1.0, coat=1, glow=0.42, glow_colour=(1, 0.32, 0.02))
    primitive('uv_sphere', ball, (0.9, -2.0, 6.2), scale=0.78, segments=64, ring_count=32)
    light('POINT', (0, 0, 1.4), 900, (1, 0.85, 0.6), 0.8)
    light('AREA', (-7, 9, 16), 900, (0.55, 0.65, 1.0), 6, (0, 0, 3))
    light('AREA', (8, -7, 15), 500, (1.0, 0.7, 0.5), 5, (0, 0, 3))
    world((0.05, 0.06, 0.12), 0.6)
    camera((3.2, -6.4, 18.5), (0.0, -0.95, 1.2), lens=42, fstop=2.2, focus=(0.9, -2.0, 6.0))
    a = to_float(render(1920, 1080, 150, exposure=-0.1, look='AgX - High Contrast'))
    grey = a.mean(2, keepdims=True)
    a = np.clip(grey + (a - grey) * 1.45, 0, 1)  # stained glass is as deep as colour gets
    a = rays(a, (0.5, 0.44), amount=0.55, reach=0.5, threshold=0.72)
    a = vignette(bloom(a, 0.8, 26, 0.35), 0.4, floor=0.45)
    save(to_image(a), 'cover.webp', 84)


{'nave': nave, 'cover': cover}[WHAT]()
