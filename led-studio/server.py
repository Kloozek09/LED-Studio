#!/usr/bin/env python3
"""LED Studio and its mobile view: one small server for Twinkly lights.

Runs on any machine on the home network (Python 3, no extra packages). It serves two separate pages:
  * http://<this machine's address>:<port>/          the mobile view: phones open it and tap a design.
  * http://<this machine's address>:<port>/studio/   LED Studio: the 3D simulator and effect editor, for a PC browser.

The lights are organised into scenes. A scene is one group of lights with a name ("Christmas tree", "Window"),
and has its own designs, playlist, timers and settings. Each scene is run by its own copy of engine.py; this file
keeps the list of scenes, looks after the optional PIN, and passes every request on to the engine for the scene
that phone or browser has chosen (remembered in a cookie: led_scene for the mobile view, led_studio_scene for
LED Studio). All the talking to the lights is in engine.py; see the notes at the top of that file.

Options (each can also be given as an environment variable). The three paths are for the first scene; scenes
added later keep their files in <data>/scenes/<id>/.
  --config <file>   the first scene's controllers, and the port   LED_STUDIO_CONFIG    default: config.json beside this file
  --data <folder>   library, previews, settings, the scene list   LED_STUDIO_DATA      default: the folder this file is in
  --layout <file>   the first scene's 3D mapping                  LED_STUDIO_LAYOUT    default: layout.json beside this file
  --secure-port <n> secure (https) port for the mobile view,      LED_STUDIO_SECURE_PORT  default: 8443, or the next one free
                    for its camera; 0 for none
  --hosts <names>   other names this server may be opened by,     LED_STUDIO_HOSTS     default: none (see HOME_ENDINGS)
                    with commas between: your own domain, a VPN's name
  --port <number>   port to listen on, for both pages             LED_STUDIO_PORT      default: as set on LED Studio's Advanced
                                                                                       page, else the port in the config, else 8080
  --clear-pin       forget the PINs (the mobile view's and Preset Protection's), then stop. A running server notices at once.
  --reset-ports     forget the ports chosen on the Advanced page, then stop. Restart the server for it to take effect.

Only as an environment variable: LED_STUDIO_FIND_IN, a home network such as 192.168.1.0/24. The Setup Wizard's search
then also asks each address in it, for a container whose own network keeps the usual broadcast in.
"""
import hashlib
import hmac
import http.client
import ipaddress
import importlib.util
import json
import logbook
import os
import platform
import re
import secrets
import socket
import sys
import signal
import threading
import time
import traceback
import urllib.parse
from contextlib import ExitStack
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))


def option(name, default):
    """A setting from the command line (--name value), else the environment (LED_STUDIO_NAME), else the default."""
    args = sys.argv[1:]
    if "--" + name in args[:-1]:
        return args[args.index("--" + name) + 1]
    return os.environ.get("LED_STUDIO_" + name.upper(), default)


MAIN_CONFIG = option("config", os.path.join(HERE, "config.json"))
MAIN_LAYOUT = option("layout", os.path.join(HERE, "layout.json"))
MAIN_DATA = option("data", HERE)
REGISTRY = os.path.join(MAIN_DATA, "scenes.json")             # the scenes: their ids and names, in order
NO_WINDOW = sys.stdout is None or sys.stderr is None
if NO_WINDOW:
    # Started without a window (pythonw.exe on Windows, or by the Windows service): there is nothing to print to,
    # and writing to nothing would stop every request. What would have been printed goes to the log instead.
    _nowhere = open(os.devnull, "w")
    sys.stdout = sys.stdout or _nowhere
    sys.stderr = sys.stderr or _nowhere
SETTINGS = os.path.join(MAIN_DATA, "server-settings.json")    # the PIN and the devices that have entered it
HUE_KEYS = os.path.join(MAIN_DATA, "hue-bridges.json")        # the keys Hue bridges have given this server
BUILDER = os.path.join(MAIN_DATA, "scene-builder.json")       # where each scene stands in the Scene Builder
CATEGORIES = os.path.join(MAIN_DATA, "categories.json")       # the categories effects are sorted into
CATEGORY_DEFAULTS = os.path.join(HERE, "studio", "categories-default.json")   # what a new install starts with
LOCK = threading.RLock()
SETUP_LOCK = threading.RLock()     # choose the owning scene and save as one operation, including address changes
EFFECTS_LOCK = threading.RLock()   # all scenes use the same script folder and deletion list
SCENES = []                 # [{"id", "name", "engine"}]: "engine" is that scene's own copy of engine.py
SCENE_ID = re.compile(r"^[a-z0-9]{1,16}$")
SYNC = {}                   # scene id -> its sync group (1, 2, 3...). Scenes with the same number play in step.
SYNCED_ACTIONS = ("/api/play", "/api/power", "/api/brightness", "/api/speed", "/api/playlist", "/api/transition", "/api/sleep")
SYNC_ORDER = threading.Lock()      # order requests before their background work, never across I/O


class RecoveryError(OSError):
    """Do not create an empty replacement for an installation we could not read."""

    def __init__(self, path):
        super().__init__("Could not read %s. Check permissions or restore it from a backup." % os.path.basename(path))


def installed_data(path):
    """Only a missing file permits first-run defaults or migration from a previous format."""
    try:
        with open(path, encoding="utf-8-sig") as f:
            data = json.load(f)
    except FileNotFoundError:
        return None
    except (OSError, ValueError, RecursionError):
        raise RecoveryError(path) from None
    if not isinstance(data, dict):
        raise RecoveryError(path)
    return data


def read_json(path):
    try:
        with open(path, encoding="utf-8-sig") as f:     # -sig: a file saved by a Windows editor may start with a mark
            return json.load(f)
    except (OSError, ValueError):
        return None


def read_dict(path):
    """A settings file's contents, or {} if it is missing, damaged or not the kind of thing it should be."""
    value = read_json(path)
    return value if isinstance(value, dict) else {}


def write_json(path, value):
    """Writes a fresh file and swaps it in, so it is never seen half-written. On Windows the swap fails while
    another request has the old file open to read, so it is tried a few times."""
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(value, f, indent=2)
    for attempt in range(6):
        try:
            os.replace(path + ".tmp", path)
            return
        except PermissionError:
            if attempt == 5:
                raise
            time.sleep(0.03)


# ---------- scenes ----------

def scene_files(sid):
    """Where a scene keeps its controllers file, its 3D mapping and its data. The first scene ("main") uses the
    server's own folder, as it did before there were scenes; the others each get a folder of their own."""
    if sid == "main":
        return MAIN_CONFIG, MAIN_LAYOUT, MAIN_DATA
    home = os.path.join(MAIN_DATA, "scenes", sid)
    os.makedirs(home, exist_ok=True)
    return os.path.join(home, "config.json"), os.path.join(home, "layout.json"), home


def hue_keys(ip):
    """The keys the Hue bridge at this address gave when it let this server in, or None. They are kept for the
    whole server, apart from the scenes, and are never sent to a page, written to the log or put in a backup."""
    kept = read_dict(HUE_KEYS).get(ip)
    return kept if isinstance(kept, dict) and kept.get("key") and kept.get("client_key") else None


def hue_keep(ip, keys):
    with LOCK:
        kept = read_dict(HUE_KEYS)
        kept[ip] = {"key": str(keys["key"]), "client_key": str(keys["client_key"]), "since": time.strftime("%Y-%m-%d %H:%M:%S")}
        write_json(HUE_KEYS, kept)


def used_by(ip, apart_from):
    """The name of another scene that already uses the lights at this address, or None."""
    for scene in SCENES:
        if scene["id"] != apart_from and any(c.ip == ip for c in scene["engine"].CONTROLLERS):
            return scene["name"]
    return None


def load_engine(scene, start=True):
    """Gives a scene its own copy of engine.py and starts it."""
    config, layout, data = scene_files(scene["id"])
    spec = importlib.util.spec_from_file_location("engine_" + scene["id"], os.path.join(HERE, "engine.py"))
    engine = importlib.util.module_from_spec(spec)
    scene["syncMark"] = secrets.token_hex(8)
    engine.SCENE = {"id": scene["id"], "config": config, "layout": layout, "data": data, "alive": True,
                    "version": VERSION_SHOWN,
                    "name": lambda: scene["name"],
                    "scenes": lambda: [{"id": s["id"], "name": s["name"], "synced": in_sync(s), "group": group_of(s),
                                        "syncMark": s["syncMark"],
                                        "devices": len(s["engine"].CONTROLLERS), "away": sum(1 for c in s["engine"].CONTROLLERS if c.down)} for s in SCENES],
                    "sync_matches": lambda expected: sync_matches(scene, expected),
                    "used_by": lambda ip: used_by(ip, scene["id"]), "setup_lock": SETUP_LOCK,
                    "synced": lambda: in_sync(scene),
                    "categories": categories,
                    "effects_lock": EFFECTS_LOCK,
                    "engines": lambda: [s["engine"] for s in list(SCENES) if "engine" in s],
                    "playlist": playlist_named,
                    "playlists": playlists_shown,
                    "schedule_mark": lambda entries: schedule_mark(scene, entries),
                    "log": log,
                    "hue_keys": hue_keys,
                    "scene_mark": scene_mark,
                    "room_fps": room_fps,
                    "in_room": lambda: in_room(scene["id"]),
                    "hue_keep": hue_keep,
                    "mirror": lambda path, body: mirror(scene, path, body),
                    "sleep": lambda **args: sleep_timer(scene, **args),
                    "timer_mirror": lambda: timer_mirror(scene)}
    spec.loader.exec_module(engine)
    scene["engine"] = engine
    log('Scene "%s" (%s) loaded: %s' % (scene["name"], scene["id"], "; ".join(
        "%s at %s, %s, %d lights%s" % (c.name, c.ip, c.kind, c.leds, (" (%s)" % c.sku) if getattr(c, "sku", "") else "") for c in engine.CONTROLLERS) or "no lights set up yet"))
    if start:
        engine.start()


def save_scenes(scenes=None, sync=None):
    rows = SCENES if scenes is None else scenes
    write_json(REGISTRY, {"scenes": [{"id": s["id"], "name": s["name"]} for s in rows],
                          "sync": SYNC if sync is None else sync})


def load_scenes():
    registry = installed_data(REGISTRY)
    if registry is None:
        # Before there were scenes there was one set of lights, in the server's own folder: that is the first scene.
        old = read_dict(os.path.join(MAIN_DATA, "remote-state.json"))
        title = old.get("title") if isinstance(old.get("title"), str) and old["title"].strip() else None
        wanted = [{"id": "main", "name": (title or "My lights").strip()[:40]}]
        saved = {}
    else:
        # A removed main scene still has files. Never run its timers as a fallback
        # for a damaged registry, or start only part of a saved sync group.
        listed = registry.get("scenes")
        if (not isinstance(listed, list) or not listed
                or any(not isinstance(s, dict) or not isinstance(s.get("id"), str)
                       or not SCENE_ID.fullmatch(s["id"]) for s in listed)
                or len({s["id"] for s in listed}) != len(listed)):
            raise RecoveryError(REGISTRY)
        wanted = [{"id": s["id"], "name": str(s.get("name") or "My lights")[:40]} for s in listed]
        saved = registry.get("sync", {})
        if isinstance(saved, list):                     # how it was kept when there was only one group
            saved = {i: 1 for i in saved if isinstance(i, str)}
        if not isinstance(saved, dict) or any(type(g) is not int or not 1 <= g <= 9 for g in saved.values()):
            raise RecoveryError(REGISTRY)
    added = []
    for scene in wanted:
        if not any(s["id"] == scene["id"] for s in SCENES):
            load_engine(scene, start=False)
            SCENES.append(scene)
            added.append(scene)
    SYNC.clear()
    SYNC.update({i: g for i, g in saved.items() if scene_named(i)})
    clocks = {}
    for scene in SCENES:
        group = group_of(scene)
        if group and scene["engine"].CONTROLLERS:
            stream = scene["engine"].STREAMER
            stream.clock = clocks.setdefault(group, stream.clock)
    KEPT["ready"] = True
    try:
        playlists()
    except RecoveryError as err:
        log(str(err))               # leave the cache empty so the next read can retry
    for scene in added:                # even a fast resume must see the entire group and its clock
        scene["engine"].start()


def save_setup(current, body):
    """Only a complete refresh or adding new devices may change an existing scene."""
    with SETUP_LOCK:
        if not current or scene_named(current["id"]) is not current:
            raise ValueError("The scene changed. Choose the lights again.")
        requested = body.get("controllers") if isinstance(body, dict) else None
        if (not isinstance(requested, list) or not requested or
                not all(isinstance(c, dict) and isinstance(c.get("ip"), str) for c in requested)):
            raise ValueError("That setup is not complete. Read the lights again.")
        ips = {c["ip"] for c in requested}
        owners = [s for s in SCENES if any(c.ip in ips for c in s["engine"].CONTROLLERS)]
        if len(owners) > 1:
            raise ValueError("These lights already belong to different scenes. Keep them separate or use Sync.")
        # Joining a scene preserves its own channel, spacing and section information.
        # The scene selected in a browser cookie may have entirely different devices.
        target = owners[0] if owners else current
        if target["engine"].setup_parts(body) is None:
            raise ValueError("That setup is not complete. Read the lights again.")
        if body.get("addTo") and (not owners or owners[0]["id"] != body["addTo"]):
            raise ValueError("The destination scene changed. Choose it again.")
        for s in SCENES:
            e = s["engine"]
            if e.STEPPING["ip"] in ips:
                raise ValueError("Finish testing the Govee light before saving.")
            for item in body["controllers"]:
                for c in e.CONTROLLERS:
                    if item.get("hardware") and e.hardware_key(c) == item["hardware"] and c.ip != item["ip"]:
                        raise ValueError("This controller is already set up at another address. Refresh its connection first.")
        name = str(body.get("name") or "").strip()[:40]
        new = not owners and bool(target["engine"].CONTROLLERS)
        if new:
            target = {"id": secrets.token_hex(4), "name": name or "My lights"}
            load_engine(target, start=False)
        engine = target["engine"]
        register = new or (name and target["name"] != name and not body.get("addTo"))

        def register_scene():
            proposed = SCENES + [target] if new else SCENES
            save_scenes([dict(s, name=name) if s is target and name else s for s in proposed])

        try:
            saved = engine.setup_save(body, register_scene if register else None)
        except engine.StudioError as err:
            raise ValueError(str(err)) from err
        with LOCK:
            if register:
                if name:
                    target["name"] = name
                if new:
                    SCENES.append(target)
            others = partners(target)
            if others and engine.STREAMER.clock is not others[0]["engine"].STREAMER.clock:
                engine.STREAMER.clock = others[0]["engine"].STREAMER.clock
                save_group_speed(target, target)
        if new:
            engine.start()
        return dict(saved, name=target["name"])


