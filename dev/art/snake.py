# The art of Snake's Jade Temple look, modelled and rendered with Blender's Python module.
# Development only: the game loads the finished pictures and never needs this.
#
#   python3 -m venv /tmp/blender && /tmp/blender/bin/pip install bpy pillow numpy scipy
#   /tmp/blender/bin/python dev/art/snake.py floor  games/snake    writes temple.webp
#   /tmp/blender/bin/python dev/art/snake.py wrap   games/snake    writes temple-wrap.webp
#   /tmp/blender/bin/python dev/art/snake.py glow   games/snake    writes glyphs.webp
#   /tmp/blender/bin/python dev/art/snake.py serpent games/snake   writes serpent.webp
#   /tmp/blender/bin/python dev/art/snake.py apple  games/snake    writes apple.webp
#   /tmp/blender/bin/python dev/art/snake.py cover  games/snake    writes cover.webp
#
# A third argument sets the quality from 0 to 1 (default 1), for quick looks.
#
# One Blender unit is one square of the board. The board is 28 x 16 with a margin of 1.5 all round,
# the same numbers as COLS, ROWS and MARGIN in games/snake/game.js and jade.js.
import math
import os
import sys
import tempfile

import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as nd
from scipy.interpolate import PchipInterpolator

WHAT, OUT = sys.argv[1], sys.argv[2]
QUALITY = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
COLS, ROWS, MARGIN = 28, 16, 1.5
FULL_W, FULL_H = COLS + 2 * MARGIN, ROWS + 2 * MARGIN
STEP_COVER = 0.21  # squares between two rings of scales, the same as STEP in jade.js
rng = np.random.default_rng(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


# ------------------------------------------------------------------ helpers
def render(path, w, h, samples, transparent=False):
    r = scene.render
    r.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = max(8, int(samples * QUALITY))
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    r.film_transparent = transparent
    r.resolution_x, r.resolution_y, r.resolution_percentage = int(w), int(h), 100
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_mode = 'RGBA' if transparent else 'RGB'
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    r.filepath = path
    bpy.ops.render.render(write_still=True)
    return Image.open(path)


def ortho(cx, cy, w, h):
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = max(w, h)
    cam.location = (cx, cy, 20)
    scene.collection.objects.link(cam)
    scene.camera = cam


def light(kind, loc, energy, colour, size=1.0, target=None):
    data = bpy.data.lights.new(kind, kind)
    data.energy, data.color = energy, colour
    if kind == 'AREA':
        data.size = size
    elif kind == 'SUN':
        data.angle = size
    else:
        data.shadow_soft_size = size
    o = bpy.data.objects.new(kind, data)
    o.location = loc
    if target is not None:
        o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(o)
    return o


def world(colour, strength):
    w = bpy.data.worlds.new('w')
    scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs[0].default_value = (*colour, 1)
    bg.inputs[1].default_value = strength


def material(name, colour, rough=0.4, metal=0.0, coat=0.0, glow=0.0, sss=0.0, glow_colour=None, trans=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*colour, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = 0.1
    b.inputs['Transmission Weight'].default_value = trans
    if sss:
        b.inputs['Subsurface Weight'].default_value = sss
        b.inputs['Subsurface Radius'].default_value = (0.05, 0.22, 0.12)
        b.inputs['Subsurface Scale'].default_value = 0.6
    if glow:
        b.inputs['Emission Color'].default_value = (*(glow_colour or colour), 1)
        b.inputs['Emission Strength'].default_value = glow
    return m


def veined(m, a, b, scale=5.0):
    """Swirl two colours through a material, like veins in jade."""
    t = m.node_tree
    noise = t.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = scale
    noise.inputs['Detail'].default_value = 6
    noise.inputs['Distortion'].default_value = 1.6
    ramp = t.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.36, 0.68
    ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = (*a, 1), (*b, 1)
    where = t.nodes.new('ShaderNodeNewGeometry')
    t.links.new(where.outputs['Position'], noise.inputs['Vector'])
    t.links.new(noise.outputs[0], ramp.inputs[0])
    t.links.new(ramp.outputs[0], t.nodes['Principled BSDF'].inputs['Base Color'])
    return m


def mesh(name, verts, faces, mat, smooth=True, loc=(0, 0, 0), rot=0.0, scale=1.0):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(int(i) for i in f) for f in faces])
    me.materials.append(mat)
    me.polygons.foreach_set('use_smooth', [smooth] * len(me.polygons))
    me.update()
    o = bpy.data.objects.new(name, me)
    o.location, o.rotation_euler = loc, (0, 0, rot)
    o.scale = (scale,) * 3
    scene.collection.objects.link(o)
    return o


def lathe(rows, segs, close=False):
    """Skin rings of points: rows is a list of lists with segs points each."""
    verts = [p for row in rows for p in row]
    faces = []
    for r in range(len(rows) - 1):
        for s in range(segs if close else segs - 1):
            a, b = r * segs + s, r * segs + (s + 1) % segs
            faces.append((a, b, b + segs, a + segs))
    return verts, faces


