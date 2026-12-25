# Renders the menu cover for Contrail: a Lyrae Vega breaking hard over a sea of cloud, with two of the Korvan behind it.
# The jets are the game's own, taken out of it by models.cjs, and the sky comes from contrail-sky.cjs. Development only;
# how to get Blender's Python module is written at the top of studio.py.
#
#   node dev/art/models.cjs contrail /tmp/contrail.json && node dev/art/contrail-sky.cjs /tmp/sky.png
#   /tmp/blender/bin/python dev/art/contrail.py cover games/contrail 1 /tmp/contrail.json /tmp/sky.png
import base64
import io
import json
import math

import numpy as np

from studio import *
from mathutils import Matrix, Vector  # comes with Blender, so after it

DATA = json.load(open(sys.argv[4]))
SKY = Image.open(sys.argv[5]).convert('RGB')
# The camera and the sun of contrail-sky.cjs
LENS, PITCH, ROLL = 28.0, 0.1, 0.2
VIEW = Matrix.Rotation(PITCH, 3, 'X') @ Matrix.Rotation(math.pi / 2, 3, 'X') @ Matrix.Rotation(ROLL, 3, 'Z')
SUN = Vector((0.33, 0.9, 0.24)).normalized()


def at(u, v, d):
    """A point d metres away, u and v of the picture's width right of and above its middle."""
    k = d * 36 / LENS
    return VIEW @ Vector((u * k, v * k, -d))


def paint(m):
    """A Blender material for one of the game's. Colours there are as painted, so they are taken back to light first."""
    colour = [c**2.2 for c in m['colour']]
    if m['type'] == 'MeshBasicMaterial':
        return material('light', (0, 0, 0), glow=5, glow_colour=colour)
    dark = max(m['colour']) < 0.25
    out = material('paint', colour, rough=0.16 if dark else 0.34, metal=0.0, coat=0.7 if dark else 0.35)
    if not dark and not m.get('map'):
        panels(out, colour)
    if m.get('map'):
        img = Image.open(io.BytesIO(base64.b64decode(m['map'].split(',')[1]))).convert('RGBA')
        a = np.asarray(img).astype(np.float32) / 255
        t = out.node_tree
        tex = painted(out, as_image(a[..., :3] * np.array(m['colour'], np.float32), 'decal', colour=True))
        alpha = t.nodes.new('ShaderNodeTexImage')
        alpha.image = as_image(a[..., 3], 'alpha')
        t.links.new(alpha.outputs[0], bsdf(out).inputs['Alpha'])
    return out


def panels(m, colour):
    """Thin seams between the plates, across and along the jet."""
    t = m.node_tree
    where = t.nodes.new('ShaderNodeTexCoord')
    split, join = t.nodes.new('ShaderNodeSeparateXYZ'), t.nodes.new('ShaderNodeCombineXYZ')
    t.links.new(where.outputs['Object'], split.inputs[0])
    t.links.new(split.outputs['Z'], join.inputs['X'])
    t.links.new(split.outputs['X'], join.inputs['Y'])
    b = t.nodes.new('ShaderNodeTexBrick')
    for key, value in {'Scale': 1.0, 'Mortar Size': 0.018, 'Mortar Smooth': 0.3, 'Brick Width': 2.6, 'Row Height': 1.3}.items():
        b.inputs[key].default_value = value
    b.inputs['Color1'].default_value = (*colour, 1)
    b.inputs['Color2'].default_value = (*[c * 0.88 for c in colour], 1)
    b.inputs['Mortar'].default_value = (*[c * 0.3 for c in colour], 1)
    t.links.new(join.outputs[0], b.inputs['Vector'])
    t.links.new(b.outputs['Color'], bsdf(m).inputs['Base Color'])


def jet(name, where, nose, up, scale=1.0):
    """The jet with its nose and its back pointing these ways, seen from the camera: right, up, towards you."""
    n = (VIEW @ Vector(nose)).normalized()
    u = VIEW @ Vector(up)
    u = (u - n * u.dot(n)).normalized()
    turn = Matrix((u.cross(n), u, n)).transposed()  # the game's x, y and z
    put = Matrix.Translation(where) @ (turn * scale).to_4x4()
    for part in DATA['models'][name]:
        pos = np.array(part['pos']).reshape(-1, 3)
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(p) for p in pos], [], [(i, i + 1, i + 2) for i in range(0, len(pos), 3)])
        me.materials.append(paint(part['mats'][0]))
        if part['uv']:
            uv = me.uv_layers.new()
            uv.data.foreach_set('uv', np.array(part['uv'], np.float32))
        o = bpy.data.objects.new(name, me)
        o.matrix_world = put
        bpy.context.scene.collection.objects.link(o)  # not studio.scene: clear() makes a new one
    return lambda x, y, z: put @ Vector((x, y, z))


