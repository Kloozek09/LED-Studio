# Draws LED Studio's mark (a rounded tile with six lights in a triangle) and writes it as a Windows icon.
# Run it again only if the mark changes:   python make_icon.py
import os
import struct
import zlib

TILE, DOT = (244, 245, 246), (11, 12, 14)                   # the mark as it is in the app's sidebar
DOTS = [(16, 8.5), (12.2, 15), (19.8, 15), (8.6, 21.8), (16, 21.8), (23.4, 21.8)]


def inside(x, y):
    """Which part of the mark the point (x, y) is in, on its 32 x 32 drawing: 0 outside, 1 tile, 2 light."""
    if any((x - cx) ** 2 + (y - cy) ** 2 <= 2.1 ** 2 for cx, cy in DOTS):
        return 2
    rx, ry = min(x, 32 - x), min(y, 32 - y)                 # distance in from the nearest edges
    if rx < 0 or ry < 0:
        return 0
    if rx < 9 and ry < 9 and (9 - rx) ** 2 + (9 - ry) ** 2 > 81:
        return 0                                            # outside the rounded corner
    return 1


def picture(size, fine=4):
    """The mark as PNG bytes, size pixels square, smoothed by sampling each pixel several times."""
    rows = []
    for py in range(size):
        row = bytearray([0])                                # each PNG row starts with its filter type
        for px in range(size):
            tile = dot = 0
            for sy in range(fine):
                for sx in range(fine):
                    part = inside((px + (sx + 0.5) / fine) * 32 / size, (py + (sy + 0.5) / fine) * 32 / size)
                    tile += part == 1
                    dot += part == 2
            covered = tile + dot
            if covered:
                row += bytes(round((TILE[c] * tile + DOT[c] * dot) / covered) for c in range(3))
            else:
                row += bytes(3)
            row.append(round(255 * covered / (fine * fine)))
        rows.append(bytes(row))

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b""))


sizes = [16, 24, 32, 48, 64, 256]
pictures = [picture(s) for s in sizes]
out = struct.pack("<HHH", 0, 1, len(sizes))
offset = 6 + 16 * len(sizes)
for size, data in zip(sizes, pictures):
    out += struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(data), offset)
    offset += len(data)
here = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(here, "icon.ico"), "wb") as f:
    f.write(out + b"".join(pictures))
with open(os.path.join(here, "icon-preview.png"), "wb") as f:
    f.write(pictures[-1])
print("icon.ico written:", len(out) + sum(len(p) for p in pictures), "bytes")
