# Shared helpers for the game art that is modelled and rendered with Blender's Python module: camera,
# lights, materials, meshes, noise and saving. Development only; the games load the finished pictures.
#
#   python3 -m venv /tmp/blender && /tmp/blender/bin/pip install bpy pillow numpy scipy
#   /tmp/blender/bin/python dev/art/brick-breaker.py cover games/brick-breaker        (for example)
#
# Every script takes what to make, the folder to write to, and optionally a quality from 0 to 1.
import math
import os
import sys
import tempfile

import bpy
import numpy as np
from mathutils import Vector
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from scipy import ndimage as nd
from scipy.spatial import Voronoi

WHAT = sys.argv[1] if len(sys.argv) > 1 else ''
OUT = sys.argv[2] if len(sys.argv) > 2 else '.'
QUALITY = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
SCALE = 1.0 if QUALITY >= 0.3 else 0.4  # a quick look is a small picture too
TAU = math.tau

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def clear():
    """An empty scene, for a script that renders several pictures."""
    global scene
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene


# ------------------------------------------------------------------ rendering
def render(w, h, samples, transparent=False, look='AgX - Medium High Contrast', transform='AgX', exposure=0.0, bounces=6):
    r = scene.render
    r.engine = 'CYCLES'
    c = scene.cycles
    c.device = 'CPU'
    c.samples = max(8, int(samples * QUALITY))
    c.use_adaptive_sampling = True
    c.adaptive_threshold = 0.03
    c.use_denoising = True
    c.max_bounces = bounces
    c.transparent_max_bounces = 16
    c.caustics_reflective = c.caustics_refractive = False
    c.sample_clamp_indirect = 6
    r.film_transparent = transparent
    r.resolution_x, r.resolution_y, r.resolution_percentage = int(w * SCALE), int(h * SCALE), 100
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_mode = 'RGBA' if transparent else 'RGB'
    scene.view_settings.view_transform = transform
    scene.view_settings.look = look if transform == 'AgX' else 'None'
    scene.view_settings.exposure = exposure
    path = os.path.join(tempfile.mkdtemp(), 'render.png')
    r.filepath = path
    bpy.ops.render.render(write_still=True)
    return Image.open(path).copy()


def save(img, name, quality=86, **kw):
    path = os.path.join(OUT, name)
    img.save(path, 'WEBP', quality=quality, method=6, **kw)
    print(f'{path}: {img.size[0]} x {img.size[1]}, {os.path.getsize(path) // 1024} KB')


def ortho(cx, cy, width, z=20, top=True):
    """Looking straight down (or, with top=False, straight along +y at an x-z wall)."""
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = width
    cam.data.clip_end = 500
    if top:
        cam.location = (cx, cy, z)
    else:
        cam.location = (cx, -z, cy)
        cam.rotation_euler = (math.pi / 2, 0, 0)
    scene.collection.objects.link(cam)
    scene.camera = cam
    return cam


def camera(loc, target, lens=50, fstop=None, focus=None, roll=0.0):
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.location = loc
    cam.data.lens = lens
    cam.data.clip_end = 500
    cam.rotation_euler = aim(loc, target)
    if roll:
        cam.rotation_euler.rotate_axis('Z', roll)
    if fstop:
        cam.data.dof.use_dof = True
        cam.data.dof.aperture_fstop = fstop
        cam.data.dof.focus_distance = (Vector(focus or target) - Vector(loc)).length
    scene.collection.objects.link(cam)
    scene.camera = cam
    return cam


