"""Generate data.js for the demo map: a made-up town and random work orders.

Everything is synthetic. Positions are in a flat drawing space (x 0-1200,
y 0-800, y pointing north) that the page shows with Leaflet's CRS.Simple, so
nothing corresponds to a real place. A fixed seed keeps the output stable:

    python scripts/generate_demo_data.py

The layer rules mirror the SQL views the demo illustrates:
  - work orders matched to a line asset go on the lines layer;
  - everything else with a location goes on the points layer: point assets,
    polygon assets at the center of their bounding box, and work orders
    without a usable GIS shape at their own location;
  - work orders with neither a shape nor coordinates are not drawn.
"""
import json
import math
import random
from datetime import date, timedelta
from pathlib import Path

SEED = 1126
AS_OF = date(2026, 11, 25)          # "cache refreshed" date shown on the page
WINDOW_DAYS = 30                    # finish dates fall within this many days
N_WORK_ORDERS = 84

W, H = 1200, 800
ROAD = 11                           # half the street width, in drawing units
AVENUES = [(90, "1st Ave"), (215, "2nd Ave"), (340, "3rd Ave"), (465, "4th Ave"),
           (590, "5th Ave"), (715, "6th Ave"), (840, "7th Ave")]
STREETS = [(95, "Cedar St"), (215, "Elm St"), (335, "Main St"),
           (455, "Oak St"), (575, "Pine St"), (695, "Walnut St")]
MAIN_Y = 335

rng = random.Random(SEED)


def parkway_x(y):
    return 948 + 14 * math.sin(y / 110)


def creek_x(y):
    return 1062 + 28 * math.sin(y / 95 + 1.0)


def pt(x, y):
    """Leaflet CRS.Simple order: [y, x], rounded to keep data.js small."""
    return [round(y, 1), round(x, 1)]


# --------------------------------------------------------------------- town
def build_town():
    xs = [-30] + [x for x, _ in AVENUES]              # left edges of block columns
    ys = [-30] + [y for y, _ in STREETS] + [H + 30]   # street lines plus map edges
    blocks, parks, buildings = [], [], []
    park_cells = {(2, 2), (5, 4), (0, 5), (3, 0)}

    for col in range(len(xs)):
        for row in range(len(ys) - 1):
            y0, y1 = ys[row] + ROAD, ys[row + 1] - ROAD
            x0 = xs[col] + ROAD if col else -30
            if col + 1 < len(xs):
                x1 = xs[col + 1] - ROAD
                ring = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
            else:                                      # last column follows the parkway
                steps = [y0 + (y1 - y0) * i / 8 for i in range(9)]
                ring = [(x0, y0)] + [(parkway_x(y) - ROAD, y) for y in steps] + [(x0, y1)]
            target = parks if (col, row) in park_cells else blocks
            target.append([pt(x, y) for x, y in ring])
            if (col, row) in park_cells:
                continue
            # a loose 2 x 2 (or smaller) pattern of building footprints
            bx0, bx1 = max(x0, -10) + 8, (x1 if col + 1 < len(xs) else parkway_x((y0 + y1) / 2) - ROAD) - 8
            by0, by1 = max(y0, -10) + 8, min(y1, H + 10) - 8
            cols = 2 if bx1 - bx0 > 70 else 1
            rows = 2 if by1 - by0 > 70 else 1
            cw, rh = (bx1 - bx0) / cols, (by1 - by0) / rows
            for i in range(cols):
                for j in range(rows):
                    if rng.random() < 0.12:
                        continue
                    w = cw * rng.uniform(0.52, 0.78)
                    h = rh * rng.uniform(0.50, 0.76)
                    cx = bx0 + cw * (i + 0.5) + rng.uniform(-4, 4)
                    cy = by0 + rh * (j + 0.5) + rng.uniform(-4, 4)
                    buildings.append([pt(cx - w / 2, cy - h / 2), pt(cx + w / 2, cy - h / 2),
                                      pt(cx + w / 2, cy + h / 2), pt(cx - w / 2, cy + h / 2)])

    ys_fine = [-40 + i * 10 for i in range(86)]
    corridor = ([pt(parkway_x(y) + ROAD, y) for y in ys_fine]
                + [pt(W + 40, ys_fine[-1]), pt(W + 40, ys_fine[0])])
    creek = ([pt(creek_x(y) - 13, y) for y in ys_fine]
             + [pt(creek_x(y) + 13, y) for y in reversed(ys_fine)])
    bridge = [pt(parkway_x(MAIN_Y) - 2, MAIN_Y - ROAD), pt(W + 40, MAIN_Y - ROAD),
              pt(W + 40, MAIN_Y + ROAD), pt(parkway_x(MAIN_Y) - 2, MAIN_Y + ROAD)]

    labels = []
    for x, name in AVENUES:
        labels.append({"text": name, "at": pt(x, 155), "rotate": -90})
    for y, name in STREETS:
        labels.append({"text": name, "at": pt(152, y), "rotate": 0})
    labels.append({"text": "River Pkwy", "at": pt(parkway_x(640), 640), "rotate": -90})
    labels.append({"text": "Willow Creek", "at": pt(creek_x(520), 520), "rotate": -78, "water": True})
    return {"blocks": blocks, "parks": parks, "buildings": buildings,
            "corridor": corridor, "creek": creek, "bridge": bridge, "labels": labels}


