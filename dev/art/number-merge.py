# The art of Number Merge's Geode look. See studio.py for how to run it.
#   sheet    games/number-merge/crystals.webp   thirteen minerals, from 2 up to past 4096, 5 to a row
#   board4   games/number-merge/board-4.webp    the rock the crystals sit in, 4 x 4 and 5 x 5
#   board5   games/number-merge/board-5.webp
#   cover    games/number-merge/cover.webp
#   cave     games/number-merge/cave.webp       what is behind the board: the cover's cave without its crystal
from studio import *
from mathutils import Matrix


def gem(name, colour, deep=None, rough=0.05, trans=0.88, glow=0.10, metal=0.0):
    """Coloured crystal: clear at the tips, deeper towards the root, with a little light of its own."""
    m = material(name, colour, rough=rough, trans=trans, ior=1.55, metal=metal, glow=glow, coat=0.6)
    t = m.node_tree
    co = t.nodes.new('ShaderNodeTexCoord')
    xyz = t.nodes.new('ShaderNodeSeparateXYZ')
    ramp = t.nodes.new('ShaderNodeValToRGB')
    a, b = ramp.color_ramp.elements
    a.position, b.position = 0.0, 1.0
    a.color, b.color = (*(deep or tuple(c * 0.35 for c in colour)), 1), (*colour, 1)
    t.links.new(co.outputs['Generated'], xyz.inputs[0])
    t.links.new(xyz.outputs[2], ramp.inputs[0])
    t.links.new(ramp.outputs[0], bsdf(m).inputs['Base Color'])
    t.links.new(ramp.outputs[0], bsdf(m).inputs['Emission Color'])
    bumpy(m, 3.0, 0.10, 0.05, 3, stretch=(6, 6, 1))
    # Two more of it, one brighter and one darker: every facet takes one of the three.
    out = [m]
    for name, k in (('light', 4.5), ('dark', 0.0)):
        c = m.copy()
        bsdf(c).inputs['Emission Strength'].default_value = glow * k
        bsdf(c).inputs['Transmission Weight'].default_value = trans if k else trans * 0.6
        out.append(c)
    return out


def facets(o, rng):
    n = len(o.data.polygons)
    o.data.polygons.foreach_set('material_index', rng.integers(0, len(o.data.materials), n))
    return o


def at(o, base, lean, turn, scale=1.0):
    """Stand a shape on base, leaning over by lean towards turn."""
    o.matrix_world = Matrix.Translation(base) @ Matrix.Rotation(turn, 4, 'Z') @ Matrix.Rotation(lean, 4, 'Y') @ Matrix.Rotation(-turn, 4, 'Z') @ Matrix.Scale(scale, 4)
    return o


def point(mat, r, h, base, lean=0.0, turn=0.0, sides=6, tip=0.34, rng=None, flat=False):
    """A crystal: a prism, a little uneven, that comes to a point (or, with flat, a plain cut end)."""
    rng = rng or np.random.default_rng(0)
    rad = r * (1 + rng.normal(0, 0.09, sides))
    spin = rng.uniform(0, 1)
    ring = lambda z, k: [(rad[i] * k * math.cos(TAU * i / sides + spin), rad[i] * k * math.sin(TAU * i / sides + spin), z + (rng.normal(0, 0.05) * r if z > 0 else 0)) for i in range(sides)]
    if flat:
        v = ring(-0.3 * r, 0.96) + ring(h - 0.10 * r, 1.0) + ring(h, 0.88)
        f = [(i, (i + 1) % sides, sides + (i + 1) % sides, sides + i) for i in range(sides)]
        f += [(sides + i, sides + (i + 1) % sides, 2 * sides + (i + 1) % sides, 2 * sides + i) for i in range(sides)] + [tuple(range(2 * sides, 3 * sides))]
    else:
        v = ring(-0.3 * r, 0.92) + ring(h * (1 - tip), 1.0) + [(rng.normal(0, 0.12) * r, rng.normal(0, 0.12) * r, h)]
        f = [(i, (i + 1) % sides, sides + (i + 1) % sides, sides + i) for i in range(sides)]
        f += [(sides + i, sides + (i + 1) % sides, 2 * sides) for i in range(sides)]
    return at(facets(mesh('point', v, f, mat, False, bevel=r * 0.035, segments=1), rng), base, lean, turn)


