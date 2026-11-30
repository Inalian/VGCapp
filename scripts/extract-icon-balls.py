"""Extract TamarinFrog's outlined balls into a transparent icon atlas."""

import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw


def outlines(image):
    width, height = image.size
    dark = bytearray(max(pixel) < 100 for pixel in image.getdata())
    for origin, black in enumerate(dark):
        if not black:
            continue
        points = []
        queue = deque([origin])
        dark[origin] = 0
        while queue:
            y, x = divmod(queue.popleft(), width)
            points.append((x, y))
            for yy in range(max(0, y - 1), min(height, y + 2)):
                for xx in range(max(0, x - 1), min(width, x + 2)):
                    offset = yy * width + xx
                    if dark[offset]:
                        dark[offset] = 0
                        queue.append(offset)
        left = min(x for x, _ in points)
        right = max(x for x, _ in points)
        top = min(y for _, y in points)
        bottom = max(y for _, y in points)
        if min(right - left, bottom - top) > width * .10:
            yield (left, top, right + 1, bottom + 1), points


ANGLES = np.linspace(0, 2 * np.pi, 360, endpoint=False)


def radial_outline(mask, center):
    radii = np.arange(0, max(mask.shape), .25)
    x = center[0] + np.cos(ANGLES[:, None]) * radii
    y = center[1] + np.sin(ANGLES[:, None]) * radii
    dx, dy = x % 1, y % 1
    xi = np.clip(x.astype(int), 0, mask.shape[1] - 2)
    yi = np.clip(y.astype(int), 0, mask.shape[0] - 2)
    coverage = ((1 - dx) * (1 - dy) * mask[yi, xi] + dx * (1 - dy) * mask[yi, xi + 1]
                + (1 - dx) * dy * mask[yi + 1, xi] + dx * dy * mask[yi + 1, xi + 1])
    return np.where(coverage >= .5, radii, 0).max(axis=1)


def fit_circle(mask, center):
    # Reject large deviations such as the knobs on the heavier ball designs.
    outer = radial_outline(mask, center)
    x, y = outer * np.cos(ANGLES), outer * np.sin(ANGLES)
    equations = np.column_stack((2 * x, 2 * y, np.ones(len(ANGLES))))
    selected = np.abs(outer - np.median(outer)) < 3
    for _ in range(3):
        offset_x, offset_y, _ = np.linalg.lstsq(equations[selected], (x * x + y * y)[selected], rcond=None)[0]
        distances = np.hypot(x - offset_x, y - offset_y)
        radius = np.median(distances[selected])
        selected = np.abs(distances - radius) < 1.8
    return (center[0] + offset_x, center[1] + offset_y), radius


def extract_ball(image, bounds, points, line_art, cell):
    left, top, right, bottom = bounds
    margin = 4
    frame = (left - margin, top - margin, right + margin, bottom + margin)
    ball = image.crop(frame)
    mask = Image.new("L", ball.size)
    for x, y in points:
        mask.putpixel((x - frame[0], y - frame[1]), 255)
    ImageDraw.floodfill(mask, (0, 0), 128)
    outline = np.asarray(mask) != 128
    estimate = (right - left) / 2
    center, radius = fit_circle(outline, (margin + estimate - .5, bottom - frame[1] - estimate - .5))
    midpoint, target = (cell - 1) / 2, 70
    scale = target / radius
    transform = (1 / scale, 0, center[0] - midpoint / scale, 0, 1 / scale, center[1] - midpoint / scale)
    rgb = np.array(ball.transform((cell, cell), Image.Transform.AFFINE, transform, Image.Resampling.BICUBIC))

    # Use an analytic circle on regular arcs. Smooth the radial deviations that
    # exceed the source pixel noise so decorative contours stay intact.
    deviations = radial_outline(outline, center) - radius
    deviations = sum(weight * np.roll(deviations, index - 2)
                     for index, weight in enumerate([1, 4, 6, 4, 1])) / 16
    extensions = deviations * np.clip((np.abs(deviations) - 1.1) / 1.4, 0, 1)
    y, x = np.indices((cell, cell)) - midpoint
    angle = (np.degrees(np.arctan2(y, x)) + 360) % 360
    edge = target + scale * np.interp(angle, np.arange(361), np.r_[extensions, extensions[0]])
    inset = edge - np.hypot(x, y)
    alpha = np.clip(inset + .5, 0, 1)
    outer = (inset < 1.15) & (alpha > 0)
    if line_art:
        ink = np.asarray(Image.fromarray(rgb).convert("L"))
        alpha *= np.where(outer, 1, np.clip((230 - ink.astype(float)) / 190, 0, 1))
        rgb[:, :] = (20, 18, 23)
    else:
        rgb[outer] = (16, 14, 19)
    return Image.fromarray(np.dstack((rgb, np.rint(alpha * 255).astype(np.uint8))), "RGBA"), radius


def main(source, destination):
    image = Image.open(source).convert("RGB")
    regions = sorted(outlines(image), key=lambda row: (round(row[0][1] / (image.height / 6)), row[0][0]))
    if len(regions) != 27:
        raise SystemExit(f"Expected 27 ball outlines, found {len(regions)}")
    cell, columns = 160, 6
    atlas = Image.new("RGBA", (columns * cell, ((len(regions) + columns - 1) // columns) * cell))
    radii = []
    for index, (bounds, points) in enumerate(regions):
        ball, radius = extract_ball(image, bounds, points, index == len(regions) - 1, cell)
        atlas.alpha_composite(ball, (index % columns * cell, index // columns * cell))
        radii.append(radius)
    atlas.save(destination, lossless=True, method=6)
    print(f"{len(radii)} balls, source radii {min(radii):.2f}–{max(radii):.2f} px, normalized radius 70 px")


if __name__ == "__main__":
    args = sys.argv[1:]
    if len(args) != 2:
        raise SystemExit(f"Usage: {Path(sys.argv[0]).name} input-sheet.png output-atlas.webp")
    main(*args)
