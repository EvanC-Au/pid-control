#!/bin/bash
# Updates the Pi: gets the latest code, installs changed dependencies, builds the UI and restarts pid-serve.
set -e
cd "$(dirname "$(readlink -f "$0")")"

# Install dependencies if they're missing, or if they've changed since they were last installed
install_deps() {
    local stamp="$1/node_modules/.installed-lock"
    if ! cmp -s "$1/package-lock.json" "$stamp"; then
        echo "Installing dependencies for $1..."
        (cd "$1" && npm install --no-save --no-audit --no-fund)   # --no-save leaves package-lock.json alone
        cp "$1/package-lock.json" "$stamp"
    fi
}

# In a function so that bash reads it all before git pull, which may change this file
main() {
    git pull --ff-only
    install_deps pid-serve
    install_deps pid-ui
    (cd pid-ui && npm run build)

    if systemctl is-enabled --quiet pid-serve 2>/dev/null; then
        bash pid-serve/install-service.sh   # Also restarts it
    else
        echo "Updated. Restart pid-serve to use the new version."
    fi
}
main
exit
