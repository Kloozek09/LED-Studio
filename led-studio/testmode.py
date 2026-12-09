"""TEST MODE: pretend Govee lights, to try the Setup Wizard with any model. TEMPORARY.

*** This whole file is temporary. It is to be removed when the owner says so, together with everything else that
*** belongs to it: the --test lines in server.py, the "api/setup/govee/pretend" route and the `testmode` lines in
*** engine.py, the "pretend light" panel in studio/js/setup.js, and the test-mode-data/ line in .gitignore.

Started with `python server.py --test` (or LED_STUDIO_TEST=1), the server keeps its files apart, in
test-mode-data/ beside server.py (unless --data, --config and --layout say otherwise), and never talks to a real
Govee light: govee.py's network calls are replaced here. The Setup Wizard's Govee search then finds only the
pretend lights added in it, one of any model in the model info database, each at an address of this machine
itself (127.0.0.50 on), so that even the frames LED Studio plays to them go nowhere. Twinkly and Hue lights are not
pretended: they are not to be set up in test mode.
"""
import json
import os
import threading

import catalog

ACTIVE = False
FIRST = 50                                  # pretend lights live at 127.0.0.50, .51, ...
_lock = threading.Lock()
_lights = {}                                # address -> model
_path = None


def start(data):
    """Turns test mode on: Govee's network calls are replaced, and the pretend lights kept in `data` come back."""
    global ACTIVE, _path
    import govee
    _path = os.path.join(data, "test-lights.json")
    try:
        with open(_path, encoding="utf-8") as f:
            kept = json.load(f)
        if isinstance(kept, dict):
            _lights.update({str(ip): str(sku) for ip, sku in kept.items() if str(ip).startswith("127.0.0.")})
    except (OSError, ValueError):
        pass

    def search(seconds=3.0, also=()):
        with _lock:
            return {ip: {"sku": sku, "id": "", "hard": "", "soft": ""} for ip, sku in _lights.items()}

    def how_set(ip, seconds=1.5):
        return {"on": True, "brightness": 100, "color": (0, 0, 0)} if ip in _lights else None

    def nothing(*args, **kwargs):
        return None

    govee.search = search
    govee.how_set = how_set
    govee.command = nothing                 # (sends nothing: not even to a pretend light)
    govee.live = nothing
    govee.live_state = lambda ip, seconds=1.2: True if ip in _lights else None
    ACTIVE = True


def _keep():
    try:
        with open(_path + ".tmp", "w", encoding="utf-8") as f:
            json.dump(_lights, f, indent=1)
        os.replace(_path + ".tmp", _path)
    except OSError:
        pass


def add(sku):
    """A pretend light of a model in the database, at the next free address. Its address."""
    sku = str(sku or "").strip().upper()
    if not catalog.find("govee", sku):
        raise ValueError("No Govee model %s in the model info database." % sku)
    with _lock:
        n = FIRST
        while "127.0.0.%d" % n in _lights:
            n += 1
        if n > 250:
            raise ValueError("That is as many pretend lights as there can be. Clear them first.")
        ip = "127.0.0.%d" % n
        _lights[ip] = sku
        _keep()
    return ip


def clear():
    with _lock:
        _lights.clear()
        _keep()


def models():
    """Every Govee model in the database, for the wizard's list: [{"sku", "name", "known"}]. `known`: drawn LED by
    LED (or bulb by bulb), in a shape of its own or along a line, from what the database knows."""
    out = []
    for m in catalog.load()["models"]:
        if m.get("make") != "govee" or not m.get("model"):
            continue
        sku = m["model"]
        out.append({"sku": sku, "name": str(m.get("name") or ""), "known": bool(catalog.pixels("govee", sku)),
                    "shape": (catalog.layout("govee", sku) or {}).get("shape", "")})
    return sorted(out, key=lambda m: (not m["known"], m["sku"]))


def state():
    """What the Setup Wizard is told while test mode is on."""
    with _lock:
        lights = [{"ip": ip, "sku": sku} for ip, sku in sorted(_lights.items(), key=lambda x: int(x[0].rsplit(".", 1)[1]))]
    return {"lights": lights, "models": models()}
