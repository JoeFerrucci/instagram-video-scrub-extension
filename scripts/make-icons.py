#!/usr/bin/env python3
"""Generate the extension icons (icons/icon{16,48,128}.png).

Standard library only. Draws a dark rounded square with a play triangle and
a seek bar, supersampled 4x for antialiasing.

Usage: python3 scripts/make-icons.py
"""
import os
import struct
import zlib

SIZES = (16, 48, 128)
SS = 4  # supersampling factor

BG = (24, 24, 27)
FG = (255, 255, 255)
TRACK = (90, 90, 96)
ACCENT = (255, 72, 120)


def in_round_rect(x, y, x0, y0, x1, y1, r):
    if not (x0 <= x <= x1 and y0 <= y <= y1):
        return False
    cx = min(max(x, x0 + r), x1 - r)
    cy = min(max(y, y0 + r), y1 - r)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r


def in_triangle(x, y, a, b, c):
    def sign(p, q, r):
        return (p[0] - r[0]) * (q[1] - r[1]) - (q[0] - r[0]) * (p[1] - r[1])

    d1, d2, d3 = sign((x, y), a, b), sign((x, y), b, c), sign((x, y), c, a)
    has_neg = d1 < 0 or d2 < 0 or d3 < 0
    has_pos = d1 > 0 or d2 > 0 or d3 > 0
    return not (has_neg and has_pos)


def shade(u, v):
    """Color at normalized coords (0..1), or None for transparent."""
    if not in_round_rect(u, v, 0, 0, 1, 1, 0.22):
        return None
    # Seek bar with thumb at 60%.
    bar_y, bar_h, x0, x1, pos = 0.76, 0.07, 0.16, 0.84, 0.60
    thumb_x = x0 + (x1 - x0) * pos
    if (u - thumb_x) ** 2 + (v - bar_y) ** 2 <= 0.075 ** 2:
        return FG
    if in_round_rect(u, v, x0, bar_y - bar_h / 2, x1, bar_y + bar_h / 2, bar_h / 2):
        return ACCENT if u <= thumb_x else TRACK
    # Play triangle.
    if in_triangle(u, v, (0.38, 0.18), (0.38, 0.58), (0.70, 0.38)):
        return FG
    return BG


def render(size):
    n = size * SS
    rows = []
    for py in range(size):
        row = bytearray([0])  # PNG filter type: none
        for px in range(size):
            r = g = b = a = 0
            for sy in range(SS):
                for sx in range(SS):
                    c = shade((px * SS + sx + 0.5) / n, (py * SS + sy + 0.5) / n)
                    if c:
                        r += c[0]
                        g += c[1]
                        b += c[2]
                        a += 1
            samples = SS * SS
            if a:
                row += bytes((r // a, g // a, b // a, round(255 * a / samples)))
            else:
                row += b"\0\0\0\0"
        rows.append(bytes(row))
    return b"".join(rows)


def png(size, raw):
    def chunk(kind, data):
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)  # 8-bit RGBA
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )


def main():
    out_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "icons")
    os.makedirs(out_dir, exist_ok=True)
    for size in SIZES:
        path = os.path.join(out_dir, f"icon{size}.png")
        with open(path, "wb") as f:
            f.write(png(size, render(size)))
        print(f"wrote {os.path.normpath(path)}")


if __name__ == "__main__":
    main()
