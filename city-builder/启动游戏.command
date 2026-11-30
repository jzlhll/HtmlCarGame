#!/bin/bash

root="$(cd -- "$(dirname -- "$0")/.." && pwd -P)" || exit 1

if ! command -v python3 >/dev/null 2>&1; then
  printf '%s\n' 'Python 3 is required to start Coastal Town.' >&2
  if [ -t 0 ]; then read -r -p 'Press Enter to close.'; fi
  exit 1
fi

python3 - "$root" <<'PY'
import errno
from functools import partial
from http.client import HTTPConnection, HTTPException
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import subprocess
import sys


root = Path(sys.argv[1])
host = "127.0.0.1"
port = 5182
url = f"http://{host}:{port}/city-builder/"


def serves_this_game():
    # 核对入口及主模块，避免打开占用同一端口的其他站点。
    for name in ("index.html", "src/main.js"):
        expected = (root / "city-builder" / name).read_bytes()
        connection = HTTPConnection(host, port, timeout=1)
        try:
            connection.request("GET", f"/city-builder/{name}")
            response = connection.getresponse()
            if response.status != 200 or response.read(len(expected) + 1) != expected:
                return False
        except (OSError, HTTPException):
            return False
        finally:
            connection.close()
    return True


def open_game():
    try:
        subprocess.run(["open", url], check=True)
    except (OSError, subprocess.CalledProcessError):
        print(f"Could not open the browser. Open {url} to play.", file=sys.stderr, flush=True)
        return False
    return True


if serves_this_game():
    raise SystemExit(0 if open_game() else 1)

handler = partial(SimpleHTTPRequestHandler, directory=str(root))
try:
    server = ThreadingHTTPServer((host, port), handler)
except OSError as error:
    if error.errno != errno.EADDRINUSE:
        raise SystemExit(f"Could not start the game server: {error}") from None
    if serves_this_game():
        raise SystemExit(0 if open_game() else 1)
    raise SystemExit(f"Port {port} is already in use by another service.") from None

with server:
    print(f"Serving Coastal Town at {url}", flush=True)
    open_game()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
PY
status=$?

if [ "$status" -ne 0 ] && [ -t 0 ]; then read -r -p 'Press Enter to close.'; fi
exit "$status"