# ------------------------------------------------------------------- assets
def street_segments():
    """Street centerline pieces between intersections, as (name, [(x, y), ...])."""
    segs = []
    y_stops = [0] + [y for y, _ in STREETS] + [H]
    for x, name in AVENUES:
        for a, b in zip(y_stops, y_stops[1:]):
            segs.append((name, [(x, a), (x, b)]))
    for y, name in STREETS:
        x_stops = [0] + [x for x, _ in AVENUES] + [parkway_x(y)]
        for a, b in zip(x_stops, x_stops[1:]):
            segs.append((name, [(a, y), (b, y)]))
    p_stops = [0] + [y for y, _ in STREETS] + [H]
    for a, b in zip(p_stops, p_stops[1:]):
        segs.append(("River Pkwy", [(parkway_x(a + (b - a) * i / 6), a + (b - a) * i / 6) for i in range(7)]))
    segs.append(("Main St bridge", [(parkway_x(MAIN_Y), MAIN_Y), (W, MAIN_Y)]))
    return segs


def offset_line(coords, d):
    """Shift a polyline sideways by d (positive = left of travel direction)."""
    out = []
    for i, (x, y) in enumerate(coords):
        x0, y0 = coords[max(i - 1, 0)]
        x1, y1 = coords[min(i + 1, len(coords) - 1)]
        dx, dy = x1 - x0, y1 - y0
        n = math.hypot(dx, dy) or 1
        out.append((x - dy / n * d, y + dx / n * d))
    return out


def along(coords, f):
    """Point a fraction f of the way along a two-point (or longer) line."""
    total = sum(math.dist(a, b) for a, b in zip(coords, coords[1:]))
    goal, run = total * f, 0.0
    for a, b in zip(coords, coords[1:]):
        step = math.dist(a, b)
        if run + step >= goal:
            t = (goal - run) / step if step else 0
            return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t), (b[0] - a[0], b[1] - a[1])
        run += step
    return coords[-1], (1, 0)


