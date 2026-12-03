"""Path-traced hero film: the glass bolt from assets/prism-hero.webp as a real 3D model.

Run headless with Blender 4.5 (Cycles on the GPU):
  blender -b --factory-startup -P tools/hero_film.py -- still <P> <out.png> [width] [samples]
  blender -b --factory-startup -P tools/hero_film.py -- frames <scroll|loop> <first> <last> <outdir> [width] [samples] [mask]

Two sets: "scroll" (FRAMES, played by scroll progress) and "loop" (LOOP_FRAMES, the idle shot that
plays on its own at the top of the page: one slow glide that hero-film.js plays forwards, then backwards). "mask" renders the glass silhouette instead of the image;
the encoder turns it into the frame's alpha so the glass can cover the cursor effect behind it.
P is scroll progress through the hero, 0..1. Frames map P onto FRAMES evenly.
The background is pure black; the page composites the frames with mix-blend-mode: screen.
"""
import math
import sys

import bmesh
import bpy
from mathutils import Euler, Quaternion, Vector

FRAMES = 288  # 30 fps or better while scrolling
LOOP_FRAMES = 240  # one way of the glide: 8 s at 30 fps, so 16 s there and back
ASPECT = 1.5  # same 3:2 frame as the hero photograph

# the site's Infrared palette: hot colours light the glass, a cold one gives it depth
EMBER = (1.0, 0.1441, 0.0467)    # #ff6a3d in linear
ROSE = (0.7454, 0.0595, 0.2122)     # #e0457f in linear
IRIS = (0.1529, 0.1046, 0.8228)     # #6d5bea in linear
WHITE_HOT = (1.0, 0.8879, 0.807)  # #fff2e8 in linear


def clamp(v, a=0.0, b=1.0):
    return min(b, max(a, v))


def smooth(t):
    return t * t * (3 - 2 * t)


def seg(p, a, b):
    return clamp((p - a) / (b - a))


def mix(a, b, t):
    return a + (b - a) * t


def px(x, y):
    """Hero-photo pixel (1536x1024, y down) to scene units in the XZ plane."""
    return Vector(((x - 768) / 100, 0.0, (512 - y) / 100))


# The two shards of the bolt, traced from the outline in hero-cinema.js. Each is a kite
# that crosses the other in the middle, which gives the photo's internal facets.
UPPER = [px(1191, 17), px(884, 441), px(792, 512), px(699, 422), px(513, 232), px(890, 157)]
LOWER = [px(323, 998), px(547, 866), px(809, 739), px(1136, 650), px(884, 441), px(800, 378), px(699, 422)]


def shard(name, outline, depth, ridge, y_offset):
    """A faceted bipyramid over a star-shaped outline: facets fan from a ridge to the edge."""
    centre = sum(outline, Vector()) / len(outline)
    axis = (outline[0] - centre).normalized()
    top_a = centre + axis * ridge + Vector((0, -depth, 0))
    top_b = centre - axis * ridge * .6 + Vector((0, -depth * .9, 0))
    bot_a = centre + axis * ridge * .4 + Vector((0, depth, 0))
    bot_b = centre - axis * ridge + Vector((0, depth * .95, 0))
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rim = [bm.verts.new(p) for p in outline]
    ta, tb, ba, bb = (bm.verts.new(p) for p in (top_a, top_b, bot_a, bot_b))
    n = len(rim)

    def nearer(v, a, b):
        return a if (v.co - a.co).length < (v.co - b.co).length else b

    for i in range(n):
        v0, v1 = rim[i], rim[(i + 1) % n]
        for a, b in ((ta, tb), (ba, bb)):
            k0, k1 = nearer(v0, a, b), nearer(v1, a, b)
            if k0 is k1:
                bm.faces.new((v0, v1, k0))
            else:
                bm.faces.new((v0, v1, k1))
                bm.faces.new((v0, k1, k0))
    # each side switches ridge point twice, so the ridge edge closes the surface; fill anything left open
    bmesh.ops.holes_fill(bm, edges=bm.edges, sides=0)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location.y = y_offset
    bpy.context.collection.objects.link(obj)
    bevel = obj.modifiers.new('edge', 'BEVEL')
    bevel.width = .035
    bevel.segments = 4
    bevel.limit_method = 'ANGLE'
    bevel.angle_limit = math.radians(12)
    bevel.harden_normals = False
    return obj


