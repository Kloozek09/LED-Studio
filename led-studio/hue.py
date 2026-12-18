"""Talking to a Hue bridge: finding one, being let in, what is on it, and streaming colors to an entertainment area.

A bridge lets a program in after its button has been pressed, and gives it two keys: one for ordinary requests
(the "application key") and one for streaming (the "client key"). Colors are streamed to an *entertainment
area*, which the owner makes in the Hue app. An area is a list of channels, each with a position; a bulb is one
channel and a strip that can show several colors is several, so everything here works in channels and never
needs to know what kind of light is behind one.

Only what the Hue app and Hue Sync themselves do is done here: reading, and starting and stopping a stream.
Nothing on the bridge is renamed, regrouped or deleted. While a stream runs, the bridge keeps the lights in it
away from switches and the app. When it stops the bridge leaves them showing the last colors that were sent, so
a Stream notes how every light was set before it starts and puts that back when it closes (found on a real
bridge: without this, bulbs stayed on the last color sent).
"""
import http.client
import json
import os
import socket
import struct
import time
import urllib.error
import urllib.request

try:
    import ssl
except ImportError:                                 # a Python built without it: everything but Hue still works
    ssl = None

import dtls_psk

# The ports a bridge uses. They can be moved for testing against a pretend bridge on the same machine.
HTTPS_PORT = int(os.environ.get("LED_STUDIO_HUE_HTTPS", 443))
STREAM_PORT = int(os.environ.get("LED_STUDIO_HUE_STREAM", 2100))
APP_NAME = "led_studio#server"                      # how this program is listed among the bridge's apps
_opener = None


def _direct():
    """Opens addresses on the home network straight, never through a proxy. A bridge's certificate is one of its
    own making, so it is not checked."""
    global _opener
    if _opener is None:
        handlers = [urllib.request.ProxyHandler({})]
        if ssl is not None:
            handlers.append(urllib.request.HTTPSHandler(context=ssl._create_unverified_context()))
        _opener = urllib.request.build_opener(*handlers)
    return _opener


TRACE = None                                        # server.py puts the detailed log's writer here


def said(text):
    """A line for the detailed log. A bridge's keys are never part of one."""
    if TRACE:
        try:
            TRACE(text)
        except Exception:
            pass


class HueError(Exception):
    pass


class HueAuthorizationError(HueError):
    """The bridge refused an existing key. Only a new button press can replace it."""


class HueAreaInUse(HueError):
    """A different application is confirmed to own the area."""

    def __init__(self):
        super().__init__("Another app is streaming to these lights. Stop it there first.")


# ---------- finding a bridge and being let in (no key needed for either) ----------

def bridge_info(ip, timeout=4):
    """What the bridge at an address says about itself, or None if there is no bridge there."""
    try:
        with _direct().open("https://%s:%d/api/0/config" % (ip, HTTPS_PORT), timeout=timeout) as r:
            d = json.loads(r.read().decode())
    except (OSError, ValueError, http.client.HTTPException):
        return None
    if not isinstance(d, dict) or not d.get("bridgeid"):
        said("Asked %s whether it is a Hue bridge: it is not" % ip)
        return None
    said("Asked %s whether it is a Hue bridge: %s, model %s, software %s" % (ip, str(d.get("name"))[:60], d.get("modelid"), d.get("swversion") or d.get("apiversion")))
    return {"ip": ip, "name": str(d.get("name") or "Hue bridge")[:60], "model": str(d.get("modelid") or ""), "id": str(d.get("bridgeid"))}


def find_bridges(seconds=2.5):
    """Addresses that answer the question bridges listen for on a home network (mDNS, "_hue._tcp"). Nothing
    outside the network is asked. A bridge that stays quiet can still be added by typing its address."""
    question = (b"\x00\x00\x00\x00\x00\x01\x00\x00\x00\x00\x00\x00" + b"\x04_hue\x04_tcp\x05local\x00" + b"\x00\x0c\x80\x01")
    found = set()
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 1)
        sock.bind(("", 0))
    except OSError:
        return found
    try:
        end, sent = time.monotonic() + seconds, 0.0
        while time.monotonic() < end:
            if time.monotonic() - sent > 0.9:
                sent = time.monotonic()
                try:
                    sock.sendto(question, ("224.0.0.251", 5353))
                except OSError:
                    pass
            sock.settimeout(0.25)
            try:
                data, sender = sock.recvfrom(4096)
            except OSError:
                continue
            if b"_hue" in data:
                found.add(sender[0])
    finally:
        sock.close()
    said("Looked for Hue bridges on the home network for %s s: %s" % (seconds, ", ".join(sorted(found)) or "none answered"))
    return found


