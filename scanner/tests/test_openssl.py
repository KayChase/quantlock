from app.config import MIN_OPENSSL
from app.openssl import get_info, handshake_self_test


def test_openssl_meets_minimum(openssl_bin: str) -> None:
    info = get_info(openssl_bin)
    assert info.meets_minimum, (
        f"{info.version_string} is older than {MIN_OPENSSL}; PQ hybrid groups need 3.5+"
    )


def test_pq_hybrid_handshake_negotiates(openssl_bin: str) -> None:
    # Proves the feature end to end, not just that the version string is new enough.
    assert handshake_self_test(openssl_bin, "X25519MLKEM768")


def test_self_test_rejects_unknown_group(openssl_bin: str) -> None:
    # Guards against a self-test that passes no matter what.
    assert not handshake_self_test(openssl_bin, "NotARealGroup123")
