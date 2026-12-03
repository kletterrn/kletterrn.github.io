"""Make a light homepage copy of the Orion model by vertex clustering.

Vertices are merged per grid cell *and* per facing direction, so the top and bottom skins of thin
parts (wings, tail) stay separate instead of collapsing into one badly shaded sheet.
Format (same as assets/orion-model.bin): 'ORN1' magic, vertex count, index count, 4 bytes padding,
then int16 positions, int8 normals, uint8 colours, uint32 indices.
Usage: python tools/decimate_orion.py [cell]   (smaller cell = more detail)
"""
import array, pathlib, struct, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC, OUT = ROOT / 'assets/orion-model.bin', ROOT / 'assets/orion-model-lite.bin'
cell = float(sys.argv[1]) if len(sys.argv) > 1 else .012

b = SRC.read_bytes()
magic, count, icount, pad = struct.unpack_from('<IIII', b, 0)
assert magic == 0x314e524f and len(b) == 16 + count * 12 + icount * 4
pos = array.array('h'); pos.frombytes(b[16:16 + count * 6])
nor = array.array('b'); nor.frombytes(b[16 + count * 6:16 + count * 9])
col = array.array('B'); col.frombytes(b[16 + count * 9:16 + count * 12])
idx = array.array('I'); idx.frombytes(b[16 + count * 12:])

step = cell * 32767
keys, sums, remap = {}, [], array.array('I', bytes(4 * count))
for v in range(count):
    x, y, z = pos[3 * v:3 * v + 3]
    nx, ny, nz = nor[3 * v:3 * v + 3]
    ax = max((abs(nx), 0, nx), (abs(ny), 1, ny), (abs(nz), 2, nz))
    key = (round(x / step), round(y / step), round(z / step), ax[1], ax[2] >= 0)
    k = keys.get(key)
    if k is None:
        k = keys[key] = len(sums)
        sums.append([0.0] * 10)
    s = sums[k]
    s[0] += x; s[1] += y; s[2] += z; s[3] += nx; s[4] += ny; s[5] += nz
    s[6] += col[3 * v]; s[7] += col[3 * v + 1]; s[8] += col[3 * v + 2]; s[9] += 1
    remap[v] = k

out_pos, out_nor, out_col = array.array('h'), array.array('b'), array.array('B')
for s in sums:
    n = s[9]
    out_pos.extend(int(round(s[i] / n)) for i in range(3))
    length = (s[3] ** 2 + s[4] ** 2 + s[5] ** 2) ** .5 or 1
    out_nor.extend(max(-127, min(127, int(round(s[i] / length * 127)))) for i in (3, 4, 5))
    out_col.extend(int(round(s[i] / n)) for i in (6, 7, 8))

seen, out_idx = set(), array.array('I')
for t in range(0, icount, 3):
    a, b2, c = remap[idx[t]], remap[idx[t + 1]], remap[idx[t + 2]]
    if a == b2 or b2 == c or a == c:
        continue
    key = tuple(sorted((a, b2, c)))
    if key in seen:
        continue
    seen.add(key)
    out_idx.extend((a, b2, c))

vcount = len(sums)
data = struct.pack('<IIII', magic, vcount, len(out_idx), 0) + out_pos.tobytes() + out_nor.tobytes() + out_col.tobytes() + out_idx.tobytes()
assert len(data) == 16 + vcount * 12 + len(out_idx) * 4
OUT.write_bytes(data)
print(f'cell {cell}: {vcount} vertices, {len(out_idx) // 3} triangles, {len(data) / 1e6:.2f} MB (from {count} / {icount // 3})')
