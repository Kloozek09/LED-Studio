"""TEST MODE: pretend Govee lights, to try the Setup Wizard with any model. TEMPORARY.

*** This whole file is temporary. It is to be removed when the owner says so, together with everything else that
*** belongs to it: the --test lines in server.py, the "api/setup/govee/pretend" route and the `testmode` lines in
*** engine.py, the "pretend light" panels in studio/js/setup.js (goveeTestPanel, and the one in goveeOrder), and
*** the test-mode-data/ line in .gitignore.

Started with `python server.py --test` (or LED_STUDIO_TEST=1), the server keeps its files apart, in
test-mode-data/ beside server.py (unless --data, --config and --layout say otherwise), and never talks to a real
Govee light: govee.py's network calls are replaced here. The Setup Wizard's Govee search then finds only the
pretend lights added in it, one of any model in the model info database, each at an address of this machine
itself (127.0.0.50 on), so that even the frames LED Studio plays to them go nowhere. Twinkly and Hue lights are not
pretended: they are not to be set up in test mode.

A pretend light remembers what the wizard's stepping tells it to show (a frame of colors, or sections colored the
Govee app's way), and, if it is a light with a shape of its own, has its LEDs wired in an order that it keeps to
itself: one of the usual orders, or an odd one that is none of them. That is for trying "Find the order on the
light", which shows what the pretend light is showing in place of someone looking at a real one.
"""
import base64
import json
import os
import random
import threading

import catalog
import wiring

ACTIVE = False
FIRST = 50                                  # pretend lights live at 127.0.0.50, .51, ...
_lock = threading.Lock()
_lights = {}                                # address -> model
_odd = set()                                # addresses of the ones wired in no usual order
_shown = {}                                 # address -> the color of each LED along its wire, as last told
_path = None
SECTIONS = 15                               # how many sections a pretend light has for the Govee app's way of coloring


def _leds(sku):
    return catalog.pixels("govee", sku) or catalog.usual_sections("govee", sku) or 20


def _wired(ip):
    """The spot of each LED along a pretend light's wire (wiring.py): its secret. None for a light with no shape."""
    sku = _lights[ip]
    form = catalog.layout("govee", sku)
    if not form:
        return None
    luck = random.Random("%s %s" % (ip, sku))
    order = luck.choice(wiring.usual(form))["wiring"]
    if ip in _odd:                                          # its strands (or drops) in no order anyone would guess
        size = max(1, int(form["rows"] if form["shape"] == "grid" else form["per_strand"]))
        blocks = [order[i:i + size] for i in range(0, len(order), size)]
        luck.shuffle(blocks)
        order = [s for b in blocks for s in b]
    return order


def wired(ip):
    """A pretend light's secret wiring (None if it has no shape of its own, or is no pretend light)."""
    with _lock:
        return _wired(ip) if ip in _lights else None


def _told(ip, name, data=None):
    """What stands in for govee.command: a pretend light takes in the colors it is sent; nothing leaves this machine."""
    with _lock:
        sku = _lights.get(ip)
        if not sku:
            return None
        total = _leds(sku)
        now = _shown.get(ip)
        if now is None or len(now) != total:
            now = [(0, 0, 0)] * total
        if name == "razer":
            try:
                raw = base64.b64decode(str((data or {}).get("pt") or ""))
            except ValueError:
                raw = b""
            if len(raw) > 6 and raw[0] == 0xBB and raw[3] == 0xB0:      # a frame: each color to an even run of LEDs
                count = min(raw[5], (len(raw) - 7) // 3)
                colors = [tuple(raw[6 + 3 * i:9 + 3 * i]) for i in range(count)]
                if count >= total:
                    now = colors[:total]
                elif count:
                    now = list(now)
                    for k, (first, past) in enumerate(wiring.runs(total, count)):
                        now[first:past] = [colors[k]] * (past - first)
        elif name == "ptReal":                                          # sections colored the Govee app's way
            import govee
            parts = min(total, SECTIONS)
            spans = wiring.runs(total, parts)
            now = list(now)
            for rgb, where in govee.app_read(data):
                for i in where:
                    if 0 <= i < parts:
                        now[spans[i][0]:spans[i][1]] = [tuple(rgb)] * (spans[i][1] - spans[i][0])
        _shown[ip] = now
    return None


def showing(ip):
    """Which spots of a pretend light are lit brightly now, for the wizard to draw in place of the real light."""
    with _lock:
        if ip not in _lights:
            raise ValueError("No pretend light at that address.")
        total = _leds(_lights[ip])
        now = _shown.get(ip) or [(0, 0, 0)] * total
        order = _wired(ip) or list(range(total))
        return {"lit": sorted(order[j] for j, c in enumerate(now[:total]) if max(c) >= 128), "leds": total,
                "sections": min(total, SECTIONS), "odd": ip in _odd}


def start(data):
    """Turns test mode on: Govee's network calls are replaced, and the pretend lights kept in `data` come back."""
    global ACTIVE, _path
    import govee
    _path = os.path.join(data, "test-lights.json")
    try:
        with open(_path, encoding="utf-8") as f:
            kept = json.load(f)
        if isinstance(kept, dict):
            for ip, sku in kept.items():                    # (a "!" after the model: wired in no usual order)
                if str(ip).startswith("127.0.0."):
                    _lights[str(ip)] = str(sku).rstrip("!")
                    if str(sku).endswith("!"):
                        _odd.add(str(ip))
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
    govee.command = _told                   # (sends nothing: a pretend light only remembers what it was told)
    govee.live = nothing
    govee.live_state = lambda ip, seconds=1.2: True if ip in _lights else None
    ACTIVE = True


def _keep():
    try:
        with open(_path + ".tmp", "w", encoding="utf-8") as f:
            json.dump({ip: sku + ("!" if ip in _odd else "") for ip, sku in _lights.items()}, f, indent=1)
        os.replace(_path + ".tmp", _path)
    except OSError:
        pass


def add(sku, odd=False):
    """A pretend light of a model in the database, at the next free address. Its address. odd: its LEDs wired in
    no usual order (only tells for a light with a shape of its own)."""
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
        if odd:
            _odd.add(ip)
        _keep()
    return ip


def clear():
    with _lock:
        _lights.clear()
        _odd.clear()
        _shown.clear()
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
        lights = [{"ip": ip, "sku": sku, "odd": ip in _odd} for ip, sku in sorted(_lights.items(), key=lambda x: int(x[0].rsplit(".", 1)[1]))]
    return {"lights": lights, "models": models()}
