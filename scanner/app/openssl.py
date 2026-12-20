"""Facts about the OpenSSL build the scanner runs on.

Results depend on which OpenSSL we use, so we record its version with every
result and prove PQ support with a real handshake rather than trusting a
version string or a `list` command.
"""

from __future__ import annotations

import re
import socket
import subprocess
import tempfile
import time
from dataclasses import dataclass
from pathlib import Path

from app.config import MIN_OPENSSL, PQ_HYBRID_GROUPS

_VERSION_RE = re.compile(r"OpenSSL (\d+)\.(\d+)\.(\d+)")
_GROUP_RE = re.compile(r"Negotiated TLS1\.3 group: (\S+)")


@dataclass(frozen=True)
class OpenSSLInfo:
    version_string: str
    version: tuple[int, int, int]

    @property
    def meets_minimum(self) -> bool:
        return self.version >= MIN_OPENSSL


def get_info(openssl_bin: str) -> OpenSSLInfo:
    out = subprocess.run(
        [openssl_bin, "version"], capture_output=True, text=True, check=True, timeout=10
    ).stdout.strip()
    m = _VERSION_RE.search(out)
    if not m:
        raise RuntimeError(f"Not an OpenSSL binary (LibreSSL?): {out!r}")
    major, minor, patch = (int(x) for x in m.groups())
    return OpenSSLInfo(version_string=out, version=(major, minor, patch))


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _wait_listening(port: int, deadline: float) -> None:
    while time.monotonic() < deadline:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.2):
                return
        except OSError:
            time.sleep(0.05)
    raise TimeoutError("s_server did not start")


def handshake_self_test(openssl_bin: str, group: str, timeout_s: float = 10.0) -> bool:
    """Run s_server and s_client on loopback, offering ONLY `group`.

    Returns True only if the client reports that exact group was negotiated.
    """
    with tempfile.TemporaryDirectory() as tmp:
        key, cert = Path(tmp, "k.pem"), Path(tmp, "c.pem")
        subprocess.run(
            [
                openssl_bin,
                "req",
                "-x509",
                "-newkey",
                "ec",
                "-pkeyopt",
                "ec_paramgen_curve:P-256",
                "-nodes",
                "-keyout",
                str(key),
                "-out",
                str(cert),
                "-days",
                "1",
                "-subj",
                "/CN=selftest",
            ],
            capture_output=True,
            check=True,
            timeout=timeout_s,
        )
        port = _free_port()
        server = subprocess.Popen(
            [
                openssl_bin,
                "s_server",
                "-accept",
                f"127.0.0.1:{port}",
                "-cert",
                str(cert),
                "-key",
                str(key),
                "-groups",
                group,
                "-naccept",
                "2",
                "-quiet",
            ],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        try:
            # The readiness probe consumes one accept; the real handshake uses the other.
            _wait_listening(port, time.monotonic() + timeout_s)
            client = subprocess.run(
                [
                    openssl_bin,
                    "s_client",
                    "-connect",
                    f"127.0.0.1:{port}",
                    "-groups",
                    group,
                    "-tls1_3",
                ],
                input="",
                capture_output=True,
                text=True,
                timeout=timeout_s,
            )
            m = _GROUP_RE.search(client.stdout)
            return bool(m and m.group(1) == group)
        except (subprocess.TimeoutExpired, TimeoutError):
            return False
        finally:
            server.kill()
            server.wait()


def available_pq_groups(openssl_bin: str) -> list[str]:
    return [g for g in PQ_HYBRID_GROUPS if handshake_self_test(openssl_bin, g)]
