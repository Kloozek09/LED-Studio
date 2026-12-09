"""The order a shaped light's LEDs are wired in: the usual orders, and finding which one a real light has.

A light with a shape of its own (a net over a shrub, a net on a wall, a cone tree, a curtain) is described in the
model info database by its "layout". Here each of its LEDs has a SPOT: a fixed number for a place on the light,
whatever order the LEDs are wired in.

  dome   strand * per_strand + k            k = 0 at the hub on top, per_strand - 1 at the rim
  cone   strand * per_strand + k            k = 0 at the top of the strand; then the star's LEDs, strands * per_strand on
  grid   column * rows + row                column 0 at the left, row 0 at the top
  icicle the drops one after another from the left, each from its top LED down (drops are of different lengths)

A WIRING is the list of spots in the order the light's own wire reaches them: wiring[0] is the spot of the first
LED, and so on. Makers do not publish it, and the light's maker's app never needs it (the light itself turns a
section number into LEDs), so it is found by lighting one part of the light at a time and having someone who can
see the light say where that part is (the Setup Wizard's "Find the order on the light"; solve() below).

Nothing here talks to a light.
"""
import math

# Strands are taken round the light in one of two directions. Seen from above (as the wizard's map shows a dome
# or a cone), strand numbers run clockwise.
WAYS = ((1, "", "clockwise seen from above"), (-1, "-anticlockwise", "anticlockwise seen from above"))

DOME = (("snake-from-rim", "Strand by strand, zig-zag: up the first strand from the rim, down the next"),
        ("snake-from-top", "Strand by strand, zig-zag: down the first strand from the top, up the next"),
        ("from-rim", "Each strand from the rim up to the top"),
        ("from-top", "Each strand from the top down to the rim"))
CONE = (("from-top", "Each strand from the top down to the ground"),
        ("from-bottom", "Each strand from the ground up to the top"),
        ("snake-from-top", "Strand by strand, zig-zag: down the first strand, up the next"),
        ("snake-from-bottom", "Strand by strand, zig-zag: up the first strand, down the next"))
GRID = (("columns-snake", "Drop by drop, zig-zag", True, True),
        ("columns", "Each drop the same way", True, False),
        ("rows-snake", "Row by row, zig-zag", False, True),
        ("rows", "Each row the same way", False, False))
ICICLE = (("drops-from-left", "Drop by drop from the left end, each from the top down", False, False),
          ("drops-from-right", "Drop by drop from the right end, each from the top down", True, False),
          ("drops-from-left-upward", "Drop by drop from the left end, each from its tip up", False, True),
          ("drops-from-right-upward", "Drop by drop from the right end, each from its tip up", True, True))
CORNERS = (("", "top left", False, False), ("-from-right", "top right", True, False),
           ("-from-bottom", "bottom left", False, True), ("-from-bottom-right", "bottom right", True, True))


def drops(form):
    """How many LEDs each drop of an icicle string has, from the left: its "pattern" of lengths, over and over."""
    pattern = [max(1, int(n)) for n in (form.get("pattern") or [5])]
    return [pattern[d % len(pattern)] for d in range(max(1, int(form["drops"])))]


def count(form):
    """How many LEDs (spots) a layout has."""
    if form["shape"] == "icicle":
        return sum(drops(form))
    if form["shape"] == "grid":
        return max(1, int(form["columns"])) * max(1, int(form["rows"]))
    strands, per = max(3, int(form["strands"])), max(1, int(form["per_strand"]))
    return strands * per + (max(0, int(form.get("topper") or 0)) if form["shape"] == "cone" else 0)


