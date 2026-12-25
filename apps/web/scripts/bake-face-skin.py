"""Blender (bpy 5.x): oyuncu yüzünün ten atlası.

  blender -b -P scripts/bake-face-skin.py -- <makehuman/data> <skins klasörü> <çıktı.png>

MakeHuman'ın CC0 erkek tenleri, taban ağın kendi UV'sinden başı saran bir silindire pişirilir; yüz
gölgelendiricisi (`face.ts`) aynı silindirden okur. Her karede tenin kendi ortasına oranı durur:
oyunun ten rengi onunla çarpılır, tanınan oyuncunun tonu değişmez. Son kare Cycles'ın kapanma
gölgesidir (AO). Kaynaklar `public/3d/CREDITS.md` içinde.
"""
import math
import os
import sys

import bpy
import numpy as np

DATA, SKINS, OUT = sys.argv[sys.argv.index("--") + 1 :]
# Açık, buğday, koyu; her birinde genç ve orta yaş. Sıra `face.ts` › SKIN_TILES ile aynıdır.
TILES = [
    "young_lightskinned_male_diffuse",
    "middleage_lightskinned_male_diffuse",
    "young_lightskinned_male_diffuse3",
    "old_lightskinned_male_diffuse",
    "young_darkskinned_male_diffuse",
    "middleage_darkskinned_male_diffuse",
    "young_lightskinned_male_diffuse2",
]
SIZE = 256
AXIS_Z = 0.012  # Silindirin ekseni.
SPAN = math.radians(115)  # Önden iki yana açı.
Y0, Y1 = -0.045, 0.205


def lines(path):
    with open(os.path.join(DATA, path), encoding="utf8") as f:
        text = f.read()
    assert "released as CC0" in text, path
    return text.splitlines()


verts, uvs, faces, group = [], [], [], None
for line in lines("3dobjs/base.obj"):
    tag, *args = line.split() or [""]
    if tag == "v":
        verts.append([float(a) for a in args])
    elif tag == "vt":
        uvs.append([float(a) for a in args[:2]])
    elif tag == "g":
        group = args[0]
    elif tag == "f" and group == "body":
        faces.append([tuple(int(n) - 1 for n in a.split("/")[:2]) for a in args])
for line in lines("targets/macrodetails/caucasian-male-young.target"):
    if line[:1].isdigit():
        i, *d = line.split()
        for k in range(3):
            verts[int(i)][k] += float(d[k])

# `build-match-face.mjs` ile aynı ölçek ve konum (baş kemiğine göre metre).
faces = [f for f in faces if min(verts[v][1] for v, _ in f) >= 6.4]
used = sorted({v for f in faces for v, _ in f})
slot = {v: i for i, v in enumerate(used)}
place = lambda p: (p[0] * 0.103, (p[1] - 8.2) * 0.094 + 0.1, (p[2] - 0.5) * 0.094)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 1


def add(name, points, polygons, uv):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], polygons)
    layer = mesh.uv_layers.new(name="UVMap")
    for loop, at in zip(layer.data, uv):
        loop.uv = at
    mesh.shade_smooth()
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    return obj


head = add(
    "head",
    [place(verts[v]) for v in used],
    [[slot[v] for v, _ in f] for f in faces],
    [uvs[t] for f in faces for _, t in f],
)
smooth = head.modifiers.new("smooth", "SUBSURF")
smooth.levels = smooth.render_levels = 2

# Başı saran silindir: ışınlar dışarıdan eksene doğru gider, en dıştaki yüzey pişer.
N, R = 96, 0.17
grid, cells, cell_uv = [], [], []
for j in range(2):
    for i in range(N + 1):
        a = (i / N * 2 - 1) * SPAN
        grid.append((R * math.sin(a), Y0 + (Y1 - Y0) * j, AXIS_Z + R * math.cos(a)))
for i in range(N):
    cells.append((i, i + 1, i + N + 2, i + N + 1))
    cell_uv += [(i / N, 0), ((i + 1) / N, 0), ((i + 1) / N, 1), (i / N, 1)]
