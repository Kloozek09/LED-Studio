#!/usr/bin/env bash
# Sets the server (LED Studio and the Remote) up to start by itself on this machine. Run it from inside the led-studio folder:
#   bash install.sh
# It asks for your sudo password once, to register the service. To remove it later:
#   sudo systemctl disable --now led-studio && sudo rm /etc/systemd/system/led-studio.service
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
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
read -r PORT STUDIO_PORT <<< "$(${PY} "${DIR}/server.py" --show-ports 2>/dev/null || echo "8080 8080")"
IP="$(hostname -I | awk '{print $1}')"
echo
echo "The Remote is running. On a phone on the home Wi-Fi, open: http://${IP}:${PORT}/"
echo "LED Studio, for a PC browser:                              http://${IP}:${STUDIO_PORT:-$PORT}/studio/"
echo "First time? Open LED Studio and it will walk you through finding your lights."