def glass_material():
    """Clear glass with dispersion: four tinted glass lobes at slightly different IORs."""
    mat = bpy.data.materials.new('bolt-glass')
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    out = nodes.new('ShaderNodeOutputMaterial')
    # four lobes tinted amber to violet; each channel sums to 1, so the glass stays clear where they agree
    # and splits into warm and cool fringes where they part (no saturated green from deep reflections)
    lobes = (((.45, .22, .10), 1.510), ((.30, .33, .20), 1.517), ((.15, .30, .30), 1.524), ((.10, .15, .40), 1.531))
    prev = None
    for tint, ior in lobes:
        g = nodes.new('ShaderNodeBsdfGlass')
        g.distribution = 'MULTI_GGX'
        g.inputs['Color'].default_value = (*tint, 1)
        g.inputs['IOR'].default_value = ior
        g.inputs['Roughness'].default_value = .0
        if prev is None:
            prev = g.outputs['BSDF']
        else:
            add = nodes.new('ShaderNodeAddShader')
            links.new(prev, add.inputs[0])
            links.new(g.outputs['BSDF'], add.inputs[1])
            prev = add.outputs['Shader']
    links.new(prev, out.inputs['Surface'])
    # a faint warm body so thick parts read as glass rather than air
    vol = nodes.new('ShaderNodeVolumeAbsorption')
    vol.inputs['Color'].default_value = (1.0, .90, .86, 1)
    vol.inputs['Density'].default_value = .06
    links.new(vol.outputs['Volume'], out.inputs['Volume'])
    return mat


def softbox(name, size, location, color, strength, rotation=(0, 0, 0), falloff='QUADRATIC_SPHERE'):
    """An emissive card that only shows up in reflections and refractions, never to the camera.
    With falloff it glows in the middle and fades to black at the edges, like a lit backdrop."""
    bpy.ops.mesh.primitive_plane_add(size=1, location=location)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (size[0], size[1], 1)
    obj.rotation_euler = Euler(rotation)
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    nodes.clear()
    em = nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = (*color, 1)
    em.inputs['Strength'].default_value = strength
    out = nodes.new('ShaderNodeOutputMaterial')
    links = mat.node_tree.links
    links.new(em.outputs['Emission'], out.inputs['Surface'])
    if falloff:
        coords = nodes.new('ShaderNodeTexCoord')
        mapping = nodes.new('ShaderNodeMapping')
        mapping.inputs['Scale'].default_value = (2, 2, 2)
        grad = nodes.new('ShaderNodeTexGradient')
        grad.gradient_type = falloff
        tint = nodes.new('ShaderNodeMix')
        tint.data_type = 'RGBA'
        tint.inputs['A'].default_value = (0, 0, 0, 1)
        tint.inputs['B'].default_value = (*color, 1)
        links.new(coords.outputs['Object'], mapping.inputs['Vector'])
        links.new(mapping.outputs['Vector'], grad.inputs['Vector'])
        links.new(grad.outputs['Fac'], tint.inputs['Factor'])
        links.new(tint.outputs['Result'], em.inputs['Color'])
    obj.data.materials.append(mat)
    obj.visible_camera = False
    obj.visible_diffuse = False
    obj.visible_shadow = False
    obj['base_strength'] = strength
    return obj


