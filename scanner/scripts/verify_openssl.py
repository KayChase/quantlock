"""Build-time gate: fail the Docker build unless OpenSSL >= 3.5 can actually
complete an X25519MLKEM768 handshake. Run with `python -I` from /app."""

import sys

sys.path.insert(0, "/app")

from app.config import MIN_OPENSSL
from app.openssl import get_info, handshake_self_test

info = get_info("openssl")
print(f"[verify] {info.version_string}")
if not info.meets_minimum:
    sys.exit(f"[verify] FAIL: need OpenSSL >= {'.'.join(map(str, MIN_OPENSSL))}")
if not handshake_self_test("openssl", "X25519MLKEM768"):
    sys.exit("[verify] FAIL: X25519MLKEM768 loopback handshake did not negotiate")
print("[verify] OK: X25519MLKEM768 handshake succeeded")
