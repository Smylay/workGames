# The art of Word Guess's Departures look, modelled and rendered with Blender's Python module.
# Development only: the game loads the finished pictures and never needs this.
#
#   python3 -m venv /tmp/blender && /tmp/blender/bin/pip install bpy pillow numpy fonttools brotli
#   npm pack @fontsource/barlow-condensed && tar xzf fontsource-barlow-condensed-*.tgz
#   /tmp/blender/bin/python dev/art/word-guess.py hall  games/word-guess    writes hall.webp
#   /tmp/blender/bin/python dev/art/word-guess.py cover games/word-guess \
#       package/files/barlow-condensed-latin-600-normal.woff2               writes cover.webp
#
# A last argument from 0 to 1 sets the quality (default 1), for quick looks.
import io
import math
import os
import random
import sys
import tempfile

import bpy
import numpy as np
from mathutils import Vector
from PIL import Image, ImageDraw, ImageFilter, ImageFont

WHAT, OUT = sys.argv[1], sys.argv[2]
FONT = sys.argv[3] if WHAT == 'cover' else None
REST = sys.argv[4 if WHAT == 'cover' else 3 :]
QUALITY = float(REST[0]) if REST else 1.0
TMP = tempfile.gettempdir()
rng = random.Random(4)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def render(name, w, h, samples, exposure=0.0, transform='AgX'):
    build()
    r = scene.render
    r.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = max(8, int(samples * QUALITY))
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    r.resolution_x, r.resolution_y, r.resolution_percentage = int(w), int(h), 100
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_mode = 'RGB'
    scene.view_settings.view_transform = transform
    scene.view_settings.look = 'AgX - Medium High Contrast' if transform == 'AgX' else 'None'
    scene.view_settings.exposure = exposure
    r.filepath = os.path.join(TMP, name)
    bpy.ops.render.render(write_still=True)
    return Image.open(r.filepath).convert('RGB')


