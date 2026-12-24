# The art of Chess's Frost & Ember look. See studio.py for how to run it.
#   pieces  games/chess/pieces.js     the twelve pieces and the rocks round the board as mesh data, with their
#                                     soft shadows; a page opened from disk can't read model files
#   ground  games/chess/ground.js     the board and the land it lies on, seen from above, and the cracks of the
#                                     ember army: pictures inside a script, because WebGL refuses picture files
#                                     from disk
#   cover   games/chess/cover.webp
#   look    look.webp                 all pieces in a row, to judge them while working on the models
import base64
import io

from studio import *
from mathutils import Matrix, noise as mnoise
from mathutils.bvhtree import BVHTree

ICE = (0.55, 0.83, 1.0)
FIRE = (1.0, 0.30, 0.04)
KINDS = 'PNBRQK'
TALL = {'P': 0.66, 'N': 0.94, 'B': 1.02, 'R': 0.80, 'Q': 1.20, 'K': 1.40}


# ------------------------------------------------------------------ parts
def tag(o, glow):
    """How hot a part is, point by point: 0 is cold stone or clear ice, 1 is flame."""
    layer = o.data.attributes.new('glow', 'FLOAT', 'POINT')
    layer.data.foreach_set('value', [float(glow(v.co)) if callable(glow) else float(glow) for v in o.data.vertices])
    return o


def turned(profile, sides, mat, glow=0.0, bevel=0.0, smooth=False, phase=0.0, squash=None):
    """A profile [(radius, height)] turned round the axis with that many sides."""
    verts, faces, rings = [], [], []
    for r, z in profile:
        if r < 1e-5:
            rings.append([len(verts)])
            verts.append((0, 0, z))
        else:
            rings.append(list(range(len(verts), len(verts) + sides)))
            verts += [(r * math.cos(phase + TAU * i / sides), r * math.sin(phase + TAU * i / sides), z) for i in range(sides)]
    for a, b in zip(rings, rings[1:]):
        for i in range(sides):
            j = (i + 1) % sides
            if len(a) == 1 and len(b) == 1:
                continue
            if len(a) == 1:
                faces.append((a[0], b[j], b[i])[::-1])
            elif len(b) == 1:
                faces.append((a[i], a[j], b[0]))
            else:
                faces.append((a[i], a[j], b[j], b[i]))
    if len(rings[0]) > 1:
        faces.append(tuple(rings[0][::-1]))
    if len(rings[-1]) > 1:
        faces.append(tuple(rings[-1]))
    return tag(mesh('t', verts, faces, mat, smooth, bevel=bevel, segments=1), glow)


def spike(at, way, length, r, mat, sides=6, glow=0.0, bevel=0.0, waist=0.38, seed=0):
    """A crystal growing from a point: widest a third of the way up, then to a slanted tip."""
    g = np.random.default_rng(seed)
    o = turned([(r * 0.72, 0), (r, length * waist), (r * 0.70, length * 0.78), (0, length)], sides, mat, glow, bevel, phase=float(g.uniform(0, 6)))
    tip = o.data.vertices[-1]
    tip.co.x += r * 0.25 * float(g.uniform(-1, 1))
    tip.co.y += r * 0.25 * float(g.uniform(-1, 1))
    o.matrix_world = Matrix.Translation(at) @ Vector(way).to_track_quat('Z', 'Y').to_matrix().to_4x4()
    return o


def flame(at, way, length, r, mat, bend=0.25, seed=0, sides=7):
    """A tongue of fire: fat at the foot, curling to a point, hottest below."""
    g = np.random.default_rng(seed)
    n, verts, faces = 8, [], []
    a, side = float(g.uniform(0, TAU)), 1 if g.uniform() > 0.5 else -1
    for i in range(n):
        t = i / (n - 1)
        w = r * (0.75 + 1.1 * t) * (1 - t) ** 0.95 * 1.05 if i < n - 1 else 0.001
        c = bend * length * (math.sin(t * 4.4) * 0.62 + t * t * 0.35) * side
        for k in range(sides):
            q = TAU * k / sides
            verts.append((w * math.cos(q) + c * math.cos(a), w * math.sin(q) + c * math.sin(a), length * t))
    for i in range(n - 1):
        for k in range(sides):
            j = (k + 1) % sides
            faces.append((i * sides + k, i * sides + j, (i + 1) * sides + j, (i + 1) * sides + k))
    faces.append(tuple(range(sides))[::-1])
    o = tag(mesh('f', verts, faces, mat, True), lambda v: 1.0 - 0.42 * (v.z / length) ** 1.3)
    o.matrix_world = Matrix.Translation(at) @ Vector(way).to_track_quat('Z', 'Y').to_matrix().to_4x4()
    return o


def loft(sections, sides, mat, smooth, bevel=0.0, power=2.4):
    """A body along a bent spine in the y-z plane: sections are (y, z, angle, half depth, half width)."""
    verts, faces = [], []
    for y, z, a, depth, width in sections:
        up = (math.cos(a), math.sin(a))  # the way of the spine is (sin a, cos a) turned; depth runs across it
        for k in range(sides):
            q = TAU * (k + 0.5) / sides
            c, s = math.cos(q), math.sin(q)
            c, s = math.copysign(abs(c) ** (2 / power), c), math.copysign(abs(s) ** (2 / power), s)
            verts.append((width * s, y + depth * c * up[0], z + depth * c * up[1]))
    n = len(sections)
    for i in range(n - 1):
        for k in range(sides):
            j = (k + 1) % sides
            faces.append((i * sides + k, i * sides + j, (i + 1) * sides + j, (i + 1) * sides + k))
    faces.append(tuple(range(sides))[::-1])
    faces.append(tuple(range((n - 1) * sides, n * sides)))
    o = tag(mesh('l', verts, faces, mat, smooth, bevel=bevel, segments=1), 0)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    o.select_set(False)
    return o


def cut(o, knife):
    m = o.modifiers.new('cut', 'BOOLEAN')
    m.object, m.operation, m.solver = knife, 'DIFFERENCE', 'EXACT'
    knife.hide_render = True
    knife.hide_viewport = True
    knife['knife'] = True
    return o


# The horse: neck, head, muzzle. (y, z, angle of the cross-section, half its depth, half its width)
HORSE = [(-0.01, 0.17, 0.05, 0.215, 0.185), (-0.035, 0.27, 0.05, 0.200, 0.160), (-0.045, 0.40, 0.02, 0.170, 0.128), (-0.030, 0.52, -0.18, 0.150, 0.110), (0.010, 0.625, -0.55, 0.140, 0.104),
         (0.085, 0.690, -1.02, 0.138, 0.106), (0.165, 0.680, -1.45, 0.124, 0.098), (0.245, 0.625, -1.78, 0.096, 0.080), (0.315, 0.555, -1.95, 0.074, 0.066), (0.365, 0.500, -2.02, 0.066, 0.064), (0.392, 0.470, -2.05, 0.045, 0.048)]