# ------------------------------------------------------------------ the carving
# Nine-by-nine stamps for the ring of glyphs. Made up for this game: none is real writing.
GLYPHS = [
    '######### #.......# #.#####.# #.#...#.# #.#.#.#.# #.#.###.# #.#.....# #.####### #........',
    '..#####.. .#.....#. #..###..# #.#...#.# #.#.#.#.# #.#...#.# #..###..# .#.....#. ..#####..',
    '#...#...# .#..#..#. ..#.#.#.. ...###... ######### ...###... ..#.#.#.. .#..#..#. #...#...#',
    '######### ........# .######.# .#....#.# .#.##.#.# .#.#..#.# .#.####.# .#......# .########',
    '....#.... ...#.#... ..#...#.. .#..#..#. #..#.#..# .#..#..#. ..#...#.. ...#.#... ....#....',
    '#.#.#.#.# ......... ######### #.......# #.##.##.# #.......# ######### ......... #.#.#.#.#',
    '###...### #.#...#.# ###...### ...###... ...#.#... ...###... ###...### #.#...#.# ###...###',
    '....##### ....#...# ..###.#.# ..#...#.# ###.###.# #...#...# #.###.### #.#...#.. ###.###..',
]
RINGS = [(5.95, 6.95, 28), (4.75, 5.65, 20), (1.05, 1.85, 8)]  # inner radius, outer radius, glyphs


def polar(w, h, ppu):
    y, x = np.mgrid[0:h, 0:w]
    x = (x + 0.5) / ppu - FULL_W / 2
    y = FULL_H / 2 - (y + 0.5) / ppu
    return np.hypot(x, y), (np.arctan2(x, y) + 2 * math.pi) % (2 * math.pi)