def material(name, colour, rough=0.5, metal=0.0, glow=0.0, coat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*colour, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat
    if glow:
        b.inputs['Emission Color'].default_value = (*colour, 1)
        b.inputs['Emission Strength'].default_value = glow
    return m


def box(at, size, mat, rot=(0, 0, 0), bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at, rotation=rot)
    o = bpy.context.object
    o.scale = size
    o.data.materials.append(mat)
    if bevel:
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        b = o.modifiers.new('b', 'BEVEL')
        b.width, b.segments = bevel, 3
    return o


# Rods and balls come in their hundreds, and adding objects one by one is slow, so they are gathered
# into one mesh per material and added together by build().
heaps = {}


def heap(mat, verts, faces):
    v, f = heaps.setdefault(mat.name, (mat, [], []))[1:]
    f.extend([i + len(v) for i in face] for face in faces)
    v.extend(verts)


def build():
    for mat, verts, faces in heaps.values():
        me = bpy.data.meshes.new(mat.name)
        me.from_pydata(verts, [], faces)
        me.materials.append(mat)
        me.polygons.foreach_set('use_smooth', [True] * len(faces))
        scene.collection.objects.link(bpy.data.objects.new(mat.name, me))
    heaps.clear()


def ball(at, r, mat, squash=1.0):
    rings, segs = 10, 16
    verts = [
        (at[0] + r * math.sin(i / rings * math.pi) * math.cos(j / segs * 2 * math.pi), at[1] + r * math.sin(i / rings * math.pi) * math.sin(j / segs * 2 * math.pi), at[2] + r * squash * math.cos(i / rings * math.pi))
        for i in range(rings + 1)
        for j in range(segs)
    ]
    heap(mat, verts, [(i * segs + j, (i + 1) * segs + j, (i + 1) * segs + (j + 1) % segs, i * segs + (j + 1) % segs) for i in range(rings) for j in range(segs)])


def rod(a, b, r, mat, segs=8):
    a, b = Vector(a), Vector(b)
    along = (b - a).normalized()
    side = along.cross(Vector((0.13, 0.31, 0.94))).normalized()
    up = along.cross(side)
    ring = [side * math.cos(k / segs * 2 * math.pi) * r + up * math.sin(k / segs * 2 * math.pi) * r for k in range(segs)]
    heap(mat, [tuple(p + q) for p in (a, b) for q in ring], [(k, (k + 1) % segs, (k + 1) % segs + segs, k + segs) for k in range(segs)] + [range(segs), range(segs, segs * 2)])


def lamp(kind, at, energy, colour, size, target=None):
    d = bpy.data.lights.new(kind, kind)
    d.energy, d.color = energy, colour
    if kind == 'AREA':
        d.size = size
    elif kind == 'SUN':
        d.angle = size
    else:
        d.shadow_soft_size = size
    o = bpy.data.objects.new(kind, d)
    o.location = at
    if target:
        o.rotation_euler = (Vector(target) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(o)
    return o


def world(colour, strength):
    w = bpy.data.worlds.new('w')
    scene.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (*colour, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = strength


def camera(at, target, lens, focus=None, fstop=2.0):
    c = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    c.location = at
    c.rotation_euler = (Vector(target) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    c.data.lens = lens
    if focus:
        c.data.dof.use_dof = True
        c.data.dof.focus_distance = focus
        c.data.dof.aperture_fstop = fstop
    scene.collection.objects.link(c)
    scene.camera = c


# ------------------------------------------------------------------ the hall
def hall():
    """An iron and glass train shed at the end of the day, looking down the platforms to the sunset."""
    iron = material('iron', (0.035, 0.055, 0.055), 0.45, 0.6)
    brick = material('brick', (0.22, 0.10, 0.06), 0.9)
    stone = material('stone', (0.24, 0.19, 0.15), 0.28, coat=0.3)
    glow = material('globe', (1.0, 0.56, 0.20), glow=4)
    window = material('window', (1.0, 0.44, 0.10), glow=0.38)
    glass = material('glass', (0.10, 0.26, 0.36), glow=0.30)
    sunset = material('sunset', (1.0, 0.40, 0.11), glow=3.5)
    coach = material('coach', (0.05, 0.12, 0.11), 0.25, coat=0.6)
    cream = material('cream', (0.62, 0.50, 0.32), 0.35, coat=0.5)
    dark = material('dark', (0.012, 0.010, 0.010), 0.9)
    R, BASE, DEEP = 9.5, 4.2, 78

    box((0, DEEP / 2, -0.5), (6.4, DEEP + 20, 1), stone)  # the middle platform
    for s in (-1, 1):
        box((s * 6.6, DEEP / 2, -1.6), (7.2, DEEP + 24, 1), dark)
        box((s * 9.8, DEEP / 2, BASE / 2), (0.6, DEEP + 20, BASE + 1), brick)
        # Carriages in cream and green, windows lit.
        for k in range(-1, 4):
            y = 13 + k * 15.5
            box((s * 5.35, y, 0.55), (2.7, 14.6, 1.7), coach, bevel=0.15)
            box((s * 5.35, y, 1.95), (2.7, 14.6, 1.25), cream, bevel=0.15)
            box((s * 5.35, y, 2.75), (2.3, 14.5, 0.5), iron, bevel=0.22)
            for w in range(9):
                box((s * 3.97, y - 6.1 + w * 1.52, 1.95), (0.08, 1.05, 0.75), window)
    for i in range(int(DEEP / 5.2) + 1):
        y = 3 + i * 5.2
        pts = [(math.cos(a) * R, y, BASE + math.sin(a) * R * 0.92) for a in [k / 28 * math.pi for k in range(29)]]
        for a, b in zip(pts, pts[1:]):
            rod(a, b, 0.17, iron)
        inner = [(math.cos(a) * (R - 0.9), y, BASE + math.sin(a) * (R - 0.9) * 0.92) for a in [k / 28 * math.pi for k in range(29)]]
        for k, (a, b) in enumerate(zip(inner, inner[1:])):
            rod(a, b, 0.07, iron)
            rod(inner[k], pts[k + (k % 2)], 0.045, iron)
        for s in (-1, 1):
            rod((s * 2.75, y, 0), (s * 2.75, y, 4.5), 0.10, iron)
            rod((s * 2.75, y, 4.4), (s * 1.95, y, 4.6), 0.05, iron)
            ball((s * 1.95, y, 4.25), 0.24, glow)
            if i < 9:
                lamp('POINT', (s * 1.95, y, 3.9), 42, (1.0, 0.60, 0.28), 0.25)
    for k in range(1, 28, 3):
        a = k / 28 * math.pi
        rod((math.cos(a) * R, 0, BASE + math.sin(a) * R * 0.92), (math.cos(a) * R, DEEP, BASE + math.sin(a) * R * 0.92), 0.07, iron)
    # Glass over the arches: strips of evening sky.
    for k in range(28):
        a0, a1 = k / 28 * math.pi, (k + 1) / 28 * math.pi
        v = [(math.cos(a) * (R + 0.25), y, BASE + math.sin(a) * (R + 0.25) * 0.92) for y in (-9, DEEP) for a in (a0, a1)]
        me = bpy.data.meshes.new('pane')
        me.from_pydata(v, [], [(0, 1, 3, 2)])
        me.materials.append(glass)
        scene.collection.objects.link(bpy.data.objects.new('pane', me))
    # The end of the shed, open to the sunset behind an iron fan.
    box((0, DEEP + 2, 6), (40, 0.2, 26), sunset)
    for k in range(13):
        a = k / 12 * math.pi
        rod((0, DEEP, BASE), (math.cos(a) * R, DEEP, BASE + math.sin(a) * R * 0.92), 0.10, iron)
    for q in (0.35, 0.68):
        pts = [(math.cos(a) * R * q, DEEP, BASE + math.sin(a) * R * q * 0.92) for a in [k / 20 * math.pi for k in range(21)]]
        for a, b in zip(pts, pts[1:]):
            rod(a, b, 0.10, iron)
    # People waiting.
    for _ in range(26):
        x, y, tall = rng.uniform(-2.3, 2.3), rng.uniform(13, 60), rng.uniform(0.9, 1.1)
        for foot in (-0.10, 0.10):
            rod((x + foot, y, 0), (x + foot * 0.8, y, 0.9 * tall), 0.075, dark)
        ball((x, y, 1.02 * tall), 0.235, dark, 1.9)
        ball((x, y, 1.62 * tall), 0.115, dark, 1.2)
        if rng.random() < 0.5:
            ball((x, y, 1.70 * tall), 0.20, dark, 0.14)
        if rng.random() < 0.4:
            box((x + 0.42, y, 0.28), (0.18, 0.5, 0.42), dark)

    lamp('AREA', (0, DEEP - 1, 9), 20000, (1.0, 0.46, 0.16), 12, (0, 20, 0))
    world((0.10, 0.18, 0.24), 0.5)
    camera((0.0, -3.5, 2.6), (0, 30, 4.6), 24)
    img = np.asarray(render('word-guess-hall.png', 960, 540, 120, 0.55), float) / 255
    # Smoke for the light to hang in: the same view again as plain distance, then thicker with depth
    # and warmer towards the sunset. Real smoke in Blender is very slow, and it is blurred away anyway.
    depth = bpy.data.materials.new('depth')
    depth.use_nodes = True
    t = depth.node_tree
    far, glowing, scale = t.nodes.new('ShaderNodeCameraData'), t.nodes.new('ShaderNodeEmission'), t.nodes.new('ShaderNodeMath')
    scale.operation = 'DIVIDE'
    scale.inputs[1].default_value = DEEP + 8
    t.links.new(far.outputs['View Z Depth'], scale.inputs[0])
    t.links.new(scale.outputs[0], glowing.inputs['Color'])
    t.links.new(glowing.outputs[0], t.nodes['Material Output'].inputs['Surface'])
    bpy.context.view_layer.material_override = depth
    z = np.asarray(render('word-guess-depth.png', 960, 540, 16, 0, 'Raw').convert('L'), float)[..., None] / 255
    y, x = np.mgrid[0:540, 0:960]
    sun = np.exp(-(((x - 480) / 250.0) ** 2 + ((y - 235) / 170.0) ** 2))[..., None]
    fog = 1 - np.exp(-2.1 * z)
    smoke = np.array([0.24, 0.17, 0.15]) * (1 - sun) + np.array([1.0, 0.66, 0.36]) * sun
    img = img * (1 - 0.62 * fog) + smoke * 0.62 * fog
    img = img + np.array([0.55, 0.26, 0.09]) * sun * 0.45  # light spilling round the ironwork
    edge = np.hypot((x - 480) / 620.0, (y - 250) / 430.0)[..., None]
    img = img * (0.94 - 0.40 * np.clip(edge, 0, 1) ** 2)  # darker, most of all at the edges
    img = Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8))
    # Out of focus, because the board in front of it is what you look at.
    img = img.resize((1920, 1080), Image.LANCZOS).filter(ImageFilter.GaussianBlur(3.0))
    img.save(os.path.join(OUT, 'hall.webp'), quality=70, method=6)


# ------------------------------------------------------------------ the cover
FACES = {'': ((33, 31, 29), (251, 243, 223)), 'correct': (15, 156, 139), 'present': (229, 154, 18), 'absent': (86, 82, 77)}


def face(font, ch, state):
    """The printed face of one letter: both halves in one picture."""
    w, h = 560, 660
    back = FACES[''][0] if not state else FACES[state]
    ink = (36, 21, 3) if state == 'present' else (217, 210, 196) if state == 'absent' else (251, 243, 223)
    im = Image.new('RGB', (w, h), back)
    d = ImageDraw.Draw(im)
    if ch:
        d.text((w / 2, h * 0.79), ch, font=font, fill=ink, anchor='ms')
    g = random.Random(f'{ch}{state}')
    for _ in range(240):  # years of use
        x, y, r = g.uniform(0, w), g.uniform(0, h), g.uniform(0.4, 1.7)
        c = tuple(min(255, int(v * g.uniform(0.8, 1.35)) + 6) for v in im.getpixel((int(min(x, w - 1)), int(min(y, h - 1)))))
        d.ellipse((x - r, y - r, x + r, y + r), fill=c)
    path = os.path.join(TMP, f'wg-face-{ch or "blank"}-{state or "none"}.png')
    im.save(path)
    return bpy.data.images.load(path)


def cover():
    from fontTools.ttLib import TTFont

    f = TTFont(FONT)
    f.flavor = None
    data = io.BytesIO()
    f.save(data)
    data.seek(0)
    font = ImageFont.truetype(data, 640)
    W, H, SLOT, THICK = 0.86, 1.0, 0.022, 0.022
    metal = material('case', (0.055, 0.047, 0.040), 0.42, 0.7)
    brass = material('brass', (0.80, 0.50, 0.20), 0.26, 1.0)
    pit = material('pit', (0.006, 0.006, 0.006), 0.8)
    cache = {}

    def paint(ch, state):
        key = (ch, state)
        if key not in cache:
            m = material(f'{ch}-{state}', (1, 1, 1), 0.34, coat=0.35)
            t = m.node_tree
            tex = t.nodes.new('ShaderNodeTexImage')
            tex.image = face(font, ch, state)
            t.links.new(tex.outputs[0], t.nodes['Principled BSDF'].inputs['Base Color'])
            cache[key] = m
        return cache[key]

    def half(x, z, ch, state, upper, angle=0.0, depth=0.0):
        """Half a flap. angle swings it forward about the slot: 0 lies flat, 90 points at us."""
        hh = (H - SLOT) / 2
        r = 0.055
        pts = []  # rounded on the outer corners only
        for cx, a0 in ((W / 2 - r, 0), (-W / 2 + r, 90)):
            for k in range(7):
                a = math.radians(a0 + k * 15)
                pts.append((cx + math.cos(a) * r, hh - r + math.sin(a) * r))
        pts = [(W / 2, 0)] + pts + [(-W / 2, 0)]
        n = len(pts)
        flip = 1 if upper else -1
        verts, uvs = [], []
        c, s = math.cos(math.radians(angle)), math.sin(math.radians(angle))
        for layer in (0, 1):
            for px, pz in pts:
                y = -THICK * (1 - layer)
                zz, yy = pz * c + y * s * 0, y - pz * s
                if angle:
                    zz, yy = pz * c - y * s, -pz * s + y * c
                verts.append((x + px, yy - depth, z + flip * (zz + SLOT / 2)))
                uvs.append(((px / W + 0.5), 0.5 + flip * (pz + SLOT / 2) / H))
        front = list(range(n)) if not upper else list(range(n))[::-1]
        faces = [front, [i + n for i in reversed(front)]] + [[i, (i + 1) % n, (i + 1) % n + n, i + n] for i in range(n)]
        me = bpy.data.meshes.new('half')
        me.from_pydata(verts, [], faces)
        uv = me.uv_layers.new()
        for loop in me.loops:
            uv.data[loop.index].uv = uvs[loop.vertex_index]
        me.materials.append(paint(ch, state))
        me.update()
        o = bpy.data.objects.new('half', me)
        scene.collection.objects.link(o)

    # The middle three columns carry the picture: the menus crop covers to a portrait strip.
    rows = [
        [('S', 'absent'), ('L', 'present'), ('A', 'absent'), ('T', 'absent'), ('E', 'present')],
        [('L', 'correct'), ('E', 'correct'), ('', ''), ('', ''), ('', '')],
        [('', ''), ('', ''), ('', ''), ('', ''), ('', '')],
    ]
    swing = {(1, 2): ('V', '', 'V', 'correct', 62), (1, 3): ('B', '', 'E', '', 122), (1, 4): ('Q', '', 'R', '', 40)}
    dx, dz = 1.02, 1.16
    for r, row in enumerate(rows):
        for c, (ch, state) in enumerate(row):
            x, z = (c - 2) * dx, (1 - r) * dz
            box((x, 0.10, z), (W + 0.10, 0.14, H + 0.10), pit, bevel=0.03)
            if (r, c) in swing:  # caught half way: the new letter above, the old one below, a flap between
                old, olds, new, news, deg = swing[r, c]
                half(x, z, new, news, True)
                half(x, z, old, olds, False)
                if deg <= 90:
                    half(x, z, old, olds, True, deg, 0.012)
                else:
                    half(x, z, new, news, False, 180 - deg, 0.012)
            else:
                half(x, z, ch, state, True)
                half(x, z, ch, state, False)
            for s in (-1, 1):  # the pins the flaps turn on
                rod((x + s * (W / 2 + 0.005), -0.02, z), (x + s * (W / 2 + 0.05), -0.02, z), 0.028, brass)
    box((0, 0.30, 0), (9, 0.3, 7), metal)
    for r in range(4):
        box((0, 0.05, (1.5 - r) * dz), (9, 0.16, dz - H - 0.09), metal, bevel=0.012)
    for c in range(8):
        box(((c - 3.5) * dx, 0.05, 0), (dx - W - 0.09, 0.16, 7), metal, bevel=0.012)

    lamp('AREA', (-3.2, -3.4, 3.6), 300, (1.0, 0.74, 0.46), 1.4, (0, 0, 0.1))
    lamp('AREA', (4.6, -2.2, 0.6), 125, (0.36, 0.72, 0.95), 2.2, (0, 0, 0))
    lamp('AREA', (0.4, -5.5, -3.2), 60, (1.0, 0.55, 0.28), 3, (0, 0, 0))
    world((0.10, 0.10, 0.12), 0.25)
    eye, look = (-1.7, -5.0, -0.95), (0.06, 0, 0.10)
    camera(eye, look, 46, (Vector(eye) - Vector((0, -0.2, 0))).length, 1.1)
    img = render('word-guess-cover.png', 1920 * max(0.5, QUALITY), 1080 * max(0.5, QUALITY), 170, 0.35)
    img.resize((1920, 1080), Image.LANCZOS).save(os.path.join(OUT, 'cover.webp'), quality=84, method=6)


hall() if WHAT == 'hall' else cover()
