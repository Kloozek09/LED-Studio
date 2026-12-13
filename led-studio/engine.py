"""The engine for one scene: one group of lights, with its own designs, playlist, timers and settings.

server.py loads this file once for every scene (each copy gets its own SCENE settings, so nothing is shared
between scenes by accident) and passes each request on to the copy for the scene that phone or browser has chosen.
A scene's engine serves two pages:
  * the mobile view, where people tap a design to play;
  * LED Studio (under /studio/), the 3D simulator and effect editor.

Two kinds of design show up on the mobile view:
  * library designs, sent here by LED Studio and kept in the scene's library folder. They are played by streaming
    the frames to the lights, so nothing is stored on the controllers and switching is instant.
  * effects already stored on the controllers (for example ones saved with the Twinkly app).

Everything the lights show from here is a live feed: this program streams the frames, and they only play while it
is running. It only uses everyday controller requests: log in, read the stored list and the 3D map, choose a
stored effect, switch mode, set brightness, and send live frames. It never stores, deletes or changes anything on
the controllers, and never touches firmware, network settings, grouping, names, the stored layout or LED driver
settings.

SCENE, set by server.py before this file runs:
  id, config (path of this scene's controllers file), layout (path of its 3D mapping), data (folder for its library,
  previews and settings), name() -> its name, scenes() -> every scene as [{id, name}], used_by(ip) -> the name of
  another scene already using that address (or None), alive (False once the scene has been removed),
  synced() -> True while this scene is playing in step with others, mirror(path, body) -> repeat an action on
  the scenes in sync with this one, categories() -> {"categories": [names], "effects": {effect name: [names]}},
  log(text) -> a line for the server's log, hue_keys(bridge address) -> the keys that bridge gave (or None) and
  hue_keep(bridge address, keys) to keep them, scene_mark() -> a fingerprint of every scene's map and place.
"""
import base64
import catalog
import email.utils
import hashlib
import io
import ipaddress
import json
import logbook
import math
import os
import random
import re
import secrets
import shutil
import socket
import sys
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import govee
import hue
import secure
import wiring

HERE = os.path.dirname(os.path.abspath(__file__))


def note(text, detail=False, where=None):
    """Adds to the server's log (log() in server.py), marked with this scene's name and with where in the program
    it was written from. detail=True is only kept while "Detailed logging" is switched on in LED Studio."""
    write = SCENE.get("log")                        # noqa: F821
    if write and (not detail or logbook.STATE["detail"]):
        try:
            write("[%s] %s" % (SCENE["name"](), text), detail, where or logbook.where(1))       # noqa: F821
        except TypeError:                           # a server from before the log said where each line came from
            write("[%s] %s" % (SCENE["name"](), text), detail)       # noqa: F821


CONFIG_PATH = SCENE["config"]                      # noqa: F821  (SCENE is put here by server.py)
try:
    with open(CONFIG_PATH, encoding="utf-8") as f:
        CONFIG = json.load(f)
except (OSError, ValueError):
    CONFIG = {}                                     # not set up yet: LED Studio's setup wizard writes this file
if not isinstance(CONFIG, dict):
    CONFIG = {}

OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))   # always talk to the lights directly
TIMEOUT = 6                 # seconds to wait for a device to answer
RETRY_TIMEOUT = 2.5         # ...and for one that did not answer last time, when health() tries it again

DATA = SCENE["data"]                               # noqa: F821
STUDIO = os.path.join(HERE, "studio")               # LED Studio's page, its effects and the ones made in it
MY_EFFECTS = os.path.join(STUDIO, "my-effects")
LAYOUT = SCENE["layout"]                           # noqa: F821  the lights' 3D mapping: one copy, used by both pages
LAYOUT_BACKUPS = os.path.join(os.path.dirname(os.path.abspath(LAYOUT)), "layout-backups")
PREVIEWS = os.path.join(DATA, "previews")
LIBRARY = os.path.join(DATA, "library")
MEMORY = os.path.join(DATA, "remote-state.json")
os.makedirs(PREVIEWS, exist_ok=True)
os.makedirs(LIBRARY, exist_ok=True)
DESIGN_ID = re.compile(r"^[0-9A-Fa-f-]{8,40}\Z")
MAX_PREVIEW = 3 * 1024 * 1024
MAX_SCRIPT = 300 * 1024
MAX_BACKUP = 400 * 1024 * 1024

# Files the page needs for editing a design on the phone: the effect runner (sent with the script library
# joined on), and the lights' layout.
STATIC = {
    "/effect-worker.js": ("effect-worker.js", "text/javascript; charset=utf-8"),
    "/runtime/Color.js": (os.path.join("runtime", "Color.js"), "text/javascript; charset=utf-8"),
    "/runtime/Frame.js": (os.path.join("runtime", "Frame.js"), "text/javascript; charset=utf-8"),
    "/runtime/Led.js": (os.path.join("runtime", "Led.js"), "text/javascript; charset=utf-8"),
    "/runtime/Compose.js": (os.path.join("runtime", "Compose.js"), "text/javascript; charset=utf-8"),  # Effect Wizard effects
    "/runtime/Presets.js": (os.path.join("runtime", "Presets.js"), "text/javascript; charset=utf-8"),  # the kinds of layer that were effect scripts
    "/layout.json": ("layout.json", "application/json; charset=utf-8"),      # the same file LED Studio edits
    # mapping the lights with the phone's camera: the screen, and the sums that read the film (the Studio's own copy)
    "/mapview.js": ("mapview.js", "text/javascript; charset=utf-8"),
    "/exclusions.js": (os.path.join("studio", "js", "exclusions.js"), "text/javascript; charset=utf-8"),
    "/mapper.js": (os.path.join("studio", "js", "mapper.js"), "text/javascript; charset=utf-8"),
    # the shape a scene's lights are drawn in (the Studio's own copy, so that the phone draws them the same)
    "/shape.js": (os.path.join("studio", "js", "shape.js"), "text/javascript; charset=utf-8"),
}
MAX_DESIGN = 40 * 1024 * 1024
# Sent with the effect runner (effect-worker.js), where effect scripts are run. The browser then lets that
# worker load nothing and connect to nothing: no requests to this server, the lights or the internet.
# 'unsafe-eval' is what lets it run an effect script at all.
WORKER_POLICY = "default-src 'none'; script-src 'unsafe-eval'; connect-src 'none'"
WORKER_LIBRARY = ("Color.js", "Frame.js", "Led.js", "Compose.js", "Presets.js")


def effect_runner(path):
    """effect-worker.js with the script library in front of it, as one file."""
    parts = []
    for name in WORKER_LIBRARY:
        with open(os.path.join(HERE, "runtime", name), "rb") as f:
            parts.append(f.read())
    with open(path, "rb") as f:
        parts.append(f.read())
    return b"\n;\n".join(parts)


def send_runner(handler, path, content_type):
    """Sends the effect runner. It is half a megabyte and asked for afresh for every effect that is drawn, so the
    browser is let keep it: it still asks each time (no-cache), with the mark of the copy it has, and is told in a
    line when that copy is still the one (304). A changed file here changes the mark, so a kept copy is never stale."""
    data = effect_runner(path)
    digest = hashlib.sha1(data).hexdigest()
    # Two marks, both made from what the file holds. Browsers take no ETag from a server that answers as this one
    # does (HTTP/1.0), only a date: so the date sent is not when a file was changed (two versions can share that)
    # but one worked out from the contents, somewhere in the years 2000 to 2022. The browser hands it back as it
    # was given, and it is the same date only for the same contents.
    mark, dated = '"%s"' % digest[:20], email.utils.formatdate(946684800 + int(digest[:10], 16) % 700000000, usegmt=True)
    same = handler.headers.get("If-None-Match") == mark or handler.headers.get("If-Modified-Since") == dated
    handler.send_response(304 if same else 200)
    handler.send_header("ETag", mark)
    handler.send_header("Last-Modified", dated)
    handler.send_header("Cache-Control", "no-cache")
    handler.send_header("Content-Security-Policy", WORKER_POLICY)
    if not same:
        handler.send_header("Content-Type", content_type)
        handler.send_header("Content-Length", str(len(data)))
    handler.end_headers()
    if not same:
        handler.wfile.write(data)


def preview_version(uid):
    """A number that changes when the design's preview changes, or None if it has none."""
    if not uid or not DESIGN_ID.match(uid):
        return None
    try:
        return int(os.path.getmtime(os.path.join(PREVIEWS, uid.upper() + ".json")) * 1000)       # (to the millisecond)
    except OSError:
        return None


class ControllerError(Exception):
    pass


class SignInError(ControllerError):
    """Sign-in failed before the controller could be asked for anything else."""

    def __init__(self, message, status=None, step=None):
        super().__init__(message)
        self.status = status
        self.step = step


class LayoutUnavailable(ControllerError):
    """The controller answered the authenticated layout request with HTTP 404."""


# Gen 1 support adapted from DhKDc's LED Studio PR #5.
def parse_fw_version(text):
    match = re.match(r"^\s*[vV]?(\d{1,5})(?:\.(\d{1,5}))?(?:\.(\d{1,5}))?(?![\d.])", str(text or ""))
    return tuple(int(part or 0) for part in match.groups()) if match else ()


def twinkly_pro(g):
    return (str(g.get("product_code") or "").strip().upper().startswith(("TWPRO", "TWPLUS"))
            or str(g.get("fw_family") or "").strip().upper() in ("P", "AL"))


def is_gen1_gestalt(g):
    if twinkly_pro(g):
        return False
    family = str(g.get("fw_family") or "").strip().upper()
    if family:
        return family == "D"
    try:
        return 0 < int(str(g.get("hardware_version") or "")) < 100
    except ValueError:
        return False


def twinkly_rt_version(g, fw_version="", previous=None):
    """A missing firmware answer must never change a confirmed protocol."""
    if twinkly_pro(g):
        return 3
    gen1 = is_gen1_gestalt(g)
    version = parse_fw_version(fw_version)
    if not version:
        if previous is not None and previous.gen1 == gen1:
            return previous.rt_version
        return 2 if gen1 else 3
    if gen1:
        return 1 if version < (2, 0, 0) else 2
    return 2 if version < (2, 4, 14) else 3


def default_cone_coords(n):
    """A default 3D cone spiral for a controller that does not expose a stored 3D map (such as Gen 1)."""
    if n <= 0:
        return []
    turns = max(4.0, round(n / 25.0))
    coords = []
    denom = max(1, n - 1)
    for i in range(n):
        t = i / denom
        a = t * math.pi * 2.0 * turns
        r = 0.96 * (1.0 - t) + 0.03
        coords += [round(r * math.cos(a), 5), round(t, 5), round(r * math.sin(a), 5)]
    return coords


class Controller:
    GEN1_HTTP_GAP = 0.15
    GEN1_STATUS_TTL = 4.0

    def __init__(self, name, ip, leds=0, bytes_per_led=3, rt_version=3, gen1=False):
        self.name, self.ip, self.leds, self.bytes_per_led = name, ip, leds, bytes_per_led
        self.token = None
        self.gen1 = gen1
        self.rt_version = rt_version
        self._protocol_known = False
        self._last_http = self._token_at = None
        self._status_cache = None
        self.empty_verify = False
        self.lock = threading.RLock()
        self.down = False           # it did not answer last time; health() keeps trying it in the background
        self.wait = TIMEOUT

    def _http(self, method, path, body=None, *, token=None):
        data = body if body is None or isinstance(body, bytes) else json.dumps(body).encode()
        req = urllib.request.Request("http://%s/xled/v1/%s" % (self.ip, path), data=data, method=method)
        if data is not None:
            req.add_header("Content-Type", "application/json")
        # Public requests (including the wizard's gestalt) never need an old session.
        if token:
            req.add_header("X-Auth-Token", token)
        if self.gen1 and self._last_http is not None:
            gap = self.GEN1_HTTP_GAP - (time.monotonic() - self._last_http)
            if gap > 0:
                time.sleep(gap)
        try:
            with OPENER.open(req, timeout=self.wait) as resp:
                reply = json.loads(resp.read().decode() or "{}")
        finally:
            # Record even the initial gestalt, before the generation is known.
            self._last_http = time.monotonic()
        if not isinstance(reply, dict):
            raise ValueError("Expected a controller reply")
        if path == "fw/version" and "code" not in reply and parse_fw_version(reply.get("version")):
            return reply
        if reply.get("code") != 1000:
            code = reply.get("code")
            note("%s (%s) answered %s %s with code %s" % (self.name, self.ip, method, path, code if isinstance(code, int) else "unknown"))
            raise ControllerError("%s refused %s" % (self.name, path))
        return reply

    def _login(self, test_pro=False):
        try:
            self._sign_in(self.empty_verify)
        except SignInError as e:
            if not test_pro or e.step != "verify" or e.status not in (None, 400, 401, 403, 422):
                raise
            # xLights posts the issued token with an empty body at verify. Try the
            # other format once with a fresh session, and still require code 1000.
            note("%s: retrying verification with %s." % (self.ip, "a challenge response" if self.empty_verify else "an empty body"))
            self._sign_in(not self.empty_verify)

    def _sign_in(self, empty_verify):
        self.token = self._token_at = self._status_cache = None
        challenge = base64.b64encode(secrets.token_bytes(32)).decode()
        step = "login"
        try:
            reply = self._http("POST", step, {"challenge": challenge})
            pending = reply.get("authentication_token")
            # A real-time frame needs at least eight decoded bytes. Never pass bad header
            # characters to urllib, whose error message could otherwise include the value.
            if not isinstance(pending, str) or len(base64.b64decode(pending, validate=True)) < 8:
                note("%s (%s) gave no usable session at login" % (self.name, self.ip))
                raise SignInError("The controller gave no usable session at login.")
            # The live feed and setup_save read self.token without taking the request lock.
            # Only verify may use the new session until the controller accepts it.
            step = "verify"
            body = {"challenge-response": reply["challenge-response"]} if "challenge-response" in reply else {}
            self._http("POST", step, b"" if empty_verify else body, token=pending)
        except urllib.error.HTTPError as e:
            note("%s (%s) answered POST %s with HTTP %d" % (self.name, self.ip, step, e.code))
            raise SignInError("The controller refused sign-in at %s (HTTP %d)." % (step, e.code), e.code, step) from e
        except SignInError:
            raise
        except ControllerError as e:
            raise SignInError("The controller refused sign-in at %s." % step, step=step) from e
        except ValueError as e:
            note("%s (%s) gave an invalid reply at %s" % (self.name, self.ip, step))
            raise SignInError("The controller gave an invalid reply at %s." % step) from e
        except OSError as e:
            note("%s (%s) could not complete POST %s (%s)" % (self.name, self.ip, step, type(e).__name__))
            raise
        self._token_at = time.monotonic()
        self.token = pending
        self.empty_verify = empty_verify
        note("%s (%s) signed in with POST login and POST verify (%s)" %
             (self.name, self.ip, "empty body" if empty_verify else "JSON"), detail=True)

    def call(self, method, path, body=None, fresh=False, probe=False, test_pro=False):
        """One request, logging in first if needed and once more if the session has expired.

        A device that did not answer last time (unplugged, out of range) is not asked again from here: the call
        fails at once, so the devices that are there carry on and nobody waits. health() tries it again in the
        background (probe=True) and clears the flag as soon as it answers."""
        if self.down and not probe:
            raise ControllerError("%s is not answering" % self.name)
        with self.lock:
            if self.down and not probe:                 # someone else found out while this call was waiting its turn
                raise ControllerError("%s is not answering" % self.name)
            self.wait = RETRY_TIMEOUT if probe else TIMEOUT
            began = time.monotonic()
            try:
                if fresh or not self.token:
                    self._login(test_pro)
                try:
                    reply = self._http(method, path, body, token=self.token)
                except urllib.error.HTTPError as e:
                    if e.code != 401:
                        raise
                    note("%s (%s) answered %s %s with HTTP 401. Signing in again." % (self.name, self.ip, method, path), detail=True)
                    self._login(test_pro)
                    reply = self._http(method, path, body, token=self.token)
                if self.down:
                    note("%s (%s) is answering again" % (self.name, self.ip))
                self.down = False
                if self.gen1 and method == "POST":
                    self._status_cache = None
                note("%s (%s): %s %s%s took %d ms and said %s" % (self.name, self.ip, method, path, "" if body is None else " " + logbook.safe(body), (time.monotonic() - began) * 1000,
                                                                 logbook.safe(reply, 300)), detail=True)
                return reply
            except ControllerError:
                self.down = False                       # it answered, even if it said no (noted in _http)
                raise
            except urllib.error.HTTPError as e:
                self.down = False
                if e.code == 401:
                    self.token = self._token_at = self._status_cache = None
                note("%s (%s) answered %s %s with HTTP %s" % (self.name, self.ip, method, path, e.code))
                if e.code == 404 and path == "led/layout/full":
                    raise LayoutUnavailable("%s has no stored map (HTTP 404)" % self.name) from e
                raise ControllerError("%s refused %s (HTTP %d)" % (self.name, path, e.code))
            except Exception as e:      # unreachable, timed out, bad reply
                self.token = self._token_at = self._status_cache = None
                if not self.down:       # said once, not every time it is tried again
                    note("%s (%s) has stopped answering: %s %s failed after %d ms with %s: %s" % (
                        self.name, self.ip, method, path, (time.monotonic() - began) * 1000, e.__class__.__name__, e))
                self.down = True
                raise ControllerError("%s is not answering" % self.name)

    # ----- what the rest of the engine asks of a device. A Hue area (HueArea, below) answers the same questions. -----
    kind = "twinkly"

    def ready(self):
        """True when frames can be sent to it."""
        return bool(self.token)

    def go_live(self):
        """Puts it in the mode where it shows the frames it is sent."""
        if self.rt_version == 1 and self.leds > 255:
            raise ControllerError("%s has more than the 255 LEDs supported by UDP v1." % self.name)
        recent = self.gen1 and self.token and self._token_at is not None and time.monotonic() - self._token_at < 600
        self.call("POST", "led/mode", {"mode": "rt"}, fresh=not recent)

    def send(self, sock, block):
        """One frame: its LEDs' bytes, cut into the pieces the device takes."""
        signed_in = self.token                      # read once: a sign-in going on elsewhere may clear it
        if not signed_in:
            return
        token = base64.b64decode(signed_in)[:8]
        try:
            if self.rt_version == 1:
                count, remainder = divmod(len(block), self.bytes_per_led)
                if remainder or count > 255:
                    raise ControllerError("%s needs a complete UDP v1 frame of at most 255 LEDs." % self.name)
                sock.sendto(b"\x01" + token + bytes([count]) + block, (self.ip, 7777))
                return
            if self.rt_version == 2:
                sock.sendto(b"\x02" + token + b"\x00" + block, (self.ip, 7777))
                return
            for frag, off in enumerate(range(0, len(block), 900)):
                sock.sendto(b"\x03" + token + b"\x00\x00" + bytes([frag]) + block[off:off + 900], (self.ip, 7777))
        except OSError:
            pass                                    # this machine's own network dropped for a moment: carry on

    def mode(self):
        """What it is doing: "rt" (showing the live feed), "movie" (its own effect), "off"..."""
        return self.call("GET", "led/mode").get("mode")

    live_mode = mode                                # asked now and then while streaming: anything but "rt" ends the feed

    def set_mode(self, mode):
        self.call("POST", "led/mode", {"mode": mode})

    def end_live(self):
        """Prevent automatic fallback to an unmasked movie when we still own the live feed."""
        if getattr(self, "excluded", ()) and self.ready() and self.mode() == "rt":
            self.set_mode("off")

    def set_brightness(self, value):
        self.call("POST", "led/out/brightness", {"mode": "enabled", "type": "A", "value": value})

    def status(self, lead):
        """Its mode and the effects stored on it; the leader of a group also says how bright the group is."""
        if not self.gen1:
            return self._read_status(lead)
        # Coalesce simultaneous polls. A flash must not wait for HTTP, even on a cold cache.
        with self.lock:
            if self.down:
                raise ControllerError("%s is not answering" % self.name)
            if self._flashing():
                cached = self._status_cache[2] if self._status_cache else {"movies": []}
                return dict(cached, mode={"mode": "rt"})
            ttl = 15 if STREAMER.feeding() else self.GEN1_STATUS_TTL
            if self._status_cache:
                at, was_lead, info = self._status_cache
                if (not lead or was_lead) and time.monotonic() - at < ttl:
                    return dict(info)
            info = self._read_status(lead)
            self._status_cache = (time.monotonic(), lead, dict(info))
            return info

    def _flashing(self):
        thread = MAPPING.get("thread")
        return (thread and thread.is_alive() and MAPPING.get("kind") == "flash"
                and self in MAPPING.get("controllers", ()))

    def _read_status(self, lead):
        info = {"mode": self.call("GET", "led/mode"), "movies": []}
        # Not every model of controller keeps effects of its own or reports a brightness. One that answers but
        # refuses either question is still a working device; only one that has stopped answering is a problem.
        if not self.gen1:
            try:
                info["movies"] = self.call("GET", "movies").get("movies", [])
            except ControllerError:
                if self.down:
                    raise
        if lead:
            try:
                info["brightness"] = self.call("GET", "led/out/brightness")
            except ControllerError:
                if self.down:
                    raise
        return info

    def probe(self):
        """Tries a device that stopped answering. Raises if it is still away."""
        self.call("GET", "led/mode", probe=True)

    def check(self):
        """Asked now and then while nothing plays: is it still there? One that is not gets marked as away."""
        if self.gen1 and (self._flashing() or (self._last_http is not None and time.monotonic() - self._last_http < 10)):
            return
        self.call("GET", "led/mode")

    def play_stored(self, uid):
        """Plays an effect that the lights' own app stored on the device."""
        if self.gen1:
            raise ControllerError("%s (Gen 1) cannot list stored effects. Choose a Studio effect." % self.name)
        movies = self.call("GET", "movies").get("movies", [])
        match = next((m for m in movies if m.get("unique_id") == uid), None)
        if match is None:
            raise ControllerError("%s does not have that effect stored" % self.name)
        self.call("POST", "movies/current", {"id": match["id"]})
        self.call("POST", "led/mode", {"mode": "movie"})

    def describe(self):
        """A line for the problem report: what the device says it is, asked just now."""
        if self.down:
            return "NOT answering"
        try:
            with self.lock:
                g = self._http("GET", "gestalt")
        except Exception as e:
            return "did not say what it is (%s: %s)" % (e.__class__.__name__, e)
        protocol = ("Gen 1, " if self.gen1 else "") + "UDP v%d" % self.rt_version
        return ("answering (" + protocol + "). It says: product %s, family %s, hardware %s, %s lights, %s, %s bytes a light, %s frames a second, room for %s frames"
                % tuple(str(g.get(k, "?"))[:40] for k in ("product_code", "fw_family", "hardware_version", "number_of_led", "led_profile",
                                                           "bytes_per_led", "frame_rate", "movie_capacity")))


# ---------- Hue: an entertainment area on a bridge, as one device ----------
# Its address is "<the bridge's address>#<the area's id>", so two areas on one bridge are two devices. Each channel
# of the area (a bulb, or one stretch of a strip that shows several colors) is one light. The keys the bridge
# gave are kept by server.py for the whole server (SCENE["hue_keys"]), never in a scene's own files.

def is_hue(address):
    return isinstance(address, str) and "#" in address


class HueArea:
    kind = "hue"

    def __init__(self, name, address, leds, channels=None):
        self.name, self.ip, self.leds, self.bytes_per_led = name, address, leds, 3
        self.bridge_ip, self.area = address.split("#", 1)
        self.channels = [int(c) for c in channels] if channels else list(range(leds))
        self.token = None                           # (a sign-in is a thing of the other kind of device)
        self.lock = threading.Lock()
        self.down = False
        self.stream = None
        self.broken = None                          # a stream that stopped working; its lights are still to be put back
        self.level = None                           # brightness, 0 to 1; read from this scene's memory when first needed

    def _bridge(self):
        keys = SCENE["hue_keys"](self.bridge_ip)    # noqa: F821
        if not keys:
            raise ControllerError("%s: this server has not been let in to its bridge. Set these lights up again." % self.name)
        return hue.Bridge(self.bridge_ip, keys["key"], keys["client_key"])

    def _kept(self):
        """Where the lights' own settings are kept while a stream runs, in case the server stops without putting them back."""
        return os.path.join(DATA, "hue-before-%s.json" % re.sub(r"[^A-Za-z0-9-]", "", self.area)[:40])

    # What is kept there: {"lights": {light id: its settings}}. When some lights could not be put back at the end
    # of a stream, only those stay in it, with "left": the moment they were left. They are put back at the end of
    # the next stream, unless that is more than KEPT_FOR later: by then their owner will have set them some other
    # way, and old settings must not come back from nowhere.
    KEPT_FOR = 12 * 3600

    def _read_kept(self):
        """The lights' settings kept from an earlier stream that never put them back, or None."""
        try:
            with open(self._kept(), encoding="utf-8") as f:
                kept = json.load(f)
        except (OSError, ValueError):
            return None
        if not isinstance(kept, dict):
            return None
        if "lights" not in kept:                    # as written by earlier versions: the settings alone
            return kept
        lights, left = kept.get("lights"), kept.get("left")
        if not isinstance(lights, dict):
            return None
        if isinstance(left, (int, float)) and not 0 <= time.time() - left <= self.KEPT_FOR:
            self._forget_kept()
            return None
        return lights

    def _write_kept(self, lights, left=None):
        kept = {"lights": lights}
        if left is not None:
            kept["left"] = left
        try:
            with open(self._kept() + ".tmp", "w", encoding="utf-8") as f:
                json.dump(kept, f)
            swap_in(self._kept() + ".tmp", self._kept())
        except OSError:
            pass

    def _forget_kept(self):
        try:
            os.remove(self._kept())
        except OSError:
            pass

    def _put_back_done(self, before, failed):
        """After the lights were put back: nothing more to remember, or only the ones that could not be."""
        if failed:
            note("%s: %d of its lights could not be put back as they were" % (self.name, len(failed)))
            self._write_kept({k: v for k, v in before.items() if k in failed}, left=time.time())
        else:
            self._forget_kept()

    @staticmethod
    def _drop(stream):
        """Closes what is left of a stream that no longer works, without a word to the bridge."""
        try:
            if stream is not None and stream.link is not None:
                stream.link.close()
                stream.link = None
        except Exception:
            pass

    def ready(self):
        return self.stream is not None

    def go_live(self):
        with self.lock:
            if self.stream is not None:
                return
            self._drop(self.broken)
            self.broken = None
            noted_now = False
            try:
                bridge = self._bridge()
                kept = self._read_kept()            # an earlier stream never put these back: they are still theirs
                before = bridge.light_states(self.area)
                if kept:
                    before.update({k: v for k, v in kept.items() if k in before})
                else:
                    noted_now = True
                self._write_kept(before)
                self.stream = hue.Stream(bridge, self.area, before)
                if self.down:
                    note("%s (%s) is answering again" % (self.name, self.bridge_ip))
                self.down = False
            except hue.HueError as e:
                if noted_now:                       # the stream never started, so there is nothing to put back
                    self._forget_kept()
                if not self.down:
                    note("%s (%s) could not start: %s" % (self.name, self.bridge_ip, e))
                self.down = True
                raise ControllerError("%s: %s" % (self.name, e))

    def send(self, sock, block):
        stream = self.stream
        if stream is None:
            return
        if self.level is None:
            self.level = number(recall().get("level", 100), 100, 1, 100) / 100.0
        k = self.level
        try:
            stream.send([(ch, int(block[i * 3] * k), int(block[i * 3 + 1] * k), int(block[i * 3 + 2] * k)) for i, ch in enumerate(self.channels)])
        except Exception as e:                      # the connection has gone: health() opens it again
            note("%s (%s): the stream broke (%s)" % (self.name, self.bridge_ip, e.__class__.__name__))
            self.broken, self.stream = stream, None     # kept, so that its lights are still put back when the feed ends
            self.down = True

    def mode(self):
        return "rt" if self.stream is not None else "off"      # not streaming means the lights are their owner's again

    def live_mode(self):
        """While streaming: is the area still this program's? Another app, or its owner, may have taken it back."""
        stream = self.stream
        try:
            return "rt" if stream is not None and stream.ours() else "movie"
        except hue.HueError as e:
            raise ControllerError("%s: %s" % (self.name, e))

    def set_mode(self, mode):
        if mode != "rt":
            self.end_live()

    def lost(self):
        """True if the bridge has ended this stream by itself (it does when no frame reaches it for a while) and
        nothing else is streaming to the area."""
        stream = self.stream
        if stream is None:
            return False
        try:
            return not stream.bridge.area_status(self.area)[0]
        except hue.HueError:
            return False

    def let_go(self):
        """Drops a stream that no longer works, so that go_live() opens a new one. Its lights are still to be put back."""
        with self.lock:
            if self.stream is not None:
                self.broken, self.stream = self.stream, None

    def end_live(self):
        """Ends the stream and puts every light back as it was before it started."""
        with self.lock:
            stream, self.stream, broken, self.broken = self.stream, None, self.broken, None
            stream = stream or broken
            try:
                if stream is not None:
                    before = dict(stream.before)
                    self._put_back_done(before, stream.close())
                    return
                # No stream now, but one broke earlier and could not be opened again: its lights are still
                # showing the last colors they were sent.
                before = self._read_kept()
                if before:
                    self._put_back_done(before, hue.release(self._bridge(), self.area, before))
            except Exception as e:
                note("%s: the stream did not close cleanly (%s: %s)" % (self.name, e.__class__.__name__, e))

    def put_back_after_a_crash(self):
        """If the server stopped while streaming, the lights are still showing the last colors: put them back."""
        before = self._read_kept()
        if not before:
            return
        try:
            failed = hue.release(self._bridge(), self.area, before)
            note("%s: put its lights back as they were before the server last stopped%s" % (self.name, " (%d could not be)" % len(failed) if failed else ""))
            self._put_back_done(before, failed)
        except (ControllerError, hue.HueError, OSError) as e:
            note("%s: could not put its lights back yet (%s)" % (self.name, e))

    def set_brightness(self, value):
        self.level = value / 100.0
        remember(level=value)

    def status(self, lead):
        if self.down:
            raise ControllerError("%s is not answering" % self.name)
        if self.level is None:
            self.level = number(recall().get("level", 100), 100, 1, 100) / 100.0
        return {"mode": {"mode": self.mode()}, "movies": [], "brightness": {"mode": "enabled", "value": int(round(self.level * 100))}}

    def probe(self):
        if hue.bridge_info(self.bridge_ip) is None:
            raise ControllerError("%s is not answering" % self.name)
        self.let_go()                               # whatever stream there was has long been dropped by the bridge
        self.down = False

    def check(self):
        """Asked now and then while nothing plays: is its bridge still there?"""
        if hue.bridge_info(self.bridge_ip) is None:
            if not self.down:
                note("%s: its bridge (%s) has stopped answering" % (self.name, self.bridge_ip))
            self.down = True
            raise ControllerError("%s is not answering" % self.name)

    def play_stored(self, uid):
        raise ControllerError("%s does not have that effect stored" % self.name)

    def describe(self):
        info = hue.bridge_info(self.bridge_ip)
        if info is None:
            return "its bridge is NOT answering"
        try:
            area = next((a for a in self._bridge().areas() if a["id"] == self.area), None)
        except (ControllerError, hue.HueError) as e:
            return "bridge %s (%s) answers, but: %s" % (info["name"], info["model"], e)
        if area is None:
            return "bridge %s (%s) answers, but the entertainment area is no longer on it" % (info["name"], info["model"])
        return "an entertainment area on bridge %s (%s): %d channels now, %s; channel ids %s" % (
            info["name"], info["model"], len(area["channels"]), "being streamed to" if area["active"] else "idle", self.channels)


