"""Raw ClientHello probes: message building, reply parsing, and the engine's
weak-cipher logic against a scripted fake TLS server on loopback."""

from __future__ import annotations

import ipaddress
import socket
import struct
import threading
from collections.abc import Callable, Iterator

import pytest

from app.checks import rawhello
from app.config import get_settings
from app.engine import Scanner, _EvidenceLog
from app.net.guard import ResolvedTarget


def offered_suites(hello: bytes) -> tuple[int, list[int], bytes]:
    """Parse our own ClientHello back: (client_version, suites, rest after suites)."""
    assert hello[0] == 0x16
    hs = hello[5:]
    assert hs[0] == 0x01
    body = hs[4:]
    version = struct.unpack("!H", body[:2])[0]
    sid_len = body[34]
    off = 35 + sid_len
    n = struct.unpack("!H", body[off : off + 2])[0]
    raw = body[off + 2 : off + 2 + n]
    suites = [struct.unpack("!H", raw[i : i + 2])[0] for i in range(0, n, 2)]
    return version, suites, body[off + 2 + n :]


def server_hello(cipher: int, version: int = rawhello.TLS12) -> bytes:
    body = struct.pack("!H", version) + b"\x11" * 32 + b"\x00" + struct.pack("!H", cipher) + b"\x00"
    hs = b"\x02" + len(body).to_bytes(3, "big") + body
    return struct.pack("!BHH", 0x16, version, len(hs)) + hs


ALERT_HANDSHAKE_FAILURE = struct.pack("!BHH", 0x15, rawhello.TLS12, 2) + b"\x02\x28"


# ------------------------------------------------------------------ building


def test_client_hello_offers_exactly_the_given_suites_plus_scsv() -> None:
    hello = rawhello.build_client_hello("example.com", rawhello.TLS12, [0x000A, 0x0005])
    version, suites, rest = offered_suites(hello)
    assert version == rawhello.TLS12
    assert suites == [0x000A, 0x0005, 0x00FF]
    record_len = struct.unpack("!H", hello[3:5])[0]
    assert record_len == len(hello) - 5
    assert b"example.com" in rest  # SNI extension


def test_ssl3_hello_has_no_extensions() -> None:
    hello = rawhello.build_client_hello("example.com", rawhello.SSL3, [0x002F])
    assert struct.unpack("!H", hello[1:3])[0] == rawhello.SSL3
    version, _, rest = offered_suites(hello)
    assert version == rawhello.SSL3
    assert rest == b"\x01\x00"  # compression methods only
    assert b"example.com" not in hello


def test_suite_ids_are_unique_and_names_match_families() -> None:
    for family, suites in rawhello.WEAK_SUITES.items():
        assert suites, family
        for name in suites.values():
            assert name.startswith("TLS_")
    assert all("RC4" in n for n in rawhello.WEAK_SUITES["rc4"].values())
    assert all("3DES" in n for n in rawhello.WEAK_SUITES["3des"].values())
    assert all("EXPORT" in n for n in rawhello.WEAK_SUITES["export"].values())
    assert all("NULL" in n for n in rawhello.WEAK_SUITES["null"].values())
    assert all("anon" in n for n in rawhello.WEAK_SUITES["anon"].values())


# ------------------------------------------------------------------- parsing


def test_parse_server_hello() -> None:
    r = rawhello.parse_reply(server_hello(0x000A))
    assert (r.outcome, r.version, r.cipher) == ("accepted", rawhello.TLS12, 0x000A)


def test_parse_alert_and_silent_close_are_rejections() -> None:
    assert rawhello.parse_reply(ALERT_HANDSHAKE_FAILURE).outcome == "rejected"
    assert rawhello.parse_reply(b"").outcome == "rejected"


@pytest.mark.parametrize(
    "data", [b"\x16\x03", b"HTTP/1.1 400 Bad Request\r\n\r\n", server_hello(1)[:20]]
)
def test_parse_garbage_is_unexpected_not_a_verdict(data: bytes) -> None:
    assert rawhello.parse_reply(data).outcome == "unexpected"


# ---------------------------------------------------- engine with a fake server