# ------------------------------------------------------------------ the frost army: cut ice
def frost(kind, m):
    foot = 0.37 if kind in 'KQ' else 0.35 if kind in 'BNR' else 0.31
    out = []

    def body(profile, sides=8, **kw):
        out.append(turned(profile, sides, m, bevel=kw.pop('bevel', 0.010), phase=math.pi / 8, **kw))

    def ring(n, r, z, length, thick, lean, phase=0.0, seed=1, sides=6):
        for i in range(n):
            q = TAU * i / n + phase
            c, s = math.cos(q), math.sin(q)
            out.append(spike((r * c, r * s, z), (lean * c, lean * s, 1), length, thick, m, sides, bevel=0.004, seed=seed + i))

    base = [(foot * 0.97, 0), (foot, 0.035), (foot * 0.93, 0.085), (foot * 0.74, 0.105), (foot * 0.70, 0.150)]
    # Small crystals that have grown at the foot.
    g = np.random.default_rng(KINDS.index(kind) + 3)
    for i in range(5 if kind == 'P' else 7):
        q = float(g.uniform(0, TAU))
        ln = float(g.uniform(0.10, 0.20))
        out.append(spike((foot * 0.72 * math.cos(q), foot * 0.72 * math.sin(q), 0.02), (math.cos(q) * 0.75, math.sin(q) * 0.75, 1), ln, ln * 0.24, m, 5, bevel=0.003, seed=40 + i))
    if kind == 'P':
        body([*base, (0.125, 0.235), (0.095, 0.345), (0.155, 0.375), (0.155, 0.395), (0.09, 0.410)])
        body([(0.0, 0.375), (0.115, 0.425), (0.170, 0.505), (0.150, 0.575), (0.085, 0.635), (0, 0.650)], 8, bevel=0.007)
    if kind == 'R':
        body([*base, (0.205, 0.215), (0.175, 0.470), (0.205, 0.545), (0.262, 0.590), (0.268, 0.660), (0.195, 0.662), (0.185, 0.600), (0, 0.598)])
        for i in range(4):
            q = TAU * i / 4
            o = box(m, (0.092, 0.170, 0.145), (0, 0, 0), bevel=0.012)
            tag(o, 0)
            o.matrix_world = Matrix.Rotation(q, 4, 'Z') @ Matrix.Translation((0.222, 0, 0.725))
            out.append(o)
        for i in range(8):
            q = TAU * (i + 0.5) / 8
            out.append(spike((0.243 * math.cos(q), 0.243 * math.sin(q), 0.60), (0, 0, -1), 0.07 + 0.05 * (i % 3), 0.021, m, 5, seed=i, waist=0.05))
    if kind == 'N':
        body([*base, (0.235, 0.170), (0.215, 0.200)])
        out.append(loft([(y, z, a, d * 1.03, w * 1.05) for y, z, a, d, w in HORSE], 6, m, False, bevel=0.010, power=2.0))
        for s in (-1, 1):
            out.append(spike((s * 0.055, 0.045, 0.765), (s * 0.18, -0.10, 1), 0.165, 0.036, m, 5, bevel=0.003, seed=s + 5))
            out.append(tag(primitive('ico_sphere', m, (s * 0.088, 0.170, 0.700), scale=0.021, smooth=False, subdivisions=1), 1))
        for i, (y, z, ln) in enumerate(((0.02, 0.80, 0.20), (-0.075, 0.745, 0.24), (-0.145, 0.660, 0.26), (-0.185, 0.555, 0.25), (-0.205, 0.440, 0.22), (-0.215, 0.325, 0.18))):
            out.append(spike((0.012 * (-1) ** i, y + 0.05, z - 0.05), (0.10 * (-1) ** i, -1.0 + 0.10 * (3 - i), 0.95 - 0.10 * i), ln, 0.046, m, 5, bevel=0.004, seed=20 + i))
    if kind == 'B':
        body([*base, (0.150, 0.240), (0.108, 0.460), (0.120, 0.520), (0.195, 0.555), (0.195, 0.580), (0.115, 0.605)])
        head = turned([(0.0, 0.590), (0.110, 0.610), (0.170, 0.700), (0.150, 0.800), (0.075, 0.900), (0, 0.955)], 8, m, bevel=0.008, phase=math.pi / 8)
        knife = box(m, (0.60, 0.034, 0.30), (0, 0.135, 0.865), (math.radians(-38), 0, 0))
        out.append(cut(head, knife))
        out.append(tag(primitive('ico_sphere', m, (0, 0, 0.985), scale=0.042, smooth=False, subdivisions=1), 0.2))
    if kind == 'Q':
        body([*base, (0.165, 0.250), (0.110, 0.540), (0.120, 0.640), (0.205, 0.690), (0.205, 0.720), (0.130, 0.745), (0.165, 0.850), (0.215, 0.905), (0.150, 0.920), (0, 0.900)])
        ring(8, 0.175, 0.87, 0.235, 0.040, 0.42, 0.0, 60)
        ring(8, 0.185, 0.88, 0.125, 0.026, 0.60, math.pi / 8, 70, 5)
        out.append(tag(primitive('ico_sphere', m, (0, 0, 1.015), scale=0.092, smooth=False, subdivisions=1, bevel=0.006), 0.85))
    if kind == 'K':
        body([*base, (0.175, 0.260), (0.122, 0.600), (0.132, 0.700), (0.222, 0.750), (0.222, 0.782), (0.140, 0.808), (0.172, 0.920), (0.200, 0.965), (0.120, 1.010), (0, 1.020)])
        ring(8, 0.165, 0.92, 0.130, 0.032, 0.50, math.pi / 8, 80)
        out.append(tag(spike((0, 0, 0.98), (0, 0, 1), 0.54, 0.074, m, 6, bevel=0.005, waist=0.62, seed=3), 0.85))
        for s in (-1, 1):
            out.append(tag(spike((0, 0, 1.315), (s, 0, 0.06), 0.215, 0.060, m, 6, bevel=0.004, seed=8 + s), 0.85))
    return out


# ------------------------------------------------------------------ the ember army: cracked basalt with fire in it
def rough(o, amount=0.012, size=5.0, seed=0.0):
    """Stone, not a turned rod: push the points in and out, in lumps with flat faces."""
    for v in o.data.vertices:
        p = v.co * size + Vector((seed, seed * 1.7, -seed))
        d = mnoise.cell(p) * 0.55 + mnoise.noise(p * 0.9) * 0.9
        out = Vector((v.co.x, v.co.y, 0))
        if out.length > 0.02:
            v.co += out.normalized() * d * amount
    return o


