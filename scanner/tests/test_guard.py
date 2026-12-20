import ipaddress

import pytest

from app.net.guard import (
    BlockedTargetError,
    ResolutionError,
    TargetError,
    is_public_ip,
    normalize_hostname,
    resolve_target,
    validate_port,
)


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Example.COM", "example.com"),
        ("example.com.", "example.com"),
        ("  www.example.com  ", "www.example.com"),
        ("https://Example.com/some/path?q=1", "example.com"),
        ("example.com/path", "example.com"),
        ("bücher.de", "xn--bcher-kva.de"),
    ],
)
def test_normalize_accepts(raw: str, expected: str) -> None:
    assert normalize_hostname(raw) == expected


@pytest.mark.parametrize(
    "raw",
    [
        "",
        "   ",
        "localhost",
        "printer.local",
        "db.internal",
        "nas.home.arpa",
        "127.0.0.1",
        "10.0.0.1",
        "::1",
        "[::1]",
        "example.com:8443",
        "user@example.com",
        "http://user:pw@example.com",
        "nodot",
        "-bad.example.com",
        "bad-.example.com",
        "exa mple.com",
        "example.123",
        "a" * 64 + ".com",
        ("a." * 130) + "com",
    ],
)
def test_normalize_rejects(raw: str) -> None:
    with pytest.raises(TargetError):
        normalize_hostname(raw)


@pytest.mark.parametrize("port", [0, -1, 65536, True])
def test_bad_ports(port: int) -> None:
    with pytest.raises(TargetError):
        validate_port(port)


@pytest.mark.parametrize(
    "ip",
    [
        "10.1.2.3",
        "172.16.0.1",
        "172.31.255.255",
        "192.168.1.1",
        "127.0.0.1",
        "0.0.0.0",
        "169.254.169.254",  # AWS/GCP/Azure metadata
        "100.100.100.200",  # Alibaba metadata (CGNAT range)
        "100.64.0.1",
        "192.0.0.1",
        "198.18.0.1",
        "224.0.0.1",
        "255.255.255.255",
        "::1",
        "::",
        "fc00::1",
        "fd00:ec2::254",  # AWS IPv6 metadata
        "fe80::1",
        "ff02::1",
        "::ffff:127.0.0.1",
        "::ffff:10.0.0.1",
        "2002:0a00:0001::1",  # 6to4 wrapping 10.0.0.1
        "64:ff9b::a00:1",
        "2001:db8::1",
    ],
)
def test_non_public_ips_blocked(ip: str) -> None:
    assert not is_public_ip(ipaddress.ip_address(ip))


@pytest.mark.parametrize("ip", ["1.1.1.1", "8.8.8.8", "104.16.132.229", "2606:4700::6810:84e5"])
def test_public_ips_allowed(ip: str) -> None:
    assert is_public_ip(ipaddress.ip_address(ip))


class FakeResolver:
    def __init__(self, ips: list[str], cnames: list[str] | None = None) -> None:
        self.ips = [ipaddress.ip_address(i) for i in ips]
        self.cnames = cnames or []

    def resolve(self, hostname: str):  # type: ignore[no-untyped-def]
        return self.ips, self.cnames


def test_resolve_blocks_private_answer() -> None:
    with pytest.raises(BlockedTargetError):
        resolve_target("rebind.example.com", 443, FakeResolver(["10.0.0.5"]))  # type: ignore[arg-type]


def test_resolve_blocks_if_any_answer_private() -> None:
    # A public name that ALSO points somewhere private is refused outright.
    with pytest.raises(BlockedTargetError):
        resolve_target("mixed.example.com", 443, FakeResolver(["1.1.1.1", "169.254.169.254"]))  # type: ignore[arg-type]


def test_resolve_no_records() -> None:
    with pytest.raises(ResolutionError):
        resolve_target("empty.example.com", 443, FakeResolver([]))  # type: ignore[arg-type]


def test_resolve_prefers_ipv4_and_pins_it() -> None:
    t = resolve_target(
        "ok.example.com",
        443,
        FakeResolver(["2606:4700::1", "1.1.1.1"], ["ok.cdn.cloudflare.net"]),  # type: ignore[arg-type]
    )
    assert str(t.connect_ip) == "1.1.1.1"
    assert t.cname_chain == ("ok.cdn.cloudflare.net",)