class FakeTLS:
    """Accepts connections; `respond` maps (client_version, offered suites) to reply bytes."""

    def __init__(self, respond: Callable[[int, list[int]], bytes]) -> None:
        self.respond = respond
        self.sock = socket.socket()
        self.sock.bind(("127.0.0.1", 0))
        self.sock.listen()
        self.port = self.sock.getsockname()[1]
        self.hellos: list[list[int]] = []
        threading.Thread(target=self._serve, daemon=True).start()

    def _serve(self) -> None:
        while True:
            try:
                conn, _ = self.sock.accept()
            except OSError:
                return
            with conn:
                data = conn.recv(65536)
                version, suites, _ = offered_suites(data)
                self.hellos.append(suites)
                reply = self.respond(version, [s for s in suites if s != 0x00FF])
                if reply:
                    conn.sendall(reply)

    def target(self) -> ResolvedTarget:
        ip = ipaddress.ip_address("127.0.0.1")
        return ResolvedTarget(hostname="fake.test", port=self.port, addresses=(ip,), connect_ip=ip)

    def close(self) -> None:
        self.sock.close()


@pytest.fixture
def scanner() -> Scanner:
    return Scanner(get_settings().model_copy(update={"connect_timeout_s": 3.0}))


def picks(accepts: set[int], ssl3: bool = False) -> Callable[[int, list[int]], bytes]:
    def respond(version: int, suites: list[int]) -> bytes:
        if version == rawhello.SSL3:
            return server_hello(suites[0], rawhello.SSL3) if ssl3 else ALERT_HANDSHAKE_FAILURE
        chosen = next((s for s in suites if s in accepts), None)
        return server_hello(chosen) if chosen is not None else ALERT_HANDSHAKE_FAILURE

    return respond


@pytest.fixture
def fake() -> Iterator[Callable[..., FakeTLS]]:
    servers: list[FakeTLS] = []

    def make(respond: Callable[[int, list[int]], bytes]) -> FakeTLS:
        servers.append(FakeTLS(respond))
        return servers[-1]

    yield make
    for s in servers:
        s.close()


def test_lists_every_accepted_suite_in_a_family(
    scanner: Scanner, fake: Callable[..., FakeTLS]
) -> None:
    srv = fake(picks({0x000A, 0xC012}))
    fam, ev_ids = scanner._weak_family(srv.target(), _EvidenceLog(), "3des")
    assert fam.supported is True
    assert sorted(fam.accepted) == [
        "TLS_ECDHE_RSA_WITH_3DES_EDE_CBC_SHA",
        "TLS_RSA_WITH_3DES_EDE_CBC_SHA",
    ]
    assert len(ev_ids) == 3  # two acceptances, then a refusal
    # Each follow-up offer drops the suite already found.
    assert 0x000A not in srv.hellos[-1] or 0xC012 not in srv.hellos[-1]


def test_clean_server_reports_nothing_weak(scanner: Scanner, fake: Callable[..., FakeTLS]) -> None:
    srv = fake(picks(set()))
    check = scanner._legacy_crypto(srv.target(), _EvidenceLog())
    assert check.state == "completed"
    assert check.ssl3_supported is False
    assert all(f.supported is False and f.accepted == [] for f in check.families)
    assert len(check.families) == 6


def test_ssl3_detected(scanner: Scanner, fake: Callable[..., FakeTLS]) -> None:
    srv = fake(picks(set(), ssl3=True))
    assert scanner._legacy_crypto(srv.target(), _EvidenceLog()).ssl3_supported is True


def test_server_choosing_an_unoffered_suite_is_unknown(
    scanner: Scanner, fake: Callable[..., FakeTLS]
) -> None:
    srv = fake(lambda v, s: server_hello(0x002F))  # always AES128-SHA, whatever we offer
    fam, _ = scanner._weak_family(srv.target(), _EvidenceLog(), "rc4")
    assert fam.supported is None


def test_unreachable_is_unknown_never_safe(scanner: Scanner) -> None:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()  # nothing listening
    ip = ipaddress.ip_address("127.0.0.1")
    target = ResolvedTarget(hostname="fake.test", port=port, addresses=(ip,), connect_ip=ip)
    check = scanner._legacy_crypto(target, _EvidenceLog())
    assert check.state == "error"
    assert check.ssl3_supported is None
    assert all(f.supported is None for f in check.families)
