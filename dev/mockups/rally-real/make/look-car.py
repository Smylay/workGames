# A quick look at the car from four sides, for whoever changes car.py:  python look-car.py OUT
import bpy, sys, math, os
from mathutils import Vector
out = sys.argv[1]; bpy.ops.wm.open_mainfile(filepath=os.path.join(out, 'car.blend')); s = bpy.context.scene
col = [(.75, .74, .7), (.02, .03, .04), (.02, .02, .02), (.9, .9, .8), (.5, .02, .01), (.015, .015, .015), (.8, .8, .78), (.5, .5, .5), (.03, .03, .035), (.02, .02, .02), (.01, .01, .01), (.6, .03, .02), (.05, .05, .05), (.1, .12, .25), (.9, .9, .85)]
for i, c in enumerate(col):
    m = bpy.data.materials[f'p{i}']
    if m.node_tree is None: m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF') or m.node_tree.nodes.new('ShaderNodeBsdfPrincipled'); b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = 0.25 if i in (0, 1, 3, 4, 14) else 0.6; b.inputs['Metallic'].default_value = 1 if i == 7 else 0
    o = next((n for n in m.node_tree.nodes if n.type == 'OUTPUT_MATERIAL'), None) or m.node_tree.nodes.new('ShaderNodeOutputMaterial'); m.node_tree.links.new(b.outputs[0], o.inputs[0])
wh = [o for o in bpy.data.objects if o.data and o.data.name in {x.data.name for x in bpy.data.objects} and max(abs(v.co.x) for v in o.data.vertices) < 0.34 and max(abs(v.co.z) for v in o.data.vertices) < 0.34]
for o in wh:
    for ax in (1.16, -1.40):
        for sd in (1, -1): n = o.copy(); n.location = (ax, .8 * sd, .32); n.scale = (1, sd, 1); s.collection.objects.link(n)
    o.hide_render = True
bpy.ops.mesh.primitive_plane_add(size=60); w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True; bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (.75, .82, .95, 1); bg.inputs[1].default_value = .8
l = bpy.data.lights.new('l', 'SUN'); l.energy = 3; l.angle = .05; o = bpy.data.objects.new('l', l); o.rotation_euler = (.7, .3, .6); s.collection.objects.link(o)
s.render.engine = 'CYCLES'; s.cycles.samples = 24; s.cycles.max_bounces = 4; s.view_settings.view_transform = 'AgX'; s.render.film_transparent = False; s.render.resolution_x, s.render.resolution_y = 800, 480; s.cycles.use_denoising = True; bpy.context.view_layer.material_override = None
c = bpy.data.cameras.new('q'); co = bpy.data.objects.new('q', c); s.collection.objects.link(co); s.camera = co; c.lens = 60
for i, p in enumerate([(5.6, -4.6, 1.5), (-5.8, -4.0, 2.2), (0, -7.6, 1.1), (6.2, 1.2, 3.8)]):
    co.location = p; co.rotation_euler = (Vector((0, 0, .68)) - Vector(p)).to_track_quat('-Z', 'Y').to_euler(); s.render.filepath = os.path.join(out, f'view{i}.png'); bpy.ops.render.render(write_still=True)