def scene_named(sid):
    return next((s for s in SCENES if s["id"] == sid), None)


def scene_list(current):
    out = []
    for s in SCENES:
        controllers = s["engine"].CONTROLLERS
        out.append({"id": s["id"], "name": s["name"], "leds": sum(c.leds for c in controllers),
                    "controllers": [c.name for c in controllers], "setup": bool(controllers), "synced": in_sync(s),
                    "group": group_of(s), "with": [o["name"] for o in partners(s)],
                    "away": sum(1 for c in controllers if c.down),          # how many of its devices are not answering
                    "playing": s["engine"].now_playing(),                   # what its feed is showing, for the Sync and Playlists pages
                    "maps": s["engine"].map_choices(),                      # the maps it can use, for the Devices page
                    "frameRates": s["engine"].frame_rates(),
                    "devices": [{"name": c.name, "ip": c.ip, "target": s["engine"].member_key(c), "leds": c.leds,
                                 "kind": "RGBW" if c.bytes_per_led == 4 else "RGB", "type": c.kind, "model": getattr(c, "sku", "") or "", "spacing": s["engine"].spacing_of(c), "per": s["engine"].leds_per_section(c), "shaped": s["engine"].has_shape(c), "online": not c.down}
                                for c in controllers]})
    return {"scenes": out, "current": current, "version": VERSION_SHOWN}


# ---------- the Scene Builder: where each scene's lights stand in the room ----------
# Only a picture for LED Studio: nothing here is sent to the lights or changes how an effect plays.

PLACE_LIMITS = {"x": (-50, 50), "y": (-50, 50), "z": (-50, 50), "rx": (-360, 360), "ry": (-360, 360), "rz": (-360, 360),
                "size": (0.05, 20), "tall": (0.02, 6)}
GRID_STEPS = (0.1, 0.25, 0.5, 1)


def tidy_place(value):
    """One scene's place (position, rotation in degrees, size), or None if it is not a full, sensible one."""
    if not isinstance(value, dict):
        return None
    out = {}
    for key, (low, high) in PLACE_LIMITS.items():
        n = value.get(key)
        if isinstance(n, bool) or not isinstance(n, (int, float)) or n != n or not low <= n <= high:
            return None
        out[key] = round(float(n), 4)
    return out


BEND_POINTS, BEND_REACH = 16, 500       # the same as MOST_POINTS and REACH in studio/js/builder.js


def tidy_bend(value):
    """The path a string of lights has been bent along in the Scene Builder: 2 to 16 points [across, up, deep] in
    the string's own space (metres from its middle), or None if it is not a sensible one."""
    if not isinstance(value, list) or not 2 <= len(value) <= BEND_POINTS:
        return None
    path = []
    for point in value:
        if not isinstance(point, list) or len(point) != 3:
            return None
        if any(isinstance(n, bool) or not isinstance(n, (int, float)) or n != n or not -BEND_REACH <= n <= BEND_REACH for n in point):
            return None
        path.append([round(float(n), 4) for n in point])
    return path


def builder_bends(source):
    """The bends kept in a dict (the arrangement, or one saved scene), for scenes that still exist."""
    bends = source.get("bends") if isinstance(source.get("bends"), dict) else {}
    out = {}
    for s in SCENES:
        path = tidy_bend(bends.get(s["id"]))
        if path:
            out[s["id"]] = path
    return out


def builder_data():
    """A new installation has no file. A failed read must not re-add removed devices."""
    try:
        with open(BUILDER, encoding="utf-8-sig") as f:
            saved = json.load(f)
    except FileNotFoundError:
        return {}
    except (OSError, ValueError):
        return None
    if (not isinstance(saved, dict) or not isinstance(saved.get("out", []), list)
            or not all(isinstance(sid, str) for sid in saved.get("out", []))
            or not isinstance(saved.get("objects", {}), dict) or not isinstance(saved.get("bends", {}), dict)):
        return None
    return saved


def in_room(sid):
    saved = builder_data()
    return saved is not None and sid not in saved.get("out", [])


def builder(saved=None):
    if saved is None:
        saved = builder_data() or {}
    places = saved.get("objects") if isinstance(saved.get("objects"), dict) else {}
    objects = {}
    for s in SCENES:
        place = tidy_place(places.get(s["id"]))
        if place:
            objects[s["id"]] = place
    # "out": scenes taken out of the built scene. They keep their place, but are not part of the picture or of an
    # effect made for the whole scene, until they are added back.
    left = saved.get("out") if isinstance(saved.get("out"), list) else []
    kept = builder_kept(saved)
    grid, current = saved.get("grid"), saved.get("current")
    current = current if isinstance(current, str) and current in kept else ""
    out = [s["id"] for s in SCENES if s["id"] in left]
    bends = builder_bends(saved)
    return {"objects": objects, "grid": grid if isinstance(grid, (int, float)) and not isinstance(grid, bool) and grid in GRID_STEPS else 0.5,
            "snap": saved.get("snap") is not False, "out": out, "bends": bends,
            "saved": sorted(kept, key=str.lower), "current": current,
            "unsaved": builder_unsaved(kept.get(current), objects, out, bends)}


def builder_unsaved(scene, objects, out, bends):
    """Does the arrangement in use hold anything that loading a kept scene would lose? Compared with the kept scene
    it was loaded from or kept as (`scene`); with none, anything arranged at all counts."""
    if scene is None:
        return bool(objects or out or bends)
    places = scene.get("objects") if isinstance(scene.get("objects"), dict) else {}
    for sid, value in places.items():
        if scene_named(sid) and tidy_place(value) is not None and objects.get(sid) != tidy_place(value):
            return True
    was_out = scene.get("out") if isinstance(scene.get("out"), list) else []
    return sorted(s for s in was_out if isinstance(s, str) and scene_named(s)) != sorted(out) or builder_bends(scene) != bends


# Saved scenes: the arrangement in the Scene Builder kept under a name, to bring back later (the lounge at
# Christmas, the garden in summer). Each is a copy of the places and of which sets are out; loading one makes
# it the arrangement in use. They live in the same file as the arrangement itself.
MOST_KEPT = 40


def builder_kept(saved):
    kept = saved.get("saved")
    return {k: v for k, v in kept.items() if isinstance(k, str) and isinstance(v, dict)} if isinstance(kept, dict) else {}


def builder_name(value):
    name = " ".join(value.split())[:40] if isinstance(value, str) else ""
    return name or None


def builder_action(body):
    """Keep the arrangement under a name, load a kept one, or forget one. None if the request is none of these;
    otherwise what is wrong with it, or "" when it was done."""
    asked = [k for k in ("keep", "load", "forget") if k in body]
    if not asked:
        return None
    name = builder_name(body[asked[0]])
    if len(asked) != 1 or not name:
        return "Give the scene a name."
    with LOCK:
        saved = read_dict(BUILDER)
        kept, now = builder_kept(saved), builder()
        if asked[0] == "keep":
            if name not in kept and len(kept) >= MOST_KEPT:
                return "That is as many scenes as can be kept. Delete one first."
            kept[name] = {"objects": now["objects"], "out": now["out"], "bends": now["bends"]}
            saved["current"] = name
        elif name not in kept:
            return "There is no saved scene of that name."
        elif asked[0] == "forget":
            del kept[name]
        else:
            # Sets of lights added since it was kept stay where they are; ones since removed are simply not there.
            places = kept[name].get("objects") if isinstance(kept[name].get("objects"), dict) else {}
            objects = dict(now["objects"])
            for sid, value in places.items():
                place = tidy_place(value)
                if place and scene_named(sid):
                    objects[sid] = place
            out = kept[name].get("out") if isinstance(kept[name].get("out"), list) else []
            saved["objects"], saved["out"], saved["current"] = objects, sorted(s for s in out if scene_named(s)), name
            saved["bends"] = builder_bends(kept[name])
        saved["saved"] = kept
        write_json(BUILDER, saved)
    return ""


def room_fps(saved=None):
    if saved is None:
        saved = builder_data() or {}
    rates = [s["engine"].render_fps() for s in SCENES if s["id"] not in saved.get("out", [])]
    return max((rate for rate in rates if rate), default=None)


def scene_mark():
    """A fingerprint of the whole scene: every scene's 3D map, and where the Scene Builder has each. A design drawn
    for the whole scene remembers it, so that LED Studio can tell when the design has to be drawn again."""
    mark = hashlib.sha1()
    for s in SCENES:
        mark.update(s["id"].encode("utf-8"))
        engine = s.get("engine")
        if engine:
            # Spacing and the order of equally sized devices also affect the room's geometry.
            mark.update(json.dumps([(engine.member_key(c), engine.spacing_of(c)) for c in engine.CONTROLLERS]).encode())
        try:
            with open(scene_files(s["id"])[1], "rb") as f:
                mark.update(f.read())
        except OSError:
            pass
    saved = builder_data()
    if saved is None:
        return ""
    built = builder(saved)
    rate = room_fps(built)
    if rate:
        mark.update(("live:%d" % rate).encode())
    mark.update(json.dumps([built["objects"], built["out"], built["bends"]], sort_keys=True).encode("utf-8"))
    return mark.hexdigest()[:16]


def room_snapshot(current):
    """The drawing and its revision must describe the same room, even during a remap."""
    before = scene_mark()
    data = builder_data()
    if not before or data is None:
        return None
    result = scene_list(current)
    saved = builder(data)
    layouts = {}
    for row in result["scenes"]:
        if row["setup"] and row["id"] not in saved["out"]:
            scene = scene_named(row["id"])
            layout = scene["engine"].layout_snapshot() if scene else None
            if not layout or layout["ledCount"] != row["leds"]:
                return None
            layouts[row["id"]] = layout
    if before != scene_mark():
        return None
    return dict(result, builder=saved, layouts=layouts, revision=before)


def save_builder(body):
    """Keeps what the Scene Builder sent: the places of the scenes it names (the others stay as they were, so two
    open pages do not undo each other's work). Says what is wrong with it, or nothing if it was kept."""
    if builder_data() is None:
        return "The saved scene could not be read. Check the file before saving."
    done = builder_action(body)
    if done is not None:
        return done or None
    places = body.get("objects")
    grid = body.get("grid")
    if (not isinstance(places, dict) or isinstance(grid, bool) or not isinstance(grid, (int, float)) or grid not in GRID_STEPS
            or not isinstance(body.get("snap"), bool)):
        return "Bad request."
    leaving = body.get("out", {})
    if not isinstance(leaving, dict) or not all(isinstance(v, bool) and scene_named(k) for k, v in leaving.items()):
        return "Bad request."
    bending = body.get("bends", {})
    if not isinstance(bending, dict) or not all(scene_named(k) and (v is None or tidy_bend(v)) for k, v in bending.items()):
        return "Bad request."
    with LOCK:
        built = builder()
        objects, out, bends = built["objects"], set(built["out"]), built["bends"]
        for sid, path in bending.items():
            if path is None:
                bends.pop(sid, None)                # straightened again
            else:
                bends[sid] = tidy_bend(path)
        for sid, value in places.items():
            place = tidy_place(value)
            if place is None or not scene_named(sid):
                return "Bad request."
            objects[sid] = place
        for sid, gone in leaving.items():
            (out.add if gone else out.discard)(sid)
        saved = read_dict(BUILDER)
        saved.update({"objects": objects, "grid": body["grid"], "snap": body["snap"], "out": sorted(out), "bends": bends})
        write_json(BUILDER, saved)
    return None


# ---------- sync: several scenes playing the same thing in step ----------
# Each scene still plays its own copy of a design (made for its own lights), but what is chosen on one is chosen
# on all, and each works out its place in the design from the clock, so they move together.

def group_of(scene):
    """The sync group this scene has been given: 1, 2, 3... or 0 for none."""
    return SYNC.get(scene["id"], 0)


def partners(scene):
    """The other scenes in the same sync group that have lights."""
    group = group_of(scene)
    return [s for s in SCENES if group and s is not scene and group_of(s) == group and s["engine"].CONTROLLERS]


def in_sync(scene):
    return bool(scene["engine"].CONTROLLERS and partners(scene))


def sync_matches(target, expected):
    """Check both ends of a phone save under SETUP_LOCK, including leave-and-rejoin."""
    if not isinstance(expected, dict):
        return False
    source = scene_named(expected.get("from"))
    return bool(source and source is not target and scene_named(target["id"]) is target
                and source["engine"].CONTROLLERS and target["engine"].CONTROLLERS
                and group_of(source) and group_of(source) == group_of(target) == expected.get("group")
                and source["syncMark"] == expected.get("source") and target["syncMark"] == expected.get("target"))


def sync_problem(scene, member, message):
    # A follower can answer after the initiating request. Keep the warning through the next few phone polls.
    problem = "%s: %s" % (member["name"], message)
    scene["engine"].SCENE["sync_problem"] = (time.monotonic() + 20, problem)
    log("Sync action skipped on " + problem)


def save_group_speed(scene, other):
    # Called with SETUP_LOCK held. Save before a member can leave the group.
    # Replaying slider changes on background threads could rewind a newer change.
    engine = other["engine"]
    try:
        engine.remember(speed=engine.STREAMER.speed)
    except OSError:
        sync_problem(scene, other, "Could not save this change.")


def reserve_action(scene, path, source=None, observe=False, stop=False):
    """Called under SYNC_ORDER. Recheck under the scene's ACTION after potentially slow lookups.
    Playback commands supersede one another. A brightness change must not cancel a pending play."""
    key = "playback" if path in ("/api/play", "/api/power", "/api/playlist") else path
    commands = scene.setdefault("commands", {})
    if not observe:
        commands[key] = object()
    ticket = commands.get(key)
    if stop:
        commands["off"] = ticket
    pending_off = commands.get("off")
    source_commands = source.setdefault("commands", {}) if source else None
    group = group_of(scene)
    lights = scene["engine"].CONTROLLERS

    def current(*, started=False):
        # A later selection can fail (deleted design, broken recording, empty list).
        # Only a successful start, still under ACTION, retires an earlier stop.
        if started:
            if pending_off is not None:
                with SYNC_ORDER:
                    if commands.get("off") is pending_off:
                        commands.pop("off")
            return
        # No registry lock here: the server can be waiting for this scene to stop.
        return (scene.get("commands") is commands and commands.get("off" if stop else key) is ticket
                and scene_named(scene["id"]) is scene and group_of(scene) == group
                and scene["engine"].CONTROLLERS is lights and scene["engine"].SCENE.get("alive")
                and (not source or (source.get("commands") is source_commands and group_of(source) == group
                                    and scene_named(source["id"]) is source and bool(source["engine"].CONTROLLERS))))
    return current