def glyph_mask(w, h, ppu, only=None):
    """1 where the stone wheel is cut into glyphs."""
    r, a = polar(w, h, ppu)
    out = np.zeros((h, w))
    for k, (r0, r1, n) in enumerate(RINGS):
        if only is not None and k != only:
            continue
        slot = a / (2 * math.pi) * n
        i = np.floor(slot).astype(int) % n
        u = (slot - np.floor(slot) - 0.5) / 0.82 + 0.5
        v = 1 - (r - r0) / (r1 - r0)
        ok = (u >= 0) & (u < 1) & (v >= 0) & (v < 1)
        art = np.array([[[c == '#' for c in row] for row in g.split()] for g in GLYPHS])
        order = [(3 * j + 5 * k + j // 7) % len(GLYPHS) for j in range(n)]
        gi = np.array(order)[i]
        uu, vv = np.clip((u * 9).astype(int), 0, 8), np.clip((v * 9).astype(int), 0, 8)
        out = np.where(ok & art[gi, vv, uu], 1.0, out)
    return out


def noise(w, h, scale, octaves=5, seed=0):
    g = np.random.default_rng(seed)
    out, amp = np.zeros((h, w)), 1.0
    for o in range(octaves):
        s = scale / 2**o
        nw, nh = max(2, int(w / s) + 3), max(2, int(h / s) + 3)
        small = g.standard_normal((nh, nw))
        big = nd.zoom(small, (h / (nh - 2), w / (nw - 2)), order=3)[:h, :w] if s > 1.5 else g.standard_normal((h, w)) * 0.6
        out[: big.shape[0], : big.shape[1]] += big * amp
        amp *= 0.55
    return out / out.std()


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def fret(u, v):
    """A running stepped-fret border, u along it and v across it, both 0..1 in each repeat."""
    art = ['##########..', '#........#..', '#.######.#..', '#.#....#.#..', '#.#.##.#.#..', '#.#.#..#.#..', '#.#.####.#..', '#.#......#..', '#.########..', '#...........', '############']
    a = np.array([[c == '#' for c in row] for row in art])
    return a[np.clip((v * len(art)).astype(int), 0, len(art) - 1), np.clip((u * 12).astype(int), 0, 11)]


def temple(wrap, ppu=None):
    """Height and colour of the whole floor, in squares, seen from above."""
    ppu = ppu or (60 if QUALITY >= 0.6 else 36)
    w, h = int(FULL_W * ppu), int(FULL_H * ppu)
    y, x = np.mgrid[0:h, 0:w]
    x = (x + 0.5) / ppu - MARGIN
    y = (y + 0.5) / ppu - MARGIN
    chip = noise(w, h, ppu * 0.5, 4, 1) * 0.012 + noise(w, h, ppu * 0.12, 3, 2) * 0.005
    cx, cy = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = x - cx, y - cy
    pick = lambda seed, amp: np.random.default_rng(seed).normal(0, amp, (40, 60))[cy + 5, cx + 5]
    edge = np.minimum(np.minimum(fx, 1 - fx), np.minimum(fy, 1 - fy)) + chip
    height = 0.075 * smooth(0.012, 0.075, edge)
    height += pick(3, 0.010) + (fx - 0.5) * pick(4, 0.014) + (fy - 0.5) * pick(5, 0.014)
    height += noise(w, h, ppu * 0.9, 6, 6) * 0.006 + noise(w, h, 3, 2, 7) * 0.0016

    # Cracks across a few slabs.
    img = Image.new('L', (w, h))
    d = ImageDraw.Draw(img)
    g = np.random.default_rng(12)
    for _ in range(26):
        px, py, an = g.uniform(0, w), g.uniform(0, h), g.uniform(0, 6.3)
        pts = [(px, py)]
        for _ in range(g.integers(5, 13)):
            an += g.normal(0, 0.5)
            px, py = px + math.cos(an) * ppu * 0.22, py + math.sin(an) * ppu * 0.22
            pts.append((px, py))
        d.line(pts, fill=255, width=max(1, ppu // 26))
    crack = nd.gaussian_filter(np.asarray(img) / 255.0, ppu * 0.012)
    height -= crack * 0.05

    # The wheel.
    r, a = polar(w, h, ppu)
    cut = nd.gaussian_filter(glyph_mask(w, h, ppu), ppu * 0.012)
    wheel = np.zeros((h, w))
    for ring in (7.15, 5.8, 4.55, 3.95, 2.1, 0.85):
        wheel = np.maximum(wheel, 1 - smooth(0.03, 0.075, np.abs(r - ring)))
    spike = np.abs(((a / (2 * math.pi) * 16) % 1) - 0.5) * 2  # sixteen rays between the rings
    ray = (r > 2.2) & (r < 3.85)
    edge_r = np.abs(spike - (1 - (r - 2.2) / 1.65))
    wheel = np.where(ray, np.maximum(wheel, 1 - smooth(0.05, 0.13, edge_r)), wheel)
    eye = 1 - smooth(0.02, 0.06, np.abs(np.hypot(r * np.sin(a), 0) - 0.13 * np.clip(1 - (r / 0.62) ** 2, 0, 1)))
    wheel = np.where(r < 0.62, np.maximum(wheel, eye), wheel)
    carved = np.maximum(cut, wheel)
    height -= carved * 0.045

    # Colour: warm grey slabs, every other one a shade darker, moss in the joints.
    tone = 0.30 + pick(8, 0.028) + np.where((cx + cy) % 2, -0.022, 0.022) + noise(w, h, ppu * 1.4, 6, 9) * 0.022
    colour = np.stack([tone * 1.06, tone * 0.98, tone * 0.86], -1)
    grime = nd.gaussian_filter(1 - smooth(0.0, 0.11, edge), ppu * 0.03)
    moss = np.clip(noise(w, h, ppu * 2.6, 5, 10) * 0.5 - 0.15, 0, 1) * np.clip(grime * 1.5 + 0.08, 0, 1)
    colour *= (1 - 0.45 * grime - 0.45 * crack - 0.5 * carved)[..., None]
    colour = colour * (1 - moss[..., None]) + np.array([0.095, 0.13, 0.05]) * moss[..., None]

    # Round the outside: a wall to die on, or a channel to swim through.
    out_x = np.maximum(-x, x - COLS)
    out_y = np.maximum(-y, y - ROWS)
    out = np.maximum(out_x, out_y)  # how far outside the board, in squares
    along = np.where(out_x > out_y, y, x)
    if wrap:
        lip = (out > 0) & (out < 0.24)
        bed = out >= 0.24
        height = np.where(lip, 0.13 - 0.05 * smooth(0.14, 0.24, out) + chip, height)
        height = np.where(bed, -0.55 + noise(w, h, ppu, 4, 21) * 0.03, height)
        colour = np.where(bed[..., None], np.array([0.05, 0.12, 0.10]), colour)
        # The far bank, and a plinth in each corner for the fires.
        both = np.minimum(out_x, out_y)
        bank = np.maximum(smooth(1.20, 1.26, out + chip), smooth(-0.06, 0.0, both + chip))
        joint = np.minimum(along / 2 % 1, 1 - along / 2 % 1) * 2 + chip
        top = 0.22 * smooth(0.0, 0.05, np.where(both > -0.06, 1, joint))
        height = np.where(bank > 0.02, np.maximum(height, -0.55 + (0.55 + top) * bank), height)
        t = 0.31 + noise(w, h, ppu, 5, 24) * 0.025
        colour = np.where((bank > 0.5)[..., None], np.stack([t * 1.06, t * 0.95, t * 0.80], -1), colour)
    else:
        block = np.minimum(along / 2 % 1, 1 - along / 2 % 1) * 2 + chip
        top = 0.62 * smooth(0.0, 0.10, out + chip) * smooth(0.0, 0.07, block)
        top *= 1 - 0.7 * smooth(MARGIN - 0.12, MARGIN, out)
        v = (out - 0.42) / 0.66
        line = fret(along / 1 % 1, np.clip(v, 0, 0.999)) & (v > 0) & (v < 1)
        line = nd.gaussian_filter(line.astype(float), ppu * 0.012)
        wall = out > 0
        height = np.where(wall, top - line * 0.06 + noise(w, h, ppu * 0.8, 5, 22) * 0.006, height)
        t = 0.33 + np.random.default_rng(23).normal(0, 0.03, 80)[(np.floor(along / 2).astype(int) + (out_x > out_y) * 31) % 80] + noise(w, h, ppu, 5, 24) * 0.02
        stone = np.stack([t * 1.10, t * 0.95, t * 0.76], -1) * (1 - 0.6 * line)[..., None]
        colour = np.where(wall[..., None], stone, colour)
    return height, np.clip(colour, 0.005, 1), ppu


def ground(height, colour, ppu, x0=0.0, y1=FULL_H, light_up=None):
    """The floor as a mesh with a point for every pixel of the height map. x0, y1: its top left corner."""
    gh, gw = height.shape
    X, Y = np.meshgrid(x0 + (np.arange(gw) + 0.5) / ppu, y1 - (np.arange(gh) + 0.5) / ppu)
    verts = np.stack([X, Y, height], -1).reshape(-1, 3).astype(np.float32)
    i = np.arange((gh - 1) * gw).reshape(gh - 1, gw)[:, :-1].ravel()
    faces = np.stack([i, i + gw, i + gw + 1, i + 1], -1).astype(np.int32)
    me = bpy.data.meshes.new('floor')
    me.vertices.add(len(verts))
    me.vertices.foreach_set('co', verts.ravel())
    me.loops.add(faces.size)
    me.loops.foreach_set('vertex_index', faces.ravel())
    me.polygons.add(len(faces))
    me.polygons.foreach_set('loop_start', np.arange(0, faces.size, 4, dtype=np.int32))
    me.polygons.foreach_set('use_smooth', np.ones(len(faces), dtype=bool))
    me.update(calc_edges=True)
    stone = material('stone', (0.3, 0.3, 0.3), 0.72)
    t, shader = stone.node_tree, stone.node_tree.nodes['Principled BSDF']

    def layer(name, rgb):
        a = me.color_attributes.new(name, 'FLOAT_COLOR', 'POINT')
        a.data.foreach_set('color', np.concatenate([rgb, np.ones((gh, gw, 1))], -1).astype(np.float32).ravel())
        node = t.nodes.new('ShaderNodeVertexColor')
        node.layer_name = name
        return node.outputs[0]

    t.links.new(layer('col', colour), shader.inputs['Base Color'])
    if light_up is not None:
        t.links.new(layer('lit', light_up[..., None] * np.array([1.0, 0.45, 0.10])), shader.inputs['Emission Color'])
        shader.inputs['Emission Strength'].default_value = 1.5
    me.materials.append(stone)
    scene.collection.objects.link(bpy.data.objects.new('floor', me))


def floor(wrap):
    ground(*temple(wrap))
    if wrap:
        water = material('water', (0.004, 0.035, 0.030), 0.07)
        t2 = water.node_tree
        add = t2.nodes.new
        where, warp, mix = add('ShaderNodeNewGeometry'), add('ShaderNodeTexNoise'), add('ShaderNodeVectorMath')
        warp.inputs['Scale'].default_value = 1.6
        mix.operation = 'MULTIPLY_ADD'  # position = noise * 0.8 + position, so the web of light wanders
        mix.inputs[1].default_value = (0.8, 0.8, 0)
        t2.links.new(where.outputs['Position'], warp.inputs['Vector'])
        t2.links.new(warp.outputs[1], mix.inputs[0])
        t2.links.new(where.outputs['Position'], mix.inputs[2])
        web, line = add('ShaderNodeTexVoronoi'), add('ShaderNodeMapRange')
        web.feature = 'DISTANCE_TO_EDGE'
        web.inputs['Scale'].default_value = 2.1
        t2.links.new(mix.outputs[0], web.inputs['Vector'])
        line.inputs['From Max'].default_value = 0.13
        line.inputs['To Min'].default_value, line.inputs['To Max'].default_value = 0.34, 0.05
        t2.links.new(web.outputs['Distance'], line.inputs['Value'])
        lit_up = t2.nodes['Principled BSDF']
        lit_up.inputs['Emission Color'].default_value = (0.03, 0.62, 0.42, 1)
        t2.links.new(line.outputs[0], lit_up.inputs['Emission Strength'])
        bump, waves = add('ShaderNodeBump'), add('ShaderNodeTexNoise')
        waves.inputs['Scale'].default_value = 4
        bump.inputs['Strength'].default_value = 0.35
        t2.links.new(where.outputs['Position'], waves.inputs['Vector'])
        t2.links.new(waves.outputs[0], bump.inputs['Height'])
        t2.links.new(bump.outputs[0], lit_up.inputs['Normal'])
        z = -0.12
        mesh('water', [(-2, -2, z), (FULL_W + 2, -2, z), (FULL_W + 2, FULL_H + 2, z), (-2, FULL_H + 2, z)], [(0, 1, 2, 3)], water)

    # A brazier in every corner, and moonlight through the open roof on to the wheel.
    iron = material('bronze', (0.20, 0.11, 0.04), 0.35, 1.0)
    coal = material('coal', (1.0, 0.25, 0.03), 0.9, glow=9.0, glow_colour=(1.0, 0.27, 0.04))
    for bx in (0.75, FULL_W - 0.75):
        for by in (0.75, FULL_H - 0.75):
            segs = 40
            rows = []
            for rad, z in ((0.30, 0.5), (0.62, 0.75), (0.68, 0.98), (0.60, 1.0), (0.52, 0.90), (0.02, 0.84)):
                rows.append([(math.cos(s / segs * 2 * math.pi) * rad, math.sin(s / segs * 2 * math.pi) * rad, z) for s in range(segs)])
            mesh('bowl', *lathe(rows, segs, True), iron, loc=(bx, by, 0))
            for _ in range(26):
                q, rr = rng.uniform(0, 6.3), rng.uniform(0, 0.42)
                bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=rng.uniform(0.06, 0.12), location=(bx + math.cos(q) * rr, by + math.sin(q) * rr, 0.92))
                bpy.context.object.data.materials.append(coal)
            sx, sy = (1 if bx < 5 else -1), (1 if by < 5 else -1)
            light('POINT', (bx + sx * 0.35, by + sy * 0.35, 2.3), 620, (1.0, 0.42, 0.12), 0.35)
    for lx in (FULL_W * 0.36, FULL_W * 0.64):  # two more fires out of the picture, so the long sides don't go black
        for ly in (-1.2, FULL_H + 1.2):
            light('POINT', (lx, ly, 3.0), 620, (1.0, 0.45, 0.15), 0.5)
    for sx in (-1.4, FULL_W + 1.4):
        light('POINT', (sx, FULL_H / 2, 3.0), 520, (1.0, 0.45, 0.15), 0.5)
    moon = light('SPOT', (FULL_W / 2 - 7, FULL_H / 2 + 6, 15), 9000, (0.46, 0.90, 0.82), 0.4, (FULL_W / 2, FULL_H / 2, 0))
    moon.data.spot_size, moon.data.spot_blend = math.radians(74), 1.0
    world((0.16, 0.22, 0.24), 0.85)
    ortho(FULL_W / 2, FULL_H / 2, FULL_W, FULL_H)
    scale = 60 * min(1, max(0.5, QUALITY))
    img = render(os.path.join(tempfile.gettempdir(), 'snake-floor.png'), FULL_W * scale, FULL_H * scale, 96)
    img.convert('RGB').save(os.path.join(OUT, 'temple-wrap.webp' if wrap else 'temple.webp'), quality=80, method=6)


def glow():
    """The glyphs again as pure light, which the game shows a slice at a time."""
    ppu = 40
    w, h = int(FULL_W * ppu), int(FULL_H * ppu)
    m = nd.zoom(glyph_mask(w * 2, h * 2, ppu * 2), 0.5, order=1)
    core = nd.gaussian_filter(m, 0.8)
    halo = nd.gaussian_filter(m, 5) * 0.9 + nd.gaussian_filter(m, 14) * 0.5
    a = np.clip(core * 0.85 + halo * 0.6, 0, 1)
    hot = np.clip(core * 1.2, 0, 1)[..., None]
    rgb = np.array([255, 150, 40]) * (1 - hot) + np.array([255, 226, 150]) * hot
    side = int(15 * ppu)
    x0, y0 = (w - side) // 2, (h - side) // 2
    rgba = np.dstack([rgb, a * 255]).astype(np.uint8)[y0 : y0 + side, x0 : x0 + side]
    Image.fromarray(rgba, 'RGBA').save(os.path.join(OUT, 'glyphs.webp'), quality=78, method=6)


# ------------------------------------------------------------------ the serpent
def make_materials():
    M = {}
    M['jade'] = veined(material('jade', (0.02, 0.4, 0.2), 0.2, coat=0.7, sss=0.35), (0.006, 0.20, 0.10), (0.06, 0.58, 0.28), 3.2)
    M['pale'] = veined(material('pale', (0.2, 0.7, 0.4), 0.2, coat=0.7, sss=0.35), (0.10, 0.52, 0.27), (0.42, 0.86, 0.52), 3.2)
    M['gold'] = material('gold', (1.0, 0.58, 0.14), 0.24, 1.0)
    M['teal'] = material('teal', (0.0, 0.30, 0.42), 0.25, coat=0.6)
    M['coral'] = material('coral', (0.80, 0.05, 0.03), 0.3, coat=0.6)
    M['eye'] = material('eye', (1.0, 0.42, 0.02), 0.15, coat=1, glow=0.55, glow_colour=(1.0, 0.30, 0.0))
    M['dark'] = material('dark', (0.004, 0.006, 0.005), 0.3, coat=0.5)
    M['ruby'] = material('ruby', (0.80, 0.006, 0.02), 0.12, coat=1.0, sss=0.2, glow=0.22, glow_colour=(1.0, 0.02, 0.03))
    return M


def plate(M, x, y, ang, kind, whole=False):
    """One ring of scales. It points along ang; the back edge is a point, so rings overlap like slates.
    whole: all the way round, for when it can be seen from the side."""
    R, L = 0.39, 0.30
    us, vs = 14, 81 if whole else 41
    rows = []
    for i in range(us):
        t = i / (us - 1)  # 0 at the front, 1 at the back edge
        row = []
        for j in range(vs):
            v = (2 if whole else 1) * math.pi * j / (vs - 1)
            spine = max(0.0, math.sin(v)) ** 2
            flare = 0.90 + 0.13 * t - 0.16 * max(0, t - 0.86) / 0.14
            keel = 1 + 0.10 * math.exp(-(((v - math.pi / 2) / 0.13) ** 2))
            flute = 1 - 0.035 * (abs(math.sin(v * 4)) < 0.16) * smooth(0.0, 0.3, np.float64(t))
            r = R * flare * keel * flute
            back = -(t * L) - 0.13 * spine * t
            row.append((back + L * 0.45, math.cos(v) * r, math.sin(v) * r * 0.92))
        rows.append(row)
    n = us if kind == 'jade' else us - 5
    verts, faces = lathe(rows[:n], vs)
    mesh('plate', verts, faces, M['pale' if kind == 'pale' else 'jade'], loc=(x, y, 0), rot=ang)
    if kind != 'jade':  # the back edge trimmed in gold
        rim = [[(p[0], p[1] * 1.045, p[2] * 1.045) for p in row] for row in rows[us - 7 :]]
        verts, faces = lathe(rim, vs)
        mesh('rim', verts, faces, M['gold'], loc=(x, y, 0), rot=ang)


def blob(M, mat, at, size, turn, loc, rot, sub=3, tilt=0.0):
    """A squashed ball at `at` in the head's own space."""
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=18, radius=1)
    o = bpy.context.object
    o.data.materials.append(M[mat])
    o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))
    c, s = math.cos(rot), math.sin(rot)
    o.scale = size
    o.rotation_euler = Euler((0, tilt, rot + turn))
    o.location = (loc[0] + at[0] * c - at[1] * s, loc[1] + at[0] * s + at[1] * c, at[2])
    return o