def rock(mat, r, loc, seed, tall=0.5):
    """A rough lump for a crystal to grow from."""
    o = primitive('ico_sphere', mat, subdivisions=4, radius=1.0, smooth=False)
    g = np.random.default_rng(seed)
    waves = [(g.normal(0, 1, 3) * f, g.uniform(0, TAU), 0.16 / f**0.8) for f in (1.3, 2.4, 4.4, 8.0) for _ in range(3)]
    for v in o.data.vertices:
        n = np.array(v.co)
        k = 1 + sum(a * math.sin(float(d @ n) * 2 + p) for d, p, a in waves)
        v.co = Vector((n[0] * k * r, n[1] * k * r, max(-0.2, n[2] * k) * r * tall))
    o.location = loc
    return o


def cluster(mat, rng, n, tall, wide, loc, flat=False, sides=6, spread=0.62, thin=0.2, first=1.0):
    """Points fanned out round a tall one."""
    x, y, z = loc
    point(mat, wide, tall * first, (x, y, z), rng.normal(0, 0.05), rng.uniform(0, TAU), sides, rng=rng, flat=flat)
    for i in range(n - 1):
        turn = TAU * (i + rng.uniform(-0.2, 0.2)) / max(1, n - 1) + 0.5
        lean = spread * rng.uniform(0.5, 1.05)
        k = rng.uniform(0.45, 0.8) * (1.0 - 0.12 * (i % 3))
        point(mat, wide * rng.uniform(0.5, 0.85), tall * k, (x + math.cos(turn) * wide * 0.9, y + math.sin(turn) * wide * 0.9, z), lean, turn, sides, rng=rng, flat=flat)


def octa(mat, r, loc, rng, stretch=1.0, sides=4):
    v = [(math.cos(TAU * i / sides) * r, math.sin(TAU * i / sides) * r, 0) for i in range(sides)] + [(0, 0, r * stretch), (0, 0, -r * stretch)]
    f = [(i, (i + 1) % sides, sides) for i in range(sides)] + [((i + 1) % sides, i, sides + 1) for i in range(sides)]
    o = facets(mesh('octa', v, f, mat, False, bevel=r * 0.05, segments=1), rng)
    return at(o, loc, rng.uniform(0.05, 0.4), rng.uniform(0, TAU))


def bismuth(loc, scale, rng):
    """Stepped squares of metal in every colour of an oil film."""
    m = material('bismuth', (1, 1, 1), rough=0.18, metal=1.0)
    t = m.node_tree
    co, xyz = t.nodes.new('ShaderNodeTexCoord'), t.nodes.new('ShaderNodeVectorMath')
    xyz.operation = 'DOT_PRODUCT'
    xyz.inputs[1].default_value = (0.8, 0.5, 1.5)
    ramp = t.nodes.new('ShaderNodeValToRGB')
    wrap = t.nodes.new('ShaderNodeMath')
    wrap.operation = 'FRACT'
    t.links.new(co.outputs['Object'], xyz.inputs[0])
    t.links.new(xyz.outputs['Value'], wrap.inputs[0])
    t.links.new(wrap.outputs[0], ramp.inputs[0])
    e = ramp.color_ramp.elements
    e[0].color, e[1].color = (0.95, 0.35, 0.75, 1), (0.95, 0.35, 0.75, 1)
    for p, c in [(0.22, (1.0, 0.72, 0.18)), (0.42, (0.20, 0.85, 0.42)), (0.60, (0.10, 0.55, 0.98)), (0.80, (0.48, 0.20, 0.95))]:
        e.new(p).color = (*c, 1)
    t.links.new(ramp.outputs[0], bsdf(m).inputs['Base Color'])
    x, y, z = loc
    for i, (dx, dy, s, lean, turn, high) in enumerate([(0, 0, 0.52, 0.10, 0.4, 5), (-0.40, -0.22, 0.34, 0.5, 2.9, 4), (0.42, -0.16, 0.36, 0.5, -0.2, 4), (0.02, -0.46, 0.27, 0.6, -1.5, 3), (0.12, 0.36, 0.33, 0.35, 1.4, 5)]):
        s *= scale
        for k in range(high):
            w = s * (1 - k * 0.155)
            h = s * 0.42
            for a in range(4):
                bar = box(m, (2 * w, s * 0.15, h), bevel=s * 0.02)
                frame = Matrix.Translation((x + dx * scale, y + dy * scale, z)) @ Matrix.Rotation(turn, 4, 'Z') @ Matrix.Rotation(lean, 4, 'Y') @ Matrix.Rotation(0.6 + i, 4, 'Z')
                bar.matrix_world = frame @ Matrix.Rotation(a * math.pi / 2, 4, 'Z') @ Matrix.Translation((0, w - s * 0.07, k * h * 0.92 + h / 2))
            core = box(m, (1.8 * w, 1.8 * w, h * 0.35))
            core.matrix_world = frame @ Matrix.Translation((0, 0, k * h * 0.92 + h * 0.12))