def timer_mirror(scene):
    # A timer may spend time looking up a playlist or checking the library. Observe
    # the existing order first, without cancelling a valid command for a missing item.
    with SYNC_ORDER:
        waiting = [reserve_action(scene, "/api/play", observe=True)]
        waiting += [reserve_action(s, "/api/play", scene, observe=True) for s in partners(scene)]
    return lambda path, body: mirror(scene, path, body, waiting)


def mirror(scene, path, body, waiting=None):
    """Repeats on the other scenes of this one's sync group what was just asked of this one."""
    if path not in SYNCED_ACTIONS or not scene["engine"].CONTROLLERS:
        return
    if path == "/api/speed":
        for other in partners(scene):
            save_group_speed(scene, other)
        return
    with SYNC_ORDER:
        if waiting and (len(waiting) != 1 + len(partners(scene)) or not all(check() for check in waiting)):
            return
        stop = path == "/api/power" and body.get("on") is False
        local = reserve_action(scene, path, stop=stop)
        followers = [(s, reserve_action(s, path, scene, stop=stop)) for s in partners(scene)]
        if path == "/api/sleep":
            # One write for the whole group, including cancellation. A later
            # sleep command on any member supersedes this one.
            return lambda: local() and all(check() for _, check in followers)
    if path == "/api/play" and "library" not in body and isinstance(body.get("id"), str):
        # Older pages didn't distinguish a design missing on a follower from a controller movie.
        engine = scene["engine"]
        if engine.DESIGN_ID.fullmatch(body["id"]):
            body = dict(body, library=os.path.isfile(os.path.join(engine.LIBRARY, body["id"] + ".bin")))

    def repeat(other, current):
        if not current():
            return
        try:
            problems = other["engine"].apply_action(path, body, current=current)
            if problems and current():
                sync_problem(scene, other, problems[0])
        except OSError:
            sync_problem(scene, other, "Could not save this change.")

    for other, current in followers:
        log('In sync: "%s" repeats %s %s from "%s"' % (other["name"], path, logbook.safe(body), scene["name"]), True)
        threading.Thread(target=repeat, args=(other, current), daemon=True).start()
    return local


def sleep_timer(scene, *, minutes=None, current=None, expired=None):
    """A mirrored sleep has one deadline. Only the first clock to claim it sends Off."""
    with SETUP_LOCK, LOCK, ExitStack() as locks:
        if (scene_named(scene["id"]) is not scene or not scene["engine"].SCENE["alive"]
                or (current and not current())):
            return
        engines = [scene["engine"]] + [s["engine"] for s in partners(scene)]
        changes = []
        claims = []
        if expired is None:
            deadline = time.time() + minutes * 60 if minutes else 0
            token = secrets.token_hex(8) if minutes else None
        else:
            deadline, token = 0, None
        for engine in engines:
            locks.enter_context(engine.MEMORY_LOCK)
            try:
                old = installed_data(engine.MEMORY) or {}
            except RecoveryError as err:
                if expired is None or engine is engines[0]:
                    raise
                log(str(err))
                continue
            if expired is not None:
                when, ident = expired
                # Before shared deadlines, each follower set its own clock a
                # fraction later. Only coalesce old timers in the same clock tick.
                due = old.get("sleep_at", 0)
                if engine is engines[0] and (due, old.get("sleep_id")) != expired:
                    return                      # cancelled or replaced since the poll
                if (old.get("sleep_id") != ident or not isinstance(due, (float, int))
                        or (due != when and (ident or abs(due - when) > 5))):
                    continue
                claims.append((engine, (due, ident)))
            changes.append((engine.MEMORY, old, dict(old, sleep_at=deadline, sleep_id=token)))
        consumed = expired is not None and any(e.SCENE.get("spent_sleep") == event for e, event in claims)
        try:
            write_changes(changes)
        except OSError:
            if expired is None:
                raise
            # A full disk must not keep the lights on. Retry persistence on
            # later clock ticks without sending a second Off in this process.
            for engine, event in claims:
                engine.SCENE["spent_sleep"] = event
            if not consumed:
                log("Could not clear the sleep timer on disk. Check disk space and permissions.")
        else:
            for engine in engines:
                engine.SCENE.pop("spent_sleep", None)
        if expired is not None and not consumed:
            return mirror(scene, "/api/power", {"on": False})


def set_sync(scene_id, group):
    """Puts a scene in a sync group (1 to 9), or in none (0). Scenes with the same number play in step; a scene
    that joins a group falls in with what the group is already playing."""
    with SETUP_LOCK, LOCK:
        scene = scene_named(scene_id)
        if not scene or not isinstance(group, int) or isinstance(group, bool) or not 0 <= group <= 9:
            return "Bad request."
        proposed = dict(SYNC)
        if group:
            proposed[scene_id] = group
        else:
            proposed.pop(scene_id, None)
        save_scenes(sync=proposed)
        with SYNC_ORDER:
            if group:
                SYNC[scene_id] = group
            else:
                SYNC.pop(scene_id, None)
            scene["commands"] = {}   # leaving and then rejoining also cancels earlier requests
            scene["syncMark"] = secrets.token_hex(8)
            others = partners(scene)
            if others:
                transition = reserve_action(scene, "/api/transition", others[0])
                playback = reserve_action(scene, "/api/play", others[0])
        stream = scene["engine"].STREAMER
        if not others or not scene["engine"].CONTROLLERS:
            stream.leave_group()
            return None
        lead, follow = others[0]["engine"], scene["engine"].apply_action
        stream.clock = lead.STREAMER.clock
        save_group_speed(scene, scene)
        steps = [("/api/transition", {"type": lead.STREAMER.transition}, transition)]
        playing = lead.STREAMER.current if lead.STREAMER.alive() else None
        if playing and lead.STREAMER.playlist:
            which = lead.saved_playlist()["list"]
            named = playlist_named(which) if which else None
            if named:
                if list(dict.fromkeys(named["ids"])) != lead.STREAMER.playlist:
                    # A solo player could have omitted unavailable effects before this group formed.
                    replay(lambda uid: uid == which, [others[0]])
                steps.append(("/api/playlist", {"list": which, "on": True}, playback))
            else:
                steps.append(("/api/playlist", {"ids": list(lead.STREAMER.playlist), "seconds": int(lead.STREAMER.seconds), "on": True}, playback))
        elif playing and lead.DESIGN_ID.match(playing):
            steps.append(("/api/play", {"id": playing, "library": True}, playback))

        def fall_in():
            for path, body, current in steps:
                if not current():
                    continue
                try:
                    problems = follow(path, body, current=current)
                except OSError:
                    problems = ["Could not save this change."]
                if problems and current():
                    sync_problem(scene, scene, problems[0])
        threading.Thread(target=fall_in, daemon=True).start()
    return None


def change_scenes(body):
    """Renames or removes a scene. A removed scene's files stay on disk; it just stops being used. When the last
    scene is removed an empty one takes its place, with no lights: that is how to start over."""
    with SETUP_LOCK, LOCK:
        if isinstance(body.get("rename"), str):
            scene, name = scene_named(body["rename"]), str(body.get("name") or "").strip()[:40]
            if not scene or not name:
                return "Give the scene a name."
            save_scenes([dict(s, name=name) if s is scene else s for s in SCENES])
            scene["name"] = name
        elif isinstance(body.get("remove"), str):
            scene = scene_named(body["remove"])
            if not scene:
                return "That scene is not there any more."
            remaining = [s for s in SCENES if s is not scene]
            if not remaining:
                if not scene["engine"].CONTROLLERS:
                    return "This scene has no lights yet, so there is nothing to remove."
                fresh = {"id": secrets.token_hex(4), "name": "My lights"}
                load_engine(fresh, start=False)
                remaining.append(fresh)
            save_scenes(remaining, {key: g for key, g in SYNC.items() if key != scene["id"]})
            replacing = len(SCENES) == 1
            scene["engine"].STREAMER.leave_group()
            SCENES[:] = remaining
            SYNC.pop(scene["id"], None)
            scene["engine"].stop()
            if replacing:
                fresh["engine"].start()
        else:
            return "Bad request."
    return None


# ---------- the log: what happened, for when something goes wrong ----------
# Kept in <data>/logs/led-studio.log: how the server started, every change asked of it, every answer that was a
# refusal or a failure (with the words the person was shown), each time a device stops or starts answering,
# errors the pages themselves ran into, and anything that would have been printed, tracebacks included. It stays
# small (three files of a megabyte). LED Studio's Advanced page hands it over as one "problem report" file, so
# someone who is stuck can send it to whoever is helping them.
# It never holds a PIN: a request is noted by its address, never by what was sent with it.

VERSION = "1.392"                # of LED Studio as a whole. windows/setup/Setup.cs carries the same number.
BETA = "BETA8"            # empty for a finished version
VERSION_SHOWN = VERSION + (" " + BETA if BETA else "")
LOG_DIR = os.path.join(os.path.abspath(MAIN_DATA), "logs")
LOG_FILE = os.path.join(LOG_DIR, "led-studio.log")
LOG_LIMIT = 1024 * 1024
LOG_LOCK = threading.Lock()
LOG = {"file": None, "size": 0, "detail": False, "started": time.time()}
PAGE_NOTES = {}                 # address -> (when its minute began, how many errors its pages have reported in it)


def one_line(text, limit=600):
    """Text that came from outside, made safe to put on one line of the log."""
    return re.sub(r"[\x00-\x1f\x7f]+", " ", str(text))[:limit].strip()


def log(text, detail=False, where=None):
    """Adds to the log: the time, where in the program the line was written from (file.function:line, and the
    thread if it is not the main one), then the words. detail=True is kept only while "Detailed logging" is on."""
    if LOG["file"] is None or (detail and not LOG["detail"]):
        return
    now = time.time()
    place, who = where or logbook.where(1), logbook.thread()
    lines = str(text).rstrip().split("\n")
    entry = "%s.%03d [%s%s] %s%s\n" % (time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(now)), int(now * 1000) % 1000, place, " " + who if who else "",
                                    lines[0], "".join("\n    " + more for more in lines[1:]))
    with LOG_LOCK:
        try:
            LOG["file"].write(entry)
            LOG["size"] += len(entry.encode("utf-8", "replace"))
            if LOG["size"] > LOG_LIMIT * (4 if LOG["detail"] else 1):      # full: it becomes .1, the old .1 becomes .2, the old .2 goes
                LOG["file"].close()
                for older, newer in ((".1.log", ".2.log"), (".log", ".1.log")):
                    if os.path.exists(LOG_FILE[:-4] + older):
                        os.replace(LOG_FILE[:-4] + older, LOG_FILE[:-4] + newer)
                LOG["file"], LOG["size"] = open(LOG_FILE, "a", buffering=1, encoding="utf-8", errors="replace"), 0
        except (OSError, ValueError):
            pass


class Printed:
    """Stands in for the console: what is printed still goes there, and into the log as well. This is how an
    error nothing else caught ends up in the log, since Python prints those."""

    def __init__(self, stream):
        self.stream, self.rest, self.lock = stream, "", threading.Lock()

    def write(self, text):
        try:
            self.stream.write(text)
        except Exception:
            pass
        with self.lock:
            *whole, self.rest = (self.rest + text).split("\n")
        for line in whole:
            if line.strip():
                log(line.rstrip(), where="printed")
        return len(text)

    def flush(self):
        try:
            self.stream.flush()
        except Exception:
            pass

    def __getattr__(self, name):
        return getattr(self.stream, name)


def open_log():
    """Starts the log, and from then on sends everything printed into it too."""
    try:
        os.makedirs(LOG_DIR, exist_ok=True)
        LOG["file"] = open(LOG_FILE, "a", buffering=1, encoding="utf-8", errors="replace")
        LOG["size"] = os.path.getsize(LOG_FILE)
    except OSError:
        LOG["file"] = None                              # nowhere to write: carry on without one
        return
    set_detail(True)            # the full account is always written: a report then has what is needed without the problem having to happen twice
    sys.stdout, sys.stderr = Printed(sys.stdout), Printed(sys.stderr)
    log("---------- LED Studio %s starting ----------" % VERSION_SHOWN)
    log("System: %s; Python %s (%s); %s" % (platform.platform(), sys.version.split()[0], sys.executable, "started without a window" if NO_WINDOW else "started with somewhere to print"))
    log("Program folder: %s; data folder: %s; detailed logging %s" % (HERE, os.path.abspath(MAIN_DATA), "on" if LOG["detail"] else "off"))
    log("Started as: %s; time zone %s; process %d" % (" ".join(logbook.safe_path(a, 120) for a in sys.argv[1:]) or "(no options)", "/".join(time.tzname), os.getpid()))
    # An error in a thread of its own that nothing caught: into the log in full, with the thread it was in.
    def uncaught(kind, value, trace, thread=None):
        log("An error nothing dealt with%s:\n%s" % (" in thread %s" % thread.name if thread is not None else "", "".join(traceback.format_exception(kind, value, trace)).rstrip()),
            where="uncaught")
    sys.excepthook = uncaught
    if hasattr(threading, "excepthook"):
        threading.excepthook = lambda a: uncaught(a.exc_type, a.exc_value, a.exc_traceback, a.thread)
    # What goes to and from a Hue bridge or a Govee light is written down by those modules through these, in detail.
    for name in ("hue", "govee"):
        try:
            __import__(name).TRACE = (lambda label: lambda text: log(text, True, label))(name)
        except Exception:
            pass


def set_detail(on):
    """Switches "Detailed logging": the function-by-function account, and every message to and from the lights."""
    LOG["detail"] = logbook.STATE["detail"] = bool(on)


def note_page(handler, body, studio):
    """A page telling the server about an error it ran into. At most 20 a minute from one address."""
    ip, now = handler.client_address[0], time.time()
    with LOG_LOCK:
        if len(PAGE_NOTES) > 500:
            PAGE_NOTES.clear()
        began, count = PAGE_NOTES.get(ip, (now, 0))
        if now - began > 60:
            began, count = now, 0
        PAGE_NOTES[ip] = (began, count + 1)
    if count < 20:
        text = "Page %s in %s, on %s: %s%s%s | browser: %s" % (
            one_line(body.get("kind") or "error", 40), "LED Studio" if studio else "the Remote", ip, one_line(body.get("message") or "", 600),
            (" | at " + one_line(body["where"], 400)) if body.get("where") else "",
            (" | on its %s page" % one_line(body["page"], 40)) if body.get("page") else "", one_line(handler.headers.get("User-Agent") or "?", 160))
        if body.get("stack"):
            text += "\n" + "\n".join(one_line(line, 300) for line in str(body["stack"]).split("\n")[:12])
        if body.get("trail"):                           # what was pressed and asked for just before, oldest first
            text += "\nbefore that: " + one_line(body["trail"], 1500)
        log(text, where="page")