def head(M, x, y, ang, gape):
    """The serpent's head from above, facing along ang. gape opens the jaws."""
    loc = (x, y)
    # Crest: a fan of feathers behind the head, behind everything else.
    for k in range(-3, 4):
        a = k * 0.36
        mat = ('teal', 'coral', 'pale', 'coral')[abs(k)] if k else 'teal'
        r = 0.44 - abs(k) * 0.018
        blob(M, mat, (-0.16 - math.cos(a) * r * 0.72, math.sin(a) * r, 0.20 - abs(k) * 0.02), (0.30, 0.088, 0.05), math.pi - a, loc, ang)
        blob(M, 'gold', (-0.16 - math.cos(a) * r * 1.22, math.sin(a) * r * 1.62, 0.25 - abs(k) * 0.02), (0.062, 0.062, 0.05), 0, loc, ang)

    def loft(profile, mat, z0, dy=0.0, turn=0.0):
        segs = 40
        rows = []
        for px, w, hh in profile:
            rows.append([(px, math.cos(q) * w, z0 + math.sin(q) * hh) for q in [s / segs * 2 * math.pi for s in range(segs)]])
        mesh('head', *lathe(rows, segs, True), M[mat], loc=(x, y, 0), rot=ang + turn)

    def profile(k, zk=1.0, reach=1.0):
        pts = []
        wide = PchipInterpolator([0, 0.12, 0.28, 0.44, 0.60, 0.78, 0.90, 0.97, 1.0], [0.30, 0.42, 0.50, 0.43, 0.30, 0.245, 0.21, 0.13, 0.0])
        tall = PchipInterpolator([0, 0.2, 0.45, 0.7, 0.9, 0.97, 1.0], [0.32, 0.38, 0.35, 0.25, 0.18, 0.10, 0.0])
        for i in range(61):
            t = math.sin(i / 60 * math.pi / 2)
            w, hh = wide(t) * k, tall(t) * zk
            pts.append((-0.36 + t * 1.06 * reach, float(w), float(hh)))
        return pts

    if gape:
        loft(profile(1.05, 0.55, 1.05), 'pale', 0.05)
        loft(profile(0.88, 0.50, 0.97), 'coral', 0.12)
        top = [(px * 0.86 - 0.06, w, hh) for px, w, hh in profile(0.98)]
        loft(top, 'jade', 0.26)
    else:
        loft(profile(1.0), 'jade', 0.2)
    dx, z = (-0.09 if gape else 0), (0.06 if gape else 0)
    # A gold band down the middle, brows, eyes, nostrils.
    for i in range(6):
        blob(M, 'gold', (-0.18 + i * 0.105 + dx, 0, 0.565 - 0.0085 * i * i + z), (0.058, 0.062 - i * 0.006, 0.026), 0, loc, ang)
    for s in (-1, 1):
        for i in range(4):  # a row of scales along each jaw
            blob(M, 'pale', (-0.17 + i * 0.105 + dx, s * (0.385 - abs(i - 1) * 0.028 - (0.05 if i == 3 else 0)), 0.30 + z), (0.062, 0.055, 0.05), s * -0.25, loc, ang)
        blob(M, 'gold', (0.13 + dx, s * 0.245, 0.47 + z), (0.25, 0.062, 0.085), s * -0.34, loc, ang, tilt=0.12)
        blob(M, 'eye', (0.17 + dx, s * 0.335, 0.40 + z), (0.115, 0.085, 0.10), s * -0.3, loc, ang)
        blob(M, 'dark', (0.185 + dx, s * 0.355, 0.455 + z), (0.10, 0.028, 0.065), s * -0.3, loc, ang)
        blob(M, 'dark', (0.545 + dx, s * 0.075, 0.335 + z), (0.032, 0.018, 0.018), s * 0.5, loc, ang)