shell = add("shell", grid, cells, cell_uv)


def material(obj):
    m = bpy.data.materials.new(obj.name)
    m.use_nodes = True
    obj.data.materials.append(m)
    m.node_tree.nodes.clear()
    return m.node_tree


tree = material(head)
skin = tree.nodes.new("ShaderNodeTexImage")
glow = tree.nodes.new("ShaderNodeEmission")
end = tree.nodes.new("ShaderNodeOutputMaterial")
tree.links.new(skin.outputs["Color"], glow.inputs["Color"])
tree.links.new(glow.outputs[0], end.inputs["Surface"])
target = material(shell)
node = target.nodes.new("ShaderNodeTexImage")
result = bpy.data.images.new("bake", SIZE, SIZE, float_buffer=True, is_data=True)
node.image = result
target.nodes.active = node

for obj in (head, shell):
    obj.select_set(True)
bpy.context.view_layer.objects.active = shell


def bake(kind, samples):
    scene.cycles.samples = samples
    bpy.ops.object.bake(
        type=kind, use_selected_to_active=True, cage_extrusion=0.005, max_ray_distance=0, margin=4
    )
    px = np.empty(SIZE * SIZE * 4, dtype=np.float32)
    result.pixels.foreach_get(px)
    return px.reshape(SIZE, SIZE, 4)[::-1, :, :3].copy()


def at(image, x, y, r=5):
    """Yüzdeki bir yerin (açı, yükseklik) ortalaması."""
    i = int((x / SPAN + 1) / 2 * SIZE)
    j = int((Y1 - y) / (Y1 - Y0) * SIZE)
    return np.median(image[j - r : j + r, i - r : i + r].reshape(-1, 3), axis=0)


tiles = []
for name in TILES:
    skin.image = bpy.data.images.load(os.path.join(SKINS, name + ".png"))
    image = bake("EMIT", 4)
    # Alın, iki yanak ve çene yanı: tenin orta tonu.
    spots = [(0, 0.135), (0.55, 0.075), (-0.55, 0.075), (0.8, 0.05), (-0.8, 0.05)]
    middle = np.mean([at(image, *s) for s in spots], axis=0)
    # Koyu tenlerde oran renge kaçar: rengin yarısı, ışığın tamamı kalır.
    ratio = image / middle
    if "dark" in name:
        light = ratio.mean(axis=2, keepdims=True)
        ratio = light + (ratio - light) * 0.4
    # Oran 0–2,2; karekökle saklanır ki koyu yerler basamaklanmasın.
    tiles.append(np.sqrt(np.clip(ratio, 0, 2.2) / 2.2))
    print(name, middle)
scene.world = bpy.data.worlds.new("w")
scene.world.light_settings.distance = 0.05
ao = bake("AO", 256)
# Göz aralığında tenin pembe iç yüzü pişmişti: çevredeki tenle doldurulur (gözü oyun çizer).
hole = ao[..., 0] < 0.05
j, i = np.mgrid[0:SIZE, 0:SIZE]
hole &= (j > SIZE * 0.35) & (j < SIZE * 0.5)
for _ in range(4):
    hole |= np.roll(hole, 1, 0) | np.roll(hole, -1, 0) | np.roll(hole, 1, 1) | np.roll(hole, -1, 1)
for tile in tiles:
    for _ in range(200):
        near = sum(np.roll(tile, s, a) for s, a in ((1, 0), (-1, 0), (1, 1), (-1, 1))) / 4
        tile[hole] = near[hole]
tiles.append(np.clip(ao, 0, 1))

rows = [np.concatenate(tiles[k : k + 4], axis=1) for k in (0, 4)]
atlas = np.concatenate(rows, axis=0)
h, w, _ = atlas.shape
out = bpy.data.images.new("atlas", w, h, is_data=True)
rgba = np.ones((h, w, 4), dtype=np.float32)
rgba[..., :3] = atlas[::-1]
out.pixels.foreach_set(rgba.ravel())
out.filepath_raw = OUT
out.file_format = "PNG"
out.save()