def pair(ip, timeout=6):
    """Asks the bridge to let this program in. Returns {"key", "client_key"} once its button has been pressed in
    the last half minute, or None while it has not."""
    if ssl is None:
        raise HueError("This computer's Python cannot make secure connections, which a Hue bridge needs.")
    # Go directly to HTTPS. Following a bridge's HTTP redirect can turn this POST into a GET.
    ask = json.dumps({"devicetype": APP_NAME, "generateclientkey": True}).encode()
    req = urllib.request.Request("https://%s:%d/api" % (ip, HTTPS_PORT), data=ask, method="POST", headers={"Content-Type": "application/json"})
    try:
        with _direct().open(req, timeout=timeout) as r:
            reply = json.loads(r.read().decode())
    except (OSError, ValueError, http.client.HTTPException) as e:
        raise HueError("The bridge is not answering (%s)." % e.__class__.__name__)
    first = reply[0] if isinstance(reply, list) and reply and isinstance(reply[0], dict) else {}
    got = first.get("success") or {}
    said("Asked the bridge at %s to let this program in: %s" % (ip, "it did" if got.get("username") else str(first.get("error", {}).get("description", "no answer that makes sense"))[:120]))
    if got.get("username") and got.get("clientkey"):
        return {"key": str(got["username"]), "client_key": str(got["clientkey"])}
    if first.get("error", {}).get("type") == 101:      # "link button not pressed"
        return None
    raise HueError("The bridge said: %s" % str(first.get("error", {}).get("description", "no"))[:120])


# ---------- a bridge this program has been let in to ----------

