"""What the log needs beyond plain sentences: where a line was written from, values made short and safe to write
down, and a way to follow a function in and out while "Detailed logging" is on.

Nothing here writes anything itself. server.py keeps the log file (log() there) and says whether detail is on
(STATE); a scene's engine writes through its own note().

Never written down, whatever is asked: PINs, a Hue bridge's keys, session marks. A value kept under a name that
sounds like one of those is replaced by "(hidden)".
"""
import functools
import os
import re
import sys
import threading
import time
import traceback

STATE = {"detail": False}                   # server.py switches this with "Detailed logging"
# Names under which secrets are kept: "pin", "key", "client_key", "hue-application-key", "password" and the like.
SECRET = re.compile(r"^(?:.*[_\- ])?(?:pin|current|key|clientkey|password|secret|token|sessions?|cookie|challenge|response|hash|salt|username)$", re.I)
HERE = os.path.dirname(os.path.abspath(__file__))


def where(depth=1):
    """The place a line of the log is written from, as "file.function:line"; depth 1 is whoever called the
    function that called this."""
    try:
        frame = sys._getframe(depth + 1)
    except ValueError:
        return "?"
    code = frame.f_code
    name = os.path.splitext(os.path.basename(code.co_filename))[0]
    return "%s.%s:%d" % (name, getattr(code, "co_qualname", code.co_name), frame.f_lineno)


def thread():
    """The name of the thread writing, or "" for the main one."""
    name = threading.current_thread().name
    if name == "MainThread":
        return ""
    numbered = re.match(r"Thread-(\d+)", name)                # one of the server's request threads, or a helper
    if numbered:
        return "t" + numbered.group(1)
    pooled = re.match(r"ThreadPoolExecutor-\d+_(\d+)", name)
    return "pool" + pooled.group(1) if pooled else name[:24]


def safe(value, limit=160, depth=0):
    """A value as a few words for the log: long things cut short, raw bytes as their length, and anything kept
    under a secret-sounding name hidden."""
    try:
        if value is None or isinstance(value, (bool, int, float)):
            text = repr(value)
        elif isinstance(value, (bytes, bytearray, memoryview)):
            text = "<%d bytes>" % len(value)
        elif isinstance(value, str):
            text = repr(value if len(value) <= limit else value[:limit] + "...(%d characters)" % len(value))
        elif isinstance(value, dict):
            if depth > 2:
                text = "{%d things}" % len(value)
            else:
                parts = []
                for k, v in list(value.items())[:12]:
                    parts.append("%s: %s" % (k, "(hidden)" if isinstance(k, str) and SECRET.search(k) else safe(v, 60, depth + 1)))
                text = "{" + ", ".join(parts) + (", ...%d more" % (len(value) - 12) if len(value) > 12 else "") + "}"
        elif isinstance(value, (list, tuple, set, frozenset)):
            items = list(value)
            if depth > 2:
                text = "[%d things]" % len(items)
            else:
                text = "[" + ", ".join(safe(v, 60, depth + 1) for v in items[:6]) + (", ...%d more" % (len(items) - 6) if len(items) > 6 else "") + "]"
        elif hasattr(value, "name") and hasattr(value, "ip"):                 # a device
            text = "<%s at %s>" % (value.name, value.ip)
        else:
            text = "<%s>" % value.__class__.__name__
    except Exception:
        text = "<?>"
    return text if len(text) <= limit * 3 else text[:limit * 3] + "..."


def safe_text(raw, limit=400):
    """What a page sent, for the log: its JSON with secrets hidden, or just how much there was of it."""
    if not raw:
        return ""
    try:
        import json
        return safe(json.loads(raw.decode("utf-8") if isinstance(raw, (bytes, bytearray)) else raw), limit)
    except (ValueError, UnicodeDecodeError):
        return "<%d bytes>" % len(raw)


def safe_path(path, limit=300):
    """A request's address for the log, with any secret-sounding part of its query hidden."""
    text = re.sub(r"[\x00-\x1f\x7f]+", " ", str(path))[:limit]
    return re.sub(r"([?&])([^=&]*(?:pin|key|pass|secret|token)[^=&]*)=[^&]*", r"\1\2=(hidden)", text, flags=re.I)


def tracer(write, expected=()):
    """Makes a decorator that, while detail is on, writes a function's start (with what it was given), its end
    (with what it gave back and how long it took) and any error it raised.

    write(text, detail, where): how the lines are written. expected: kinds of error that are part of ordinary
    running (a light that does not answer, say); those are written in one line, anything else with its traceback."""
    def trace(fn):
        name = getattr(fn, "__qualname__", getattr(fn, "__name__", "?"))
        place = "%s.%s" % (os.path.splitext(os.path.basename(getattr(getattr(fn, "__code__", None), "co_filename", "?")))[0], name)

        @functools.wraps(fn)
        def traced(*args, **kwargs):
            if not STATE["detail"]:
                return fn(*args, **kwargs)
            given = ", ".join([safe(a, 80) for a in args] + ["%s=%s" % (k, "(hidden)" if SECRET.search(k) else safe(v, 80)) for k, v in kwargs.items()])
            write("-> %s(%s)" % (name, given), True, place)
            began = time.monotonic()
            try:
                result = fn(*args, **kwargs)
            except BaseException as e:
                took = (time.monotonic() - began) * 1000
                if isinstance(e, expected):
                    write("!! %s raised %s: %s (after %d ms)" % (name, e.__class__.__name__, e, took), True, place)
                else:
                    write("!! %s raised %s: %s (after %d ms)\n%s" % (name, e.__class__.__name__, e, took, traceback.format_exc().rstrip()), True, place)
                raise
            write("<- %s gave %s (%d ms)" % (name, safe(result, 200), (time.monotonic() - began) * 1000), True, place)
            return result
        traced.traced = True
        return traced
    return trace


def trace_all(namespace, names, trace):
    """Puts trace round the functions of these names in a module's globals or on a class. One that is not there, or
    is already traced, is left alone."""
    for name in names:
        fn = namespace.get(name) if isinstance(namespace, dict) else namespace.__dict__.get(name)
        if callable(fn) and not getattr(fn, "traced", False):
            if isinstance(namespace, dict):
                namespace[name] = trace(fn)
            else:
                setattr(namespace, name, trace(fn))
