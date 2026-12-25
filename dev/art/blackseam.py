# Renders the menu cover for Blackseam: the bottom of the Deepest Shaft, and the Mother Lode with her furnace lit. The
# monsters, the miner and every texture are the game's own, taken out of it by models.cjs. Development only; how to get
# Blender's Python module is written at the top of studio.py.
#
#   node dev/art/models.cjs blackseam /tmp/blackseam.json
#   /tmp/blender/bin/python dev/art/blackseam.py cover games/blackseam 1 /tmp/blackseam.json
import base64
import io
import json

import numpy as np

from studio import *

DATA = json.load(open(sys.argv[4]))
LAYER = DATA['layerOf']


def strip(key):
    return np.asarray(Image.open(io.BytesIO(base64.b64decode(DATA[key].split(',')[1]))).convert('RGB')).astype(np.float32) / 255


SKINS, SHINE = strip('skins'), strip('shine')
made = {}
# Fire is painted nearly white; the camera needs it deeper to keep it orange.
TINT = {LAYER[k]: v for k, v in {'f6': (1, 0.34, 0.035), 'crack': (1.4, 0.6, 0.12), 'glowFire': (1.6, 0.9, 0.28), 'w6': (1, 0.5, 0.1)}.items()}


def skin(lay, glow=6.0, wet=0.0):
    """The material for one 64 x 64 skin, its pixels left square."""
    if isinstance(lay, str):
        lay = LAYER[lay]
    key = (lay, glow, wet)
    if key in made:
        return made[key]
    px, lit = SKINS[lay * 64:lay * 64 + 64], SHINE[lay * 64:lay * 64 + 64]
    m = material(f'skin{lay}', (0.5, 0.5, 0.5), rough=0.78 - 0.5 * wet)
    t = m.node_tree
    base = px * (0.12 if lay == LAYER['f6'] else 1)  # molten: it shines, it is not lit
    tex = painted(m, as_image(base, f'px{lay}', colour=True), extend='REPEAT')
    tex.interpolation = 'Closest'
    if lit.max() > 0:
        e = painted(m, as_image(px * lit * np.array(TINT.get(lay, (1, 1, 1)), np.float32), f'lit{lay}', colour=True), into='Emission Color', extend='REPEAT', strength=glow)
        e.interpolation = 'Closest'
    # the painted shading doubles as relief, as it does in the game
    grey = px @ np.array([0.3, 0.55, 0.15], np.float32)
    h = as_image(np.kron(grey, np.ones((4, 4), np.float32)), f'h{lay}')
    b = t.nodes.new('ShaderNodeBump')
    b.inputs['Strength'].default_value = 0.55
    b.inputs['Distance'].default_value = 0.03
    hi = t.nodes.new('ShaderNodeTexImage')
    hi.image, hi.extension = h, 'REPEAT'
    t.links.new(hi.outputs[0], b.inputs['Height'])
    t.links.new(b.outputs[0], bsdf(m).inputs['Normal'])
    made[key] = m
    return m


def model(name, loc=(0, 0, 0), turn=0.0, scale=1.0, glow=6.0, lean=0.0):
    """A model from the game. Its y is up and it faces +z; here z is up and it faces the camera, which looks along +y."""
    for part in DATA['models'][name]:
        pos = np.array(part['pos']).reshape(-1, 3)
        uv = np.array(part['uv']).reshape(-1, 2)
        lay = part['lay']
        tris = np.array(part['idx']).reshape(-1, 3)
        quads = [(t[0][0], t[0][1], t[0][2], t[1][2]) for t in tris.reshape(-1, 2, 3)]
        used = sorted({lay[q[0]] for q in quads})
        me = bpy.data.meshes.new(name)
        me.from_pydata([(p[0], -p[2], p[1]) for p in pos], [], [tuple(int(i) for i in q) for q in quads])
        for l in used:
            me.materials.append(skin(int(l), glow))
        me.polygons.foreach_set('material_index', [used.index(lay[q[0]]) for q in quads])
        layer = me.uv_layers.new()
        loops = np.zeros(len(me.loops), np.int32)
        me.loops.foreach_get('vertex_index', loops)
        layer.data.foreach_set('uv', uv[loops].ravel())
        me.validate()
        me.update()
        place(bpy.data.objects.new(name, me), loc, (lean, 0, turn), scale)