def apple(M, x, y):
    segs, rows = 64, []
    for i in range(40):
        t = i / 39 * math.pi
        r = 0.36 * math.sin(t) * (1 + 0.10 * math.cos(t))
        z = 0.32 * math.cos(t) - 0.15 * math.exp(-((math.sin(t) / 0.36) ** 2)) * (1 if t < 1.57 else -0.5)
        rows.append([(math.cos(q) * r * (1 + 0.02 * math.cos(5 * q)), math.sin(q) * r * (1 + 0.02 * math.cos(5 * q)), z) for q in [s / segs * 2 * math.pi for s in range(segs)]])
    parts = [mesh('apple', *lathe(rows, segs, True), M['ruby'])]
    stem = [[(0.05 * t * t + math.cos(q) * 0.026, math.sin(q) * 0.026, 0.14 + 0.32 * t) for q in [s / 12 * 2 * math.pi for s in range(12)]] for t in [k / 8 for k in range(9)]]
    parts.append(mesh('stem', *lathe(stem, 12, True), M['gold']))
    leaf = [[(0.05 + t * 0.34, (s - 4) / 4 * 0.12 * math.sin(math.pi * min(1, t * 0.94 + 0.06)), 0.36 + 0.14 * math.sin(t * 2.4) - 0.05 * abs(s - 4) / 4) for s in range(9)] for t in [k / 14 for k in range(15)]]
    parts.append(mesh('leaf', *lathe(leaf, 9), M['gold']))
    for o in parts:
        o.rotation_euler = Euler((math.radians(38), 0, 0))
        o.location = (x, y, 0.4)