def ember(kind, m):
    foot = 0.37 if kind in 'KQ' else 0.35 if kind in 'BNR' else 0.31
    out = []

    def body(profile, sides=26, amount=0.011, glow=0.0):
        # More rings, so the stone has something to be rough with.
        fine = []
        for (r0, z0), (r1, z1) in zip(profile, profile[1:]):
            n = max(1, round(math.hypot(r1 - r0, z1 - z0) / 0.055))
            fine += [(r0 + (r1 - r0) * i / n, z0 + (z1 - z0) * i / n) for i in range(n)]
        out.append(rough(turned([*fine, profile[-1]], sides, m, glow, smooth=True), amount, 6.0, KINDS.index(kind) * 3.1))

    base = [(foot * 0.96, 0), (foot, 0.03), (foot * 0.98, 0.075), (foot * 0.80, 0.105), (foot * 0.74, 0.115), (foot * 0.76, 0.145), (foot * 0.62, 0.175)]
    # Rubble round the foot.
    g = np.random.default_rng(KINDS.index(kind) + 11)
    for i in range(5):
        q = float(g.uniform(0, TAU))
        s = float(g.uniform(0.030, 0.060))
        out.append(tag(primitive('ico_sphere', m, (foot * 0.93 * math.cos(q), foot * 0.93 * math.sin(q), s * 0.5), (i, i * 2, 0), (s, s * 0.8, s * 0.8), smooth=False, subdivisions=1), 0))
    if kind == 'P':
        body([*base, (0.135, 0.235), (0.098, 0.340), (0.110, 0.360), (0.165, 0.376), (0.165, 0.400), (0.10, 0.415)])
        body([(0.02, 0.375), (0.105, 0.400), (0.150, 0.445), (0.164, 0.505), (0.150, 0.565), (0.105, 0.615), (0.05, 0.640), (0, 0.645)], 22, 0.016)
    if kind == 'R':
        body([*base, (0.205, 0.225), (0.170, 0.470), (0.195, 0.545), (0.258, 0.585), (0.268, 0.665), (0.198, 0.668), (0.190, 0.640)], 28, 0.013)
        out.append(tag(turned([(0.0, 0.655), (0.10, 0.650), (0.205, 0.640), (0.20, 0.60)], 20, m, 0, smooth=True), lambda v: 1.0))
        for i in range(5):
            q = TAU * i / 5 + 0.3
            o = box(m, (0.088, 0.175, 0.150), (0, 0, 0), bevel=0.022, smooth=True)
            tag(o, 0)
            o.matrix_world = Matrix.Rotation(q, 4, 'Z') @ Matrix.Translation((0.224, 0, 0.728))
            out.append(o)
        for i, (q, ln) in enumerate(((0.93, 0.16), (2.2, 0.10), (3.45, 0.20), (4.75, 0.12), (5.95, 0.15))):
            out.append(tag(spike((0.262 * math.cos(q), 0.262 * math.sin(q), 0.672), (0, 0, -1), ln, 0.030, m, 6, waist=0.12, seed=i), 0.95))
    if kind == 'N':
        body([*base, (0.225, 0.190), (0.20, 0.215)])
        fine = []
        for a, b in zip(HORSE, HORSE[1:]):
            fine += [tuple(p + (q - p) * t for p, q in zip(a, b)) for t in (0, 0.5)]
        out.append(rough(loft([*fine, HORSE[-1]], 16, m, True, power=2.5), 0.010, 6.0, 4.0))
        for s in (-1, 1):
            out.append(tag(spike((s * 0.055, 0.045, 0.760), (s * 0.20, -0.12, 1), 0.150, 0.040, m, 7, waist=0.3, seed=s + 5), 0))
            out.append(tag(primitive('uv_sphere', m, (s * 0.089, 0.172, 0.700), scale=0.021, segments=10, ring_count=6), 1))
        for i, (y, z, ln) in enumerate(((0.035, 0.80, 0.24), (-0.065, 0.760, 0.29), (-0.135, 0.680, 0.31), (-0.180, 0.580, 0.30), (-0.200, 0.460, 0.26), (-0.210, 0.340, 0.20))):
            out.append(flame((0.015 * (-1) ** i, y + 0.06, z - 0.055), (0.12 * (-1) ** i, -0.95 + 0.09 * (3 - i), 1.0 - 0.06 * i), ln, 0.058, m, 0.22, 30 + i))
    if kind == 'B':
        body([*base, (0.150, 0.250), (0.106, 0.455), (0.118, 0.510), (0.195, 0.545), (0.198, 0.575), (0.120, 0.600)])
        head = rough(turned([(0.03, 0.585), (0.100, 0.605), (0.150, 0.650), (0.170, 0.710), (0.160, 0.780), (0.120, 0.850), (0.070, 0.905), (0.025, 0.935), (0, 0.938)], 24, m, 0, smooth=True), 0.010, 6, 2)
        # What shows in the slit is fire.
        out.append(tag(turned([(0, 0.62), (0.10, 0.66), (0.125, 0.72), (0.112, 0.79), (0.07, 0.86), (0, 0.90)], 14, m, 0, smooth=True), 1))
        out.append(cut(head, box(m, (0.60, 0.040, 0.30), (0, 0.135, 0.865), (math.radians(-38), 0, 0))))
        out.append(flame((0, 0, 0.91), (0, 0, 1), 0.13, 0.036, m, 0.16, 7))
    if kind == 'Q':
        body([*base, (0.165, 0.255), (0.110, 0.540), (0.120, 0.630), (0.205, 0.675), (0.208, 0.712), (0.130, 0.740), (0.160, 0.840), (0.215, 0.905), (0.210, 0.930), (0.150, 0.915), (0, 0.895)], 28)
        for i in range(9):
            q = TAU * i / 9
            out.append(flame((0.182 * math.cos(q), 0.182 * math.sin(q), 0.885), (0.34 * math.cos(q), 0.34 * math.sin(q), 1), 0.27 if i % 2 == 0 else 0.20, 0.048, m, 0.16, 50 + i))
        body([(0.02, 0.905), (0.070, 0.930), (0.098, 0.985), (0.090, 1.035), (0.055, 1.075), (0, 1.088)], 18, 0.010)
    if kind == 'K':
        body([*base, (0.175, 0.265), (0.122, 0.600), (0.132, 0.690), (0.222, 0.738), (0.225, 0.778), (0.142, 0.806), (0.170, 0.915), (0.205, 0.965), (0.190, 0.995), (0.110, 1.035), (0, 1.045)], 28)
        for i in range(7):
            q = TAU * i / 7 + 0.2
            out.append(flame((0.170 * math.cos(q), 0.170 * math.sin(q), 0.945), (0.40 * math.cos(q), 0.40 * math.sin(q), 1), 0.165, 0.044, m, 0.16, 70 + i))
        for size, z in (((0.082, 0.082, 0.36), 1.205), ((0.285, 0.080, 0.084), 1.255)):
            o = box(m, size, (0, 0, z), bevel=0.018, smooth=True)
            out.append(tag(o, 0.0))
    return out


