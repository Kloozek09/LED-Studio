"""Talking to Govee lights over the home network.

A Govee light only listens to other programs once "LAN Control" has been switched on for it in the Govee Home
app (in the light's settings; not every model has the switch). After that it is plain UDP on fixed ports:

  4001  a search goes here, to the group address 239.255.255.250 (or straight to one light)
  4002  where the lights answer: only one program on a computer can listen there at a time
  4003  commands to a light

Two things are spoken. The first is the part Govee publishes: search, on/off, brightness, one color for the whole
light, and "how are you set". The second is how programs that sync lights to a screen send a color for every
section of a light many times a second (the "razer" command). Govee does not document that one; it is used here
the way the OpenRGB project works it out: switch the mode on, send frames, and the light goes back to what it
was doing when the mode is switched off, or by itself about a minute after the frames stop.

Nothing here changes how a light is set up. Nothing is stored on a light.
"""
import base64
import json
import socket
import struct
import threading
import time

GROUP = "239.255.255.250"
SEARCH_PORT, ANSWER_PORT, COMMAND_PORT = 4001, 4002, 4003
# The most colors ever put in one frame. A frame is one message, and a long one can be more than a light can take:
# a real H619C strip twice lost its network side (it needed a hard reset) straight after being sent 240 colors,
# in December 2026. A hundred did it no harm, and is finer than any light seen so far makes use of.
MOST = 100

_lock = threading.Lock()
_listener = None                                    # the one socket on the answer port, once it is needed
_waiting = []                                       # [(address or None, command, list to add answers to)]
_send = None


class GoveeError(Exception):
    pass


def _own_address():
    """This machine's address on the home network (nothing is sent to find it out)."""
    try:
        probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        probe.connect(("10.255.255.255", 1))
        mine = probe.getsockname()[0]
        probe.close()
        return mine
    except OSError:
        return None


def _listen():
    """Starts listening for the lights' answers, once. Raises GoveeError if another program has the port."""
    global _listener, _send
    with _lock:
        if _listener is not None:
            return
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            # The port is taken for this program alone: shared, some of the lights' answers would go to the other
            # program and be lost here, with nothing to say why.
            if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            sock.bind(("", ANSWER_PORT))
        except OSError:
            sock.close()
            raise GoveeError("Another program on this computer is already listening for Govee lights (port %d). Only one can at a time." % ANSWER_PORT)
        mine = _own_address()
        if mine:
            try:
                sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, socket.inet_aton(GROUP) + socket.inet_aton(mine))
                sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(mine))
            except OSError:
                pass
        _listener = sock
        said("Listening for Govee lights' answers on port %d; this computer's address is %s" % (ANSWER_PORT, mine or "not known"))
        _send = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        if mine:                                    # the search leaves by the home network, whatever else this machine is on
            try:
                _send.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(mine))
            except OSError:
                pass
        threading.Thread(target=_receive, daemon=True).start()


TRACE = None                                        # server.py puts the detailed log's writer here


def said(text):
    """A line for the detailed log."""
    if TRACE:
        try:
            TRACE(text)
        except Exception:
            pass


def _packet_words(pt):
    """What a frame-by-frame message says, for the log."""
    try:
        raw = base64.b64decode(str(pt or ""))
    except ValueError:
        return "?"
    if len(raw) >= 5 and raw[0] == 0xBB:
        kind = {0xB0: "a frame of %d sections" % (raw[5] if len(raw) > 5 else 0), 0xB1: "frame-by-frame mode %s" % ("on" if raw[4] else "off"),
                0xB2: "frame-by-frame mode is %s" % ("on" if raw[4] else "off")}.get(raw[3])
        if kind:
            return kind
    return "%d bytes" % len(raw)


def _receive():
    while True:
        try:
            data, sender = _listener.recvfrom(4096)
        except OSError:
            time.sleep(0.2)
            continue
        try:
            msg = json.loads(data.decode("utf-8", "replace")).get("msg", {})
            command, body = msg.get("cmd"), msg.get("data") or {}
        except Exception:                           # whatever arrived, it must never stop the listening
            continue
        if not isinstance(body, dict):
            continue
        said("Light %s answered %s: %s" % (sender[0], command, _packet_words(body.get("pt")) if command == "status" else json.dumps(body)[:240]))
        with _lock:
            for address, wanted, answers in _waiting:
                if wanted == command and address in (None, sender[0]):
                    answers.append((sender[0], body))


