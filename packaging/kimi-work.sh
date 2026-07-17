#!/bin/sh
# Kimi Work launcher — uses the system Electron runtime (Arch `electron` package).
# VS Code terminals export ELECTRON_RUN_AS_NODE=1, which turns Electron into
# plain Node and silently breaks every Electron app launched from them.
unset ELECTRON_RUN_AS_NODE
exec /usr/bin/electron /usr/lib/kimi-work/ "$@"
