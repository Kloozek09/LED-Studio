#!/usr/bin/env bash
# Sets the server (LED Studio and the Remote) up to start by itself on this machine: on Linux as a systemd service,
# on a Mac as a launchd agent. Run it from inside the led-studio folder:
#   bash install.sh
# On Linux it asks for your sudo password once, to register the service. To remove it later:
#   Linux:  sudo systemctl disable --now led-studio && sudo rm /etc/systemd/system/led-studio.service
#   Mac:    launchctl bootout gui/$(id -u)/com.led-studio.server; rm ~/Library/LaunchAgents/com.led-studio.server.plist
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"

# Says where the two pages are, once the server is running. $1 is the Python to ask.
addresses() {
  local py="$1" port studio_port ip
  read -r port studio_port <<< "$("$py" "${DIR}/server.py" --show-ports 2>/dev/null || echo "8080 8080")"
  # This machine's address on the network: the one it would use to reach another network (nothing is sent).
  ip="$("$py" -c 'import socket
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
try:
    s.connect(("192.0.2.1", 9)); print(s.getsockname()[0])
except OSError:
    print("this-computer")' 2>/dev/null || echo "this-computer")"
  echo
  echo "The Remote is running. On a phone on the home WiFi, open: http://${ip}:${port}/"
  echo "LED Studio, for a computer's browser:                      http://${ip}:${studio_port:-$port}/studio/"
  echo "First time? Open LED Studio and it will walk you through finding your lights."
}

# ---------- Mac ----------
if [ "$(uname -s)" = "Darwin" ]; then
  LABEL="com.led-studio.server"
  PLIST="${HOME}/Library/LaunchAgents/${LABEL}.plist"
  ME="gui/$(id -u)"

  case "${DIR}/" in
    "${HOME}/Desktop/"*|"${HOME}/Documents/"*|"${HOME}/Downloads/"*)
      echo "This folder is inside Desktop, Documents or Downloads, where macOS does not let a program that runs"
      echo "in the background read its own files. Move the led-studio folder to your home folder and run this again:"
      echo "  mv \"${DIR}\" \"${HOME}/led-studio\" && cd \"${HOME}/led-studio\" && bash install.sh"
      exit 1 ;;
  esac

  PY="$(command -v python3 || true)"
  if [ -z "${PY}" ] || ! "${PY}" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 7) else 1)' >/dev/null 2>&1; then
    echo "Python 3 is needed and was not found. Install it from https://www.python.org/downloads/"
    echo "(or run:  xcode-select --install ), then run this again."
    exit 1
  fi
  PY="$("${PY}" -c 'import sys; print(sys.executable)')"       # the real program, not a shortcut that needs PATH

  xml() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }
  mkdir -p "${HOME}/Library/LaunchAgents" "${DIR}/logs"
  # (Interactive: macOS delays the timers of an ordinary background program by over 100 ms, which holds the lights to about 7 fps)
  cat > "${PLIST}" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>$(xml "${PY}")</string>
    <string>$(xml "${DIR}/server.py")</string>
  </array>
  <key>WorkingDirectory</key>
  <string>$(xml "${DIR}")</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ProcessType</key>
  <string>Interactive</string>
  <key>StandardOutPath</key>
  <string>$(xml "${DIR}/logs/launchd.log")</string>
  <key>StandardErrorPath</key>
  <string>$(xml "${DIR}/logs/launchd.log")</string>
</dict>
</plist>
EOF

  launchctl bootout "${ME}/${LABEL}" >/dev/null 2>&1 || true     # a copy that is already running
  sleep 1
  if ! launchctl bootstrap "${ME}" "${PLIST}" 2>/dev/null; then
    launchctl load -w "${PLIST}"                                  # the older way of saying the same thing
  fi

  read -r PORT STUDIO_PORT <<< "$("${PY}" "${DIR}/server.py" --show-ports 2>/dev/null || echo "8080 8080")"
  up=""
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
    sleep 1
    # (LED Studio itself, by the name it answers with: not just anything that has the port)
    if "${PY}" -c "import http.client, sys
try:
    c = http.client.HTTPConnection('127.0.0.1', ${STUDIO_PORT:-$PORT}, timeout=2); c.request('GET', '/api/secure')
    sys.exit(0 if (c.getresponse().getheader('Server') or '').startswith(('LEDStudio/', 'Remote/')) else 1)
except Exception:
    sys.exit(1)" 2>/dev/null; then up="yes"; break; fi
  done
  if [ -z "${up}" ]; then
    echo
    echo "The server did not start. What went wrong is in: ${DIR}/logs"
    exit 1
  fi
  addresses "${PY}"
  echo
  echo "It starts by itself whenever you log in to this Mac. If macOS asks whether Python may find devices on"
  echo "your local network, or accept incoming connections, choose Allow: it cannot reach your lights otherwise."
  exit 0
fi

# ---------- Linux ----------
USER_NAME="${SUDO_USER:-$(id -un)}"        # if it was run with sudo, still run the server as you
PY="$(command -v python3)"

# An installation from before the folder and the service were renamed (they were called tree-remote): take its
# service away first, so two servers never try to drive the same lights.
if [ -f /etc/systemd/system/tree-remote.service ]; then
  sudo systemctl disable --now tree-remote || true
  sudo rm -f /etc/systemd/system/tree-remote.service
fi

sudo tee /etc/systemd/system/led-studio.service >/dev/null <<EOF
[Unit]
Description=LED Studio and Remote (light effects)
After=network-online.target
Wants=network-online.target

[Service]
User=${USER_NAME}
WorkingDirectory=${DIR}
ExecStart="${PY}" "${DIR}/server.py"
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now led-studio
sleep 1
sudo systemctl restart led-studio
sleep 1
systemctl --no-pager --lines=3 status led-studio || true

if ! systemctl is-active --quiet led-studio; then
  echo
  echo "The server did not start. This shows why:   journalctl -u led-studio -n 30"
  exit 1
fi
addresses "${PY}"