class Bridge:
    def __init__(self, ip, key, client_key, timeout=8):
        self.ip, self.key, self.client_key, self.timeout = ip, key, client_key, timeout

    def _ask(self, method, path, body=None, headers=False):
        if ssl is None:
            raise HueError("This computer's Python cannot make secure connections, which a Hue bridge needs.")
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request("https://%s:%d%s" % (self.ip, HTTPS_PORT, path), data=data, method=method,
                                     headers={"hue-application-key": self.key, "Content-Type": "application/json"})
        began, asked = time.monotonic(), "Bridge %s: %s %s%s" % (self.ip, method, path, "" if body is None else " " + json.dumps(body)[:200])

        def failed(why):
            said("%s failed after %d ms: %s" % (asked, (time.monotonic() - began) * 1000, why))
        try:
            with _direct().open(req, timeout=self.timeout) as r:
                raw = r.read()
                if headers:
                    said("%s took %d ms (its headers were wanted)" % (asked, (time.monotonic() - began) * 1000))
                    return {str(k).lower(): v for k, v in r.headers.items()}
        except urllib.error.HTTPError as e:
            failed("HTTP %s" % e.code)
            if e.code in (401, 403):
                raise HueAuthorizationError("The bridge no longer lets this program in. Pair it again.")
            raise HueError("The bridge refused that (%s)." % e.code)
        except (OSError, ValueError, http.client.HTTPException) as e:
            failed("%s: %s" % (e.__class__.__name__, e))
            raise HueError("The bridge is not answering (%s)." % e.__class__.__name__)
        try:
            reply = json.loads(raw.decode() or "{}")
        except ValueError:
            failed("an answer that is not JSON, %d bytes" % len(raw))
            raise HueError("The bridge's answer made no sense.")
        if not isinstance(reply, dict):
            failed("an answer of the wrong shape")
            raise HueError("The bridge's answer made no sense.")
        errors = reply.get("errors")
        if errors:
            first = errors[0] if isinstance(errors, list) and isinstance(errors[0], dict) else {}
            failed("the bridge said %s" % str(first.get("description", "no"))[:200])
            raise HueError("The bridge said: %s" % str(first.get("description", "no"))[:120])
        data = reply.get("data", [])
        said("%s took %d ms and gave %d things, %d bytes" % (asked, (time.monotonic() - began) * 1000, len(data) if isinstance(data, list) else 0, len(raw)))
        return [d for d in data if isinstance(d, dict)] if isinstance(data, list) else []

    def get(self, kind):
        """Everything of one kind on the bridge, such as "light" or "entertainment_configuration"."""
        return self._ask("GET", "/clip/v2/resource/" + kind)

    def areas(self):
        """The entertainment areas, each with its channels in the bridge's order and the lights behind them:
        [{id, name, active, channels: [{id, x, y, z, lights: [names]}]}]."""
        services = {e.get("id"): e for e in self.get("entertainment")}
        by_owner = {l.get("owner", {}).get("rid"): l for l in self.get("light")}
        found = []
        for a in self.get("entertainment_configuration"):
            channels = []
            for c in a.get("channels", []):
                names = []
                for member in c.get("members", []):
                    service = services.get(member.get("service", {}).get("rid"), {})
                    light = by_owner.get(service.get("owner", {}).get("rid"), {})
                    name = str(light.get("metadata", {}).get("name") or "")
                    if name and name not in names:
                        names.append(name)
                p = c.get("position", {})
                channels.append({"id": int(c.get("channel_id", len(channels))), "x": float(p.get("x", 0)), "y": float(p.get("y", 0)),
                                 "z": float(p.get("z", 0)), "lights": names})
            found.append({"id": str(a.get("id")), "name": str(a.get("metadata", {}).get("name") or "Area")[:60], "channels": channels,
                          "active": a.get("status") == "active"})
        return found

    def area_status(self, area_id):
        """(True while something is streaming to this area, the application id of whatever is streaming or None)."""
        for a in self.get("entertainment_configuration"):
            if a.get("id") == area_id:
                if a.get("status") not in ("active", "inactive"):
                    raise HueError("The bridge did not report whether the area is active.")
                owner = a.get("active_streamer")
                return a["status"] == "active", owner.get("rid") if isinstance(owner, dict) else None
        raise HueError("That entertainment area is not on the bridge any more.")

    def area_active(self, area_id):
        return self.area_status(area_id)[0]

    def application_id(self):
        """The name this program goes by when it opens a stream."""
        name = self._ask("GET", "/auth/v1", headers=True).get("hue-application-id")
        if not name:
            raise HueError("The bridge did not say what it calls this program, so a stream cannot be opened.")
        return str(name)

    def light_states(self, area_id):
        """How each light in an area is set right now, so that it can be put back: {light id: its settings}."""
        area = next((a for a in self.get("entertainment_configuration") if a.get("id") == area_id), None)
        if area is None:
            raise HueError("That entertainment area is not on the bridge any more.")
        services = {e.get("id"): e for e in self.get("entertainment")}
        by_owner = {l.get("owner", {}).get("rid"): l for l in self.get("light")}
        states = {}
        for channel in area.get("channels", []):
            for member in channel.get("members", []):
                service = services.get(member.get("service", {}).get("rid"), {})
                light = by_owner.get(service.get("owner", {}).get("rid"))
                if light and light.get("id") not in states:
                    states[light["id"]] = state_of(light)
        return states

    def put_back(self, states):
        """Sets lights to the settings light_states() noted. Returns the lights that could not be set."""
        failed = []
        for light_id, state in states.items():
            try:
                self._ask("PUT", "/clip/v2/resource/light/" + light_id, state)
            except HueError:
                failed.append(light_id)
            time.sleep(0.12)                        # a bridge takes about ten of these a second
        return failed

    def start(self, area_id):
        self._ask("PUT", "/clip/v2/resource/entertainment_configuration/" + area_id, {"action": "start"})

    def stop(self, area_id):
        self._ask("PUT", "/clip/v2/resource/entertainment_configuration/" + area_id, {"action": "stop"})


def _ownership(bridge, area_id, app_id):
    """An unavailable bridge or a missing owner is not evidence that it is safe to stop a stream."""
    for attempt in range(2):
        try:
            active, who = bridge.area_status(area_id)
            if active is False:
                return "idle"
            if active is True and who:
                ours = app_id or bridge.application_id()
                if ours:
                    return "ours" if who == ours else "other"
        except HueError:
            pass
        if not attempt:
            time.sleep(0.2)
    return "unknown"


def release(bridge, area_id, before, app_id=None):
    """Ends whatever stream this program has to an area and puts its lights back as `before` has them. Returns
    the lights that could not be put back. If another program is streaming to the area, neither its stream nor
    the lights are touched: they are that program's now."""
    owner = _ownership(bridge, area_id, app_id)
    if owner == "ours":
        try:
            bridge.stop(area_id)
        except HueError:
            return list(before)                     # bound recovery just like an unavailable ownership check
        time.sleep(0.3)                             # another app may take the area while it is being released
        owner = _ownership(bridge, area_id, app_id)
    if owner == "other":
        said("Bridge %s: area %s is being streamed to by something else, so it and its lights are left alone" % (bridge.ip, area_id))
        return []                                   # discard old colors when another app has taken over
    if owner != "idle":
        said("Bridge %s: could not confirm area %s is idle, so its lights are left alone" % (bridge.ip, area_id))
        return list(before)                         # the caller keeps these for a time-limited recovery attempt
    failed = bridge.put_back(before)
    said("Bridge %s: area %s released; %d lights put back, %d could not be%s" % (bridge.ip, area_id, len(before) - len(failed), len(failed), ": " + ", ".join(failed) if failed else ""))
    return failed


