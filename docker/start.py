"""Starts LED Studio inside its container.

The server keeps the effects made in it beside its own pages (studio/my-effects). In a container that folder
would vanish with every update, so the effects live in the data folder instead and the server's folder is a link
to it. The effects that come with LED Studio are copied there once each: one that has been changed is never
overwritten, and one that has been deleted does not come back.

  python start.py             get the effects in place, then run the server (this program becomes the server)
  python start.py --healthy   for the container's health check: 0 if LED Studio's page answers, otherwise 1
"""
import http.client
import os
import shutil
import socket
import subprocess
import sys

APP = os.environ.get("LED_STUDIO_APP", "/app")
DATA = os.environ.get("LED_STUDIO_DATA", "/data")
BUNDLED = os.path.join(APP, "studio", "bundled-effects")
LINK = os.path.join(APP, "studio", "my-effects")
MINE = os.path.join(DATA, "my-effects")
OFFERED = os.path.join(DATA, "effects-offered.txt")     # the bundled effects that have already been copied in


def offer_effects():
    """Copies in the bundled effects that this data folder has not been offered before. Returns how many."""
    os.makedirs(MINE, exist_ok=True)
    try:
        with open(OFFERED, encoding="utf-8") as f:
            offered = {line.strip() for line in f if line.strip()}
    except OSError:
        offered = set()
    added = 0
    for name in sorted(os.listdir(BUNDLED)):
        if not name.endswith(".js") or name in offered:
            continue
        if not os.path.exists(os.path.join(MINE, name)):
            shutil.copyfile(os.path.join(BUNDLED, name), os.path.join(MINE, name))
            added += 1
        offered.add(name)
    with open(OFFERED + ".tmp", "w", encoding="utf-8") as f:
        f.write("\n".join(sorted(offered)) + "\n")
    os.replace(OFFERED + ".tmp", OFFERED)
    return added


def link_effects():
    """Makes the server's effects folder a link to the one in the data folder."""
    if os.path.islink(LINK):
        if os.path.realpath(LINK) == os.path.realpath(MINE):
            return
        os.remove(LINK)
    elif os.path.isdir(LINK):
        shutil.rmtree(LINK)
    os.symlink(MINE, LINK, target_is_directory=True)


def healthy():
    try:
        said = subprocess.run([sys.executable, os.path.join(APP, "server.py"), "--show-ports"], capture_output=True, text=True, timeout=10).stdout.split()
        port = int(said[1]) if len(said) == 2 else 8080
        # (LED Studio itself, by the name it answers with: not just anything that has the port)
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
        try:
            conn.request("GET", "/api/secure")
            return (conn.getresponse().getheader("Server") or "").startswith(("LEDStudio/", "Remote/"))
        finally:
            conn.close()
    except (OSError, ValueError, subprocess.SubprocessError, http.client.HTTPException):
        return False


if __name__ == "__main__":
    if "--healthy" in sys.argv[1:]:
        sys.exit(0 if healthy() else 1)
    os.makedirs(DATA, exist_ok=True)
    added = offer_effects()
    link_effects()
    if added:
        print("%d effects that come with LED Studio were added to %s" % (added, MINE), flush=True)
    os.chdir(APP)
    server = os.path.join(APP, "server.py")
    os.execv(sys.executable, [sys.executable, server] + sys.argv[1:])
