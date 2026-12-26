# The car: a made-up square hatchback of about 1990, built for gravel. Real sizes: 4.0 m long, 2.56 m between the axles.
# Here x is forwards, y is to the left and z is up; written out as x forwards, y up, z to the right, like the game.
# Writes car.json: { body, glass, wheel }, each with positions, slopes, part numbers and how open each point is to the sky.
from kit import *
import bmesh, json, base64
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
A = np.array
# 0 paint, 1 glass, 2 black plastic, 3 headlamp, 4 tail lamp, 5 tyre, 6 rim, 7 bright metal, 8 cabin, 9 mudflap, 10 rubber seal, 11 red, 12 grille, 13 crew, 14 lens of the pod
PAINT, GLASS, BLACK, LAMP, TAIL, TYRE, RIM, METAL, CABIN, FLAP, SEAL, RED, GRILLE, CREW, POD = range(15)
fresh()
mats = []
for i in range(15): mats.append(bpy.data.materials.new(f'p{i}'))
AXLES = (1.16, -1.40); R = 0.32
OBJ = {'body': [], 'glass': [], 'wheel': []}

def made(name, bm, part, into='body', smooth=38):
    me = bpy.data.meshes.new(name); bm.normal_update(); bm.to_mesh(me); bm.free()
    for m in mats: me.materials.append(m)
    if part is not None:
        for p in me.polygons: p.material_index = part
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool)); me.set_sharp_from_angle(angle=math.radians(smooth))
    OBJ[into].append(o); return o

def box(size, at, part, bevel=0.0, seg=2, rot=(0, 0, 0), into='body', taper=None, mirror=False):
    for s in ((1, -1) if mirror else (1,)):
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts:
            v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
            if taper: taper(v.co)
        if bevel: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=seg, profile=0.5, affect='EDGES', clamp_overlap=True)
        m = Matrix.Translation((at[0], at[1] * s, at[2])) @ Matrix.Rotation(rot[2] * s, 4, 'Z') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[0] * s, 4, 'X')
        bm.transform(m); made('box', bm, part, into)

def turned(profile, part, m=Matrix(), n=24, into='body', parts=None):
    """profile: (radius, along) pairs, turned round the x axis"""
    bm = bmesh.new(); rows = []
    for r, a in profile:
        rows.append([bm.verts.new((a, r * math.cos(t), r * math.sin(t))) for t in np.linspace(0, 2 * math.pi, n, endpoint=False)] if r > 1e-6 else [bm.verts.new((a, 0, 0))])
    for i in range(len(rows) - 1):
        p, q = rows[i], rows[i + 1]
        for k in range(n):
            a, b = p[k % len(p)], p[(k + 1) % len(p)]; c, d = q[(k + 1) % len(q)], q[k % len(q)]
            f = [x for j, x in enumerate((a, b, c, d)) if x not in (a, b, c, d)[:j]]
            if len(f) > 2:
                f = bm.faces.new(f); f.material_index = parts[i] if parts else part
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.transform(m); return made('turned', bm, None if parts else part, into, 30)

def pipe(points, r, part, n=8, into='body', mirror=False):
    for s in ((1, -1) if mirror else (1,)):
        P = [Vector((p[0], p[1] * s, p[2])) for p in points]; bm = bmesh.new(); rows = []
        for i, p in enumerate(P):
            t = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized(); a = t.cross(Vector((0.21, 0.37, 0.9))).normalized(); b = t.cross(a)
            rows.append([bm.verts.new(p + r * (math.cos(u) * a + math.sin(u) * b)) for u in np.linspace(0, 2 * math.pi, n, endpoint=False)])
        for i in range(len(rows) - 1):
            for k in range(n): bm.faces.new((rows[i][k], rows[i][(k + 1) % n], rows[i + 1][(k + 1) % n], rows[i + 1][k]))
        for w in (rows[0][::-1], rows[-1]): bm.faces.new(w)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces); made('pipe', bm, part, into, 60)

# ---------------------------------------------------------------- the lower body: one skin, drawn through sections
def pchip(xs, ys):
    from scipy.interpolate import PchipInterpolator
    return PchipInterpolator(xs, ys)