def tail(path, most):
    """The end of a text file: at most this many bytes of it, starting at a whole line."""
    try:
        with open(path, "rb") as f:
            f.seek(0, os.SEEK_END)
            size = f.tell()
            f.seek(max(0, size - most))
            text = f.read().decode("utf-8", "replace")
    except OSError:
        return ""
    return text if size <= most else text.split("\n", 1)[-1]


def report():
    """Everything someone helping would ask for, as one text file: this installation, its scenes and devices, and
    the log. No PINs are in it (only whether one is set)."""
    up = int(time.time() - LOG["started"])
    pin = pin_record()
    try:
        effects = len([n for n in os.listdir(os.path.join(HERE, "studio", "my-effects")) if n.endswith(".js")])
    except OSError:
        effects = 0
    lines = ["LED Studio problem report", "Made " + time.strftime("%Y-%m-%d %H:%M:%S"), "",
             "This file lists your lights and computers by name and by their addresses on your home network, and what",
             "the server has been doing. It holds no PINs and no passwords.", "",
             "== This installation ==",
             "LED Studio %s (%s)" % (VERSION_SHOWN, Front.server_version),
             "System: %s; Python %s" % (platform.platform(), sys.version.split()[0]),
             "Running for %d h %d min, %s" % (up // 3600, up % 3600 // 60, "started without a window" if NO_WINDOW else "started with somewhere to print"),
             "Program folder: %s" % HERE, "Data folder: %s" % os.path.abspath(MAIN_DATA),
             "Ports: the Remote on %s, LED Studio on %s%s" % (PORTS["remote"], PORTS["studio"], " (fixed with --port)" if FIXED_PORT is not None else ""),
             "Secure port (https, for the camera): %s" % (SECURE["port"] or "none: " + (SECURE["why"] or "not opened")),
             "PIN: %s; Preset Protection: %s; detailed logging: %s" % (
                 ("on, also for LED Studio" if pin.get("studio") else "on, for the Remote") if pin else "off",
                 "on" if protect_record() else "off", "on" if LOG["detail"] else "off"),
             "Effects in my-effects: %d; categories: %s" % (effects, ", ".join(categories()["categories"]) or "none"),
             "Hue bridges this server has been let in to: %s" % (", ".join(sorted(read_dict(HUE_KEYS))) or "none"),
             "", "== Scenes =="]
    for s in list(SCENES):
        try:
            lines += s["engine"].report() + ["sync group: %s" % (group_of(s) or "none"), ""]
        except Exception as e:
            lines += ['"%s" (%s): could not be described (%s: %s)' % (s["name"], s["id"], e.__class__.__name__, e), ""]
    for title, part in (("Server settings", report_settings), ("The Scene Builder", report_builder), ("This computer", report_machine),
                        ("Files in the data folder", report_files)):
        try:
            lines += ["== %s ==" % title] + part() + [""]
        except Exception as e:
            lines += ["== %s ==" % title, "could not be described (%s: %s)" % (e.__class__.__name__, e), ""]
    setup = tail(os.path.join(LOG_DIR, "setup.log"), 60000)
    if setup:
        lines += ["== The Windows setup program (logs/setup.log) ==", setup.rstrip(), ""]
    lines += ["== The log, oldest first ==",
              "Each line: the time, [where in the program it was written from, and the thread if not the main one], then what happened.",
              "With Detailed logging on there is also: every request (and how long it took), each function as it starts (->) and",
              "ends (<-), and every message to and from the lights."]
    room = 1500000
    kept = []
    for name in (".log", ".1.log", ".2.log"):           # newest file first, until there is enough
        part = tail(LOG_FILE[:-4] + name, room)
        if part:
            # Older versions included the current PIN on mobile settings changes.
            # A report can include rotated files created before this fix.
            kept.insert(0, re.sub(r"(?im)^.*?/api/mobile\b.*? with .*$", "[mobile settings omitted]", part.rstrip()))
            room -= len(part)
        if room <= 0:
            break
    return "\n".join(lines + (kept or ["(nothing has been written yet)"])) + "\n"


def report_settings():
    """What is kept for the whole server, with anything secret left out."""
    stored = settings()
    out = ["%s: %s" % (k, "(set)" if k in ("pin", "protect") and stored[k] else "%d devices remembered" % len(stored[k]) if k == "sessions" and isinstance(stored[k], dict)
                       else logbook.safe(stored[k], 200)) for k in sorted(stored)]
    registry = read_dict(REGISTRY)
    out.append("scenes: %s" % ", ".join('"%s" (%s)' % (s["name"], s["id"]) for s in SCENES))
    out.append("sync groups: %s" % (logbook.safe(registry.get("sync") or {}, 300)))
    kept = categories()
    out.append("categories: %s; effects sorted into them: %d" % (", ".join(kept["categories"]) or "none", len(kept["effects"])))
    out.append("playlists: %s" % ("; ".join("%s (%s, every %d s)" % (p["name"], ("follows " + p["category"]) if p["category"] else "%d effects" % len(p["effects"]), p["seconds"])
                                            for p in playlists()) or "none"))
    return out


def report_builder():
    built = builder()
    out = ["scene in use: %s%s; kept scenes: %s; grid %s, snap %s" % (built["current"] or "(not kept under a name)", ", with changes not kept" if built["unsaved"] else "",
                                                                     ", ".join(built["saved"]) or "none", built["grid"], "on" if built["snap"] else "off")]
    for s in SCENES:
        place, bend = built["objects"].get(s["id"]), built["bends"].get(s["id"])
        out.append('"%s" (%s): %s%s%s' % (s["name"], s["id"], logbook.safe(place, 300) if place else "where it starts (never moved)",
                                         "; bent, %d points" % len(bend) if bend else "", "; taken out of the scene" if s["id"] in built["out"] else ""))
    return out


def report_machine():
    out = ["Python: %s at %s" % (sys.version.replace("\n", " "), sys.executable)]
    clock = time.get_clock_info("perf_counter")
    out.append("Playback clock: %s, resolution %.3g ms" % (clock.implementation, clock.resolution * 1000))
    try:
        import ssl
        out.append("Secure connections: %s" % ssl.OPENSSL_VERSION)
    except ImportError:
        out.append("Secure connections: this Python has none (Hue bridges cannot be used)")
    try:
        probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        probe.connect(("10.255.255.255", 1))            # nothing is sent: this only asks which address would be used
        out.append("This computer's address on the home network: %s" % probe.getsockname()[0])
        probe.close()
    except OSError as e:
        out.append("This computer's address on the home network: not known (%s)" % e.__class__.__name__)
    try:
        import shutil
        free = shutil.disk_usage(os.path.abspath(MAIN_DATA)).free
        out.append("Free space where the data is kept: %.1f GB" % (free / 1e9))
    except OSError:
        pass
    out.append("Time here: %s, time zone %s" % (time.strftime("%Y-%m-%d %H:%M:%S"), "/".join(time.tzname)))
    try:
        import catalog
        data = catalog.load()
        out.append("Model info database: %d models, %d families" % (len(data["models"]), len(data["families"])))
    except Exception as e:
        out.append("Model info database: could not be read (%s)" % e.__class__.__name__)
    alive = sorted(t.name for t in threading.enumerate())
    out.append("Threads running: %d (%s)" % (len(alive), ", ".join(alive[:40]) + (", ..." if len(alive) > 40 else "")))
    return out


def report_files(most=260):
    """What is in the data folder, with sizes and when each was last changed (never what is inside)."""
    root, out = os.path.abspath(MAIN_DATA), []
    for folder, folders, files in os.walk(root):
        depth = os.path.relpath(folder, root).count(os.sep) + (0 if folder == root else 1)
        folders[:] = sorted(d for d in folders if depth < 3 and d not in ("__pycache__", "studio", "runtime", "node_modules", ".git"))
        shown = sorted(files)
        if os.path.basename(folder) in ("library", "previews", "layout-backups", "setup-backups") or folder == os.path.join(HERE, "studio"):
            size = 0
            for name in shown:
                try:
                    size += os.path.getsize(os.path.join(folder, name))
                except OSError:
                    pass
            out.append("%s%s: %d files, %.1f MB in all" % (os.path.relpath(folder, root), os.sep, len(shown), size / 1e6))
            continue
        for name in shown:
            if len(out) >= most:
                return out + ["... and more"]
            if name.endswith((".py", ".pyc", ".html", ".exe")) and folder == root:
                continue                                # the program itself, when it lives in the same folder
            try:
                info = os.stat(os.path.join(folder, name))
                out.append("%s: %d bytes, changed %s" % (os.path.relpath(os.path.join(folder, name), root), info.st_size, time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(info.st_mtime))))
            except OSError:
                pass
    return out or ["(nothing yet)"]


# ---------- categories: sorting effects into groups such as "Christmas" or "Halloween" ----------
# One list for the whole server: the same effects are in every scene.

RETIRED_CATEGORIES = ("Any time",)      # came with earlier versions; "All" and the rest cover it


def tidy_categories(value):
    """Makes what was read or sent into {"categories": [names], "effects": {effect name: [names]}}, or None."""
    try:
        names = []
        for n in value["categories"]:
            n = str(n).strip()[:24]
            if n and n.lower() not in [x.lower() for x in names]:
                names.append(n)
        effects = {}
        for effect, cats in value.get("effects", {}).items():
            kept = [c for c in names if c in cats]
            if kept and isinstance(effect, str) and len(effect) <= 60:
                effects[effect] = kept
        return {"categories": names[:30], "effects": effects}
    except (KeyError, TypeError, AttributeError):
        return None


def categories():
    """The categories as they are saved, or the suggested ones on a new install. Presets that came with a later
    version are put into their suggested category the first time they are seen, and only that once, so one that
    has since been taken out of a category stays out. A category that came with a later version is added the same
    way: once, so one that has since been deleted stays deleted."""
    raw, suggested = read_json(CATEGORIES), read_json(CATEGORY_DEFAULTS)
    saved = tidy_categories(raw)
    if saved is None:
        return tidy_categories(suggested) or {"categories": [], "effects": {}}
    later = offered(suggested)
    seen = offered(raw, "seeded")
    fresh = [name for name in later if name not in seen]
    later_cats, seen_cats = offered(suggested, "later_categories"), offered(raw, "seeded_categories")
    fresh_cats = [c for c in later_cats if c not in seen_cats]
    # A category LED Studio used to start with and no longer has is taken away once (its effects stay, under All).
    # Once only: someone who makes a category of that name afterwards keeps it.
    gone = offered(raw, "retired")
    leaving = [c for c in RETIRED_CATEGORIES if c not in gone and c in saved["categories"]]
    if leaving:
        saved = tidy_categories({"categories": [c for c in saved["categories"] if c not in leaving], "effects": saved["effects"]})
    if fresh or fresh_cats or leaving or any(c not in gone for c in RETIRED_CATEGORIES):
        for c in fresh_cats:
            if c.lower() not in [x.lower() for x in saved["categories"]] and len(saved["categories"]) < 30:
                saved["categories"].append(c)
        for name in fresh:
            wanted = suggested.get("effects", {}).get(name)
            if name not in saved["effects"] and isinstance(wanted, list):
                kept = [c for c in saved["categories"] if c in wanted]
                if kept:
                    saved["effects"][name] = kept
        with LOCK:
            write_json(CATEGORIES, dict(saved, seeded=sorted(set(seen) | set(later)), retired=sorted(set(gone) | set(RETIRED_CATEGORIES)),
                                        seeded_categories=sorted(set(seen_cats) | set(later_cats))))
    return saved


def offered(value, key="later"):
    """The names in a categories file's list of presets from later versions ("later" in the suggested file) or of
    those already put into the saved file ("seeded")."""
    names = value.get(key) if isinstance(value, dict) else None
    return [n for n in names if isinstance(n, str)] if isinstance(names, list) else []


def write_changes(changes):
    """Callers hold the settings locks until all related files are installed or restored."""
    written = []
    try:
        for path, old, new in changes:
            write_json(path, new)
            written.append((path, old))
    except OSError:
        for path, old in reversed(written):
            try:
                write_json(path, old)
            except OSError:
                log("A settings rollback failed for " + os.path.basename(path))
        raise


def category_page(value):
    revision = hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()
    return dict(value, revision=revision)


def save_categories(wanted, rename=None, revision=None):
    """Saves what the page sent, keeping the note of which later presets have already been offered."""
    with LOCK:
        current = categories()
        if revision is not None and revision != category_page(current)["revision"]:
            return "The categories changed. Check the latest list and try again."
        changes, updated = [], None
        if rename is not None:
            if not isinstance(rename, dict) or not KEPT["ready"]:
                return "Reload the categories and try again."
            old, new = rename.get("from"), rename.get("to")
            if (old not in current["categories"] or new in current["categories"]
                    or [new if c == old else c for c in current["categories"]] != wanted["categories"]):
                return "The categories changed. Reload and try again."
            kept = playlists()
            updated = [dict(p, category=new) if p["category"] == old else p for p in kept]
            if updated != kept:
                changes.append((PLAYLISTS, {"playlists": kept}, {"playlists": updated}))
        seen = set(offered(read_json(CATEGORIES), "seeded")) | set(offered(read_json(CATEGORY_DEFAULTS)))
        gone = set(offered(read_json(CATEGORIES), "retired")) | set(RETIRED_CATEGORIES)
        cats = set(offered(read_json(CATEGORIES), "seeded_categories")) | set(offered(read_json(CATEGORY_DEFAULTS), "later_categories"))
        changes.append((CATEGORIES, current, dict(wanted, seeded=sorted(seen), retired=sorted(gone), seeded_categories=sorted(cats))))
        write_changes(changes)
        if updated is not None:
            KEPT["lists"] = updated
    following = {p["id"] for p in playlists() if p["category"]}
    if following:
        replay(lambda playing: playing in following)


# ---------- playlists: named lists of effects that play in turn ----------
# One set for the whole server, as the categories are: any of them can be started on any scene or sync group. A
# playlist keeps names and their design IDs in order, or follows a category and holds whatever is in that
# category at the time. A scene is told which playlist to play by its id, and asks here what is in it.

PLAYLISTS = os.path.join(MAIN_DATA, "playlists.json")
LIST_ID = re.compile(r"^[a-z0-9]{6,16}$")
KEPT = {"lists": None, "ready": False}      # the playlists, once read; ready: every scene has been loaded


def design_id(name):
    return SCENES[0]["engine"].design_id(name)


