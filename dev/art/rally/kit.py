# Shared by the scripts that make the pictures and the car in games/rally/real/. Development only.
#   python3 -m venv /tmp/blender && /tmp/blender/bin/pip install bpy pillow numpy scipy
#   /tmp/blender/bin/python plants.py OUT      ground.py OUT      car.py OUT      then: pack.py OUT
# Nothing is lit here: colour, slope and shade are kept apart, so that the page can light them for any hour of the day.
import math, os, sys
import bpy, numpy as np
from PIL import Image

OUT = sys.argv[1] if len(sys.argv) > 1 else '.'
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(7)

def fresh():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.cycles.use_denoising = False
    s.cycles.max_bounces = 0
    s.cycles.transparent_max_bounces = 2
    s.render.film_transparent = True
    s.view_settings.view_transform = 'Raw'
    s.render.image_settings.file_format = 'PNG'
    s.render.image_settings.color_mode = 'RGBA'
    s.render.image_settings.color_depth = '16'
    s.cycles.pixel_filter_type = 'BLACKMAN_HARRIS'
    return s

def mesh(name, v, f, col=None, smooth=False):
    """v: n×3, f: m×3 triangles, col: n×3 colours. Returns mesh data."""
    v = np.asarray(v, np.float32); f = np.asarray(f, np.int32)
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(v)); me.vertices.foreach_set('co', v.ravel())
    me.loops.add(len(f) * 3); me.loops.foreach_set('vertex_index', f.ravel())
    me.polygons.add(len(f)); me.polygons.foreach_set('loop_start', np.arange(0, len(f) * 3, 3, dtype=np.int32))
    me.update(calc_edges=True); me.validate()
    if smooth: me.polygons.foreach_set('use_smooth', np.ones(len(f), bool))
    if col is not None:
        a = me.color_attributes.new('col', 'FLOAT_COLOR', 'POINT')
        a.data.foreach_set('color', np.c_[np.asarray(col, np.float32), np.ones(len(v), np.float32)].ravel())
    return me

def obj(me, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    o = bpy.data.objects.new(me.name, me)
    o.location, o.rotation_euler, o.scale = loc, rot, scale
    bpy.context.scene.collection.objects.link(o)
    return o

def emission(name, build):
    """A material that shows a value and no light. build(nodes, links) returns the socket to show."""
    m = bpy.data.materials.new(name)
    if m.node_tree is None: m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    n.clear()
    e, o = n.new('ShaderNodeEmission'), n.new('ShaderNodeOutputMaterial')
    l.new(build(n, l), e.inputs[0]); l.new(e.outputs[0], o.inputs[0])
    return m

def colour_mat():
    def b(n, l):
        a = n.new('ShaderNodeAttribute'); a.attribute_name = 'col'; return a.outputs['Color']
    return emission('colour', b)

def ao_mat(dist, samples=12):
    def b(n, l):
        a = n.new('ShaderNodeAmbientOcclusion'); a.inputs['Distance'].default_value = dist; a.samples = samples; return a.outputs['AO']
    return emission('ao', b)

def vector_mat(name, socket, scale, offset, wrap=None):
    """Shows Geometry.<socket> × scale + offset as a colour."""
    def b(n, l):
        g = n.new('ShaderNodeNewGeometry'); s = g.outputs[socket]
        if wrap: s = wrap(n, l, g)
        m = n.new('ShaderNodeVectorMath'); m.operation = 'MULTIPLY_ADD'
        l.new(s, m.inputs[0]); m.inputs[1].default_value = scale; m.inputs[2].default_value = offset
        return m.outputs[0]
    return emission(name, b)

def camera(loc, rot, width, w, h, samples):
    s = bpy.context.scene
    c = bpy.data.cameras.new('c'); c.type = 'ORTHO'; c.ortho_scale = width if w >= h else width * h / w; c.clip_end = 500
    o = bpy.data.objects.new('c', c); o.location, o.rotation_euler = loc, rot
    s.collection.objects.link(o); s.camera = o
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = w, h, 100
    s.cycles.samples = samples
    return o

def shot(mat, name):
    """Renders everything in one material and returns it as an array, 0 to 1."""
    s = bpy.context.scene
    bpy.context.view_layer.material_override = mat
    p = os.path.join(OUT, f'_{os.getpid()}_{name}.png'); s.render.filepath = p
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(p); w, h = im.size
    a = np.empty(w * h * 4, np.float32)
    im.colorspace_settings.name = 'Non-Color'; im.alpha_mode = 'STRAIGHT'
    im.pixels.foreach_get(a); bpy.data.images.remove(im); os.remove(p)
    return a.reshape(h, w, 4)[::-1]

def save(a, name, q=88, **kw):
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
    im.save(os.path.join(OUT, name), quality=q, method=6, **kw)
    print(name, im.size, os.path.getsize(os.path.join(OUT, name)) // 1024, 'KB', flush=True)
