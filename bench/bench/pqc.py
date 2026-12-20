"""Post-quantum crypto benchmarks, all local to the bench engine container.

1. Primitives: `openssl speed` for classical and post-quantum key exchange and
   signature algorithms (operations per second, one CPU core).
2. TLS 1.3 handshakes: an `openssl s_server` on 127.0.0.1 inside this container,
   measured with `openssl s_time` (new full handshakes, back to back) for each
   key-exchange group and certificate type. The client's group is forced through a
   per-run OpenSSL config file, because s_time has no -groups option. One extra
   `s_client` handshake records bytes on the wire and what was actually negotiated.

No network traffic leaves the container.
"""

from __future__ import annotations

import asyncio
import contextlib
import re
import socket
import tempfile
import time
from pathlib import Path

from bench.models import Finding, Handshake, PqcRun, Primitive

KEY_EXCHANGE = [
    ("X25519", "X25519", "classical"),
    ("ecdhp256", "ECDH P-256", "classical"),
    ("ML-KEM-512", "ML-KEM-512", "post_quantum"),
    ("ML-KEM-768", "ML-KEM-768", "post_quantum"),
    ("ML-KEM-1024", "ML-KEM-1024", "post_quantum"),
]
SIGNATURES = [
    ("ecdsap256", "ECDSA P-256", "classical"),
    ("ed25519", "Ed25519", "classical"),
    ("rsa2048", "RSA-2048", "classical"),
    ("ML-DSA-44", "ML-DSA-44", "post_quantum"),
    ("ML-DSA-65", "ML-DSA-65", "post_quantum"),
    ("ML-DSA-87", "ML-DSA-87", "post_quantum"),
    ("SLH-DSA-SHA2-128f", "SLH-DSA-SHA2-128f", "post_quantum"),
]
GROUPS = [
    ("X25519", "classical"),
    ("SecP256r1MLKEM768", "hybrid"),
    ("X25519MLKEM768", "hybrid"),
    ("MLKEM768", "post_quantum"),
]
CERTS = [
    ("ECDSA P-256", ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256"]),
    ("ML-DSA-65", ["-newkey", "ML-DSA-65"]),
]

_OPS = {
    "keygen": "keygen",
    "encaps": "encaps",
    "decaps": "decaps",
    "ecdh": "derive",
    "signs": "sign",
    "sign": "sign",
    "verify": "verify",
    "rsa sign": "sign",
    "rsa verify": "verify",
}


def parse_speed(output: str, kind: str) -> list[tuple[str, float]]:
    """Pair each `+DTP:...` line with the following `+R...:count:...:seconds` line.

    Keeps the first measurement of each operation. For RSA, `openssl speed` reports
    both legacy and new-style lines (and KEM-style encaps/decaps); for a signature
    benchmark only keygen/sign/verify are kept.
    """
    out: dict[str, float] = {}
    pending: str | None = None
    allowed = (
        {"keygen", "encaps", "decaps", "derive"}
        if kind == "key_exchange"
        else {"keygen", "sign", "verify"}
    )
    for line in output.splitlines():
        if line.startswith("+DTP:"):
            fields = line.split(":")[1:-1]
            pending = next((_OPS[f] for f in fields if f in _OPS), None)
        elif line.startswith("+R") and pending:
            parts = line.split(":")
            try:
                count, secs = float(parts[1]), float(parts[-1])
            except (ValueError, IndexError):
                pending = None
                continue
            if pending in allowed and pending not in out and secs > 0:
                out[pending] = round(count / secs, 1)
            pending = None
    return list(out.items())


_HS_COUNT = re.compile(r"^(\d+) connections in [\d.]+s", re.M)
_HS_BYTES = re.compile(r"SSL handshake has read (\d+) bytes and written (\d+) bytes")
_HS_GROUP = re.compile(r"Negotiated TLS1\.3 group: (\S+)")
_HS_TEMPKEY = re.compile(r"(?:Server|Peer) Temp Key: ([^,\s]+)")
_HS_SIG = re.compile(r"Peer signature type: (\S+)")


def parse_s_client(out: str) -> dict[str, str | int | None]:
    b = _HS_BYTES.search(out)
    g = _HS_GROUP.search(out) or _HS_TEMPKEY.search(out)
    sig = _HS_SIG.search(out)
    return {
        "read": int(b.group(1)) if b else None,
        "written": int(b.group(2)) if b else None,
        "group": g.group(1) if g else None,
        "sig": sig.group(1) if sig else None,
    }


def parse_s_time(out: str) -> int | None:
    m = _HS_COUNT.search(out)
    return int(m.group(1)) if m else None


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class PqcBench:
    def __init__(self, openssl: str = "openssl") -> None:
        self.openssl = openssl
        self.procs: set[asyncio.subprocess.Process] = set()
        self.cancelled = False

    def kill_all(self) -> None:
        self.cancelled = True
        for p in list(self.procs):
            with contextlib.suppress(ProcessLookupError):
                p.kill()

    async def _run(
        self,
        args: list[str],
        limit_s: float,
        env: dict[str, str] | None = None,
        stdin: bytes | None = None,
    ) -> tuple[int, str]:
        if self.cancelled:
            raise asyncio.CancelledError
        p = await asyncio.create_subprocess_exec(
            self.openssl,
            *args,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
            env=env,
        )
        self.procs.add(p)
        try:
            out, _ = await asyncio.wait_for(p.communicate(stdin or b""), limit_s)
        except TimeoutError:
            p.kill()
            await p.wait()
            raise
        finally:
            self.procs.discard(p)
        return p.returncode or 0, out.decode(errors="replace")

    async def version(self) -> str:
        _, out = await self._run(["version"], 10)
        return out.strip()

    async def primitives(self, seconds: int, sink: list[Primitive]) -> None:
        for kind, table in (("key_exchange", KEY_EXCHANGE), ("signature", SIGNATURES)):
            for alg, label, family in table:
                code, out = await self._run(
                    ["speed", "-seconds", str(seconds), "-mr", alg], seconds * 12 + 30
                )
                for op, rate in parse_speed(out, kind) if code == 0 else []:
                    sink.append(
                        Primitive(
                            algorithm=label,
                            family=family,
                            kind=kind,
                            op=op,
                            ops_per_sec=rate,
                        )
                    )

    async def handshakes(self, seconds: int, sink: list[Handshake]) -> None:
        with tempfile.TemporaryDirectory(prefix="pqc-hs-") as tmp:
            d = Path(tmp)
            for cert_label, keyargs in CERTS:
                stem = cert_label.replace(" ", "_")
                code, _out = await self._run(
                    [
                        "req",
                        "-x509",
                        *keyargs,
                        "-keyout",
                        str(d / f"{stem}.key"),
                        "-out",
                        str(d / f"{stem}.crt"),
                        "-days",
                        "1",
                        "-nodes",
                        "-subj",
                        "/CN=localhost",
                    ],
                    60,
                )
                for group, kind in GROUPS:
                    label = f"{group} + {cert_label}"
                    if code != 0:
                        sink.append(
                            Handshake(
                                label=label,
                                group=group,
                                group_kind=kind,
                                cert=cert_label,
                                available=False,
                                error=f"Couldn't create a {cert_label} certificate.",
                            )
                        )
                        continue
                    sink.append(await self._one(d, stem, cert_label, group, kind, seconds))

    async def _one(
        self, d: Path, stem: str, cert_label: str, group: str, kind: str, seconds: int
    ) -> Handshake:
        base = {
            "label": f"{group} + {cert_label}",
            "group": group,
            "group_kind": kind,
            "cert": cert_label,
        }
        port = _free_port()
        conf = d / f"client-{group}.cnf"
        conf.write_text(
            "openssl_conf = c\n[c]\nssl_conf = s\n[s]\nsystem_default = d\n[d]\n"
            f"Groups = {group}\nMinProtocol = TLSv1.3\n"
        )
        env = {"OPENSSL_CONF": str(conf), "PATH": "/usr/bin:/bin"}
        server = await asyncio.create_subprocess_exec(
            self.openssl,
            "s_server",
            "-accept",
            f"127.0.0.1:{port}",
            "-cert",
            str(d / f"{stem}.crt"),
            "-key",
            str(d / f"{stem}.key"),
            "-groups",
            group,
            "-tls1_3",
            "-www",
            "-quiet",
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL,
        )
        self.procs.add(server)
        try:
            for _ in range(50):  # wait for the listener
                try:
                    _, w = await asyncio.open_connection("127.0.0.1", port)
                    w.close()
                    break
                except OSError:
                    await asyncio.sleep(0.1)
            _, info_out = await self._run(
                ["s_client", "-connect", f"127.0.0.1:{port}", "-servername", "localhost"],
                20,
                env=env,
                stdin=b"Q\n",
            )
            info = parse_s_client(info_out)
            if info["read"] is None:
                return Handshake(
                    **base,
                    available=False,
                    error="The handshake didn't complete with this configuration.",
                )
            start = time.monotonic()
            _, st_out = await self._run(
                ["s_time", "-connect", f"127.0.0.1:{port}", "-new", "-time", str(seconds)],
                seconds + 30,
                env=env,
            )
            wall = time.monotonic() - start
            count = parse_s_time(st_out)
            if not count:
                return Handshake(**base, available=False, error="s_time completed no handshakes.")
            return Handshake(
                **base,
                available=True,
                handshakes_per_sec=round(count / wall, 1),
                mean_ms=round(wall / count * 1000, 3),
                client_hello_bytes=info["written"],
                server_bytes=info["read"],
                negotiated_group=info["group"],
                signature_type=info["sig"],
            )
        finally:
            with contextlib.suppress(ProcessLookupError):
                server.kill()
            await server.wait()
            self.procs.discard(server)


def _rate(prims: list[Primitive], alg: str, op: str) -> float | None:
    return next((p.ops_per_sec for p in prims if p.algorithm == alg and p.op == op), None)


def _hs(hs: list[Handshake], group: str, cert: str) -> Handshake | None:
    return next((h for h in hs if h.group == group and h.cert == cert and h.available), None)


def pqc_findings(run: PqcRun) -> tuple[list[Finding], list[str]]:
    f: list[Finding] = []
    recs: list[str] = []
    p, hs = run.primitives, run.handshakes

    x_enc, m_enc = _rate(p, "X25519", "encaps"), _rate(p, "ML-KEM-768", "encaps")
    x_dec, m_dec = _rate(p, "X25519", "decaps"), _rate(p, "ML-KEM-768", "decaps")
    if x_enc and m_enc and x_dec and m_dec:
        slowest = min(m_enc / x_enc, m_dec / x_dec)
        title = (
            "ML-KEM-768 is about as fast as X25519, or faster"
            if slowest >= 0.9
            else "ML-KEM-768 is slower than X25519 on this machine"
        )
        f.append(
            Finding(
                severity="info",
                title=title,
                detail=f"Encapsulation: ML-KEM-768 {m_enc:,.0f}/s vs X25519 {x_enc:,.0f}/s ({m_enc / x_enc:.1f}x). "
                f"Decapsulation: {m_dec:,.0f}/s vs {x_dec:,.0f}/s ({m_dec / x_dec:.1f}x). "
                + (
                    "The cost of post-quantum key exchange is size on the wire, not CPU."
                    if slowest >= 0.9
                    else "Both are fast enough that size on the wire usually matters more than CPU."
                ),
            )
        )
    e_sign, d_sign = _rate(p, "ECDSA P-256", "sign"), _rate(p, "ML-DSA-65", "sign")
    e_ver, d_ver = _rate(p, "ECDSA P-256", "verify"), _rate(p, "ML-DSA-65", "verify")
    if e_sign and d_sign and e_ver and d_ver:
        f.append(
            Finding(
                severity="info",
                title="ML-DSA-65 signing is "
                + ("slower" if d_sign < e_sign else "faster")
                + " than ECDSA P-256",
                detail=f"Sign: ML-DSA-65 {d_sign:,.0f}/s vs ECDSA {e_sign:,.0f}/s ({d_sign / e_sign:.2f}x). "
                f"Verify: {d_ver:,.0f}/s vs {e_ver:,.0f}/s ({d_ver / e_ver:.2f}x).",
            )
        )

    classic = _hs(hs, "X25519", "ECDSA P-256")
    hybrid = _hs(hs, "X25519MLKEM768", "ECDSA P-256")
    if classic and hybrid and classic.handshakes_per_sec and hybrid.handshakes_per_sec:
        change = (hybrid.handshakes_per_sec / classic.handshakes_per_sec - 1) * 100
        extra = (hybrid.client_hello_bytes or 0) - (classic.client_hello_bytes or 0)
        extra_srv = (hybrid.server_bytes or 0) - (classic.server_bytes or 0)
        f.append(
            Finding(
                severity="medium" if change < -25 else "info",
                title="Hybrid X25519MLKEM768 handshake cost",
                detail=f"{hybrid.handshakes_per_sec:,.0f} handshakes/s vs {classic.handshakes_per_sec:,.0f} for classical "
                f"X25519 ({change:+.0f}%). The client sent {extra:+,} bytes and received {extra_srv:+,} bytes more "
                "per handshake (the ML-KEM key share and ciphertext).",
            )
        )
        if change > -25:
            recs.append(
                f"Turn on hybrid X25519MLKEM768 key exchange. Here it cost {abs(change):.0f}% "
                f"{'fewer' if change < 0 else 'more'} handshakes per second and about {extra + extra_srv:,} extra "
                "bytes per handshake, and it protects today's traffic against future decryption."
            )
        else:
            recs.append(
                "Hybrid key exchange cut handshake throughput noticeably on this hardware; budget extra "
                "TLS-terminating capacity (or session resumption) before enabling it at peak load."
            )
        recs.append(
            f"The hybrid ClientHello is about {extra:,} bytes larger and may no longer fit in one network packet. "
            "That doesn't add a round trip, but "
            "test it behind your own firewalls and load balancers, since some older middleboxes have "
            "mishandled split ClientHellos."
        )
    mldsa = _hs(hs, "X25519MLKEM768", "ML-DSA-65") or _hs(hs, "X25519", "ML-DSA-65")
    ecdsa = _hs(hs, mldsa.group, "ECDSA P-256") if mldsa else None
    if (
        mldsa
        and ecdsa
        and mldsa.server_bytes
        and ecdsa.server_bytes
        and mldsa.handshakes_per_sec
        and ecdsa.handshakes_per_sec
    ):
        f.append(
            Finding(
                severity="info",
                title="ML-DSA certificates are much larger",
                detail=f"With {mldsa.group}, an ML-DSA-65 certificate made the server's side of the handshake "
                f"{mldsa.server_bytes - ecdsa.server_bytes:+,} bytes larger ({ecdsa.server_bytes:,} to "
                f"{mldsa.server_bytes:,}) and changed throughput by "
                f"{(mldsa.handshakes_per_sec / ecdsa.handshakes_per_sec - 1) * 100:+.0f}%.",
            )
        )
        recs.append(
            "Plan for post-quantum certificates but don't switch yet: they add several kilobytes per "
            "handshake, and adoption depends on your certificate authority and the clients you serve."
        )
    missing = [h.label for h in hs if not h.available]
    if missing:
        f.append(
            Finding(
                severity="low",
                title="Some configurations couldn't be tested",
                detail="Not available in this OpenSSL build: " + ", ".join(missing),
            )
        )
    return f, recs