def tidy_playlist(value, legacy=None):
    """One playlist as it is kept, or None if what was read or sent is not one."""
    try:
        name, which, seconds, category = str(value["name"]).strip()[:40], str(value["id"]), value.get("seconds", 300), value.get("category")
        effects, ids = value.get("effects", []), value.get("ids", [])
    except (KeyError, TypeError, AttributeError):
        return None
    if not name or not LIST_ID.match(which) or not isinstance(effects, list) or not isinstance(ids, list):
        return None
    # A phone copy has an independent ID. Keep the ID with its name through reordering and restarts.
    pairs = {}
    for i, label in enumerate(effects):
        if not isinstance(label, str) or not label.strip():
            continue
        label = label.strip()[:60]
        uid = ids[i] if i < len(ids) else (legacy or {}).get(label)
        if uid is not None and (not isinstance(uid, str) or not SCENES[0]["engine"].DESIGN_ID.fullmatch(uid)):
            return None
        pairs.setdefault(uid.upper() if uid else design_id(label), label)
        if len(pairs) >= 200:
            break
    return {"id": which, "name": name,
            "seconds": seconds if isinstance(seconds, int) and not isinstance(seconds, bool) and 10 <= seconds <= 86400 else 300,
            "category": category.strip()[:24] if isinstance(category, str) and category.strip() else None,
            "effects": list(pairs.values()), "ids": list(pairs)}


def first_playlists():
    """The playlists of an installation that had one unnamed playlist for each scene: each becomes a named one (the
    same list on two scenes becomes one playlist), and the scene and its timers go on using it under its new id."""
    made = []
    for scene in SCENES:
        engine = scene["engine"]
        memory = engine.recall()
        old = memory.get("playlist") if isinstance(memory.get("playlist"), dict) else {}
        names = {m["id"]: m.get("name") for m in engine.library_designs(include_stale=True)}
        ids = [i for i in old.get("ids", []) if isinstance(i, str) and isinstance(names.get(i), str)]
        effects = [names[i] for i in ids]
        if not effects:
            continue
        same = next((p for p in made if p["ids"] == ids), None)
        if same is None:
            same = tidy_playlist({"id": secrets.token_hex(4), "name": "My playlist" if not made else (scene["name"] + " playlist")[:40],
                                  "seconds": old.get("seconds", 300), "effects": effects, "ids": ids})
            made.append(same)
        timers = [dict(e, what="list:" + same["id"]) if isinstance(e, dict) and e.get("what") == "playlist" else e
                  for e in memory.get("schedule", []) if isinstance(memory.get("schedule"), list)]
        engine.remember(playlist=dict(old, list=same["id"]), schedule=timers)
    if made:
        log("Playlists: %d made from the playlists the scenes had (%s)" % (len(made), ", ".join(p["name"] for p in made)))
    return made


def playlists():
    with LOCK:
        if KEPT["lists"] is None:
            if not KEPT["ready"]:
                return []                               # asked while the scenes are still being loaded
            raw = installed_data(PLAYLISTS)
            if raw is not None:
                rows = raw.get("playlists")
                if not isinstance(rows, list) or len(rows) > 50:
                    raise RecoveryError(PLAYLISTS)
                legacy = {}
                if any(isinstance(row, dict) and "ids" not in row and row.get("effects") for row in rows):
                    # Recover older, name-only phone copies only when all scenes agree on one ID.
                    for scene in SCENES:
                        # Multi-controller recordings have not been bound to their
                        # devices yet. Use validated names and IDs only, never their frames.
                        for item in scene["engine"].library_designs(include_stale=True):
                            name, uid = item.get("name"), item.get("id")
                            if isinstance(name, str) and isinstance(uid, str) and scene["engine"].DESIGN_ID.fullmatch(uid):
                                if legacy.setdefault(name, uid) != uid:
                                    legacy[name] = None
                parsed = [tidy_playlist(v, legacy) for v in rows]
                if None in parsed:
                    raise RecoveryError(PLAYLISTS)
                KEPT["lists"] = parsed
            else:
                initial = first_playlists()
                write_json(PLAYLISTS, {"playlists": initial})
                KEPT["lists"] = initial
        return KEPT["lists"]


def playlist_effects(p):
    """The names of the effects a playlist plays, in order."""
    if p["category"]:
        kept = categories()["effects"]
        return sorted((n for n in kept if p["category"] in kept[n]), key=lambda n: n.lower())[:200]
    return p["effects"]


def playlist_ids(p, names):
    return [design_id(n) for n in names] if p["category"] else list(p["ids"])


def playlist_named(which):
    """What a scene needs to play a playlist: {"ids", "seconds"}, or None if there is none of that id."""
    p = next((p for p in playlists() if p["id"] == which), None)
    return {"ids": playlist_ids(p, playlist_effects(p)), "seconds": p["seconds"]} if p else None


def playlist_revision(playlist):
    return hashlib.sha256(json.dumps(playlist, sort_keys=True).encode()).hexdigest()[:20]


def playlists_shown():
    """The playlists for a page: each with the effects it plays now, by name and by id."""
    out = []
    for p in playlists():
        names = playlist_effects(p)
        out.append({"id": p["id"], "name": p["name"], "seconds": p["seconds"], "category": p["category"],
                    "effects": names, "ids": playlist_ids(p, names), "revision": playlist_revision(p)})
    return out


def play_targets():
    """Where something can be played: each sync group that has lights, then each scene that plays on its own.
    "keep" is the scene that holds a timer made for it (a timer on one scene of a group runs on the whole group)."""
    out = []
    for group in sorted({group_of(s) for s in SCENES if group_of(s)}):
        members = [s for s in SCENES if group_of(s) == group and s["engine"].CONTROLLERS]
        if members:
            out.append({"key": "g%d" % group, "group": group, "name": "Sync group %d" % group, "keep": members[0]["id"],
                        "scenes": [s["name"] for s in members], "playing": members[0]["engine"].now_playing()})
    for s in SCENES:
        if s["engine"].CONTROLLERS and not group_of(s):
            out.append({"key": "s" + s["id"], "scene": s["id"], "name": s["name"], "keep": s["id"], "scenes": [s["name"]], "playing": s["engine"].now_playing()})
    return out


def playlists_page():
    shown = playlists_shown()
    for playlist in shown:
        playlist["copies"] = [uid != design_id(n) for uid, n in zip(playlist["ids"], playlist["effects"])]
    return {"playlists": shown, "targets": play_targets(), "categories": categories()["categories"]}


def schedule_mark(scene, entries):
    return hashlib.sha256(json.dumps([group_of(scene), entries], sort_keys=True).encode()).hexdigest()[:20]


def schedule_page():
    """Every scene's timers in one list, for LED Studio's Schedule page: each says which scene keeps it."""
    timers, revisions = [], {}
    for s in SCENES:
        engine = s["engine"]
        if not engine.CONTROLLERS:
            continue
        entries = engine.saved_schedule()
        revisions[s["id"]] = schedule_mark(s, entries)
        for e in entries:
            named = e["what"] and e["what"] != "playlist" and not e["what"].startswith("list:")
            timers.append(dict(e, scene=s["id"], target=("g%d" % group_of(s)) if group_of(s) else "s" + s["id"],
                               effect=engine.design_name(e["what"]) if named else ""))
    return {"timers": timers, "revisions": revisions, "targets": play_targets(), "playlists": [{"id": p["id"], "name": p["name"]} for p in playlists()],
            "clock": time.strftime("%H:%M"), "day": time.localtime().tm_wday}


def save_schedule(body):
    """Check both ends of a move before changing either. Hold the same memory locks used by the phone."""
    changes = body.get("changes", [body])          # older pages sent one scene directly
    if not isinstance(changes, list) or not 1 <= len(changes) <= 2:
        return "Bad request."
    with LOCK, ExitStack() as locks:
        updates, seen = [], set()
        for change in changes:
            if not isinstance(change, dict):
                return "Bad request."
            scene = scene_named(change.get("scene"))
            if not scene or not scene["engine"].CONTROLLERS:
                return "That scene is not there any more."
            entries, engine = change.get("entries"), scene["engine"]
            if scene["id"] in seen or not isinstance(entries, list) or not all(isinstance(e, dict) for e in entries):
                return "Bad request."
            seen.add(scene["id"])
            if len(entries) > 20:
                return "One scene holds up to 20 events."
            locks.enter_context(engine.MEMORY_LOCK)
            old = read_json(engine.MEMORY)
            if not isinstance(old, dict):
                if os.path.exists(engine.MEMORY):
                    return "This scene's settings could not be read."
                old = {}
            if not isinstance(old.get("schedule", []), list):
                return "This scene's events could not be read."
            previous = engine.saved_schedule(old.get("schedule", []))
            if "changes" in body and change.get("revision") != schedule_mark(scene, previous):
                return "The schedule changed. Check the events and try again."
            wanted = []
            for entry in entries:
                entry = dict(entry)
                # Existing events already know their ID, including copies made on the phone.
                if not entry.get("what") and isinstance(entry.get("effect"), str) and entry["effect"].strip():
                    entry["what"] = design_id(entry["effect"])
                wanted.append(entry)
            saved = engine.saved_schedule(wanted)
            if len(saved) != len(wanted):
                return "Check the event times."
            updates.append((len(saved) - len(previous), engine, old, saved, previous))

        # Write the destination first, so even a power loss between file replacements cannot lose a timer.
        updates.sort(key=lambda step: step[0], reverse=True)
        if len(updates) == 2:
            if [step[0] for step in updates] != [1, -1]:
                return "Bad request."
            _, destination, _, after, before = updates[0]
            _, _, _, left, original = updates[1]
            added, removed = list(after), list(original)
            try:
                for event in before:
                    added.remove(event)
                for event in left:
                    removed.remove(event)
            except ValueError:
                return "The schedule changed. Check the events and try again."
            if added != removed:
                return "The schedule changed. Check the events and try again."
            uid = added[0]["what"]
            if destination.DESIGN_ID.fullmatch(uid) and not any(d["id"] == uid for d in destination.library_designs()):
                return "That effect is not on the destination lights yet."
        written = []
        try:
            for _, engine, old, saved, _ in updates:
                write_json(engine.MEMORY, dict(old, schedule=saved))
                written.append((engine, old))
        except OSError:
            for engine, old in written:
                try:
                    write_json(engine.MEMORY, old)
                except OSError:
                    return "The event may be on both scenes. Check the schedule."
            return "The schedule could not be saved. Check the data folder and try again."
    return None


def replay(match, scenes=None):
    """Scenes that are playing a playlist which has just changed take up the change (the one showing carries on)."""
    for scene in SCENES if scenes is None else scenes:
        engine = scene["engine"]
        which = engine.now_playing()["list"] if engine.CONTROLLERS else None
        if which and match(which):
            with SYNC_ORDER:
                current = reserve_action(scene, "refresh")
            threading.Thread(target=engine.refresh_playlist, args=(which, current), daemon=True).start()


PLAYLIST_CHANGED = "This playlist changed elsewhere. Check the latest version and try again."


def change_playlists(body, receipt=None):
    """Saves a playlist ({"save": {...}}; one with no id is new) or takes one away ({"remove": id}). Returns
    (problem, the saved playlist's id)."""
    with LOCK, ExitStack() as locks:
        changes = []
        if not KEPT["ready"]:
            return "LED Studio is still starting. Try again in a moment.", None
        kept = list(playlists())
        sent = body.get("save") if isinstance(body.get("save"), dict) else {}
        existing = body["remove"] if isinstance(body.get("remove"), str) else sent.get("id")
        previous = next((p for p in kept if p["id"] == existing), None)
        if existing and (receipt is not None or "revision" in body):
            if not previous or body.get("revision") != playlist_revision(previous):
                return PLAYLIST_CHANGED, None
        if isinstance(body.get("remove"), str):
            gone = body["remove"]
            if not any(p["id"] == gone for p in kept):
                return "That playlist is not there any more.", None
            kept = [p for p in kept if p["id"] != gone]
            for scene in SCENES:                        # a scene playing it carries on with the effects it had
                engine = scene["engine"]
                locks.enter_context(engine.MEMORY_LOCK)
                memory = engine.recall()
                old = memory.get("playlist")
                if isinstance(old, dict) and old.get("list") == gone:
                    changes.append((engine.MEMORY, memory, dict(memory, playlist=dict(old, list=None))))
            which = None
        else:
            fresh = not sent.get("id")
            legacy = dict(zip(previous["effects"], previous["ids"])) if previous and "ids" not in sent else None
            wanted = tidy_playlist(dict(sent, id=secrets.token_hex(4) if fresh else sent.get("id")), legacy)
            if wanted is None:
                return "A playlist needs a name.", None
            if not fresh and not any(p["id"] == wanted["id"] for p in kept):
                return "That playlist is not there any more.", None
            if any(p["id"] != wanted["id"] and p["name"].lower() == wanted["name"].lower() for p in kept):
                return 'There is already a playlist called "%s".' % wanted["name"], None
            if wanted["category"] and wanted["category"] not in categories()["categories"]:
                return "That category is not there any more.", None
            if wanted["category"]:
                wanted["effects"] = []                  # it holds whatever is in the category
                wanted["ids"] = []
            if fresh and len(kept) >= 50:
                return "There is room for 50 playlists. Delete one first.", None
            kept = [wanted if p["id"] == wanted["id"] else p for p in kept] if not fresh else kept + [wanted]
            which = wanted["id"]
        changes.append((PLAYLISTS, {"playlists": KEPT["lists"]}, {"playlists": kept}))
        write_changes(changes)
        KEPT["lists"] = kept
        # A second page could edit this playlist while replay is running. The next queued
        # edit must be based on our own successful write, never on that other page's version.
        if receipt is not None and which:
            receipt["committed"] = playlist_revision(wanted)
    if which:
        replay(lambda playing: playing == which)
    return None, which