def _collect(address, command, send, seconds, first=True):
    """Sends with send(), then gathers the answers to one command for a while (or until the first, if first)."""
    _listen()
    answers = []
    entry = (address, command, answers)
    with _lock:
        _waiting.append(entry)
    try:
        end, sent = time.monotonic() + seconds, 0.0
        while time.monotonic() < end:
            if time.monotonic() - sent > 0.9:
                sent = time.monotonic()
                send()
            if first and answers:
                break
            time.sleep(0.05)
    finally:
        with _lock:
            _waiting.remove(entry)
    if not answers and address:
        said("Light %s gave no answer to %s in %s s" % (address, command, seconds))
    return answers


def command(ip, name, data=None):
    """Sends one command to a light. Nothing comes back for most of them."""
    _listen()
    said("Light %s is sent %s: %s" % (ip, name, _packet_words((data or {}).get("pt")) if name == "razer" else json.dumps(data or {})[:200]))
    try:
        _send.sendto(json.dumps({"msg": {"cmd": name, "data": data or {}}}).encode(), (ip, COMMAND_PORT))
    except OSError as e:
        said("Light %s could not be sent %s (%s: %s)" % (ip, name, e.__class__.__name__, e))
        raise GoveeError("That light cannot be reached (%s)." % e.__class__.__name__)


def search(seconds=3.0, also=()):
    """The lights that answer: {address: {"sku", "id", "hard", "soft"}}. also: addresses to ask directly as well."""
    ask = json.dumps({"msg": {"cmd": "scan", "data": {"account_topic": "reserve"}}}).encode()

    def send():
        for target in [(GROUP, SEARCH_PORT)] + [(ip, SEARCH_PORT) for ip in also]:
            try:
                _send.sendto(ask, target)
            except OSError:
                pass
    found = {}
    for sender, d in _collect(None, "scan", send, seconds, first=False):
        found[sender] = {"sku": str(d.get("sku") or "")[:20], "id": str(d.get("device") or "")[:40],
                         "hard": str(d.get("wifiVersionHard") or "")[:20], "soft": str(d.get("wifiVersionSoft") or "")[:20]}
    said("Searched for Govee lights for %s s (also asked: %s): %s" % (seconds, ", ".join(also) or "nobody directly",
                                                                     "; ".join("%s is a %s" % (ip, f["sku"] or "light") for ip, f in sorted(found.items())) or "none answered"))
    return found


def how_set(ip, seconds=1.5):
    """How a light is set right now: {"on", "brightness", "color": (r, g, b)}, or None if it does not answer."""
    answers = _collect(ip, "devStatus", lambda: command(ip, "devStatus"), seconds)
    if not answers:
        return None
    d = answers[0][1]
    c = d.get("color") if isinstance(d.get("color"), dict) else {}
    try:
        return {"on": bool(int(d.get("onOff", 0))), "brightness": int(d.get("brightness", 100)),
                "color": (int(c.get("r", 0)), int(c.get("g", 0)), int(c.get("b", 0)))}
    except (TypeError, ValueError):
        return None


# ---------- a color for every section, many times a second ----------

def _packet(kind, payload):
    body = bytes([0xBB]) + struct.pack(">H", len(payload)) + bytes([kind]) + payload
    check = 0
    for b in body:
        check ^= b
    return body + bytes([check])


LIVE_ON, LIVE_OFF = _packet(0xB1, b"\x01"), _packet(0xB1, b"\x00")


