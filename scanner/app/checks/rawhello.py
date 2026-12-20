"""Raw ClientHello probes for weak ciphers and SSL 3.0.

Why not openssl s_client: the OpenSSL we ship (Debian 3.5) is built without RC4,
3DES, single DES and export ciphers, and without SSL 3.0. It can't offer them, so
it can never tell us whether a server still accepts them. These are exactly the
classic weaknesses people ask about (RC4, SWEET32, FREAK, POODLE).

So we write the first message of a TLS handshake ourselves, offering only the
weak cipher suites, and read the server's reply. The ServerHello names the suite
the server picked, which answers the question without finishing the handshake.
That's one ordinary client message per probe: the same thing any old browser
sends, and how tools like testssl.sh do it. We never send anything after it.
"""

from __future__ import annotations

import os
import socket
import struct
from dataclasses import dataclass
from typing import Literal

TLS12 = 0x0303
TLS10 = 0x0301
SSL3 = 0x0300

# IANA cipher suite IDs. Names follow the IANA registry.
WEAK_SUITES: dict[str, dict[int, str]] = {
    "rc4": {
        0x0005: "TLS_RSA_WITH_RC4_128_SHA",
        0x0004: "TLS_RSA_WITH_RC4_128_MD5",
        0xC011: "TLS_ECDHE_RSA_WITH_RC4_128_SHA",
        0xC007: "TLS_ECDHE_ECDSA_WITH_RC4_128_SHA",
    },
    "3des": {
        0x000A: "TLS_RSA_WITH_3DES_EDE_CBC_SHA",
        0xC012: "TLS_ECDHE_RSA_WITH_3DES_EDE_CBC_SHA",
        0xC008: "TLS_ECDHE_ECDSA_WITH_3DES_EDE_CBC_SHA",
        0x0016: "TLS_DHE_RSA_WITH_3DES_EDE_CBC_SHA",
    },
    "des": {
        0x0009: "TLS_RSA_WITH_DES_CBC_SHA",
        0x0015: "TLS_DHE_RSA_WITH_DES_CBC_SHA",
    },
    "export": {
        0x0003: "TLS_RSA_EXPORT_WITH_RC4_40_MD5",
        0x0006: "TLS_RSA_EXPORT_WITH_RC2_CBC_40_MD5",
        0x0008: "TLS_RSA_EXPORT_WITH_DES40_CBC_SHA",
        0x0014: "TLS_DHE_RSA_EXPORT_WITH_DES40_CBC_SHA",
        0x0011: "TLS_DHE_DSS_EXPORT_WITH_DES40_CBC_SHA",
    },
    "null": {
        0x0001: "TLS_RSA_WITH_NULL_MD5",
        0x0002: "TLS_RSA_WITH_NULL_SHA",
        0x003B: "TLS_RSA_WITH_NULL_SHA256",
        0xC010: "TLS_ECDHE_RSA_WITH_NULL_SHA",
        0xC006: "TLS_ECDHE_ECDSA_WITH_NULL_SHA",
    },
    "anon": {
        0x0034: "TLS_DH_anon_WITH_AES_128_CBC_SHA",
        0x003A: "TLS_DH_anon_WITH_AES_256_CBC_SHA",
        0xC018: "TLS_ECDH_anon_WITH_AES_128_CBC_SHA",
        0xC019: "TLS_ECDH_anon_WITH_AES_256_CBC_SHA",
        0x001B: "TLS_DH_anon_WITH_3DES_EDE_CBC_SHA",
    },
}

# Offered in the SSL 3.0 probe: what SSL 3.0 servers commonly accept.
SSL3_SUITES: dict[int, str] = {
    0x002F: "TLS_RSA_WITH_AES_128_CBC_SHA",
    0x0035: "TLS_RSA_WITH_AES_256_CBC_SHA",
    0x000A: "TLS_RSA_WITH_3DES_EDE_CBC_SHA",
    0x0005: "TLS_RSA_WITH_RC4_128_SHA",
    0x0004: "TLS_RSA_WITH_RC4_128_MD5",
    0x0009: "TLS_RSA_WITH_DES_CBC_SHA",
}

_RENEGOTIATION_SCSV = 0x00FF  # signalling value, never selected by a server
_MAX_REPLY_BYTES = 16 * 1024

Outcome = Literal["accepted", "rejected", "connection_failed", "unexpected"]


@dataclass(frozen=True)
class HelloReply:
    outcome: Outcome
    version: int | None = None
    cipher: int | None = None
    detail: str = ""