def play_on(body):
    """Plays something on one scene (and the scenes in sync with it) or on a sync group: a playlist ("list"), one
    effect by name ("effect"), or the lights on or off ("power"). Returns what went wrong, or None."""
    group, on = body.get("group"), body.get("on", True)
    if isinstance(body.get("list"), str) and isinstance(on, bool):
        act = ("/api/playlist", {"list": body["list"], "on": on})
    elif isinstance(body.get("effect"), str) and body["effect"].strip():
        act = ("/api/play", {"id": design_id(body["effect"]), "library": True})
    elif isinstance(body.get("power"), bool):
        act = ("/api/power", {"on": body["power"]})
    else:
        return "Bad request."
    with SYNC_ORDER:
        source = None
        if isinstance(group, int) and not isinstance(group, bool) and 1 <= group <= 9:
            targets = [s for s in SCENES if group_of(s) == group and s["engine"].CONTROLLERS]
        else:
            source = scene_named(body.get("scene")) if isinstance(body.get("scene"), str) else None
            targets = ([source] + partners(source)) if source and source["engine"].CONTROLLERS else []
        stop = act[0] == "/api/power" and act[1]["on"] is False
        commands = [(s, reserve_action(s, act[0], source if s is not source else None, observe=act[0] == "/api/playlist", stop=stop))
                    for s in targets]
    if not targets:
        return "There are no lights there to play on."
    if act[0] == "/api/playlist":
        # A deleted list must not cancel a pending stop. Equally, a slow lookup
        # must not start this list after a later stop has already taken effect.
        if playlist_named(act[1]["list"]) is None:
            return "That playlist is not there any more."
        with SYNC_ORDER:
            if not all(check() for _, check in commands):
                return None
            commands = [(s, reserve_action(s, act[0], source if s is not source else None)) for s in targets]
    problems = []

    def run(scene, current):
        try:
            if not current():
                return
            # An effect is only played where it has been drawn for those lights: asking for one that is not there
            # would stop what they are playing and show nothing.
            if act[0] == "/api/play" and not scene["engine"].design_name(act[1]["id"]):
                problems.append("%s: that effect is not on these lights yet" % scene["name"])
                return
            found = scene["engine"].apply_action(*act, current=current)
            if found:
                problems.extend('%s: %s' % (scene["name"], p) for p in found)
        except Exception as e:
            problems.append("%s: %s" % (scene["name"], e))
            log("Playing on %s failed:\n%s" % (scene["name"], traceback.format_exc()))
    log("Play on %s: %s %s" % (", ".join(s["name"] for s in targets), act[0], logbook.safe(act[1])), True)
    threads = [threading.Thread(target=run, args=command, daemon=True) for command in commands]
    for t in threads:
        t.start()
    for t in threads:
        t.join(6)                                       # lights that do not answer are not waited for
    return "; ".join(dict.fromkeys(problems))[:400] or None


# ---------- the optional PIN ----------
# Set from LED Studio's "Mobile view" page. Four digits; keeps the mobile view (and, if chosen, LED Studio too) to
# people who know it. A device that has entered it is remembered for a month.

PIN_COOKIE = "led_session"
SESSION_SECONDS = 30 * 86400
ATTEMPTS = {}               # address -> [wrong tries in a row, not before]
ATTEMPT_LOCK = threading.Lock()
PAGES = ("/", "/index.html", "/studio", "/studio/", "/studio/index.html")


def settings(*, clearing_pins=False):
    stored = installed_data(SETTINGS)
    if stored is None:
        # The PIN used to be kept with the first scene's settings: carry it over once.
        old = installed_data(os.path.join(MAIN_DATA, "remote-state.json")) or {}
        stored = {"pin": old.get("pin"), "sessions": old.get("sessions") or {}}
    # A malformed record is not consent to disable protection. An explicit
    # --clear-pin may still clear bad PIN fields in an otherwise readable file.
    if not clearing_pins:
        for key in ("pin", "protect"):
            record = stored.get(key)
            if record is not None and (not isinstance(record, dict)
                                       or any(not isinstance(record.get(k), str) or not record[k] for k in ("salt", "hash"))
                                       or ("studio" in record and type(record["studio"]) is not bool)):
                raise RecoveryError(SETTINGS)
    return stored


def keep_settings(**changes):
    with LOCK:
        stored = settings()
        stored.update(changes)
        write_json(SETTINGS, stored)
    log("Server settings changed: %s" % ", ".join(sorted(changes)), True)        # which, never what


def pin_record():
    p = settings().get("pin")
    return p if isinstance(p, dict) and p.get("hash") and p.get("salt") else None


def pin_hash(pin, salt):
    return hashlib.sha256((salt + pin).encode("utf-8")).hexdigest()


def pin_guards(path):
    """True if this address may only be used by a device that has entered the PIN."""
    p = pin_record()
    if not p or path == "/api/unlock":
        return False
    if path == "/studio" or path.startswith("/studio/"):
        return bool(p.get("studio"))
    return True


def session_ok(token):
    expires = (settings().get("sessions") or {}).get(token) if token else None
    return isinstance(expires, (int, float)) and expires > time.time()


def new_session(only=False, **changes):
    """Remembers one more device as having entered the PIN (or, with only=True, forgets every other device)."""
    token = secrets.token_urlsafe(24)
    with LOCK:
        now = time.time()
        kept = {} if only else {t: e for t, e in (settings().get("sessions") or {}).items() if isinstance(e, (int, float)) and e > now}
        kept = dict(sorted(kept.items(), key=lambda item: item[1])[-99:])
        kept[token] = now + SESSION_SECONDS
        keep_settings(sessions=kept, **changes)
    return token


def try_pin(address, pin, record=None, which="pin"):
    """Checks a PIN someone typed (the mobile view's, or with record the Preset Protection one). A run of wrong
    tries from one address makes it wait, longer each time."""
    with ATTEMPT_LOCK:
        key = (which, address)
        tries, wait_until = ATTEMPTS.get(key, [0, 0])
        if time.time() < wait_until:
            return "Too many wrong tries. Wait %d seconds and try again." % (int(wait_until - time.time()) + 1)
        p = record or pin_record()
        if p and isinstance(pin, str) and hmac.compare_digest(pin_hash(pin, p["salt"]), p["hash"]):
            ATTEMPTS.pop(key, None)
            return None
        tries += 1
        pause = 0 if tries < 5 else min(600, 30 * 2 ** (tries - 5))
        ATTEMPTS[key] = [tries, time.time() + pause]
        return "That PIN is not right." + (" Wait %d seconds before trying again." % pause if pause else "")


# Preset Protection: a second, separate PIN that LED Studio asks for before anything is deleted (an effect, a
# category, a scene). Set on LED Studio's "Preset Protection" page. It is checked here, not just in the page.

def protect_record():
    p = settings().get("protect")
    return p if isinstance(p, dict) and p.get("hash") and p.get("salt") else None


def may_delete(handler):
    """None if this request may delete things; otherwise why not. The page sends the PIN in X-Protect-Pin."""
    p = protect_record()
    if not p:
        return None
    pin = handler.headers.get("X-Protect-Pin")
    if not pin:
        return "Preset Protection is on: the PIN is needed to delete this."
    return try_pin(handler.client_address[0], pin, p, "protect")


def set_protect(handler, body):
    """Sets, changes or removes the Preset Protection PIN. Changing or removing it needs the current one."""
    p = protect_record()
    if p:
        problem = try_pin(handler.client_address[0], body.get("current"), p, "protect")
        if problem:
            return "The current PIN is needed to change this. " + problem
    pin = body.get("pin")
    if pin in ("", None):
        keep_settings(protect=None)
    elif isinstance(pin, str) and re.match(r"^\d{4}$", pin):
        salt = secrets.token_hex(8)
        keep_settings(protect={"salt": salt, "hash": pin_hash(pin, salt)})
    else:
        return "The PIN must be four digits."
    return None


def pin_settings():
    p = pin_record()
    return {"pin": bool(p), "pinStudio": bool(p and p.get("studio"))}


def set_pin(body):
    """Sets, changes or removes the PIN. Returns (problem, session token to give this browser if the PIN was set)."""
    token = None
    if "pin" in body:
        pin = body["pin"]
        if pin in ("", None):
            keep_settings(pin=None, sessions={})
        elif isinstance(pin, str) and re.match(r"^\d{4}$", pin):
            salt = secrets.token_hex(8)
            record = {"salt": salt, "hash": pin_hash(pin, salt), "studio": bool(body.get("pinStudio", (pin_record() or {}).get("studio")))}
            # Replace the PIN and invalidate previous sessions in a single disk write.
            token = new_session(only=True, pin=record)
        else:
            return "The PIN must be four digits.", None
    elif isinstance(body.get("pinStudio"), bool) and pin_record():
        p = dict(pin_record())
        p["studio"] = body["pinStudio"]
        keep_settings(pin=p)
    return None, token


# ---------- ports: which port each page answers on ----------
# Normally both pages share one port (8080 unless config.json says otherwise). LED Studio's Advanced page can
# change it, or give LED Studio a port of its own; the Remote's port then serves the Remote only, while LED
# Studio's port serves both (so the links inside LED Studio keep working). A change is made in two steps so
# nobody is locked out: the new ports are opened beside the old ones, the page checks it can reach them, and only
# then are they kept and the old ones closed. If the page never confirms, the new ports are closed again.

DEFAULT_PORT = 8080
PORTS = {"remote": DEFAULT_PORT, "studio": DEFAULT_PORT}
LISTENERS = {}              # port -> the server listening on it
PENDING = {}                # a change waiting to be confirmed: {"remote", "studio", "opened": [ports], "timer"}
FIXED_PORT = option("port", None)       # given when the server was started: the Advanced page cannot change it


class Listener(ThreadingHTTPServer):
    daemon_threads = True
    # On Windows "reuse address" would let a second copy of the server open a port this one is already using,
    # and two servers would drive the same lights. There the port is taken for this server alone.
    allow_reuse_address = os.name != "nt"

    def server_bind(self):
        if os.name == "nt":
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def shutdown_request(self, request):
        """Lets the other end hang up first. Apple's container port forwarder throws away whatever a slower device
        (a phone on WiFi) has not received yet when this end closes, which cut larger answers short. A browser
        hangs up as soon as it has the whole answer; anything that never does is given 15 seconds."""
        give_up = time.monotonic() + 15
        try:
            while time.monotonic() < give_up:
                request.settimeout(max(0.01, give_up - time.monotonic()))
                if not request.recv(65536):
                    break
        except OSError:
            pass
        super().shutdown_request(request)


def valid_port(value):
    return isinstance(value, int) and not isinstance(value, bool) and 1024 <= value <= 65535


# ---------- the secure port ----------
# A phone's browser lets a page use the camera only over a secure (https) connection, and the mobile view maps the
# lights with the camera. So the mobile view is also on a secure port, with a certificate this server makes for
# itself (secure.py); the first visit from each phone shows a warning to tap through. It is port 8443, whatever port
# the Remote is on: a phone that has been told to go ahead in spite of the warning is told so for one address and
# port, and so is a firewall's rule and a container's published port, so it should not move when the Remote's does.
# If 8443 is taken, the next one free up to 8452 is used (the page is told which: /api/secure). --secure-port names
# another, and that one only (0 for none). LED Studio itself is not on it.

SECURE = {"port": 0, "why": "", "addresses": []}
SECURE_PORT = 8443


# ---------- the names this server is opened by ----------
# A web page anywhere can make a browser at home fetch from this server, by pointing a name of its own at this
# machine's address ("DNS rebinding"): the browser then takes this server for that website and lets its pages read
# and change everything here, with no PIN set. What gives such a request away is the name it asks for. So only
# requests are answered that ask for this server by an address in numbers, by a plain name with no dot in it (this
# computer's own name), by a name that only a home network gives out (HOME_ENDINGS), or by a name the owner has
# said may be used (--hosts, LED_STUDIO_HOSTS, or "hosts" in server-settings.json): their own domain, a VPN's name
# for this machine, a proxy in front of it.

HOME_ENDINGS = (".local", ".lan", ".home", ".home.arpa", ".internal", ".intranet", ".localdomain", ".localhost", ".fritz.box")
MORE_HOSTS = {h.strip().lower().strip(".") for h in (option("hosts", "") or "").split(",") if h.strip()}


def host_allowed(header):
    """May a request that asks for this server by this Host header be answered?"""
    host = (header or "").strip().lower()
    if not host:
        return True                                     # (nothing asked for by name: no browser sends that)
    if host.startswith("["):                            # an IPv6 address, [..] or [..]:port
        name = host[1:host.find("]")] if "]" in host else host
    else:
        name = host.rsplit(":", 1)[0] if host.count(":") == 1 else host
    name = name.strip(".")
    try:
        ipaddress.ip_address(name)
        return True
    except ValueError:
        pass
    if not re.fullmatch(r"[a-z0-9_.-]{1,253}", name):
        return False
    if "." not in name or name.endswith(HOME_ENDINGS):
        return True
    more = MORE_HOSTS | {h.strip().lower().strip(".") for h in more_hosts()}
    # (a name given without a dot is that one name, which is let in above anyway: it is never an ending, so that
    # "com" typed by mistake does not let in every site whose name ends in it)
    return any(name == h or ("." in h and name.endswith("." + h)) for h in more if h)


def is_led_studio(port):
    """Is it LED Studio that answers on this port of this machine (and not some other program)?"""
    try:
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
        try:
            conn.request("GET", "/api/secure")
            said = conn.getresponse().getheader("Server") or ""
        finally:
            conn.close()
        return said.startswith(("LEDStudio/", "Remote/"))
    except (OSError, http.client.HTTPException):
        return False


class SecureListener(Listener):
    context = None

    def get_request(self):
        sock, address = self.socket.accept()
        sock.settimeout(30)                              # the greeting is done by the thread that answers, not here
        return self.context.wrap_socket(sock, server_side=True, do_handshake_on_connect=False), address

    def handle_error(self, request, client_address):
        # A browser that does not know the certificate yet hangs up in the middle of the greeting, and so does
        # anything that speaks plain http to this port: neither is worth a line in the log.
        if not isinstance(sys.exc_info()[1], OSError):
            super().handle_error(request, client_address)


def open_secure(remote):
    """Starts answering on the secure port. Whatever goes wrong is kept in SECURE["why"]; the server runs without."""
    wanted = option("secure-port", os.environ.get("LED_STUDIO_SECURE_PORT"))
    if wanted is None:
        tries = [p for p in range(SECURE_PORT, SECURE_PORT + 10) if p not in LISTENERS and p not in (remote, PORTS["studio"])]
    else:
        try:
            port = int(wanted)
        except ValueError:
            port = -1
        if port == 0:
            SECURE["why"] = "switched off (--secure-port 0)"
            return
        if not valid_port(port) or port in LISTENERS:
            SECURE["why"] = "port %s cannot be used for it" % wanted
            return
        tries = [port]
    try:
        import secure
        import ssl
        context, named, fresh = secure.context(os.path.join(MAIN_DATA, "secure"))
    except Exception as e:                               # no ssl in this Python, or the folder cannot be written
        SECURE["why"] = "%s: %s" % (e.__class__.__name__, e)
        log("The secure port could not be opened: %s" % SECURE["why"])
        return
    server = None
    for port in tries:
        try:
            server = SecureListener(("0.0.0.0", port), Front)
            break
        except OSError as e:                             # taken by another program: the next one
            SECURE["why"] = "port %d cannot be used (%s)" % (port, e.strerror or e.__class__.__name__)
    if server is None:
        if len(tries) > 1:
            SECURE["why"] = "ports %d to %d are all in use" % (tries[0], tries[-1])
        log("The secure port could not be opened: %s" % SECURE["why"])
        return
    server.context = context
    SECURE["why"] = ""
    threading.Thread(target=server.serve_forever, daemon=True).start()
    SECURE.update(port=port, addresses=named, server=server)
    log("The mobile view is also on the secure port %d%s" % (port, " (a certificate was made for it: %s)" % ", ".join(named) if fresh else ""))