def brilliant(mat, r, loc, lean=0.0, turn=0.0):
    """A cut diamond, table up."""
    n = 16
    ring = lambda k, z, o=0: [(r * k * math.cos(TAU * (i + o) / n), r * k * math.sin(TAU * (i + o) / n), r * z) for i in range(n)]
    v = ring(0.56, 0.36) + ring(0.82, 0.22, 0.5) + ring(1.0, 0.04) + ring(1.0, -0.02) + ring(0.52, -0.46, 0.5) + [(0, 0, -0.88 * r)]
    f = [tuple(range(n))]
    for a, b in ((0, n), (n, 2 * n), (3 * n, 4 * n)):
        for i in range(n):
            j = (i + 1) % n
            if a == 0:
                f += [(b + i, a + j, a + i), (b + i, b + j, a + j)]
            elif a == n:
                f += [(b + j, a + i, b + i), (b + j, a + j, a + i)]
            else:
                f += [(b + i, a + j, a + i), (b + i, b + j, a + j)]
    f += [(2 * n + i, 3 * n + i, 3 * n + (i + 1) % n, 2 * n + (i + 1) % n) for i in range(n)] + [(4 * n + i, 5 * n, 4 * n + (i + 1) % n) for i in range(n)]
    return at(facets(mesh('brilliant', v, f, mat, False), np.random.default_rng(3)), loc, lean, turn)


def basalt(name='basalt', tint=(0.055, 0.050, 0.065)):
    m = material(name, tint, rough=0.75)
    mottled(m, tuple(c * 0.55 for c in tint), tuple(c * 1.7 for c in tint), 3.5)
    bumpy(m, 11, 0.7, 0.06)
    return m