def spots(form, grid=None):
    """Where each spot is: [(x, up, z)], in the layout's own measure (it is fitted to LED Studio's map afterwards)."""
    places = []
    if form["shape"] == "icicle":
        # A line along the top with drops hanging from it, of different lengths; the distance from drop to drop
        # (across) and from LED to LED down a drop from the database, else even.
        try:
            across, down = float((grid or {}).get("across") or 1), float((grid or {}).get("down") or 1)
        except (TypeError, ValueError, AttributeError):
            across, down = 1.0, 1.0
        for d, many in enumerate(drops(form)):
            for k in range(many):
                places.append((d * across, -(k + 1) * down, 0.0))
        return places
    if form["shape"] == "dome":
        # Strands from a hub at the top down to a rim `rim_deg` round from the top, their LEDs spread evenly along
        # them; every other strand's LEDs half a step lower, as the knots of the net's diamonds sit.
        strands, per = max(3, int(form["strands"])), max(1, int(form["per_strand"]))
        rim = math.radians(min(175.0, max(30.0, float(form.get("rim_deg") or 150))))
        for i in range(strands):
            turn = 2 * math.pi * i / strands
            for k in range(per):
                angle = rim * (k + 0.5 + 0.5 * (i % 2)) / (per + 0.5)
                places.append((math.sin(angle) * math.cos(turn), math.cos(angle), math.sin(angle) * math.sin(turn)))
    elif form["shape"] == "cone":
        # A cone tree: strands staked out round a pole from a hub at the top to a ring on the ground, their LEDs
        # spread evenly along them, and a star plugged in above the hub (its LEDs round the star's outline, as you
        # face the tree). Sizes in metres: the whole height with the star, the width at the ground, the star's height.
        strands, per = max(3, int(form["strands"])), max(1, int(form["per_strand"]))
        topper = max(0, int(form.get("topper") or 0))
        tall, base = float(form["height_m"]), float(form["base_m"])
        star = min(tall / 3, float(form.get("star_m") or 0)) if topper else 0.0
        top = tall - star                                   # where the strands meet, below the star
        for i in range(strands):
            turn = 2 * math.pi * i / strands
            for k in range(per):
                down = (k + 0.5) / per                      # how far down the strand, 0 at the top to 1 at the ground
                places.append((base / 2 * down * math.cos(turn), top * (1 - down), base / 2 * down * math.sin(turn)))
        for j in range(topper):                             # round the outline from the top point, points and dips in turn
            reach = star / 2 * (1.0 if j % 2 == 0 else 0.45)
            angle = math.pi / 2 - 2 * math.pi * j / topper
            places.append((reach * math.cos(angle), top + star / 2 + reach * math.sin(angle), 0.0))
    else:
        # Drops hanging side by side, the first at the left, LEDs from the top row down; the distances across and
        # down from the database, else even.
        cols, rows = max(1, int(form["columns"])), max(1, int(form["rows"]))
        try:
            across, down = float((grid or {}).get("across") or 1), float((grid or {}).get("down") or 1)
        except (TypeError, ValueError, AttributeError):
            across, down = 1.0, 1.0
        for c in range(cols):
            for r in range(rows):
                places.append((c * across, (rows - 1 - r) * down, 0.0))
    return places