def build_assets():
    segs = street_segments()
    assets = {k: [] for k in ("streets", "water_lines", "sewer_lines", "hydrants",
                              "signals", "lights", "valves", "sidewalks")}

    def add(kind, prefix, geom, coords, street):
        n = len(assets[kind]) + 1
        assets[kind].append({"id": f"DEMO-{prefix}-{n:03d}", "geom": geom,
                             "coords": coords, "street": street})

    for name, line in segs:
        add("streets", "ST", "line", line, name)
        if name != "Main St bridge" and rng.random() < 0.75:
            wl = offset_line(line, 6)
            add("water_lines", "WL", "line", wl, name)
            for f in (0.3, 0.7):
                if rng.random() < 0.5:
                    (x, y), _ = along(wl, f)
                    add("valves", "WV", "point", (x, y), name)
        if name != "Main St bridge" and rng.random() < 0.6:
            add("sewer_lines", "SS", "line", offset_line(line, -6), name)
        if name not in ("River Pkwy", "Main St bridge"):
            for f in (0.33, 0.67):
                if rng.random() < 0.55:
                    (x, y), (dx, dy) = along(line, f)
                    n = math.hypot(dx, dy) or 1
                    side = rng.choice((-1, 1)) * (ROAD + 2)
                    add("lights", "SL", "point", (x - dy / n * side, y + dx / n * side), name)

    for ax, aname in AVENUES:
        for sy, sname in STREETS:
            cx, cy = rng.choice((-1, 1)) * (ROAD + 2), rng.choice((-1, 1)) * (ROAD + 2)
            if rng.random() < 0.8:
                add("hydrants", "HY", "point", (ax + cx, sy + cy), f"{aname} & {sname}")
            if sy == MAIN_Y or (aname in ("3rd Ave", "6th Ave") and sname in ("Elm St", "Pine St")):
                add("signals", "TS", "point", (ax - cx * 0.75, sy - cy * 0.75), f"{aname} & {sname}")
    for sy, sname in STREETS:
        if sname in ("Main St", "Elm St", "Pine St"):
            px = parkway_x(sy)
            add("signals", "TS", "point", (px - 9, sy + 9), f"River Pkwy & {sname}")

    # sidewalk panels: thin rectangles just inside a block edge (polygons)
    for _ in range(40):
        ax = rng.choice(AVENUES[:-1])[0]
        sy = rng.choice(STREETS)[0]
        if rng.random() < 0.5:                         # along a street (horizontal)
            x0 = ax + ROAD + rng.uniform(8, 66)
            y0 = sy + (ROAD + 1) * rng.choice((-1, 1))
            ring = [(x0, y0), (x0 + 34, y0), (x0 + 34, y0 + math.copysign(5, y0 - sy)), (x0, y0 + math.copysign(5, y0 - sy))]
            street = dict((y, n) for y, n in STREETS)[sy]
        else:                                          # along an avenue (vertical)
            x0 = ax + (ROAD + 1) * rng.choice((-1, 1))
            y0 = sy + ROAD + rng.uniform(8, 60)
            ring = [(x0, y0), (x0 + math.copysign(5, x0 - ax), y0), (x0 + math.copysign(5, x0 - ax), y0 + 34), (x0, y0 + 34)]
            street = dict((x, n) for x, n in AVENUES)[ax]
        add("sidewalks", "SW", "polygon", ring, street)
    return assets


# ---------------------------------------------------------------- work orders
TYPES = [  # key, display name, asset bucket, weight, descriptions
    ("hydrants", "Fire Hydrants", 14, ["Hydrant flushing", "Hydrant inspection", "Hydrant repair",
                                       "Replace hydrant cap", "Paint hydrant"]),
    ("water_lines", "Water Lines", 14, ["Main break repair", "Service line repair",
                                        "Leak investigation", "Replace water main section"]),
    ("sewer_lines", "Sewer Lines", 10, ["Line jetting", "CCTV inspection", "Root cutting",
                                        "Manhole rehabilitation"]),
    ("streets", "Streets", 12, ["Pothole repair", "Crack sealing", "Pavement patch",
                                "Utility cut restoration"]),
    ("signals", "Traffic Signals", 8, ["Signal timing adjustment", "Replace signal head",
                                       "Cabinet inspection", "Detector loop repair"]),
    ("lights", "Street Lights", 10, ["Replace lamp", "Pole knockdown repair",
                                     "Photocell replacement", "Wiring repair"]),
    ("valves", "Water Line Points", 8, ["Valve exercise", "Valve box repair",
                                        "Air release valve repair"]),
    ("sidewalks", "Sidewalks", 8, ["Sidewalk panel replacement", "Trip hazard grinding",
                                   "Sidewalk repair"]),
]
COMMENTS = ["Crew dispatched.", "Area made safe.", "Repair complete.", "No follow-up required.",
            "Site restored.", "Traffic control set up.", "Materials ordered.", "Inspected; no defects found.",
            "Follow-up inspection scheduled.", "Resident notified."]