def specimen(k, loc, s=1.0):
    """Number k of the thirteen minerals: 0 is the 2, 10 the 2048."""
    rng = np.random.default_rng(100 + k)
    x, y, z = loc
    stone = bpy.data.materials.get('basalt') or basalt()
    base = 0.36 + 0.045 * min(k, 8)
    if k < 9 or k > 9:
        rock(stone, base * s, (x, y, z), k + 1, 0.55)
    up = (x, y, z + 0.10 * s)
    c = lambda *a, **kw: cluster(*a, **kw)
    if k == 0:  # milky quartz
        c(gem('quartz', (0.86, 0.90, 0.96), (0.45, 0.48, 0.55), rough=0.22, trans=0.5, glow=0.05), rng, 2, 0.72 * s, 0.17 * s, up, spread=0.6)
    elif k == 1:  # rose quartz
        c(gem('rosequartz', (1.0, 0.50, 0.62), (0.62, 0.16, 0.30), rough=0.16, trans=0.6), rng, 3, 0.92 * s, 0.19 * s, up, spread=0.55)
    elif k == 2:  # citrine
        c(gem('citrine', (1.0, 0.70, 0.10), (0.72, 0.24, 0.01)), rng, 4, 1.05 * s, 0.20 * s, up)
    elif k == 3:  # fluorite, in cubes
        m = gem('fluorite', (0.30, 0.92, 0.48), (0.02, 0.38, 0.24))
        for dx, dy, dz, w, a in [(0, 0, 0.42, 0.62, 0.5), (-0.34, -0.14, 0.24, 0.42, 1.2), (0.34, -0.10, 0.28, 0.46, 0.1), (0.06, -0.34, 0.16, 0.34, 0.8), (0.16, 0.05, 0.84, 0.34, 1.0)]:
            facets(box(m, (w * s, w * s, w * s), (x + dx * s, y + dy * s, z + dz * s), (0.2 * rng.normal(), 0.2 * rng.normal(), a), bevel=0.02 * s), rng)
    elif k == 4:  # aquamarine
        c(gem('aquamarine', (0.22, 0.86, 0.95), (0.01, 0.34, 0.55)), rng, 6, 1.30 * s, 0.17 * s, up, flat=True, spread=0.5)
    elif k == 5:  # amethyst
        m = gem('amethyst', (0.64, 0.26, 0.98), (0.20, 0.02, 0.42))
        c(m, rng, 9, 1.10 * s, 0.24 * s, up, spread=0.75)
        c(m, rng, 6, 0.6 * s, 0.14 * s, (x, y - 0.3 * s, z + 0.05 * s), spread=0.9)
    elif k == 6:  # emerald
        c(gem('emerald', (0.03, 0.80, 0.36), (0.0, 0.20, 0.09), trans=0.7), rng, 6, 1.32 * s, 0.30 * s, up, flat=True, spread=0.55)
    elif k == 7:  # ruby
        m = gem('ruby', (1.0, 0.05, 0.12), (0.34, 0.0, 0.03))
        for dx, dy, dz, r in [(0, 0, 0.72, 0.62), (-0.46, -0.20, 0.38, 0.38), (0.46, -0.16, 0.42, 0.42), (0.04, -0.48, 0.28, 0.30), (-0.24, 0.2, 1.05, 0.30), (0.30, 0.1, 1.12, 0.26)]:
            octa(m, r * s, (x + dx * s, y + dy * s, z + dz * s), rng, 1.15)
    elif k == 8:  # sapphire
        m = gem('sapphire', (0.08, 0.26, 1.0), (0.0, 0.03, 0.36))
        for i, (dx, dy, dz, r, st) in enumerate([(0, 0, 0.86, 0.36, 2.5), (-0.40, -0.1, 0.56, 0.27, 2.2), (0.42, -0.1, 0.60, 0.28, 2.3), (-0.14, -0.4, 0.40, 0.22, 2.0), (0.24, -0.42, 0.38, 0.20, 2.0), (-0.62, 0.1, 0.34, 0.2, 1.9), (0.64, 0.1, 0.34, 0.2, 1.9)]):
            at(octa(m, r * s, (0, 0, 0), rng, st, 6), (x + dx * s, y + dy * s, z + dz * s), 0.5 * abs(dx) + 0.08, 0 if dx > 0 else math.pi)
    elif k == 9:
        bismuth((x, y, z), 1.12 * s, rng)
    elif k == 10:  # a diamond in a crown of gold quartz
        gold = gem('goldquartz', (1.0, 0.74, 0.20), (0.8, 0.30, 0.02), glow=0.5)
        for i in range(11):
            turn = TAU * i / 11 + 0.2
            point(gold, 0.13 * s, (0.95 if i % 2 else 0.72) * s, (x + math.cos(turn) * 0.3 * s, y + math.sin(turn) * 0.3 * s, z + 0.12 * s), 0.82, turn, rng=rng)
        brilliant([material(f'diamond{i}', c, rough=0.0, trans=0.9, ior=1.9, glow=g) for i, (c, g) in enumerate([((0.9, 0.96, 1.0), 0.03), ((0.62, 0.86, 1.0), 0.9), ((1.0, 0.72, 0.92), 0.7), ((0.25, 0.45, 0.95), 0.25), ((1.0, 0.95, 0.75), 2.6)])], 0.60 * s, (x, y - 0.05 * s, z + 0.98 * s), 0.55, -math.pi / 2)
    elif k == 11:  # obsidian with fire in it
        m = material('obsidian', (0.015, 0.012, 0.02), rough=0.06, coat=1)
        t, out = noise_node(m, 2.6, 5, 1.4)
        ramp = t.nodes.new('ShaderNodeValToRGB')
        e = ramp.color_ramp.elements
        e[0].position, e[1].position = 0.47, 0.53
        e[0].color, e[1].color = (0, 0, 0, 1), (0, 0, 0, 1)
        e.new(0.5).color = (1.0, 0.22, 0.02, 1)
        t.links.new(out, ramp.inputs[0])
        t.links.new(ramp.outputs[0], bsdf(m).inputs['Emission Color'])
        bsdf(m).inputs['Emission Strength'].default_value = 7
        c(m, rng, 9, 1.45 * s, 0.30 * s, up, sides=5, spread=0.62)
    else:  # aurora quartz: every colour at once
        for i in range(12):
            turn = TAU * i / 12
            hue = __import__('colorsys').hsv_to_rgb(i / 12, 0.75, 1.0)
            m = gem(f'aurora{i}', hue, tuple(h * 0.4 for h in hue), glow=0.5)
            point(m, 0.17 * s, (1.15 if i % 2 else 0.85) * s, (x + math.cos(turn) * 0.26 * s, y + math.sin(turn) * 0.26 * s, z + 0.1 * s), 0.62, turn, rng=rng)
        point(gem('aurorac', (0.95, 0.98, 1.0), (0.6, 0.7, 1.0), glow=0.8), 0.30 * s, 1.75 * s, up, rng=rng)