def face(obj, target):
    """Turn a plane so its emitting side (+Z) faces the target point."""
    d = (Vector(target) - obj.location).normalized()
    obj.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    world = bpy.data.worlds.new('void')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (0, 0, 0, 1)
    scene.world = world

    mat = glass_material()
    root = bpy.data.objects.new('bolt', None)
    bpy.context.collection.objects.link(root)
    centre = Vector((0.0, 0.0, 0.3))
    root.location = centre
    for obj in (shard('upper', UPPER, .62, 1.6, -.06), shard('lower', LOWER, .66, 1.9, .06)):
        obj.data.materials.append(mat)
        obj.parent = root
        obj.location -= centre
        for poly in obj.data.polygons:
            poly.use_smooth = False

    cam_data = bpy.data.cameras.new('cam')
    cam_data.lens = 85
    cam_data.sensor_fit = 'HORIZONTAL'
    cam_data.sensor_width = 36
    cam = bpy.data.objects.new('cam', cam_data)
    bpy.context.collection.objects.link(cam)
    scene.camera = cam

    lights = {
        # behind the glass: broad colour cards that fade to black, so facets refract a range of shades
        'back-iris': softbox('back-iris', (12, 12), (6, 10, 3), IRIS, 1.0, falloff='SPHERICAL'),
        'back-rose': softbox('back-rose', (12, 12), (-9, 8, -5), ROSE, 1.3, falloff='SPHERICAL'),
        'back-ember': softbox('back-ember', (9, 9), (-3, 10, 8), EMBER, 1.4, falloff='SPHERICAL'),
        'back-silver': softbox('back-silver', (14, 9), (1, 9, -7), WHITE_HOT, 1.3, falloff='SPHERICAL'),
        'back-silver-hi': softbox('back-silver-hi', (8, 6), (9, 8, 9), WHITE_HOT, 1.0, falloff='SPHERICAL'),
        # long soft strips: glowing streaks on facets and edges
        'sweep': softbox('sweep', (.8, 34), (-12, 7, 0), WHITE_HOT, 26),
        'strip-top': softbox('strip-top', (22, .8), (-1, -8, 10), WHITE_HOT, 18),
        'strip-right': softbox('strip-right', (.7, 22), (11, -2, 2), WHITE_HOT, 16),
        'strip-left': softbox('strip-left', (.6, 18), (-11, -4, -2), EMBER, 9),
        'strip-low': softbox('strip-low', (18, .6), (3, -6, -9), EMBER, 10),
        'strip-back': softbox('strip-back', (.6, 24), (8, 8, 3), WHITE_HOT, 10),
        'silver-back': softbox('silver-back', (.9, 26), (-3, 9, 0), WHITE_HOT, 6),
        'glint': softbox('glint', (.7, 30), (-15, -9, 3), WHITE_HOT, 22),
    }
    # a ring of thin strips around the lens: every edge, whatever its angle, finds one to reflect
    for k in range(10):
        a = k / 10 * math.tau + .3
        ring = softbox(f'ring-{k}', (.35, 9), (math.cos(a) * 9, -10, math.sin(a) * 9 + .3), WHITE_HOT, 10 + 6 * (k % 3))
        face(ring, centre)
        ring.rotation_euler.rotate_axis('Z', a)
        lights[ring.name] = ring
    for name, obj in lights.items():
        if name in ('sweep', 'glint'):
            obj.rotation_euler = Euler((math.radians(90), math.radians(-41), 0))
        elif not name.startswith('ring-'):
            face(obj, centre)
    return scene, root, cam, lights


def pose(scene, root, cam, lights, p):
    """Everything the film does, as a function of scroll progress p."""
    turn = smooth(seg(p, .0, .62))      # the bolt turns about its long axis
    drift = smooth(seg(p, .08, .85))    # and yaws slowly
    close = smooth(seg(p, .4, .72))     # camera pushes in on the crossing
    back = smooth(seg(p, .72, 1.0))     # then pulls away
    settle = smooth(seg(p, .8, 1.0))    # and the light settles, a little lower, never out

    long_axis = (px(1191, 17) - px(323, 998)).normalized()
    q_spin = Quaternion(long_axis, math.radians(-200 * turn))
    q_yaw = Quaternion((0, 0, 1), math.radians(mix(0, 38, drift)))
    q_tilt = Quaternion((1, 0, 0), math.radians(mix(0, -12, drift)))
    root.rotation_mode = 'QUATERNION'
    root.rotation_quaternion = q_tilt @ q_yaw @ q_spin

    dist = mix(36.6, 27, close) + back * 12
    theta = math.radians(mix(0, -22, drift))
    height = mix(.3, 2.2, close) - back * 1.5
    target = root.location + Vector((mix(0, .3, close), 0, mix(0, .1, close)))
    cam.location = target + Vector((math.sin(theta) * dist, -math.cos(theta) * dist, height))
    # the bolt stands up as it turns; a slow roll keeps it on the frame's diagonal, where it fits
    roll = math.radians(32) * smooth(seg(p, .15, .7))
    cam.rotation_euler = ((target - cam.location).to_track_quat('-Z', 'Y') @ Quaternion((0, 0, 1), roll)).to_euler()

    sweep = lights['sweep']
    sweep.location.x = mix(-13, 13, smooth(seg(p, .0, .7)))
    for name, obj in lights.items():
        node = obj.active_material.node_tree.nodes['Emission']
        node.inputs['Strength'].default_value = obj['base_strength'] * (1 - .3 * settle)
    lights['glint'].active_material.node_tree.nodes['Emission'].inputs['Strength'].default_value = 0