# x:              nose                      bonnet            screen                          tail
X   = [-1.97, -1.90, -1.70, -1.20, -0.60, 0.00, 0.55, 0.85, 1.20, 1.60, 1.86, 1.97, 2.03]
low = [0.340, 0.300, 0.245, 0.205, 0.200, 0.200, 0.200, 0.205, 0.215, 0.225, 0.235, 0.250, 0.275]   # underside
sil = [0.700, 0.740, 0.770, 0.785, 0.790, 0.790, 0.790, 0.790, 0.785, 0.775, 0.745, 0.700, 0.650]   # half width at the sill
mid = [0.755, 0.795, 0.825, 0.842, 0.850, 0.852, 0.850, 0.846, 0.838, 0.820, 0.785, 0.735, 0.680]   # half width at the crease
top = [0.700, 0.745, 0.780, 0.800, 0.806, 0.806, 0.800, 0.790, 0.772, 0.745, 0.710, 0.665, 0.615]   # half width at the shoulder
crz = [0.600, 0.610, 0.618, 0.612, 0.600, 0.588, 0.575, 0.566, 0.554, 0.538, 0.524, 0.516, 0.510]   # height of the crease
shz = [0.835, 0.862, 0.888, 0.892, 0.886, 0.876, 0.858, 0.838, 0.806, 0.762, 0.722, 0.694, 0.668]   # height of the shoulder
dek = [0.850, 0.880, 0.908, 0.914, 0.910, 0.902, 0.892, 0.876, 0.846, 0.802, 0.762, 0.732, 0.704]   # height in the middle
F = [pchip(X, q) for q in (low, sil, mid, top, crz, shz, dek)]

def fillet(P, rad, seg=4):
    """rounds the inner corners of a line of points; always gives the same number of points"""
    P = [A(p, float) for p in P]; out = [P[0]]
    for i in range(1, len(P) - 1):
        a, b, c = P[i - 1], P[i], P[i + 1]; r = min(rad[i], np.linalg.norm(a - b) * 0.49, np.linalg.norm(c - b) * 0.49)
        p, q = b + (a - b) / np.linalg.norm(a - b) * r, b + (c - b) / np.linalg.norm(c - b) * r
        out += [(1 - t) ** 2 * p + 2 * t * (1 - t) * b + t * t * q for t in np.linspace(0, 1, seg + 1)]
    out.append(P[-1]); return A(out)

def section(x, shrink=0.0):
    lo, s, m, t, cz, sz, dz = [float(f(np.clip(x, X[0], X[-1]))) for f in F]
    half = [(0, lo), (s - 0.10, lo), (s, lo + 0.075), (m, cz - 0.012), (m, cz + 0.012), (t, sz), (t - 0.10, sz + (dz - sz) * 0.55), (0, dz)]
    q = fillet(half, [0, 0.05, 0.04, 0.02, 0.02, 0.05, 0.05, 0])
    if shrink: # draws the end in, so that the nose and the tail are round at the edge
        c = A([0, (lo + dz) / 2]); d = q - c; q = c + d * (1 - shrink / np.maximum(np.abs(d).max(0), 0.05))
    return q
nose, tail = X[-1], X[0]
st = [(tail, 0.07), (tail + 0.012, 0.035), (tail + 0.035, 0.012), (tail + 0.075, 0)] + [(x, 0) for x in np.linspace(tail + 0.12, nose - 0.11, 74)] + [(nose - 0.07, 0), (nose - 0.032, 0.012), (nose - 0.011, 0.035), (nose, 0.07)]
bm = bmesh.new(); rows = []
for x, sh in st:
    q = section(x, sh); ring = [bm.verts.new((x, y, z)) for y, z in q] + [bm.verts.new((x, -y, z)) for y, z in q[1:-1][::-1]]; rows.append(ring)
n = len(rows[0])
for i in range(len(rows) - 1):
    for k in range(n): bm.faces.new((rows[i][k], rows[i][(k + 1) % n], rows[i + 1][(k + 1) % n], rows[i + 1][k]))