def saved_ports():
    """The ports to use: the one given at start-up, else the ones chosen on the Advanced page, else config.json's."""
    if FIXED_PORT is not None:
        return int(FIXED_PORT), int(FIXED_PORT)
    base = read_dict(MAIN_CONFIG).get("port", DEFAULT_PORT)
    base = base if valid_port(base) else DEFAULT_PORT
    chosen = settings().get("ports")
    chosen = chosen if isinstance(chosen, dict) else {}
    remote = chosen["remote"] if valid_port(chosen.get("remote")) else base
    studio = chosen["studio"] if valid_port(chosen.get("studio")) else remote
    return remote, studio


def listen(ports):
    """Starts listening on each of these ports that is not open yet. Returns (the ports it opened, None), or
    ([], what went wrong) with nothing opened."""
    fresh = {}
    for port in sorted(set(ports) - set(LISTENERS)):
        try:
            fresh[port] = Listener(("0.0.0.0", port), Front)
        except OSError as e:
            for server in fresh.values():
                server.server_close()
            return [], "Port %d cannot be used on this machine (%s). Nothing was changed." % (port, e.strerror or e.__class__.__name__)
    for port, server in fresh.items():
        LISTENERS[port] = server
        threading.Thread(target=server.serve_forever, daemon=True).start()
    return list(fresh), None


def stop_listening(ports):
    """Closes these ports a moment from now, so an answer that is on its way out through one still arrives."""
    def close(server):
        time.sleep(1.5)
        server.shutdown()
        server.server_close()
    for port in ports:
        server = LISTENERS.pop(port, None)
        if server:
            threading.Thread(target=close, args=(server,), daemon=True).start()


def drop_pending(token=None):
    """Gives up a change that was never confirmed: the ports opened for it are closed again."""
    with LOCK:
        if PENDING and (token is None or PENDING.get("token") is token):      # not a newer change than the one that timed out
            PENDING["timer"].cancel()
            stop_listening([p for p in PENDING["opened"] if p not in PORTS.values()])
            PENDING.clear()


def home_address():
    """The address phones on the home network reach this machine at, or None: no network just now, or this is a
    container, whose own address is not the one the computer it runs on is reached at."""
    if os.path.exists("/.dockerenv") or os.path.exists("/run/.containerenv"):
        return None
    try:
        probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            probe.connect(("192.0.2.1", 9))              # nothing is sent: this only asks which address would be used
            found = probe.getsockname()[0]
        finally:
            probe.close()
        return found if ipaddress.ip_address(found).is_private and not found.startswith("127.") else None
    except (OSError, ValueError):
        return None


def more_hosts():
    """The other names the owner has said this server may be opened by, on the Advanced page."""
    return [h for h in (settings().get("hosts") or []) if isinstance(h, str)]


def set_hosts(given):
    """Keeps the names from the Advanced page: a list, or one line with commas or spaces between. Returns what is
    wrong with them, or None."""
    names = given if isinstance(given, list) else re.split(r"[\s,;]+", given) if isinstance(given, str) else None
    if names is None:
        return "Bad request."
    clean = []
    for n in names:
        n = str(n).strip().lower().strip(".")
        n = re.sub(r"^[a-z]+://", "", n).split("/")[0].rsplit(":", 1)[0].strip(".") if n else n      # (a whole address pasted in: its name)
        if not n:
            continue
        if not re.fullmatch(r"[a-z0-9_-]+(\.[a-z0-9_-]+)*", n) or len(n) > 253:
            return "\"%s\" is not a name a computer is opened by (for example leds.example.com)." % one_line(n, 60)
        if n not in clean:
            clean.append(n)
    if len(clean) > 12:
        return "Twelve names at most."
    keep_settings(hosts=clean)
    return None


def port_settings():
    return {"remote": PORTS["remote"], "studio": PORTS["studio"], "fixed": FIXED_PORT is not None, "default": DEFAULT_PORT,
            "secure": SECURE["port"], "address": home_address(), "hosts": more_hosts(),
            "folder": HERE, "data": MAIN_DATA, "python": sys.version.split()[0]}


def change_ports(body):
    """Step one {remote, studio}: open the new ports beside the old. Step two {confirm: true}: keep them and close
    the old ones, or {cancel: true}: close them again. Returns (what went wrong or None, what to send back)."""
    with LOCK:
        if body.get("confirm") or body.get("cancel"):
            if not PENDING:
                return "That change is no longer waiting. Nothing was changed.", None
            if body.get("cancel"):
                PENDING["timer"].cancel()
                stop_listening([p for p in PENDING["opened"] if p not in PORTS.values()])
                PENDING.clear()
                return None, port_settings()
            proposed = {k: PENDING[k] for k in ("remote", "studio")}
            try:
                keep_settings(ports=proposed)
            except OSError:
                drop_pending()
                return "The ports could not be saved. The old ports are still in use.", None
            PENDING["timer"].cancel()
            old = set(PORTS.values())
            PORTS.update(proposed)
            PENDING.clear()
            stop_listening(old - set(PORTS.values()))
            return None, port_settings()
        if FIXED_PORT is not None:
            return "The port was chosen when the server was started (--port), so it cannot be changed here.", None
        remote, studio = body.get("remote"), body.get("studio")
        if not valid_port(remote) or not valid_port(studio):
            return "A port is a whole number from 1024 to 65535.", None
        carried = []                                    # ports an earlier, unconfirmed request opened that this one wants too
        if PENDING:
            PENDING["timer"].cancel()
            carried = [p for p in PENDING["opened"] if p in (remote, studio) and p in LISTENERS]
            stop_listening([p for p in PENDING["opened"] if p not in PORTS.values() and p not in carried])
            PENDING.clear()
        if (remote, studio) == (PORTS["remote"], PORTS["studio"]):
            stop_listening([p for p in carried if p not in PORTS.values()])
            return None, dict(port_settings(), same=True)
        opened, problem = listen([remote, studio])
        if problem:
            stop_listening([p for p in carried if p not in PORTS.values()])
            return problem, None
        token = object()
        timer = threading.Timer(45, drop_pending, [token])
        timer.daemon = True
        PENDING.update(remote=remote, studio=studio, opened=opened + carried, timer=timer, token=token)
        timer.start()
        return None, {"pending": True, "remote": remote, "studio": studio}


# ---------- requests ----------