def spline(points, step):
    """Even steps along a smooth line through points."""
    p = [Vector(q) for q in points]
    p = [p[0] * 2 - p[1]] + p + [p[-1] * 2 - p[-2]]
    dense = []
    for i in range(1, len(p) - 2):
        for k in range(400):
            t = k / 400
            a, b, c, d = p[i - 1:i + 3]
            dense.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3))
    dense = np.array([tuple(q) for q in dense])
    run = np.r_[0, np.cumsum(np.linalg.norm(np.diff(dense, axis=0), axis=1))]
    return dense, run


class Puffs:
    """Smoke as many soft balls, each lit from the sun's side, laid down from the farthest to the nearest."""

    def __init__(self, w, h):
        self.w, self.h, self.all = w, h, []
        self.g = np.random.default_rng(4)
        n = noise(512, 512, 90, 6, 11)
        self.rough = n
        self.inv = np.array(VIEW.inverted())
        s = self.inv @ np.array(SUN)
        self.sun = np.array([s[0], s[1], 0.35])
        self.sun /= np.linalg.norm(self.sun)

    def project(self, p):
        q = self.inv @ np.asarray(p, float)
        k = LENS / 36 / -q[2]
        return (0.5 + q[0] * k) * self.w, self.h / 2 - q[1] * k * self.w, k * self.w, -q[2]

    def trail(self, points, radius, dense, lit=(1.0, 0.92, 0.8), shade=(0.4, 0.46, 0.64), fade=None, gap=0.3):
        """radius and dense are functions of the metres behind the jet."""
        line, run = spline(points, 0)
        s = 0.0
        while s < run[-1]:
            i = np.searchsorted(run, s)
            r = radius(s)
            a = dense(s) * (1 if fade is None else np.clip((run[-1] - s) / fade, 0, 1))
            p = line[min(i, len(line) - 1)] + self.g.normal(0, 0.33, 3) * r
            self.all.append((p, r * self.g.uniform(0.75, 1.3), a, lit, shade))
            s += r * gap

    def draw(self, img, near=0.0, far=1e9):
        flat = [(self.project(p), r, a, l, s) for p, r, a, l, s in self.all]
        flat = [f for f in flat if near <= f[0][3] < far]
        flat.sort(key=lambda f: -f[0][3])
        for (x, y, k, d), r, a, lit, shade in flat:
            R = max(1.2, r * k)
            x0, x1, y0, y1 = int(x - R), int(x + R) + 2, int(y - R), int(y + R) + 2
            cx0, cx1, cy0, cy1 = max(0, x0), min(self.w, x1), max(0, y0), min(self.h, y1)
            if cx0 >= cx1 or cy0 >= cy1:
                continue
            yy, xx = np.mgrid[cy0:cy1, cx0:cx1]
            nx, ny = (xx - x) / R, (y - yy) / R
            q = nx * nx + ny * ny
            ox, oy = self.g.integers(0, 512, 2)
            f = 200 / max(R, 24)
            n = self.rough[((yy - y0) * f + oy).astype(int) % 512, ((xx - x0) * f + ox).astype(int) % 512]
            m = np.clip(1 - q, 0, 1) ** 1.1 * a * np.clip(1 + n * 0.55, 0, 2)
            nz = np.sqrt(np.clip(1 - q, 0, 1))
            light = np.clip(0.42 + 0.62 * (nx * self.sun[0] + ny * self.sun[1] + nz * self.sun[2]) + n * 0.07, 0, 1)[..., None]
            haze = 1 - math.exp(-d / 2600)
            c = np.array(shade) * (1 - light) + np.array(lit) * light
            c = c * (1 - haze) + np.array((0.86, 0.66, 0.5)) * haze
            m = np.clip(m, 0, 1)[..., None]
            img[cy0:cy1, cx0:cx1] = img[cy0:cy1, cx0:cx1] * (1 - m) + c * m


def glow(img, puffs, p, radius, colour, amount):
    x, y, k, _ = puffs.project(p)
    yy, xx = np.mgrid[0:img.shape[0], 0:img.shape[1]]
    q = np.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (2 * (radius * k) ** 2))[..., None] * amount
    img[:] = 1 - (1 - img) * (1 - np.clip(q * np.array(colour), 0, 1))


def lights():
    light('SUN', (0, 0, 0), 11, (1, 0.68, 0.38), size=0.03).rotation_euler = SUN.to_track_quat('Z', 'Y').to_euler()
    key = VIEW @ Vector((-0.9, 0.8, 0.12))
    light('SUN', (0, 0, 0), 2.4, (0.8, 0.92, 1), size=0.25).rotation_euler = key.to_track_quat('Z', 'Y').to_euler()
    world((0.5, 0.33, 0.24), 0.42, top=(0.08, 0.25, 0.5))


