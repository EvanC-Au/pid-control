#!/bin/bash
# Sets up pid-serve to start when the Pi boots. Run it as the user that logs in to the desktop, not as root.
# It's safe to run again, e.g. if this folder moves.
set -e
cd "$(dirname "$(readlink -f "$0")")"

fail() { echo "$1" >&2; exit 1; }

[ "$(id -u)" -ne 0 ] || fail "Run this without sudo; it will ask for it when needed."
node=$(command -v node) || fail "Node.js isn't installed."
[ -f config.json ] || fail "config.json not found. Copy config.example.json to config.json and fill it in."
[ -d node_modules ] || fail "node_modules not found. Run 'npm install' first."

# Check that port 80 is free, or already being used by this service
service_pid=$(systemctl show -p MainPID --value pid-serve)
if ss -ltnpH 'sport = :80' | grep -v "pid=$service_pid," | grep -q .; then
    fail "Something else is already using port 80. If you started pid-serve by hand, stop it first."
fi

# Let programs use port 80 without being root
echo "net.ipv4.ip_unprivileged_port_start=80" | sudo tee /etc/sysctl.d/50-pid-serve.conf > /dev/null
sudo sysctl -q -p /etc/sysctl.d/50-pid-serve.conf

sudo tee /etc/systemd/system/pid-serve.service > /dev/null <<UNIT
[Unit]
Description=PID Controller (pid-serve)
After=lightdm.service network.target
StartLimitIntervalSec=0

[Service]
User=$(id -un)
WorkingDirectory=$PWD
Environment=XDG_RUNTIME_DIR=/run/user/$(id -u)
ExecStart=$node main.js
Restart=always
RestartSec=5
TimeoutStopSec=10

[Install]
WantedBy=graphical.target
UNIT

sudo systemctl daemon-reload
sudo systemctl enable pid-serve
sudo systemctl restart pid-serve
echo "Done. pid-serve is running, and will start at boot."