def lamps(k=1.0):
    light('SUN', (-3, -5, 8), 3.2 * k, (1.0, 0.95, 0.88), 0.25, (0, 0, 0))
    light('SUN', (6, -1, 3), 1.6 * k, (0.55, 0.70, 1.0), 0.3, (0, 0, 0))
    light('SUN', (0, 6, 4), 2.4 * k, (0.85, 0.65, 1.0), 0.3, (0, 0, 0))


def sheet():
    COLS, ROWS, STEP = 5, 3, 2.05
    world((0.05, 0.05, 0.09), 1.0, top=(1.1, 1.15, 1.4))
    lamps()
    for k in range(13):
        # Rows are set apart in depth and height so they line up under a camera that looks down a little.
        specimen(k, ((k % COLS) * STEP, 0, -(k // COLS) * STEP), 0.92 if k > 9 else 1.0)
    cam = ortho(0, 0, STEP * COLS)
    tilt = math.radians(66)
    mid = Vector(((COLS - 1) / 2 * STEP, 0, 0))
    cam.rotation_euler = (tilt, 0, 0)
    # Under that tilt a step of STEP in z covers STEP * sin(tilt) on the picture, so give each row its place.
    for o in list(scene.collection.objects):
        if o.type in ('MESH', 'CURVE'):
            row = round(-(o.matrix_world.translation.z - 0.55) / STEP)
            o.matrix_world = Matrix.Translation((0, 0, -row * (STEP / math.sin(tilt) - STEP))) @ o.matrix_world
    centre = mid + Vector((0, 0, 0.66 - STEP / math.sin(tilt)))
    cam.location = centre + Vector((0, -math.sin(tilt), math.cos(tilt))) * 40
    img = render(STEP * COLS * 200, STEP * ROWS * 200, 160, transparent=True, look='AgX - High Contrast', exposure=0.25, bounces=10)
    a = to_float(img)
    grey = a[..., :3].mean(2, keepdims=True)
    a[..., :3] = np.clip(grey + (a[..., :3] - grey) * 1.4, 0, 1)
    save(to_image(a), 'crystals.webp', 88)


def board(n):
    """n x n sockets worn into a slab of basalt, with a rim of small amethysts. 10 units across."""
    S, GAP = 10.0, 10.0 * 12 / 520  # the same proportions as --gap and --size in geode.css
    cell = (S - GAP * (n + 1)) / n
    stone = basalt('basalt', (0.085, 0.078, 0.105))
    floor = basalt('floor', (0.030, 0.027, 0.042))
    mesh('floor', [(-4.9, -4.9, -0.42), (4.9, -4.9, -0.42), (4.9, 4.9, -0.42), (-4.9, 4.9, -0.42)], [(0, 1, 2, 3)], floor)
    # The slab: one sheet with round-cornered holes, bent down at every edge.
    res = 900 if QUALITY > 0.4 else 420
    y, x = np.mgrid[0:res, 0:res]
    x, y = (x + 0.5) / res * 11 - 5.5, (y + 0.5) / res * 11 - 5.5
    u = np.abs((x + S / 2 - GAP / 2) % (cell + GAP) - (cell + GAP) / 2)
    v = np.abs((y + S / 2 - GAP / 2) % (cell + GAP) - (cell + GAP) / 2)
    r = 0.26
    q = np.hypot(np.maximum(u - cell / 2 + r, 0), np.maximum(v - cell / 2 + r, 0)) + np.minimum(np.maximum(u, v) - cell / 2 + r, 0) - r
    outside = np.maximum(np.abs(x), np.abs(y)) > S / 2 - GAP / 2
    q = np.where(outside, 1, q)
    rough = noise(res, res, res / 9, 6, 3)
    height = smooth(-0.10, 0.10, q + rough * 0.018) * 0.40 - 0.40 + rough * 0.035 * smooth(-0.05, 0.1, q)
    corner = 0.5
    rim = np.hypot(np.maximum(np.abs(x) - 5.05 + corner, 0), np.maximum(np.abs(y) - 5.05 + corner, 0)) - corner + rough * 0.035
    height = np.where(rim > 0, height - 1.5 * smooth(0, 0.22, rim), height)
    verts = np.dstack([x, y, height]).reshape(-1, 3)
    idx = np.arange(res * res).reshape(res, res)
    keep = rim[:-1, :-1] < 0.24
    faces = np.dstack([idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]])[keep]
    mesh('slab', verts, faces, stone)
    # Druse along the rim.
    rng = np.random.default_rng(n)
    gems = [gem('rim1', (0.62, 0.26, 0.98), (0.22, 0.03, 0.45)), gem('rim2', (0.80, 0.42, 1.0), (0.32, 0.06, 0.55)), gem('rim3', (0.36, 0.30, 1.0), (0.08, 0.04, 0.45))]
    for i in range(430):
        side, t = i % 4, rng.uniform(-5.05, 5.05)
        patch = math.sin(t * 1.3 + side * 2.1) + 0.6 * math.sin(t * 2.9 + side)
        if patch < rng.uniform(-0.9, 0.9):
            continue
        d = 5.03 + rng.uniform(-0.10, 0.12)
        px, py = [(t, d), (d, t), (t, -d), (-d, t)][side]
        turn = [math.pi / 2, 0, -math.pi / 2, math.pi][side]
        k = rng.uniform(0.6, 1.5)
        point(gems[i % 3], 0.075 * k, 0.24 * k, (px, py, -0.14), rng.uniform(0.35, 1.1), turn + rng.normal(0, 0.5), rng=rng)
    world((0.30, 0.28, 0.42), 0.55)
    light('AREA', (-5, 7, 9), 900, (1.0, 0.93, 0.85), 4, (0, 0, 0))
    light('AREA', (7, -6, 7), 260, (0.55, 0.6, 1.0), 5, (0, 0, 0))
    ortho(0, 0, 11)
    a = to_float(render(1210, 1210, 110, transparent=True, exposure=0.1))
    save(to_image(a), f'board-{n}.webp', 84)


def cavern(hero):
    """A cave lined with amethyst, and the 2048 crystal in the middle of it."""
    rng = np.random.default_rng(5)
    stone = basalt('basalt', (0.05, 0.042, 0.065))
    # The hollow: a big rough shell, open to the front.
    v, f, nu, nv = [], [], 90, 44
    wave = [(rng.normal(0, 1, 3) * k, rng.uniform(0, TAU), 0.5 / k) for k in (0.35, 0.7, 1.4, 2.8) for _ in range(3)]
    shell = lambda a, b: np.array([math.cos(a) * math.cos(b) * 9.0, math.sin(a) * math.cos(b) * 7.5, math.sin(b) * 5.6])
    dent = lambda p: 1 + 0.045 * sum(a * math.sin(float(d @ p) + ph) for d, ph, a in wave)
    for j in range(nv + 1):
        for i in range(nu + 1):
            p = shell(TAU * i / nu, -math.pi / 2 + math.pi * j / nv)
            v.append(p * dent(p))
    for j in range(nv):
        for i in range(nu):
            a = j * (nu + 1) + i
            if v[a][1] > -4.5:
                f.append((a, a + nu + 1, a + nu + 2, a + 1))
    mesh('shell', v, f, stone)
    gems = [gem('g1', (0.60, 0.24, 0.98), (0.16, 0.02, 0.36)), gem('g2', (0.80, 0.40, 1.0), (0.26, 0.05, 0.5)), gem('g3', (0.34, 0.26, 1.0), (0.06, 0.03, 0.4)), gem('g4', (0.95, 0.35, 0.80), (0.4, 0.04, 0.3))]
    for i in range(1300):
        a, b = rng.uniform(0.02, math.pi - 0.02) if rng.random() < 0.86 else rng.uniform(0, TAU), math.asin(rng.uniform(-0.98, 0.98))
        p = shell(a, b)
        if p[1] < -2.5:
            continue
        inward = -p / np.linalg.norm(p)
        k = rng.uniform(0.5, 1.6) ** 1.4 * (1.5 if rng.random() < 0.06 else 1)
        o = point(gems[int(rng.integers(0, 4))], 0.17 * k, 0.75 * k, (0, 0, 0), rng=rng)
        way = Vector(inward + rng.normal(0, 0.28, 3)).to_track_quat('Z', 'Y').to_matrix().to_4x4()
        o.matrix_world = Matrix.Translation(Vector(p * dent(p) * 0.985)) @ way
    if hero:
        specimen(10, (0, -1.2, -1.75), 1.75)
        for k, x, y, s in [(5, -3.3, -0.6, 1.25), (6, 3.3, -0.5, 1.2), (4, -5.0, 0.6, 1.2), (7, 5.1, 0.5, 1.1), (2, -1.95, -2.6, 0.62), (3, 2.0, -2.7, 0.58), (1, -3.9, -2.4, 0.6), (0, 3.9, -2.5, 0.62)]:
            specimen(k, (x, y, -2.05 - 0.12 * (y + 0.6)), s)
        rock(stone, 7.5, (0, -0.5, -3.0), 77, 0.16)
        light('POINT', (0, -0.3, 0.6), 420, (1.0, 0.72, 0.30), 0.5)
        light('SPOT', (0, -2.5, 5.0), 1500, (1.0, 0.9, 0.75), 0.4, (0, -1.2, -0.5), spot=0.7)
    light('POINT', (-5.2, 2.2, -0.8), 420, (0.25, 0.55, 1.0), 0.6)
    light('POINT', (5.2, 2.2, -0.8), 420, (1.0, 0.25, 0.65), 0.6)
    light('POINT', (0, 3.5, 2.8), 520, (0.62, 0.35, 1.0), 0.8)
    world((0.06, 0.05, 0.12), 0.8)
    camera((0, -13.0, 1.0), (0, 0, -0.15), lens=48, fstop=2.4, focus=(0, -1.6, 0))


def cover():
    cavern(True)
    a = to_float(render(1920, 1080, 170, exposure=0.35, look='AgX - High Contrast', bounces=9))
    grey = a.mean(2, keepdims=True)
    a = np.clip(grey + (a - grey) * 1.35, 0, 1)
    save(to_image(vignette(bloom(a, 0.72, 26, 0.5), 0.45, floor=0.4)), 'cover.webp', 84)


def cave():
    cavern(False)
    a = to_float(render(1600, 900, 60, exposure=0.2, look='AgX - High Contrast'))
    a = nd.gaussian_filter(a, (5 * SCALE, 5 * SCALE, 0))
    save(to_image(vignette(a * 0.62, 0.5)), 'cave.webp', 70)


{'sheet': sheet, 'board4': lambda: board(4), 'board5': lambda: board(5), 'cover': cover, 'cave': cave}[WHAT]()