def cover():
    w, h = int(1920 * SCALE), int(1080 * SCALE)
    img = to_float(SKY.resize((w, h), Image.LANCZOS))
    puffs = Puffs(w, h)

    def shoot(build):
        """One layer: the jets that build puts there, over nothing."""
        clear()
        cam = camera((0, 0, 0), (0, 1, 0), lens=LENS)
        cam.rotation_euler = VIEW.to_euler()
        cam.data.clip_end = 5000
        lights()
        spots = build()
        return to_float(render(1920, 1080, 160, transparent=True, look='AgX - Medium High Contrast', exposure=0.35)), spots

    def over(layer):
        a = layer[..., 3:]
        img[:] = img * (1 - a) + layer[..., :3] * a

    def korvan():
        lead = jet('colossus', at(0.2, 0.135, 78), (-0.5, -0.12, 0.85), (0.5, 0.8, 0.3))
        wing = jet('mallet', at(-0.27, 0.155, 150), (0.75, 0.1, 0.62), (-0.45, 0.8, 0.45))
        return lead, wing

    def lyrae():
        return jet('vega', at(-0.03, 0.02, 30), (-0.66, -0.26, 0.7), (0.34, 0.72, 0.62))

    far, (lead, wing) = shoot(korvan)
    near, hero = shoot(lyrae)

    # the trail that names the game: a long loop, thickening with age
    tail = hero(0, 0.4, -10)
    puffs.trail([tail, at(0.09, 0.05, 48), at(0.2, 0.005, 92), at(0.33, 0.06, 150), at(0.3, 0.2, 215), at(0.08, 0.262, 270), at(-0.17, 0.2, 330), at(-0.24, 0.085, 420), at(-0.1, 0.01, 640), at(0.1, -0.02, 1200)],
                lambda s: 0.35 + min(s, 700) * 0.0145, lambda s: 0.62 * min(1, 0.25 + s / 40), fade=300)
    dark = dict(lit=(0.98, 0.78, 0.58), shade=(0.36, 0.38, 0.48))
    puffs.trail([lead(0, 0.3, -11), at(0.27, 0.165, 120), at(0.42, 0.2, 200), at(0.6, 0.2, 300)], lambda s: 0.5 + s * 0.012, lambda s: 0.3, **dark)
    puffs.trail([wing(0, 0.3, -8), at(-0.36, 0.14, 180), at(-0.55, 0.1, 260)], lambda s: 0.5 + s * 0.012, lambda s: 0.3, **dark)
    puffs.draw(img, near=78)
    over(far)
    # a missile on its way, from under the leader's wing
    head = at(0.222, -0.118, 40)
    puffs.trail([head, at(0.262, -0.105, 44), at(0.318, -0.05, 52), at(0.325, 0.03, 63), lead(5, -1, 2)], lambda s: 0.22 + s * 0.022, lambda s: 0.55, lit=(1.0, 0.9, 0.78), shade=(0.5, 0.5, 0.58))
    puffs.draw(img, far=78)
    glow(img, puffs, head, 0.35, (1, 0.85, 0.6), 1.4)
    glow(img, puffs, head, 1.6, (1, 0.45, 0.12), 0.7)
    for x in (-1.1, 1.1):
        glow(img, puffs, hero(x, 0.2, -10.4), 0.75, (0.5, 1.0, 0.95), 1.0)
        glow(img, puffs, hero(x, 0.2, -12), 1.7, (0.1, 0.75, 0.75), 0.6)
        glow(img, puffs, lead(x, 0.2, -11.4), 1.8, (1, 0.5, 0.16), 0.8)
    over(near)

    # vapour torn off the wingtips and lying over the wings
    wake = Puffs(w, h)
    back = (hero(0, 0, -1) - hero(0, 0, 0)).normalized()
    turn = (VIEW @ Vector((0.4, 0.9, 0))).normalized()
    for s in (-1, 1):
        tip = hero(s * 7.6, 0.2, -4.4)
        wake.trail([tip, tip + back * 8, tip + back * 18 + turn * 1.2, tip + back * 32 + turn * 5], lambda q: 0.07 + q * 0.012, lambda q: 0.2, fade=26, lit=(1, 0.95, 0.88), shade=(0.72, 0.8, 0.9), gap=0.35)
    wake.draw(img)

    a = bloom(img, 0.74, 30 * SCALE, 0.5)
    a = rays(a, (0.79, 0.3), 0.35, threshold=0.72)
    a = vignette(a, 0.34, 0.22)
    grey = a @ np.array([0.3, 0.59, 0.11])
    a = np.clip(grey[..., None] + (a - grey[..., None]) * 1.14, 0, 1)
    save(to_image(a), 'cover.webp', 88)


if WHAT == 'cover':
    cover()