bm.faces.new(rows[0]); bm.faces.new(rows[-1][::-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
tub = made('tub', bm, PAINT, 'body', 40)

def cut(target, bm, part):
    me = bpy.data.meshes.new('cut'); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    for m in mats: me.materials.append(m)
    for p in me.polygons: p.material_index = part
    c = bpy.data.objects.new('cut', me); bpy.context.scene.collection.objects.link(c)
    m = target.modifiers.new('b', 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = c; m.solver = 'EXACT'
    bpy.context.view_layer.objects.active = target; bpy.ops.object.modifier_apply(modifier='b'); bpy.data.objects.remove(c)

for ax in AXLES: # the wells
    for s in (1, -1):
        b = bmesh.new(); bmesh.ops.create_cone(b, cap_ends=True, segments=40, radius1=0.405, radius2=0.405, depth=0.42)
        b.transform(Matrix.Translation((ax, s * 0.80, R + 0.015)) @ Matrix.Rotation(math.pi / 2, 4, 'X')); cut(tub, b, BLACK)
def hollow(size, at, part, bevel=0.02, rot=(0, 0, 0)):
    b = bmesh.new(); bmesh.ops.create_cube(b, size=1); b.transform(Matrix.Diagonal((*size, 1)))
    if bevel: bmesh.ops.bevel(b, geom=b.edges[:], offset=bevel, segments=2, affect='EDGES')
    b.transform(Matrix.Translation(at) @ Matrix.Rotation(rot[1], 4, 'Y')); cut(tub, b, part)
hollow((0.14, 1.20, 0.105), (2.03, 0, 0.600), BLACK, 0.012)          # headlamps and grille
hollow((0.16, 0.86, 0.120), (2.03, 0, 0.385), BLACK, 0.03)           # air in the bumper
for s in (1, -1): hollow((0.12, 0.17, 0.085), (2.01, s * 0.565, 0.395), BLACK, 0.02); hollow((0.12, 0.30, 0.165), (-1.97, s * 0.545, 0.735), BLACK, 0.012)
hollow((0.07, 0.52, 0.13), (-1.975, 0, 0.70), BLACK, 0.012)          # where the number plate goes
for s in (1, -1): hollow((0.24, 0.24, 0.05), (1.34, s * 0.30, 0.842), BLACK, 0.012, (0, 0.11, 0))   # vents in the bonnet

# flared arches: a smooth lip round each wheel
def width(x, z):
    q = section(x); q = q[(q[:, 0] > 0.45)]; o = np.argsort(q[:, 1]); return float(np.interp(z, q[o, 1], q[o, 0]))
def arch(ax, s):
    bm = bmesh.new(); rows = []; y = 0.852 if ax > 0 else 0.852
    prof = [(0.400, 0.60, 0), (0.392, y + 0.030, 0), (0.400, y + 0.052, 0), (0.418, y + 0.058, 0), (0.438, y + 0.053, 0.05), (0.466, y, 0.42), (0.500, y, 0.80), (0.530, y, 1.12)]
    for t in np.linspace(-0.20, math.pi + 0.20, 44):
        k = 1 + 0.10 * abs(math.cos(t)) ** 3 * 0; ring = []
        for j, (r, w, on) in enumerate(prof):
            e = (r - 0.400) * (1.0 if t < math.pi / 2 else 1.0); z = R + 0.012 + r * math.sin(t)
            x = ax + r * math.cos(t); w = w if on == 0 else (y + 0.056) * (1 - on) + width(x, z) * on - (0.010 if on > 1 else 0); ring.append(bm.verts.new((x, s * w, z)))
        rows.append(ring)
    for i in range(len(rows) - 1):
        for k in range(len(prof) - 1): bm.faces.new((rows[i][k], rows[i][k + 1], rows[i + 1][k + 1], rows[i + 1][k]))
    for e in (rows[0], rows[-1]): bm.faces.new(e)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); o = made('arch', bm, PAINT, 'body', 50)
    c = sum((p.center.y * s * p.area for p in o.data.polygons)); return o
for ax in AXLES:
    for s in (1, -1): arch(ax, s)

# ---------------------------------------------------------------- the cabin: pillars and roof in one skin, with the glass let in
def plan(z):
    k = max(0.0, (z - 0.86) / (1.375 - 0.86)); f = 0.845 - 0.80 * k ** 0.94; r = -1.80 + 0.33 * k + 0.05 * k * k; w = 0.772 - 0.150 * k ** 1.15; return f, r, w
def ring_points(z, inset=0.0):
    f, r, w = plan(z); f -= inset; r += inset; w -= inset; bow = 0.085 * (1 - 0.25 * (z - 0.86)); rb = 0.03
    # clockwise from the middle of the windscreen; pillars and windows always fall on the same points
    side = [0.0, 0.045, 0.10, 0.16, 0.24, 0.32, 0.395, 0.435, 0.475, 0.55, 0.63, 0.71, 0.775, 0.84, 0.915, 0.965, 1.0]
    half = [(f + bow * (1 - (u / 0.94) ** 2) * 0.9 - 0.02, w * u) for u in (0, 0.18, 0.36, 0.54, 0.70, 0.82, 0.90)] + [(f - 0.035, w * 0.965), (f - 0.075, w * 0.995)]
    a, b = f - 0.11, r + 0.09
    half += [(a + (b - a) * u, w * (1 + 0.012 * math.sin(math.pi * u))) for u in side] + [(r + 0.045, w * 0.985), (r + 0.012, w * 0.95)]
    half += [(r - rb * (1 - (u / 0.9) ** 2), w * u) for u in (0.88, 0.74, 0.55, 0.37, 0.18, 0)]
    return half
Z = [0.845, 0.885, 0.915, 1.0, 1.09, 1.18, 1.265, 1.300, 1.325, 1.345, 1.360, 1.370]
IN = [0, 0, 0, 0, 0, 0, 0, 0, 0.004, 0.016, 0.040, 0.075]
bm = bmesh.new(); rows = []
for z, inn in zip(Z, IN):
    h = ring_points(min(z, 1.345), inn); crown = 0.030 * max(0, (z - 1.32) / 0.05)
    P = [(x, y, z) for x, y in h] + [(x, -y, z) for x, y in h[1:-1][::-1]]; rows.append([bm.verts.new(p) for p in P])
n = len(rows[0]); H = len(ring_points(1.0))
for i in range(len(rows) - 1):
    for k in range(n): bm.faces.new((rows[i][k], rows[i][(k + 1) % n], rows[i + 1][(k + 1) % n], rows[i + 1][k]))
# the roof: rows across, bowed a little
last = rows[-1]; pairs = [(last[k], last[(n - k) % n]) for k in range(H)]; prev = None
for a, b in pairs:
    if a is b: line = [a]
    else:
        line = [a]
        for t in (0.15, 0.32, 0.5, 0.68, 0.85): p = a.co.lerp(b.co, t); p.z += 0.045 * (1 - (2 * t - 1) ** 2) * min(1, (a.co.x + 1.50) * 3 + 0.35, (0.12 - a.co.x) * 3 + 0.35); line.append(bm.verts.new(p))
        line.append(b)
    if prev:
        if len(prev) == 1: 
            for q in range(len(line) - 1): bm.faces.new((prev[0], line[q], line[q + 1]))
        elif len(line) == 1:
            for q in range(len(prev) - 1): bm.faces.new((prev[q], line[0], prev[q + 1]))
        else:
            for q in range(len(line) - 1): bm.faces.new((prev[q], line[q], line[q + 1], prev[q + 1]))
    prev = line
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.verts.ensure_lookup_table()
cabin = made('cabin', bm, PAINT, 'body', 32)
# which faces are glass: counted along the ring and up the rows
bm = bmesh.new(); bm.from_mesh(cabin.data); bm.faces.ensure_lookup_table()
def pane(cols, rws): return [bm.faces[r * n + (c % n)] for r in rws for c in cols]
s0 = 9 # first point of the side
panes = [pane(list(range(0, 6)) + list(range(n - 6, n)), range(2, 7)), pane(list(range(H - 6, H - 1)) + list(range(H - 1, H + 4)), range(3, 7))]
for cols in (range(s0 + 2, s0 + 6), range(s0 + 8, s0 + 13)):
    panes.append(pane(cols, range(2, 6))); panes.append(pane([n - 1 - c for c in cols], range(2, 6)))
gl = bmesh.new()
for p in panes:
    r = bmesh.ops.inset_region(bm, faces=p, thickness=0.020, depth=-0.004, use_boundary=True, use_even_offset=True)
    for f in r['faces']: f.material_index = SEAL
    r = bmesh.ops.inset_region(bm, faces=p, thickness=0.004, depth=-0.012, use_boundary=True, use_even_offset=True)
    for f in r['faces']: f.material_index = SEAL
    seen = {}
    for f in p:
        vs = []
        for v in f.verts:
            if v not in seen: seen[v] = gl.verts.new(v.co)
            vs.append(seen[v])
        gl.faces.new(vs)
    bmesh.ops.delete(bm, geom=p, context='FACES')
bm.to_mesh(cabin.data); bm.free(); cabin.data.set_sharp_from_angle(angle=math.radians(32))
bmesh.ops.recalc_face_normals(gl, faces=gl.faces)
for f in gl.faces:
    if f.calc_center_median().x > -5 and f.normal.dot(f.calc_center_median() - Vector((-0.5, 0, 0.9))) < 0: f.normal_flip()
made('glass', gl, GLASS, 'glass', 60)

# ---------------------------------------------------------------- lamps, bumpers, scoops, wing
for s in (1, -1):
    box((0.05, 0.255, 0.085), (1.985, s * 0.455, 0.600), LAMP, 0.012); box((0.02, 0.07, 0.085), (1.985, s * 0.565 + s * 0.0, 0.600), RED if False else METAL, 0.008)
    box((0.05, 0.285, 0.150), (-1.935, s * 0.545, 0.735), TAIL, 0.012); turned([(0, 0.01), (0.045, 0.006), (0.052, -0.01), (0.052, -0.05)], LAMP, Matrix.Translation((1.985, s * 0.565, 0.395)), 18)
for z in (0.570, 0.590, 0.610, 0.630): box((0.02, 0.60, 0.007), (1.985, 0, z), GRILLE, 0.002, 1)
for z in np.linspace(0.345, 0.425, 5): box((0.015, 0.80, 0.006), (1.985, 0, z), GRILLE, 0, 1)
for y in np.linspace(-0.36, 0.36, 9): box((0.015, 0.006, 0.10), (1.982, y, 0.385), GRILLE, 0, 1)
box((0.012, 0.46, 0.105), (-1.955, 0, 0.700), METAL, 0.004)
box((0.40, 1.30, 0.022), (1.86, 0, 0.232), BLACK, 0.008); box((0.70, 1.0, 0.02), (1.50, 0, 0.205), METAL, 0.006, rot=(0, 0.02, 0))   # splitter and sump guard
box((0.13, 1.44, 0.17), (-1.935, 0, 0.470), PAINT, 0.035, 3); box((0.06, 1.20, 0.05), (-1.975, 0, 0.500), BLACK, 0.01)
box((1.70, 0.05, 0.085), (-0.12, 0.800, 0.235), BLACK, 0.018, mirror=True)
for s in (1, -1):                                                                   # vents: slats
    for k in range(5): box((0.012, 0.225, 0.030), (1.245 + k * 0.045, s * 0.30, 0.843 - k * 0.0045), BLACK, 0.003, 1, rot=(0, 0.8, 0))
box((0.34, 0.36, 0.085), (-0.18, 0, 1.425), PAINT, 0.022, 3, taper=lambda v: setattr(v, 'z', v.z * (1.0 if v.x > 0 else 0.35) - (0 if v.x > 0 else 0.018)))
box((0.02, 0.30, 0.050), (-0.005, 0, 1.430), BLACK, 0.004)
def wing(v): v.z += -0.02 * (v.x / 0.17) ** 2
box((0.34, 1.34, 0.026), (-1.72, 0, 1.478), PAINT, 0.011, 3, rot=(0, -0.13, 0)); box((0.050, 1.34, 0.016), (-1.885, 0, 1.512), BLACK, 0.004, rot=(0, -0.7, 0))
box((0.36, 0.020, 0.130), (-1.735, 0.676, 1.452), PAINT, 0.009, mirror=True); box((0.24, 0.026, 0.150), (-1.60, 0.36, 1.408), PAINT, 0.008, rot=(0, -0.10, 0), mirror=True)
# mirrors, handles, wipers, aerials, tow hooks, exhaust, bonnet pins, mudflaps
box((0.105, 0.175, 0.110), (0.60, 0.895, 0.985), PAINT, 0.030, 3, mirror=True); box((0.008, 0.140, 0.080), (0.545, 0.897, 0.985), METAL, 0.003, mirror=True); box((0.05, 0.09, 0.03), (0.61, 0.795, 0.945), BLACK, 0.008, mirror=True)
box((0.135, 0.022, 0.030), (-0.50, 0.838, 0.800), BLACK, 0.007, mirror=True)
for y0, y1 in ((0.10, 0.62), (-0.52, 0.02)): pipe([(0.865, y0, 0.905), (0.825, (y0 + y1) / 2, 0.945), (0.775, y1, 0.965)], 0.008, BLACK, 6)
pipe([(-0.62, 0.12, 1.385), (-0.70, 0.12, 1.62), (-0.80, 0.12, 1.80)], 0.0035, BLACK, 5); pipe([(-1.15, -0.2, 1.385), (-1.18, -0.2, 1.50)], 0.012, BLACK, 6)
def hook(x, y, z, d): pipe([(x, y, z), (x + 0.07 * d, y, z), (x + 0.085 * d, y, z - 0.03), (x + 0.07 * d, y, z - 0.06), (x, y, z - 0.06)], 0.011, RED, 8)
hook(2.0, -0.38, 0.505, 1); hook(-1.97, 0.55, 0.505, -1)
turned([(0.030, 0.02), (0.042, 0.0), (0.042, -0.12), (0.034, -0.12), (0.034, 0.0)], METAL, Matrix.Translation((-1.99, -0.44, 0.315)) @ Matrix.Rotation(math.pi, 4, 'Z') @ Matrix.Translation((-0.0, 0, 0)), 14)
for s in (1, -1): turned([(0, 0.012), (0.018, 0.010), (0.022, 0)], METAL, Matrix.Translation((1.62, s * 0.50, 0.785)) @ Matrix.Rotation(-math.pi / 2, 4, 'Y'), 10)
for ax in AXLES: box((0.014, 0.265, 0.33), (ax - 0.475, 0.785, 0.235), FLAP, 0.004, rot=(0, 0.13, 0), mirror=True)
# a pod of four lamps across the nose, on a bar
box((0.13, 1.06, 0.045), (1.985, 0, 0.690), BLACK, 0.014)
for y in (-0.405, -0.135, 0.135, 0.405):
    m = Matrix.Translation((2.055, y, 0.775))
    turned([(0.0, -0.095), (0.045, -0.090), (0.085, -0.055), (0.108, 0.0), (0.112, 0.028), (0.103, 0.034), (0.100, 0.020)], BLACK, m, 28); turned([(0.102, 0.022), (0.075, 0.030), (0.035, 0.035), (0, 0.036)], POD, m, 28)

# ---------------------------------------------------------------- inside: cage, seats, two people, dashboard
box((0.30, 1.36, 0.17), (0.50, 0, 0.90), CABIN, 0.04); box((1.9, 1.30, 0.03), (-0.55, 0, 0.62), CABIN); box((0.6, 1.3, 0.25), (-1.45, 0, 0.80), CABIN, 0.02)
for s in (1, -1):
    y = s * 0.345; box((0.13, 0.46, 0.60), (-0.62, y, 0.93), CABIN, 0.05, rot=(0, -0.22, 0)); box((0.15, 0.34, 0.20), (-0.70, y, 1.13), CABIN, 0.05, rot=(0, -0.2, 0)); box((0.42, 0.46, 0.14), (-0.38, y, 0.70), CABIN, 0.05)
    box((0.26, 0.40, 0.42), (-0.46, y, 0.90), CREW, 0.10, 3); pipe([(-0.42, y + 0.19, 1.04), (-0.22, y + 0.21, 0.90), (0.02, y + 0.12, 0.98)], 0.045, CREW, 8); pipe([(-0.42, y - 0.19, 1.04), (-0.22, y - 0.21, 0.90), (0.02, y - 0.12, 0.98)], 0.045, CREW, 8)
    turned([(0, 0.135), (0.075, 0.110), (0.118, 0.045), (0.125, -0.02), (0.112, -0.085), (0.06, -0.125), (0, -0.13)], RED, Matrix.Translation((-0.47, y, 1.205)) @ Matrix.Diagonal((1.0, 0.92, 1, 1)), 18)
    pipe([(0.62, s * 0.66, 0.66), (0.60, s * 0.665, 0.92), (0.02, s * 0.555, 1.300), (-0.78, s * 0.555, 1.318), (-1.48, s * 0.56, 0.90)], 0.022, METAL, 8); pipe([(-0.78, s * 0.70, 0.62), (-0.78, s * 0.555, 1.318)], 0.022, METAL, 8); pipe([(-0.78, s * 0.69, 0.66), (-0.78, -s * 0.555, 1.30)], 0.020, METAL, 8)
pipe([(0.02, -0.555, 1.300), (0.02, 0.555, 1.300)], 0.022, METAL, 8); pipe([(-0.78, -0.555, 1.318), (-0.78, 0.555, 1.318)], 0.022, METAL, 8)
bm = bmesh.new(); ring = [[bm.verts.new(((0.165 + 0.013 * math.cos(b)) * math.cos(a) * 0.35 + 0.22 + 0.013 * math.sin(b), 0.345 + (0.165 + 0.013 * math.cos(b)) * math.sin(a), 0.99 + (0.165 + 0.013 * math.cos(b)) * math.cos(a) * 0.93)) for b in np.linspace(0, 6.283, 6, endpoint=False)] for a in np.linspace(0, 6.283, 20, endpoint=False)]
for i in range(20):
    for k in range(6): bm.faces.new((ring[i][k], ring[i][(k + 1) % 6], ring[(i + 1) % 20][(k + 1) % 6], ring[(i + 1) % 20][k]))
made('steering', bm, CABIN, 'body', 80)

# ---------------------------------------------------------------- one wheel, axle along y, its face towards +y
up = Matrix.Rotation(math.pi / 2, 4, 'Z') # along x becomes along y
T = 0.200
turned([(0.205, 0.088), (0.235, 0.100), (0.275, 0.103), (0.300, 0.094), (0.3095, 0.080), (0.3095, -0.080), (0.300, -0.094), (0.275, -0.103), (0.235, -0.100), (0.205, -0.088)], TYRE, up, 44, 'wheel')
turned([(0.208, 0.086), (0.200, 0.094), (0.192, 0.084), (0.186, 0.040), (0.178, 0.0), (0.180, -0.085), (0.208, -0.088)], RIM, up, 36, 'wheel')
turned([(0.062, 0.030), (0.052, 0.046), (0.030, 0.048), (0.026, 0.040), (0.0, 0.040)], RIM, up, 20, 'wheel', [RIM, RIM, BLACK, BLACK]); turned([(0.150, -0.02), (0.150, 0.0), (0.05, 0.004)], METAL, up, 28, 'wheel'); turned([(0.18, -0.03), (0.0, -0.035)], BLACK, up, 20, 'wheel')
for i in range(6):
    a = i * math.pi / 3
    for d in (-0.17, 0.17):
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts:
            o = v.co.z > 0; r = 0.188 if o else 0.045; t = a + (d if o else d * 0.35); w = 0.030 if o else 0.026
            v.co = Vector((r * math.cos(t) - v.co.x * w * math.sin(t), (0.052 if o else 0.030) + v.co.y * 0.026, r * math.sin(t) + v.co.x * w * math.cos(t)))
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.005, segments=2, affect='EDGES'); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); made('spoke', bm, RIM, 'wheel')
for i in range(5): a = i * 1.2566; turned([(0, 0.056), (0.007, 0.054), (0.008, 0.03)], METAL, up @ Matrix.Translation((0, 0.040 * math.cos(a), 0.040 * math.sin(a))), 6, 'wheel')
for i in range(30): # blocks of the tread
    for j, y in enumerate((-0.074, -0.026, 0.026, 0.074)):
        a = (i + (0.5 if j % 2 else 0) + (0.12 if j in (1, 2) else 0)) * 2 * math.pi / 30; L, wd = (0.046, 0.044) if j in (0, 3) else (0.044, 0.042)
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts:
            tp = 0.86 if v.co.z > 0 else 1.0; v.co = Vector((v.co.x * L * tp, v.co.y * wd * tp, v.co.z * 0.016))
        bm.faces.ensure_lookup_table(); bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -0.5], context='FACES')
        bm.transform(Matrix.Rotation(-a, 4, 'Y') @ Matrix.Translation((0, y, 0.3165 - (0.006 if j in (0, 3) else 0))) @ Matrix.Rotation(0.18 * (1 if j % 2 else -1), 4, 'Z')); made('block', bm, TYRE, 'wheel', 30)

