"""Turns the world map art folder (newmap/kkritters-map, see its README) into what the game loads:

    client/public/assets/world/tiles/r{row}_c{col}.webp   background, 1024 px tiles
    client/public/assets/world/sprites/<id>.webp          one picture per building / prop / tree
    client/public/assets/world/minimap.webp               the whole map, small
    client/public/assets/world/world.json                 where everything goes

Run again after changing the map:  python scripts/import-world-map.py [path/to/kkritters-map]
Needs Pillow (pip install pillow).
"""
import json
import os
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'newmap', 'kkritters-map'))
OUT = os.path.join(ROOT, 'client', 'public', 'assets', 'world')

# Sprites in these folders have 12 px of padding left and right and 28 px below the ground line.
PADDED = ['sprites/existing-buildings-new-signs', 'sprites/new']
UNPADDED = ['sprites/characters-and-props']
PAD_BELOW = 28
RIVERS = {'river_west', 'river_east', 'lake_outflow', 'pond_outflow'}
RIVER_WIDTH = 92


def foot(img, ax, ay):
    """Where a sprite stands, from its solid pixels: [left, right] of its base (the lowest quarter
    of what's drawn above the ground line, relative to the anchor) and how tall it is above the line."""
    alpha = img.getchannel('A').point(lambda a: 255 if a > 128 else 0)
    box = alpha.crop((0, 0, img.width, ay)).getbbox()
    if not box:
        return None
    top, bottom = box[1], box[3]
    band = alpha.crop((0, max(top, bottom - max(8, (bottom - top) // 4)), img.width, bottom)).getbbox()
    left, right = (band[0], band[2]) if band else (box[0], box[2])
    return [left - ax, right - ax, ay - top]


def rnd(points):
    return [[round(x), round(y)] for x, y in points]


def feet_only():
    """Re-measure the sprites' feet from the already-converted pictures (no newmap/ needed)."""
    path = os.path.join(OUT, 'world.json')
    world = json.load(open(path, encoding='utf-8'))
    for sid, s in world['sprites'].items():
        img = Image.open(os.path.join(OUT, 'sprites', f'{sid}.webp')).convert('RGBA')
        s['foot'] = foot(img, s['ax'], s['ay'])
    json.dump(world, open(path, 'w', encoding='utf-8'), separators=(',', ':'))


def main():
    layout = json.load(open(os.path.join(SRC, 'layout.json'), encoding='utf-8'))
    os.makedirs(os.path.join(OUT, 'tiles'), exist_ok=True)
    os.makedirs(os.path.join(OUT, 'sprites'), exist_ok=True)

    # Background tiles.
    tile_dir = os.path.join(SRC, 'terrain-tiles')
    rows = cols = 0
    for name in os.listdir(tile_dir):
        if not name.startswith('terrain_r') or not name.endswith('.png'):
            continue
        r, c = name[len('terrain_r'):-4].split('_c')
        rows, cols = max(rows, int(r) + 1), max(cols, int(c) + 1)
        Image.open(os.path.join(tile_dir, name)).convert('RGB').save(os.path.join(OUT, 'tiles', f'r{r}_c{c}.webp'), quality=88, method=6)

    # Which sprite ids the map uses (NPCs are drawn with the game's own pet art).
    wanted = {o['id'] for o in layout['objects'] if not o['id'].startswith('npc:')}
    wanted |= {s['id'] for s in layout['scenery']}
    sprites = {}
    for folder, padded in [(f, True) for f in PADDED] + [(f, False) for f in UNPADDED]:
        path = os.path.join(SRC, folder)
        for name in sorted(os.listdir(path)):
            sid = name[:-4]
            if not name.endswith('.png') or sid not in wanted or sid in sprites:
                continue
            img = Image.open(os.path.join(path, name)).convert('RGBA')
            img.save(os.path.join(OUT, 'sprites', f'{sid}.webp'), quality=90, method=6)
            w, h = img.size
            # Anchor: where the sprite touches the ground, in its own pixels.
            ax, ay = w // 2, h - PAD_BELOW if padded else h
            sprites[sid] = {'w': w, 'h': h, 'ax': ax, 'ay': ay, 'foot': foot(img, ax, ay)}
    missing = sorted(wanted - set(sprites))
    if missing:
        print('No picture for:', ', '.join(missing))

    objects = []
    for o in layout['objects']:
        entry = {'id': o['id'], 'x': round(o['x']), 'y': round(o['y'])}
        if o.get('zone'):
            entry['zone'] = o['zone']
        if o.get('name'):
            entry['name'] = o['name']
        if o['id'].startswith('npc:'):
            entry['w'], entry['h'] = o['w'], o['h']
        objects.append(entry)

    water = layout['water']
    polygons, rivers = [], []
    for key, value in water.items():
        if key in RIVERS:
            rivers.append(rnd(value))
        elif value and isinstance(value[0][0], list):
            polygons.extend(rnd(p) for p in value)
        else:
            polygons.append(rnd(value))

    world = {
        'size': layout['size'],
        'tile': 1024,
        'rows': rows,
        'cols': cols,
        'zones': [{'name': z['name'], 'x': z['sign'][0], 'y': z['sign'][1]} for z in layout['zones']],
        'sprites': sprites,
        'objects': objects,
        # [id, x, y, scale]: compact, there are thousands.
        'scenery': [[s['id'], round(s['x']), round(s['y']), s.get('scale', 1)] for s in layout['scenery']],
        'water': polygons,
        'rivers': rivers,
        'riverWidth': RIVER_WIDTH,
        'bridges': [[b['x'], b['y']] for b in layout['bridges']],
        'paths': {k: {'width': v['width'], 'closed': v['closed'], 'points': rnd(v['points'])} for k, v in layout['paths'].items()},
    }
    with open(os.path.join(OUT, 'world.json'), 'w', encoding='utf-8') as f:
        json.dump(world, f, separators=(',', ':'))

    full = Image.open(os.path.join(SRC, 'map-full.png')).convert('RGB')
    full.thumbnail((960, 960))
    full.save(os.path.join(OUT, 'minimap.webp'), quality=85)
    print(f'{cols}x{rows} tiles, {len(sprites)} sprites, {len(objects)} objects, {len(world["scenery"])} scenery -> {OUT}')


if __name__ == '__main__':
    feet_only() if '--feet-only' in sys.argv else main()
