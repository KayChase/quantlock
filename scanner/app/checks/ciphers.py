"""Classify TLS 1.2 cipher suites (OpenSSL names)."""

from __future__ import annotations

from typing import Literal

Weakness = Literal["insecure", "no_forward_secrecy", "cbc_mode"]

_INSECURE_MARKERS = ("RC4", "DES", "NULL", "EXP", "ADH", "AECDH", "MD5", "anon", "IDEA", "SEED")


def classify(name: str) -> list[Weakness]:
    w: list[Weakness] = []
    upper = name.upper()
    if any(m.upper() in upper for m in _INSECURE_MARKERS):
        w.append("insecure")
    # Forward secrecy needs an ephemeral (EC)DHE key exchange.
    if not (upper.startswith(("ECDHE-", "DHE-", "EDH-", "TLS_"))):
        w.append("no_forward_secrecy")
    if "GCM" not in upper and "CHACHA20" not in upper and "CCM" not in upper:
        w.append("cbc_mode")
    return w


# Suites named only by cipher (e.g. "AES128-SHA") use static RSA key exchange.
_STATIC_RSA_PREFIXES = frozenset(
    {
        "AES128",
        "AES256",
        "CAMELLIA128",
        "CAMELLIA256",
        "DES",
        "RC4",
        "ARIA128",
        "ARIA256",
        "SEED",
        "IDEA",
        "NULL",
    }
)


def families(names: list[str]) -> dict[str, list[str]]:
    """Group suites by key exchange + authentication so each group can be
    enumerated in parallel. Order within a family is preserved."""
    out: dict[str, list[str]] = {}
    for n in names:
        if n.startswith("ECDHE-ECDSA-"):
            key = "ecdhe_ecdsa"
        elif n.startswith("ECDHE-"):
            key = "ecdhe_rsa"
        elif n.startswith(("DHE-", "EDH-")):
            key = "dhe"
        elif n.split("-")[0] in _STATIC_RSA_PREFIXES:
            key = "static_rsa"
        else:
            key = "other"
        out.setdefault(key, []).append(n)
    return out