def state_of(light):
    """The part of a light's settings that streaming changes: on or off, brightness and color."""
    state = {"on": {"on": bool(light.get("on", {}).get("on"))}}
    if "dimming" in light:
        state["dimming"] = {"brightness": light["dimming"].get("brightness", 100)}
    points = light.get("gradient", {}).get("points") or []
    mirek = light.get("color_temperature", {}).get("mirek")
    if points:                                      # a strip showing several colors at once
        state["gradient"] = {"points": [{"color": {"xy": p.get("color", {}).get("xy", {})}} for p in points]}
    elif mirek:                                     # a shade of white
        state["color_temperature"] = {"mirek": mirek}
    elif light.get("color", {}).get("xy"):
        state["color"] = {"xy": light["color"]["xy"]}
    return state


def message(area_id, colors, sequence=0):
    """One frame for an area: colors is [(channel id, red, green, blue)] with each color 0 to 255."""
    head = b"HueStream" + bytes([2, 0, sequence & 255, 0, 0, 0, 0]) + area_id.encode("ascii")
    return head + b"".join(struct.pack(">BHHH", ch, r * 257, g * 257, b * 257) for ch, r, g, b in colors)


class Stream:
    """A running stream to one area. Send a frame at least every few seconds, or the bridge ends it.

    before: how the lights were set before an earlier stream that never got to put them back (kept by the
    caller across a crash); without it, they are noted now."""

    def __init__(self, bridge, area_id, before=None):
        self.bridge, self.area_id, self.sequence, self.link = bridge, area_id, 0, None
        self.app_id = bridge.application_id()
        identity = self.app_id.encode("ascii")
        active, who = bridge.area_status(area_id)
        if active and not who:
            raise HueError("The bridge did not report who is streaming to the area.")
        if active and who != self.app_id:
            raise HueAreaInUse()
        self.before = before if before is not None else bridge.light_states(area_id)
        try:
            bridge.start(area_id)
        except HueAuthorizationError:
            raise
        except HueError as err:
            # Another app can win between the ownership check and the start request.
            try:
                active, who = bridge.area_status(area_id)
            except HueError:
                active, who = False, None
            if active and who and who != self.app_id:
                raise HueAreaInUse() from err
            raise
        began = time.monotonic()
        try:
            self.link = dtls_psk.Connection(bridge.ip, STREAM_PORT, identity, bytes.fromhex(bridge.client_key))
            said("Bridge %s: the stream to area %s opened in %d ms; %d lights' settings noted to put back" % (bridge.ip, area_id, (time.monotonic() - began) * 1000, len(self.before)))
        except Exception as e:
            said("Bridge %s: the stream to area %s could not be opened after %d ms (%s: %s)" % (bridge.ip, area_id, (time.monotonic() - began) * 1000, e.__class__.__name__, e))
            owner = _ownership(bridge, area_id, self.app_id)
            if owner == "other":
                raise HueAreaInUse() from e
            if owner == "ours":
                try:
                    bridge.stop(area_id)
                except HueError:
                    pass
            raise HueError("The stream could not be opened: %s" % e)

    def send(self, colors):
        self.link.send(message(self.area_id, colors, self.sequence))
        self.sequence = (self.sequence + 1) & 255

    def ours(self):
        """True while the area is being streamed to by this program (and not, say, by a TV sync app that took over)."""
        active, who = self.bridge.area_status(self.area_id)
        if active and not who:
            raise HueError("The bridge did not report who is streaming to the area.")
        return active and who == self.app_id

    def close(self):
        """Ends the stream and puts the lights back as they were. Returns the lights that could not be put back.
        If another program has since started streaming to the area, it is left alone: the lights are that
        program's now, and neither its stream nor the lights are touched."""
        if self.link is not None:
            try:
                self.link.close()
            except Exception:                       # a link that has already gone: there is nothing left to close
                pass
            self.link = None
        before, self.before = self.before, {}
        return release(self.bridge, self.area_id, before, self.app_id)
