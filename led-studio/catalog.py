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
    """How many sections to offer for a model at setup, or 0 if nothing is known: the number it is known to take,
    or else one for each of its LEDs, as far as one message to the light can carry. However many are chosen, the
    lights stay where they are along the strip; more only means finer steps of color."""
    entry = find(make, model) or {}
    try:
        sure, leds = int(entry.get("sections") or 0), int(entry.get("leds") or 0)
    except (TypeError, ValueError):
        return 0
    return sure or (min(leds, most) if entry.get("driven") == "sections" else 0)


def fixed_sections(make, model):
    """How many sections a light takes when it takes that number and ignores a frame of any other (found on a real
    one), or 0 if that is not known."""
    entry = find(make, model) or {}
    try:
        return int(entry.get("sections") or 0) if entry.get("driven") == "sections" else 0
    except (TypeError, ValueError):
        return 0


def knows_spacing(make, model):
    """Is there enough about this model to work its spacing out once the number of lights is known?"""
    entry = find(make, model) or {}
    return bool(entry.get("spacing_cm") or (entry.get("length_m") and not entry.get("length_varies")))