def _ext(ext_type: int, body: bytes) -> bytes:
    return struct.pack("!HH", ext_type, len(body)) + body


def build_client_hello(hostname: str, version: int, suites: list[int]) -> bytes:
    """A complete TLS record holding one ClientHello. No extensions for SSL 3.0,
    which predates them."""
    cipher_bytes = b"".join(struct.pack("!H", s) for s in [*suites, _RENEGOTIATION_SCSV])
    body = (
        struct.pack("!H", version)
        + os.urandom(32)
        + b"\x00"  # empty session id
        + struct.pack("!H", len(cipher_bytes))
        + cipher_bytes
        + b"\x01\x00"  # compression: null only
    )
    if version != SSL3:
        name = hostname.encode("ascii")
        sni = struct.pack("!HBH", len(name) + 3, 0, len(name)) + name
        groups = struct.pack("!H", 6) + struct.pack("!HHH", 0x001D, 0x0017, 0x0018)
        sigalgs_list = [0x0401, 0x0403, 0x0501, 0x0503, 0x0804, 0x0201, 0x0203]
        sigalgs = struct.pack("!H", 2 * len(sigalgs_list)) + b"".join(
            struct.pack("!H", a) for a in sigalgs_list
        )
        extensions = (
            _ext(0x0000, sni)  # server_name
            + _ext(0x000A, groups)  # supported_groups
            + _ext(0x000B, b"\x01\x00")  # ec_point_formats: uncompressed
            + _ext(0x000D, sigalgs)  # signature_algorithms
        )
        body += struct.pack("!H", len(extensions)) + extensions
    handshake = b"\x01" + len(body).to_bytes(3, "big") + body
    # Record-layer version: TLS 1.0 is the conventional, most compatible choice.
    record_version = SSL3 if version == SSL3 else TLS10
    return struct.pack("!BHH", 0x16, record_version, len(handshake)) + handshake


def parse_reply(data: bytes) -> HelloReply:
    """Read the server's first record: a ServerHello (accepted) or an alert (rejected)."""
    if not data:
        # Many servers just close the connection when they share no cipher.
        return HelloReply("rejected", detail="connection closed without a reply")
    if len(data) < 5:
        return HelloReply("unexpected", detail=f"short reply ({len(data)} bytes)")
    rtype, rversion, rlen = struct.unpack("!BHH", data[:5])
    payload = data[5 : 5 + rlen]
    if rtype == 0x15:  # alert
        desc = payload[1] if len(payload) >= 2 else None
        return HelloReply("rejected", version=rversion, detail=f"alert {desc}")
    if rtype != 0x16 or len(payload) < 4 or payload[0] != 0x02:
        return HelloReply("unexpected", detail=f"record type {rtype:#04x}")
    hs = payload[4:]
    # server_version(2) + random(32) + session_id length(1) + session_id + cipher(2)
    if len(hs) < 35:
        return HelloReply("unexpected", detail="truncated ServerHello")
    server_version = struct.unpack("!H", hs[:2])[0]
    sid_len = hs[34]
    off = 35 + sid_len
    if len(hs) < off + 2:
        return HelloReply("unexpected", detail="truncated ServerHello")
    cipher = struct.unpack("!H", hs[off : off + 2])[0]
    return HelloReply(
        "accepted",
        version=server_version,
        cipher=cipher,
        detail=f"ServerHello version {server_version:#06x} cipher {cipher:#06x}",
    )


def _recv_first_record(sock: socket.socket) -> bytes:
    data = b""
    while len(data) < _MAX_REPLY_BYTES:
        need = 5 if len(data) < 5 else 5 + struct.unpack("!H", data[3:5])[0]
        if len(data) >= need:
            break
        try:
            chunk = sock.recv(4096)
        except ConnectionResetError:
            break
        if not chunk:
            break
        data += chunk
    return data


def send_hello(
    ip: str, port: int, hostname: str, version: int, suites: list[int], timeout_s: float
) -> HelloReply:
    """Connect to the already-validated IP, send one ClientHello, read one record."""
    try:
        with socket.create_connection((ip, port), timeout=timeout_s) as sock:
            sock.sendall(build_client_hello(hostname, version, suites))
            data = _recv_first_record(sock)
    except (TimeoutError, OSError) as exc:
        return HelloReply("connection_failed", detail=f"{type(exc).__name__}: {exc}"[:200])
    return parse_reply(data)