def aim(loc, target):
    return (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()


def light(kind, loc, energy, colour=(1, 1, 1), size=1.0, target=None, spot=None):
    data = bpy.data.lights.new(kind, kind)
    data.energy, data.color = energy, colour
    if kind == 'AREA':
        data.size = size
    elif kind == 'SUN':
        data.angle = size
    else:
        data.shadow_soft_size = size
    if spot:
        data.spot_size, data.spot_blend = spot, 0.6
    o = bpy.data.objects.new(kind, data)
    o.location = loc
    if target is not None:
        o.rotation_euler = aim(loc, target)
    scene.collection.objects.link(o)
    return o


def world(colour, strength=1.0, top=None):
    """An even sky, or with top a gradient from colour (below) to top (above)."""
    w = bpy.data.worlds.new('w')
    scene.world = w
    w.use_nodes = True
    t = w.node_tree
    bg = t.nodes['Background']
    bg.inputs[0].default_value = (*colour, 1)
    bg.inputs[1].default_value = strength
    if top:
        co = t.nodes.new('ShaderNodeTexCoord')
        xyz = t.nodes.new('ShaderNodeSeparateXYZ')
        ramp = t.nodes.new('ShaderNodeValToRGB')
        ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.0, 0.9
        ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = (*colour, 1), (*top, 1)
        t.links.new(co.outputs['Generated'], xyz.inputs[0])
        t.links.new(xyz.outputs[2], ramp.inputs[0])
        t.links.new(ramp.outputs[0], bg.inputs[0])


# ------------------------------------------------------------------ materials
def material(name, colour, rough=0.4, metal=0.0, coat=0.0, glow=0.0, sss=0.0, glow_colour=None, trans=0.0, ior=1.45, sheen=0.0, sss_radius=None, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*colour, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = 0.08
    b.inputs['Transmission Weight'].default_value = trans
    b.inputs['IOR'].default_value = ior
    b.inputs['Alpha'].default_value = alpha
    if sheen:
        b.inputs['Sheen Weight'].default_value = sheen
        b.inputs['Sheen Roughness'].default_value = 0.4
    if sss:
        b.inputs['Subsurface Weight'].default_value = sss
        b.inputs['Subsurface Radius'].default_value = sss_radius or tuple(0.05 + 0.4 * c for c in colour)
        b.inputs['Subsurface Scale'].default_value = 0.6
    if glow:
        b.inputs['Emission Color'].default_value = (*(glow_colour or colour), 1)
        b.inputs['Emission Strength'].default_value = glow
    return m


def bsdf(m):
    return m.node_tree.nodes['Principled BSDF']


def noise_node(m, scale=5.0, detail=6, distortion=0.0, coords='Object', stretch=None):
    """A noise texture ready to be linked; returns (tree, output socket)."""
    t = m.node_tree
    n = t.nodes.new('ShaderNodeTexNoise')
    n.inputs['Scale'].default_value = scale
    n.inputs['Detail'].default_value = detail
    n.inputs['Distortion'].default_value = distortion
    co = t.nodes.new('ShaderNodeTexCoord')
    if stretch:
        mp = t.nodes.new('ShaderNodeMapping')
        mp.inputs['Scale'].default_value = stretch
        t.links.new(co.outputs[coords], mp.inputs[0])
        t.links.new(mp.outputs[0], n.inputs['Vector'])
    else:
        t.links.new(co.outputs[coords], n.inputs['Vector'])
    return t, n.outputs[0]


def mottled(m, a, b, scale=5.0, distortion=0.4, lo=0.36, hi=0.68, stretch=None, detail=6, into='Base Color'):
    """Vary the colour between a and b."""
    t, out = noise_node(m, scale, detail, distortion, stretch=stretch)
    ramp = t.nodes.new('ShaderNodeValToRGB')
    e = ramp.color_ramp.elements
    e[0].position, e[1].position = lo, hi
    e[0].color, e[1].color = (*a, 1), (*b, 1)
    t.links.new(out, ramp.inputs[0])
    t.links.new(ramp.outputs[0], bsdf(m).inputs[into])
    return m


def bumpy(m, scale=20.0, strength=0.3, distance=0.02, detail=6, stretch=None):
    t, out = noise_node(m, scale, detail, stretch=stretch)
    bump = t.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = strength
    bump.inputs['Distance'].default_value = distance
    old = bsdf(m).inputs['Normal']
    if old.is_linked:
        t.links.new(old.links[0].from_socket, bump.inputs['Normal'])
    t.links.new(out, bump.inputs['Height'])
    t.links.new(bump.outputs[0], old)
    return m


def as_image(a, name='a', colour=False):
    """A numpy picture (rows from the top, 0..1) as a Blender image."""
    a = np.asarray(a, dtype=np.float32)
    if a.ndim == 2:
        a = np.dstack([a] * 3)
    if a.shape[2] == 3:
        a = np.dstack([a, np.ones(a.shape[:2], np.float32)])
    img = bpy.data.images.new(name, a.shape[1], a.shape[0], alpha=True, float_buffer=True)
    img.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
    img.pixels.foreach_set(a[::-1].ravel())
    img.pack()
    return img


def painted(m, img, into='Base Color', box=None, plane='xy', bump=None, extend='EXTEND', strength=None):
    """Lay a picture over the object: box is (x0, y0, x1, y1) in object space on the plane xy or xz."""
    t = m.node_tree
    tex = t.nodes.new('ShaderNodeTexImage')
    tex.image = img
    tex.extension = extend
    tex.interpolation = 'Cubic' if bump else 'Linear'
    co = t.nodes.new('ShaderNodeTexCoord')
    if box:
        xyz = t.nodes.new('ShaderNodeSeparateXYZ')
        t.links.new(co.outputs['Object'], xyz.inputs[0])
        join = t.nodes.new('ShaderNodeCombineXYZ')
        for i, (axis, lo, hi) in enumerate([(0, box[0], box[2]), (1 if plane == 'xy' else 2, box[1], box[3])]):
            f = t.nodes.new('ShaderNodeMapRange')
            f.clamp = False
            f.inputs[1].default_value, f.inputs[2].default_value = lo, hi
            t.links.new(xyz.outputs[axis], f.inputs[0])
            t.links.new(f.outputs[0], join.inputs[i])
        t.links.new(join.outputs[0], tex.inputs[0])
    else:
        t.links.new(co.outputs['UV'], tex.inputs[0])
    if bump:
        b = t.nodes.new('ShaderNodeBump')
        b.inputs['Strength'].default_value = 1.0
        b.inputs['Distance'].default_value = bump
        t.links.new(tex.outputs[0], b.inputs['Height'])
        t.links.new(b.outputs[0], bsdf(m).inputs['Normal'])
    else:
        t.links.new(tex.outputs[0], bsdf(m).inputs[into])
        if strength is not None:
            bsdf(m).inputs['Emission Strength'].default_value = strength
    return tex


# ------------------------------------------------------------------ shapes
def mesh(name, verts, faces, mat, smooth=True, loc=(0, 0, 0), rot=(0, 0, 0), scale=1.0, bevel=0.0, subdiv=0, segments=3):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(map(float, v)) for v in verts], [], [tuple(int(i) for i in f) for f in faces])
    for m in mat if isinstance(mat, (list, tuple)) else [mat]:
        me.materials.append(m)
    me.polygons.foreach_set('use_smooth', [smooth] * len(me.polygons))
    me.update()
    return place(bpy.data.objects.new(name, me), loc, rot, scale, bevel, subdiv, segments)