def flat(form, grid=None):
    """The light as a flat map for the wizard to draw and be clicked on: {"spots": [[across, down], ...]} with both
    from 0 to 1, "wide" (how many times wider than high to draw it) and what its edges are. A dome or a cone is
    seen from above: the hub in the middle, the rim or the ground round the edge. A grid is seen from the front."""
    out = []
    if form["shape"] == "icicle":
        lengths = drops(form)
        longest = max(lengths)
        for d, many in enumerate(lengths):
            for k in range(many):
                out.append([round((d + 0.5) / len(lengths), 5), round((k + 0.5) / longest, 5)])
        return {"spots": out, "wide": 4.0, "view": "Seen from the front: the line along the top, its drops hanging down. The drops are drawn longer than they are, to be clicked on."}
    if form["shape"] == "grid":
        cols, rows = max(1, int(form["columns"])), max(1, int(form["rows"]))
        try:
            across, down = float((grid or {}).get("across") or 1), float((grid or {}).get("down") or 1)
        except (TypeError, ValueError, AttributeError):
            across, down = 1.0, 1.0
        for c in range(cols):
            for r in range(rows):
                out.append([round((c + 0.5) / cols, 5), round((r + 0.5) / rows, 5)])
        return {"spots": out, "wide": round(min(4.0, max(0.25, (cols * across) / (rows * down))), 3),
                "view": "Seen from the front: the top row is the top of the light."}
    strands, per = max(3, int(form["strands"])), max(1, int(form["per_strand"]))
    cone = form["shape"] == "cone"
    for i in range(strands):
        turn = 2 * math.pi * i / strands
        for k in range(per):
            reach = 0.2 + 0.78 * (k + 0.5) / per if cone else (k + 0.5 + 0.5 * (i % 2)) / (per + 0.5) * 0.98
            out.append([round(0.5 + 0.5 * reach * math.cos(turn), 5), round(0.5 + 0.5 * reach * math.sin(turn), 5)])
    topper = max(0, int(form.get("topper") or 0)) if cone else 0
    for j in range(topper):                                 # the star, drawn small in the middle, its top point up
        reach = 0.14 if j % 2 == 0 else 0.07
        angle = -math.pi / 2 + 2 * math.pi * j / topper
        out.append([round(0.5 + 0.5 * reach * math.cos(angle), 5), round(0.5 + 0.5 * reach * math.sin(angle), 5)])
    return {"spots": out, "wide": 1.0,
            "view": ("Seen from above: the top of the tree is in the middle (with its star drawn small there), the ground round the edge."
                     if cone else "Seen from above: the hub on top is in the middle, the rim round the edge.")}


def usual(form):
    """Every usual way a layout's LEDs may be wired: [{"id", "label", "start", "wiring"}]. `start`: the strand the
    wire begins on, for a round light (which strand that is on the real light is only a matter of how the light is
    turned, so ids do not carry it). The ids without "-anticlockwise", and a grid's without a corner, are the ones
    the model info database and the wizard's list of orders use."""
    out = []
    if form["shape"] == "icicle":
        lengths = drops(form)
        first = [sum(lengths[:d]) for d in range(len(lengths))]        # the spot of each drop's top LED
        for name, words, right, upward in ICICLE:
            wiring = []
            for d in (range(len(lengths) - 1, -1, -1) if right else range(len(lengths))):
                run = range(first[d], first[d] + lengths[d])
                wiring += list(reversed(run)) if upward else list(run)
            out.append({"id": name, "label": words, "start": 0, "wiring": wiring})
        return out
    if form["shape"] == "grid":
        cols, rows = max(1, int(form["columns"])), max(1, int(form["rows"]))
        for base, words, by_column, snake in GRID:
            for tail, corner, right, bottom in CORNERS:
                wiring = []
                outer, inner = (cols, rows) if by_column else (rows, cols)
                for m in range(outer):
                    back = snake and m % 2 == 1
                    for j in range(inner):
                        j = inner - 1 - j if back else j
                        c, r = (m, j) if by_column else (j, m)
                        c, r = (cols - 1 - c if right else c), (rows - 1 - r if bottom else r)
                        wiring.append(c * rows + r)
                out.append({"id": base + tail, "label": "%s, starting at the %s" % (words, corner), "start": 0, "wiring": wiring})
        return out
    strands, per = max(3, int(form["strands"])), max(1, int(form["per_strand"]))
    cone = form["shape"] == "cone"
    topper = max(0, int(form.get("topper") or 0)) if cone else 0
    star = list(range(strands * per, strands * per + topper))
    for base, words in (CONE if cone else DOME):
        # which strands run from the top: all, none, or every other one (m: how many strands the wire has done)
        from_top = (lambda m: True) if base == "from-top" else (lambda m: False) if base in ("from-rim", "from-bottom") \
            else (lambda m: m % 2 == 0) if base == "snake-from-top" else (lambda m: m % 2 == 1)
        for step, tail, way in WAYS:
            for start in range(strands):
                tree = []
                for m in range(strands):
                    i = (start + step * m) % strands
                    run = range(per) if from_top(m) else range(per - 1, -1, -1)
                    tree += [i * per + k for k in run]
                label = "%s; strands taken %s" % (words, way)
                if not cone:
                    out.append({"id": "strands-" + base + tail, "label": label, "start": start, "wiring": tree})
                    continue
                out.append({"id": "strands-%s-star-last%s" % (base, tail), "label": label + ("; then the star" if topper else ""), "start": start, "wiring": tree + star})
                if topper:
                    out.append({"id": "strands-%s-star-first%s" % (base, tail), "label": "The star first; then: " + label, "start": start, "wiring": star + tree})
    return out