# ---------------------------------------------------------------- how open each point is to the sky, then out
def gather(objs, weighted=True):
    """corner by corner: place, slope, part"""
    P, N, M = [], [], []
    for o in objs:
        me = o.data
        if weighted and len(me.polygons) > 12:
            bpy.context.view_layer.objects.active = o; m = o.modifiers.new('w', 'WEIGHTED_NORMAL'); m.keep_sharp = True; m.weight = 60; bpy.ops.object.modifier_apply(modifier='w'); me = o.data
        me.calc_loop_triangles(); L = len(me.loop_triangles)
        if not L: continue
        co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
        lv = np.empty(L * 3, np.int32); me.loop_triangles.foreach_get('vertices', lv); ll = np.empty(L * 3, np.int32); me.loop_triangles.foreach_get('loops', ll)
        nn = np.empty(len(me.loops) * 3, np.float32); me.corner_normals.foreach_get('vector', nn); mi = np.empty(L, np.int32); me.loop_triangles.foreach_get('material_index', mi)
        P.append(co[lv]); N.append(nn.reshape(-1, 3)[ll]); M.append(np.repeat(mi, 3))
    return np.concatenate(P), np.concatenate(N), np.concatenate(M)
G = {k: gather(v) for k, v in OBJ.items()}
def bvh(parts): v = np.concatenate(parts); return BVHTree.FromPolygons(v.tolist(), np.arange(len(v)).reshape(-1, 3).tolist())
wheels = [G['wheel'][0] * [1, s, 1] + [ax, s * 0.80, R] for ax in AXLES for s in (1, -1)]
floor_ = A([[-5, -5, 0], [5, -5, 0], [5, 5, 0], [-5, -5, 0], [5, 5, 0], [-5, 5, 0]], float)
sky = rng.normal(size=(56, 3)); sky /= np.linalg.norm(sky, axis=1, keepdims=True)
def openness(P, N, tree, reach):
    key, first, back = np.unique(np.round(np.c_[P * 2000, N * 6]).astype(np.int64), axis=0, return_index=True, return_inverse=True); out = np.empty(len(first))
    for q, i in enumerate(first):
        p, nn = Vector(P[i]), N[i]; got = tot = 0.0
        for d in sky:
            c = d @ nn
            if c < 0: d, c = -d, -c
            if c < 0.06: continue
            w = c * (0.55 + 0.45 * d[2]) ; tot += w; h = tree.ray_cast(p + Vector(nn) * 0.004, Vector(d), reach)
            if h[0] is None: got += w
            else: got += w * min(1, (h[3] / reach) ** 1.0) * 0.5
        out[q] = got / max(tot, 1e-6)
    return out[back.ravel()]