def slab(lay, origin, u, v, nu, nv, rough=0.0, seed=0, tile=1.0, glow=6.0, wet=0.0, keep=None):
    """A sheet of blocks from origin along u and v, one skin to each block, its corners knocked about by rough."""
    rng = np.random.default_rng(seed)
    o, u, v = Vector(origin), Vector(u), Vector(v)
    n = u.cross(v).normalized()
    k = 2
    push = rng.normal(0, rough, (nv * k + 1, nu * k + 1)) + nd.gaussian_filter(rng.normal(0, rough * 5, (nv * k + 1, nu * k + 1)), 2)
    verts = [o + u * (i / k) + v * (j / k) + n * float(push[j, i]) for j in range(nv * k + 1) for i in range(nu * k + 1)]
    faces, uvs = [], []
    for j in range(nv * k):
        for i in range(nu * k):
            if keep and not keep((o + u * ((i + 0.5) / k) + v * ((j + 0.5) / k))):
                continue
            a = j * (nu * k + 1) + i
            faces.append((a, a + 1, a + nu * k + 2, a + nu * k + 1))
            uvs += [(i / k, j / k), ((i + 1) / k, j / k), ((i + 1) / k, (j + 1) / k), (i / k, (j + 1) / k)]
    o2 = mesh('slab', verts, faces, skin(lay, glow, wet), smooth=False)
    layer = o2.data.uv_layers.new()
    layer.data.foreach_set('uv', (np.array(uvs) * tile * np.array([u.length, v.length])).ravel())
    return o2


def beam(lay, a, b, w=0.3, d=None, tile=1.0, glow=6.0):
    """A squared timber or bar from a to b."""
    a, b = Vector(a), Vector(b)
    d = d or w
    L = (b - a).length
    q = (b - a).to_track_quat('Z', 'Y')
    c = [(-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2)]
    verts = [a + q @ Vector((x, y, z)) for z in (0, L) for x, y in c]
    faces = [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (3, 2, 1, 0), (4, 5, 6, 7)]
    o = mesh('beam', verts, faces, skin(lay, glow), smooth=False)
    o.data.uv_layers.new().data.foreach_set('uv', np.array([[s * f for s, f in zip(p, (tile, tile))] for p in ([(0, 0), (w, 0), (w, L), (0, L)] * 4 + [(0, 0), (w, 0), (w, d), (0, d)] * 2)]).ravel())
    return o


