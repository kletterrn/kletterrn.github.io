"""Encode rendered hero-film frames as transparent WebP for the site, one folder per width.

  blender -b --factory-startup -P tools/hero_film_encode.py -- <png dir> <mask dir> <out prefix> <quality> <width> [<width> ...]

Writes <out prefix>-<width>/NNN.webp. The mask pass (tools/hero_film.py ... mask) becomes the alpha,
so the glass covers whatever sits behind the canvas (the hero's cursor effect). Colours are lifted
towards the page background, so plain alpha blending looks like the screen blend the black frames
used to rely on. Blender does the scaling and encoding, so no other image tools are needed.
"""
import glob
import os
import sys

import bpy
import numpy as np

PAGE = np.array([0x12, 0x0e, 0x1b], np.float32) / 255  # #120e1b, the page ground (--bg)

argv = sys.argv[sys.argv.index('--') + 1:]
src, masks, prefix, quality, widths = argv[0], argv[1], argv[2], int(argv[3]), [int(w) for w in argv[4:]]
scene = bpy.context.scene
scene.view_settings.view_transform = 'Standard'
scene.view_settings.look = 'None'
scene.view_settings.exposure = 0
scene.view_settings.gamma = 1
settings = scene.render.image_settings
settings.file_format = 'WEBP'
settings.color_mode = 'RGBA'
settings.quality = quality
for w in widths:
    os.makedirs(f'{prefix}-{w}', exist_ok=True)


def read(path):
    img = bpy.data.images.load(path)
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    return w, h, px.reshape(-1, 4)


files = sorted(glob.glob(os.path.join(src, '*.png')))
for path in files:
    base = os.path.basename(path)
    w, h, beauty = read(path)
    _, _, mask = read(os.path.join(masks, base))
    alpha = mask[:, 0:1]
    # 8-bit output is dithered: snap the ±1 noise back to clean black and white, or it costs megabytes
    alpha = np.where(alpha < 3 / 255, 0, np.where(alpha > 252 / 255, 1, alpha))
    # the render is the glass over black, i.e. already weighted by coverage: undo that for straight alpha
    colour = np.where(alpha > .004, np.clip(beauty[:, :3] / np.maximum(alpha, 1e-4), 0, 1), 0)
    colour = colour + PAGE * (1 - colour)
    rgba = np.concatenate([colour, alpha], axis=1).astype(np.float32)
    name = os.path.splitext(base)[0][-3:]
    for target in widths:
        img = bpy.data.images.new(f'f{name}', w, h, alpha=True)
        img.pixels.foreach_set(rgba.ravel())
        if target != w:
            img.scale(target, round(target * h / w))
        img.save_render(f'{prefix}-{target}/{name}.webp', scene=scene)
        bpy.data.images.remove(img)
print('ENCODED', len(files), 'frames at', widths)
