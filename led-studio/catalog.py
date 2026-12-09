"""The model info database: what LED Studio knows about kinds of lights before it has met one.

catalog.json holds one entry for each model (or family of models) of light, of any make: what it is, how long,
how many lights, and above all how far apart they are. The Scene Builder needs that to draw a string or strip
at its real length and to bend it without stretching it; the Setup Wizard uses it so that a known light needs
no questions asked.

Each fact in the file says where it came from ("source") and how far it can be trusted ("confidence"):
  owner       measured or reported by someone who owns one
  official    the maker's own page, manual or specification
  retailer    a shop's listing
  community   another project's notes
Nothing in it is guessed. A light that is not in it is asked about in the Setup Wizard.

An entry is found by make and model: an exact model first, then the family whose code the model starts with
(the longest such code wins), so "TWS250STP" finds the family "TWS" when it has no entry of its own.
"""
import json
import os

PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "catalog.json")
_cache = {"at": None, "data": {"models": [], "families": []}}


def load():
    """The database, read again only when the file has changed."""
    try:
        at = os.path.getmtime(PATH)
    except OSError:
        return _cache["data"]
    if at != _cache["at"]:
        try:
            with open(PATH, encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict):
                def entries(key):
                    listed = data.get(key)
                    return [m for m in listed if isinstance(m, dict)] if isinstance(listed, list) else []
                _cache["data"] = {"models": entries("models"), "families": entries("families")}
        except (OSError, ValueError):
            pass                                    # a broken file: keep what was read before
        _cache["at"] = at
    return _cache["data"]


def find(make, model):
    """What is known about a model of a make ("govee", "twinkly", "hue"), or None."""
    make, model = str(make or "").lower(), str(model or "").strip().upper()
    if not make or not model:
        return None
    data = load()
    for entry in data["models"]:
        if str(entry.get("make", "")).lower() == make and str(entry.get("model", "")).upper() == model:
            return entry
    best = None
    for entry in data["families"]:
        code = str(entry.get("code", "")).upper()
        if str(entry.get("make", "")).lower() == make and code and model.startswith(code):
            if best is None or len(code) > len(str(best.get("code", ""))):
                best = entry
    return best


def spacing_cm(make, model, lights=0):
    """How far apart a model's lights are, in centimetres, or 0 if that is not known.

    `lights` is how many lights LED Studio drives on it. A strip that is driven in sections (a Govee strip takes
    one color for each section, and the number of sections is chosen at setup) is as long as it is whatever that
    number: its distance is its length shared out among the sections, which is the distance from one LED to the
    next only when there is a section for every LED. Otherwise it is the entry's own distance between lights, or
    its length shared among its lights. A family that comes in several lengths ("length_varies") has no one
    length to share out, so nothing is worked out for it and the distance is asked for instead."""
    entry = find(make, model)
    if not entry:
        return 0
    try:
        length, own = float(entry.get("length_m") or 0), float(entry.get("spacing_cm") or 0)
    except (TypeError, ValueError, OverflowError):
        return 0
    if entry.get("length_varies") and not own:
        return 0
    if entry.get("driven") == "sections":
        return round(length * 100.0 / lights, 2) if length > 0 and lights > 1 else 0
    return round(own, 2) if own > 0 else (round(length * 100.0 / lights, 2) if length > 0 and lights > 1 else 0)


def usual_sections(make, model, most=255):
    """How many sections to set a model up with, or 0 if nothing is known: the number it is known to take. (Not
    "one for each LED": a light ignores a frame of a size it cannot do, and a very long one has knocked a real
    strip off the network.)"""
    entry = find(make, model) or {}
    try:
        return int(entry.get("sections") or 0)
    except (TypeError, ValueError):
        return 0


def fixed_sections(make, model):
    """How many sections a light takes when it was seen on a real one to take that number and ignore others
    ("accepts" lists what it took), or 0 if that is not known."""
    entry = find(make, model) or {}
    try:
        return int(entry.get("sections") or 0) if entry.get("accepts") else 0
    except (TypeError, ValueError):
        return 0


def tries(make, model, most=100):
    """Numbers of sections worth trying on a light, likeliest first: what it is known to take, then one for each
    of its LEDs ("ic") or an even share of them, then what its kind suggests (lights seen so far take twice or four
    times the segments the maker's app shows, or exactly that), then the numbers most lights take. Never more than
    `most`, or than the model was seen to take."""
    entry = find(make, model) or {}
    out = []
    ic = pixels(make, model)

    def add(n):
        try:
            n = int(n)
        except (TypeError, ValueError):
            return
        top = min(most, int(entry.get("sections_most") or most)) if n != entry.get("sections") else 255
        if ic > 1:
            top = min(top, ic)                      # never more colors than it has LEDs (or bulbs) to show them
        if 1 <= n <= top and n not in out:
            out.append(n)
    add(entry.get("sections"))
    for n in entry.get("accepts") or []:
        add(n)
    # A light whose every LED (or bulb) takes its own color: one section for each, if it can take that many in a
    # frame; else the numbers that share them out evenly, the most first (two to a section, then three...).
    if ic > 1:
        add(entry.get("lan_sections"))                 # what another project found it to take: worth trying first
        for share in range(1, ic + 1):
            if ic % share == 0 and (ic // share >= 8 or share == 1):
                add(ic // share)
    app = entry.get("app_segments")
    if isinstance(app, int) and app > 0:
        for n in (app * 2, app * 4, app):
            add(n)
    for n in (20, 10, 15, 12, 40, 30):
        add(n)
    return out[:8]


def pixels(make, model):
    """How many points the maker's app colors one by one ("ic"): the LEDs or bulbs of a net, string or curtain,
    or 0 if that is not known. LED Studio draws that many."""
    entry = find(make, model) or {}
    try:
        n = int(entry.get("ic") or 0)
    except (TypeError, ValueError):
        return 0
    return n if 1 <= n <= 5000 else 0


def layout(make, model):
    """Where the lights of a light with a shape of its own sit ({"shape": "dome", "grid", "cone" or "icicle", ...}),
    or None for a light that is laid out as a string."""
    found = (find(make, model) or {}).get("layout")
    return found if isinstance(found, dict) and found.get("shape") in ("dome", "grid", "cone", "icicle") else None


def fact(make, model, key, default=None):
    """One thing the database says about a model, or the default."""
    entry = find(make, model) or {}
    return entry.get(key, default)


def knows_spacing(make, model):
    """Is there enough about this model to work its spacing out once the number of lights is known?"""
    entry = find(make, model) or {}
    return bool(entry.get("spacing_cm") or (entry.get("length_m") and not entry.get("length_varies")))