def center(geom, coords):
    if geom == "point":
        return coords
    xs, ys = [c[0] for c in coords], [c[1] for c in coords]
    if geom == "polygon":                              # bounding-box center, like EnvelopeCenter()
        return ((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2)
    return along(coords, 0.5)[0]


def build_work_orders(assets):
    pool = {k: rng.sample(v, len(v)) for k, v in assets.items()}
    weights = [t[2] for t in TYPES]
    rows = []
    for _ in range(N_WORK_ORDERS):
        key, name, _, descriptions = rng.choices(TYPES, weights=weights)[0]
        asset = pool[key].pop() if pool[key] else rng.choice(assets[key])
        finished = AS_OF - timedelta(days=rng.randrange(WINDOW_DAYS))
        initiated = finished - timedelta(days=rng.randrange(1, 12))
        r = rng.random()
        source = "asset" if r < 0.80 else "no_match" if r < 0.92 else "invalid_shape" if r < 0.97 else "no_location"

        wo = {"type": name, "asset": asset["id"], "street": asset["street"],
              "description": rng.choice(descriptions),
              "initiated": initiated.isoformat(), "finished": finished.isoformat(),
              "comments": rng.sample(COMMENTS, rng.choice((1, 2, 2, 3))),
              "dashboard": "Yes" if rng.random() < 0.7 else "No",
              "source": source}
        if source == "asset":
            if asset["geom"] == "line":
                wo["layer"], wo["geometry"] = "lines", [pt(x, y) for x, y in asset["coords"]]
            else:
                wo["layer"], wo["geometry"] = "points", pt(*center(asset["geom"], asset["coords"]))
                if asset["geom"] == "polygon":
                    wo["assetShape"] = [pt(x, y) for x, y in asset["coords"]]
        elif source in ("no_match", "invalid_shape"):
            cx, cy = center(asset["geom"], asset["coords"])
            a, d = rng.uniform(0, 2 * math.pi), rng.uniform(10, 26)
            wo["layer"], wo["geometry"] = "points", pt(cx + d * math.cos(a), cy + d * math.sin(a))
        else:
            wo["layer"], wo["geometry"] = None, None
        rows.append(wo)

    rows.sort(key=lambda w: (w["initiated"], w["asset"]))
    for i, wo in enumerate(rows, 1):
        wo["id"] = f"DEMO-WO-{i:04d}"
    return rows


def main():
    town = build_town()
    assets = build_assets()
    work_orders = build_work_orders(assets)
    data = {
        "asOf": AS_OF.isoformat(),
        "windowDays": WINDOW_DAYS,
        "extent": [[0, 0], [H, W]],
        "town": town,
        "assetTypes": [{"name": t[1], "key": t[0]} for t in TYPES],
        "workOrders": work_orders,
    }
    out = Path(__file__).resolve().parent.parent / "data.js"
    out.write_text("/* Generated by scripts/generate_demo_data.py. Every record and location is synthetic. */\n"
                   "window.DEMO_DATA = " + json.dumps(data, separators=(",", ":")) + ";\n",
                   encoding="utf-8", newline="\n")
    drawn = sum(1 for w in work_orders if w["layer"])
    print(f"wrote {out.name}: {len(work_orders)} work orders ({drawn} drawn), "
          f"{sum(len(v) for v in assets.values())} assets, {len(town['buildings'])} buildings, "
          f"{out.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