def pose_loop(scene, root, cam, lights, s):
    """The idle shot at the top of the page: one slow glide, which hero-film.js plays forwards and then
    backwards. s runs 0..1 over the forward half. Every motion eases in and out (no speed at either end),
    so the turn back is seamless, and s = 0 is exactly the scroll film's first frame (the rest pose)."""
    c = (1 - math.cos(math.pi * s)) / 2
    long_axis = (px(1191, 17) - px(323, 998)).normalized()
    q_spin = Quaternion(long_axis, math.radians(LOOP_SPIN * c))
    q_yaw = Quaternion((0, 0, 1), math.radians(3 * math.sin(math.pi * c)))
    q_tilt = Quaternion((1, 0, 0), math.radians(2 * c))
    root.rotation_mode = 'QUATERNION'
    root.rotation_quaternion = q_tilt @ q_yaw @ q_spin
    target = root.location.copy()
    dist = 36.6 - 1.0 * c
    theta = math.radians(3 * c)  # a slight orbit for parallax between the shards
    cam.location = target + Vector((math.sin(theta) * dist, -math.cos(theta) * dist, .3 + .2 * c))
    cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()

    def strength(name, k):
        obj = lights[name]
        obj.active_material.node_tree.nodes['Emission'].inputs['Strength'].default_value = obj['base_strength'] * k

    for name in lights:
        strength(name, 1)
    # the light behind the glass glides slowly from where the scroll film starts it across the bolt;
    # a soft reflection blooms on the front halfway through and is gone again at the turn
    lights['sweep'].location.x = mix(-13, LOOP_SWEEP_TO, c)
    lights['glint'].location.x = mix(-LOOP_GLINT, LOOP_GLINT, c)
    strength('glint', .5 * math.sin(math.pi * c) ** 2)


LOOP_SPIN, LOOP_SWEEP_TO, LOOP_GLINT = 12, 3, 6


def silhouette(scene, lights):
    """Switch to the mask pass: the glass in flat white, everything else black, no lighting."""
    mat = bpy.data.materials.new('mask')
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    nodes.clear()
    em = nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = (1, 1, 1, 1)
    em.inputs['Strength'].default_value = 1
    out = nodes.new('ShaderNodeOutputMaterial')
    mat.node_tree.links.new(em.outputs['Emission'], out.inputs['Surface'])
    for name in ('upper', 'lower'):
        bpy.data.objects[name].data.materials[0] = mat
    for obj in lights.values():
        obj.hide_render = True
    c = scene.cycles
    c.samples = 24
    c.use_adaptive_sampling = False
    c.use_denoising = False
    c.max_bounces = 0
    scene.render.image_settings.color_mode = 'BW'
    scene.render.dither_intensity = 0


def setup_render(scene, width, samples):
    scene.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'OPTIX'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == 'OPTIX'
    c = scene.cycles
    c.device = 'GPU'
    c.samples = samples
    c.use_adaptive_sampling = True
    c.adaptive_threshold = .006
    c.max_bounces = 32
    c.transmission_bounces = 24
    c.glossy_bounces = 16
    c.transparent_max_bounces = 8
    c.diffuse_bounces = 2
    c.volume_bounces = 2
    c.caustics_reflective = True
    c.caustics_refractive = True
    c.sample_clamp_indirect = 12
    c.use_denoising = True
    c.denoiser = 'OPENIMAGEDENOISE'
    c.denoising_prefilter = 'ACCURATE'
    c.denoising_use_gpu = True
    scene.render.resolution_x = width
    scene.render.resolution_y = round(width / ASPECT)
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    scene.view_settings.exposure = 0
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.image_settings.color_depth = '8'


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['still', '0', 'still.png']
    mode = argv[0]
    scene, root, cam, lights = build()
    if mode == 'still':
        p, out = float(argv[1]), argv[2]
        width = int(argv[3]) if len(argv) > 3 else 960
        samples = int(argv[4]) if len(argv) > 4 else 128
        setup_render(scene, width, samples)
        pose(scene, root, cam, lights, p)
        scene.render.filepath = out
        bpy.ops.render.render(write_still=True)
    elif mode == 'frames':
        which, first, last, outdir = argv[1], int(argv[2]), int(argv[3]), argv[4]
        width = int(argv[5]) if len(argv) > 5 else 1920
        samples = int(argv[6]) if len(argv) > 6 else 256
        setup_render(scene, width, samples)
        if 'mask' in argv[7:]:
            silhouette(scene, lights)
        for f in range(first, last + 1):
            if which == 'loop':
                pose_loop(scene, root, cam, lights, (f - 1) / (LOOP_FRAMES - 1))
            else:
                pose(scene, root, cam, lights, (f - 1) / (FRAMES - 1))
            scene.render.filepath = f'{outdir}/{f:04d}.png'
            bpy.ops.render.render(write_still=True)
            print(f'FRAME {f} done', flush=True)

main()