def rocks(army, m, which):
    """Crystals or basalt pillars to stand round the board."""
    g = np.random.default_rng(100 + which)
    out = []
    for i in range(9):
        q, r = float(g.uniform(0, TAU)), float(g.uniform(0.0, 0.62)) * (i > 0)
        tall = float(g.uniform(0.9, 1.5)) * (1.35 - r) * (1.35 if i == 0 else 1)
        if army == 'frost':
            out.append(spike((r * math.cos(q), r * math.sin(q), -0.05), (0.55 * r * math.cos(q), 0.55 * r * math.sin(q), 1), tall, tall * 0.155, m, 6, bevel=0.012, seed=which * 20 + i))
        else:
            w = 0.17 + 0.05 * float(g.uniform())
            o = turned([(w * 1.06, -0.05), (w, 0.1), (w * 0.97, tall * 0.5), (w * 0.93, tall * 0.62)], 6, m, 0, bevel=0.018, phase=q)
            for v in o.data.vertices:
                if v.co.z > tall * 0.6:
                    v.co.z += (v.co.x * math.cos(q) + v.co.y * math.sin(q)) * 0.5
            o.matrix_world = Matrix.Translation((r * math.cos(q), r * math.sin(q), 0)) @ Matrix.Rotation(0.12 * r, 4, Vector((-math.sin(q), math.cos(q), 0)))
            out.append(o)
    return out


# ------------------------------------------------------------------ writing them down
def baked(parts, smooth_angle):
    """One mesh of all the parts: points, normals, how open each point is to the sky, and how hot."""
    deps = bpy.context.evaluated_depsgraph_get()
    tris, norms, heat = [], [], []
    for o in parts:
        e = o.evaluated_get(deps)
        me = bpy.data.meshes.new_from_object(e, preserve_all_data_layers=True, depsgraph=deps)
        if smooth_angle:
            me.set_sharp_from_angle(angle=smooth_angle)
        me.calc_loop_triangles()
        n_mat = o.matrix_world.to_3x3().inverted_safe().transposed()
        co = [o.matrix_world @ v.co for v in me.vertices]
        glow = me.attributes.get('glow')
        for t in me.loop_triangles:
            tris.append([co[i] for i in t.vertices])
            norms.append([(n_mat @ Vector(me.corner_normals[l].vector)).normalized() if smooth_angle else (n_mat @ t.normal).normalized() for l in t.loops])
            heat.append([glow.data[i].value if glow else 0.0 for i in t.vertices])
    verts = [v for t in tris for v in t] + [Vector((-9, -9, 0)), Vector((9, -9, 0)), Vector((9, 9, 0)), Vector((-9, 9, 0))]
    faces = [(i, i + 1, i + 2) for i in range(0, len(verts) - 4, 3)] + [(len(verts) - 4, len(verts) - 3, len(verts) - 2, len(verts) - 1)]
    tree = BVHTree.FromPolygons(verts, faces)
    g = np.random.default_rng(1)
    rays = [Vector(v) for v in (lambda u, a: np.stack([np.sqrt(1 - u) * np.cos(a), np.sqrt(1 - u) * np.sin(a), np.sqrt(u)], 1))(np.linspace(0.02, 1, 72), np.arange(72) * 2.39996)]
    index, table, open_ = [], {}, []
    for t, ns, hs in zip(tris, norms, heat):
        for v, n, h in zip(t, ns, hs):
            key = (*(round(c * 16000) for c in v), *(round(c * 100) for c in n), round(h * 255))
            if key not in table:
                table[key] = len(table)
                q = n.to_track_quat('Z', 'Y')
                shut = 0.0
                for r in rays:
                    hit = tree.ray_cast(v + n * 0.004, q @ r, 0.7)
                    if hit[0]:
                        shut += (1 - hit[3] / 0.7) ** 0.7
                open_.append((*key, round(255 * (1 - shut / len(rays)))))
            index.append(table[key])
    return np.array(open_), np.array(index)


def b64(a, kind):
    return base64.b64encode(np.asarray(a).astype(kind).tobytes()).decode()


def shadow(points, index):
    """The soft shadow a piece throws on the board, blurred more the higher it comes from: 1 is dark."""
    n, span = 160, 2.6
    k = n / span
    p = points[:, :3] / 16000
    out = np.zeros((n, n))
    for way, strength in (((0.62, 0.30), 0.62), ((-0.10, -0.52), 0.34)):  # away from the moon, away from the fire
        part = np.zeros((n, n))
        for lo in np.arange(0, 1.5, 0.12):
            tri = p[index].reshape(-1, 3, 3)
            z = tri[:, :, 2].mean(1)
            tri = tri[(z >= lo) & (z < lo + 0.12)]
            if not len(tri):
                continue
            m = Image.new('L', (n * 2, n * 2))
            d = ImageDraw.Draw(m)
            for t in tri:
                d.polygon([((x + z_ * way[0] + span / 2) * k * 2, (span / 2 - (y + z_ * way[1])) * k * 2) for x, y, z_ in t], fill=255)
            a = np.asarray(m.resize((n, n), Image.BOX), float) / 255
            part = np.maximum(part, nd.gaussian_filter(a, 0.8 + lo * k * 0.085) * (1 - 0.35 * lo))
        out = 1 - (1 - out) * (1 - part * strength)
    foot = Image.new('L', (n, n))
    r = np.abs(p[p[:, 2] < 0.06][:, :2]).max()
    ImageDraw.Draw(foot).ellipse([(span / 2 - r * 0.99) * k, (span / 2 - r * 0.99) * k, (span / 2 + r * 0.99) * k, (span / 2 + r * 0.99) * k], fill=255)
    return 1 - (1 - out) * (1 - 0.62 * nd.gaussian_filter(np.asarray(foot, float) / 255, 3.0))


def data_uri(img, quality):
    f = io.BytesIO()
    img.save(f, 'WEBP', quality=quality, method=6, exact=True)
    return f'data:image/webp;base64,{base64.b64encode(f.getvalue()).decode()}'


