from bench.pqc import parse_s_client, parse_s_time, parse_speed

KEM = """+DTP:ML-KEM-768:keygen:1
+R15:37876:ML-KEM-768:1.00
+DTP:ML-KEM-768:encaps:1
+R16:57024:ML-KEM-768:0.99
+DTP:ML-KEM-768:decaps:1
+R17:37180:ML-KEM-768:1.00
+F9:13:37876.000000:57600.000000:37180.000000
"""
RSA = """+DTP:2048:private:rsa sign:1
+R1:2342:2048:1.00
+DTP:2048:public:rsa verify:1
+R2:91102:2048:1.00
+DTP:2048:public:rsa encrypt:1
+R3:87602:2048:0.99
+DTP:rsa2048:keygen:1
+R15:34:rsa2048:1.02
+DTP:rsa2048:encaps:1
+R16:82419:rsa2048:0.99
+DTP:rsa2048:signs:1
+R19:2341:rsa2048:1.00
"""
ECDH = "+DTP:256::ecdh:1\n+R9:31573:256:1.00\n"


def test_parse_speed_kem() -> None:
    assert parse_speed(KEM, "key_exchange") == [
        ("keygen", 37876.0),
        ("encaps", 57600.0),
        ("decaps", 37180.0),
    ]


def test_parse_speed_rsa_keeps_signature_ops_once() -> None:
    assert parse_speed(RSA, "signature") == [
        ("sign", 2342.0),
        ("verify", 91102.0),
        ("keygen", 33.3),
    ]


def test_parse_speed_ecdh_is_a_derive() -> None:
    assert parse_speed(ECDH, "key_exchange") == [("derive", 31573.0)]


def test_parse_handshake_outputs() -> None:
    out = (
        "Peer signature type: mldsa65\nNegotiated TLS1.3 group: X25519MLKEM768\n"
        "SSL handshake has read 10207 bytes and written 1555 bytes\n"
    )
    assert parse_s_client(out) == {
        "read": 10207,
        "written": 1555,
        "group": "X25519MLKEM768",
        "sig": "mldsa65",
    }
    assert (
        parse_s_client(
            "Server Temp Key: X25519, 253 bits\nSSL handshake has read 754 bytes and written 379 bytes"
        )["group"]
        == "X25519"
    )
    assert (
        parse_s_time("5777 connections in 1.08s; 5349.07 connections/user sec, bytes read 0\n")
        == 5777
    )
    assert parse_s_time("nothing") is None
