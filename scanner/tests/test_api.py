import ipaddress

import pytest
from fastapi.testclient import TestClient

from app.api import app

TOKEN = "t" * 48
AUTH = {"Authorization": f"Bearer {TOKEN}"}


def test_livez_is_public() -> None:
    with TestClient(app) as c:
        assert c.get("/livez").json() == {"status": "ok"}


def test_health_requires_token() -> None:
    with TestClient(app) as c:
        assert c.get("/health").status_code == 401
        assert c.get("/health", headers={"Authorization": "Bearer wrong"}).status_code == 401


def test_health_reports_openssl_and_pq() -> None:
    with TestClient(app) as c:
        r = c.get("/health", headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["openssl_version"].startswith("OpenSSL 3.")
    assert body["openssl_meets_minimum"] is True
    assert "X25519MLKEM768" in body["pq_groups_available"]
    assert body["status"] == "ok"


def test_api_docs_disabled() -> None:
    with TestClient(app) as c:
        assert c.get("/docs").status_code == 404
        assert c.get("/openapi.json").status_code == 404


def test_scan_requires_token() -> None:
    with TestClient(app) as c:
        assert c.post("/scan", json={"hostname": "example.com"}).status_code == 401


@pytest.mark.parametrize("bad", ["localhost", "10.0.0.1", "not a host", "example.com:8443"])
def test_scan_rejects_invalid_targets(bad: str) -> None:
    with TestClient(app) as c:
        r = c.post("/scan", json={"hostname": bad}, headers=AUTH)
    assert r.status_code == 422


@pytest.mark.parametrize("port", [0, 70000])
def test_scan_rejects_bad_port(port: int) -> None:
    with TestClient(app) as c:
        assert (
            c.post(
                "/scan", json={"hostname": "example.com", "port": port}, headers=AUTH
            ).status_code
            == 422
        )


class _PrivateResolver:
    def resolve(self, hostname: str):  # type: ignore[no-untyped-def]
        return [ipaddress.ip_address("169.254.169.254")], []


def test_scan_refuses_names_resolving_to_private_ips() -> None:
    """SSRF: a public-looking name pointed at cloud metadata is never contacted."""
    with TestClient(app) as c:
        app.state.scanner.resolver = _PrivateResolver()
        r = c.post("/scan", json={"hostname": "metadata.attacker.example.org"}, headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "blocked"
    assert body["evidence"] == []  # proves no connection was attempted
    assert body["posture"] == "not_checked"
