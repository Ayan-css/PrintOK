#!/usr/bin/env python3
"""Turns what a simulated printer received (PWG Raster) into pictures of paper.

Written from the specification and not from the app's own writer, so that the
two would have to be wrong in the same way for a bad page to look right.
"""
import struct, sys
from PIL import Image

b = open(sys.argv[1], 'rb').read()
assert b[:4] == b'RaS2', 'not PWG Raster'
o = pages = 0
o = 4
while o < len(b):
    head = b[o:o + 1796]
    o += 1796
    n = lambda k: struct.unpack('>i', head[k:k + 4])[0]
    width, height, size, line_bytes = n(372), n(376), n(388) // 8, n(392)
    assert head[:9] == b'PwgRaster' and line_bytes == width * size and n(384) == 8
    pixels, y = bytearray(), 0
    while y < height:
        times = b[o] + 1
        o += 1
        line = bytearray()
        while len(line) < line_bytes:
            c = b[o]
            o += 1
            if c < 128:
                line += b[o:o + size] * (c + 1)
                o += size
            else:
                k = (257 - c) * size
                line += b[o:o + k]
                o += k
        assert len(line) == line_bytes, 'a row is the wrong length'
        pixels += line * times
        y += times
    assert y == height, 'a page is the wrong height'
    pages += 1
    Image.frombytes('RGB' if size == 3 else 'L', (width, height), bytes(pixels)).convert('RGB').resize((width // 4, height // 4)).save(f'{sys.argv[2]}-{pages}.png')
    print(f'{sys.argv[1].split("/")[-1]} page {pages}/{n(452)}: {width}x{height} at {n(276)} dpi, {"colour" if size == 3 else "grey"}, {"both sides" if n(272) else "one side"}, feed {n(456)},{n(460)}, {head[1732:].split(bytes(1))[0].decode()}')
