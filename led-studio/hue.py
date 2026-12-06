"""Talking to a Hue bridge: what is on it, and streaming colours to an entertainment area.

A bridge lets a program in after its button has been pressed, and gives it two keys: one for ordinary requests
(the "application key") and one for streaming (the "client key"). Colours are streamed to an *entertainment
area*, which the owner makes in the Hue app. An area is a list of channels, each with a position; a bulb is one
channel and a strip that can show several colours is several, so everything here works in channels and never
needs to know what kind of light is behind one.

Only what the Hue app and Hue Sync themselves do is done here: reading, and starting and stopping a stream.
Nothing on the bridge is renamed, regrouped or deleted. While a stream runs, the bridge keeps the lights in it
away from switches and the app. When it stops the bridge leaves them showing the last colours that were sent, so
a Stream notes how every light was set before it starts and puts that back when it closes (found on a real
bridge, 5 Dec 2026: without this, two kitchen bulbs stayed amber).
"""
import json
import ssl
import struct
import time
import urllib.error
import urllib.request

import dtls_psk

STREAM_PORT = 2100
_UNCHECKED = ssl._create_unverified_context()      # a bridge's certificate is one of its own making


class HueError(Exception):
    pass


class Bridge:
    def __init__(self, ip, key, client_key, timeout=8):
        self.ip, self.key, self.client_key, self.timeout = ip, key, client_key, timeout

    def _ask(self, method, path, body=None, headers=False):
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request("https://%s%s" % (self.ip, path), data=data, method=method,
                                     headers={"hue-application-key": self.key, "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=self.timeout, context=_UNCHECKED) as r:
                raw = r.read()
                if headers:
                    return dict(r.headers)
        except urllib.error.HTTPError as e:
            raise HueError("The bridge refused that (%s)." % e.code)
        except (OSError, ValueError) as e:
            raise HueError("The bridge is not answering (%s)." % e.__class__.__name__)
        try:
            reply = json.loads(raw.decode() or "{}")
        except ValueError:
            raise HueError("The bridge's answer made no sense.")
        if reply.get("errors"):
            raise HueError("The bridge said: %s" % str(reply["errors"][0].get("description", "no"))[:120])
        return reply.get("data", [])

    def get(self, kind):
        """Everything of one kind on the bridge, such as "light" or "entertainment_configuration"."""
        return self._ask("GET", "/clip/v2/resource/" + kind)

    def areas(self):
        """The entertainment areas: [{id, name, channels: [{id, x, y, z}], active}]."""
        found = []
        for a in self.get("entertainment_configuration"):
            channels = [{"id": c.get("channel_id"), "x": c.get("position", {}).get("x", 0.0), "y": c.get("position", {}).get("y", 0.0),
                         "z": c.get("position", {}).get("z", 0.0)} for c in a.get("channels", [])]
            found.append({"id": a.get("id"), "name": a.get("metadata", {}).get("name", "Area"), "channels": channels,
                          "active": a.get("status") == "active"})
        return found

    def application_id(self):
        """The name this program goes by when it opens a stream."""
        return self._ask("GET", "/auth/v1", headers=True).get("hue-application-id") or self.key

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


def state_of(light):
    """The part of a light's settings that streaming changes: on or off, brightness and colour."""
    state = {"on": {"on": bool(light.get("on", {}).get("on"))}}
    if "dimming" in light:
        state["dimming"] = {"brightness": light["dimming"].get("brightness", 100)}
    points = light.get("gradient", {}).get("points") or []
    mirek = light.get("color_temperature", {}).get("mirek")
    if points:                                      # a strip showing several colours at once
        state["gradient"] = {"points": [{"color": {"xy": p.get("color", {}).get("xy", {})}} for p in points]}
    elif mirek:                                     # a shade of white
        state["color_temperature"] = {"mirek": mirek}
    elif light.get("color", {}).get("xy"):
        state["color"] = {"xy": light["color"]["xy"]}
    return state


def message(area_id, colours, sequence=0):
    """One frame for an area: colours is [(channel id, red, green, blue)] with each colour 0 to 255."""
    head = b"HueStream" + bytes([2, 0, sequence & 255, 0, 0, 0, 0]) + area_id.encode("ascii")
    return head + b"".join(struct.pack(">BHHH", ch, r * 257, g * 257, b * 257) for ch, r, g, b in colours)


class Stream:
    """A running stream to one area. Send a frame at least every few seconds, or the bridge ends it."""

    def __init__(self, bridge, area_id):
        self.bridge, self.area_id, self.sequence, self.link = bridge, area_id, 0, None
        identity = bridge.application_id().encode("ascii")
        self.before = bridge.light_states(area_id)  # to put back when the stream ends
        bridge.start(area_id)
        try:
            self.link = dtls_psk.Connection(bridge.ip, STREAM_PORT, identity, bytes.fromhex(bridge.client_key))
        except Exception as e:
            try:
                bridge.stop(area_id)
            except HueError:
                pass
            raise HueError("The stream could not be opened: %s" % e)

    def send(self, colours):
        self.link.send(message(self.area_id, colours, self.sequence))
        self.sequence = (self.sequence + 1) & 255

    def close(self):
        """Ends the stream and puts the lights back as they were. Returns the lights that could not be put back."""
        if self.link is not None:
            self.link.close()
            self.link = None
        self.bridge.stop(self.area_id)
        time.sleep(0.3)                             # the bridge needs a moment before the lights take orders again
        before, self.before = self.before, {}
        return self.bridge.put_back(before)