class Front(BaseHTTPRequestHandler):
    """Answers the few things that belong to the whole server (the PIN, the list of scenes), and hands everything
    else to the engine of the scene this device has chosen."""
    server_version = "LEDStudio/17"

    def _send(self, status, body, content_type="application/json; charset=utf-8", session=None):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        if status >= 400:                               # a refusal or a failure: note it, with the words that were sent
            said = body.decode("utf-8", "replace") if isinstance(body, bytes) else json.dumps(body)
            log("Answered %d to %s %s from %s: %s" % (status, self.command, one_line(self.path, 200), self.client_address[0], one_line(said, 300)),
                detail=status in (401, 503) or (status == 404 and self.command == "GET"))
        self.send_response(status)
        if session:                                     # this device has just entered (or set) the PIN: remember it
            self.send_header("Set-Cookie", "%s=%s; Path=/; Max-Age=%d; HttpOnly; SameSite=Lax" % (PIN_COOKIE, session, SESSION_SECONDS))
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _cookie(self, wanted):
        for piece in (self.headers.get("Cookie") or "").split(";"):
            name, _, value = piece.strip().partition("=")
            if name == wanted:
                return value
        return None

    def _json(self, limit):
        """The request's body as a dict, or None. Leaves the raw bytes in self.body_read for the engine."""
        length = int(self.headers.get("Content-Length") or 0)
        self.body_read = self.rfile.read(length) if 0 < length <= limit else b""
        try:
            body = json.loads(self.body_read or b"{}")
        except ValueError:
            return None
        return body if isinstance(body, dict) else None

    def _own_page(self):
        """Changes to the server's own settings are only accepted from LED Studio's page."""
        origin = self.headers.get("Origin")
        return not origin or urllib.parse.urlsplit(origin).netloc == self.headers.get("Host")

    def _scene(self, studio):
        """The scene this device has chosen, or the first one. LED Studio can also name one for a single request
        (X-Scene), which is how it sends a design to every synced scene."""
        return scene_named(self.headers.get("X-Scene")) or scene_named(self._cookie("led_studio_scene" if studio else "led_scene")) or SCENES[0]

    def _route(self):
        path = urllib.parse.unquote(urllib.parse.urlsplit(self.path).path)
        if not SCENES:                                  # the first second after starting, before the scenes are loaded
            self._send(503, {"error": "Starting"})
            return
        if not host_allowed(self.headers.get("Host")):
            asked = one_line(self.headers.get("Host") or "", 80)
            self._send(403, ("LED Studio is opened by this computer's address or its name on your home network. "
                             "It was asked for as %s, which it does not know. If that is a name of your own for this "
                             "computer: open LED Studio by the computer's address, and on its Advanced page add %s under "
                             "\"Other names this server is opened by\". (Or start the server with  --hosts %s .)"
                             % (asked, asked.rsplit(":", 1)[0], asked.rsplit(":", 1)[0])).encode("utf-8"), "text/plain; charset=utf-8")
            return
        studio = path == "/studio" or path.startswith("/studio/")
        if studio and self.server.server_address[1] != PORTS["studio"]:
            self._send(404, b"Not found", "text/plain; charset=utf-8")      # LED Studio has a port of its own
            return
        if pin_guards(path) and not session_ok(self._cookie(PIN_COOKIE)):
            if self.command == "GET" and path in PAGES:         # a page: show the keypad in its place
                with open(os.path.join(HERE, "lock.html"), "rb") as f:
                    self._send(200, f.read(), "text/html; charset=utf-8")
            else:
                self._send(401, {"error": "pin"})
            return
        if path in ("/api/frame-rate", "/studio/api/frame-rate"):
            scene = scene_named(self.headers.get("X-Scene"))
            if not scene:
                self._send(409, {"error": "Choose a scene that is still available."})
            elif self.command == "GET" or (self.command == "POST" and self._own_page()):
                engine = scene["engine"]
                try:
                    change = (self._json(2048) or {}) if self.command == "POST" else None
                    self._send(200, engine.frame_rate_settings(change))
                except engine.MapChanged as err:
                    self._send(409, {"error": str(err)})
                except engine.StudioError as err:
                    self._send(400, {"error": str(err)})
                except OSError:
                    self._send(500, {"error": "Could not save the frame rate."})
            else:
                self._send(403, {"error": "Forbidden"})
            return
        if path in ("/api/exclusions", "/studio/api/exclusions"):
            scene = scene_named(self.headers.get("X-Scene"))
            if self.command == "GET" and studio and "X-Scene" not in self.headers:
                self._send(200, {"devices": [d for s in SCENES for d in s["engine"].exclusion_devices()]})
            elif not scene:
                self._send(409, {"error": "Choose a scene that is still available."})
            elif self.command == "GET":
                self._send(200, {"devices": scene["engine"].exclusion_devices()})
            elif self.command == "POST" and self._own_page():
                engine = scene["engine"]
                try:
                    self._send(200, engine.edit_exclusions(self._json(2048) or {}))
                except (engine.StudioError, engine.ControllerError) as err:
                    self._send(400, {"error": str(err)})
                except OSError:
                    self._send(500, {"error": "Could not save the device settings."})
            else:
                self._send(403, {"error": "Forbidden"})
            return
        if path == "/api/map/targets" and self.command == "GET":
            self._send(200, {"scenes": [s["engine"].map_about() for s in SCENES if s["engine"].CONTROLLERS]})
            return
        if path == "/api/secure" and self.command == "GET":       # for the mobile view: where its secure port is, and whether this is it
            self._send(200, {"port": SECURE["port"], "secure": self.server.server_address[1] == SECURE["port"] and bool(SECURE["port"])})
            return
        if path == "/api/unlock" and self.command == "POST":
            pin = (self._json(200) or {}).get("pin")
            problem = try_pin(self.client_address[0], pin) if pin_record() else None
            if problem:
                self._send(403, {"error": problem})
            else:
                self._send(200, {"ok": True}, session=new_session() if pin_record() else None)
            return
        if path in ("/api/clientlog", "/studio/api/clientlog"):    # a page reporting an error it ran into
            body = self._json(8000) if self.command == "POST" else None
            if body is not None:
                note_page(self, body, studio)
            self._send(200 if body is not None else 400, {"ok": body is not None})
            return
        if path == "/studio/api/logging":
            if self.command == "POST":
                body = self._json(400) if self._own_page() else None
                if body is None or not isinstance(body.get("detail"), bool):
                    self._send(400, b"Bad request.", "text/plain; charset=utf-8")
                    return
                keep_settings(detail=body["detail"])
                log("Detailed logging switched %s by %s" % ("on" if body["detail"] else "off", self.client_address[0]))
                set_detail(body["detail"])
            self._send(200, {"detail": LOG["detail"], "folder": LOG_DIR, "version": VERSION_SHOWN, "working": LOG["file"] is not None})
            return
        if path == "/studio/api/report" and self.command == "GET":
            data = report().encode("utf-8")
            log("A problem report was downloaded by %s" % self.client_address[0])
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Disposition", 'attachment; filename="led-studio-report-%s.txt"' % time.strftime("%Y%m%d-%H%M"))
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)
            return
        if path == "/api/schedule":
            body = self._json(60000) if self.command == "POST" and self._own_page() else None
            if not isinstance(body, dict) or not self.headers.get("X-Scene") or not body.get("revision"):
                self._send(400, {"error": "Reload the page before changing the schedule."})
                return
            sid = self.headers["X-Scene"]
            with LOCK:
                change = dict(scene=sid, revision=body["revision"], entries=body.get("entries"))
                problem = save_schedule({"changes": [change]})
                scene = scene_named(sid)
                result = {}
                if scene:
                    events = scene["engine"].saved_schedule()
                    result = dict(schedule=events, scheduleRevision=schedule_mark(scene, events))
            if problem:
                self._send(409 if result.get("scheduleRevision") != body["revision"] else 400,
                           dict(result, error=problem))
            else:
                self._send(200, result)
            return
        if path == "/studio/api/schedule":
            if self.command == "GET":
                with LOCK:
                    page = schedule_page()
                self._send(200, page)
                return
            body = self._json(60000) if self.command == "POST" and self._own_page() else None
            with LOCK:
                problem = (save_schedule(body) if isinstance(body, dict) and "changes" in body
                           else "Reload the schedule before editing it.")
                if not problem:
                    page = schedule_page()
            if problem:
                self._send(400, problem.encode("utf-8"), "text/plain; charset=utf-8")
            else:
                self._send(200, page)
            return
        if path in ("/studio/api/playlists", "/api/playlists", "/studio/api/play"):
            # The playlists belong to the whole server, so they are answered here and not by a scene. LED Studio's
            # pages and the mobile view both keep them; only LED Studio plays on a scene or group of its choosing.
            if self.command == "GET" and not path.endswith("/play"):
                self._send(200, playlists_page())
                return
            body = self._json(60000) if self.command == "POST" and self._own_page() else None
            if not isinstance(body, dict):
                self._send(403 if not self._own_page() else 400, b"Bad request.", "text/plain; charset=utf-8")
                return
            receipt = {}
            if path.endswith("/play"):
                problem, which = play_on(body), None
            else:
                refused = may_delete(self) if isinstance(body.get("remove"), str) else None
                problem, which = (refused, None) if refused else change_playlists(body, receipt)
            if problem:
                self._send(409 if problem == PLAYLIST_CHANGED else 400, problem.encode("utf-8"), "text/plain; charset=utf-8")
            else:
                self._send(200, dict(playlists_page(), saved=which, **receipt))
            return
        if path == "/studio/api/categories":
            if self.command == "GET":
                self._send(200, category_page(categories()))
                return
            raw = self._json(200000) if self.command == "POST" and self._own_page() else None
            wanted = tidy_categories(raw)
            refused = may_delete(self) if wanted is not None and len(wanted["categories"]) < len(categories()["categories"]) else None
            if wanted is None:
                self._send(400, b"Bad request.", "text/plain; charset=utf-8")
            elif refused:                               # a category is being deleted
                self._send(403, refused.encode("utf-8"), "text/plain; charset=utf-8")
            else:
                problem = save_categories(wanted, raw.get("rename"), raw.get("revision", ""))
                if problem:
                    self._send(409, problem.encode("utf-8"), "text/plain; charset=utf-8")
                else:
                    self._send(200, category_page(wanted))
            return
        if path == "/studio/api/room" and self.command == "GET":
            snapshot = room_snapshot(self._scene(True)["id"])
            if snapshot is None:
                self._send(409, {"error": "Could not read the current scene. Try again."})
            else:
                self._send(200, snapshot)
            return
        if path == "/studio/api/builder":
            if self.command == "GET":
                self._send(200, builder())
                return
            body = self._json(200000) if self.command == "POST" and self._own_page() else None
            refused = may_delete(self) if isinstance(body, dict) and "forget" in body else None
            if refused:                                 # a kept scene is being deleted
                self._send(403, refused.encode("utf-8"), "text/plain; charset=utf-8")
                return
            problem = "Bad request." if not isinstance(body, dict) else save_builder(body)
            if problem:
                self._send(400, problem.encode("utf-8"), "text/plain; charset=utf-8")
            else:
                saved = builder()
                for scene in list(SCENES):
                    if scene["id"] in saved["out"] and scene["engine"].STREAMER.current:
                        scene["engine"].leave_room()
                self._send(200, saved)
            return
        if path == "/studio/api/advanced":
            if self.command == "GET":
                self._send(200, port_settings())
                return
            body = self._json(4000) if self.command == "POST" and self._own_page() else None
            if body is None:
                self._send(403 if not self._own_page() else 400, b"Bad request.", "text/plain; charset=utf-8")
                return
            if "hosts" in body:                         # the other names it is opened by (nothing to do with the ports)
                problem, reply = set_hosts(body["hosts"]), None
                reply = None if problem else port_settings()
            else:
                problem, reply = change_ports(body)
            if problem:
                self._send(502, problem.encode("utf-8"), "text/plain; charset=utf-8")
            else:
                self._send(200, reply)
            return
        if path in ("/studio/api/mobile", "/studio/api/scenes", "/studio/api/sync"):
            if self.command == "GET":
                self._send(200, pin_settings() if path.endswith("mobile") else scene_list(self._scene(True)["id"]))
                return
            body = self._json(4000) if self.command == "POST" and self._own_page() else None
            if body is None:
                self._send(403 if not self._own_page() else 400, b"Bad request.", "text/plain; charset=utf-8")
            elif path.endswith("mobile") and pin_record() and not session_ok(self._cookie(PIN_COOKIE)) and (
                    try_pin(self.client_address[0], body.get("current")) if isinstance(body.get("current"), str) and body["current"] else True):
                self._send(403, b"Enter the current PIN to change it.", "text/plain; charset=utf-8")
            elif path.endswith("mobile"):
                problem, token = set_pin(body)
                if problem:
                    self._send(502, problem.encode("utf-8"), "text/plain; charset=utf-8")
                else:
                    self._send(200, pin_settings(), session=token)
            elif path.endswith("sync"):
                problem = set_sync(body.get("scene"), body.get("group"))
                if problem:
                    self._send(400, problem.encode("utf-8"), "text/plain; charset=utf-8")
                else:
                    self._send(200, scene_list(self._scene(True)["id"]))
            else:
                refused = may_delete(self) if isinstance(body.get("remove"), str) else None
                problem = refused or change_scenes(body)
                if problem:
                    self._send(403 if refused else 502, problem.encode("utf-8"), "text/plain; charset=utf-8")
                else:
                    self._send(200, scene_list(self._scene(True)["id"]))
            return
        if path == "/studio/api/protect":
            if self.command == "GET":
                self._send(200, {"on": bool(protect_record())})
                return
            body = self._json(400) if self.command == "POST" and self._own_page() else None
            problem = "Bad request." if body is None else set_protect(self, body)
            if problem:
                self._send(403, problem.encode("utf-8"), "text/plain; charset=utf-8")
            else:
                self._send(200, {"on": bool(protect_record())})
            return
        if self.command == "DELETE" and path.startswith("/studio/api/my-effects/"):
            refused = may_delete(self)                  # an effect is being deleted
            if refused:
                self._send(403, refused.encode("utf-8"), "text/plain; charset=utf-8")
                return
        studio = path == "/studio" or path.startswith("/studio/")
        if path == "/studio/api/setup/save" and self.command == "POST" and self._own_page():
            current = scene_named(self.headers["X-Scene"]) if "X-Scene" in self.headers else self._scene(True)
            body = self._json(4 * 1024 * 1024)
            self.body_read = None
            try:
                saved = save_setup(current, body)
            except ValueError as err:
                self._send(409, str(err).encode(), "text/plain; charset=utf-8")
                return
            self._send(200, saved)
            return
        else:
            # An explicit selection can disappear while an editor or camera is open.
            # Never redirect that work to the scene another tab happens to be controlling.
            if (self.command == "POST" and path in SYNCED_ACTIONS + ("/api/hide", "/api/favorite", "/api/ends")
                    and not self.headers.get("X-Scene")):
                self._send(409, {"error": "Reload the page and choose the lights again."})
                return
            if "X-Scene" in self.headers:
                scene = scene_named(self.headers["X-Scene"])
                if scene is None:
                    self._send(409, {"error": "This scene is no longer available. Choose the lights again."})
                    return
            else:
                scene = self._scene(studio)
            # Speed is shared directly and is saved on followers after the initiating write succeeds.
            if self.command == "POST" and path in SYNCED_ACTIONS and path != "/api/speed" and self._own_page():
                body = self._json(16384)                # what is chosen on one synced scene is chosen on all
                if path == "/api/playlist" and isinstance(body, dict) and "ids" not in body:
                    guarded = timer_mirror(scene)
                    if isinstance(body.get("list"), str) and isinstance(body.get("on"), bool) and playlist_named(body["list"]):
                        self.current_action = guarded(path, body) or (lambda: False)
                    else:
                        self.current_action = lambda: False
                elif isinstance(body, dict):
                    self.current_action = mirror(scene, path, body)
        # From here on the request is the scene's own: its engine's handler finishes it.
        self.__class__ = scene["engine"].Handler
        getattr(self, "do_" + self.command)()

    def route(self):
        """Every request comes through here. An error that nothing further in dealt with is written to the log in
        full, and the page is told in plain words instead of being left waiting."""
        began, asked = time.monotonic(), (self.command, self.path)
        try:
            self._route()
            if LOG["detail"] and not asked[1].endswith("/api/clientlog"):
                sent = getattr(self, "body_read", b"")
                # what came with it is only written for requests that carry no PIN
                sensitive = re.search(r"/(mobile|pin|protect|unlock|lock)\b", urllib.parse.unquote(asked[1]), re.I)
                with_it = "" if not sent or sensitive else " with " + logbook.safe_text(sent)
                log("%s %s %s%s -> %s in %d ms" % (self.client_address[0], asked[0], logbook.safe_path(asked[1]), with_it, getattr(self, "status_sent", "?"),
                                                 (time.monotonic() - began) * 1000), True, "request")
        except RecoveryError as err:
            log(str(err))
            self.__class__ = Front
            self._send(503, {"error": str(err)})
        except (ConnectionError, TimeoutError):
            log("%s went away before %s %s was answered (%d ms)" % (self.client_address[0], asked[0], logbook.safe_path(asked[1]), (time.monotonic() - began) * 1000), True, "request")
        except OSError:
            log("Could not read or save data for %s %s\n%s" % (self.command, logbook.safe_path(self.path, 200), traceback.format_exc()))
            self.__class__ = Front
            self._send(500, b"Could not read or save the data. Check disk space and file permissions.", "text/plain; charset=utf-8")
        except Exception:
            log("A request failed: %s %s from %s, %d ms in\n%s" % (self.command, logbook.safe_path(self.path, 200), self.client_address[0], (time.monotonic() - began) * 1000, traceback.format_exc()))
            try:
                self.__class__ = Front
                self._send(500, b"Something went wrong on the server. The details are in its log (LED Studio > Advanced > Problem report).", "text/plain; charset=utf-8")
            except Exception:
                pass

    do_GET = do_POST = do_PUT = do_DELETE = route

    def send_response(self, code, message=None):
        self.status_sent = code                         # for the request's line in the detailed log
        BaseHTTPRequestHandler.send_response(self, code, message)

    def log_message(self, fmt, *args):
        # Every change asked of the server is noted (never what was sent with it). Plain reads are left to the
        # detailed log, which has a fuller line for every request (see route()).
        if not LOG["detail"] and self.command in ("POST", "PUT", "DELETE") and not self.path.endswith("/api/clientlog"):
            log("%s %s" % (self.client_address[0], one_line(logbook.safe_path(fmt % args), 300)), where="request")


def hand_back_all(seconds=15):
    """Ends every scene's feed and hands its lights back to their owner, all scenes at once, waiting no longer
    than `seconds` in all."""
    def one(s):
        try:
            s["engine"].shutdown()
        except Exception:
            log("Scene %s could not hand its lights back:\n%s" % (s["id"], traceback.format_exc()))
    threads = [threading.Thread(target=one, args=(s,), daemon=True) for s in list(SCENES)]
    for t in threads:
        t.start()
    end = time.time() + seconds
    for t in threads:
        t.join(max(0.0, end - time.time()))


if __name__ == "__main__":
    if "--clear-pin" in sys.argv[1:]:               # for a forgotten PIN: python3 server.py --clear-pin
        write_json(SETTINGS, dict(settings(clearing_pins=True), pin=None, sessions={}, protect=None))
        print("The PINs have been cleared: the mobile view and LED Studio are open again, and Preset Protection is off.")
        sys.exit(0)
    if "--reset-ports" in sys.argv[1:]:             # for a port that cannot be reached: python3 server.py --reset-ports
        keep_settings(ports=None)
        print("The ports chosen in LED Studio have been forgotten. Restart the server and both pages are back on port %d."
              % saved_ports()[0])
        sys.exit(0)
    if "--show-ports" in sys.argv[1:]:              # for install.sh: the Remote's port, then LED Studio's
        print("%d %d" % saved_ports())
        sys.exit(0)
    open_log()
    try:
        settings()                  # even when a command-line port overrides the saved ports
        remote, studio = saved_ports()
    except RecoveryError as err:
        sys.exit(str(err))
    opened, problem = listen([remote, studio])              # before anything else: if another copy is running, stop here
    if problem and FIXED_PORT is None and (remote, studio) != (DEFAULT_PORT, DEFAULT_PORT):
        print(problem.replace(" Nothing was changed.", "") + " Using port %d for both pages instead." % DEFAULT_PORT, flush=True)
        remote = studio = DEFAULT_PORT
        opened, problem = listen([remote])
    if problem:
        # (said as it is: another copy of LED Studio, or some other program that has the port)
        print(problem.replace(" Nothing was changed.", "") + (" LED Studio is already running." if is_led_studio(remote) or is_led_studio(studio)
              else " Another program is using it. Close that program, or start LED Studio on another port:  server.py --port 8081"), flush=True)
        sys.exit(1)
    PORTS["remote"], PORTS["studio"] = remote, studio
    open_secure(remote)
    try:
        with open(os.path.join(MAIN_DATA, "server.pid"), "w", encoding="utf-8") as f:
            f.write(str(os.getpid()))
    except OSError:
        pass
    try:
        load_scenes()
    except RecoveryError as err:
        sys.exit(str(err))
    for s in SCENES:
        lights = sum(c.leds for c in s["engine"].CONTROLLERS)
        print('Scene "%s": %s' % (s["name"], "%d lights on %d controllers" % (lights, len(s["engine"].CONTROLLERS)) if lights else "not set up yet"), flush=True)
    print("The Remote is on port %d; LED Studio on port %d at /studio/" % (remote, studio), flush=True)
    if SECURE["port"]:
        print("The Remote is also on the secure port %d (https), for mapping the lights with a phone's camera" % SECURE["port"], flush=True)
    else:
        print("No secure port (%s): mapping the lights with a phone's camera will not work" % (SECURE["why"] or "not opened"), flush=True)
    if not any(s["engine"].CONTROLLERS for s in SCENES):
        print("Not set up yet: open /studio/ in a computer's browser and follow the setup.", flush=True)
    # Until it is told to stop: by Ctrl+C, by the system (SIGTERM, as a service is stopped), or by a file named
    # server.stop appearing beside server.pid (how the Windows setup program asks, where there is no such signal).
    # Then every light the feed had borrowed is handed back before the program ends.
    stop_file, leaving = os.path.join(MAIN_DATA, "server.stop"), threading.Event()
    try:
        os.remove(stop_file)
    except OSError:
        pass
    for name in ("SIGTERM", "SIGBREAK"):
        if hasattr(signal, name):
            try:
                signal.signal(getattr(signal, name), lambda *_: leaving.set())
            except (ValueError, OSError):
                pass
    try:
        while not leaving.wait(0.5):
            if os.path.exists(stop_file):
                break
    except KeyboardInterrupt:
        pass
    log("Stopping: handing the lights back")
    hand_back_all()
    for path in (stop_file, os.path.join(MAIN_DATA, "server.pid")):
        try:
            os.remove(path)
        except OSError:
            pass