def pack(P, N, M, O):
    q = np.c_[np.round(P[:, [0, 2, 1]] * [1, 1, -1] * 8000), np.round(N[:, [0, 2, 1]] * [1, 1, -1] * 127), M, np.round(O * 255)].astype(np.int32)
    u, back = np.unique(q, axis=0, return_inverse=True); e = lambda a, t: base64.b64encode(a.astype(t).tobytes()).decode()
    idx = back.reshape(-1, 3); idx = idx[(idx[:, 0] != idx[:, 1]) & (idx[:, 1] != idx[:, 2]) & (idx[:, 0] != idx[:, 2])]
    # y to the left becomes z to the right: a mirror and a swap of axes, so the triangles keep their way round
    print(len(u), 'points', len(idx), 'triangles', flush=True); assert len(u) < 65536
    return dict(n=len(u), p=e(u[:, :3], '<i2'), s=e(u[:, 3:6], 'i1'), m=e(u[:, 6], 'u1'), o=e(u[:, 7], 'u1'), i=e(idx, '<u2'))
tree = bvh([G['body'][0], *wheels, floor_]); own = bvh([G['wheel'][0]]); out = {}
out['body'] = pack(*G['body'], openness(G['body'][0], G['body'][1], tree, 0.9)); out['glass'] = pack(*G['glass'], np.ones(len(G['glass'][0]))); out['wheel'] = pack(*G['wheel'], openness(G['wheel'][0], G['wheel'][1], own, 0.25))
json.dump(out, open(os.path.join(OUT, 'car.json'), 'w')); print('car.json', os.path.getsize(os.path.join(OUT, 'car.json')) // 1024, 'KB')
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'car.blend'))