# ---------- Govee: one light on the home network, as one device ----------
# A light takes a color for each of a number of sections along its length and shades between them. It does not
# say how many sections it has, so that number is chosen when it is set up. It is laid out straight; its real shape is given in the Scene Builder.
# When the feed stops the light goes back by itself to whatever it was showing in its own app.

class GoveeLight:
    kind = "govee"
    GAP = 0.045                                     # the least time between frames: these lights take about twenty a second
    # "Frame-by-frame mode on" is said once, when the light is taken into the feed. Saying it again while frames are
    # flowing makes the light blink off and on (seen on a real H7076, December 2026), and is not needed: the light
    # stays in the mode for as long as frames keep coming. A light that has left the mode all the same (its owner
    # picked something in the Govee app) says so when asked, which is what live_mode() is for.

    def __init__(self, name, ip, leds, sku=""):
        self.name, self.ip, self.leds, self.bytes_per_led = name, ip, leds, 3
        self.sku = sku
        # How many colors it is sent in a frame. More than `leds` for a strip that has been cut short: the light
        # still spreads a frame over all the sections it was made with, so the ones that are gone are sent dark.
        # Fewer than `leds` for a light mapped LED by LED (a net of 160) that takes fewer colors in a frame: the
        # light spreads each color over an even run of its LEDs, so each is sent the average of its run.
        self.frame = leds
        self.runs = None                            # [(first, past the last)] LED of each color, when fewer
        self.blend = None
        self.token = None                           # (a sign-in is a thing of another kind of device)
        self.lock = threading.Lock()
        self.down = False
        self.live = False
        self.was_on = True
        self.sent = 0.0
        self.level = None                           # brightness, 0 to 1; read from this scene's memory when first needed
        self.dimmer = (None, None)
        self.gap = None                             # the least time between frames for this model; looked up when first fed
        self.missed = 0                             # status questions in a row that went unanswered while being fed

    def ready(self):
        return self.live

    def go_live(self):
        with self.lock:
            try:
                if not self.live:
                    before = govee.how_set(self.ip)
                    if before is None:
                        raise govee.GoveeError("it is not answering. Check it is switched on, and that LAN Control is on for it in the Govee Home app.")
                    # Was it off? Then it goes off again afterwards. That is kept on file too, so that it is still
                    # known if the server stops without handing the light back.
                    left_on = self._kept_off()
                    self.was_on = before["on"] and not left_on
                    if not self.was_on:
                        self._keep_off(True)
                    # Switched on whatever it says: a light can say "on" and be dark (seen on a real one), and
                    # telling a light that is on to switch on changes nothing.
                    govee.command(self.ip, "turn", {"value": 1})
                    time.sleep(0.3)
                    govee.live(self.ip, True)
                self.live = True
                if self.down:
                    note("%s (%s) is answering again" % (self.name, self.ip))
                self.down = False
            except govee.GoveeError as e:
                self.live = False
                if not self.down:
                    note("%s (%s) could not start: %s" % (self.name, self.ip, e))
                self.down = True
                raise ControllerError("%s: %s" % (self.name, e))

    def send(self, sock, block):
        if not self.live:
            return
        now = time.monotonic()
        if self.gap is None:                        # some models cannot take frames as fast as others
            self.gap = (GOVEE_KNOWN.get(self.sku) or {}).get("gap", self.GAP)
        if now - self.sent < self.gap:
            return
        self.sent = now
        if self.level is None:
            self.level = number(recall().get("level", 100), 100, 1, 100) / 100.0
        if self.level < 0.995:
            if self.dimmer[0] != self.level:
                self.dimmer = (self.level, bytes(int(v * self.level) for v in range(256)))
            block = bytes(block).translate(self.dimmer[1])
        if self.frame > self.leds:
            block = bytes(block) + bytes(3 * (self.frame - self.leds))
        elif self.frame < self.leds:
            block = self.squeezed(block)
        if self.blend is None:                          # some kinds want their colors as they are, not shaded into each other
            self.blend = catalog.fact("govee", self.sku, "blend") is not False
        try:
            # Shading between adjacent sections would bleed into a section that must stay dark.
            blend = self.blend and not getattr(self, "excluded", ()) and not locating(self)
            sock.sendto(govee.live_text(govee.frame(block, blend, most=self.frame)), (self.ip, govee.COMMAND_PORT))
        except OSError:
            pass                                    # this machine's own network dropped for a moment: carry on

    def squeezed(self, block):
        """A frame of `leds` colors made `frame` colors: each the average of the run of LEDs the light gives it."""
        if self.runs is None or len(self.runs) != self.frame:
            self.runs = [(j * self.leds // self.frame, (j + 1) * self.leds // self.frame) for j in range(self.frame)]
        raw, out = bytes(block), bytearray(3 * self.frame)
        for j, (first, past) in enumerate(self.runs):
            many = max(1, past - first)
            for c in range(3):
                out[3 * j + c] = sum(raw[3 * first + c:3 * past:3]) // many
        return bytes(out)

    def mode(self):
        return "rt" if self.live else "off"         # not being fed means the light is its owner's again

    def live_mode(self):
        """While feeding it: is the light still in the frame-by-frame mode? Its owner may have picked something
        in the Govee app. A light that does not answer this question is taken to be, as long as it answers at all."""
        try:
            state = govee.live_state(self.ip)
            if state is None and govee.how_set(self.ip) is None:
                # A light that is busy showing frames can let a question go by. Only several misses in a row
                # (about half a minute) mean it has really gone.
                self.missed += 1
                if self.missed < 3:
                    return "rt"
                if not self.down:
                    note("%s (%s) has stopped answering" % (self.name, self.ip))
                self.down = True
                raise ControllerError("%s is not answering" % self.name)
            self.missed = 0
        except govee.GoveeError as e:
            raise ControllerError("%s: %s" % (self.name, e))
        return "movie" if state is False else "rt"

    def set_mode(self, mode):
        if mode != "rt":
            self.end_live()

    def end_live(self):
        """Hands the light back: out of the frame-by-frame mode, and off again if it was off before."""
        with self.lock:
            if not self.live:
                return
            self.live = False
            self.missed = 0
            try:
                # A light still busy with the last frames can miss this, so it is said until the light agrees
                # (or, for a model that does not say, a few times).
                for attempt in range(4):
                    time.sleep(0.25)
                    govee.live(self.ip, False)
                    if govee.live_state(self.ip, 0.8) is False:
                        break
                if not self.was_on:
                    govee.command(self.ip, "turn", {"value": 0})
                self._keep_off(False)
            except govee.GoveeError as e:
                note("%s (%s) could not be handed back cleanly: %s" % (self.name, self.ip, e))

    def _kept(self):
        """Where it is noted that this light was off before the feed switched it on."""
        return os.path.join(DATA, "govee-was-off-%s.json" % re.sub(r"[^0-9A-Za-z]", "-", self.ip)[:40])

    def _kept_off(self):
        """True if a feed switched this light on and the server then stopped without handing it back. Only for
        half a day: after that its owner will have set it as they want it."""
        try:
            return 0 <= time.time() - os.path.getmtime(self._kept()) <= 12 * 3600
        except OSError:
            return False

    def _keep_off(self, on):
        try:
            if on:
                with open(self._kept(), "w", encoding="utf-8") as f:
                    json.dump({"was": "off", "since": time.time()}, f)
            elif os.path.exists(self._kept()):
                os.remove(self._kept())
        except OSError:
            pass

    def put_back_after_a_crash(self):
        """If the server stopped while feeding a light that had been off, the light is still on: off it goes again."""
        if not self._kept_off():
            self._keep_off(False)
            return
        try:
            govee.live(self.ip, False)
            time.sleep(0.3)
            govee.command(self.ip, "turn", {"value": 0})
            self._keep_off(False)
            note("%s: switched off again, as it was before the server last stopped" % self.name)
        except govee.GoveeError as e:
            note("%s: could not be switched off again yet (%s)" % (self.name, e))

    def set_brightness(self, value):
        self.level = value / 100.0
        remember(level=value)

    def status(self, lead):
        if self.down:
            raise ControllerError("%s is not answering" % self.name)
        if self.level is None:
            self.level = number(recall().get("level", 100), 100, 1, 100) / 100.0
        return {"mode": {"mode": self.mode()}, "movies": [], "brightness": {"mode": "enabled", "value": int(round(self.level * 100))}}

    def probe(self):
        try:
            answered = govee.how_set(self.ip) is not None
        except govee.GoveeError:
            answered = False
        if not answered:
            raise ControllerError("%s is not answering" % self.name)
        self.live = False                           # it has been away: it will have dropped out of the mode
        self.down = False

    def check(self):
        """Asked now and then while nothing plays: is it still there?"""
        try:
            answered = govee.how_set(self.ip) is not None
        except govee.GoveeError:
            answered = False
        if not answered:
            if not self.down:
                note("%s (%s) has stopped answering" % (self.name, self.ip))
            self.down = True
            raise ControllerError("%s is not answering" % self.name)

    def play_stored(self, uid):
        raise ControllerError("%s does not have that effect stored" % self.name)

    def describe(self):
        try:
            how, mode = govee.how_set(self.ip), None
            if how is not None:
                mode = govee.live_state(self.ip)
        except govee.GoveeError as e:
            return "a Govee %s; %s" % (self.sku or "light", e)
        if how is None:
            return "a Govee %s: NOT answering" % (self.sku or "light")
        return "a Govee %s: answering, %s, brightness %s; frame-by-frame mode: %s" % (
            self.sku or "light", "on" if how["on"] else "off", how["brightness"], {True: "on", False: "off", None: "it does not say"}[mode])


# How far apart the lights of a string or strip are, in centimetres: the Scene Builder needs it to draw a string at
# its real length and to bend it without stretching it. It comes from the model info database (catalog.json) for the
# kinds that are in it; for the rest it is asked in the Setup Wizard and kept with the device ("spacing" in
# config.json).
SPACING_RANGE = (0.2, 200.0)


def tidy_spacing(value):
    """A distance between lights in centimetres, or None if it is not a sensible one."""
    try:
        cm = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return round(cm, 2) if SPACING_RANGE[0] <= cm <= SPACING_RANGE[1] else None


def selectable_count(c):
    """Independently addressable colors, excluding any padding for a cut strip."""
    return min(c.leds, getattr(c, "frame", 0) or c.leds)


def led_ranges(ranges, count):
    """Merge touching or overlapping one-based, inclusive ranges in device order."""
    valid = []
    for pair in ranges if isinstance(ranges, (list, tuple)) else ():
        if (isinstance(pair, (list, tuple)) and len(pair) == 2 and all(type(v) is int for v in pair)
                and 1 <= pair[0] <= pair[1] <= count):
            valid.append(tuple(pair))
    out = []
    for first, last in sorted(valid):
        if out and first <= out[-1][1] + 1:
            out[-1] = (out[-1][0], max(last, out[-1][1]))
        else:
            out.append((first, last))
    return tuple(out)


def led_span(c, first, last):
    # Same partition as GoveeLight.squeezed and map_runs, including unevenly sized groups.
    count = selectable_count(c)
    return (first - 1) * c.leds // count, last * c.leds // count


def set_excluded(c, ranges):
    width = c.bytes_per_led
    spans = [led_span(c, first, last) for first, last in ranges]
    c.blackouts = tuple((a * width, b * width, bytes((b - a) * width)) for a, b in spans)
    c.excluded = ranges


def make_controller(entry):
    """The device a line of the controllers file describes."""
    if entry.get("kind") == "govee":
        device = GoveeLight(str(entry["name"]), str(entry["ip"]), int(entry.get("leds", 0)), str(entry.get("sku") or ""))
        sent = int(entry.get("frame") or 0)
        # fewer than its LEDs: a light mapped LED by LED that takes fewer colors; more: a strip cut short
        device.frame = sent if 0 < sent < device.leds else max(device.leds, min(255, sent))
    elif is_hue(str(entry["ip"])):
        device = HueArea(str(entry["name"]), str(entry["ip"]), int(entry.get("leds", 0)), entry.get("channels"))
    else:
        device = Controller(str(entry["name"]), str(entry["ip"]), int(entry.get("leds", 0)), 4 if int(entry.get("bytes", 3)) == 4 else 3)
        device.empty_verify = entry.get("emptyVerify") is True
        device.gen1 = entry.get("gen1") is True
        protocol = entry.get("rt_version")
        device.rt_version = protocol if type(protocol) is int and protocol in (1, 2) else (2 if device.gen1 else 3)
    device.spacing = tidy_spacing(entry.get("spacing")) or 0        # the distance between its lights, where it was told
    device.uid = str(entry.get("uid") or "")[:80]                   # what the device calls itself, wherever on the network it is
    set_excluded(device, led_ranges(entry.get("excluded"), selectable_count(device)))
    return device


def controllers_in(config):
    """The controllers a config file lists. An entry that makes no sense is left out, not allowed to stop the server."""
    out = []
    listed = config.get("controllers")
    for c in listed if isinstance(listed, list) else []:
        try:
            out.append(make_controller(c))
        except (KeyError, ValueError, TypeError, AttributeError):
            sys.stderr.write("config.json: left out a controller that could not be read: %r%s" % (c, chr(10)))
    return out


CONTROLLERS = controllers_in(CONFIG)
FRAME_SIZES = [c.leds * c.bytes_per_led for c in CONTROLLERS]      # the group's leader comes first
ACTION = threading.Lock()                 # one change at a time, even if two phones tap together
POOL = ThreadPoolExecutor(max_workers=8)

# ---------- ways of changing from one design to the next ----------
TRANSITIONS = ["fade", "rise", "fall", "spin", "spiral", "sparkle", "random"]


def transition_queues():
    """For each kind of wipe: every LED's place in the queue (0 changes first, 1 last), one list per controller.
    Worked out from the tree's layout; without it only the plain fade is available."""
    try:
        with open(LAYOUT, encoding="utf-8") as f:
            layout = json.load(f)
        coords, devices = layout["coords"], layout["devices"]
        if len(devices) != len(CONTROLLERS):
            return {}
        xs, ys, zs = sorted(coords[0::3]), sorted(coords[1::3]), sorted(coords[2::3])
        cx, cz = xs[len(xs) // 2], zs[len(zs) // 2]                       # the trunk
        lo, hi = ys[int(len(ys) * 0.01)], ys[int(len(ys) * 0.99)]
        rng = random.Random(2512)
        queues = {"rise": [], "fall": [], "spin": [], "spiral": [], "sparkle": []}
        for c, d in zip(CONTROLLERS, devices):          # same controllers, in the same order, as the layout
            if int(d["leds"]) != c.leds:
                return {}
            rise, spin = [], []
            for j in range(c.leds):
                i = int(d["offset"]) + j
                rise.append(min(1.0, max(0.0, (coords[3 * i + 1] - lo) / ((hi - lo) or 1))))
                spin.append((math.atan2(coords[3 * i + 2] - cz, coords[3 * i] - cx) / (2 * math.pi)) % 1.0)
            queues["rise"].append(rise)
            queues["fall"].append([1 - h for h in rise])
            queues["spin"].append(spin)
            queues["spiral"].append([(a + 2 * h) % 1.0 for a, h in zip(spin, rise)])
            queues["sparkle"].append([rng.random() for _ in rise])
        return queues
    except (OSError, ValueError, KeyError, IndexError, TypeError):
        return {}


QUEUES = transition_queues()


def wipe(old, new, queue, part, per, sparkle):
    """Blends two designs LED by LED: each LED changes when the wipe reaches its place in the queue, with a
    bright edge where the change is happening."""
    soft = 0.14 if sparkle else 0.22
    edge = part * (1 + soft)
    glow = 120 if sparkle else 45
    out = bytearray(old)
    for j, place in enumerate(queue):
        w = (edge - place) / soft
        if w <= 0:
            continue
        o = j * per
        if w >= 1:
            out[o:o + per] = new[o:o + per]
            continue
        wi = int(w * 256)
        keep, flash = 256 - wi, int(math.sin(math.pi * w) * glow)
        for k in range(o, o + per):
            v = ((old[k] * keep + new[k] * wi) >> 8) + flash
            out[k] = 255 if v > 255 else v
    return bytes(out)


def on_all(fn, controllers=None):
    """Runs fn(controller) on several controllers at once; returns (results, list of error messages)."""
    controllers = CONTROLLERS if controllers is None else controllers
    futures = [(c, POOL.submit(fn, c)) for c in controllers]
    results, errors = {}, []
    for c, fut in futures:
        try:
            results[c] = fut.result()
        except ControllerError as e:
            errors.append(str(e))
    return results, errors


# ---------- what the tree is made of, and finding the ends of its strings ----------
ENDS_ID = "ENDS"            # not a design id, so it can never be mistaken for one in the library
PREVIEW_ID = "PREVIEW"      # what LED Studio is trying out on the tree; held in memory, never in the library
PREVIEW = {"design": None, "beat": 0.0, "since": 0.0}
END_LEDS = 3                # how many lights to light at the far end of each strand
# name, the color as the page shows it, and the values sent to the lights for it
END_COLORS = [("red", "#ff3b30", (255, 0, 0)), ("green", "#30d158", (0, 255, 0)), ("blue", "#3b82ff", (0, 19, 255)),
               ("yellow", "#ffc400", (255, 122, 0)), ("pink", "#ff4fb0", (255, 0, 93)), ("cyan", "#32d7d7", (0, 176, 176))]


def tree_devices():
    """Each controller: what it is and how its string is split into strands (from the tree's layout).
    A controller with two or more strands gets a color for finding its ends; a single piece such as the
    star does not need one."""
    try:
        with open(LAYOUT, encoding="utf-8") as f:
            layout = json.load(f)
        described, strings = layout.get("devices") or [], layout.get("strings") or []
    except (OSError, ValueError, AttributeError, TypeError):
        described, strings = [], []
    out, offset, used = [], 0, 0
    for i, c in enumerate(CONTROLLERS):
        try:
            d = described[i] if len(described) == len(CONTROLLERS) and int(described[i]["leds"]) == c.leds else None
            strands = [(int(a) - offset, int(n)) for a, n in strings if offset <= int(a) < offset + c.leds] if d else []
            strands = [(a, n) for a, n in strands if n > 0 and a + n <= c.leds]
        except (KeyError, ValueError, TypeError):
            d, strands = None, []
        item = {"name": c.name, "product": str((d or {}).get("product") or ""), "leds": c.leds,
                "kind": "RGBW" if c.bytes_per_led == 4 else "RGB", "strands": strands, "color": None}
        if len(strands) >= 2:
            item["color"] = END_COLORS[used % len(END_COLORS)]
            used += 1
        out.append(item)
        offset += c.leds
    return out


TREE = tree_devices()


def ends_design():
    """A still picture: everything dark except the last few lights of each strand, one color per string."""
    data, starts = bytearray(), []
    for c, d in zip(CONTROLLERS, TREE):
        block = bytearray(c.leds * c.bytes_per_led)
        if d["color"]:
            for first, count in d["strands"]:
                for j in range(max(first, first + count - END_LEDS), first + count):
                    o = j * c.bytes_per_led + (1 if c.bytes_per_led == 4 else 0)     # four-color strings take white first
                    block[o:o + 3] = bytes(d["color"][2])
        starts.append(len(data))
        data += block
    return {"id": ENDS_ID, "frames": 1, "fps": 4.0, "data": bytes(data), "starts": starts}


# ---------- the library: designs kept here and played by streaming ----------

def library_designs():
    out = []
    for name in os.listdir(LIBRARY):
        if not name.endswith(".json"):
            continue
        try:
            with open(os.path.join(LIBRARY, name), encoding="utf-8") as f:
                meta = json.load(f)
            # a design made for a different set of lights (before the setup was changed) is left out: it cannot play here
            if os.path.getsize(os.path.join(LIBRARY, meta["id"] + ".bin")) == int(meta["frames"]) * sum(FRAME_SIZES) > 0:
                out.append(meta)
        except (OSError, ValueError, KeyError, TypeError):
            continue
    return sorted(out, key=lambda m: m.get("name", "").lower())


MEMORY_LOCK = threading.RLock()       # several phones can change things at the same moment


def swap_in(fresh, path):
    """Puts a freshly written file in place of the old one. On Windows that fails while another request has the
    old file open to read, so it is tried a few times."""
    for attempt in range(6):
        try:
            os.replace(fresh, path)
            return
        except PermissionError:
            if attempt == 5:
                raise
            time.sleep(0.03)


def number(value, default, low, high):
    """A setting that should be a number, kept within its limits; the default if it is anything else."""
    try:
        return min(high, max(low, float(value)))
    except (TypeError, ValueError):
        return default


def remember(**changes):
    note("Kept in this scene's memory: %s" % logbook.safe(changes, 300), detail=True)
    with MEMORY_LOCK:
        memory = recall()
        memory.update(changes)
        try:
            # write a fresh file and swap it in, so the settings are never seen half-written
            with open(MEMORY + ".tmp", "w", encoding="utf-8") as f:
                json.dump(memory, f)
            swap_in(MEMORY + ".tmp", MEMORY)
        except OSError:
            pass


def recall():
    with MEMORY_LOCK:
        try:
            with open(MEMORY, encoding="utf-8") as f:
                memory = json.load(f)
            return memory if isinstance(memory, dict) else {}
        except (OSError, ValueError):
            return {}


class Streamer:
    """Plays library designs by sending their frames to every controller, over and over, until told to stop.
    Changing design, or moving to the next scene of a playlist, cross-fades instead of cutting."""

    FADE = 3.0          # seconds one design takes to melt into the next

    def __init__(self):
        self.thread = None
        self.stop_flag = threading.Event()
        self.started = threading.Event()
        self.current = None
        self.error = None
        self.speed = number(recall().get("speed", 1.0), 1.0, 0.25, 2.0)
        self.request = None         # a design to fade to next
        self.playlist = None        # the scene ids, in order, while a playlist is running
        self.seconds = 300          # how long each playlist scene plays
        self.transition = recall().get("transition", "fade")
        if self.transition not in TRANSITIONS:
            self.transition = "fade"
        # Lights are taken into the feed, and handed back from it, by one thread at a time: so a feed that is
        # still handing its lights back can never undo what the next one has just started.
        self.gate = threading.Lock()
        self.ending = False         # the feed has stopped sending and is handing the lights back
        self.playing = None         # what remote-state.json says about whether a design was left playing

    @staticmethod
    def load(uid):
        if uid == ENDS_ID:
            return ends_design()
        if uid == PREVIEW_ID:
            if not PREVIEW["design"]:
                raise ValueError("nothing to preview")
            return PREVIEW["design"]
        with open(os.path.join(LIBRARY, uid + ".json"), encoding="utf-8") as f:
            meta = json.load(f)
        with open(os.path.join(LIBRARY, uid + ".bin"), "rb") as f:
            data = f.read()
        frames, starts, at = int(meta["frames"]), [], 0
        for size in FRAME_SIZES:                # where each controller's frames begin in the file
            starts.append(at)
            at += size * frames
        if frames <= 0 or len(data) < at:
            raise ValueError("design does not match these lights")
        fps = number(meta["fps"], 12.0, 1.0, 60.0)      # whatever the file says, frames go out at a rate lights can take
        return {"id": uid, "frames": frames, "fps": fps if fps == fps else 12.0, "data": data, "starts": starts}

    @staticmethod
    def block(design, ci, pos):
        """One controller's LEDs at a (fractional) position in a design. Blending neighbouring frames keeps
        slow speeds smooth instead of turning into a slide show."""
        size, frames, base, data = FRAME_SIZES[ci], design["frames"], design["starts"][ci], design["data"]
        first = int(pos) % frames
        mix = int((pos - int(pos)) * 256)
        a = data[base + first * size: base + (first + 1) * size]
        if mix <= 4:
            return a
        second = (first + 1) % frames
        b, keep = data[base + second * size: base + (second + 1) * size], 256 - mix
        return bytes((x * keep + y * mix) >> 8 for x, y in zip(a, b))

    def alive(self):
        return self.thread is not None and self.thread.is_alive()

    def feeding(self):
        """True while frames are going out and are meant to go on: not once the feed has begun to end."""
        return self.alive() and not self.stop_flag.is_set() and not self.ending

    def _left_playing(self, on):
        """Notes whether a design is playing, so that after a restart it is known whether to carry on. (A string's
        controller can be asked what it was doing; a Hue bridge or a Govee light cannot.)"""
        if self.playing != on:
            self.playing = on
            remember(playing=on)

    def play(self, uid, playlist=None, seconds=None):
        """Starts streaming a design, or fades to it if something is already streaming."""
        if not CONTROLLERS:
            return ["The lights have not been set up yet. Open LED Studio on a computer to set them up."]
        map_give_way()                                  # (the mapping screen had the lights: this has them now)
        self.playlist = list(playlist) if playlist else None
        if seconds:
            self.seconds = seconds
        self.error = None
        if self.feeding():
            self.request = uid
            self.current = uid
            if uid not in (ENDS_ID, PREVIEW_ID):
                self._left_playing(True)
            return []
        try:
            design = self.load(uid)
        except (OSError, ValueError, KeyError):
            return ["That design could not be read."]
        self.stop_flag = threading.Event()
        self.started = threading.Event()
        self.request = None
        self.current = uid
        self.ending = False
        note("Starting to play design %s" % uid)
        self.thread = threading.Thread(target=self._run, args=(design, self.stop_flag, self.started), daemon=True)
        self.thread.start()
        if uid not in (ENDS_ID, PREVIEW_ID):
            self._left_playing(True)
        self.started.wait(12)
        return [self.error] if self.error else []

    def stop(self, keep=False, wait=8):
        """Ends the feed and hands the lights back. keep: the server itself is stopping, so what was playing is
        still what to carry on with when it starts again."""
        map_give_way()                                  # (the mapping screen had the lights: they are handed back first)
        thread = self.thread
        if thread and thread.is_alive():
            self.stop_flag.set()
            thread.join(wait)
        if not keep:
            self._left_playing(False)
        self.thread = None
        self.current = None
        self.request = None
        self.playlist = None

    def _run(self, design, stop_flag, started):
        cur, pos = design, 0.0
        nxt, nxt_pos, fade_from = None, 0.0, 0.0
        fade_mode, fade_len = "fade", self.FADE
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        tally = {"since": time.monotonic(), "frames": 0, "late": 0, "longest": 0.0, "last": time.monotonic()}       # for the detailed log
        note("The feed begins with design %s: %d frames at %s a second, %d bytes; speed %s; transition %s; playlist %s" % (
            cur["id"], cur["frames"], cur["fps"], len(cur["data"]), self.speed, self.transition, logbook.safe(self.playlist)), detail=True)
        try:
            def go_live(c):
                c.go_live()

            def renew(c):
                try:
                    c.go_live()
                except ControllerError:
                    pass
            took = time.monotonic()
            with self.gate:                             # an earlier feed may still be handing these lights back
                _, errors = on_all(go_live)
            note("Taking the lights into the feed took %d ms; in it: %s; not in it: %s" % (
                (time.monotonic() - took) * 1000, ", ".join(c.name for c in CONTROLLERS if c.ready()) or "none", "; ".join(errors) or "none"), detail=True)
            if len(errors) == len(CONTROLLERS):
                raise ControllerError(errors[0])
            started.set()
            now = time.monotonic()
            due = scene_from = last_check = last_login = now
            check = None                                # the answer to "is the leader still in live mode?", when it comes
            while not stop_flag.is_set():
                now = time.monotonic()
                if nxt is None:
                    # Is it time to move on? Either someone picked another design, or the playlist scene is up.
                    want, self.request = self.request, None
                    scenes = self.playlist
                    synced = SCENE["synced"]()          # noqa: F821  playing in step with other scenes
                    if want is None and scenes and len(scenes) > 1 and synced:
                        # every synced scene works out the playlist's place from the clock, so they all change together
                        slot = scenes[int(time.time() // self.seconds) % len(scenes)]
                        want = slot if slot != cur["id"] else None
                    elif want is None and scenes and len(scenes) > 1 and now - scene_from >= self.seconds:
                        want = scenes[(scenes.index(cur["id"]) + 1) % len(scenes)] if cur["id"] in scenes else scenes[0]
                    if want and (want != cur["id"] or want == PREVIEW_ID):       # a new preview replaces the one showing
                        try:
                            nxt, nxt_pos, fade_from = self.load(want), 0.0, now
                            self.current = want
                            note("Changing from design %s to %s (%d frames at %s a second), by %s" % (cur["id"], want, nxt["frames"], nxt["fps"], self.transition), detail=True)
                            fade_mode = self.transition
                            if fade_mode == "random":
                                dice = random.Random("%s %d" % (want, time.time() // 10)) if synced else random    # synced scenes roll the same
                                fade_mode = dice.choice(["fade"] + sorted(QUEUES))
                            fade_len = self.FADE if fade_mode in ("fade", "sparkle") or fade_mode not in QUEUES else 3.6
                            if PREVIEW_ID in (want, cur["id"]):
                                fade_mode, fade_len = "fade", 0.5               # the studio's preview switches at once, no show
                        except (OSError, ValueError, KeyError) as e:
                            note("Design %s could not be read to change to it (%s: %s)" % (want, e.__class__.__name__, e))
                            scene_from = now            # that design has gone; try the next one after another interval
                    elif want:
                        scene_from = now
                weight, part = 0, 0.0
                if nxt is not None:
                    part = (now - fade_from) / fade_len
                    if part >= 1:
                        cur, pos, nxt, scene_from = nxt, nxt_pos, None, now
                    else:
                        weight = int(part * part * (3 - 2 * part) * 256)      # ease in and out
                for ci, c in enumerate(CONTROLLERS):
                    if not c.ready():
                        continue
                    block = self.block(cur, ci, pos)
                    if nxt is not None and weight > 0:
                        other, queue = self.block(nxt, ci, nxt_pos), QUEUES.get(fade_mode)
                        if queue:
                            block = wipe(block, other, queue[ci], part, c.bytes_per_led, fade_mode == "sparkle")
                        else:
                            keep = 256 - weight
                            block = bytes((x * keep + y * weight) >> 8 for x, y in zip(block, other))
                    c.send(sock, output_frame(c, block))
                fps = cur["fps"]
                pos = (pos + self.speed) % cur["frames"]
                if nxt is not None:
                    nxt_pos = (nxt_pos + self.speed * nxt["fps"] / fps) % nxt["frames"]
                if SCENE["synced"]():                   # noqa: F821  in step: everyone reads their place from the same clock
                    wall = time.time()
                    pos = (wall * fps * self.speed) % cur["frames"]
                    if nxt is not None:
                        nxt_pos = (wall * nxt["fps"] * self.speed) % nxt["frames"]
                # If someone picked an effect in the Twinkly app, the leader has left live mode: step aside.
                # Asked in the background every few seconds, so a slow or missing leader never stalls the feed.
                if check is not None and check.done():
                    try:
                        said = check.result()
                        if said != "rt":
                            note("Playing ends: %s is no longer in live mode (it says \"%s\"), so something else has taken the lights" % (CONTROLLERS[0].name, said))
                            break
                    except ControllerError as e:
                        note("The leader could not be asked whether it is still in live mode: %s" % e, detail=True)
                    check = None
                lead = CONTROLLERS[0]
                interval = 30 if getattr(lead, "gen1", False) and lead.ready() else 5
                if check is None and now - last_check > interval:
                    last_check = now
                    # A rejected renewal clears the Twinkly session. This check can sign
                    # in again, even when there is no session left to send frames with.
                    if not lead.down and (lead.ready() or lead.kind == "twinkly"):
                        check = POOL.submit(lambda c=lead: c.live_mode())
                if now - last_login > 3000:        # sessions last four hours; renew well before that
                    last_login = now
                    for c in list(CONTROLLERS):     # in the background: a slow sign-in must not hold the frames up
                        POOL.submit(renew, c)
                due += 1.0 / fps
                wait = due - time.monotonic()
                tally["frames"] += 1
                tally["longest"], tally["last"] = max(tally["longest"], time.monotonic() - tally["last"]), time.monotonic()
                if wait < 0:
                    tally["late"] += 1
                if now - tally["since"] >= 30:          # twice a minute, how the feed is doing
                    note("The feed: design %s%s, %d frames in %d s (aiming at %s a second), %d of them late, longest gap %d ms; in it: %s; away: %s" % (
                        cur["id"], " changing to %s" % nxt["id"] if nxt is not None else "", tally["frames"], now - tally["since"], round(fps * 1.0, 1), tally["late"], tally["longest"] * 1000,
                        ", ".join(c.name for c in CONTROLLERS if c.ready()) or "none", ", ".join(c.name for c in CONTROLLERS if c.down) or "none"), detail=True)
                    tally.update(since=now, frames=0, late=0, longest=0.0)
                if wait > 0:
                    stop_flag.wait(wait)
                elif wait < -0.25:                  # fell behind: carry on from now, not in a burst to catch up
                    note("The feed fell %d ms behind and carries on from now" % (-wait * 1000), detail=True)
                    due = time.monotonic()
        except Exception as e:
            self.error = str(e) if isinstance(e, ControllerError) else "Streaming stopped (%s)" % e.__class__.__name__
            note("Playing stopped: %s" % e if isinstance(e, ControllerError) else "Playing was stopped by an error:" + chr(10) + traceback.format_exc())
        finally:
            started.set()
            sock.close()
            me = threading.current_thread()
            if self.thread is me:
                self.ending = True

            def hand_back(c):
                try:
                    c.end_live()
                except Exception as e:
                    note("%s could not be handed back cleanly (%s: %s)" % (c.name, e.__class__.__name__, e))
            took = time.monotonic()
            with self.gate:
                # Lights that were borrowed for the feed go back to their owner, all at once so that one slow
                # light does not keep the rest waiting. Not if another feed has started since: they are its now.
                if self.thread is me or not self.alive():
                    for waiting in [POOL.submit(hand_back, c) for c in list(CONTROLLERS)]:
                        waiting.result()
                    note("The feed has ended (%s) and the lights were handed back in %d ms" % ("it was stopped" if stop_flag.is_set() else "by itself", (time.monotonic() - took) * 1000), detail=True)
                else:
                    note("An earlier feed has ended; its lights are in a newer feed already, so nothing is handed back", detail=True)
            if self.thread is me and not stop_flag.is_set():        # it ended by itself: the lights' owner took them back
                self.current = None
                self.playlist = None
                self._left_playing(False)


STREAMER = Streamer()


# ---------- which map a design was drawn for ----------
# A design on the mobile view is a recording made for the lights' 3D map as it was when the design was drawn. When
# the map is read again or corrected, every design has to be drawn again or it plays in the wrong places. So each
# design remembers the map it was drawn for, and LED Studio is told "changed" for any that no longer match: it
# then redraws them by itself, whenever it is next open, however the map came to change.

WHOLE_SCENE = re.compile(br'^var composition = \{.*"room":true', re.M)      # an Effect Wizard effect made for the whole scene


def map_mark():
    """A fingerprint of this scene's 3D map as it is now: where every light is. The height the map is drawn at
    ("tall") is no part of it, so that choosing another Height does not call for every design to be drawn again
    (a design is colors for each light; only its small picture depends on the height: see layout_tall)."""
    try:
        with open(LAYOUT, "rb") as f:
            raw = f.read()
    except OSError:
        return ""
    try:
        layout = json.loads(raw)
        if isinstance(layout, dict):                        # (written out one way, so that the same map always gives the same mark)
            for key in ("tall", "from", "read"):            # (nor is where the map came from, or when it was read)
                layout.pop(key, None)
            raw = json.dumps(layout, sort_keys=True, separators=(",", ":")).encode("utf-8")
    except ValueError:
        pass
    return hashlib.sha1(raw).hexdigest()[:16]


def adopt_marks():
    """Once, as the server starts: a design marked the old way (with the fingerprint of the map's file as it was
    written) for the map as it is now is given today's mark, so that it is not taken for one drawn for another map."""
    try:
        with open(LAYOUT, "rb") as f:
            old = hashlib.sha1(f.read()).hexdigest()[:16]
        new = map_mark()
        if not new or old == new or not os.path.isdir(LIBRARY):
            return
        for name in os.listdir(LIBRARY):
            if not name.endswith(".json"):
                continue
            path = os.path.join(LIBRARY, name)
            try:
                with open(path, encoding="utf-8") as f:
                    meta = json.load(f)
                if isinstance(meta, dict) and meta.get("map") == old:
                    meta["map"] = new
                    with open(path + ".tmp", "w", encoding="utf-8") as f:
                        json.dump(meta, f)
                    swap_in(path + ".tmp", path)
            except (OSError, ValueError):
                continue
    except OSError:
        pass


# Designs drawn for an older map are drawn again by whichever pages are open (the mobile view on any phone; LED
# Studio does its own when it opens). So that two pages do not both draw the same design, a page says which one it
# is about to draw, and has it to itself for a while; and a design a page could not draw is remembered as such for
# this map, so that it is not tried over and over (LED Studio still redraws it).
REDRAW = {"held": {}, "failed": {}}       # design -> (which page, until when);  design -> the map it could not be drawn for


class MapChanged(Exception):
    pass


def check_map(expected):
    """Call with ACTION held, the same lock used to replace the layout."""
    if expected is not None and expected != map_mark():
        raise MapChanged("The map changed while drawing.")


def redraw_claim(body):
    """{"id": a design, "by": a page's own mark}: may that page draw the design again now? {"ok": True} if no other
    page has said so within the last minute and a half. With "failed": True, the page could not draw it."""
    uid, who = str(body.get("id") or "").upper(), str(body.get("by") or "")[:40]
    if not DESIGN_ID.match(uid) or not who:
        raise StudioError("Bad request.")
    now = time.monotonic()
    here = map_mark()
    with MEMORY_LOCK:
        held = REDRAW["held"].get(uid)
        if held and held[2] != here:
            held = None
        if body.get("failed"):
            if not held or held[0] != who:
                return {"ok": False}
            REDRAW["failed"][uid] = here
            REDRAW["held"].pop(uid, None)
            return {"ok": True}
        if held and held[0] != who and held[1] > now:
            return {"ok": False}
        REDRAW["held"][uid] = (who, now + 100, here)
        return {"ok": True}


def stale_designs(designs):
    """How many of these designs were drawn for another map than the lights have now (LED Studio redraws them the
    next time it is open: until then they play, but not as they were meant to look)."""
    here = map_mark()
    return sum(1 for m in designs if m.get("map") and m.get("map") != here) if here else 0


def scene_mark():
    """A fingerprint of the whole scene: every scene's map and where the Scene Builder has each of them."""
    return SCENE.get("scene_mark", lambda: "")()                # noqa: F821


DESIGN_LOCK = threading.Lock()        # one design stored at a time


def save_design(uid, query, raw, expected=None):
    name = (query.get("name") or ["Design"])[0][:60]
    try:
        fps, frames = float(query["fps"][0]), int(query["frames"][0])
    except (KeyError, ValueError, IndexError):
        return "The design is missing its frame rate or frame count."
    if not (0 < fps <= 60) or frames <= 0 or len(raw) != frames * sum(FRAME_SIZES):
        return "The design does not match these lights (expected %d bytes per frame)." % sum(FRAME_SIZES)
    # (Each file is written beside its place and then put there whole, one design at a time. Two pages may send the
    # same design at once: a phone drawing designs again for a new map, and LED Studio doing the same. Written
    # straight into place, the two could be left in pieces of each other, and a design of the wrong length is one
    # the mobile view no longer lists.)
    with DESIGN_LOCK, ACTION:
        check_map(expected)
        frames_at, about_at = os.path.join(LIBRARY, uid + ".bin"), os.path.join(LIBRARY, uid + ".json")
        with open(frames_at + ".tmp", "wb") as f:
            f.write(raw)
        with open(about_at + ".tmp", "w", encoding="utf-8") as f:
            json.dump({"id": uid, "name": name, "fps": fps, "frames": frames, "map": map_mark(), "scene": scene_mark()}, f)
        swap_in(frames_at + ".tmp", frames_at)
        swap_in(about_at + ".tmp", about_at)
        REDRAW["failed"].pop(uid, None)
        REDRAW["held"].pop(uid, None)
        if STREAMER.current == uid:              # pick up the new version only if still playing
            scenes, seconds = STREAMER.playlist, STREAMER.seconds
            STREAMER.stop()
            STREAMER.play(uid, scenes, seconds)
    return None


def saved_playlist():
    """The playlist as last set up: only scenes that still exist in the library."""
    pl = recall().get("playlist") or {}
    have = {m["id"] for m in library_designs()}
    ids = [i for i in pl.get("ids", []) if isinstance(i, str) and i in have]
    seconds = pl.get("seconds", 300)
    which = pl.get("list")
    return {"ids": ids, "seconds": seconds if isinstance(seconds, int) and 10 <= seconds <= 86400 else 300, "on": bool(pl.get("on")) and bool(ids),
            "list": which if isinstance(which, str) and LIST_ID.match(which) else None}     # the named playlist these came from


LIST_ID = re.compile(r"^[a-z0-9]{6,16}$")          # a named playlist's id (server.py keeps the playlists themselves)


def named_playlist(which):
    """A named playlist as it stands now: {"ids", "seconds"}, or None if there is none of that id. One that follows
    a category is read afresh each time, so it holds whatever is in the category today."""
    found = SCENE["playlist"](which) if isinstance(which, str) and LIST_ID.match(which) else None       # noqa: F821
    return found if isinstance(found, dict) and isinstance(found.get("ids"), list) else None


def design_name(uid):
    """The name of a design in this scene's library, or "" if it is not there."""
    try:
        with open(os.path.join(LIBRARY, uid + ".json"), encoding="utf-8") as f:
            return str(json.load(f).get("name") or "")
    except (OSError, ValueError, AttributeError, TypeError):
        return ""


def now_playing():
    """What the feed is showing, without asking the lights anything: for LED Studio's Playlists and Sync pages."""
    alive, current = STREAMER.alive(), STREAMER.current
    return {"on": alive, "id": current if alive else None, "name": design_name(current) if alive and current else "",
            "list": saved_playlist()["list"] if alive and STREAMER.playlist else None}


# ---------- what the page asks for ----------

def get_state(redraw_only=False):
    # a design can be edited from the page when its script was sent along with it
    sorted_into = SCENE["categories"]()             # noqa: F821  the categories made in LED Studio, and what is in each
    here = map_mark()
    effects = [{"id": m["id"], "name": m.get("name") or "Design", "preview": preview_version(m["id"]), "library": True,
                "editable": os.path.exists(os.path.join(LIBRARY, m["id"] + ".js")),
                "old": bool(here and m.get("map") and m.get("map") != here),     # drawn for an older map of these lights
                "skip": REDRAW["failed"].get(m["id"]) == here,                   # ... and a page could not draw it again (redraw_claim)
                "cats": sorted_into["effects"].get(m.get("name") or "", [])}
               for m in library_designs()]
    if redraw_only:
        # A phone that mapped another scene needs its designs, without polling its controllers.
        return {"effects": effects, "map": here}

    def read(c):
        return c.status(c is CONTROLLERS[0])

    results, errors = on_all(read)
    errors = list(dict.fromkeys(errors))            # each problem once
    lead = next((results[c] for c in CONTROLLERS if c in results), None)
    current, is_on, brightness = None, False, 100
    hidden, on_lights = {h for h in recall().get("hidden", []) if isinstance(h, str)}, []
    if lead:
        mode = lead["mode"]
        level = lead.get("brightness") or {}
        if level.get("mode") != "disabled" and isinstance(level.get("value"), (int, float)):
            brightness = int(level["value"])
        is_on = mode.get("mode") != "off"
        if STREAMER.current and mode.get("mode") == "rt":
            current = STREAMER.current
        elif mode.get("mode") == "movie":
            current = mode.get("unique_id")
        stored = [{"id": m.get("unique_id"), "name": m.get("name") or "Unnamed", "preview": preview_version(m.get("unique_id"))}
                  for m in lead["movies"]]
        effects += [e for e in stored if e["id"] not in hidden]       # ones hidden on the remote stay on the lights, unlisted
        on_lights = [{"id": e["id"], "name": e["name"], "hidden": e["id"] in hidden} for e in stored]
    finding, previewing = current == ENDS_ID, current == PREVIEW_ID
    if finding or previewing:
        current = None
    devices = [{"name": d["name"], "product": d["product"], "leds": d["leds"], "kind": d["kind"], "strands": len(d["strands"]),
                "color": {"name": d["color"][0], "css": d["color"][1]} if d["color"] else None, "online": c in results}
               for c, d in zip(CONTROLLERS, TREE)]
    if STREAMER.error:
        errors.append(STREAMER.error)
    designs = library_designs()
    library_ids = {m["id"] for m in designs}
    playlist = saved_playlist()
    playlist["on"] = bool(STREAMER.playlist) and STREAMER.alive() and current in library_ids
    memory = recall()
    sleep_left = max(0, int(memory.get("sleep_at", 0) - time.time())) if memory.get("sleep_at") else 0
    return {"on": is_on, "current": current, "effects": effects, "problems": errors, "playlist": playlist,
            "transition": STREAMER.transition, "transitions": [t for t in TRANSITIONS if t in ("fade", "random") or t in QUEUES],
            "sleep": sleep_left, "schedule": saved_schedule(), "clock": time.strftime("%H:%M"), "day": time.localtime().tm_wday,
            "playlists": SCENE["playlists"](),            # the named playlists (the same on every scene)  # noqa: F821
            "devices": devices, "leds": sum(d["leds"] for d in TREE), "finding": finding, "end_leds": END_LEDS,
            "title": SCENE["name"](), "scene": SCENE["id"],        # this scene's name, shown at the top of the mobile view
            "scenes": SCENE["scenes"](),                  # every scene, for the mobile view's switcher
            "synced": SCENE["synced"](),                  # True while this scene plays in step with others
            "categories": sorted_into["categories"],      # for the mobile view's filter
            "setup": bool(CONTROLLERS),                   # False until LED Studio's wizard has been through
            "previewing": previewing,                     # LED Studio is trying a design out on the tree
            "stored": on_lights,                          # effects the Twinkly app put on the lights, and which are hidden here
            "stale": stale_designs(designs),              # designs drawn for an older map of these lights
            "map": here,                                  # which map that is: a page drawing designs again stops if it changes
            "brightness": brightness, "speed": round(STREAMER.speed * 100),
            "can_speed": current in library_ids,          # speed only applies to designs this program streams
            "favorites": [f for f in recall().get("favorites", []) if isinstance(f, str)]}


BORROWED = {}           # what the tree was doing before a tool (strand ends, the studio's preview) took it over
TOOLS = (ENDS_ID, PREVIEW_ID)


def borrow_tree():
    """Notes what the tree is doing so it can be given back afterwards. Call with ACTION held."""
    if STREAMER.alive() and STREAMER.current in TOOLS:
        return                                      # one tool handing over to the other: keep the earlier note
    before = {"id": None, "mode": "movie"}
    if STREAMER.alive() and STREAMER.current:
        before = {"id": STREAMER.current, "playlist": STREAMER.playlist, "seconds": STREAMER.seconds}
    else:
        try:
            before["mode"] = CONTROLLERS[0].mode() or "movie"
        except ControllerError:
            pass
    BORROWED.clear()
    BORROWED.update(before)


def return_tree():
    """Puts the tree back on what it was doing before a tool took it over. Call with ACTION held."""
    before = dict(BORROWED)
    if before.get("id") and os.path.exists(os.path.join(LIBRARY, before["id"] + ".bin")):
        return STREAMER.play(before["id"], before.get("playlist"), before.get("seconds"))
    STREAMER.stop()
    mode = "off" if before.get("mode") == "off" else "movie"
    _, errors = on_all(lambda c: fallback_mode(c, mode))
    return errors


def find_ends(on):
    """Lights the far end of every strand, or goes back to what the tree was doing before."""
    with ACTION:
        finding = STREAMER.alive() and STREAMER.current == ENDS_ID
        if on:
            if finding:
                return []
            if not any(d["color"] for d in TREE):
                return ["The server does not know how these lights' strings are split, so it cannot find their ends."]
            borrow_tree()
            return STREAMER.play(ENDS_ID)
        if not finding:
            return []
        return return_tree()


def set_brightness(value):
    with ACTION:
        _, errors = on_all(lambda c: c.set_brightness(value))
    return errors


def set_speed(percent):
    STREAMER.speed = percent / 100.0
    remember(speed=STREAMER.speed)
    return []


def set_playlist(ids, seconds, on, which=None):
    with ACTION:
        have = {m["id"] for m in library_designs()}
        ids = [i for i in dict.fromkeys(ids) if i in have]          # no repeats, only designs that exist
        on = bool(on) and bool(ids)
        remember(playlist={"ids": ids, "seconds": seconds, "on": on, "list": which})
        if on:
            first = STREAMER.current if STREAMER.alive() and STREAMER.current in ids else ids[0]
            remember(library=first)
            return STREAMER.play(first, ids, seconds)
        if STREAMER.alive():
            STREAMER.playlist = None            # the scene that is showing carries on by itself
        return []


def set_transition(kind):
    STREAMER.transition = kind
    remember(transition=kind)
    return []


def set_sleep(minutes):
    remember(sleep_at=(time.time() + minutes * 60) if minutes else 0)
    return []


def saved_schedule(entries=None):
    """The timers, in the order they come round in a day. Each: "time" (HH:MM), "action" (on or off), "what" (for on:
    "" as the lights were, "list:<id>" a named playlist, "playlist" the playlist last used here, or a design's id),
    "days" (0 Monday to 6 Sunday; all seven unless some were left out) and "paused"."""
    out = []
    for e in (recall().get("schedule", []) if entries is None else entries):
        if isinstance(e, dict) and re.match(r"^([01]\d|2[0-3]):[0-5]\d$", str(e.get("time", ""))) and e.get("action") in ("on", "off"):
            what = str(e.get("what") or "")
            named = what.startswith("list:") and bool(LIST_ID.match(what[5:]))
            days = e.get("days")
            days = sorted({d for d in days if isinstance(d, int) and not isinstance(d, bool) and 0 <= d <= 6}) if isinstance(days, list) else []
            out.append({"time": e["time"], "action": e["action"],
                        "what": what if e["action"] == "on" and (what == "playlist" or named or DESIGN_ID.match(what)) else "",
                        "days": days or [0, 1, 2, 3, 4, 5, 6], "paused": e.get("paused") is True})
    out = out[:20]
    return sorted(out, key=lambda e: (e["time"], e["action"] == "on"))        # at the same minute, off comes before on


def set_schedule(entries):
    remember(schedule=saved_schedule(entries))    # keep only what is well-formed
    return []


def run_scheduled(entry):
    """Does what one line of the daily schedule says (and the scenes in sync with this one do the same)."""
    if entry["action"] == "off":
        act = ("/api/power", {"on": False})
    elif entry["what"].startswith("list:") and named_playlist(entry["what"][5:]):
        act = ("/api/playlist", {"list": entry["what"][5:], "on": True})
    elif entry["what"] == "playlist" and saved_playlist()["ids"]:
        pl = saved_playlist()
        act = ("/api/playlist", {"ids": pl["ids"], "seconds": pl["seconds"], "on": True})
    elif DESIGN_ID.match(entry["what"]) and os.path.exists(os.path.join(LIBRARY, entry["what"] + ".bin")):
        act = ("/api/play", {"id": entry["what"]})
    else:
        act = ("/api/power", {"on": True})
    SCENE["mirror"](*act)                           # noqa: F821
    apply_action(*act)


def clockwork():
    """Runs in the background: the sleep timer and the daily schedule."""
    fired = None
    while SCENE.get("alive", True):                 # noqa: F821
        time.sleep(5)
        try:
            studio_watch()
            memory = recall()
            if memory.get("sleep_at") and time.time() >= memory["sleep_at"]:
                remember(sleep_at=0)
                SCENE["mirror"]("/api/power", {"on": False})        # noqa: F821
                power(False)
            minute = time.strftime("%Y-%m-%d %H:%M")
            if minute != fired:
                fired = minute
                today = time.localtime().tm_wday
                for entry in saved_schedule():
                    if entry["time"] == minute[-5:] and today in entry["days"] and not entry["paused"]:
                        run_scheduled(entry)
        except Exception as e:                   # never let one bad moment stop the clock
            note("The clock that runs timers hit an error:" + chr(10) + traceback.format_exc())


# ---------- a device whose address has changed ----------
# A router can hand a light a new address at any time (after a power cut, say). Every device has a name of its own
# that does not change: a Govee light's device id, a string controller's hardware address, a Hue bridge's id. It is
# noted the first time the device answers. When a device then stops answering for a while, the network is asked,
# the same way the Setup Wizard's search asks, whether that same device is somewhere else; if it is, this server's
# own files are pointed at the new address. Nothing on the device is changed.

def device_uid(c):
    """What the device at a controller's address calls itself, or "" if it does not say."""
    try:
        if c.kind == "govee":
            return str(govee.search(1.2, also=[c.ip]).get(c.ip, {}).get("id") or "")
        if c.kind == "hue":
            return str((hue.bridge_info(c.bridge_ip) or {}).get("id") or "")
        with c.lock:
            g = c._http("GET", "gestalt")
        return str(g.get("mac") or g.get("uuid") or "")
    except Exception:
        return ""


def rewrite_device(c, **changes):
    """Changes what config.json (and, for an address, the map's own list of devices) says about one device."""
    global CONFIG, TREE
    config = dict(CONFIG)
    config["controllers"] = [dict(e, **changes) if e.get("ip") == c.ip else e for e in CONFIG.get("controllers", [])]
    files = [(CONFIG_PATH, json.dumps(config, indent=2))]
    if "ip" in changes:
        try:
            with open(LAYOUT, encoding="utf-8") as f:
                layout = json.load(f)
            at = list(CONTROLLERS).index(c)
            if len(layout.get("devices") or []) == len(CONTROLLERS):
                layout["devices"][at]["ip"] = changes["ip"]
                files.append((LAYOUT, json.dumps(layout, separators=(",", ":"))))
        except (OSError, ValueError, KeyError, TypeError):
            pass
    for path, content in files:
        with open(path + ".tmp", "w", encoding="utf-8") as f:
            f.write(content)
        swap_in(path + ".tmp", path)
    CONFIG = config
    if "ip" in changes:
        c.ip = changes["ip"]
        if c.kind == "hue":
            c.bridge_ip = c.ip.split("#", 1)[0]
        try:
            TREE = tree_devices()
        except Exception:
            pass


def learn_uid(c):
    """Notes a device's own name, once, while it is answering."""
    uid = device_uid(c)
    if uid and uid != c.uid:
        with ACTION:
            rewrite_device(c, uid=uid)
            c.uid = uid
        note("%s at %s calls itself %s; that is how it will be found again if its address changes" % (c.name, c.ip, uid), detail=True)


def look_for(c):
    """Looks on the network for a device that has stopped answering at its address. Returns its new address, or None."""
    if not c.uid:
        return None
    taken = lambda ip: any(k.ip == ip for k in CONTROLLERS) or SCENE["used_by"](ip)     # noqa: E731, F821
    try:
        if c.kind == "govee":
            for ip, d in govee.search(2.5, also=setup_neighbours()).items():
                if d.get("id") == c.uid and ip != c.ip and home_address(ip) and not taken(ip):
                    return ip
        elif c.kind == "hue":
            area = c.ip.split("#", 1)[1]
            for ip in hue.find_bridges(2.5):
                if ip != c.bridge_ip and home_address(ip) and (hue.bridge_info(ip) or {}).get("id") == c.uid and not taken(ip + "#" + area):
                    return ip + "#" + area
        else:
            for ip in sorted(setup_broadcast(2.0) | setup_ask_each(setup_neighbours())):
                if ip == c.ip or taken(ip):
                    continue
                try:
                    g = Controller(c.name, ip)._http("GET", "gestalt")
                except Exception:
                    continue
                if str(g.get("mac") or g.get("uuid") or "") == c.uid:
                    return ip
    except Exception as e:
        note("Looking for %s at a new address failed (%s: %s)" % (c.name, e.__class__.__name__, e), detail=True)
    return None


def follow(c):
    """A device that has been away a while: if it is found at another address, carry on with it there."""
    new = look_for(c)
    if not new:
        return False
    old = c.ip
    with ACTION:
        if c.kind == "hue":                             # the keys its bridge gave are kept by the bridge's address
            keys = SCENE["hue_keys"](c.bridge_ip)       # noqa: F821
            if keys:
                SCENE["hue_keep"](new.split("#", 1)[0], keys)      # noqa: F821
        rewrite_device(c, ip=new)
    note("%s has moved from %s to %s on the network (it is the same device, %s): carrying on with it there" % (c.name, old, new, c.uid))
    return True


HEALTH_EVERY = number(os.environ.get("LED_STUDIO_HEALTH_EVERY"), 15, 1, 600)      # seconds between looks at the devices (shorter for tests)


def health():
    """Runs in the background, so that one device going away never holds anything up.

    A device that has stopped answering is marked (Controller.down) and left alone by everything else; this
    tries it again every so often and, when it answers, puts it back to work: into the live feed if one is
    running. It also notices a set that was switched off and on again while a design was playing (it comes back
    showing its own thing) and brings it back into the feed."""
    turn = 0
    again = {}                                      # device -> (not before this moment, the wait that led to it)
    away, asked, looked = {}, set(), {}             # turns in a row a device has not answered; whose own name was asked for; when each was last looked for

    def join(c):
        """Brings a device into the running feed. One that cannot be brought in is tried less and less often
        (every half minute at first, every ten minutes in the end), so that nothing is pestered for ever."""
        try:
            with STREAMER.gate:
                if STREAMER.feeding():
                    c.go_live()
            again.pop(c.ip, None)
        except ControllerError as e:
            wait = min(600, again.get(c.ip, (0, HEALTH_EVERY))[1] * 2)
            again[c.ip] = (time.monotonic() + wait, wait)
            note("%s could not be brought into the feed (%s); it will be tried again in %d s" % (c.name, e, wait), detail=True)
            raise

    while SCENE.get("alive", True):                 # noqa: F821
        time.sleep(HEALTH_EVERY)
        turn += 1
        try:
            for c in list(CONTROLLERS):
                if getattr(c, "gen1", False) and c._flashing():
                    continue  # UID lookups and reconnect attempts must also wait for the camera pass.
                streaming = STREAMER.feeding()
                if not streaming:
                    again.clear()
                # Its own name, asked for once while it answers; and if it has been away for a minute or more,
                # a look for it at another address (then every five minutes at most).
                away[id(c)] = away.get(id(c), 0) + 1 if c.down else 0
                if not c.down and not c.uid and id(c) not in asked and not streaming:
                    asked.add(id(c))
                    learn_uid(c)
                if c.down and c.uid and away[id(c)] >= 4 and time.monotonic() - looked.get(id(c), -1e9) > 300:
                    looked[id(c)] = time.monotonic()
                    if follow(c):
                        away[id(c)] = 0
                try:
                    if streaming and time.monotonic() < again.get(c.ip, (0, 0))[0]:
                        continue                    # it could not be brought in a moment ago: not yet
                    if c.down:
                        c.probe()                                       # still away: this raises and we move on
                        if STREAMER.error and STREAMER.error.startswith(c.name + " "):
                            STREAMER.error = None                       # the complaint about it no longer holds
                        if streaming:
                            join(c)
                    elif streaming and c is not CONTROLLERS[0]:
                        lead = CONTROLLERS[0]
                        if not lead.down and lead.mode() != "rt":
                            continue                # the lights are being run from their own app: the feed is about to step aside
                        if c.kind == "hue" and c.ready() and c.lost():
                            note("%s: its bridge has ended the stream by itself; opening it again" % c.name)
                            c.let_go()              # its bridge ended the stream by itself: open it again
                        if c.kind == "govee" and c.ready() and c.live_mode() != "rt":
                            note("%s has left the frame-by-frame mode; putting it back in" % c.name)
                            c.live = False          # asked, and it says so: it is told once more
                        if not c.ready() or c.mode() != "rt":
                            join(c)
                    elif not streaming and turn % 2 == 1:
                        # Nothing is playing, so nothing else would notice a set that has been unplugged: ask it
                        # how it is, twice a minute. If it does not answer it is marked as away (and noted in the log).
                        c.check()
                except ControllerError:
                    pass
        except Exception as e:                   # never let one bad moment stop the checking
            note("The check on the devices hit an error:" + chr(10) + traceback.format_exc())


# ---------- backup and restore: everything this program keeps, in one file ----------
BACKUP_NAME = re.compile(r"^(library/[0-9A-Fa-f-]{8,40}\.(bin|json|js|settings)|previews/[0-9A-Fa-f-]{8,40}\.json|remote-state\.json"
                         r"|studio/my-effects/[A-Za-z0-9 _\-()']{1,60}\.js|layout\.json|exclusions\.json)$")


def exclusion_key(c, address=False):
    # A Hue bridge can host several areas. Never copy pairing data into a backup.
    key = [c.kind, c.ip if address else c.uid, getattr(c, "area", None),
           c.leds, selectable_count(c), getattr(c, "channels", None)]
    return hashlib.sha256(json.dumps(key).encode()).hexdigest()


def backup_ranges():
    return [{"device": exclusion_key(c) if c.uid else None, "address": exclusion_key(c, True),
             "ranges": c.excluded} for c in CONTROLLERS if c.excluded]


def read_ranges(content):
    entries = json.loads(content)
    if not isinstance(entries, list) or len(entries) > 16:
        raise ValueError
    for entry in entries:
        if not isinstance(entry, dict) or not isinstance(entry.get("ranges"), list):
            raise ValueError
        for key in ("address", "device"):
            if key == "device" and entry.get(key) is None:
                continue
            if not isinstance(entry.get(key), str) or not re.fullmatch("[0-9a-f]{64}", entry[key]):
                raise ValueError
        ranges = entry["ranges"]
        if not ranges or [list(pair) for pair in led_ranges(ranges, 5000)] != ranges:
            raise ValueError
    return entries


def restore_ranges(entries):
    def matches_device(c, entry):
        if c.uid and entry.get("device"):
            return entry["device"] == exclusion_key(c)
        return entry["address"] == exclusion_key(c, address=True)

    for entry in entries:
        matches = [c for c in CONTROLLERS if matches_device(c, entry)]
        if len(matches) != 1:
            note("Skipped backup LED exclusions because the device could not be matched.")
            continue
        c, ranges = matches[0], entry["ranges"]
        if ranges[-1][1] > selectable_count(c):
            continue
        # Restoring a library must never switch previously dark LEDs back on.
        merged = led_ranges((*c.excluded, *ranges), selectable_count(c))
        if merged != c.excluded:
            rewrite_device(c, excluded=merged)
            set_excluded(c, merged)


def make_backup():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for folder in ("library", "previews"):
            base = os.path.join(DATA, folder)
            for name in sorted(os.listdir(base)):
                if BACKUP_NAME.match(folder + "/" + name):
                    z.write(os.path.join(base, name), folder + "/" + name)
        ranges = backup_ranges()
        if ranges:
            z.writestr("exclusions.json", json.dumps(ranges))
        if os.path.exists(MEMORY):
            z.write(MEMORY, "remote-state.json")
        # LED Studio's side: the effects made in it, and the tree's mapping
        for name in sorted(os.listdir(MY_EFFECTS)) if os.path.isdir(MY_EFFECTS) else []:
            if BACKUP_NAME.match("studio/my-effects/" + name):
                z.write(os.path.join(MY_EFFECTS, name), "studio/my-effects/" + name)
        if os.path.exists(LAYOUT):
            z.write(LAYOUT, "layout.json")
    return buf.getvalue()


def restore_backup(raw):
    try:
        z = zipfile.ZipFile(io.BytesIO(raw))
        names = [i for i in z.infolist() if BACKUP_NAME.match(i.filename) and i.file_size <= MAX_DESIGN]
    except zipfile.BadZipFile:
        return None
    if not names:
        return None
    files, ranges = [], []
    try:
        for info in names:
            if info.filename == "layout.json":
                continue                            # the mapping is kept in the backup, but only LED Studio changes it
            if info.filename == "exclusions.json":
                if info.file_size > 1024 * 1024 or ranges:
                    return None
                ranges = read_ranges(z.read(info))
                continue
            content = z.read(info)
            if info.filename == "remote-state.json" and not isinstance(json.loads(content), dict):
                return None
            files.append((info.filename, content))
    except (zipfile.BadZipFile, RuntimeError, ValueError, OSError):
        return None                                 # a damaged file: nothing has been touched
    with ACTION:
        playing, scenes, seconds = STREAMER.current, STREAMER.playlist, STREAMER.seconds
        STREAMER.stop()
        restore_ranges(ranges)
        for name, content in files:
            base = HERE if name.startswith("studio/") else DATA
            os.makedirs(os.path.dirname(os.path.join(base, *name.split("/"))), exist_ok=True)
            with open(os.path.join(base, *name.split("/")), "wb") as f:
                f.write(content)
            if name.startswith("studio/my-effects/") and name.endswith(".js"):
                note_deleted(name[len("studio/my-effects/"):-3], False)     # brought back on purpose, from a backup
        memory = recall()
        memory["sleep_at"] = 0
        remember(**memory)
        STREAMER.speed = number(memory.get("speed", 1.0), 1.0, 0.25, 2.0)
        STREAMER.transition = memory.get("transition", "fade") if memory.get("transition") in TRANSITIONS else "fade"
        if playing and os.path.exists(os.path.join(LIBRARY, playing + ".bin")):
            STREAMER.play(playing, scenes, seconds)
    return sum(1 for i in names if i.filename.endswith(".bin"))


def set_hidden(uid, on):
    """Takes an effect that is stored on the lights off the remote's list, or puts it back. Nothing on the lights changes."""
    with MEMORY_LOCK:
        hidden = [h for h in recall().get("hidden", []) if isinstance(h, str) and h != uid]
        if on:
            hidden.append(uid)
        remember(hidden=hidden[-200:])
    return []


def set_favorite(uid, on):
    with MEMORY_LOCK:
        favorites = [f for f in recall().get("favorites", []) if isinstance(f, str) and f != uid]
        if on:
            favorites.append(uid)
        remember(favorites=favorites[-200:])
    return []


def native_blocked():
    return any(c.kind == "twinkly" and getattr(c, "excluded", ()) for c in CONTROLLERS)


def fallback_mode(c, mode):
    # A controller-stored movie generates its own frames, beyond the reach of output_frame.
    c.set_mode("off" if mode == "movie" and c.kind == "twinkly" and c.excluded else mode)


def play(uid):
    with ACTION:
        pl = saved_playlist()
        pl["on"] = False                        # choosing a single design ends the playlist
        if os.path.exists(os.path.join(LIBRARY, uid + ".bin")):
            remember(library=uid, playlist=pl)
            return STREAMER.play(uid)

        if native_blocked():
            return ["Stored Twinkly effects cannot keep excluded LEDs dark. Choose an LED Studio effect."]

        def start(c):
            c.play_stored(uid)

        STREAMER.stop()
        remember(library=None, playlist=pl)
        # followers first, then the leader, so the group starts together
        _, errors = on_all(start, CONTROLLERS[1:])
        _, lead_errors = on_all(start, CONTROLLERS[:1])
        return errors + lead_errors


def power(turn_on):
    with ACTION:
        last, pl = recall().get("library"), saved_playlist()
        if turn_on and pl["on"]:
            return STREAMER.play(pl["ids"][0], pl["ids"], pl["seconds"])
        if turn_on and last and os.path.exists(os.path.join(LIBRARY, last + ".bin")):
            return STREAMER.play(last)
        if turn_on and native_blocked():
            return ["Choose an LED Studio effect to turn on the lights with excluded LEDs kept dark."]
        STREAMER.stop()
        mode = "movie" if turn_on else "off"
        _, errors = on_all(lambda c: fallback_mode(c, mode))
        return errors


# ---------- LED Studio: the simulator and effect editor, served from /studio/ ----------
# Its page asks for everything below under /studio/api/... . Trying a design out on the tree goes through the same
# streamer the remote uses, so the two never fight over the lights, and stopping puts the tree back as it was.
# The studio cannot store anything on the controllers: a design reaches the tree by live feed only.

GAMMA = bytes(int((v / 255.0) ** 2.5 * 255.0) for v in range(256))     # the correction the Twinkly app applies before sending
EFFECT_NAME = re.compile(r"^[A-Za-z0-9 _\-()']{1,60}$")
MAX_FRAMES = 64 * 1024 * 1024
MAX_EFFECT = 2 * 1024 * 1024
MIME = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
        ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".gif": "image/gif",
        ".svg": "image/svg+xml", ".ico": "image/x-icon", ".bin": "application/octet-stream"}


class StudioError(Exception):
    pass


def split_frames(raw):
    """Studio frames are red, green, blue, white per LED for the whole tree, as the eye should see them. This cuts
    them into each controller's own frames, in the byte order its LEDs take, gamma-corrected for real LEDs.
    Returns (one block of frames per controller, number of frames)."""
    total = sum(c.leds for c in CONTROLLERS)
    size = total * 4
    if not raw or len(raw) % size:
        raise StudioError("Frame data does not match the %d lights that are set up." % total)
    frames, blocks, offset, view = len(raw) // size, [], 0, memoryview(raw)
    for c in CONTROLLERS:
        per = c.leds * c.bytes_per_led
        block = bytearray(frames * per)
        for f in range(frames):
            start = (f * total + offset) * 4
            led = bytes(view[start:start + c.leds * 4])
            r, g, b, w = led[0::4], led[1::4], led[2::4], led[3::4]
            o = f * per
            if c.bytes_per_led == 4:                 # four-color strings take white first
                block[o:o + per:4], block[o + 1:o + per:4], block[o + 2:o + per:4], block[o + 3:o + per:4] = w, r, g, b
            else:                                    # three-color strings show the white LED's warm white with their own colors
                if any(w):                           # (the white of 3000 K, #ffb16e at full: all of it to red, 178/256 to green, 111/256 to blue)
                    shares = (w, bytes(v * 178 >> 8 for v in w), bytes(v * 111 >> 8 for v in w))
                    r, g, b = (bytes(min(255, x + y) for x, y in zip(ch, share)) for ch, share in zip((r, g, b), shares))
                block[o:o + per:3], block[o + 1:o + per:3], block[o + 2:o + per:3] = r, g, b
        # LEDs driven directly need the correction; a Hue bridge works the brightness out for its own lamps
        blocks.append(bytes(block).translate(GAMMA) if c.kind == "twinkly" else bytes(block))
        offset += c.leds
    return blocks, frames


def studio_preview(raw, fps):
    """Shows a design from the studio on the tree by streaming it. Nothing is stored on the controllers."""
    if not CONTROLLERS:
        raise StudioError("The lights have not been set up yet.")
    blocks, frames = split_frames(raw)
    starts, at = [], 0
    for block in blocks:
        starts.append(at)
        at += len(block)
    with ACTION:
        already = STREAMER.alive() and STREAMER.current == PREVIEW_ID
        borrow_tree()
        PREVIEW["design"] = {"id": PREVIEW_ID, "frames": frames, "fps": fps, "data": b"".join(blocks), "starts": starts}
        PREVIEW["beat"] = time.time()
        if not already:
            PREVIEW["since"] = PREVIEW["beat"]
        errors = STREAMER.play(PREVIEW_ID)
    if errors:
        raise StudioError(errors[0])
    return {"running": True, "frames": frames, "fps": fps, "controllers": len(CONTROLLERS)}


def studio_beat():
    """The studio page checks in every few seconds while it is previewing; the preview ends if it stops."""
    running = STREAMER.alive() and STREAMER.current == PREVIEW_ID
    if running:
        PREVIEW["beat"] = time.time()
    return {"running": running, "error": "" if running else (STREAMER.error or ""), "sent": 0}


def studio_stop():
    with ACTION:
        errors = return_tree() if STREAMER.alive() and STREAMER.current == PREVIEW_ID else []
    return {"running": False, "error": errors[0] if errors else ""}


def studio_watch():
    """Ends a preview whose page has gone away, or that has run for twenty minutes; then forgets its frames."""
    if STREAMER.alive() and STREAMER.current == PREVIEW_ID:
        now = time.time()
        if now - PREVIEW["beat"] > 15 or now - PREVIEW["since"] > 20 * 60:
            studio_stop()
    elif PREVIEW["design"] is not None:
        with ACTION:
            if STREAMER.current != PREVIEW_ID:
                PREVIEW["design"] = None


def controller_coords(layout, name, count):
    points = layout.get("coordinates") or []
    if not isinstance(points, list) or len(points) != count:
        raise StudioError("%s gave an incomplete map. Expected %d lights." % (name, count))
    coords = []
    try:
        for point in points:
            if not isinstance(point, dict) or not any(axis in point for axis in ("x", "y", "z")):
                raise ValueError
            coords.extend(round(float(point.get(axis, 0)), 5) for axis in ("x", "y", "z"))
        if not all(math.isfinite(v) for v in coords):
            raise ValueError
    except (TypeError, ValueError, OverflowError):
        raise StudioError("%s returned invalid map coordinates." % name)
    return coords


def studio_read_layout():
    """The 3D map each controller keeps (the Twinkly app stores it there when the tree is mapped). Read-only:
    nothing on the controllers changes. All of them must answer, or nothing is returned."""
    coords, rows, offset = [], [], 0
    if any(c.kind != "twinkly" for c in CONTROLLERS):
        raise StudioError("Some of these lights keep no map of their own to read. Run the Setup Wizard to read them again.")
    for c in CONTROLLERS:
        try:
            reply = c.call("GET", "led/layout/full")
        except LayoutUnavailable as err:
            raise StudioError("%s has no stored map. Use Map lights on the phone." % c.name) from err
        coords += controller_coords(reply, c.name, c.leds)
        rows.append({"name": c.name, "leds": c.leds, "offset": offset, "source": str(reply.get("source") or "")})
        offset += c.leds
    return {"ledCount": offset, "devices": rows, "coords": coords}


def design_id(name):
    """A design's id comes from its name, so the same effect has the same id in every scene and sending it again
    replaces the earlier version."""
    h = hashlib.sha256(name.strip().lower().encode("utf-8")).hexdigest().upper()
    return "%s-%s-%s-%s-%s" % (h[:8], h[8:12], h[12:16], h[16:20], h[20:32])


def studio_publish_status():
    """For every effect saved in LED Studio: is it on this scene's mobile view, and made from the script as it is now?
    LED Studio uses this to put effects on the mobile view by itself. 'ok', 'changed' (the script has been edited
    since) or 'missing'."""
    out, fits = [], {m["id"]: m for m in library_designs()}
    here, everywhere = map_mark(), None
    for file in sorted(os.listdir(MY_EFFECTS)) if os.path.isdir(MY_EFFECTS) else []:
        if not file.endswith(".js") or not EFFECT_NAME.match(file[:-3]):
            continue
        uid, state, edited = design_id(file[:-3]), "missing", False
        if uid in fits:
            try:
                with open(os.path.join(MY_EFFECTS, file), "rb") as a, open(os.path.join(LIBRARY, uid + ".js"), "rb") as b:
                    script = b.read()
                    state = "ok" if a.read() == script else "changed"
                edited = state == "changed"             # the effect itself has been changed since this was drawn (not only the map)
                if state == "ok":
                    # Drawn for the map as it is now? (A whole-scene effect: for every scene's map and place.)
                    if WHOLE_SCENE.search(script):
                        everywhere = scene_mark() if everywhere is None else everywhere
                        state = "ok" if fits[uid].get("scene") == everywhere else "changed"
                    else:
                        state = "ok" if fits[uid].get("map") == here else "changed"
            except OSError:
                state = "changed"
        entry = {"name": file[:-3], "id": uid, "state": state}
        if edited:
            entry["edited"] = True
        if state != "missing":                         # the settings it was last saved with (perhaps chosen on a phone)
            try:
                with open(os.path.join(LIBRARY, uid + ".settings"), encoding="utf-8") as f:
                    entry["settings"] = json.load(f)
            except (OSError, ValueError):
                pass
        out.append(entry)
    return out


def studio_remove_design(name):
    """Takes a design off this scene's mobile view (when its effect is deleted in LED Studio)."""
    uid = design_id(name)
    for path in [os.path.join(LIBRARY, uid + ext) for ext in (".bin", ".json", ".js", ".settings")] + [os.path.join(PREVIEWS, uid + ".json")]:
        try:
            os.remove(path)
        except OSError:
            pass
    return {"removed": uid}


def studio_send_design(raw, name, fps, expected=None):
    """Adds a design from the studio to the remote's library. The same name always gets the same id, so sending
    a design again replaces the earlier version. Nothing is written to the controllers."""
    name = name.strip()[:60]
    if not name:
        raise StudioError("The design needs a name.")
    if not CONTROLLERS:
        raise StudioError("The lights have not been set up yet.")
    blocks, frames = split_frames(raw)
    uid = design_id(name)
    problem = save_design(uid, {"name": [name], "fps": [repr(float(fps))], "frames": [str(frames)]}, b"".join(blocks), expected)
    if problem:
        raise StudioError(problem)
    return {"id": uid, "name": name, "frames": frames}


def store_preview(uid, raw):
    """Keeps a design's moving picture for the remote's page. Returns False if it is not a preview."""
    try:
        p = json.loads(raw) if raw else None
        ok = isinstance(p["xy"], list) and isinstance(p["rgb"], str) and p["frames"] > 0 and p["count"] > 0
    except (ValueError, TypeError, KeyError):
        ok = False
    if ok:
        with SHAPE_LOCK:                                # (not while the pictures are being moved: preview_shape)
            with open(os.path.join(PREVIEWS, uid + ".json"), "wb") as f:
                f.write(raw)
    return ok


def layout_tall(body):
    """Keeps the Height chosen for this scene with its map ({"tall": a number, or null to go back to the map's own
    shape}), so that every device draws the scene the same. Only that one fact changes: the lights stay where they
    are in the map, so no copy of the map is kept for it and no design needs drawing again."""
    tall = body.get("tall") if isinstance(body, dict) else None
    if tall is not None and (not isinstance(tall, (int, float)) or isinstance(tall, bool) or not math.isfinite(tall) or not 0.02 <= tall <= 6):
        raise StudioError("That height cannot be used.")
    with ACTION:
        try:
            with open(LAYOUT, encoding="utf-8") as f:
                layout = json.load(f)
            if not isinstance(layout, dict) or "coords" not in layout:
                raise ValueError
        except (OSError, ValueError):
            raise StudioError("These lights have no map yet.")
        if tall is None:
            layout.pop("tall", None)
        else:
            layout["tall"] = round(float(tall), 4)
        with open(LAYOUT + ".tmp", "w", encoding="utf-8") as f:
            json.dump(layout, f)
        swap_in(LAYOUT + ".tmp", LAYOUT)
    return {"saved": True, "tall": layout.get("tall")}


SHAPE_LOCK = threading.Lock()         # one moving of the pictures at a time
SHAPE_MARK = os.path.join(PREVIEWS, "shape.mark")


def preview_shape(body):
    """Moves the lights in every design's small picture to where LED Studio now draws them ({"count", "xy"}: the
    lights of a picture and their places). The colors in a picture stay as they are, so nothing is drawn again.
    Only pictures of that many lights are changed (the others were made for a different map and will be redrawn).
    LED Studio asks every time it opens: when these are the places last given and no picture has been stored
    since, nothing is read at all (a small file, shape.mark, says what was last given and when)."""
    try:
        count, xy = int(body["count"]), body["xy"]
        ok = (1 <= count <= 5000 and isinstance(xy, list) and len(xy) == 2 * count
              and all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and abs(v) <= 4 for v in xy))
    except (KeyError, TypeError, ValueError):
        ok = False
    if not ok:
        raise StudioError("Bad request.")
    mark = hashlib.sha1(json.dumps([count, xy], separators=(",", ":")).encode("utf-8")).hexdigest()
    changed = 0
    with SHAPE_LOCK:
        files = [f for f in sorted(os.listdir(PREVIEWS)) if f.endswith(".json")] if os.path.isdir(PREVIEWS) else []
        try:
            with open(SHAPE_MARK, encoding="utf-8") as f:
                same = f.read().strip() == mark
            since = os.path.getmtime(SHAPE_MARK)
            if same and all(os.path.getmtime(os.path.join(PREVIEWS, f)) <= since for f in files):
                return {"changed": 0}
        except OSError:
            pass
        began = time.time()
        for file in files:
            path = os.path.join(PREVIEWS, file)
            try:
                with open(path, encoding="utf-8") as f:
                    p = json.load(f)
                if not isinstance(p, dict) or p.get("count") != count or (p.get("v") == 2 and p.get("xy") == xy):
                    continue
                p["v"], p["xy"] = 2, xy
                with open(path + ".tmp", "w", encoding="utf-8") as f:
                    json.dump(p, f, separators=(",", ":"))
                swap_in(path + ".tmp", path)
                changed += 1
            except (OSError, ValueError):
                continue
        try:
            with open(SHAPE_MARK, "w", encoding="utf-8") as f:
                f.write(mark)
            # (dated from when this began, so that a picture stored while it was at work is looked at the next time)
            os.utime(SHAPE_MARK, (began, began))
        except OSError:
            pass
    return {"changed": changed}


def studio_save_layout(raw, expected=None):
    """Replaces the tree's 3D mapping (raw is None to go back to the original). The first time, the mapping as it
    was is kept as layout-backups/layout-original.json and never overwritten; every change also keeps a dated
    copy of what it replaced. Only files here are touched: nothing is sent to the controllers."""
    global QUEUES, TREE
    original = os.path.join(LAYOUT_BACKUPS, "layout-original.json")
    with ACTION:
        if expected is not None and CONTROLLERS is not expected:
            raise StudioError("The setup changed. Choose the lights again.")
        if raw is None:
            if not os.path.exists(original):
                raise StudioError("There is no original mapping saved to go back to.")
            with open(original, "rb") as f:
                raw = f.read()
            try:
                fits = int(json.loads(raw)["ledCount"]) == sum(c.leds for c in CONTROLLERS)
            except (ValueError, KeyError, TypeError):
                fits = False
            if not fits:
                raise StudioError("The original mapping was made for different lights than are set up now, so it cannot be brought back.")
        else:
            try:
                with open(LAYOUT, "rb") as f:
                    new, old = json.loads(raw), json.loads(f.read())
                ok = (int(new["ledCount"]) == int(old["ledCount"]) and len(new["coords"]) == 3 * int(old["ledCount"])
                      and len(new["devices"]) == len(old["devices"]) and len(new["strings"]) == len(old["strings"]))
            except (OSError, ValueError, KeyError, TypeError):
                ok = False
            if not ok:
                raise StudioError("That mapping does not match these lights.")
        os.makedirs(LAYOUT_BACKUPS, exist_ok=True)
        if not os.path.exists(original):
            shutil.copyfile(LAYOUT, original)
        dated = "layout-" + time.strftime("%Y%m%d-%H%M%S") + ".json"
        shutil.copyfile(LAYOUT, os.path.join(LAYOUT_BACKUPS, dated))
        with open(LAYOUT + ".tmp", "wb") as f:
            f.write(raw)
        swap_in(LAYOUT + ".tmp", LAYOUT)
        QUEUES, TREE = transition_queues(), tree_devices()      # the remote's wipes and strand ends follow the new mapping
    return {"saved": True, "backup": "layout-backups/" + dated, "remoteCopy": False}


# ---------- mapping the lights with a camera ----------
# The mobile view films the lights flashing a code and works out from the film where each part of them is
# (mapview.js, studio/js/mapper.js). What is done here: say what the scene's parts are, flash the steps the page
# asks for, each for exactly as long as it says, and keep the map it sends back.
#
# A PART is what can be told apart on film: an LED, or, on a light that is sent fewer colors than it has LEDs, the
# run of LEDs one color goes to. Parts start at zero and span just the chosen device or the whole scene.

MAPPING = {"thread": None, "stop": threading.Event(), "lock": threading.Lock()}
def map_give_way():
    """Ends whatever the mapping screen has on the lights (the code being flashed, or how far the mapping has got),
    because something else is about to use them: a design was chosen, the lights were switched, a timer came round,
    LED Studio is trying a design out, the server is stopping. The lights are handed back before this returns. What
    was playing before the mapping is not brought back by it: whatever is taking over says what plays now.
    Returns what that was (for the server stopping, which wants it remembered), or None."""
    stop_locator()
    thread = MAPPING.get("thread")
    if not thread or not thread.is_alive() or thread is threading.current_thread():
        return None
    MAPPING["handover"] = True                          # (the mapping is not to bring back what was playing)
    MAPPING["stopped"] = (MAPPING["controllers"], MAPPING.get("owner"), time.monotonic())
    MAPPING["stop"].set()
    thread.join(8)
    note("The mapping screen's use of the lights was ended: something else is using them now")
    return MAPPING.get("was")


def map_indices(c):
    """Only address parts which can actually light up during a pass."""
    hidden = {i for first, last in c.excluded for i in range(first - 1, last)}
    return [i for i in range(selectable_count(c)) if i not in hidden]


def map_runs(c):
    return [led_span(c, i + 1, i + 1) for i in map_indices(c)]


def map_key(controllers, camera=True):
    """Bind the phone's choice to the scene and the exact order and sizes of its devices."""
    setup = [(c.ip, c.kind, c.leds, getattr(c, "frame", 0), getattr(c, "channels", None)) for c in controllers]
    if camera and any(c.excluded for c in controllers):
        setup.append([c.excluded for c in controllers])
    raw = json.dumps([SCENE["id"], setup]).encode("utf-8")  # noqa: F821
    return hashlib.sha256(raw).hexdigest()[:24]


def map_selected(target, camera=True):
    controllers = tuple(CONTROLLERS)
    key = map_key(controllers, camera)
    if target is None or target == key:  # older phones map the whole scene
        return controllers
    for i, c in enumerate(controllers):
        if target == "%s-%d" % (key, i):
            return (c,)
    raise StudioError("The setup changed. Close mapping and choose the lights again.")


def map_about():
    """What the mapping screen needs to know before it starts."""
    devices, first = [], 0
    controllers = tuple(CONTROLLERS)
    key = map_key(controllers)
    for i, c in enumerate(controllers):
        parts = len(map_runs(c))
        devices.append({"name": c.name, "kind": c.kind, "leds": c.leds, "parts": parts, "first": first,
                        "target": "%s-%d" % (key, i)})
        if c.excluded:
            devices[-1].update(indices=map_indices(c), slots=selectable_count(c))
        first += parts
    thread = MAPPING["thread"]
    return {"scene": SCENE["id"], "name": SCENE["name"](), "target": key,  # noqa: F821
            "parts": first, "leds": sum(c.leds for c in controllers), "devices": devices, "busy": bool(thread and thread.is_alive())}


def map_owner(body):
    owner = body.get("session", "")
    if not isinstance(owner, str) or not re.fullmatch("[a-zA-Z0-9-]{0,64}", owner):
        raise StudioError("Invalid mapping session.")
    return owner


def map_flash(body, controllers):
    """Flashes the steps the page asks for: {"steps": [{"seconds", "lit": which parts, a bit each, in base64}],
    "level": how bright, 0.05 to 1}. A step in colors has "r", "g" and "b" in place of "lit": which parts show red,
    which green, which blue (a part in all three is white). Whatever was playing is stopped for it and comes back
    afterwards. Answers once the lights are taken and the first step is about to show, so the page knows how long
    to go on filming: {"seconds", "parts"}."""
    owner = map_owner(body)
    if body.get("stop"):
        # Cancel even a brightness change still waiting for go_live(), without stopping another device.
        MAPPING["stopped"] = (controllers, owner, time.monotonic())
        with MAPPING["lock"]:
            if controllers == MAPPING.get("controllers") and owner == MAPPING.get("owner"):
                MAPPING["stop"].set()
        return {"stopped": True}
    if not controllers:
        raise StudioError("The lights have not been set up yet.")
    total, steps = sum(len(map_runs(c)) for c in controllers), []
    try:
        level, lead = float(body.get("level", 1)), float(body.get("lead", MAP_LEAD))
        if not 0.05 <= level <= 1 or not 0.3 <= lead <= 3:
            raise ValueError
        for step in body["steps"]:
            seconds = float(step["seconds"])
            masks = [base64.b64decode(str(step[key])) for key in (("lit", "lit", "lit") if "lit" in step else ("r", "g", "b"))]
            if not 0.1 <= seconds <= 3 or any(len(bits) != (total + 7) // 8 for bits in masks):
                raise ValueError
            # each part's color in this step: red 1, green 2, blue 4, added up
            steps.append((seconds, [sum((masks[c][k >> 3] >> (k & 7) & 1) << c for c in range(3)) for k in range(total)]))
        if not 1 <= len(steps) <= 60 or sum(sec for sec, _ in steps) > 45:
            raise ValueError
    except (KeyError, TypeError, ValueError):
        raise StudioError("Bad request.")
    errors = map_start(controllers, steps, level, "flash", asked=time.monotonic(), lead=lead, owner=owner)
    note("Flashing the mapping code: %d parts, %d steps, %.1f s" % (total, len(steps), sum(sec for sec, _ in steps)))
    return {"seconds": round(lead + sum(sec for sec, _ in steps), 2), "parts": total, "away": errors}


def map_start(controllers, steps, level, kind, asked=None, lead=None, owner=""):
    """Takes the lights and starts showing `steps` on them: the code ("flash"), or how far the mapping has got
    ("show"). A flash waits for nothing but another flash; a showing gives way to either, and what was playing
    before the first of them is remembered through all of them, to carry on with when the last is over."""
    def called_off():
        target, session, when = MAPPING.get("stopped", (None, None, 0))
        return asked is not None and controllers == target and session == owner and when >= asked

    with MAPPING["lock"]:
        if any(c not in CONTROLLERS for c in controllers):
            raise StudioError("The setup changed. Choose the lights again.")
        if any(not map_indices(c) for c in controllers):
            raise StudioError("A device has all its LEDs excluded. Restore LEDs or choose another device.")
        if called_off():
            return []
        thread = MAPPING["thread"]
        if thread and thread.is_alive():
            if owner != MAPPING.get("owner") and not MAPPING["stop"].is_set():
                raise StudioError("Another mapping session is using these lights. Finish it first.")
            if controllers != MAPPING["controllers"] and not MAPPING["stop"].is_set():
                raise StudioError("Other lights in this scene are being mapped. Finish that mapping first.")
            if MAPPING.get("kind") != "show":
                raise StudioError("The lights are flashing already. Wait for them to finish.")
            MAPPING["handover"] = True                  # (it is not to bring back what was playing: this is)
            MAPPING["stop"].set()
            thread.join(6)
            was = MAPPING.get("was")
        else:
            was = None                                  # what was playing, to carry on with afterwards
            if STREAMER.feeding() and STREAMER.current not in (ENDS_ID, PREVIEW_ID):
                was = (STREAMER.current, list(STREAMER.playlist) if STREAMER.playlist else None, STREAMER.seconds)
            STREAMER.stop()
        if STREAMER.feeding():
            # (the showing this takes over from had, in its last moment, brought back what was playing: that is
            # stopped again, and is what to carry on with afterwards)
            if STREAMER.current not in (ENDS_ID, PREVIEW_ID):
                was = (STREAMER.current, list(STREAMER.playlist) if STREAMER.playlist else None, STREAMER.seconds)
            STREAMER.stop()
        MAPPING["handover"] = False
        with STREAMER.gate:
            live, errors = on_all(lambda c: c.go_live(), controllers)
            cancelled = called_off()
            if errors or cancelled:
                on_all(lambda c: c.end_live(), list(live))
        if errors or cancelled:
            if was:
                STREAMER.play(*was)
            if cancelled:
                return []
            missing = ", ".join(c.name for c in controllers if c not in live)
            raise StudioError("Could not start mapping %s. %s Check the connection or choose a single device." %
                              (missing, errors[0]))
        MAPPING["owner"] = owner
        stop = MAPPING["stop"] = threading.Event()
        MAPPING["kind"], MAPPING["was"] = kind, was
        MAPPING["controllers"] = controllers
        MAPPING["thread"] = threading.Thread(target=map_run, args=(controllers, steps, was, stop, level, kind, lead), daemon=True)
        MAPPING["thread"].start()
    return errors


def map_show(body, controllers):
    """Shows on the lights themselves how far the mapping has got, until the next pass or for `seconds` (four
    minutes if not said): {"r": which parts show red, "g": which green, a bit each in base64, "level"}. A part in
    both is yellow. The mapping screen sends red for a part no pass has found, yellow for one found but not yet
    agreed on by two passes, green for one that is: a progress bar to walk along. With "b" as well (which show
    blue) a part in all three is white: the screen shows every light so while the brightness to map at is being
    chosen, and sends again as the slider moves, which changes what is showing without a break."""
    asked, owner = time.monotonic(), map_owner(body)
    if not controllers:
        raise StudioError("The lights have not been set up yet.")
    total = sum(len(map_runs(c)) for c in controllers)
    try:
        level, seconds = float(body.get("level", 0.5)), float(body.get("seconds", 240))
        masks = [base64.b64decode(str(body[key])) for key in ("r", "g", "b") if key != "b" or "b" in body]
        if not 0.05 <= level <= 1 or not 1 <= seconds <= 900 or any(len(bits) != (total + 7) // 8 for bits in masks):
            raise ValueError
    except (KeyError, TypeError, ValueError):
        raise StudioError("Bad request.")
    colors = [sum((masks[c][k >> 3] >> (k & 7) & 1) << c for c in range(len(masks))) for k in range(total)]
    with MAPPING["lock"]:
        thread = MAPPING["thread"]
        if (thread and thread.is_alive() and MAPPING.get("kind") == "show"
                and owner == MAPPING.get("owner") and controllers == MAPPING["controllers"] and not MAPPING["stop"].is_set()):
            MAPPING["blocks"], MAPPING["until"] = map_blocks(controllers, colors, level), time.monotonic() + seconds
            return {"shown": True, "seconds": seconds}
    map_start(controllers, [(seconds, colors)], level, "show", asked, owner=owner)
    return {"shown": True, "seconds": seconds}


# Seconds the lights stay dark before the first step, once they are taken, unless the page asks for more ("lead").
# It asks for a full second: the lights may have been showing how far the mapping has got until that moment, and
# the film has to hold a stretch of dark, and nothing before it, ahead of the code.
MAP_LEAD = 0.6


def map_blocks(controllers, lit, level):
    """One picture for the lights, as each controller takes it: lit says each part's color (red 1, green 2, blue 4,
    added up), level how bright."""
    full = max(1, min(255, round(255 * level)))
    shades = [bytes(full if color >> c & 1 else 0 for c in range(3)) for color in range(8)]
    blocks, part = [], 0
    for c in controllers:
        block = bytearray(c.leds * c.bytes_per_led)
        for first, past in map_runs(c):
            if lit[part]:
                for j in range(first, past):
                    o = j * c.bytes_per_led + (1 if c.bytes_per_led == 4 else 0)       # four-color strings take white first
                    block[o:o + 3] = shades[lit[part]]
            part += 1
        blocks.append(bytes(block))
    return blocks


def map_run(controllers, steps, was, stop, level=1.0, kind="flash", lead=None):
    sock, shading = socket.socket(socket.AF_INET, socket.SOCK_DGRAM), []
    try:
        for c in controllers:                           # a Govee light is not to shade one part into the next
            if c.kind == "govee":
                shading.append((c, c.blend))
                c.blend = False
        pictures = [map_blocks(controllers, lit, level) for _, lit in steps]       # every step's colors, ready before the first
        dark = [bytes(c.leds * c.bytes_per_led) for c in controllers]

        def show(blocks, until):
            # Sent at once and then again a few times a second (a light leaves the frame-by-frame mode if frames
            # stop coming), but not just before the next step is due: a light takes frames only so fast, and one
            # sent then would make it miss the step's first.
            while not stop.is_set():
                for c, block in zip(controllers, blocks):
                    if c.ready():
                        c.send(sock, output_frame(c, block))
                left = until - time.monotonic()
                if left <= 0.22:
                    stop.wait(max(0.0, left))
                    return
                stop.wait(0.12 if kind == "flash" else 0.5)

        due = time.monotonic() + ((lead or MAP_LEAD) if kind == "flash" else 0)
        if kind == "flash":
            show(dark, due)
            for (seconds, _), blocks in zip(steps, pictures):
                due += seconds
                show(blocks, due)
        else:
            # A showing goes on until its time is up, and may be changed as it goes (map_show does, for a slider
            # being moved): what to show, and until when, are looked up afresh each time round.
            MAPPING["blocks"], MAPPING["until"] = pictures[0], due + steps[0][0]
            while not stop.is_set() and time.monotonic() < MAPPING["until"]:
                for c, block in zip(controllers, MAPPING["blocks"]):
                    if c.ready():
                        c.send(sock, output_frame(c, block))
                stop.wait(0.2)
        if not stop.is_set():
            show(dark, time.monotonic() + 0.3)
    except Exception:
        note("Flashing the mapping code was stopped by an error:" + chr(10) + traceback.format_exc())
    finally:
        sock.close()
        for c, blend in shading:
            c.blend = blend

        def hand_back(c):
            try:
                c.end_live()
            except Exception as e:
                note("%s could not be handed back cleanly (%s: %s)" % (c.name, e.__class__.__name__, e))
        with STREAMER.gate:
            if not STREAMER.alive():
                for waiting in [POOL.submit(hand_back, c) for c in controllers]:
                    waiting.result()
        if kind == "flash":
            note("Flashing the mapping code is over; the lights were handed back")
        # (what was playing before comes back, unless another flash or showing is taking over, which will see to it)
        if was and not MAPPING.get("handover"):
            STREAMER.play(*was)


def map_fit_device(layout, first, coords, tall):
    """A camera pass over one device has no scene reference. Keep its old center and fit the new
    shape inside its previous width and height. A previously flat axis can gain depth or height."""
    old = layout["coords"][first:first + len(coords)]
    height = layout.get("tall") or 1
    centers, scales, limits = [], [1, (tall or height) / height, 1], []
    for axis in range(3):
        before, after = old[axis::3], coords[axis::3]
        centers.append(((min(before) + max(before)) / 2, (min(after) + max(after)) / 2))
        extent = (max(after) - min(after)) * scales[axis]
        if extent > 0:
            room = max(before) - min(before)
            if room > 0:
                limits.append(room / extent)
            limits.append((1 if axis == 1 else 2) / extent)
    scale = min(limits, default=1)
    for axis, (center, origin) in enumerate(centers):
        values = [(v - origin) * scales[axis] * scale for v in coords[axis::3]]
        # Keep an expanded axis inside the scene's normalized coordinates.
        center = max((0 if axis == 1 else -1) - min(values), min(center, 1 - max(values)))
        layout["coords"][first + axis:first + len(coords):3] = [round(center + v, 5) for v in values]


def map_save(body, controllers):
    """Keeps the map the page worked out: {"coords": [x, up, z for every LED], "tall"}. The map it replaces is kept,
    as with every change of map (LED Studio's mapping tools can bring it back). Nothing is sent to the lights."""
    with MAPS_LOCK:
        setup = CONTROLLERS
        partial = len(controllers) == 1 and len(setup) > 1
        try:
            with open(LAYOUT, encoding="utf-8") as f:
                layout = json.load(f)
            if not controllers or (not partial and controllers != tuple(setup)):
                raise ValueError
            if partial:
                index = setup.index(controllers[0])
                first = 3 * sum(c.leds for c in setup[:index])
                if ([(d["ip"], int(d["leds"])) for d in layout["devices"]] != [(c.ip, c.leds) for c in setup]
                        or len(layout["coords"]) != 3 * sum(c.leds for c in setup)):
                    raise ValueError
            total, coords = sum(c.leds for c in controllers), body["coords"]
            if (not isinstance(coords, list) or len(coords) != 3 * total
                    or any(not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(v) or abs(v) > 50 for v in coords)):
                raise ValueError
        except (OSError, KeyError, TypeError, ValueError):
            raise StudioError("That map does not match these lights.")
        if map_from(layout) == "controller":                # the controller's map stays to be chosen again (Devices page)
            map_keep(layout)
        tall = body.get("tall")
        if not isinstance(tall, (int, float)) or isinstance(tall, bool) or not 0.02 <= tall <= 6:
            tall = None
        if partial:
            map_fit_device(layout, first, coords, tall)
        else:
            layout["coords"] = [round(float(v), 5) for v in coords]
            if tall:
                layout["tall"] = round(float(tall), 4)
            else:
                layout.pop("tall", None)
        layout.pop("read", None)
        layout["mapped"] = "camera, %s" % time.strftime("%Y-%m-%d %H:%M")
        layout["from"] = "studio"
        saved = studio_save_layout(json.dumps(layout).encode("utf-8"), expected=setup)
        if partial and os.listdir(PREVIEWS):
            # The phone has only the selected device's points. Its thumbnails need the merged scene.
            saved["merged"] = {"coords": layout["coords"], "strings": layout["strings"],
                               "tall": layout.get("tall"), "mark": map_mark()}
        # Keep this update in the same map transaction as the save.
        if not partial and isinstance(body.get("shape"), dict):
            try:
                saved["pictures"] = preview_shape(body["shape"])["changed"]
            except StudioError:
                pass
    return saved


def map_shape(body, controllers):
    """Move existing thumbnails only if they still belong to the map just saved."""
    with MAPS_LOCK, ACTION:
        if not controllers or not body.get("mark") or body["mark"] != map_mark():
            raise StudioError("The map changed.")
        return preview_shape(body)


# ---------- the maps a scene has, by where each came from ----------
# A scene's lights can have two maps: the one their own controller holds (read when they were set up, and again
# whenever the Devices page asks), and one made here with a phone's camera. The one in use is layout.json, which
# says where it came from ("from"); the other waits beside the backups, and the Devices page swaps them. A map is
# put aside as it is at that moment, so what the mapping tools changed in it comes back with it. Only files here
# are touched: the one thing that asks the lights anything is reading the controller's map again.

MAP_KEPT = {"controller": "map-controller.json", "studio": "map-studio.json"}
MAPS_LOCK = threading.Lock()


def map_from(layout):
    """Where a map came from: "studio" (made here with a camera) or "controller" (read from the lights, or laid
    out by the Setup Wizard for lights that keep no map)."""
    said = layout.get("from")
    return said if said in MAP_KEPT else "studio" if str(layout.get("mapped") or "").startswith("camera") else "controller"


def map_fits(kept, layout):
    """Is this map one for the lights as they are set up now?"""
    try:
        n = int(layout["ledCount"])
        return (int(kept["ledCount"]) == n and len(kept["coords"]) == 3 * n
                and [int(d["leds"]) for d in kept["devices"]] == [int(d["leds"]) for d in layout["devices"]])
    except (KeyError, TypeError, ValueError):
        return False


def map_kept(which, layout):
    """The map put aside from that source, if there is one and it is for these lights."""
    try:
        with open(os.path.join(LAYOUT_BACKUPS, MAP_KEPT[which]), encoding="utf-8") as f:
            kept = json.load(f)
    except (OSError, ValueError):
        return None
    return kept if isinstance(kept, dict) and map_fits(kept, layout) else None


def map_keep(layout):
    """Puts a map aside, under where it came from."""
    which = map_from(layout)
    os.makedirs(LAYOUT_BACKUPS, exist_ok=True)
    path = os.path.join(LAYOUT_BACKUPS, MAP_KEPT[which])
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(dict(layout, **{"from": which}), f, separators=(",", ":"))
    swap_in(path + ".tmp", path)


def map_when(layout):
    """When a map was made or read, as it is written in it ("" if it does not say)."""
    made = str(layout.get("mapped") or "")
    return made[8:] if map_from(layout) == "studio" and made.startswith("camera, ") else str(layout.get("read") or "") if map_from(layout) == "controller" else ""


def map_with(layout, other, which):
    """The scene's layout with another map's places for its lights. The devices and their names stay as they are."""
    new = dict(layout)
    new["coords"] = other["coords"]
    for key in ("tall", "mapped", "read"):
        new.pop(key, None)
        if key in other:
            new[key] = other[key]
    new["from"] = which
    return new


def map_now():
    try:
        with open(LAYOUT, encoding="utf-8") as f:
            layout = json.load(f)
        return layout if isinstance(layout, dict) and map_fits(layout, layout) else None
    except (OSError, ValueError):
        return None


def map_choices():
    """The maps this scene can use: {"from": the one in use, "maps": [{"from", "when"}, ...], "refresh": whether
    its lights have a controller that can be asked for its map}."""
    layout = map_now()
    if layout is None:
        return {"from": "", "maps": [], "refresh": False}
    using, maps = map_from(layout), []
    for which in MAP_KEPT:
        one = layout if which == using else map_kept(which, layout)
        if one:
            maps.append({"from": which, "when": map_when(dict(one, **{"from": which}))})
    return {"from": using, "maps": maps, "refresh": bool(CONTROLLERS) and all(c.kind == "twinkly" for c in CONTROLLERS)}


def map_use(body):
    """Brings the map from {"from": "controller" or "studio"} into use, and puts the one in use aside."""
    which = body.get("from")
    if which not in MAP_KEPT:
        raise StudioError("Bad request.")
    with MAPS_LOCK:
        layout = map_now()
        if layout is None:
            raise StudioError("These lights have no map yet.")
        if map_from(layout) != which:
            kept = map_kept(which, layout)
            if kept is None:
                raise StudioError("There is no such map for these lights.")
            map_keep(layout)
            studio_save_layout(json.dumps(map_with(layout, kept, which), separators=(",", ":")).encode("utf-8"))
            note("The map in use is now the one from %s" % ("LED Studio" if which == "studio" else "the controller"))
    return map_choices()


def map_refresh():
    """Asks the lights' controllers for their map again. It becomes the controller's map here: in use at once if
    that is the map in use, else waiting to be chosen. Only reads from the lights. {"changed": is it in use}."""
    if not CONTROLLERS or any(c.kind != "twinkly" for c in CONTROLLERS):
        raise StudioError("These lights keep no map of their own to read.")
    read = setup_read([c.ip for c in CONTROLLERS], allow_default=False)["layout"]
    with MAPS_LOCK:
        layout = map_now()
        if layout is None or not map_fits(read, layout):
            raise StudioError("The lights are not as they were when they were set up. Run the Setup Wizard to set them up as they are now.")
        using = map_from(layout)
        taken = {"coords": read["coords"], "read": time.strftime("%Y-%m-%d %H:%M")}
        # (the height the controller's map is drawn at is the owner's own choice, on the Height slider: it stays)
        before = layout if using == "controller" else map_kept("controller", layout)
        if before and isinstance(before.get("tall"), (int, float)) and not isinstance(before.get("tall"), bool):
            taken["tall"] = before["tall"]
        fresh = map_with(layout, taken, "controller")
        if using == "controller":
            studio_save_layout(json.dumps(fresh, separators=(",", ":")).encode("utf-8"))
        else:
            map_keep(fresh)
        note("The controller's map was read again (%s)" % ("it is the map in use" if using == "controller" else "the map in use is LED Studio's"))
    return dict(map_choices(), changed=using == "controller")


MAP_PASSES = os.path.join(DATA, "map-passes")


def map_pass(body, controllers):
    """Keeps what the phone read from one pass: where in its picture it found each part, and how sure. Numbers
    only, a few tens of kilobytes: no picture of any kind is kept (a page from before this was so may still send
    one: it is dropped). The film itself is never sent here, nor kept anywhere: the phone reads it and lets it go.
    With these the map can be worked out again on this computer (tools/mapper/passes.mjs). The sixty newest are
    kept."""
    body.pop("still", None)
    if len(controllers) == 1 and len(CONTROLLERS) > 1:
        body["deviceIndex"] = CONTROLLERS.index(controllers[0])
    raw = json.dumps(body, separators=(",", ":")).encode("utf-8")
    if not isinstance(body.get("found"), list) or len(raw) > 2 * 1024 * 1024:
        raise StudioError("Bad request.")
    session = "".join(ch for ch in str(body.get("session", "")) if ch.isalnum())[:24] or "session"
    os.makedirs(MAP_PASSES, exist_ok=True)
    take = body.get("take")
    take = take % 100 if isinstance(take, int) and not isinstance(take, bool) else 0
    name = "pass-%s-%s-%02d.json" % (time.strftime("%Y%m%d-%H%M%S"), session, take)
    with open(os.path.join(MAP_PASSES, name), "wb") as f:
        f.write(raw)
    for old in sorted(n for n in os.listdir(MAP_PASSES) if n.startswith("pass-"))[:-60]:
        try:
            os.remove(os.path.join(MAP_PASSES, old))
        except OSError:
            pass
    return {"saved": name, "bytes": len(raw)}


# ---------- Exclude LEDs (Tools and the mobile scene settings) ----------
# The selection belongs to one open editor. When a design is playing we replace only this controller's
# outgoing frame. An idle controller needs its own temporary feed, released if the editor goes away.
LOCATOR = None
LOCATOR_SECONDS = 20


def locating(c):
    active = LOCATOR
    if (active and active["device"] is c and active["until"] > time.monotonic()
            and not active["stop"].is_set() and (not active["feed"] or STREAMER.feeding())):
        return active
    return None


def output_frame(c, block):
    """Last step after fades, wipes and white-channel conversion. Never modify stored frames."""
    active = locating(c)
    if active:
        block = active["block"]
    spans = getattr(c, "blackouts", ())
    if not spans:
        return block
    out = bytearray(block)
    for start, end, dark in spans:
        out[start:end] = dark
    return bytes(out)


def locate_idle(active, was_off):
    c = active["device"]
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            while locating(c) is active:
                if c.ready():
                    c.send(sock, output_frame(c, active["block"]))
                active["stop"].wait(0.1)
    finally:
        active["stop"].set()
        with STREAMER.gate:
            try:
                c.end_live()
                if was_off or (c.kind == "twinkly" and c.excluded):
                    c.set_mode("off")
            except ControllerError as err:
                note("Could not restore %s after selecting LEDs: %s" % (c.name, err))


def stop_locator():
    global LOCATOR
    active = LOCATOR
    if active:
        active["stop"].set()
        if active.get("thread"):
            active["thread"].join(8)
        if LOCATOR is active:
            LOCATOR = None


def start_locator(c, owner, block):
    global LOCATOR
    with MAPPING["lock"]:
        if MAPPING["thread"] and MAPPING["thread"].is_alive():
            raise StudioError("Finish camera mapping before selecting LEDs.")
        if LOCATOR:
            if locating(LOCATOR["device"]) and LOCATOR["owner"] != owner:
                raise StudioError("Another editor is selecting LEDs in this scene.")
            stop_locator()
        active = {"owner": owner, "device": c, "block": block, "stop": threading.Event(), "feed": STREAMER.feeding()}
        if active["feed"]:
            if not c.ready() or c.down:
                raise StudioError("This device is not connected.")
        else:
            with STREAMER.gate:
                was_off = c.kind == "twinkly" and c.mode() == "off"
                c.go_live()
            active["thread"] = threading.Thread(target=locate_idle, args=(active, was_off), daemon=True)
        active["until"] = time.monotonic() + LOCATOR_SECONDS
        LOCATOR = active
        if not active["feed"]:
            active["thread"].start()


def exclusion_devices():
    controllers = tuple(CONTROLLERS)
    key = map_key(controllers, camera=False)
    return [{"scene": SCENE["id"], "group": SCENE["name"](), "name": c.name,  # noqa: F821
             "target": "%s-%d" % (key, i), "count": selectable_count(c), "excluded": c.excluded,
             "sections": selectable_count(c) < c.leds or leds_per_section(c) > 1}
            for i, c in enumerate(controllers) if c.leds > 0]


def edit_exclusions(body):
    """All positions are local to the device. Add or subtract from the current list under the scene lock."""
    action, owner = body.get("action"), body.get("owner")
    if not isinstance(owner, str) or not re.fullmatch(r"[a-zA-Z0-9-]{8,64}", owner):
        raise StudioError("Invalid selection session.")
    with ACTION:
        if action == "stop":
            if LOCATOR and LOCATOR["owner"] == owner:
                stop_locator()
            return {"stopped": True}
        target = body.get("target")
        if not isinstance(target, str) or "-" not in target:
            raise StudioError("Choose a device.")
        c, = map_selected(target, camera=False)
        active = locating(c)
        if action in ("move", "keep") and (not active or active["owner"] != owner):
            raise StudioError("Live selection ended. Restart it to see the lights.")
        if action == "keep":
            active["until"] = time.monotonic() + LOCATOR_SECONDS
            return {"excluded": c.excluded}
        first, last = body.get("first"), body.get("last")
        count = selectable_count(c)
        if type(first) is not int or type(last) is not int or not 1 <= first <= last <= count:
            raise StudioError("Choose a valid range on this device.")
        if action in ("start", "move"):
            a, b = led_span(c, first, last)
            width = c.bytes_per_led
            white = bytes([0, 140, 140, 140] if width == 4 else [140, 140, 140])
            block = bytes(a * width) + white * (b - a) + bytes((c.leds - b) * width)
            if action == "start":
                start_locator(c, owner, block)
            else:
                active["block"] = block
                active["until"] = time.monotonic() + LOCATOR_SECONDS
        elif action in ("exclude", "restore"):
            if action == "exclude":
                ranges = led_ranges((*c.excluded, (first, last)), count)
            else:
                # Subtracting a range may split a saved range into two.
                ranges = tuple(pair for a, b in c.excluded for pair in
                               ((a, min(b, first - 1)), (max(a, last + 1), b)) if pair[0] <= pair[1])
            if ranges != c.excluded:
                rewrite_device(c, excluded=ranges)
                set_excluded(c, ranges)
        else:
            raise StudioError("Unknown LED selection action.")
        return {"excluded": c.excluded}


# ---------- setting up: finding the lights on the network and reading what they are ----------
# LED Studio's first-run wizard uses these. Everything here only asks the lights about themselves, the way the
# Twinkly app does when it looks for them; the one thing that changes is this server's own config.json and layout.json.

SETUP_SIGNINS = {}          # controllers the wizard has signed in to, by address, so each is only signed in to once
CONFIG_BACKUPS = os.path.join(os.path.dirname(os.path.abspath(CONFIG_PATH)), "setup-backups")


def home_address(ip):
    """True for an address on a home network (or this machine). The wizard will not talk to anything else."""
    try:
        return isinstance(ip, str) and ipaddress.IPv4Address(ip).is_private
    except ValueError:
        return False


def setup_controller(ip, name="", leds=0, bytes_per_led=3):
    """The controller object for an address: the one already in use if there is one, so no new sign-in is needed."""
    for c in CONTROLLERS:
        if c.ip == ip:
            return c
    # Two simultaneous searches must use the same sign-in and request lock.
    c = SETUP_SIGNINS.setdefault(ip, Controller(name or ip, ip, leds, bytes_per_led))
    c.down = False                                      # nothing in the background retries these: the wizard does
    return c


def setup_broadcast(seconds=2.5):
    """Asks every Twinkly device on the network to answer, as the Twinkly app does. Returns their addresses."""
    found, targets = set(), {("255.255.255.255", 5555)}
    try:
        probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        probe.connect(("10.255.255.255", 1))                # sends nothing: just learns this machine's own address
        mine = probe.getsockname()[0]
        probe.close()
        targets.add((mine.rsplit(".", 1)[0] + ".255", 5555))
    except OSError:
        pass
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        sock.bind(("", 0))
        end = time.monotonic() + seconds
        sent = 0.0
        while time.monotonic() < end:
            if time.monotonic() - sent > 0.8:               # ask a few times; a busy device can miss one
                sent = time.monotonic()
                for target in targets:
                    try:
                        sock.sendto(b"\x01discover", target)
                    except OSError:
                        pass
            sock.settimeout(0.25)
            try:
                data, sender = sock.recvfrom(1024)
            except OSError:
                continue
            if b"OK" in data and home_address(sender[0]):
                found.add(sender[0])
    except OSError:
        pass
    finally:
        sock.close()
    return found


def setup_neighbours():
    """The addresses to ask one by one, from LED_STUDIO_FIND_IN: home networks such as 192.168.1.0/24, with commas
    between them. Empty unless it is set. Each can hold at most 256 addresses, and there can be four."""
    hosts = []
    for text in [t.strip() for t in os.environ.get("LED_STUDIO_FIND_IN", "").split(",") if t.strip()][:4]:
        try:
            net = ipaddress.IPv4Network(text, strict=False)
        except ValueError:
            net = None
        if net is None or not net.is_private or net.prefixlen < 24:
            note("LED_STUDIO_FIND_IN: %s was left out. It should be a home network such as 192.168.1.0/24, and no larger." % ascii(text[:40]))
            continue
        hosts += [str(ip) for ip in net.hosts()]
    return hosts


def setup_ask_each(hosts):
    """Puts the broadcast's question to each address in turn, for a container whose own network keeps broadcasts in.
    Returns the addresses that answered."""
    found = set()
    if not hosts:
        return found
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:

        def listen(seconds):
            end = time.monotonic() + seconds
            while time.monotonic() < end:
                sock.settimeout(max(0.001, end - time.monotonic()))
                try:
                    data, sender = sock.recvfrom(1024)
                except OSError:                             # nothing yet, or an address with nobody at it
                    continue
                if b"OK" in data and sender[1] == 5555 and sender[0] in asked:
                    found.add(sender[0])

        asked = set(hosts)
        for _ in range(2):                                  # a busy device can miss one
            for host in hosts:
                try:
                    sock.sendto(b"\x01discover", (host, 5555))
                except OSError:
                    pass
                listen(0.004)                               # not all at once: a router may drop a burst
            listen(0.8)
    return found


def setup_describe(ip, test_pro=False):
    """What one device says about itself, or None if nothing Twinkly answers at that address."""
    c = setup_controller(ip)
    try:
        with c.lock:
            g = c._http("GET", "gestalt")                  # public, no session header
            c.down = False
            gen1 = is_gen1_gestalt(g)
            # Searches can run while an effect plays. Only configure a wizard-owned
            # connection here. The live sender changes protocol only on setup_save.
            active = c in CONTROLLERS
            previous = c if (active or c._protocol_known) and c.gen1 == gen1 else None
            if not active:
                c.gen1 = gen1
            firmware = g.get("fw_version", "")
            if not twinkly_pro(g) and not parse_fw_version(firmware) and (
                    gen1 or g.get("fw_family") or g.get("hardware_version")):
                try:
                    firmware = c._http("GET", "fw/version").get("version", "")
                except (OSError, ValueError, ControllerError, HTTPException):
                    firmware = ""
            protocol = twinkly_rt_version(g, firmware, previous)
            if not active:
                c.rt_version = protocol
                c._protocol_known = bool(parse_fw_version(firmware)) or previous is not None
        profile = str(g.get("led_profile") or "RGB")
        width = int(g.get("bytes_per_led") or (4 if "W" in profile.upper() else 3))
        leds = int(g.get("number_of_led") or 0)
        rate = float(g.get("frame_rate") or 12)
        capacity = int(g.get("movie_capacity") or 0)
    except Exception:
        return None
    mode = g.get("compatibility_mode")
    mode = mode if mode in ("enabled", "disabled") else "unknown"
    note("%s: Compatibility Mode in gestalt: %s" % (ip, mode), detail=True)
    info = {"ip": ip, "name": str(g.get("device_name") or ip)[:60], "product": str(g.get("product_code") or ""),
            "leds": leds, "bytes": 4 if width == 4 else 3, "profile": profile, "frameRate": rate,
            "movieCapacity": capacity, "inUse": active, "gen1": gen1, "rtVersion": protocol,
            "scene": SCENE["name"]() if any(k.ip == ip for k in CONTROLLERS) else SCENE["used_by"](ip),      # noqa: F821
            "group": None, "signedIn": False}
    if info["leds"] <= 0:
        return None
    try:
        trial = test_pro and info["product"] == "TWPRO500WRLP" and not info["inUse"] and not info["scene"]
        if gen1:
            # Some Gen 1 firmware hangs on /summary. Require an authenticated
            # request before considering a missing map to be a supported case.
            c.call("GET", "led/mode")
            group = {}
        else:
            group = c.call("GET", "summary", test_pro=trial).get("group") or {}
        info["signedIn"] = True
        if group.get("mode") in ("master", "slave") and group.get("uid"):
            info["group"] = {"uid": str(group["uid"]), "leader": group["mode"] == "master",
                             "offset": int(group.get("offset") or 0), "size": int(group.get("size") or 0)}
    except SignInError as e:
        info["signInError"] = str(e)
        info["signInStatus"] = e.status
        info["compatibilityMode"] = mode
    except (ControllerError, ValueError, TypeError):
        pass
    return info


def setup_find(extra):
    """Looks for lights: everything that answers the broadcast, the ones already in use, and any addresses typed in.
    Returns the devices and the ways they can be used: each group made in the Twinkly app, and each device alone."""
    each = POOL.submit(setup_ask_each, setup_neighbours())      # while the broadcast is out
    ips = setup_broadcast() | each.result() | {c.ip for c in CONTROLLERS if c.kind == "twinkly"} | {ip for ip in extra if home_address(ip)}
    futures = [POOL.submit(setup_describe, ip) for ip in sorted(ips)]
    devices = [d for d in (f.result() for f in futures) if d]
    note("Looking for lights: tried %d addresses (%s), %d answered: %s" % (
        len(ips), ", ".join(sorted(ips)) or "none", len(devices),
        "; ".join("%s at %s, %s lights, %s, %s" % (d["name"], d["ip"], d["leds"], d["profile"], d["product"] or "no product code") for d in devices) or "none"))
    choices, groups = [], {}
    for d in devices:
        if d["group"]:
            groups.setdefault(d["group"]["uid"], []).append(d)
    for uid, members in groups.items():
        members.sort(key=lambda d: (not d["group"]["leader"], d["group"]["offset"]))     # the leader first, then in the group's own order
        size = max(d["group"]["size"] for d in members)
        choices.append({"kind": "group", "ips": [d["ip"] for d in members], "leds": sum(d["leds"] for d in members),
                        "expected": size, "complete": size == 0 or sum(d["leds"] for d in members) == size,
                        "hasLeader": members[0]["group"]["leader"]})
    for d in devices:
        if not d["group"]:
            choices.append({"kind": "single", "ips": [d["ip"]], "leds": d["leds"], "expected": d["leds"], "complete": True, "hasLeader": True})
    choices.sort(key=lambda ch: -ch["leds"])
    return {"devices": devices, "choices": choices, "inUse": [c.ip for c in CONTROLLERS if c.kind == "twinkly"]}


PRO_START = "/xled/v2/security/handshake/start"


def pro_reply_shape(data):
    """For a protobuf reply, keep only the sizes of its top-level byte fields, never their contents."""
    stream = io.BytesIO(data)

    def number():
        value = 0
        for shift in range(0, 70, 7):
            byte = stream.read(1)
            if not byte:
                break
            value |= (byte[0] & 127) << shift
            if byte[0] < 128:
                return value
        raise ValueError

    sizes = []
    try:
        while stream.tell() < len(data):
            field, kind = divmod(number(), 8)
            if not 1 <= field <= 255 or len(sizes) >= 16:
                return ""
            if kind == 0:
                number()                     # skip a scalar without recording its value
            elif kind == 2:
                length = number()
                if length > len(data) - stream.tell():
                    return ""
                sizes.append("%d=%d" % (field, length))
                stream.seek(length, 1)
            else:
                return ""
    except ValueError:
        return ""
    return ", byte field lengths " + ", ".join(sizes) if sizes else ""


def setup_pro_test(c, mode):
    """Test the opening exchange only. Even a 200 is not a verified session."""
    with c.lock:
        if c.token:
            return "A new session is available. Try again."
        # Ask only the selected controller. No proxies, redirects or v1 credentials.
        conn = HTTPConnection(c.ip, timeout=RETRY_TIMEOUT)
        firmware = "unknown"
        try:
            conn.request("GET", "/xled/v1/fw/version")
            with conn.getresponse() as resp:
                if resp.status == 200:
                    reply = json.loads(resp.read(1024))
                    version = reply.get("version") if isinstance(reply, dict) else None
                    if isinstance(version, str) and re.fullmatch(r"[0-9]+(?:\.[0-9]+){1,4}", version):
                        firmware = version
        except (ValueError, OSError, HTTPException):
            pass                            # a missing firmware version should not stop the test
        finally:
            conn.close()
        note("%s TWPRO500WRLP: firmware %s, Compatibility Mode %s. Testing POST %s." %
             (c.ip, firmware, mode, PRO_START))
        try:
            conn.request("POST", PRO_START, secure.twinkly_start(), {"Content-Type": "application/x-protobuf"})
            with conn.getresponse() as resp:
                status = resp.status
                kind = resp.headers.get_content_type()
                if kind not in ("application/x-protobuf", "application/protobuf", "application/json", "text/plain"):
                    kind = "other"
                # Never log controller data, keys, or response headers. Bound even an unexpected reply.
                data = resp.read(4097)
                shape = pro_reply_shape(data) if len(data) <= 4096 and kind.endswith("protobuf") else ""
                note("%s POST %s returned HTTP %d (%s, %s bytes%s). No v2 session was established." %
                     (c.ip, PRO_START, status, kind, len(data) if len(data) <= 4096 else "over 4096", shape))
                return "The v2 handshake test returned HTTP %d. Studio is still signed out." % status
        except (OSError, HTTPException, ValueError) as e:
            note("%s POST %s did not complete (%s)." % (c.ip, PRO_START, type(e).__name__))
            return "The v2 handshake test did not complete."
        finally:
            conn.close()


def setup_read(ips, test_pro=False, allow_default=True):
    """Reads everything needed to use these devices, in this order: what each is, its 3D map and how its string is
    split. Read-only. Returns the settings and mapping that setup_save would store, plus a short report."""
    if not ips or len(ips) > 16 or len(set(ips)) != len(ips) or not all(home_address(ip) for ip in ips):
        raise StudioError("Choose the lights to set up first.")
    controllers, devices, strings, coords, report, offset = [], [], [], [], [], 0
    for ip in ips:
        d = setup_describe(ip, test_pro=test_pro and len(ips) == 1)
        if not d:
            raise StudioError("Nothing answered at %s. Check the lights are powered on and connected to WiFi." % ip)
        # Group information is optional, but a refused sign-in would just be repeated for the map.
        if d.get("signInError"):
            message = "%s: %s" % (d["name"], d["signInError"])
            # Beta only. No test during searches, playback, group reads or map refreshes.
            if (test_pro and len(ips) == 1 and d["product"] == "TWPRO500WRLP"
                    and not d["inUse"] and not d["scene"] and d["signInStatus"] in (401, 403)):
                message += " " + setup_pro_test(setup_controller(ip), d["compatibilityMode"])
            raise StudioError(message)
        if d["gen1"] and not d["signedIn"]:
            raise StudioError("%s could not confirm access to its lighting mode. Check its connection and retry." % d["name"])
        if d["rtVersion"] == 1 and d["leds"] > 255:
            raise StudioError("%s reports %d LEDs. UDP v1 supports at most 255 per controller." % (d["name"], d["leds"]))
        c = setup_controller(ip)
        placeholder = False
        try:
            layout = c.call("GET", "led/layout/full")
        except LayoutUnavailable as e:
            if not d["gen1"] or not allow_default or d["inUse"] or d["scene"]:
                raise StudioError("%s has no stored map. The existing map is unchanged. Use Map lights on the phone." % d["name"]) from e
            placeholder = True
            layout = {"source": "default"}
            note("%s: Gen 1 layout unavailable (HTTP 404). Using a temporary cone for first setup." % d["name"])
        except SignInError as e:
            raise StudioError("%s: %s" % (d["name"], e)) from e
        except ControllerError as e:
            raise StudioError("%s would not give its map (%s)." % (d["name"], e))
        if placeholder:
            coords += default_cone_coords(d["leds"])
        else:
            coords += controller_coords(layout, d["name"], d["leds"])
        try:
            parts = [(int(s["first_led_id"]), int(s["length"])) for s in c.call("GET", "led/config").get("strings", [])]
            parts = [(a, n) for a, n in parts if n > 0 and 0 <= a and a + n <= d["leds"]]
        except (ControllerError, KeyError, ValueError, TypeError) as e:
            if d["gen1"] and isinstance(e, SignInError):
                raise StudioError("%s: %s" % (d["name"], e)) from e
            if d["gen1"] and not c.token:
                raise StudioError("%s lost its connection while reading strand details. Retry setup." % d["name"])
            parts = []
        if sum(n for _, n in parts) != d["leds"]:
            parts = [(0, d["leds"])]                        # the device did not say: treat it as one piece
        strings += [[offset + a, n] for a, n in parts]
        controllers.append({"name": d["name"], "ip": ip, "leds": d["leds"], "bytes": d["bytes"]})
        if d["gen1"] or c.gen1:
            controllers[-1]["gen1"] = d["gen1"]
        if d["rtVersion"] != 3 or c.rt_version != 3:
            controllers[-1]["rt_version"] = d["rtVersion"]
        if c.empty_verify:
            controllers[-1]["emptyVerify"] = True
        devices.append({"name": d["name"], "ip": ip, "product": d["product"], "leds": d["leds"], "offset": offset,
                        "profile": "RGBW" if d["bytes"] == 4 else "RGB", "frameRate": d["frameRate"], "movieCapacity": d["movieCapacity"]})
        source = str(layout.get("source") or "")
        report.append({"name": d["name"], "leds": d["leds"], "strands": len(parts), "source": source,
                       "gen1": d["gen1"], "placeholder": placeholder,
                       "mapped3d": source == "3d" and not layout.get("synthesized")})
        offset += d["leds"]
    return {"controllers": controllers, "report": report,
            "layout": {"devices": devices, "ledCount": offset, "strings": strings, "coords": coords}}


# ----- setting up lights that hang off a Hue bridge -----
# The steps the wizard takes: find a bridge, be let in (its button has to be pressed), list its entertainment
# areas, read the chosen one. Like the rest of the setup, this only reads: nothing on the bridge changes, apart
# from the bridge adding this program to the list of apps it lets in.

def known_address(address):
    """True for a device address the wizard may use: a home-network address, or one of those and an area's id."""
    if is_hue(address):
        ip, area = address.split("#", 1)
        return home_address(ip) and bool(re.match(r"^[0-9a-fA-F-]{8,40}$", area))
    return home_address(address)


def setup_hue_find(extra):
    """Bridges on the network, and whether this server has been let in to each."""
    ips = hue.find_bridges() | {ip for ip in extra if home_address(ip)}
    ips |= {c.bridge_ip for c in CONTROLLERS if c.kind == "hue"}
    found = [b for b in POOL.map(hue.bridge_info, sorted(ip for ip in ips if home_address(ip))) if b]
    for b in found:
        b["paired"] = bool(SCENE["hue_keys"](b["ip"]))      # noqa: F821
    note("Looking for Hue bridges: tried %s, found %s" % (", ".join(sorted(ips)) or "nothing", "; ".join("%s at %s (%s)" % (b["name"], b["ip"], b["model"]) for b in found) or "none"))
    return {"bridges": found}


def setup_hue_pair(ip):
    """One try at being let in. {"paired": True} once the bridge's button has been pressed."""
    if not home_address(ip):
        raise StudioError("That is not an address on your home network.")
    if SCENE["hue_keys"](ip):                                # noqa: F821
        return {"paired": True}
    try:
        keys = hue.pair(ip)
    except hue.HueError as e:
        raise StudioError(str(e))
    if keys is None:
        return {"paired": False}
    SCENE["hue_keep"](ip, keys)                              # noqa: F821
    note("The Hue bridge at %s has let this server in" % ip)
    return {"paired": True}


def hue_bridge(ip):
    keys = SCENE["hue_keys"](ip) if home_address(ip) else None      # noqa: F821
    if not keys:
        raise StudioError("This server has not been let in to that bridge yet.")
    return hue.Bridge(ip, keys["key"], keys["client_key"])


def setup_hue_areas(ip):
    """The bridge's entertainment areas, with the lights in each."""
    try:
        areas = hue_bridge(ip).areas()
    except hue.HueError as e:
        raise StudioError(str(e))
    out = []
    for a in areas:
        address = "%s#%s" % (ip, a["id"])
        names = []
        for c in a["channels"]:
            names += [n for n in c["lights"] if n not in names]
        mine = any(k.ip == address for k in CONTROLLERS)
        out.append({"id": a["id"], "name": a["name"], "address": address, "leds": len(a["channels"]), "lights": names, "inUse": mine,
                    "scene": SCENE["name"]() if mine else SCENE["used_by"](address), "busy": a["active"]})      # noqa: F821
    note("Hue bridge at %s has %d entertainment areas: %s" % (ip, len(out), "; ".join("%s (%d channels)" % (a["name"], a["leds"]) for a in out) or "none"))
    return {"areas": out}


def setup_hue_read(ip, area_id):
    """What setup_save needs for one entertainment area. Each channel is one light, placed where the Hue app has it:
    across the room, up from the floor, and towards the front."""
    try:
        area = next((a for a in hue_bridge(ip).areas() if a["id"] == area_id), None)
    except hue.HueError as e:
        raise StudioError(str(e))
    if area is None or not area["channels"]:
        raise StudioError("That entertainment area has no lights in it. Add lights to it in the Hue app, then try again.")
    n, address, coords = len(area["channels"]), "%s#%s" % (ip, area_id), []
    for c in area["channels"]:
        coords += [round(c["x"], 5), round((c["z"] + 1) / 2, 5), round(c["y"], 5)]
    return {"controllers": [{"name": area["name"], "ip": address, "leds": n, "bytes": 3, "kind": "hue", "channels": [c["id"] for c in area["channels"]]}],
            "report": [{"name": area["name"], "leds": n, "strands": 1, "source": "hue", "mapped3d": True}],
            "layout": {"devices": [{"name": area["name"], "ip": address, "product": "Hue entertainment area", "leds": n, "offset": 0,
                                    "profile": "RGB", "frameRate": 25, "movieCapacity": 0}],
                       "ledCount": n, "strings": [[0, n]], "coords": coords,
                       "tall": 2.0}}                       # (up is kept from 0 to 1 where across runs from -1 to 1: drawn twice as tall, the room's own shape)


# ----- setting up a Govee light -----
# A light does not say how many sections it has or how it is hung, so the wizard asks: the number of sections
# becomes its number of lights here, and the shape gives each one a place.

GOVEE_SHAPES = ("line", "column", "ring", "frame", "spiral")


def _h7076():
    """Where the sections of the up-down wall light sit, as a map: the model in studio/models/govee-h7076.glb
    divided by its height (0.26), depth turned round. Found on a real one in December 2026, by showing it
    pictures of 36 colors and having someone at the light say what each part showed:
      0        the large top light
      1        the large bottom light
      2 - 18   up the left strip, as you face the light
      19 - 35  up the right strip
    That is what a frame of 36 colors does. Given 35, the light shows the first on both large lights and the rest
    on the strips; given fewer still, it stretches them over its sections; it ignores a frame of 37 or more."""
    tall, side, deep, low, run = 0.26, 0.0658, 0.0147, 0.028, 0.206
    strip = [(low + run * (k + 0.5) / 17) / tall for k in range(17)]
    places = [(0.0, 0.99, 0.0), (0.0, 0.01, 0.0)] + [(-side / tall, y, deep / tall) for y in strip] + [(side / tall, y, deep / tall) for y in strip]
    return [round(v, 5) for p in places for v in p]


# Govee lights whose make-up LED Studio knows, by model number: how many sections each takes and where they sit.
# The wizard then has nothing to ask, and the Scene Builder draws the light's 3D model (studio/js/models.js).
GOVEE_KNOWN = {
    # gap: fed much faster than twelve frames a second, this light is too busy to answer anything else. Measured on a
    # real one: at 12 a second it answered 11 questions of 12, at 15 ten, at 18 eight, at 20 four.
    "H7076": {"what": "up-down wall light", "sections": 36, "strings": [[0, 1], [1, 1], [2, 17], [19, 17]], "coords": _h7076(), "gap": 0.083,
              "note": "Its large top light and its large bottom light are a section each; seventeen more run up each side strip."},
}


def leds_per_section(c):
    """How many LEDs each light of a device really is: 6 for a strip of 240 LEDs driven as 40 sections, 1 for a
    string where every bulb is its own light. Only where the model info database has both numbers and they
    divide evenly."""
    make, model = model_of(c)
    if 0 < getattr(c, "frame", 0) < c.leds:            # mapped LED by LED already (a net, permanent lights): each is one
        return 1
    try:
        leds, sections = int(catalog.fact(make, model, "leds") or 0), int(catalog.fact(make, model, "sections") or 0)
    except (TypeError, ValueError):
        return 1
    if catalog.fact(make, model, "driven") != "sections" or leds <= 0 or sections <= 0 or leds % sections:
        return 1
    if (getattr(c, "frame", 0) or c.leds) != sections:  # set up with some other number of sections: nothing is known of those
        return 1
    return leds // sections


def has_shape(c):
    """Is it a light with a shape of its own (a net over a shrub, a net on a wall) that it was mapped in? Such a
    light is not a string to be bent in the Scene Builder."""
    make, model = model_of(c)
    return bool(catalog.layout(make, model)) and catalog.pixels(make, model) == c.leds


def spacing_of(c):
    """How far apart a device's lights are, in centimetres: known for its kind, or as it was told; 0 if neither."""
    make, model = model_of(c)
    return catalog.spacing_cm(make, model, lights_drawn(c)) or getattr(c, "spacing", 0) or 0


def lights_drawn(c):
    """How many lights a device's length is shared among: the sections it is sent, which for a strip cut short is
    more than it now has; but every one of its LEDs for a light mapped LED by LED and sent fewer colors."""
    frame = getattr(c, "frame", 0) or c.leds
    return c.leds if frame < c.leds else frame


def model_of(c):
    """A device's make and model, as the model info database files them: a Govee light's model number, a string of
    fairy lights' product code (as its controller gave it when it was set up)."""
    if c.kind == "govee":
        return "govee", getattr(c, "sku", "") or ""
    if c.kind == "hue":
        return "hue", ""
    try:
        return "twinkly", str(TREE[CONTROLLERS.index(c)].get("product") or "")
    except (ValueError, IndexError, NameError, AttributeError):
        return "twinkly", ""


def device_spacing(body):
    """Keeps how far apart one device's lights are (asked in the Scene Builder for a string set up before this
    was asked). Only config.json changes; nothing is sent to the device."""
    global CONFIG
    ip, cm = str(body.get("ip") or ""), tidy_spacing(body.get("spacing"))
    if cm is None:
        raise StudioError("Give the distance between lights in centimeters, from %s to %s." % SPACING_RANGE)
    with ACTION:
        target = next((c for c in CONTROLLERS if c.ip == ip), None)
        if target is None:
            raise StudioError("That device is not part of this scene any more.")
        config = dict(CONFIG)
        config["controllers"] = [dict(c, spacing=cm) if c.get("ip") == ip else c for c in CONFIG.get("controllers", [])]
        with open(CONFIG_PATH + ".tmp", "w", encoding="utf-8") as f:
            f.write(json.dumps(config, indent=2))
        swap_in(CONFIG_PATH + ".tmp", CONFIG_PATH)
        CONFIG = config
        target.spacing = cm
    return {"ip": ip, "spacing": cm}


def govee_places(shape, n):
    """Where each of n sections sits for a shape: [x, up, z, ...], inside a box one unit high."""
    coords = []
    for i in range(n):
        t = i / (n - 1) if n > 1 else 0.5
        if shape == "column":
            p = (0.0, t, 0.0)
        elif shape == "ring":
            a = 2 * math.pi * i / n
            p = (0.5 * math.cos(a), 0.5 + 0.5 * math.sin(a), 0.0)
        elif shape == "frame":                      # round a rectangle twice as wide as it is high, from the bottom left
            d = 6.0 * i / n
            p = (-1 + d, 0.0, 0.0) if d < 2 else (1.0, d - 2, 0.0) if d < 3 else (1 - (d - 3), 1.0, 0.0) if d < 5 else (-1.0, 1 - (d - 5), 0.0)
        elif shape == "spiral":                     # wound round a cone, bottom to top
            turns = max(2.0, n / 12.0)
            r = 0.6 * (1 - 0.85 * t)
            p = (r * math.cos(2 * math.pi * turns * t), t, r * math.sin(2 * math.pi * turns * t))
        else:
            p = (-1 + 2 * t, 0.5, 0.0)
        coords += [round(p[0], 5), round(p[1], 5), round(p[2], 5)]
    return coords


# Lights with a shape of their own that the model info database describes ("layout" in catalog.json): a net pulled
# over a shrub (a dome of strands from a hub at the top), a net laid on a hedge or a wall (a grid of drops). Makers
# do not publish the order the LEDs are wired in, so each shape has the likely orders, the database's guess first;
# the Setup Wizard offers them, and stepping one section at a time along the real light shows which is right.
GOVEE_ORDERS = {
    "dome": [("strands-snake-from-rim", "Strand by strand, zig-zag: up the first strand from the rim, down the next"),
             ("strands-snake-from-top", "Strand by strand, zig-zag: down the first strand from the top, up the next"),
             ("strands-from-rim", "Each strand from the rim up to the top"),
             ("strands-from-top", "Each strand from the top down to the rim")],
    "grid": [("columns-snake", "Drop by drop, zig-zag: down the first drop from the top left, up the next"),
             ("columns", "Each drop from the top, left to right"),
             ("rows-snake", "Row by row, zig-zag: along the top row from the left, back along the next"),
             ("rows", "Each row from the left, top to bottom")],
    "icicle": [(name, words) for name, words, _, _ in wiring.ICICLE],
    "cone": [("strands-from-top-star-last", "Each strand from the top down to the ground, then the star"),
             ("strands-from-top-star-first", "The star first, then each strand from the top down"),
             ("strands-snake-from-top-star-last", "Strand by strand, zig-zag: down the first strand, up the next; then the star"),
             ("strands-from-bottom-star-last", "Each strand from the ground up to the top, then the star")],
}


def govee_unit(sku):
    """What the points a light is known by are called, in the Setup Wizard's words: a string's bulbs, permanent
    lights' lights, anything else's LEDs."""
    kind = str(catalog.fact("govee", sku, "kind") or "")
    return "bulbs" if "string" in kind else "lights" if "permanent" in kind else "LEDs"


def govee_orders(form):
    """The orders a shape's LEDs may be wired in, the database's guess first: [{"id", "label"}]."""
    choices = GOVEE_ORDERS.get((form or {}).get("shape"), [])
    first = (form or {}).get("order")
    choices = sorted(choices, key=lambda c: c[0] != first)
    return [{"id": i, "label": label} for i, label in choices]


def govee_shape_places(sku, order=None, found=None):
    """Where each LED of a light with a shape of its own sits, in the order they are wired, as LED Studio keeps a
    map (as a Twinkly map is): [x, up, z, ...] with x and z from -1 to 1 across its widest and up from 0 to 1, and
    how tall it is to be drawn for that ("tall" in a layout), so that it keeps its real proportions. (None, None)
    if the database has no shape for it. `order`: one of the usual orders by name (wiring.py); `found`: the wiring
    found on the real light (a list of spots), which goes before any name."""
    form = catalog.layout("govee", sku)
    if not form:
        return None, None
    spots = wiring.spots(form, catalog.fact("govee", sku, "grid_cm"))
    if wiring.sound(found, len(spots)):
        run = found
    else:
        run = wiring.named(form, order) or wiring.named(form, govee_orders(form)[0]["id"])
    places = [spots[i] for i in run]
    # Standing on its base, centred across and in depth (as LED Studio's views look at the middle), its widest
    # reaching from -1 to 1 and its height from 0 to 1; "tall" says how much higher than that to draw it.
    low = min(p[1] for p in places)
    high = (max(p[1] for p in places) - low) or 1.0
    xs, zs = [p[0] for p in places], [p[2] for p in places]
    mid_x, mid_z = (min(xs) + max(xs)) / 2, (min(zs) + max(zs)) / 2
    half = max(max(xs) - min(xs), max(zs) - min(zs)) / 2 or high
    coords = [round(v, 5) for p in places for v in ((p[0] - mid_x) / half, (p[1] - low) / high, (p[2] - mid_z) / half)]
    return coords, round(min(6.0, max(0.02 if form["shape"] == "icicle" else 0.2, high / half)), 4)


def setup_govee_find(extra):
    """Govee lights that answer the search, and any at addresses typed in."""
    try:
        found = govee.search(also=[ip for ip in extra if home_address(ip)])
    except govee.GoveeError as e:
        raise StudioError(str(e))
    devices = []
    for ip, d in sorted(found.items()):
        if not home_address(ip):
            continue
        mine = next((c for c in CONTROLLERS if c.ip == ip), None)
        known = GOVEE_KNOWN.get(d["sku"])
        # A light the database knows LED by LED: drawn with every one of them, in its own shape if it has one.
        pixels = 0 if known else catalog.pixels("govee", d["sku"])
        form = catalog.layout("govee", d["sku"]) if pixels else None
        devices.append({"ip": ip, "sku": d["sku"], "name": mine.name if mine else ("Govee " + d["sku"]).strip(), "inUse": bool(mine),
                        "pixels": pixels, "about": (catalog.fact("govee", d["sku"], "note") or "") if pixels else "",
                        "unit": govee_unit(d["sku"]) if pixels else "",
                        "shaped": {"shape": form["shape"], "orders": govee_orders(form)} if form else None,
                        "known": {"what": known["what"], "sections": known["sections"], "note": known["note"]} if known else None,
                        "spacing": catalog.spacing_cm("govee", d["sku"], lights_drawn(mine) if mine else (pixels or catalog.fixed_sections("govee", d["sku"]))) or (getattr(mine, "spacing", 0) if mine else 0),
                        "fixed": catalog.fixed_sections("govee", d["sku"]),       # it takes this many sections and no other number: nothing to choose
                        "tries": catalog.tries("govee", d["sku"], govee.MOST),    # numbers of sections worth trying, likeliest first
                        "live": catalog.fact("govee", d["sku"], "live"),          # False: its maker does not list it for live colors
                        "product": catalog.fact("govee", d["sku"], "name") or "",
                        "gapKnown": catalog.knows_spacing("govee", d["sku"]) or bool(form),      # nothing to ask: it follows from the strip's length, or the light has a shape of its own
                        "sections": catalog.usual_sections("govee", d["sku"]) or (catalog.tries("govee", d["sku"], govee.MOST) or [20])[0],
                        "leds": mine.leds if mine else 0, "scene": SCENE["name"]() if mine else SCENE["used_by"](ip)})      # noqa: F821
    note("Looking for Govee lights: %d answered: %s" % (len(devices), "; ".join("%s at %s" % (d["sku"] or "a light", d["ip"]) for d in devices) or "none"))
    return {"devices": devices}


def setup_govee_read(body):
    """What setup_save needs for one Govee light: the sections and shape the wizard was given."""
    ip, shape = str(body.get("ip") or ""), str(body.get("shape") or "line")
    try:
        n = int(body.get("sections"))
    except (TypeError, ValueError):
        n = 0
    sku = re.sub(r"[^A-Za-z0-9-]", "", str(body.get("sku") or ""))[:20]
    known = GOVEE_KNOWN.get(sku)
    if known:                                           # a light whose make-up is known: nothing to be told
        n, shape = known["sections"], "line"
    elif catalog.fixed_sections("govee", sku):          # a strip that takes one number of sections and ignores any other
        n = catalog.fixed_sections("govee", sku)
    # A strip that has been cut short: `last` is the last section that is still there (found in the wizard by
    # stepping a light along it). Only those are mapped; the light is still sent all of them.
    try:
        seen = int(body.get("last") or 0)
    except (TypeError, ValueError):
        seen = 0
    seen = seen if not known and 1 <= seen < n else n
    # A light the database knows LED by LED (a net, a string of bulbs): every LED is mapped and drawn, in its own
    # shape if it has one, and each of the `n` colors it is sent goes to an even run of them. Such a light cannot be
    # cut, so there is no last light to find.
    pixels = 0 if known else catalog.pixels("govee", sku)
    if pixels and not 1 <= n <= pixels:
        pixels = 0                                      # more sections than it has LEDs: laid out as before
    form = catalog.layout("govee", sku) if pixels else None
    order = str(body.get("order") or "")
    found = body.get("wiring") if form else None        # the wiring found on the real light ("Find the order on the light")
    if found is not None and not wiring.sound(found, pixels):
        raise StudioError("The order found on the light does not hold together. Find it again.")
    if pixels:
        seen = pixels
    if not home_address(ip):
        raise StudioError("Choose a light first.")
    if not 1 <= n <= govee.MOST and n != catalog.usual_sections("govee", sku):
        raise StudioError("The number of sections must be between 1 and %d." % govee.MOST)
    if shape not in GOVEE_SHAPES:
        raise StudioError("Choose how the light is hung.")
    try:
        how = govee.how_set(ip)
    except govee.GoveeError as e:
        raise StudioError(str(e))
    if how is None:
        raise StudioError("That light is not answering. Check it is switched on, and that LAN Control is on for it in the Govee Home app.")
    name = " ".join(str(body.get("name") or "").split())[:60] or ("Govee " + sku).strip()
    # How far apart its lights are: known for its kind, else as the wizard was told (a light with a shape of its
    # own, such as the wall light, has no use for it).
    spacing = 0 if form else catalog.spacing_cm("govee", sku, seen if pixels else n) or tidy_spacing(body.get("spacing")) or 0
    if not known and not form and not spacing and not catalog.knows_spacing("govee", sku):
        raise StudioError("Give the distance between its lights in centimeters, from %s to %s." % SPACING_RANGE)
    device = {"name": name, "ip": ip, "leds": seen, "bytes": 3, "kind": "govee", "sku": sku, "spacing": spacing}
    if seen != n:
        device["frame"] = n                             # more than it has (a cut strip) or fewer (a run of LEDs to each)
    tall = None
    if known:
        coords = known["coords"]
    elif form:
        coords, tall = govee_shape_places(sku, order, found)
    else:
        coords = govee_places(shape, seen)
    layout = {"devices": [{"name": name, "ip": ip, "product": ("Govee " + sku).strip(), "leds": seen, "offset": 0,
                           "profile": "RGB", "frameRate": 20, "movieCapacity": 0}],
              "ledCount": seen, "strings": known["strings"] if known else [[0, seen]], "coords": coords}
    if tall:
        layout["tall"] = tall                           # drawn as tall as it really is for its width, not as a tree
    return {"controllers": [device],
            "report": [{"name": name, "leds": seen, "strands": 1, "source": "govee", "mapped3d": True}],
            "layout": layout}


# ---------- finding the last light of a strip that has been cut short ----------
# The wizard lights one section at a time, white on dim blue, and the person at the strip steps it along until
# the white one is the last light they have. Only what playing an effect sends: ask how the light is set, switch
# it on, the frame-by-frame mode, colors. The light is handed back when the wizard says so, and by itself two
# minutes after the last step.
STEPPING = {"ip": None, "was_on": True, "until": 0.0, "frame": None, "watch": None, "lock": threading.Lock()}


def step_release():
    ip, STEPPING["ip"] = STEPPING["ip"], None
    if not ip:
        return
    try:
        for _ in range(4):
            govee.live(ip, False)
            if govee.live_state(ip, 0.8) is False:
                break
            time.sleep(0.25)
        if not STEPPING["was_on"]:
            govee.command(ip, "turn", {"value": 0})
        note("Stepping along the Govee light at %s is over; it was handed back" % ip)
    except govee.GoveeError as e:
        note("The Govee light at %s could not be handed back cleanly after stepping along it: %s" % (ip, e))


def step_watch():
    while True:
        time.sleep(5)
        with STEPPING["lock"]:
            if not STEPPING["ip"]:
                STEPPING["watch"] = None
                return
            if time.monotonic() > STEPPING["until"]:
                step_release()
                STEPPING["watch"] = None
                return
            try:                                        # the light leaves the mode a while after the colors stop coming
                govee.command(STEPPING["ip"], "razer", {"pt": base64.b64encode(STEPPING["frame"]).decode("ascii")})
            except govee.GoveeError:
                pass


def setup_govee_step(body):
    """Lights section `k` of `sections` white on one Govee light (the rest dim blue), or hands the light back."""
    ip = str(body.get("ip") or "")
    with STEPPING["lock"]:
        if body.get("done"):
            step_release()
            return {"released": True}
        if not home_address(ip):
            raise StudioError("Choose a light first.")
        try:
            n, k = int(body.get("sections")), int(body.get("k"))
        except (TypeError, ValueError):
            raise StudioError("Bad request.")
        sku = re.sub(r"[^A-Za-z0-9-]", "", str(body.get("sku") or ""))[:20]
        if not (1 <= n <= govee.MOST or n == catalog.usual_sections("govee", sku)) or not 0 <= k < n:
            raise StudioError("Bad request.")
        if STREAMER.alive() and any(c.ip == ip for c in CONTROLLERS):
            raise StudioError("This light is playing an effect. Switch it off on the mobile view first.")
        how = str(body.get("how") or "live")
        if how in ("mask", "list"):
            return step_as_app(ip, n, k, how)
        try:
            if STEPPING["ip"] != ip:
                step_release()
                before = govee.how_set(ip)
                if before is None:
                    raise StudioError("That light is not answering. Check it is switched on, and that LAN Control is on for it in the Govee Home app.")
                STEPPING.update(ip=ip, was_on=before["on"])
                govee.command(ip, "turn", {"value": 1})
                time.sleep(0.4)
                govee.live(ip, True)
                time.sleep(0.2)
                note("Stepping along the Govee light at %s to find its last light" % ip)
            frame = govee.frame(bytes(v for i in range(n) for v in ((255, 255, 255) if i == k else (0, 0, 60))), blend=False, most=n)
            STEPPING.update(frame=frame, until=time.monotonic() + 120)
            for _ in range(2):
                govee.command(ip, "razer", {"pt": base64.b64encode(frame).decode("ascii")})
                time.sleep(0.06)
            mode = govee.live_state(ip, 1.0)
        except govee.GoveeError as e:
            raise StudioError(str(e))
        if STEPPING["watch"] is None:
            STEPPING["watch"] = threading.Thread(target=step_watch, daemon=True)
            STEPPING["watch"].start()
    # mode False: the light heard, and says it is not showing what it is sent (LAN Control off is the usual reason)
    return {"k": k, "sections": n, "showing": mode is not False}


def step_as_app(ip, n, k, how):
    """Lights section `k` of `n` white (the rest dim blue) the way the Govee Home app colors sections: its own
    packets (govee.app_mask, govee.app_list), carried by the "ptReal" command. The light is not put in the
    frame-by-frame mode, so there is nothing to hand back; it stays as it is left, as after using the app.
    (Called with the stepping lock held. Read from the app's code in December 2026 and not yet tried on a real
    light: whether a light takes these over the home network, and how it counts its sections, is for the person
    watching it to see.)"""
    most = 32 if how == "mask" else 255
    if n > most:
        raise StudioError("This way of lighting takes at most %d sections." % most)
    try:
        if STEPPING["ip"]:
            step_release()                              # it was being stepped along with live colors: handed back first
        if govee.how_set(ip) is None:
            raise StudioError("That light is not answering. Check it is switched on, and that LAN Control is on for it in the Govee Home app.")
        govee.command(ip, "turn", {"value": 1})
        time.sleep(0.3)
        white, dim, rest = (255, 255, 255), (0, 0, 60), [i for i in range(n) if i != k]
        if how == "mask":
            packets = ([govee.app_mask(dim, rest)] if rest else []) + [govee.app_mask(white, [k])]
        else:
            packets = govee.app_list([(dim, rest), (white, [k])] if rest else [(white, [k])])
        govee.command(ip, "ptReal", govee.app_data(packets))
        note("The Govee light at %s was sent section %d of %d the Govee app's way (%s)" % (ip, k + 1, n, how))
    except govee.GoveeError as e:
        raise StudioError(str(e))
    return {"k": k, "sections": n, "showing": True, "how": how}


def setup_govee_order(body):
    """Finding the order a shaped light's LEDs are wired in, with someone watching the real light: the wizard
    lights one color of a frame at a time (setup_govee_step) and is told where on the light that was. This works
    out, from those clicks, which usual wiring it is and which color to light next (wiring.solve). Sends nothing."""
    sku = re.sub(r"[^A-Za-z0-9-]", "", str(body.get("sku") or ""))[:20]
    form = catalog.layout("govee", sku)
    if not form:
        raise StudioError("LED Studio has no shape for this kind of light, so it has no order to find.")
    total = catalog.pixels("govee", sku)
    try:
        n = int(body.get("sections"))
        clicks = [(int(k), int(s)) for k, s in (body.get("clicks") or [])][:400]
    except (TypeError, ValueError):
        raise StudioError("Bad request.")
    if not 1 <= n <= min(total, govee.MOST) or any(not (0 <= k < n and 0 <= s < total) for k, s in clicks):
        raise StudioError("Bad request.")
    tried = [str(t)[:60] for t in (body.get("tried") or []) if isinstance(t, str)][:40]
    out = wiring.solve(form, n, clicks, tried)
    out.update(leds=total, sections=n, shape=form["shape"], runs=wiring.runs(total, n))
    if body.get("map"):
        out["map"] = wiring.flat(form, catalog.fact("govee", sku, "grid_cm"))
    return out


def setup_parts(body):
    """The controllers and the layout in what the wizard wants saved, or None if it does not hold together."""
    try:
        wanted, layout = body["controllers"], body["layout"]
        controllers = []
        for c in wanted:
            item = {"name": str(c["name"])[:60] or c["ip"], "ip": c["ip"], "leds": int(c["leds"]), "bytes": int(c["bytes"])}
            if not 1 <= item["leds"] <= 5000:
                return None
            if is_hue(c["ip"]):                         # an entertainment area: its channel ids come along, or are kept
                known = next((k for k in CONTROLLERS if k.ip == c["ip"] and k.kind == "hue"), None)
                given = c.get("channels") if isinstance(c.get("channels"), list) else None
                channels = [int(x) for x in (given or (known.channels if known else range(item["leds"])))]
                if len(channels) != item["leds"] or any(not 0 <= x <= 255 for x in channels):
                    return None
                item.update(kind="hue", bytes=3, channels=channels)
            else:                                       # a Govee light: said to be one, or already set up as one
                known = next((k for k in CONTROLLERS if k.ip == c["ip"]), None)
                if c.get("kind") == "govee" or (c.get("kind") is None and known is not None and known.kind == "govee"):
                    sku = re.sub(r"[^A-Za-z0-9-]", "", str(c.get("sku") or (known.sku if known is not None and known.kind == "govee" else "")))[:20]
                    sure, pixels = catalog.usual_sections("govee", sku), catalog.pixels("govee", sku)
                    if not 1 <= item["leds"] <= max(govee.MOST, sure, pixels):
                        return None
                    item.update(kind="govee", bytes=3, sku=sku)
                    # (kept from the light as it is set up only if it is being saved again unchanged: a light set up
                    # afresh says for itself how many it is sent)
                    same = known is not None and known.kind == "govee" and known.leds == item["leds"]
                    frame = int(c.get("frame") or (getattr(known, "frame", 0) if same else 0) or 0)
                    if frame > item["leds"]:            # a strip cut short: how many sections it is still sent
                        if frame > max(govee.MOST, sure):
                            return None
                        item["frame"] = frame
                    elif 0 < frame < item["leds"]:      # mapped LED by LED, sent fewer colors: a run of LEDs to each
                        if item["leds"] != pixels or frame > max(govee.MOST, sure):
                            return None
                        item["frame"] = frame
                    elif item["leds"] > max(govee.MOST, sure):
                        return None                     # every LED its own color: never more than a frame may hold
            known = next((k for k in CONTROLLERS if k.ip == c["ip"]), None)
            if not item.get("kind"):
                gen1 = c.get("gen1", getattr(known, "gen1", False))
                protocol = c.get("rt_version", getattr(known, "rt_version", 2 if gen1 else 3))
                if (type(gen1) is not bool or type(protocol) is not int
                        or protocol not in ((1, 2) if gen1 else (2, 3))
                        or (protocol == 1 and item["leds"] > 255)):
                    return None
                if gen1:
                    item["gen1"] = True
                if protocol != 3:
                    item["rt_version"] = protocol
            if (not item.get("kind") and layout["devices"][len(controllers)].get("product") == "TWPRO500WRLP"
                    and c.get("emptyVerify", getattr(known, "empty_verify", False)) is True):
                item["emptyVerify"] = True              # only the format, never the session
            if known is not None and getattr(known, "uid", ""):
                item["uid"] = known.uid                 # the device's own name, found earlier: kept
            spacing = tidy_spacing(c.get("spacing")) or (getattr(known, "spacing", 0) if known is not None else 0)
            if spacing:                                 # the distance between its lights, as it was told: kept
                item["spacing"] = spacing
            controllers.append(item)
        total = sum(c["leds"] for c in controllers)
        ok = (1 <= len(controllers) <= 16 and len({c["ip"] for c in controllers}) == len(controllers)
              and all(known_address(c["ip"]) and 1 <= c["leds"] <= 5000 and c["bytes"] in (3, 4) for c in controllers)
              and int(layout["ledCount"]) == total and len(layout["coords"]) == 3 * total
              and all(isinstance(v, (int, float)) and math.isfinite(v) for v in layout["coords"])
              and len(layout["devices"]) == len(controllers)
              and all(d["ip"] == c["ip"] and int(d["leds"]) == c["leds"] for d, c in zip(layout["devices"], controllers))
              and all(len(s) == 2 and 0 <= int(s[0]) and int(s[1]) > 0 and int(s[0]) + int(s[1]) <= total for s in layout["strings"]))
    except (KeyError, IndexError, ValueError, TypeError, OverflowError, AttributeError):
        ok = False
    return (controllers, layout, total) if ok else None


def setup_save(body):
    """Stores the chosen lights and their mapping as this server's setup, and starts using them straight away.
    The files it replaces are kept in setup-backups/ and layout-backups/. Nothing is sent to the lights."""
    global CONFIG, CONTROLLERS, FRAME_SIZES, QUEUES, TREE
    parts = setup_parts(body)
    if parts is None:
        raise StudioError("That setup is not complete. Read the lights again and try once more.")
    controllers, layout, total = parts
    clean = {"devices": [{"name": str(d.get("name", ""))[:60], "ip": d["ip"], "product": str(d.get("product", ""))[:40], "leds": int(d["leds"]),
                          "offset": int(d.get("offset", 0)), "profile": "RGBW" if str(d.get("profile")) == "RGBW" else "RGB",
                          "frameRate": float(d.get("frameRate") or 12), "movieCapacity": int(d.get("movieCapacity") or 0)} for d in layout["devices"]],
             "ledCount": total, "strings": [[int(s[0]), int(s[1])] for s in layout["strings"]], "coords": layout["coords"]}
    tall = layout.get("tall")                               # a map that was made flat: the height it had (LED Studio's own note)
    if isinstance(tall, (int, float)) and not isinstance(tall, bool) and 0.2 <= tall <= 6:
        clean["tall"] = round(float(tall), 3)
    clean["from"], clean["read"] = "controller", time.strftime("%Y-%m-%d %H:%M")
    with ACTION:
        was = map_now()                                     # a map made here for these same lights stays, to be chosen again
        if was is not None and map_from(was) == "studio" and map_fits(was, clean):
            map_keep(was)
        STREAMER.stop()                                     # whatever was streaming was made for the old setup
        PREVIEW["design"] = None
        BORROWED.clear()
        stamp = time.strftime("%Y%m%d-%H%M%S")
        if os.path.exists(CONFIG_PATH):
            os.makedirs(CONFIG_BACKUPS, exist_ok=True)
            shutil.copyfile(CONFIG_PATH, os.path.join(CONFIG_BACKUPS, "config-%s.json" % stamp))
        if os.path.exists(LAYOUT):
            os.makedirs(LAYOUT_BACKUPS, exist_ok=True)
            if not os.path.exists(os.path.join(LAYOUT_BACKUPS, "layout-original.json")):
                shutil.copyfile(LAYOUT, os.path.join(LAYOUT_BACKUPS, "layout-original.json"))
            shutil.copyfile(LAYOUT, os.path.join(LAYOUT_BACKUPS, "layout-%s.json" % stamp))
        # Keep exclusions on the same device when setup is saved again, even if devices moved
        # in the list. A change to how its LEDs are addressed needs a new selection.
        old = {c.ip: c for c in CONTROLLERS}
        for item in controllers:
            known = old.get(item["ip"])
            if (known and known.excluded and known.leds == item["leds"] and known.kind == item.get("kind", "twinkly")
                    and (getattr(known, "frame", 0) or known.leds) == item.get("frame", item["leds"])
                    and getattr(known, "channels", None) == item.get("channels")):
                item["excluded"] = known.excluded
        config = dict(CONFIG)
        config["controllers"] = controllers
        config.setdefault("port", 8080)
        for path, content in ((CONFIG_PATH, json.dumps(config, indent=2)), (LAYOUT, json.dumps(clean, separators=(",", ":")))):
            with open(path + ".tmp", "w", encoding="utf-8") as f:
                f.write(content)
            swap_in(path + ".tmp", path)
        CONFIG = config
        old.update({ip: c for ip, c in SETUP_SIGNINS.items() if ip not in old})
        fresh = []
        for c in controllers:                               # keep the sign-in each device already has
            k = make_controller(c)
            if c["ip"] in old and k.kind == "twinkly":
                source = old[c["ip"]]
                k.token = source.token
                if k.gen1 and getattr(source, "gen1", False):
                    k._token_at, k._last_http = source._token_at, source._last_http
            fresh.append(k)
        CONTROLLERS = fresh
        FRAME_SIZES = [c.leds * c.bytes_per_led for c in CONTROLLERS]
        QUEUES, TREE = transition_queues(), tree_devices()
        SETUP_SIGNINS.clear()
    note("Setup saved: %s" % "; ".join("%s at %s, %d lights of %d bytes" % (c.name, c.ip, c.leds, c.bytes_per_led) for c in CONTROLLERS))
    return setup_status()


def rename_device(body):
    """Gives one of this scene's devices a name of your own, which LED Studio and the Remote then show.
    Only this server's own files change (config.json, and the name kept beside the map in layout.json).
    Nothing is sent to the device: it keeps whatever name it has in its own app."""
    global CONFIG, TREE
    ip, name = str(body.get("ip") or ""), " ".join(str(body.get("name") or "").split())[:40]
    if not name:
        raise StudioError("Give the device a name.")
    with ACTION:
        target = next((c for c in CONTROLLERS if c.ip == ip), None)
        if target is None:
            raise StudioError("That device is not part of this scene any more.")
        if any(c is not target and c.name.lower() == name.lower() for c in CONTROLLERS):
            raise StudioError('Another device in this scene is already called "%s".' % name)
        config = dict(CONFIG)
        config["controllers"] = [dict(c, name=name) if c.get("ip") == ip else c for c in CONFIG.get("controllers", [])]
        files = [(CONFIG_PATH, json.dumps(config, indent=2))]
        try:
            with open(LAYOUT, encoding="utf-8") as f:
                layout = json.load(f)
            at = [c.ip for c in CONTROLLERS].index(ip)
            if len(layout.get("devices") or []) == len(CONTROLLERS):
                layout["devices"][at]["name"] = name
                files.append((LAYOUT, json.dumps(layout, separators=(",", ":"))))
        except (OSError, ValueError, KeyError, TypeError):
            pass                                            # no map yet: the name is still kept in config.json
        for path, content in files:
            with open(path + ".tmp", "w", encoding="utf-8") as f:
                f.write(content)
            swap_in(path + ".tmp", path)
        CONFIG = config
        target.name = name
        TREE = tree_devices()
    return {"renamed": ip, "name": name}


def report():
    """This scene, for the problem report: its devices as they were set up and as they describe themselves just
    now, and what it is doing. It only asks each device what it is, the same question the Setup Wizard asks."""
    def says(c):
        return c.describe()
    jobs = [(c, POOL.submit(says, c)) for c in list(CONTROLLERS)]
    try:
        mapped = "%d bytes" % os.path.getsize(LAYOUT)
    except OSError:
        mapped = "missing"
    try:
        designs = len(library_designs())
    except Exception:
        designs = 0
    lines = ['"%s" (%s): %d devices, %d lights; 3D map: %s; designs in its library: %d'
             % (SCENE["name"](), SCENE["id"], len(CONTROLLERS), sum(c.leds for c in CONTROLLERS), mapped, designs),      # noqa: F821
             "  now: %s%s" % ("playing design %s" % STREAMER.current if STREAMER.alive() else "not playing",
                              "; last problem: %s" % STREAMER.error if STREAMER.error else "")]
    for c, job in jobs:
        try:
            said = job.result(timeout=TIMEOUT + 2)
        except Exception as e:
            said = "could not be asked (%s)" % e.__class__.__name__
        lines.append("  - %s at %s, set up as %d lights of %d bytes: %s" % (c.name, c.ip, c.leds, c.bytes_per_led, said))
        extra = ["kind %s" % c.kind, "marked as %s" % ("away" if c.down else "answering"), "in the feed" if c.ready() else "not in the feed"]
        if getattr(c, "sku", ""):
            extra.append("model %s" % c.sku)
        if getattr(c, "uid", ""):
            extra.append("calls itself %s" % c.uid)
        if getattr(c, "frame", c.leds) != c.leds:
            extra.append("sent %d colors a frame (%s)" % (c.frame, "cut short" if c.frame > c.leds else "a run of LEDs to each"))
        if spacing_of(c):
            extra.append("lights %s cm apart" % spacing_of(c))
        if c.kind == "hue":
            extra.append("channels %s" % logbook.safe(c.channels, 200))
            extra.append("settings kept to put back: %s" % ("yes" if os.path.exists(c._kept()) else "none"))
        lines.append("      " + "; ".join(extra))
    for part in (report_feed, report_memory, report_map, report_library):
        try:
            lines += ["  " + line for line in part()]
        except Exception as e:
            lines.append("  (%s could not be described: %s: %s)" % (part.__name__, e.__class__.__name__, e))
    return lines


def report_feed():
    s = STREAMER
    return ["feed: %s; design %s; asked to change to %s; playlist %s every %s s; speed %s; transition %s; ending %s; last problem: %s" % (
        "running" if s.alive() else "not running", s.current, s.request, logbook.safe(s.playlist), s.seconds, s.speed, s.transition, s.ending, s.error or "none")]


def report_memory():
    """What this scene remembers between runs (never a PIN: those are the server's, not a scene's)."""
    memory = recall()
    out = ["remembered: " + "; ".join("%s: %s" % (k, logbook.safe(memory[k], 200)) for k in sorted(memory) if k not in ("pin", "sessions", "favorites", "hidden", "schedule", "playlist"))]
    out.append("favorites: %d; hidden: %d; playlist: %s; timers: %s" % (
        len(memory.get("favorites") or []), len(memory.get("hidden") or []), logbook.safe(memory.get("playlist"), 300), logbook.safe(memory.get("schedule"), 400)))
    return out


def report_map():
    try:
        with open(LAYOUT, encoding="utf-8") as f:
            layout = json.load(f)
    except (OSError, ValueError) as e:
        return ["3D map: could not be read (%s)" % e.__class__.__name__]
    coords = layout.get("coords") or []
    out = ["3D map: %s lights, %d numbers (3 a light), %d strands%s" % (layout.get("ledCount"), len(coords), len(layout.get("strings") or []),
                                                                      "; made flat, height kept %s" % layout["tall"] if "tall" in layout else "")]
    if coords and len(coords) % 3 == 0:
        for axis, name in enumerate(("across", "up", "deep")):
            values = coords[axis::3]
            out.append("    %s: from %.3f to %.3f" % (name, min(values), max(values)))
    for d in layout.get("devices") or []:
        out.append("    map device: %s" % logbook.safe(d, 400))
    return out


def report_library(most=40):
    """The designs on this scene's mobile view: how many were drawn for which map, and the first of them."""
    designs = library_designs()
    out = ["designs on the mobile view: %d" % len(designs)]
    marks = {}
    for d in designs:
        mark = "map %s, whole scene %s" % (d.get("map", "?"), d.get("scene", "-"))
        marks[mark] = marks.get(mark, 0) + 1
    for mark, count in sorted(marks.items(), key=lambda kv: -kv[1]):
        out.append("    %d drawn for %s" % (count, mark))
    out.append("    as it is now: map %s, whole scene %s" % (map_mark(), scene_mark()))
    for d in designs[:most]:
        try:
            size = os.path.getsize(os.path.join(LIBRARY, d["id"] + ".bin"))
        except OSError:
            size = -1
        out.append("    %s: %s frames at %s a second, %d bytes, id %s" % (str(d.get("name"))[:60], d.get("frames"), d.get("fps"), size, d.get("id")))
    if len(designs) > most:
        out.append("    ... and %d more" % (len(designs) - most))
    return out


def setup_status():
    return {"configured": bool(CONTROLLERS) and os.path.exists(LAYOUT), "scene": SCENE["id"], "name": SCENE["name"](),      # noqa: F821
            "controllers": [{"name": c.name, "ip": c.ip, "leds": c.leds} for c in CONTROLLERS],
            "leds": sum(c.leds for c in CONTROLLERS), "designs": len(library_designs())}


def apply_action(path, body):
    """Does what one request from the mobile view asks. Returns the problems it met (usually none), or None if
    the request makes no sense. Timers use it too, and server.py calls it to repeat an action on synced scenes."""
    if path == "/api/play" and isinstance(body.get("id"), str) and DESIGN_ID.match(body["id"]):
        return play(body["id"])
    if path == "/api/power" and isinstance(body.get("on"), bool):
        return power(body["on"])
    if path == "/api/brightness" and isinstance(body.get("value"), (int, float)) and 1 <= body["value"] <= 100:
        return set_brightness(int(body["value"]))
    if path == "/api/speed" and isinstance(body.get("value"), (int, float)) and 25 <= body["value"] <= 200:
        return set_speed(int(body["value"]))
    if path == "/api/playlist" and "ids" not in body and isinstance(body.get("on"), bool) and isinstance(body.get("list"), str):
        found = named_playlist(body["list"])
        if found is None:
            return ["That playlist is not there any more."]
        if body["on"] and not any(os.path.exists(os.path.join(LIBRARY, i + ".bin")) for i in found["ids"]):
            return ["None of that playlist's effects are on these lights yet."]
        return set_playlist(found["ids"], found["seconds"], body["on"], body["list"])
    if (path == "/api/playlist" and isinstance(body.get("ids"), list) and len(body["ids"]) <= 100
            and all(isinstance(i, str) and DESIGN_ID.match(i) for i in body["ids"])
            and isinstance(body.get("seconds"), int) and 10 <= body["seconds"] <= 86400 and isinstance(body.get("on"), bool)):
        return set_playlist([i.upper() for i in body["ids"]], body["seconds"], body["on"])
    if path == "/api/transition" and body.get("type") in TRANSITIONS:
        return set_transition(body["type"])
    if path == "/api/sleep" and isinstance(body.get("minutes"), int) and 0 <= body["minutes"] <= 720:
        return set_sleep(body["minutes"])
    if path == "/api/schedule" and isinstance(body.get("entries"), list) and len(body["entries"]) <= 20:
        return set_schedule(body["entries"])
    if path == "/api/ends" and isinstance(body.get("on"), bool):
        return find_ends(body["on"])
    if path == "/api/hide" and isinstance(body.get("id"), str) and DESIGN_ID.match(body["id"]) and isinstance(body.get("on"), bool):
        return set_hidden(body["id"], body["on"])
    if path == "/api/favorite" and isinstance(body.get("id"), str) and DESIGN_ID.match(body["id"]) and isinstance(body.get("on"), bool):
        return set_favorite(body["id"], body["on"])
    return None


class Handler(BaseHTTPRequestHandler):
    server_version = "Remote/21"

    def _send(self, status, body, content_type="application/json; charset=utf-8", cache="no-store", policy=None):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        if status >= 400:                               # a refusal or a failure: note it, with the words that were sent
            note("Answered %d to %s %s from %s: %s" % (status, self.command, re.sub(r"[^ -~]+", " ", self.path)[:200], self.client_address[0],
                                                       re.sub(r"[^ -~]+", " ", data[:300].decode("utf-8", "replace"))), detail=status == 404 and self.command == "GET")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", cache)
        if policy:
            self.send_header("Content-Security-Policy", policy)
        self.end_headers()
        self.wfile.write(data)

    def _target(self, prefix):
        """The design id in an address such as /api/preview/<id>?..., and its query, or (None, {})."""
        parts = urllib.parse.urlsplit(self.path)
        uid = parts.path[len(prefix):]
        if not DESIGN_ID.match(uid):
            return None, {}
        return uid.upper(), urllib.parse.parse_qs(parts.query)

    # ----- LED Studio, under /studio/ -----

    def _text(self, status, text):
        self._send(status, text.encode("utf-8"), "text/plain; charset=utf-8")

    def _studio(self):
        """The part of the address after /studio/, and its query."""
        parts = urllib.parse.urlsplit(self.path)
        return urllib.parse.unquote(parts.path)[len("/studio/"):], urllib.parse.parse_qs(parts.query)

    def _studio_file(self, sub):
        if sub == "data/layout.json":                   # the studio and the remote share one mapping
            base, full = os.path.dirname(os.path.abspath(LAYOUT)), LAYOUT
        elif sub.startswith("runtime/"):                # and one copy of the script library
            base, full = os.path.join(HERE, "runtime"), os.path.join(HERE, *sub.split("/"))
        elif sub.startswith("my-effects/"):             # in a container this folder is a link into the data folder
            base, full = MY_EFFECTS, os.path.join(STUDIO, *sub.split("/"))
        else:
            base, full = STUDIO, os.path.join(STUDIO, *(sub or "index.html").split("/"))
        base, full = os.path.realpath(base), os.path.realpath(full)
        if not full.startswith(base + os.sep) or not os.path.isfile(full):
            self._text(404, "Not found")
            return
        if os.path.basename(full) == "effect-worker.js":
            send_runner(self, full, MIME[".js"])
            return
        with open(full, "rb") as f:
            self._send(200, f.read(), MIME.get(os.path.splitext(full)[1].lower(), "application/octet-stream"))

    def studio_get(self):
        if urllib.parse.urlsplit(self.path).path == "/studio":      # the page's own addresses need the closing slash
            self.send_response(301)
            self.send_header("Location", "/studio/")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        sub, _ = self._studio()
        try:
            if sub == "api/my-effects":
                names = [n[:-3] for n in os.listdir(MY_EFFECTS) if n.endswith(".js")] if os.path.isdir(MY_EFFECTS) else []
                self._send(200, sorted(names, key=str.lower))
            elif sub == "api/remote/layout":
                with ACTION:
                    layout = map_now()
                    if layout is None:
                        raise StudioError("This scene has no map yet.")
                    layout["revision"] = map_mark()
                self._send(200, layout)
            elif sub == "api/remote/status":
                self._send(200, studio_publish_status())
            elif sub == "api/tree/layout":
                self._send(200, studio_read_layout())
            elif sub == "api/setup/status":
                self._send(200, setup_status())
            elif sub == "api/layout/backup":
                self._send(200, {"original": os.path.exists(os.path.join(LAYOUT_BACKUPS, "layout-original.json"))})
            elif sub.startswith("api/"):
                self._text(404, "Not found")
            else:
                self._studio_file(sub)
        except (StudioError, ControllerError) as e:
            self._text(502, str(e))

    def studio_write(self):
        origin = self.headers.get("Origin")             # changes are only accepted from the studio's own page
        if origin and urllib.parse.urlsplit(origin).netloc != self.headers.get("Host"):
            self._text(403, "Forbidden")
            return
        sub, query = self._studio()
        first = lambda key, default="": (query.get(key) or [default])[0]
        try:
            fps = float(first("fps", "12"))
        except ValueError:
            fps = 12.0
        if not 0 < fps <= 60:
            fps = 12.0
        try:
            if sub.startswith("api/my-effects/") and self.command in ("PUT", "DELETE"):
                name = sub[len("api/my-effects/"):]
                if not EFFECT_NAME.match(name):
                    self._text(400, "Use letters, numbers, spaces, - _ ( ) ' only (max 60).")
                    return
                path = os.path.join(MY_EFFECTS, name.strip() + ".js")
                if self.command == "PUT":
                    raw = self._upload(MAX_EFFECT)
                    if raw is None:
                        self._text(413, "Too large")
                        return
                    os.makedirs(MY_EFFECTS, exist_ok=True)
                    with open(path, "wb") as f:
                        f.write(raw)
                    note_deleted(name, False)               # there is an effect of this name again
                    self._text(200, "saved")
                else:
                    if os.path.exists(path):
                        os.remove(path)
                    note_deleted(name)                      # so that an update does not put it back
                    self._text(200, "deleted")
            elif self.command != "POST":
                self._text(405, "Method not allowed")
            elif sub == "api/tree/preview":
                self._send(200, studio_preview(self._upload(MAX_FRAMES), fps))
            elif sub == "api/tree/beat":
                self._send(200, studio_beat())
            elif sub == "api/tree/stop":
                self._send(200, studio_stop())
            elif sub == "api/remote/design":
                self._send(200, studio_send_design(self._upload(MAX_FRAMES), first("name"), fps, self.headers.get("X-Map-Mark")))
            elif sub == "api/remote/remove":
                self._send(200, studio_remove_design(first("name")))
            elif sub == "api/remote/put":
                uid, kind, raw = first("uid").upper(), first("kind"), self._upload(MAX_SCRIPT)
                ok = bool(DESIGN_ID.match(uid)) and kind in ("script", "settings") and raw is not None
                if ok and kind == "settings":
                    try:
                        ok = isinstance(json.loads(raw), list)
                    except ValueError:
                        ok = False
                if not ok:
                    raise StudioError("Bad request.")
                with ACTION:
                    check_map(self.headers.get("X-Map-Mark"))
                    with open(os.path.join(LIBRARY, uid + (".js" if kind == "script" else ".settings")), "wb") as f:
                        f.write(raw)
                self._send(200, {"saved": uid})
            elif sub == "api/remote/preview":
                uid = first("uid").upper()
                if not DESIGN_ID.match(uid) or not self._on_map(store_preview, uid, self._upload(MAX_PREVIEW)):
                    raise StudioError("That is not a valid effect id or picture.")
                self._send(200, {"saved": uid})
            elif sub.startswith("api/setup/"):
                try:
                    body = json.loads(self._upload(4 * 1024 * 1024) or b"{}")
                except ValueError:
                    body = None
                if not isinstance(body, dict):
                    raise StudioError("Bad request.")
                ips = [ip for ip in body.get("ips", []) if isinstance(ip, str)][:32] if isinstance(body.get("ips", []), list) else []
                if sub == "api/setup/govee/find":
                    self._send(200, setup_govee_find(ips))
                elif sub == "api/setup/govee/step":
                    self._send(200, setup_govee_step(body))
                elif sub == "api/setup/govee/order":
                    self._send(200, setup_govee_order(body))
                elif sub == "api/setup/govee/read":
                    self._send(200, setup_govee_read(body))
                elif sub == "api/setup/hue/find":
                    self._send(200, setup_hue_find(ips))
                elif sub == "api/setup/hue/pair":
                    self._send(200, setup_hue_pair(str(body.get("ip") or "")))
                elif sub == "api/setup/hue/areas":
                    self._send(200, setup_hue_areas(str(body.get("ip") or "")))
                elif sub == "api/setup/hue/read":
                    self._send(200, setup_hue_read(str(body.get("ip") or ""), str(body.get("area") or "")))
                elif sub == "api/setup/find":
                    self._send(200, setup_find(ips))
                elif sub == "api/setup/read":
                    self._send(200, setup_read(ips, test_pro=body.get("testPro") is True))
                elif sub == "api/setup/save":
                    self._send(200, setup_save(body))
                else:
                    self._text(404, "Not found")
            elif sub == "api/device/rename":
                try:
                    body = json.loads((self._upload(4000) or b"").decode("utf-8"))
                except (ValueError, UnicodeDecodeError):
                    body = None
                if not isinstance(body, dict):
                    raise StudioError("Bad request.")
                self._send(200, rename_device(body))
            elif sub == "api/device/spacing":
                try:
                    body = json.loads((self._upload(4000) or b"").decode("utf-8"))
                except (ValueError, UnicodeDecodeError):
                    body = None
                if not isinstance(body, dict):
                    raise StudioError("Bad request.")
                self._send(200, device_spacing(body))
            elif sub in ("api/layout/tall", "api/remote/shape"):
                try:
                    body = json.loads((self._upload(200000) or b"").decode("utf-8"))
                except (ValueError, UnicodeDecodeError):
                    body = None
                if not isinstance(body, dict):
                    raise StudioError("Bad request.")
                self._send(200, layout_tall(body) if sub == "api/layout/tall" else self._on_map(preview_shape, body))
            elif sub in ("api/maps/use", "api/maps/refresh"):
                try:
                    body = json.loads((self._upload(400) or b"{}").decode("utf-8"))
                except (ValueError, UnicodeDecodeError):
                    body = None
                if not isinstance(body, dict):
                    raise StudioError("Bad request.")
                self._send(200, map_use(body) if sub == "api/maps/use" else map_refresh())
            elif sub == "api/layout/save":
                self._send(200, studio_save_layout(self._upload(2 * 1024 * 1024) or b""))
            elif sub == "api/layout/restore":
                self._send(200, studio_save_layout(None))
            else:
                self._text(404, "Not found")
        except (StudioError, ControllerError) as e:
            if sub.startswith("api/layout/"):
                self._send(400, {"error": str(e)})          # the mapping tools read their errors this way
            else:
                self._text(502, str(e))

    def do_PUT(self):
        if self.path.startswith("/studio/"):
            self.studio_write()
        else:
            self._send(404, {"error": "Not found"})

    do_DELETE = do_PUT

    def do_GET(self):
        if self.path == "/studio" or self.path.startswith("/studio/") or self.path.startswith("/studio?"):
            self.studio_get()
        elif self.path in ("/", "/index.html"):
            with open(os.path.join(HERE, "index.html"), "rb") as f:
                self._send(200, f.read(), "text/html; charset=utf-8")
        elif self.path == "/api/state":
            self._send(200, get_state())
        elif self.path == "/api/redraw":
            self._send(200, get_state(redraw_only=True))
        elif self.path == "/api/map":
            self._send(200, map_about())
        elif self.path == "/api/backup":
            data = make_backup()
            self.send_response(200)
            self.send_header("Content-Type", "application/zip")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Content-Disposition", 'attachment; filename="remote-backup-%s.zip"' % time.strftime("%Y-%m-%d"))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)
        elif self.path.split("?")[0] in STATIC:
            name, kind = STATIC[self.path.split("?")[0]]
            try:
                if name == "effect-worker.js":
                    send_runner(self, os.path.join(HERE, name), kind)
                    return
                with open(LAYOUT if name == "layout.json" else os.path.join(HERE, name), "rb") as f:
                    self._send(200, f.read(), kind)
            except OSError:
                self._send(404, {"error": "Not found"})
        elif self.path.startswith("/api/design/"):
            # everything the page needs to edit one design: its script and the settings it was last saved with
            uid, _ = self._target("/api/design/")
            meta = next((m for m in library_designs() if m["id"] == uid), None) if uid else None
            try:
                with open(os.path.join(LIBRARY, uid + ".js"), encoding="utf-8") as f:
                    script = f.read()
            except (OSError, TypeError):
                script = None
            if not meta or script is None:
                self._send(404, {"error": "That design cannot be edited here."})
                return
            try:
                with open(os.path.join(LIBRARY, uid + ".settings"), encoding="utf-8") as f:
                    saved = json.load(f)
            except (OSError, ValueError):
                saved = None
            self._send(200, {"id": uid, "name": meta.get("name"), "fps": meta.get("fps", 12), "script": script, "settings": saved})
        elif self.path.startswith("/api/preview/"):
            uid, _ = self._target("/api/preview/")
            path = os.path.join(PREVIEWS, uid + ".json") if uid else ""
            if not uid or not os.path.exists(path):
                self._send(404, {"error": "No preview"})
                return
            with open(path, "rb") as f:
                # the page asks with ?v=<version>, so a changed preview gets a new address
                self._send(200, f.read(), cache="public, max-age=604800")
        else:
            self._send(404, {"error": "Not found"})

    def _upload(self, limit):
        ready = getattr(self, "body_read", None)          # server.py read it already, to decide which scene it is for
        if ready is not None:
            self.body_read = None
            return ready if 0 < len(ready) <= limit else None
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > limit:
            return None
        return self.rfile.read(length)

    def _on_map(self, write, *args):
        # Read the request before taking the scene lock. A slow upload must not block remapping.
        with ACTION:
            check_map(self.headers.get("X-Map-Mark"))
            return write(*args)

    def do_POST(self):
        try:
            self._post()
        except MapChanged as err:
            self._send(409, {"error": str(err)})

    def _post(self):
        if self.path.startswith("/studio/"):
            self.studio_write()
            return
        origin = self.headers.get("Origin")
        if origin and urllib.parse.urlsplit(origin).netloc != self.headers.get("Host"):
            self._send(403, {"error": "Forbidden"})
            return
        if self.path.startswith("/api/preview/"):
            uid, _ = self._target("/api/preview/")
            if not uid or not self._on_map(store_preview, uid, self._upload(MAX_PREVIEW)):
                self._send(400, {"error": "Bad preview"})
                return
            self._send(200, {"saved": uid})
            return
        if self.path == "/api/redraw":                  # a page about to draw a design again for a new map
            try:
                body = json.loads(self._upload(2000) or b"{}")
                if not isinstance(body, dict):
                    raise ValueError
                self._send(200, self._on_map(redraw_claim, body))
            except (ValueError, StudioError):
                self._send(400, {"error": "Bad request."})
            return
        # Mapping the lights with the phone's camera.
        mapping = {"/api/map/flash": map_flash, "/api/map/pass": map_pass, "/api/map/show": map_show,
                   "/api/map/save": map_save, "/api/map/shape": map_shape}
        if self.path in mapping:
            try:
                body = json.loads(self._upload(4 * 1024 * 1024) or b"{}")
                if not isinstance(body, dict):
                    raise ValueError
                target = self.headers.get("X-Map-Target")
                if (target is not None) != ("X-Scene" in self.headers):
                    raise StudioError("Choose the lights again.")
                controllers = map_selected(target)
                self._send(200, mapping[self.path](body, controllers))
            except ValueError:
                self._send(400, {"error": "Bad request."})
            except (StudioError, ControllerError) as e:
                self._send(400, {"error": str(e)})
            return
        if self.path == "/api/restore":
            raw = self._upload(MAX_BACKUP)
            count = restore_backup(raw) if raw else None
            if count is None:
                self._send(400, {"error": "That file is not a backup from the Remote."})
            else:
                self._send(200, {"restored": count})
            return
        if self.path.startswith("/api/script/") or self.path.startswith("/api/settings/"):
            is_script = self.path.startswith("/api/script/")
            uid, _ = self._target("/api/script/" if is_script else "/api/settings/")
            raw = self._upload(MAX_SCRIPT) if uid else None
            ok = raw is not None
            if ok and not is_script:
                try:
                    ok = isinstance(json.loads(raw), list)
                except ValueError:
                    ok = False
            if not ok:
                self._send(400, {"error": "Bad request"})
                return
            with open(os.path.join(LIBRARY, uid + (".js" if is_script else ".settings")), "wb") as f:
                f.write(raw)
            self._send(200, {"saved": uid})
            return
        if self.path.startswith("/api/library/"):
            uid, query = self._target("/api/library/")
            raw = self._upload(MAX_DESIGN) if uid else None
            problem = "Bad design" if raw is None else save_design(uid, query, raw, self.headers.get("X-Map-Mark"))
            if problem:
                self._send(400, {"error": problem})
            else:
                self._send(200, {"saved": uid})
            return
        try:
            ready = getattr(self, "body_read", None)    # server.py read it already, to pass it to the scenes in sync
            body = json.loads((ready if ready is not None else self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 16384))) or b"{}")
        except ValueError:
            body = None
        if not isinstance(body, dict):
            self._send(400, {"error": "Bad request"})
            return
        problems = apply_action(self.path, body)
        if problems is None:
            self._send(404, {"error": "Not found"})
            return
        state = get_state()
        state["problems"] = problems + [p for p in state["problems"] if p not in problems]
        self._send(200, state)

    def send_response(self, code, message=None):
        self.status_sent = code                         # for the request's line in the detailed log (server.py, route())
        BaseHTTPRequestHandler.send_response(self, code, message)

    def log_message(self, fmt, *args):
        # Every change asked of the scene is noted (never what was sent with it). With detailed logging on, the
        # front server writes a fuller line for every request instead.
        if not logbook.STATE["detail"] and self.command in ("POST", "PUT", "DELETE"):
            note("%s %s" % (self.client_address[0], logbook.safe_path(fmt % args)), where="request")


def resume():
    """After a restart, carry on streaming the design that was playing, if the lights are still in live mode."""
    last, pl = recall().get("library"), saved_playlist()
    if not CONTROLLERS:
        return
    if not pl["on"] and (not last or not os.path.exists(os.path.join(LIBRARY, last + ".bin"))):
        return
    time.sleep(3)
    try:
        lead = CONTROLLERS[0]
        # A string's controller says whether it is still showing something. A Hue bridge or a Govee light is its
        # owner's again the moment the feed stops, so for those it is whether a design was left playing.
        going = lead.mode() in ("rt", "movie") if lead.kind == "twinkly" else bool(recall().get("playing"))
        if going:
            with ACTION:
                if pl["on"]:
                    STREAMER.play(last if last in pl["ids"] else pl["ids"][0], pl["ids"], pl["seconds"])
                else:
                    STREAMER.play(last)
    except ControllerError:
        pass


# Effects that came with LED Studio under another name. An install from before the change still has the old
# file and the old design; left alone, both names would show. The old file goes only if it is the stock one.
RENAMED_EFFECTS = {"Colo" + "ur Tide": "Color Tide"}


# ---------- effects that were deleted stay deleted ----------
# Updating LED Studio adds the effects that come with it wherever they are missing, so that new ones arrive. An
# effect its owner deleted is missing too, and would come back with every update. So each deletion made in LED
# Studio is noted in a small file beside the effects (my-effects/.deleted, a name to a line). The Windows setup
# program reads it and leaves those out; after an update done any other way (unpacking the download over the old
# one), the ones that were put back are taken away again here, when the server starts. Saving an effect under such
# a name, or restoring a backup that holds it, takes the name off the list.
DELETED = os.path.join(MY_EFFECTS, ".deleted")
DELETED_LOCK = threading.Lock()


def deleted_effects():
    try:
        with open(DELETED, encoding="utf-8") as f:
            return [line.strip() for line in f if EFFECT_NAME.match(line.strip())][-1000:]
    except OSError:
        return []


def note_deleted(name, gone=True):
    """Notes that an effect was deleted by its owner (gone), or that there is one of that name again."""
    name = name.strip()
    with DELETED_LOCK:
        names = [n for n in deleted_effects() if n.lower() != name.lower()]
        if gone:
            names.append(name)
        elif len(names) == len(deleted_effects()):
            return
        try:
            os.makedirs(MY_EFFECTS, exist_ok=True)
            with open(DELETED + ".tmp", "w", encoding="utf-8") as f:
                f.write("".join(n + "\n" for n in names))
            swap_in(DELETED + ".tmp", DELETED)
        except OSError:
            pass


def tidy_deleted():
    """Takes away again any effect its owner had deleted that an update has put back."""
    for name in deleted_effects():
        path = os.path.join(MY_EFFECTS, name + ".js")
        try:
            if os.path.isfile(path):
                os.remove(path)
                studio_remove_design(name)
                note('The effect "%s" was deleted here before and came back with an update: it has been taken away again' % name)
        except OSError:
            pass


def tidy_renamed():
    """Takes an effect that came under an old name over to its new one: the old file goes (if it is the stock
    one), and what the mobile view had for it (the design, its settings, its place among the favorites, in the
    playlist and on timers, and whether it was the one playing) carries on under the new name."""
    for was, now in RENAMED_EFFECTS.items():
        old, new = os.path.join(MY_EFFECTS, was + ".js"), os.path.join(MY_EFFECTS, now + ".js")
        if not os.path.isfile(new):
            continue
        try:
            if os.path.isfile(old):
                with open(old, encoding="utf-8") as a, open(new, encoding="utf-8") as b:
                    same = a.read().replace("olour", "olor").split() == b.read().split()
                if not same:
                    continue                        # edited by its owner: it stays, under its old name
                os.remove(old)
            move_design(was, now)
        except (OSError, ValueError, TypeError, AttributeError):
            pass


def move_design(was, now):
    """A design on the mobile view goes on under another name. Its id comes from its name, so its files are moved
    to the new id and everything that points at the old id is pointed at the new one."""
    old, new = design_id(was), design_id(now)
    kinds = [(LIBRARY, ext) for ext in (".bin", ".json", ".js", ".settings")] + [(PREVIEWS, ".json")]
    if not os.path.exists(os.path.join(LIBRARY, old + ".bin")):
        return
    if os.path.exists(os.path.join(LIBRARY, new + ".bin")):             # the new one is there already
        studio_remove_design(was)
    else:
        for folder, ext in kinds:
            if os.path.exists(os.path.join(folder, old + ext)):
                os.replace(os.path.join(folder, old + ext), os.path.join(folder, new + ext))
        try:
            with open(os.path.join(LIBRARY, new + ".json"), encoding="utf-8") as f:
                meta = json.load(f)
            if isinstance(meta, dict) and meta.get("name") == was:
                meta["name"] = now
                with open(os.path.join(LIBRARY, new + ".json.tmp"), "w", encoding="utf-8") as f:
                    json.dump(meta, f)
                swap_in(os.path.join(LIBRARY, new + ".json.tmp"), os.path.join(LIBRARY, new + ".json"))
        except (OSError, ValueError):
            pass
    memory, changes = recall(), {}

    def renamed(value):
        return new if value == old else value
    for key in ("favorites", "hidden"):
        if isinstance(memory.get(key), list) and old in memory[key]:
            changes[key] = [renamed(v) for v in memory[key]]
    if memory.get("library") == old:
        changes["library"] = new
    pl = memory.get("playlist")
    if isinstance(pl, dict) and isinstance(pl.get("ids"), list) and old in pl["ids"]:
        changes["playlist"] = dict(pl, ids=[renamed(v) for v in pl["ids"]])
    timers = memory.get("schedule")
    if isinstance(timers, list) and any(isinstance(e, dict) and e.get("what") == old for e in timers):
        changes["schedule"] = [dict(e, what=new) if isinstance(e, dict) and e.get("what") == old else e for e in timers]
    if changes:
        remember(**changes)


def start():
    """Called by server.py once this scene's engine is loaded."""
    tidy_renamed()
    tidy_deleted()
    adopt_marks()

    def carry_on():
        going = bool(recall().get("playing"))           # a design was left playing: it carries on in a moment
        for c in list(CONTROLLERS):                 # lights left showing an effect when the server last stopped
            if c.kind == "hue" or (c.kind == "govee" and not going):
                c.put_back_after_a_crash()
        resume()
    threading.Thread(target=carry_on, daemon=True).start()
    threading.Thread(target=clockwork, daemon=True).start()
    threading.Thread(target=health, daemon=True).start()


def shutdown():
    """Called by server.py when the server itself is stopping: the feed ends and every light it had borrowed is
    handed back (a Hue area is put back as it was, a Govee light that was off goes off again). What was playing
    is still remembered, so that it carries on when the server starts again."""
    SCENE["alive"] = False                          # noqa: F821
    got = ACTION.acquire(timeout=3)
    try:
        # (lights the mapping screen had are handed back too, and what was playing before it is what carries on
        # when the server starts again)
        was = map_give_way()
        if was:
            STREAMER._left_playing(True)
        if STREAMER.alive():
            STREAMER.stop(keep=True, wait=12)
    finally:
        if got:
            ACTION.release()


def stop():
    """Called by server.py when the scene is removed: stop streaming and let the lights go back to themselves."""
    SCENE["alive"] = False                          # noqa: F821
    with ACTION:
        map_give_way()
        if STREAMER.alive():
            STREAMER.stop()
            on_all(lambda c: fallback_mode(c, "movie"))


# ---------- the detailed log: each of these functions is written down as it starts and as it ends ----------
# (Only while "Detailed logging" is on; otherwise they run exactly as they are.) Left out on purpose: whatever runs
# for every frame or every time a page asks how things are, which would bury everything else.
TRACE = logbook.tracer(lambda text, detail, where: note(text, detail, where), expected=(ControllerError, StudioError))
logbook.trace_all(globals(), (
    "apply_action", "play", "power", "set_brightness", "set_speed", "set_playlist", "set_transition", "set_sleep", "set_schedule", "run_scheduled",
    "find_ends", "set_hidden", "set_favorite", "borrow_tree", "return_tree", "save_design", "make_backup", "restore_backup",
    "studio_preview", "studio_stop", "studio_send_design", "studio_remove_design", "studio_save_layout", "store_preview",
    "setup_find", "setup_read", "setup_describe", "setup_hue_find", "setup_hue_pair", "setup_hue_areas", "setup_hue_read", "setup_govee_find",
    "setup_govee_read", "setup_govee_step", "setup_save", "follow", "learn_uid", "rename_device", "device_spacing", "resume", "tidy_renamed", "move_design", "start", "stop", "shutdown"), TRACE)
for _kind in (Controller, HueArea, GoveeLight):
    logbook.trace_all(_kind, ("go_live", "end_live", "set_mode", "set_brightness", "probe", "check", "play_stored", "live_mode", "lost", "let_go",
                              "put_back_after_a_crash"), TRACE)
logbook.trace_all(Streamer, ("play", "stop"), TRACE)