def place(o, loc=(0, 0, 0), rot=(0, 0, 0), scale=1.0, bevel=0.0, subdiv=0, segments=3):
    o.location = loc
    o.rotation_euler = rot
    o.scale = (scale,) * 3 if np.isscalar(scale) else scale
    if o.name not in scene.collection.objects:
        scene.collection.objects.link(o)
    if bevel:
        b = o.modifiers.new('bevel', 'BEVEL')
        b.width, b.segments, b.limit_method = bevel, segments, 'ANGLE'
        b.harden_normals = False
    if subdiv:
        s = o.modifiers.new('sub', 'SUBSURF')
        s.levels = s.render_levels = subdiv
    return o


def primitive(kind, mat, loc=(0, 0, 0), rot=(0, 0, 0), scale=1.0, bevel=0.0, subdiv=0, smooth=True, **kw):
    getattr(bpy.ops.mesh, f'primitive_{kind}_add')(**kw)
    o = bpy.context.object
    o.data.materials.append(mat)
    o.data.polygons.foreach_set('use_smooth', [smooth] * len(o.data.polygons))
    return place(o, loc, rot, scale, bevel, subdiv)


def box(mat, size, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, smooth=False):
    x, y, z = (s / 2 for s in size)
    v = [(-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z), (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    return mesh('box', v, f, mat, smooth, loc, rot, 1.0, bevel)


def extrude(points, depth, mat, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, smooth=False, scale=1.0, segments=3):
    """A flat outline (x, y) pulled up from z = 0 to depth."""
    n = len(points)
    area = sum(points[i][0] * points[(i + 1) % n][1] - points[(i + 1) % n][0] * points[i][1] for i in range(n))
    pts = list(points) if area > 0 else list(points)[::-1]
    v = [(x, y, 0) for x, y in pts] + [(x, y, depth) for x, y in pts]
    f = [tuple(range(n))[::-1], tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    return mesh('slab', v, f, mat, smooth, loc, rot, scale, bevel, segments=segments)


def lathe(profile, mat, segs=48, loc=(0, 0, 0), rot=(0, 0, 0), scale=1.0, smooth=True, bevel=0.0):
    """Spin a profile of (radius, z) round the z axis."""
    v, f = [], []
    for r, z in profile:
        v += [(r * math.cos(TAU * i / segs), r * math.sin(TAU * i / segs), z) for i in range(segs)]
    for k in range(len(profile) - 1):
        for i in range(segs):
            a, b = k * segs + i, k * segs + (i + 1) % segs
            f.append((a, b, b + segs, a + segs))
    return mesh('lathe', v, f, mat, smooth, loc, rot, scale, bevel)


def tube(points, radius, mat, closed=False, res=6, loc=(0, 0, 0), rot=(0, 0, 0), smooth='NURBS'):
    """A round wire along points. radius is a number or one per point."""
    cu = bpy.data.curves.new('tube', 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = 1.0
    cu.bevel_resolution = res
    cu.use_fill_caps = True
    s = cu.splines.new('NURBS' if smooth == 'NURBS' else 'POLY')
    s.points.add(len(points) - 1)
    for i, p in enumerate(points):
        s.points[i].co = (*map(float, p), 1)
        s.points[i].radius = radius if np.isscalar(radius) else radius[i]
    s.use_cyclic_u = closed
    if smooth == 'NURBS':
        s.order_u = 3
        s.use_endpoint_u = not closed
        s.resolution_u = 8
    s.use_smooth = True
    cu.materials.append(mat)
    return place(bpy.data.objects.new('tube', cu), loc, rot)


def letters(text, mat, font=None, size=1.0, depth=0.1, bevel=0.02, loc=(0, 0, 0), rot=(0, 0, 0)):
    cu = bpy.data.curves.new('text', 'FONT')
    cu.body = text
    if font:
        cu.font = bpy.data.fonts.load(os.path.abspath(font), check_existing=True)
    cu.size = size
    cu.extrude = depth
    cu.bevel_depth = bevel
    cu.bevel_resolution = 3
    cu.align_x, cu.align_y = 'CENTER', 'CENTER'
    cu.materials.append(mat)
    return place(bpy.data.objects.new('text', cu), loc, rot)


def shards(points, box):
    """Voronoi cells of the points inside box (x0, y0, x1, y1), as lists of corners."""
    x0, y0, x1, y1 = box
    p = np.asarray(points, float)
    near = [p, p * [-1, 1] + [2 * x0, 0], p * [-1, 1] + [2 * x1, 0], p * [1, -1] + [0, 2 * y0], p * [1, -1] + [0, 2 * y1]]
    v = Voronoi(np.vstack(near))
    out = []
    for i in range(len(p)):
        cell = v.vertices[v.regions[v.point_region[i]]]
        mid = cell.mean(0)
        out.append(cell[np.argsort(np.arctan2(*(cell - mid).T[::-1]))])
    return out


# ------------------------------------------------------------------ pictures
def noise(w, h, scale, octaves=5, seed=0):
    """Soft noise with features about scale pixels wide, mean 0 and spread 1."""
    g = np.random.default_rng(seed)
    out, amp = np.zeros((h, w)), 1.0
    for o in range(octaves):
        s = scale / 2**o
        if s > 1.5:
            nw, nh = int(w / s) + 4, int(h / s) + 4
            big = nd.zoom(g.standard_normal((nh, nw)), s * 1.02, order=3)[:h, :w]
        else:
            big = g.standard_normal((h, w)) * 0.6
        out += big * amp
        amp *= 0.55
    return (out - out.mean()) / out.std()


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def to_float(img):
    return np.asarray(img).astype(np.float64) / 255


def to_image(a):
    return Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))


def bloom(a, threshold=0.75, radius=24, amount=0.5):
    """Let the brightest parts glow."""
    hot = np.clip(a[..., :3] - threshold, 0, None) / (1 - threshold)
    soft = sum(nd.gaussian_filter(hot, (r, r, 0)) for r in (radius / 3, radius, radius * 2.4)) / 3
    out = a.copy()
    out[..., :3] = 1 - (1 - np.clip(a[..., :3], 0, 1)) * (1 - np.clip(soft * amount, 0, 1))
    return out


def rays(a, centre, amount=0.6, steps=48, reach=0.55, threshold=0.6):
    """Shafts of light: the bright parts smeared away from centre (x, y as fractions)."""
    h, w = a.shape[:2]
    small = np.clip(to_float(to_image(a[..., :3]).resize((w // 3, h // 3), Image.LANCZOS)) - threshold, 0, None) / (1 - threshold)
    sh, sw = small.shape[:2]
    yy, xx = np.mgrid[0:sh, 0:sw]
    cx, cy = centre[0] * sw, centre[1] * sh
    out = np.zeros_like(small)
    for k in range(steps):
        f = 1 - reach * k / steps
        sx, sy = cx + (xx - cx) * f, cy + (yy - cy) * f
        for c in range(3):
            out[..., c] += nd.map_coordinates(small[..., c], [sy, sx], order=1, mode='constant') * (1 - k / steps)
    out /= steps / 2
    big = np.dstack([nd.zoom(out[..., c], (h / sh, w / sw), order=1)[:h, :w] for c in range(3)])
    res = a.copy()
    res[..., :3] = 1 - (1 - np.clip(a[..., :3], 0, 1)) * (1 - np.clip(big * amount, 0, 1))
    return res


def vignette(a, amount=0.35, floor=0.0):
    """Darker corners; floor also darkens the bottom quarter, where the menu puts the title."""
    h, w = a.shape[:2]
    y, x = np.mgrid[-1:1:h * 1j, -1:1:w * 1j]
    k = 1 - amount * smooth(0.55, 1.5, np.hypot(x, y)) - floor * smooth(0.3, 1.0, y)
    out = a.copy()
    out[..., :3] *= k[..., None]
    return out


def in_fog(colour, density=0.06, start=0.0, top=None, span=(-6, 10)):
    """Fade everything into colour with distance, like deep water or mist. Call it when the scene is built.
    top is another colour for what is higher up, between the heights in span."""
    for m in bpy.data.materials:
        if not m.use_nodes or m.name.startswith('nofog'):
            continue
        t = m.node_tree
        out = next((n for n in t.nodes if n.type == 'OUTPUT_MATERIAL'), None)
        if not out or not out.inputs[0].is_linked:
            continue
        old = out.inputs[0].links[0].from_socket
        cam = t.nodes.new('ShaderNodeCameraData')
        far = t.nodes.new('ShaderNodeMath')
        far.operation = 'SUBTRACT'
        far.inputs[1].default_value = start
        k = t.nodes.new('ShaderNodeMath')
        k.operation = 'MULTIPLY'
        k.inputs[1].default_value = -density
        e = t.nodes.new('ShaderNodeMath')
        e.operation = 'EXPONENT'
        f = t.nodes.new('ShaderNodeMath')
        f.operation = 'SUBTRACT'
        f.inputs[0].default_value = 1.0
        f.use_clamp = True
        t.links.new(cam.outputs['View Distance'], far.inputs[0])
        t.links.new(far.outputs[0], k.inputs[0])
        t.links.new(k.outputs[0], e.inputs[0])
        t.links.new(e.outputs[0], f.inputs[1])
        glow = t.nodes.new('ShaderNodeEmission')
        glow.inputs[0].default_value = (*colour, 1)
        if top:
            where = t.nodes.new('ShaderNodeNewGeometry')
            xyz = t.nodes.new('ShaderNodeSeparateXYZ')
            r = t.nodes.new('ShaderNodeMapRange')
            r.inputs[1].default_value, r.inputs[2].default_value = span
            mix = t.nodes.new('ShaderNodeMix')
            mix.data_type = 'RGBA'
            mix.inputs[6].default_value, mix.inputs[7].default_value = (*colour, 1), (*top, 1)
            t.links.new(where.outputs['Position'], xyz.inputs[0])
            t.links.new(xyz.outputs[2], r.inputs[0])
            t.links.new(r.outputs[0], mix.inputs[0])
            t.links.new(mix.outputs[2], glow.inputs[0])
        # Only what the camera sees directly is behind the fog.
        path = t.nodes.new('ShaderNodeLightPath')
        g = t.nodes.new('ShaderNodeMath')
        g.operation = 'MULTIPLY'
        t.links.new(f.outputs[0], g.inputs[0])
        t.links.new(path.outputs['Is Camera Ray'], g.inputs[1])
        both = t.nodes.new('ShaderNodeMixShader')
        t.links.new(g.outputs[0], both.inputs[0])
        t.links.new(old, both.inputs[1])
        t.links.new(glow.outputs[0], both.inputs[2])
        t.links.new(both.outputs[0], out.inputs[0])


def font_in(css, nth=0):
    """The lettering a game keeps inside its stylesheet, as a font file that PIL and Blender can open."""
    import base64
    import re

    from fontTools.ttLib import TTFont

    data = re.findall(r'data:font/woff2;(?:charset=[\w-]+;)?base64,([A-Za-z0-9+/=]+)', open(css).read())[nth]
    folder = tempfile.mkdtemp()
    with open(os.path.join(folder, 'a.woff2'), 'wb') as f:
        f.write(base64.b64decode(data))
    font = TTFont(os.path.join(folder, 'a.woff2'))
    font.flavor = None
    font.save(os.path.join(folder, 'a.ttf'))
    return os.path.join(folder, 'a.ttf')