def named(form, order):
    """The wiring an id names (beginning on strand 0), or None."""
    return next((u["wiring"] for u in usual(form) if u["id"] == order and u["start"] == 0), None)


def sound(wiring, total):
    """Is this a wiring of a light of `total` LEDs: every spot once?"""
    return (isinstance(wiring, list) and len(wiring) == total and all(isinstance(s, int) and not isinstance(s, bool) for s in wiring)
            and sorted(wiring) == list(range(total)))


def runs(total, parts):
    """Which LEDs along the wire each of `parts` colors goes to, when a light of `total` LEDs is sent fewer colors
    than it has LEDs: [(first, past the last)]. (As LED Studio shares a frame out: GoveeLight.squeezed.)"""
    return [(k * total // parts, (k + 1) * total // parts) for k in range(parts)]


def solve(form, parts, clicks, tried=()):
    """Which usual wiring a real light has, from what someone watching it clicked.

    parts: how many colors the light is sent at a time (each lights a run of its LEDs). clicks: [(k, spot)]: with
    only color k lit, a lit LED was at this spot. tried: ids found before and said to be wrong.
    {"left": how many usual wirings still fit, "next": the color to light next (None when there is nothing more to
    ask), "found": {"id", "label", "start", "wiring"} once one is left (or the ones left cannot be told apart by
    lighting one color; then "others" counts the rest), "none": True when no usual wiring fits the clicks}."""
    total = count(form)
    parts = max(1, min(int(parts), total))
    spans = runs(total, parts)
    clicks = [(int(k), int(s)) for k, s in clicks if 0 <= int(k) < parts]
    kinds = {}                                              # wirings that light the very same LEDs for every color are one answer
    for u in usual(form):
        if u["id"] in tried:
            continue
        if all(s in u["wiring"][spans[k][0]:spans[k][1]] for k, s in clicks):
            kinds.setdefault(tuple(frozenset(u["wiring"][a:b]) for a, b in spans), u)
    left = list(kinds.items())
    if not left:
        return {"left": 0, "next": None, "found": None, "none": True}
    if len(left) == 1:
        return {"left": 1, "next": None, "found": dict(left[0][1], others=0), "none": False}
    if not clicks:
        return {"left": len(left), "next": 0, "found": None, "none": False}      # begin where the wire begins
    # The color to light next: the one whose worst answer leaves the fewest wirings; among those, the one that
    # leaves the fewest on average. (Where each color lights a long run, two wirings may share a lit LED whatever is
    # lit, so no answer is sure to part them; a click on an LED they do not share still does.)
    asked = {k for k, _ in clicks}
    best, least = None, (len(left), float(len(left)))
    for k in range(parts):
        if k in asked:
            continue
        seen = {}
        for lit, _ in left:
            for s in lit[k]:
                seen[s] = seen.get(s, 0) + 1
        score = (max(seen.values()), sum(v * v for v in seen.values()) / sum(seen.values()))
        if score < least and score[1] < len(left) - 1e-9:
            best, least = k, score
            if score[0] == 1:
                break
    if best is None:                                        # nothing more that lighting one color can tell
        return {"left": len(left), "next": None, "found": dict(left[0][1], others=len(left) - 1), "none": False}
    return {"left": len(left), "next": best, "found": None, "none": False}