ATLAS = {'ppu': 96, 'turns': 16}


def serpent():
    """Everything that moves, each piece in 16 directions, so the light always falls from the same side."""
    M = make_materials()
    n = ATLAS['turns']
    W, H = 16, 10
    for k, kind in enumerate(('jade', 'pale')):
        for i in range(n):
            plate(M, i + 0.5, H - 0.5 - k, -i * 2 * math.pi / n, kind)
    for g in (0, 1):
        for i in range(n):
            head(M, (i % 8) * 2 + 1, H - 2 - g * 4 - (i // 8) * 2 - 1 + 0.0, -i * 2 * math.pi / n, g)
    lit(W / 2, H / 2)
    ortho(W / 2, H / 2, W, H)
    s = ATLAS['ppu'] * (1 if QUALITY >= 0.5 else 0.6)
    img = render(os.path.join(tempfile.gettempdir(), 'snake-serpent.png'), W * s, H * s, 110, True)
    img.save(os.path.join(OUT, 'serpent.webp'), quality=88, method=6)


def fruit():
    M = make_materials()
    apple(M, 0.6, 0.6)
    lit(0.6, 0.6)
    ortho(0.6, 0.6, 1.2, 1.2)
    img = render(os.path.join(tempfile.gettempdir(), 'snake-apple.png'), 192, 192, 160, True)
    img.save(os.path.join(OUT, 'apple.webp'), quality=90, method=6)


def placed(make, at, forward, up=(0, 0, 1), size=1.0):
    """Build something that faces +x at the origin, then move it to `at`, facing `forward`."""
    before = set(scene.collection.objects)
    make()
    f = Vector(forward).normalized()
    side = Vector(up).cross(f).normalized()
    turn = Matrix((f, side, f.cross(side))).transposed().to_4x4()
    bpy.context.view_layer.update()
    for o in set(scene.collection.objects) - before:
        o.matrix_world = Matrix.Translation(at) @ turn @ Matrix.Scale(size, 4) @ o.matrix_world


def cover():
    """The serpent coiled on the lit wheel, leaning over its apple."""
    ppu = 100 if QUALITY >= 0.6 else 60
    height, colour, _ = temple(False, ppu)
    lamps = nd.gaussian_filter(glyph_mask(height.shape[1], height.shape[0], ppu), ppu * 0.012)
    r, a = polar(height.shape[1], height.shape[0], ppu)
    lamps *= np.where(r > 4.0, 1.0, 0.0)
    cx, cy = FULL_W / 2, FULL_H / 2
    x0, x1, top, bottom = cx - 12, cx + 12, cy + 9.4, cy - 6.2
    cut = (slice(int((FULL_H - top) * ppu), int((FULL_H - bottom) * ppu)), slice(int(x0 * ppu), int(x1 * ppu)))
    ground(height[cut], colour[cut], ppu, x0, top, lamps[cut])
    M = make_materials()

    # The path of the body, tail first: two coils, each lying on the last, then up and over.
    size, pts = 1.42, []
    for k in range(60):
        t = k / 59
        an = math.radians(-70 + 760 * t)
        rad = 2.75 - 1.25 * t
        pts.append(Vector((cx + math.cos(an) * rad, cy + 0.55 + math.sin(an) * rad * 0.92, 0.02 + 0.95 * t**1.5)))
    end, was = pts[-1], pts[-6]
    go = (end - was).normalized()
    goal, face = Vector((cx + 0.02, cy - 0.95, 2.25)), Vector((0.06, -1.0, -0.30)).normalized()
    c1, c2 = end + go * 1.9 + Vector((0, 0.7, 0.5)), goal - face * 2.0 + Vector((0.2, 0.2, 0.35))
    for k in range(1, 40):
        t = k / 39
        u = 1 - t
        pts.append(end * u**3 + c1 * 3 * u * u * t + c2 * 3 * u * t * t + goal * t**3)
    run = [0.0]
    for p, q in zip(pts, pts[1:]):
        run.append(run[-1] + (q - p).length)
    axis = [np.interp(np.linspace(0, run[-1], 900), run, [p[i] for p in pts]) for i in range(3)]
    line = [Vector(v) for v in zip(*axis)]
    step, s = STEP_COVER * size, 0.0
    spots = []
    while s < run[-1] - 0.02 * size:
        spots.append(s)
        s += step * (0.30 + 0.70 * math.sin(min(1, s / 4.2) * math.pi / 2))
    for n, s in enumerate(spots):
        i = min(898, max(1, int(s / run[-1] * 899)))
        ahead = (line[i + 1] - line[i - 1]).normalized()
        girth = size * (0.16 + 0.84 * math.sin(min(1, s / 4.2) * math.pi / 2)) * (1 - 0.12 * max(0, 1 - (run[-1] - s) / 1.6))
        gold = (len(spots) - n) % 5 == 0
        placed(lambda: plate(M, 0, 0, 0, 'pale' if gold else 'jade', True), line[i], ahead, size=girth)
    placed(lambda: head(M, 0, 0, 0, 1), goal + face * 0.34 - Vector((0, 0, 0.27)), face, size=size * 1.05)

    ax, ay = cx - 0.55, cy - 2.95
    apple(M, ax, ay)
    light('POINT', (ax, ay - 0.1, 1.15), 14, (1.0, 0.10, 0.10), 0.3)

    # Fires behind on both sides, the moon through the roof, a cool edge from the left.
    coal = material('coal', (1.0, 0.25, 0.03), 0.9, glow=1.5, glow_colour=(1.0, 0.22, 0.02))
    ember = material('ember', (1.0, 0.45, 0.08), 0.9, glow=3.2, glow_colour=(1.0, 0.36, 0.05))
    iron = material('bronze', (0.20, 0.11, 0.04), 0.35, 1.0)
    # Pillars going back into the dark.
    rock = material('rock', (0.13, 0.12, 0.10), 0.85)
    for px in (-13.5, -9, -4.5, 0, 4.5, 9, 13.5):
        for py in (12.0, 17.5):
            rows = [[(math.cos(q) * rad * (1 - 0.05 * (k % 2)), math.sin(q) * rad * (1 - 0.05 * (k % 2)), z) for k, q in enumerate([k / 48 * 2 * math.pi for k in range(48)])] for rad, z in ((1.35, -0.5), (1.35, 0.5), (1.05, 0.8), (0.95, 12.0))]
            mesh('pillar', *lathe(rows, 48, True), rock, loc=(cx + px, cy + py, 0))
    bpy.ops.mesh.primitive_plane_add(size=80, location=(cx, cy + 30, -0.6))
    bpy.context.object.data.materials.append(rock)
    for bx, by in ((cx - 7.6, cy + 6.4), (cx + 7.6, cy + 6.4), (cx - 3.4, cy + 8.6), (cx + 3.4, cy + 8.6)):
        rows = [[(math.cos(q) * rad, math.sin(q) * rad, z) for q in [k / 40 * 2 * math.pi for k in range(40)]] for rad, z in ((0.45, 0.0), (0.22, 0.4), (0.22, 1.3), (0.8, 1.8), (0.74, 1.8), (0.02, 1.6))]
        mesh('stand', *lathe(rows, 40, True), iron, loc=(bx, by, 0))
        for k in range(9):  # tongues of flame, the tallest in the middle
            q, rr = rng.uniform(0, 6.3), 0.40 * (k / 8) ** 0.7
            tall, lean, wide = (1.9 - 1.9 * rr) * rng.uniform(0.85, 1.15), rng.uniform(-0.25, 0.25), rng.uniform(0.17, 0.25)
            rows = []
            for i in range(18):
                t = i / 17
                rad = wide * math.sin(math.pi * min(1, t**0.62)) + 0.002
                rows.append([(math.cos(a) * rad + lean * t * t + 0.07 * math.sin(t * 7 + q), math.sin(a) * rad, t * tall) for a in [j / 16 * 2 * math.pi for j in range(16)]])
            mesh('flame', *lathe(rows, 16, True), coal if k % 3 else ember, loc=(bx + math.cos(q) * rr, by + math.sin(q) * rr, 1.62))
        light('POINT', (bx, by - 0.4, 2.9), 520, (1.0, 0.40, 0.11), 0.5)
    light('AREA', (cx - 5.0, cy - 5.0, 6.5), 175, (0.55, 1.0, 0.88), 2.2, (cx, cy - 0.5, 0.8))
    light('AREA', (cx + 6.0, cy - 3.5, 2.6), 210, (1.0, 0.48, 0.16), 1.6, (cx, cy - 0.5, 1.0))
    light('AREA', (cx, cy + 5.0, 7.0), 520, (0.40, 0.95, 0.85), 2.6, (cx, cy, 0.5))
    world((0.05, 0.10, 0.12), 0.22)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.location = (cx - 1.1, cy - 11.2, 4.1)
    look = Vector((cx, cy - 0.55, 0.62))
    cam.rotation_euler = (look - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.lens = 43
    cam.data.dof.use_dof = True
    cam.data.dof.focus_distance = (goal - cam.location).length - 0.6
    cam.data.dof.aperture_fstop = 0.55
    scene.collection.objects.link(cam)
    scene.camera = cam
    k = 1 if QUALITY >= 0.6 else 0.5
    img = render(os.path.join(tempfile.gettempdir(), 'snake-cover.png'), 1920 * k, 1080 * k, 170)
    grade(img).save(os.path.join(OUT, 'cover.webp'), quality=84, method=6)


def grade(img):
    """The finishing touches to the cover, on the rendered picture."""
    img = np.asarray(img.convert('RGB').resize((1920, 1080), Image.LANCZOS), float)
    y, x = np.mgrid[0:1080, 0:1920]
    # Blender's film curve turns bright orange into pink, so the flames get the colours of fire back.
    light = img @ np.array([0.30, 0.55, 0.15]) / 255
    fire = np.stack([np.interp(light, [0.45, 0.62, 0.78, 0.95], c) for c in ([190, 246, 255, 255], [62, 122, 196, 244], [8, 20, 74, 190])], -1)
    red = (img[..., 0] - img[..., 2]) / 255
    flame = smooth(0.42, 0.58, light) * smooth(0.0, 0.06, red) * (1 - smooth(104, 122, y)) * (img[..., 0] >= img[..., 1])
    flame = nd.gaussian_filter(flame, 1.2)[..., None]
    img = img * (1 - flame) + fire * flame
    glow = nd.gaussian_filter(flame[..., 0], 46)[..., None]
    img = 255 - (255 - img) * (1 - glow * np.array([0.42, 0.17, 0.03]))
    # Darker to the sides and along the bottom, where the menu prints the title.
    shade = (1 - 0.45 * smooth(700, 1080, y)) * (1 - 0.35 * smooth(500, 1050, np.abs(x - 960)))
    return Image.fromarray(np.clip(img * shade[..., None], 0, 255).astype(np.uint8))


def lit(x, y):
    light('SUN', (x - 6, y + 7, 11), 3.6, (0.86, 1.0, 0.95), 0.16, (x, y, 0))
    light('SUN', (x + 9, y - 6, 5), 1.7, (1.0, 0.50, 0.18), 0.4, (x, y, 0))
    world((0.30, 0.42, 0.42), 0.55)


if __name__ == '__main__':
    if WHAT in ('floor', 'wrap'):
        floor(WHAT == 'wrap')
    elif WHAT == 'glow':
        glow()
    elif WHAT == 'serpent':
        serpent()
    elif WHAT == 'apple':
        fruit()
    elif WHAT == 'cover':
        cover()
    else:
        sys.exit(f'unknown picture: {WHAT}')