def pieces():
    out, cells = {}, []
    for army, make in (('frost', frost), ('ember', ember)):
        out[army] = {}
        for kind in [*KINDS, 'rock0', 'rock1']:
            clear()
            m = material('m', (0.5, 0.5, 0.5))
            parts = rocks(army, m, int(kind[4])) if kind.startswith('rock') else make(kind, m)
            bpy.context.view_layer.update()
            # Horses and bishops stand a little aslant, so their best side shows; ember looks the other way.
            turn = {'N': 1.42, 'B': 0.8}.get(kind, 0) + (math.pi if army == 'ember' else 0)
            for o in [*parts, *[k for k in bpy.context.scene.objects if k.get('knife')]]:
                o.matrix_world = Matrix.Rotation(-turn, 4, 'Z') @ o.matrix_world
            pts, idx = baked(parts, math.radians(38) if army == 'ember' and not kind.startswith('rock') else 0)
            # Blender's up is z, three.js's is y.
            out[army][kind] = f"{{ n: {len(pts)}, p: '{b64(np.stack([pts[:, 0], pts[:, 2], -pts[:, 1]], 1), '<i2')}', q: '{b64(np.stack([pts[:, 3], pts[:, 5], -pts[:, 4]], 1), 'i1')}', c: '{b64(pts[:, [7, 6]], 'u1')}', i: '{b64(idx, '<u2')}' }}"
            print(army, kind, len(pts), 'points', len(idx) // 3, 'triangles')
            if not kind.startswith('rock'):
                cells.append(shadow(pts, idx))
    sheet = np.vstack([np.hstack(cells[i * 6:i * 6 + 6]) for i in range(2)])
    uri = data_uri(Image.fromarray(np.uint8(np.clip(sheet, 0, 1) * 255)).convert('RGB'), 70)
    body = ',\n'.join(f'  {army}: {{\n' + ',\n'.join(f'    {k}: {v}' for k, v in d.items()) + '\n  }' for army, d in out.items())
    path = os.path.join(OUT, 'pieces.js')
    open(path, 'w').write(f"// Chess: the pieces of Frost & Ember as mesh data. Made by dev/art/chess.py; do not edit by hand.\n// p: points (int16, 16000 to a square), q: normals (int8), c: how open to the sky and how hot (uint8), i: triangles.\n// shadows: the shadow each throws, frost above and ember below, P N B R Q K.\nWorkGames.chess.MODELS = {{\n{body},\n  shadows: '{uri}',\n}};\n")
    print(path, os.path.getsize(path) // 1024, 'KB')


# ------------------------------------------------------------------ for Cycles
def ice_material():
    m = material('ice', (0.72, 0.90, 1.0), rough=0.06, trans=1.0, ior=1.31, coat=0.4)
    t = m.node_tree
    v = t.nodes.new('ShaderNodeVolumeAbsorption')
    v.inputs[0].default_value = (0.10, 0.48, 0.95, 1)
    v.inputs[1].default_value = 3.2
    t.links.new(v.outputs[0], t.nodes['Material Output'].inputs['Volume'])
    n = noise_node(m, 9, 4)[1]
    r = t.nodes.new('ShaderNodeMapRange')
    r.inputs[3].default_value, r.inputs[4].default_value = 0.02, 0.30
    t.links.new(n, r.inputs[0])
    t.links.new(r.outputs[0], bsdf(m).inputs['Roughness'])
    a = t.nodes.new('ShaderNodeAttribute')
    a.attribute_name = 'glow'
    bsdf(m).inputs['Emission Color'].default_value = (0.35, 0.80, 1.0, 1)
    k = t.nodes.new('ShaderNodeMath')
    k.operation = 'MULTIPLY'
    k.inputs[1].default_value = 3.0
    t.links.new(a.outputs['Fac'], k.inputs[0])
    t.links.new(k.outputs[0], bsdf(m).inputs['Emission Strength'])
    return bumpy(m, 14, 0.25, 0.01)


def lava_material(scale=7.0, width=0.055, heat=9.0, flame=1.0):
    m = material('lava', (0.028, 0.024, 0.025), rough=0.62)
    t = m.node_tree
    co = t.nodes.new('ShaderNodeTexCoord')
    warp = t.nodes.new('ShaderNodeTexNoise')
    warp.inputs['Scale'].default_value = scale * 0.6
    mix = t.nodes.new('ShaderNodeVectorMath')
    mix.operation = 'MULTIPLY_ADD'
    mix.inputs[1].default_value = (0.16, 0.16, 0.16)
    t.links.new(co.outputs['Object'], warp.inputs['Vector'])
    t.links.new(warp.outputs['Color'], mix.inputs[0])
    t.links.new(co.outputs['Object'], mix.inputs[2])
    v = t.nodes.new('ShaderNodeTexVoronoi')
    v.feature = 'DISTANCE_TO_EDGE'
    v.inputs['Scale'].default_value = scale
    t.links.new(mix.outputs[0], v.inputs['Vector'])
    ramp = t.nodes.new('ShaderNodeValToRGB')
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = 0.0, (1, 0.42, 0.08, 1)
    e[1].position, e[1].color = width, (0, 0, 0, 1)
    mid = e.new(width * 0.4)
    mid.color = (0.75, 0.10, 0.008, 1)
    t.links.new(v.outputs['Distance'], ramp.inputs[0])
    patch = t.nodes.new('ShaderNodeTexNoise')
    patch.inputs['Scale'].default_value = scale * 0.45
    t.links.new(co.outputs['Object'], patch.inputs['Vector'])
    some = t.nodes.new('ShaderNodeMapRange')
    some.inputs[1].default_value, some.inputs[2].default_value = 0.40, 0.62
    t.links.new(patch.outputs[0], some.inputs[0])
    a = t.nodes.new('ShaderNodeAttribute')
    a.attribute_name = 'glow'
    fire = t.nodes.new('ShaderNodeValToRGB')
    f = fire.color_ramp.elements
    f[0].position, f[0].color = 0.0, (0, 0, 0, 1)
    f[1].position, f[1].color = 1.0, (1.0, 0.52, 0.12, 1)
    for pos, c in ((0.30, (0.0, 0.0, 0.0, 1)), (0.55, (0.70, 0.07, 0.005, 1)), (0.8, (1.0, 0.22, 0.02, 1))):
        f.new(pos).color = c
    for q in f:
        q.color = (*[v * flame for v in q.color[:3]], 1)
    t.links.new(a.outputs['Fac'], fire.inputs[0])
    dim = t.nodes.new('ShaderNodeVectorMath')
    dim.operation = 'SCALE'
    t.links.new(ramp.outputs[0], dim.inputs[0])
    t.links.new(some.outputs[0], dim.inputs[3])
    add = t.nodes.new('ShaderNodeVectorMath')
    add.operation = 'ADD'
    t.links.new(dim.outputs[0], add.inputs[0])
    t.links.new(fire.outputs[0], add.inputs[1])
    t.links.new(add.outputs[0], bsdf(m).inputs['Emission Color'])
    bsdf(m).inputs['Emission Strength'].default_value = heat
    return bumpy(m, 26, 0.55, 0.012)


def stand(army, kind, at, mat, turn=0.0, scale=1.0):
    """Put a piece in the scene."""
    parts = (frost if army == 'frost' else ember)(kind, mat)
    m = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, 'Z') @ Matrix.Scale(scale, 4)
    bpy.context.view_layer.update()
    for o in [*parts, *[k for k in bpy.context.scene.objects if k.get('knife') and not k.get('placed')]]:
        o.matrix_world = m @ o.matrix_world
        o['placed'] = True
    return parts


def look():
    clear()
    ice, lava = ice_material(), lava_material()
    box(material('floor', (0.12, 0.14, 0.17), rough=0.35), (20, 20, 0.1), (0, 0, -0.05))
    for i, k in enumerate(KINDS):
        stand('frost', k, (i - 2.5, 0.7, 0), ice, 0.9 if k == 'N' else 0)
        stand('ember', k, (i - 2.5, -0.7, 0), lava, 0.9 if k == 'N' else 0)
    light('AREA', (-4, -5, 6), 420, (0.75, 0.88, 1.0), 3, (0, 0, 0.5))
    light('AREA', (4, 5, 5), 420, (0.80, 0.90, 1.0), 2, (0, 0, 0.5))
    light('AREA', (5, -4, 3), 120, (1.0, 0.6, 0.3), 2, (0, 0, 0.5))
    world((0.10, 0.14, 0.20), 0.6)
    camera((0, -7.6, 3.4), (0, 0.0, 0.45), lens=48)
    save(render(2600, 1560, 200, exposure=0.6), 'look.webp', 88)


# ------------------------------------------------------------------ the board and the land
LETTERING = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../games/chess/frost.css')


def plates(n, span, count, seed, wrap=False):
    """Broken ground: for a square of n x n pixels, the distance to the nearest crack (in units of the span),
    and a number from 0 to 1 for every plate."""
    g = np.random.default_rng(seed)
    pts = g.uniform(0, span, (count, 2))
    if wrap:
        pts = np.concatenate([pts + (dx * span, dy * span) for dx in (-1, 0, 1) for dy in (-1, 0, 1)])
    y, x = np.mgrid[0:n, 0:n] * span / n
    if wrap:  # a warp that tiles as well
        k = TAU / span
        wx = 0.07 * (np.sin(k * 3 * y + 1) + np.sin(k * 5 * x + k * 2 * y)) * span / 6
        wy = 0.07 * (np.sin(k * 4 * x + 2) + np.sin(k * 5 * y - k * 3 * x)) * span / 6
    else:
        wx, wy = noise(n, n, n / 14, 4, seed + 1) * span * 0.012, noise(n, n, n / 14, 4, seed + 2) * span * 0.012
    from scipy.spatial import cKDTree
    q = np.stack([x + wx, y + wy], -1).reshape(-1, 2)
    d, i = cKDTree(pts).query(q, k=3)
    a, b, c = pts[i[:, 0]], pts[i[:, 1]], pts[i[:, 2]]
    edge = lambda o: np.abs(((q - (a + o) / 2) * (o - a)).sum(1)) / np.maximum(np.linalg.norm(o - a, axis=1), 1e-9)
    return np.minimum(edge(b), edge(c)).reshape(n, n), (i[:, 0] % count / count * 7.13 % 1).reshape(n, n)


def lit(height, px, sun=(-0.55, 0.45, 0.70)):
    """Light on a height map: 0 in the shade, 1 facing the light."""
    gy, gx = np.gradient(height, px)
    n = np.dstack([-gx, gy, np.ones_like(height)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    s = np.array(sun) / np.linalg.norm(sun)
    return np.clip((n * s).sum(2), 0, 1)


def land():
    """The ice sheet of the frost army (below) and the lava field of the ember army (above), from high up."""
    n, span = 1536, 34.0
    px = span / n
    y, x = np.mgrid[0:n, 0:n]
    x, y = (x + 0.5) * px - span / 2, span / 2 - (y + 0.5) * px
    d, which = plates(n, span, 420, 4)
    d2, which2 = plates(n, span, 2600, 5)
    g = np.random.default_rng(6)
    bumps = noise(n, n, n / 10, 6, 3)
    fine = noise(n, n, n / 60, 5, 8)
    # Which of the two it is: a ragged border along the middle of the board.
    hot = smooth(-1.6, 1.6, y + 1.5 * noise(n, n, n / 7, 4, 12) + 0.35 * bumps)
    crack = np.exp(-(d / 0.055) ** 2)
    # Ice: floes with snow on them, deep blue water between.
    floe = smooth(0.02, 0.22, d) * (0.10 + 0.22 * which) + 0.05 * bumps + 0.012 * fine
    snow = smooth(-0.3, 0.8, bumps + 0.7 * which - 0.25)
    ice = np.array([0.20, 0.42, 0.62]) * (1 - snow[..., None]) + np.array([0.70, 0.83, 0.93]) * snow[..., None]
    veins = np.exp(-(d2 / 0.022) ** 2) * (1 - snow) * 0.35
    ice = ice + veins[..., None] * np.array([0.5, 0.6, 0.6])
    ice = ice * (0.25 + 0.95 * lit(floe, px))[..., None]
    deep = np.exp(-(d / 0.085) ** 2)
    ice = ice * (1 - deep[..., None]) + np.array([0.020, 0.105, 0.21]) * deep[..., None]
    # Lava: black plates, fire between.
    slab = smooth(0.02, 0.16, d) * (0.16 + 0.35 * which) + 0.09 * bumps + 0.03 * fine
    rock = np.array([0.105, 0.088, 0.088]) * (0.75 + 0.5 * which2)[..., None] * (0.22 + 1.35 * lit(slab, px))[..., None]
    pools = smooth(1.35, 1.8, noise(n, n, n / 6, 3, 31) + 0.15 * bumps)
    heat = np.clip(np.exp(-(d / (0.050 + 0.05 * (which > 0.5))) ** 2) * smooth(-0.9, 0.5, noise(n, n, n / 8, 3, 21)) + pools * (0.55 + 0.35 * fine), 0, 1.15)
    fire = np.stack([1.25 * heat ** 0.75, 0.52 * heat ** 2.0, 0.10 * heat ** 4], -1)
    aura = nd.gaussian_filter(heat, 9) * 0.45 + nd.gaussian_filter(heat, 34) * 0.5
    rock = rock * (1 - smooth(0.25, 0.6, heat))[..., None] + fire + aura[..., None] * np.array([0.40, 0.085, 0.012])
    a = ice * np.array([0.50, 0.60, 0.72]) * (1 - hot[..., None]) + rock * 0.85 * hot[..., None]
    # Frozen lava where they meet, and the light of each side on the other.
    a += (np.exp(-((y - 0.6) / 3.0) ** 2) * (1 - hot))[..., None] * np.array([0.10, 0.030, 0.0])
    # The board throws a shadow on the land.
    r = np.maximum(np.abs(x - 0.25), np.abs(y + 0.15))
    a *= (1 - 0.72 * smooth(5.9, 4.6, r))[..., None]
    return np.clip(a, 0, 1.2) ** (1 / 1.12)


def half(m_ice, m_rock, y):
    return m_ice if y < 0 else m_rock


def tile_ice():
    m = material('tile ice', (0.45, 0.66, 0.82), rough=0.16, coat=0.5)
    t = m.node_tree
    mottled(m, (0.115, 0.265, 0.42), (0.30, 0.50, 0.65), 1.1, 0.8, 0.28, 0.74)
    base = bsdf(m).inputs['Base Color'].links[0].from_socket
    white = None
    for scale, width, amount in ((0.62, 0.010, 0.85), (2.4, 0.014, 0.26)):
        co = t.nodes.new('ShaderNodeTexCoord')
        v = t.nodes.new('ShaderNodeTexVoronoi')
        v.feature = 'DISTANCE_TO_EDGE'
        v.inputs['Scale'].default_value = scale
        warp = t.nodes.new('ShaderNodeTexNoise')
        warp.inputs['Scale'].default_value = 2.2
        add = t.nodes.new('ShaderNodeVectorMath')
        add.operation = 'MULTIPLY_ADD'
        add.inputs[1].default_value = (0.7, 0.7, 0.7)
        t.links.new(co.outputs['Object'], warp.inputs['Vector'])
        t.links.new(warp.outputs['Color'], add.inputs[0])
        t.links.new(co.outputs['Object'], add.inputs[2])
        t.links.new(add.outputs[0], v.inputs['Vector'])
        r = t.nodes.new('ShaderNodeMapRange')
        r.inputs[1].default_value, r.inputs[2].default_value, r.inputs[3].default_value, r.inputs[4].default_value = 0.0, width, amount, 0.0
        t.links.new(v.outputs['Distance'], r.inputs[0])
        mix = t.nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA'
        mix.inputs['B'].default_value = (0.86, 0.95, 1.0, 1)
        t.links.new(r.outputs[0], mix.inputs['Factor'])
        t.links.new(white or base, mix.inputs['A'])
        white = [o for o in mix.outputs if o.type == 'RGBA'][0]
    t.links.new(white, bsdf(m).inputs['Base Color'])
    return bumpy(m, 5, 0.06, 0.02)


def tile_rock():
    m = material('tile rock', (0.05, 0.05, 0.06), rough=0.38, coat=0.12)
    mottled(m, (0.016, 0.020, 0.030), (0.046, 0.050, 0.064), 1.9, 0.9, 0.30, 0.72)
    return bumpy(m, 12, 0.35, 0.02)


def fixed(o):
    """Measure a part from the middle of the board, so no two have the same pattern."""
    bpy.context.view_layer.update()
    o.data.transform(o.matrix_world)
    o.matrix_world = Matrix.Identity(4)
    return o


def board(lettered=True):
    """The board itself: eight by eight slabs in a frame that is ice on one side and basalt on the other."""
    ice, rock = tile_ice(), tile_rock()
    f_ice = bumpy(mottled(material('frame ice', (0.5, 0.7, 0.85), rough=0.22, coat=0.4), (0.09, 0.24, 0.40), (0.34, 0.55, 0.70), 1.4), 9, 0.35, 0.03)
    f_rock = bumpy(mottled(material('frame rock', (0.05, 0.045, 0.045), rough=0.6), (0.026, 0.022, 0.024), (0.080, 0.066, 0.064), 3.0), 14, 0.7, 0.03)
    g = np.random.default_rng(2)
    for r in range(8):
        for f in range(8):
            fixed(box(rock if (r + f) % 2 == 0 else ice, (0.972, 0.972, 0.3), (f - 3.5, r - 3.5, -0.15 + float(g.uniform(-0.006, 0.004))), bevel=0.022))
    # What shines through the joints: cold light on one side, fire on the other.
    for r in range(-9, 9):
        t = smooth(-3.2, 3.2, r * 0.5 + 0.25)
        c = np.array([0.16, 0.62, 1.0]) * (1 - t) + np.array([1.0, 0.26, 0.03]) * t
        box(material('seam', (0, 0, 0), glow=1.7, glow_colour=tuple(c)), (8.04, 0.5, 0.02), (0, r * 0.5 + 0.25, -0.13)) if -4.1 < r * 0.5 + 0.25 < 4.1 else None
    # The frame, in blocks.
    at = 4.42
    for side in range(4):
        for k in range(8):  # a block for every file and row, so no joint runs through a letter
            mid = k - 3.5
            p = [(mid, -at), (at, mid), (mid, at), (-at, mid)][side]
            size = (0.965, 0.74, 0.46) if side % 2 == 0 else (0.74, 0.965, 0.46)
            fixed(box(half(f_ice, f_rock, p[1]), size, (*p, -0.17 + float(g.uniform(-0.012, 0.012))), bevel=0.05))
    for sx in (-1, 1):
        for sy in (-1, 1):
            fixed(box(half(f_ice, f_rock, sy), (0.84, 0.84, 0.54), (sx * at, sy * at, -0.15), bevel=0.07))
    if not lettered:
        return
    face = font_in(LETTERING, 1)
    cold = material('cold', (0.6, 0.9, 1.0), rough=0.4, glow=1.6, glow_colour=(0.35, 0.80, 1.0))
    warm = material('warm', (1.0, 0.5, 0.2), rough=0.4, glow=2.2, glow_colour=(1.0, 0.30, 0.05))
    for i in range(8):
        # Each player reads their own: the letters at the far side are upside down.
        letters('abcdefgh'[i], cold, face, 0.34, 0.01, 0, (i - 3.5, -at, 0.072))
        letters('abcdefgh'[i], warm, face, 0.34, 0.01, 0, (i - 3.5, at, 0.072), (0, 0, math.pi))
        for sx, turn in ((-1, 0), (1, math.pi)):
            letters(str(i + 1), cold if i < 4 else warm, face, 0.34, 0.01, 0, (sx * at, i - 3.5, 0.072), (0, 0, turn))


def ground():
    clear()
    board()
    light('AREA', (-6, -3, 9), 760, (0.74, 0.87, 1.0), 5, (0, 0, 0))
    light('AREA', (0, 9, 5), 330, (1.0, 0.50, 0.22), 7, (0, 1.5, 0))
    light('AREA', (3, -9, 6), 220, (0.60, 0.80, 1.0), 7, (0, -2, 0))
    world((0.22, 0.28, 0.36), 0.55)
    ortho(0, 0, 9.72)
    top = render(1640, 1640, 220, look='AgX - High Contrast', exposure=0.62)
    sides = []
    for q in range(4):  # the frame from the south, east, north and west
        way = Vector((math.sin(q * math.pi / 2), -math.cos(q * math.pi / 2), 0))
        cam = camera(tuple(way * 20 + Vector((0, 0, -0.16))), (0, 0, -0.16))
        cam.data.type, cam.data.ortho_scale = 'ORTHO', 9.72
        sides.append(render(1024, 58, 120, exposure=0.7))
    strip = Image.new('RGB', (sides[0].width, sides[0].height * 4))
    for i, s in enumerate(sides):
        strip.paste(s, (0, i * s.height))
    g = land()
    # Cracks (red), stone (green) and frost (blue), as a tile.
    n = 512
    d, which = plates(n, 6, 46, 7, wrap=True)
    def cloud(size, seed):
        a = nd.gaussian_filter(np.random.default_rng(seed).standard_normal((n, n)), size, mode='wrap')
        return a / a.std()
    red = np.exp(-(d / 0.040) ** 2) * smooth(-1.0, 0.6, cloud(26, 1)) + 0.25 * np.exp(-(d / 0.14) ** 2)
    green = 0.5 + 0.13 * cloud(9, 2) + 0.10 * cloud(2.2, 3) + 0.18 * (which - 0.5)
    blue = 0.5 + 0.15 * cloud(14, 4) + 0.13 * cloud(1.6, 5)
    tile = Image.fromarray(np.uint8(np.clip(np.dstack([red, green, blue]), 0, 1) * 255))
    path = os.path.join(OUT, 'ground.js')
    open(path, 'w').write(f"// Chess: the pictures of Frost & Ember. Made by dev/art/chess.py; do not edit by hand. They are inside a script\n// because WebGL refuses picture files on a page opened from disk.\nWorkGames.chess.PICTURES = {{\n  board: '{data_uri(top, 84)}',\n  sides: '{data_uri(strip, 80)}',\n  land: '{data_uri(to_image(g), 74)}',\n  stone: '{data_uri(tile, 80)}',\n}};\n")
    print(path, os.path.getsize(path) // 1024, 'KB')
    if QUALITY < 0.3:
        top.convert('RGB').save(os.path.join(OUT, 'board-look.png'))
        strip.save(os.path.join(OUT, 'sides-look.png'))
        to_image(g).save(os.path.join(OUT, 'land-look.png'))
        tile.save(os.path.join(OUT, 'stone-look.png'))


# ------------------------------------------------------------------ the cover
def cover():
    """Two horses nose to nose where the ice ends and the fire begins, their armies behind them."""
    clear()
    board(lettered=False)
    ice, lava = ice_material(), lava_material(heat=2.3, width=0.045, flame=0.40)
    far = lava_material(scale=2.2, width=0.030, heat=0.9)
    x = 1.5
    stand('frost', 'N', (x, -0.47, 0), ice, 0.0)
    stand('ember', 'N', (x, 0.47, 0), lava, math.pi)
    for army, mat, way in (('frost', ice, -1), ('ember', lava, 1)):
        for kind, px, py in (('K', -0.5, 2.5), ('Q', 0.5, 2.5), ('B', -1.5, 1.5), ('R', -2.5, 3.5), ('P', -0.5, 1.5), ('P', 1.5, 2.5), ('P', -3.5, 1.5), ('B', -3.5, 2.5)):
            stand(army, kind, (px, way * py, 0), mat, 0.6 if way < 0 else math.pi + 0.6)
        for i, (px, py, s) in enumerate(((-7.0, 1.6, 2.2), (-8.6, 3.6, 3.0), (-7.4, 5.6, 2.4), (-10.5, 0.9, 3.0))):
            for o in rocks(army, mat if way < 0 else far, i % 2):
                o.matrix_world = Matrix.Translation((px, way * py, -0.5)) @ Matrix.Rotation(i * 1.3, 4, 'Z') @ Matrix.Scale(s, 4) @ o.matrix_world
    box(material('ground', (0.02, 0.026, 0.036), rough=0.5), (60, 60, 0.1), (0, 0, -0.55))
    # The sky at the far end: cold on one side, burning on the other.
    n = 512
    v, u = np.mgrid[0:1:n * 1j, 0:1:n * 1j]
    t = smooth(0.40, 0.60, u + 0.10 * (noise(n, n, n / 5, 5, 3) - 0.5))[..., None]
    cloud = 0.35 + 1.3 * noise(n, n, n / 4, 6, 8)[..., None]
    low = np.exp(-((1 - v) / 0.42) ** 2)[..., None]
    sky = (np.array([0.05, 0.22, 0.48]) * (1 - t) + np.array([0.62, 0.11, 0.012]) * t) * cloud * (0.10 + 1.5 * low)
    m = material('sky', (0, 0, 0), rough=1.0)
    painted(m, as_image(np.clip(sky, 0, 1), 'sky'), into='Emission Color', plane='xz', box=(-15, -2, 15, 12), strength=2.2)
    mesh('sky', [(-15, 0, -2), (15, 0, -2), (15, 0, 12), (-15, 0, 12)], [(0, 1, 2, 3)], m, False, loc=(-14, 0, 0), rot=(0, 0, math.pi / 2))
    g = np.random.default_rng(5)
    snow = material('snow', (0.9, 0.97, 1.0), glow=1.3, glow_colour=(0.75, 0.92, 1.0))
    spark = material('spark', (0, 0, 0), glow=3.0, glow_colour=(1.0, 0.24, 0.02))
    for i in range(150):
        way = -1 if i % 2 else 1
        at = (float(g.uniform(-3.0, 3.2)), way * abs(float(g.normal(0.35, 1.3))), float(g.uniform(0.15, 2.2)))
        primitive('uv_sphere', snow if way < 0 else spark, at, scale=float(g.uniform(0.004, 0.013)), segments=8, ring_count=6)
    light('AREA', (3.0, -5.0, 5.0), 420, (0.70, 0.87, 1.0), 2.0, (x, -0.4, 0.4))
    light('AREA', (-3.5, -3.5, 3.0), 500, (0.45, 0.78, 1.0), 2.5, (x, -0.6, 0.5))  # through the ice from behind
    light('AREA', (-2.5, 4.5, 3.2), 420, (1.0, 0.42, 0.12), 2.5, (x, 0.6, 0.5))
    light('AREA', (4.5, 3.5, 4.0), 110, (1.0, 0.72, 0.50), 2.0, (x, 0.5, 0.4))
    light('AREA', (x + 0.4, -2.6, 2.6), 90, (0.85, 0.96, 1.0), 0.8, (x, -0.5, 0.6))  # an edge on the ice
    light('POINT', (x + 0.15, 0.12, 0.20), 3, (1.0, 0.36, 0.08), 0.15)
    world((0.05, 0.07, 0.11), 0.7)
    camera((4.35, 0.0, 0.86), (x, 0.0, 0.40), lens=43, fstop=1.6, focus=(x + 0.08, 0, 0.5))
    a = bloom(to_float(render(1920, 1080, 260, exposure=0.35, bounces=10)), 0.82, 26, 0.55)
    grey = a.mean(2, keepdims=True)
    save(to_image(vignette(np.clip(grey + (a - grey) * 1.12, 0, 1), 0.40, floor=0.45)), 'cover.webp', 86)


{'pieces': pieces, 'ground': ground, 'cover': cover, 'look': look}[WHAT]()
