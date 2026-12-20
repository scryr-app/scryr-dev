"""Exercise file transfer and networking in a disposable Linux guest."""

import errno
import socket
import sys
import time
from pathlib import Path


def main() -> int:
    if sys.argv[1:] == ["--cancel"]:
        print("Cancellation worker ready", flush=True)
        time.sleep(30)
        return 0

    with (
        socket.create_server(("127.0.0.1", 0)) as server,
        socket.create_connection(server.getsockname(), timeout=2) as client,
    ):
        server.settimeout(2)
        with server.accept()[0] as peer:
            peer.settimeout(2)
            client.sendall(b"ok")
            if peer.recv(2) != b"ok":
                raise RuntimeError("Loopback round trip failed")

    interfaces = {name for _, name in socket.if_nameindex()}
    # BoxLite supplies a dummy interface with no external connectivity.
    if "lo" not in interfaces or interfaces - {"lo", "dummy0"}:
        raise RuntimeError(f"Unexpected network interfaces: {interfaces}")
    try:
        with socket.create_connection(("192.0.2.1", 80), timeout=2):
            raise RuntimeError("Guest has a route outside loopback")
    except OSError as exc:
        if exc.errno != errno.ENETUNREACH:
            raise

    payload = Path("/workspace/worker-input").read_bytes()
    Path("/workspace/worker-output").write_bytes(payload.upper())
    print(f"Guest interfaces: {', '.join(sorted(interfaces))}")
    print("Verified loopback and unreachable non-loopback route")
    print("worker stderr", file=sys.stderr)
    return 23


if __name__ == "__main__":
    sys.exit(main())
