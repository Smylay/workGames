# Cover art for Four in a Row, modelled and rendered with Blender's Python module.
# Development only: the game never needs this. It is here so the cover can be changed later.
#
#   python3 -m venv /tmp/blender && /tmp/blender/bin/pip install bpy pillow
#   /tmp/blender/bin/python dev/covers/four-in-a-row.py games/four-in-a-row/cover.webp
#
# Optional extra arguments: width height samples (default 1920 1080 72).
# The board sits in the middle 40% of the frame because the Top 5 row and The Stacks crop covers to
# portrait, and the bottom quarter stays quiet because the menu prints the title there.
import math
import os
import random
import sys
import tempfile

import bpy
from mathutils import Vector
from PIL import Image, ImageChops, ImageFilter

out = sys.argv[1]
WIDTH, HEIGHT, SAMPLES = (list(map(int, sys.argv[2:5])) + [1920, 1080, 72][len(sys.argv[2:5]):])

# Bottom row first. Red wins on the diagonal from the bottom left.
GRID = ['RYYRYYR', 'YRRYR.Y', '.YRR...', '..YR...']
WIN = {(0, 0), (1, 1), (2, 2), (3, 3)}

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name, colour, rough=0.35, coat=0.0, glow=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*colour, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = 0.08
    if glow:
        b.inputs['Emission Color'].default_value = (*colour, 1)
        b.inputs['Emission Strength'].default_value = glow
    return m


BLUE = material('board', (0.012, 0.075, 0.62), 0.3, 0.7)
RED = material('red', (0.72, 0.012, 0.02), 0.32, 0.6)
YELLOW = material('yellow', (1.0, 0.66, 0.012), 0.32, 0.6)
WINNER = material('winner', (0.95, 0.012, 0.02), 0.3, 0.6, 0.5)
WINNER_RING = material('winner ring', (1.0, 0.62, 0.3), 0.3, 0, 3)
FLOOR = material('floor', (0.01, 0.014, 0.05), 0.2)


def smooth(o, angle=35):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))


def build_board():
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 3))
    board = bpy.context.object
    board.scale = (7.5, 0.6, 6.5)
    bpy.ops.object.transform_apply(scale=True)
    bpy.ops.object.select_all(action='DESELECT')
    cutters = []
    for c in range(7):
        for r in range(6):
            bpy.ops.mesh.primitive_cylinder_add(
                vertices=96, radius=0.41, depth=2, location=(c - 3, 0, r + 0.5), rotation=(math.pi / 2, 0, 0))
            cutters.append(bpy.context.object)
    for o in cutters:
        o.select_set(True)
    bpy.ops.object.join()
    cutter = bpy.context.object
    cut = board.modifiers.new('holes', 'BOOLEAN')
    cut.object, cut.operation, cut.solver = cutter, 'DIFFERENCE', 'EXACT'
    # Bevel after the cut, so the rim of every hole catches the light as well as the outer edges.
    bevel = board.modifiers.new('edges', 'BEVEL')
    bevel.width, bevel.segments, bevel.angle_limit = 0.045, 3, math.radians(50)
    bpy.context.view_layer.objects.active = board
    for m in ('holes', 'edges'):
        bpy.ops.object.modifier_apply(modifier=m)
    bpy.data.objects.remove(cutter)
    board.data.materials.clear()
    board.data.materials.append(BLUE)
    smooth(board)


def disc(pos, rot, face, ring=None):
    """A game piece: bevelled disc with a raised ring on both faces."""
    empty = bpy.data.objects.new('piece', None)
    scene.collection.objects.link(empty)
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=0.44, depth=0.2)
    body = bpy.context.object
    b = body.modifiers.new('b', 'BEVEL')
    b.width, b.segments, b.angle_limit = 0.05, 4, math.radians(50)
    bpy.ops.object.modifier_apply(modifier='b')
    body.data.materials.append(face)
    parts = [body]
    for z in (-0.1, 0.1):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.27, minor_radius=0.028, major_segments=72, location=(0, 0, z))
        bpy.context.object.data.materials.append(ring or face)
        parts.append(bpy.context.object)
    for p in parts:
        smooth(p, 60)
        p.parent = empty
    empty.location, empty.rotation_euler = pos, rot