def frame(colors, blend=True, most=MOST):
    """One frame: colors is the bytes red, green, blue for each section, in order (at most MOST sections: any more are left off).
    blend: let the light shade smoothly from each color to the next along its length."""
    count = min(len(colors) // 3, most, 255)             # `most` above MOST only for a light known to take that many
    return _packet(0xB0, bytes([1 if blend else 0, count]) + bytes(colors[:count * 3]))


def live_text(packet):
    """The command that carries a packet, ready to send."""
    return json.dumps({"msg": {"cmd": "razer", "data": {"pt": base64.b64encode(packet).decode("ascii")}}}).encode()


def live(ip, on):
    command(ip, "razer", {"pt": base64.b64encode(LIVE_ON if on else LIVE_OFF).decode("ascii")})


def live_state(ip, seconds=1.2):
    """True if the light says it is in the frame-by-frame mode, False if it says it is not, None if it does not
    say (it is away, or it is a model that does not answer this question)."""
    answers = _collect(ip, "status", lambda: command(ip, "status"), seconds)
    for _, d in answers:
        try:
            raw = base64.b64decode(str(d.get("pt") or ""))
        except ValueError:
            continue
        if len(raw) == 6 and raw[0] == 0xBB and raw[3] == 0xB2:
            return bool(raw[4])
    return None


# ---------- a color for chosen sections, the way the Govee Home app sets them ----------
# The app colors a light section by section with packets of its own, each 20 bytes ending in the XOR of the rest.
# It writes them over Bluetooth, or sends them through Govee's servers in a command called "ptReal"; a light's
# home network port takes "ptReal" too. Sections go by number, and the light itself turns a number into LEDs.
# Two forms, read from the app's code (version 7.8.01) in December 2026:
#   a mask   33 05 15 01 R G B 0 0 0 0 0 m0 m1 m2 m3     bit i of m0 is section i, m1 holds 8 to 15, and so on to 31
#            (older lights and RGBIC strips; the app's SubModeColor classes)
#   a list   a count of groups, then for each color: 00 count R G B section section ..., cut into packets that
#            begin A3 00 01 n 40 (n packets in all), then A3 01 .., A3 02 .., and end with A3 FF ..
#            (newer lights; the app's MultipleColorStripControllerV1)
# LED Studio plays effects with frames (above), not with these. They are for lighting one section at a time while
# finding out how a light is wired, and have not yet been tried on a real light from here.

def _app_packet(body):
    body = bytes(body)[:19].ljust(19, bytes(1))
    check = 0
    for b in body:
        check ^= b
    return body + bytes([check])


def app_mask(rgb, sections):
    """The packet that gives one color to the sections listed (numbers 0 to 31), the mask way."""
    mask = [0, 0, 0, 0]
    for i in sections:
        if not 0 <= i < 32:
            raise GoveeError("the mask way reaches sections 1 to 32 only")
        mask[i // 8] |= 1 << (i % 8)
    return _app_packet([0x33, 0x05, 0x15, 0x01, rgb[0] & 255, rgb[1] & 255, rgb[2] & 255, 0, 0, 0, 0, 0] + mask)


def app_list(groups):
    """The packets that give colors to sections the list way: groups is [((r, g, b), [section numbers])]."""
    groups = [(rgb, list(where)) for rgb, where in groups if where]
    value = bytearray([len(groups)])
    for rgb, where in groups:
        if len(where) > 255 or any(not 0 <= i <= 255 for i in where):
            raise GoveeError("the list way reaches sections 1 to 256 only")
        value += bytes([0, len(where), rgb[0] & 255, rgb[1] & 255, rgb[2] & 255]) + bytes(where)
    first, rest = bytes(value[:14]), bytes(value[14:])
    chunks = [rest[i:i + 17] for i in range(0, len(rest), 17)]      # all but the last go out numbered; the last ends it
    middles, last = chunks[:-1], (chunks[-1] if chunks else b"")
    packets = [_app_packet(bytes([0xA3, 0x00, 0x01, len(middles) + 2, 0x40]) + first)]
    packets += [_app_packet(bytes([0xA3, i + 1]) + chunk) for i, chunk in enumerate(middles)]
    packets.append(_app_packet(bytes([0xA3, 0xFF]) + last))
    return packets


def app_data(packets):
    """What the "ptReal" command carries: the packets, each in base64."""
    return {"command": [base64.b64encode(p).decode("ascii") for p in packets]}


def app_read(data):
    """What "ptReal" data asks of a light's sections: [((r, g, b), [section numbers])], in the order given. For
    checking the packets above and for the pretend lights of test mode; a packet that is neither form is skipped."""
    out, value = [], None
    for text in (data or {}).get("command") or []:
        try:
            p = base64.b64decode(str(text))
        except ValueError:
            continue
        check = 0
        for b in p[:19]:
            check ^= b
        if len(p) != 20 or p[19] != check:
            continue
        if p[:4] == bytes([0x33, 0x05, 0x15, 0x01]):
            where = [i for i in range(32) if p[12 + i // 8] >> (i % 8) & 1]
            out.append(((p[4], p[5], p[6]), where))
        elif p[0] == 0xA3 and p[1] == 0x00 and p[4] == 0x40:
            value = bytearray(p[5:19])
        elif p[0] == 0xA3 and value is not None and p[1] != 0xFF:
            value += p[2:19]
        elif p[0] == 0xA3 and value is not None:
            value += p[2:19]
            at, many = 1, value[0]
            for _ in range(many):
                if at + 2 > len(value):
                    break
                kind, count = value[at], value[at + 1]
                if kind == 0 and at + 5 + count <= len(value):
                    out.append(((value[at + 2], value[at + 3], value[at + 4]), list(value[at + 5:at + 5 + count])))
                    at += 5 + count
                elif kind == 1 and at + 3 + count <= len(value):
                    at += 3 + count                         # a brightness for some sections: not kept
                else:
                    break
            value = None
    return out