def cover():
    rng = np.random.default_rng(4)
    world((0.004, 0.006, 0.012), 1.0)

    # ---- the pit: rock on all sides, a ledge of timber, and slag in the trenches either side of the way in
    trench = lambda p: not (1.75 < abs(p.x) < 3.1 and -1.0 < p.y < 11)
    slab('f1', (-9, -5, 0), (1, 0, 0), (0, 1, 0), 18, 18, 0.018, 1, keep=trench, wet=0.35)
    for s in (-1, 1):
        x0, x1 = sorted((1.75 * s, 3.1 * s))
        slab('f6', (x0 - 0.2, -1, -0.16), (1, 0, 0), (0, 1, 0), 2, 12, 0.0, 2, glow=0.3)
        slab('w1', (1.75 * s, -1, -0.5), (0, 1, 0), (0, 0, 0.5), 12, 1, 0.0, 3)
        slab('w1', (3.1 * s, -1, -0.5), (0, 1, 0), (0, 0, 0.5), 12, 1, 0.0, 3)
        slab('w1', (6.4 * s, -5, 0), (0, 1, 0), (0, 0, 1), 18, 14, 0.09, 5 + s)
        slab('w6', (6.25 * s, 2, 0), (0, 1, 0), (0, 0, 1), 7, 3, 0.12, 8 + s, glow=0.25)
    slab('w1', (-9, 11.5, 0), (1, 0, 0), (0, 0, 1), 18, 14, 0.12, 9)

    # ---- rails in, and the timbers
    for k in range(26):
        y = -4.5 + k * 0.5
        beam('wood', (-0.62, y, 0.02), (0.62, y + rng.normal(0, 0.03), 0.02), 0.15, 0.06)
    for s in (-1, 1):
        beam('iron', (0.42 * s, -5, 0.08), (0.42 * s, 5.2, 0.08), 0.06, 0.07)
    for s in (-1, 1):
        beam('wood', (3.55 * s, -0.4, 0), (3.2 * s, -0.4, 4.6), 0.42, 0.42)
        beam('wood', (5.6 * s, 6.5, 0), (5.3 * s, 6.5, 9), 0.4)
        beam('wood', (5.6 * s, 10.0, 0), (5.3 * s, 10.0, 9), 0.4)
        beam('wood', (3.3 * s, -0.4, 3.0), (2.1 * s, -0.4, 4.3), 0.26, 0.24)
        beam('wood', (5.4 * s, 6.5, 5.6), (3.9 * s, 6.5, 7.3), 0.26)
    beam('wood', (-4.2, -0.4, 4.45), (4.2, -0.4, 4.45), 0.46, 0.46)
    beam('wood', (-6.4, 6.5, 7.4), (6.4, 6.5, 7.4), 0.42)
    beam('wood', (-6.4, 10.0, 7.9), (6.4, 10.0, 7.9), 0.42)
    # skips on chains
    for x, y, z, turn in ((-4.1, 5.0, 4.6, 0.4), (3.9, 7.6, 5.6, -0.3)):
        q = Vector((x, y, z))
        for dx in (-0.45, 0.45):
            for dy in (-0.32, 0.32):
                beam('iron', q + Vector((dx, dy, 0.55)), q + Vector((0, 0, 1.35)), 0.035)
        for k in range(46):
            r = k % 2
            beam('iron', q + Vector((0, 0, 1.3 + k * 0.17)), q + Vector((0, 0, 1.5 + k * 0.17)), 0.03 + 0.06 * r, 0.09 - 0.06 * r)
        c, s = math.cos(turn), math.sin(turn)
        ring = lambda w, d, h: [q + Vector((c * a * w - s * b * d, s * a * w + c * b * d, h)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        lo, hi = ring(0.38, 0.26, -0.35), ring(0.62, 0.42, 0.55)
        o = mesh('skip', lo + hi, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (3, 2, 1, 0)], skin('rust'), smooth=False)
        o.data.uv_layers.new().data.foreach_set('uv', np.array([(0, 0), (1, 0), (1, 1), (0, 1)] * 5, float).ravel())
    # loose rock
    for k in range(70):
        a = rng.uniform(-1, 1)
        x = math.copysign(rng.uniform(3.3, 6.2), a)
        s = rng.uniform(0.08, 0.34)
        o = primitive('cube', skin('stone' if k % 3 else 'w6', 0.25), (x, rng.uniform(-1, 10), s * 0.3), tuple(rng.uniform(0, 3, 3)), s / 2, smooth=False, size=2)

    # ---- who is here
    model('lode', (0.1, 6.0, 0), 0.0, 2.25, glow=0.55)
    model('hollowA', (-2.55 + 1.2, 3.4, 0), 0.35, 1.05, glow=4)
    model('hollowB', (1.55, 4.0, 0), -0.4, 1.05, glow=4)
    model('hollowA', (-4.4, 4.6, 0), 0.6, 1.05, glow=4)
    model('hollowB', (4.3, 3.0, 0), -0.7, 1.05, glow=4)
    model('foreman', (4.8, 6.2, 0), -0.6, 1.1, glow=4)
    model('gloamer', (-3.7, 7.4, 4.0), 0.4, 1.3, glow=3)
    model('miner', (-0.12, 0.35, 0), 0.12, 1.0, glow=1.5)

    # ---- light: her furnace, the slag, your lamp, and a little night down the shaft
    light('POINT', (0.1, 4.75, 2.2), 95, (1, 0.3, 0.05), 0.25)
    light('AREA', (0.1, 9.6, 1.0), 300, (1, 0.2, 0.03), 2.4, target=(0.1, 9.4, 6)).visible_camera = False
    for s in (-1, 1):
        for y in (0.4, 3.2, 6.4, 9.4):
            light('AREA', (2.4 * s, y, -0.08), 30, (1, 0.24, 0.03), 1.2, target=(2.4 * s, y, 3)).visible_camera = False
    light('SPOT', (-0.1, 0.1, 1.0), 1500, (0.6, 0.86, 1.0), 0.02, target=(0.3, 6.0, 4.0), spot=0.36)
    light('SPOT', (-3.4, 8.8, 13), 9000, (0.26, 0.46, 1.0), 0.4, target=(0.6, 6.4, 1), spot=0.40)
    light('SPOT', (4.6, 1.0, 9.0), 1500, (0.26, 0.46, 1.0), 0.6, target=(0.8, 6.0, 3.6), spot=0.6)
    light('AREA', (-2.4, 1.8, 2.6), 70, (0.35, 0.55, 1.0), 1.0, target=(-0.1, 0.3, 0.9)).visible_camera = False
    light('AREA', (1.9, 1.6, 0.7), 60, (1.0, 0.3, 0.06), 0.8, target=(-0.1, 0.3, 0.7)).visible_camera = False
    light('AREA', (0.2, -3.6, 3.0), 12, (0.4, 0.55, 1.0), 1.4, target=(-0.1, 0.3, 0.8))

    # sparks off the slag
    hot = material('hot', (1, 0.35, 0.05), glow=0.4, glow_colour=(1, 0.24, 0.02))
    for k in range(150):
        s = rng.uniform(0.008, 0.026) * (1.0 if k % 9 else 1.8)
        p = (rng.normal(0, 3.0), rng.uniform(-1.4, 9), abs(rng.normal(0, 2.2)) + 0.1)
        if abs(p[0]) < 0.35 and p[1] < 0.2:
            continue
        primitive('cube', hot, p, tuple(rng.uniform(0, 3, 3)), s, smooth=False, size=1.6)

    # dust in the air, for the beams to show in
    air = bpy.data.materials.new('air')
    air.use_nodes = True
    t = air.node_tree
    t.nodes.clear()
    v = t.nodes.new('ShaderNodeVolumeScatter')
    v.inputs['Density'].default_value = 0.022
    v.inputs['Anisotropy'].default_value = 0.35
    v.inputs['Color'].default_value = (0.9, 0.85, 0.8, 1)
    t.links.new(v.outputs[0], t.nodes.new('ShaderNodeOutputMaterial').inputs['Volume'])
    primitive('cube', air, (0, 3, 6.4), scale=(6.3, 8.2, 7.0), smooth=False, size=2)

    camera((0.25, -4.1, 1.12), (0.02, 3.0, 2.0), lens=26, fstop=5.6, focus=(0, 1.8, 1))
    scene.cycles.volume_max_steps = 128
    scene.cycles.volume_step_rate = 4
    a = to_float(render(1920, 1080, 420, exposure=0.45, look='AgX - High Contrast', bounces=4))
    a = bloom(a, 0.72, 26 * SCALE, 0.55)
    grey = a @ np.array([0.3, 0.59, 0.11])
    a = grey[..., None] + (a - grey[..., None]) * 1.18
    a = vignette(a, 0.42, 0.45)
    save(to_image(a), 'cover.webp', 84)


if WHAT == 'cover':
    cover()