UPRIGHT = (math.pi / 2, 0, 0)
build_board()
for r, row in enumerate(GRID):
    for c, ch in enumerate(row):
        if ch == '.':
            continue
        win = (c, r) in WIN
        disc((c - 3, -0.05, r + 0.5), UPRIGHT, WINNER if win else RED if ch == 'R' else YELLOW, WINNER_RING if win else None)

# The next piece, tumbling in above the board.
disc((1.15, -0.05, 7.05), (math.pi / 2 + 0.35, 0.5, 0), YELLOW)

# Spare pieces on the floor (z = -0.25 is the floor, a piece is 0.2 thick).
random.seed(4)
for x, y, level, face in [(-4.6, -2.2, 0, RED), (-3.75, -3.0, 0, YELLOW), (4.6, -1.0, 0, YELLOW), (4.66, -1.05, 1, RED),
                          (4.58, -0.96, 2, YELLOW), (5.9, -1.9, 0, RED)]:
    disc((x, y, -0.15 + level * 0.203), (0, 0, random.random()), face)

# Floor that curves up into the backdrop, so there is no horizon line.
verts, faces = [], []
profile = [(-60, -0.25), (6, -0.25)] + [(6 + 16 * math.sin(a), -0.25 + 16 * (1 - math.cos(a))) for a in
                                        [math.pi / 2 * i / 24 for i in range(1, 25)]] + [(22, 60)]
for y, z in profile:
    verts += [(-80, y, z), (80, y, z)]
for i in range(len(profile) - 1):
    faces.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
mesh = bpy.data.meshes.new('sweep')
mesh.from_pydata(verts, [], faces)
sweep = bpy.data.objects.new('sweep', mesh)
scene.collection.objects.link(sweep)
sweep.data.materials.append(FLOOR)
smooth(sweep)


def area(loc, size, power, colour, target=(0, 0, 3)):
    light = bpy.data.lights.new('area', 'AREA')
    light.size, light.energy, light.color = size, power, colour
    o = bpy.data.objects.new('area', light)
    scene.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()


area((-8, -10, 9), 3, 1500, (1, 0.86, 0.7))            # key, warm
area((9.5, 7, 9), 2.5, 2200, (1, 0.12, 0.3))             # right rim, crimson
area((-9, 5, 6), 3, 1500, (0.1, 0.45, 1))              # left rim, blue
area((3, 4, 13), 7, 5200, (0.3, 0.25, 1), (3, 16, 4))  # wash on the backdrop

world = bpy.data.worlds.new('world')
scene.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (0.012, 0.014, 0.06, 1)

cam_data = bpy.data.cameras.new('cam')
cam = bpy.data.objects.new('cam', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam_data.lens = 50
cam.location = (-12.2, -18.6, 4.6)
cam.rotation_euler = (Vector((-0.12, 0, 3.15)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
cam_data.dof.use_dof = True
cam_data.dof.focus_distance = (Vector((-1.5, -0.3, 2.5)) - cam.location).length
cam_data.dof.aperture_fstop = 1.4

scene.render.engine = 'CYCLES'
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.cycles.denoiser = 'OPENIMAGEDENOISE'
scene.render.resolution_x, scene.render.resolution_y = WIDTH, HEIGHT
scene.view_settings.look = 'AgX - High Contrast'
scene.view_settings.exposure = 0.5
png = os.path.join(tempfile.mkdtemp(), 'cover.png')
scene.render.filepath = png
bpy.ops.render.render(write_still=True)

# Bloom: blur only the brightest parts and screen them back over the picture.
img = Image.open(png).convert('RGB')
bright = img.point(lambda v: max(0, v - 190) * 3)
for radius, gain in ((WIDTH / 160, 0.55), (WIDTH / 45, 0.5)):
    halo = bright.filter(ImageFilter.GaussianBlur(radius)).point(lambda v, g=gain: int(v * g))
    img = ImageChops.screen(img, halo)
img.save(out, quality=88, method=6)
print('saved', out, os.path.getsize(out) // 1024, 'KB')
