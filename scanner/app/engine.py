"""Scan orchestration for one HTTPS endpoint.

`scan()` is the only public entry point: it validates and resolves the target
(SSRF guard) and then runs every check against the single IP it validated.
`scan_resolved()` exists so tests can point the engine at local fixture servers.
"""

from __future__ import annotations

import dataclasses
import socket
import subprocess
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from typing import Literal

import dns.exception
import dns.resolver
import dns.reversename

from app import __version__
from app.checks import cert as certmod
from app.checks import ciphers, hosting, http, mx, rawhello, sclient
from app.config import PQ_HYBRID_GROUPS, Settings
from app.models import (
    CertificateCheck,
    CipherSuite,
    CipherSuitesCheck,
    DefaultHandshakeCheck,
    Evidence,
    HostingCheck,
    HostingSignal,
    HTTPCheck,
    LegacyCryptoCheck,
    Posture,
    PQCheck,
    PQGroupResult,
    ScanResult,
    ScanStatus,
    TLSVersion,
    TLSVersionResult,
    TLSVersionsCheck,
    WeakCipherFamily,
    WeakFamily,
)
from app.net.guard import (
    BlockedTargetError,
    Protocol,
    ResolutionError,
    ResolvedTarget,
    Resolver,
    TargetError,
    resolve_target,
)
from app.openssl import get_info

# What Chrome/Firefox offer today, in order; `*` = send a key share up front.
Profile = Literal["quick", "full"]

BROWSER_GROUPS = ["X25519MLKEM768", "X25519", "secp256r1", "secp384r1"]
_BROWSER_GROUPS_ARG = "*X25519MLKEM768:*X25519:secp256r1:secp384r1"
_LEGACY_CIPHERS = "ALL:@SECLEVEL=0"  # TLS 1.0/1.1 suites are refused at the default level

VERSION_FLAGS: dict[TLSVersion, list[str]] = {
    "TLSv1.0": ["-tls1", "-cipher", _LEGACY_CIPHERS],
    "TLSv1.1": ["-tls1_1", "-cipher", _LEGACY_CIPHERS],
    "TLSv1.2": ["-tls1_2", "-cipher", _LEGACY_CIPHERS],
    "TLSv1.3": ["-tls1_3"],
}


class _EvidenceLog:
    def __init__(self) -> None:
        self._items: list[Evidence] = []
        self._lock = threading.Lock()

    def add(
        self, check: str, command: str, exit_code: int | None, duration_ms: int, output: str
    ) -> str:
        truncated = len(output) > sclient.MAX_EVIDENCE_CHARS
        with self._lock:
            ev_id = f"ev{len(self._items) + 1}"
            self._items.append(
                Evidence(
                    id=ev_id,
                    check=check,
                    command=command,
                    exit_code=exit_code,
                    duration_ms=duration_ms,
                    output=output[: sclient.MAX_EVIDENCE_CHARS],
                    truncated=truncated,
                )
            )
        return ev_id

    @property
    def items(self) -> list[Evidence]:
        return sorted(self._items, key=lambda e: int(e.id[2:]))


class Scanner:
    def __init__(self, settings: Settings, resolver: Resolver | None = None) -> None:
        self.s = settings
        self.resolver = resolver or Resolver(timeout_s=min(settings.connect_timeout_s, 5.0))
        self.openssl_version = get_info(settings.openssl_bin).version_string
        self._cipher_names: list[str] | None = None
        self._smtp_egress: tuple[float, bool] | None = None
        self._egress_lock = threading.Lock()

    # ------------------------------------------------------------------ entry points
    def scan(
        self,
        hostname: str,
        port: int = 443,
        profile: Profile = "full",
        protocol: Protocol = "https",
    ) -> ScanResult:
        started = time.monotonic()
        try:
            target = resolve_target(hostname, port, self.resolver)
        except BlockedTargetError as exc:
            return self._early_result(hostname, port, "blocked", str(exc), started, protocol)
        except ResolutionError as exc:
            return self._early_result(hostname, port, "unreachable", str(exc), started, protocol)
        except TargetError as exc:
            return self._early_result(hostname, port, "invalid", str(exc), started, protocol)
        target = dataclasses.replace(target, protocol=protocol)
        return self.scan_resolved(target, started=started, profile=profile)

    def scan_resolved(
        self,
        target: ResolvedTarget,
        *,
        started: float | None = None,
        lookup_ptr: bool = True,
        profile: Profile = "full",
    ) -> ScanResult:
        started = started if started is not None else time.monotonic()
        ev = _EvidenceLog()
        result = ScanResult(
            hostname=target.hostname,
            port=target.port,
            protocol=target.protocol,
            status="ok",
            resolved_ips=[str(a) for a in target.addresses],
            connected_ip=str(target.connect_ip),
            cname_chain=list(target.cname_chain),
            checked_at=datetime.now(UTC),
            duration_ms=0,
            scanner_version=__version__,
            openssl_version=self.openssl_version,
        )

        # 1. Browser-like handshake. Doubles as the reachability test.
        default_hs, default_ev = self._probe(
            target, ev, "default_handshake", ["-groups", _BROWSER_GROUPS_ARG, "-showcerts"]
        )
        if default_hs.outcome == "connection_failed":
            if target.protocol == "smtp" and not self.smtp_egress_ok():
                # Our own port 25 is blocked (common on cloud hosts). That says nothing
                # about the target, so never report it as unreachable.
                result.status = "error"
                result.status_detail = (
                    "This scanner can't make outbound mail (port 25) connections, "
                    "so this mail server was not checked."
                )
                result.posture = "not_checked"
                return self._finish(result, ev, started)
            result.status = "unreachable"
            result.status_detail = f"Could not connect to {target.connect_ip} port {target.port}."
            result.posture = "unreachable"
            return self._finish(result, ev, started)
        result.default_handshake = self._default_check(default_hs, default_ev)

        # 2. Independent probes, bounded per-target concurrency.
        is_smtp = target.protocol == "smtp"
        # 2b. Weak ciphers and SSL 3.0 via raw ClientHellos, alongside step 2 rather
        #     than after it (slow servers otherwise add ~10s). These are single
        #     client messages, lighter than full handshakes; in-flight connections
        #     stay at most 2x per_target_concurrency, about what one browser opens.
        #     HTTPS only: SMTP would need the STARTTLS exchange first, so it stays
        #     not_checked rather than guessing.
        legacy_runner = ThreadPoolExecutor(max_workers=1)
        legacy_fut = None if is_smtp else legacy_runner.submit(self._legacy_crypto, target, ev)
        with ThreadPoolExecutor(max_workers=self._concurrency(target)) as pool:
            version_futs = {
                v: pool.submit(self._probe, target, ev, f"tls_version:{v}", [*flags, "-showcerts"])
                for v, flags in VERSION_FLAGS.items()
            }
            pq_futs = {
                g: pool.submit(self._probe, target, ev, f"pq_group:{g}", ["-tls1_3", "-groups", g])
                for g in PQ_HYBRID_GROUPS
            }
            http_fut = None if is_smtp else pool.submit(self._http_check, target, ev)
            ptr_fut = pool.submit(self._ptr_names, target) if lookup_ptr else None

            versions = {v: f.result() for v, f in version_futs.items()}
            pq_results = {g: f.result() for g, f in pq_futs.items()}
            http_check, headers = http_fut.result() if http_fut else (HTTPCheck(), None)
            ptr_names = ptr_fut.result() if ptr_fut else []

        result.tls_versions = self._versions_check(versions)
        result.pq = self._pq_check(pq_results)
        result.http = http_check

        # 3. Certificate: from the browser-like handshake, else any accepted probe.
        cert_source = next(
            (
                pair
                for pair in [(default_hs, default_ev), *versions.values()]
                if pair[0].accepted and pair[0].cert_pems
            ),
            None,
        )
        result.certificate = self._cert_check(target.hostname, cert_source)

        # 4. TLS 1.2 cipher enumeration. Slow on some servers, so the quick profile
        #    (public free check) leaves it as not_checked rather than guessing.
        if profile == "quick":
            pass
        elif result.tls_versions.state == "completed" and versions["TLSv1.2"][0].accepted:
            result.cipher_suites = self._enumerate_ciphers(target, ev)
        elif versions["TLSv1.2"][0].outcome == "rejected":
            result.cipher_suites = CipherSuitesCheck(
                state="completed", tls12=[], complete=True, has_insecure=False
            )

        if legacy_fut is not None:
            result.legacy_crypto = legacy_fut.result()
        legacy_runner.shutdown()

        if is_smtp:
            mx_provider = mx.provider_for(target.hostname)
            mx_signals = (
                [HostingSignal(source="mx", detail=target.hostname, provider=mx_provider)]
                if mx_provider
                else []
            )
            result.hosting = HostingCheck(
                state="completed", provider=mx_provider, signals=mx_signals
            )
        else:
            provider, signals = hosting.detect(list(target.cname_chain), headers, ptr_names)
            result.hosting = HostingCheck(state="completed", provider=provider, signals=signals)

        if not any(
            hs.accepted for hs, _ in [(default_hs, None), *versions.values(), *pq_results.values()]
        ):
            result.status = "no_tls"
            weak = [n for f in result.legacy_crypto.families for n in f.accepted]
            if result.legacy_crypto.ssl3_supported:
                weak.insert(0, "SSL 3.0")
            result.status_detail = (
                "No modern TLS handshake succeeded; the server only accepted weak encryption: "
                + ", ".join(weak)
                if weak
                else "The server accepted the connection but no TLS handshake succeeded."
            )
        result.posture = _posture(result)
        return self._finish(result, ev, started)

    # ------------------------------------------------------------------ probes
    def _probe(
        self, target: ResolvedTarget, ev: _EvidenceLog, check: str, args: list[str]
    ) -> tuple[sclient.Handshake, str]:
        outputs: list[str] = []
        raw: sclient.RawRun | None = None
        hs = sclient.Handshake(outcome="connection_failed")
        for attempt in range(1 + self.s.max_retries):
            smtp = target.protocol == "smtp"
            raw = sclient.run(
                self.s.openssl_bin,
                target.connect_ip,
                target.port,
                target.hostname,
                [*args, "-name", self.s.smtp_ehlo_name] if smtp else args,
                self.s.smtp_timeout_s if smtp else self.s.connect_timeout_s,
                starttls="smtp" if smtp else None,
            )
            outputs.append(f"[scanner] attempt {attempt + 1}\n{raw.output}")
            hs = (
                sclient.Handshake(outcome="connection_failed")
                if raw.timed_out
                else sclient.parse(raw.output)
            )
            # Retry only network failures; a refusal is a real answer.
            if hs.outcome != "connection_failed":
                break
        if raw is None:  # unreachable: range(1 + retries) runs at least once
            raise RuntimeError("probe did not run")
        ev_id = ev.add(check, raw.command, raw.exit_code, raw.duration_ms, "\n".join(outputs))
        return hs, ev_id

    def _default_check(self, hs: sclient.Handshake, ev_id: str) -> DefaultHandshakeCheck:
        check = DefaultHandshakeCheck(offered_groups=BROWSER_GROUPS, evidence_id=ev_id)
        if hs.outcome == "local_error":
            check.state, check.error = "error", "Scanner could not build the handshake."
        elif hs.accepted:
            check.state = "completed"
            check.protocol, check.cipher, check.negotiated_group = hs.protocol, hs.cipher, hs.group
            check.pq_negotiated = hs.group in PQ_HYBRID_GROUPS if hs.group else None
        else:
            # Server refused a modern browser hello (e.g. TLS 1.0-only). That's a result.
            check.state = "completed"
            check.pq_negotiated = False
        return check

    def _versions_check(
        self, versions: dict[TLSVersion, tuple[sclient.Handshake, str]]
    ) -> TLSVersionsCheck:
        results = [
            TLSVersionResult(
                version=v,
                supported=_supported(hs),
                outcome=hs.outcome,
                cipher=hs.cipher,
                evidence_id=ev_id,
            )
            for v, (hs, ev_id) in versions.items()
        ]
        check = TLSVersionsCheck(results=results)
        if any(r.outcome == "local_error" for r in results):
            check.state, check.error = "error", "Scanner OpenSSL refused a probe locally."
        elif all(r.supported is None for r in results):
            check.state, check.error = "error", "Every version probe failed to connect."
        else:
            check.state = "completed"
        legacy = [r.supported for r in results if r.version in ("TLSv1.0", "TLSv1.1")]
        check.legacy_enabled = (
            True if any(legacy) else (False if all(x is False for x in legacy) else None)
        )
        return check

    def _pq_check(self, pq: dict[str, tuple[sclient.Handshake, str]]) -> PQCheck:
        groups = []
        for g, (hs, ev_id) in pq.items():
            supported = _supported(hs)
            if supported and hs.group != g:
                supported = None  # accepted, but not with the group we offered: don't guess
            groups.append(
                PQGroupResult(group=g, supported=supported, outcome=hs.outcome, evidence_id=ev_id)
            )
        check = PQCheck(groups=groups)
        if any(r.supported for r in groups):
            check.state, check.supported = "completed", True
        elif all(r.supported is False for r in groups):
            check.state, check.supported = "completed", False
        else:
            check.state = "error"
            check.error = "One or more PQ probes were inconclusive."
        return check

    def _cert_check(
        self, hostname: str, source: tuple[sclient.Handshake, str] | None
    ) -> CertificateCheck:
        if source is None:
            return CertificateCheck(state="error", error="No handshake returned a certificate.")
        hs, ev_id = source
        try:
            chain = [certmod.parse_pem(p) for p in hs.cert_pems]
        except ValueError as exc:
            return CertificateCheck(
                state="error", error=f"Could not parse certificate: {exc}", evidence_id=ev_id
            )
        leaf = chain[0]
        return CertificateCheck(
            state="completed",
            leaf=leaf,
            chain=chain,
            trusted=None if hs.verify_code is None else hs.verify_code == 0,
            verify_code=hs.verify_code,
            verify_message=hs.verify_message,
            hostname_match=certmod.hostname_matches(hostname, leaf.sans),
            evidence_id=ev_id,
        )

    def _enumerate_ciphers(self, target: ResolvedTarget, ev: _EvidenceLog) -> CipherSuitesCheck:
        # Each family is enumerated independently, so families run in parallel.
        families = ciphers.families(self._tls12_cipher_names())
        with ThreadPoolExecutor(max_workers=self._concurrency(target)) as pool:
            outcomes = list(
                pool.map(lambda fam: self._enumerate_family(target, ev, fam), families.values())
            )
        found = [c for fam_found, _, _ in outcomes for c in fam_found]
        ev_ids = sorted((e for _, fam_ev, _ in outcomes for e in fam_ev), key=lambda e: int(e[2:]))
        complete = all(done for _, _, done in outcomes)
        suites = [CipherSuite(name=c, weaknesses=ciphers.classify(c)) for c in found]
        return CipherSuitesCheck(
            state="completed" if complete else "error",
            error=None if complete else "Enumeration stopped early (connection failure or cap).",
            tls12=suites,
            complete=complete,
            has_insecure=any("insecure" in s.weaknesses for s in suites),
            evidence_ids=ev_ids,
        )

    def _enumerate_family(
        self, target: ResolvedTarget, ev: _EvidenceLog, offer: list[str]
    ) -> tuple[list[str], list[str], bool]:
        """Offer the family, record the server's pick, remove it, repeat until refused."""
        found: list[str] = []
        ev_ids: list[str] = []
        remaining = list(offer)
        for _ in range(self.s.max_cipher_probes):
            if not remaining:
                return found, ev_ids, True
            hs, ev_id = self._probe(
                target,
                ev,
                "cipher_enum",
                ["-tls1_2", "-cipher", ":".join(remaining) + ":@SECLEVEL=0"],
            )
            ev_ids.append(ev_id)
            if hs.accepted and hs.cipher in remaining:
                found.append(hs.cipher)
                remaining.remove(hs.cipher)
                continue
            # Refusal = the server supports nothing else we offered. Anything
            # else (network failure, odd answer) leaves the list incomplete.
            return found, ev_ids, hs.outcome == "rejected"
        return found, ev_ids, False

    def _tls12_cipher_names(self) -> list[str]:
        if self._cipher_names is None:
            out = subprocess.run(
                [self.s.openssl_bin, "ciphers", "-tls1_2", _LEGACY_CIPHERS],
                capture_output=True,
                text=True,
                check=True,
                timeout=10,
            ).stdout.strip()
            # TLS 1.3 suites are listed too but can't be negotiated over TLS 1.2.
            self._cipher_names = [c for c in out.split(":") if c and not c.startswith("TLS_")]
        return self._cipher_names

    def _http_check(
        self, target: ResolvedTarget, ev: _EvidenceLog
    ) -> tuple[HTTPCheck, dict[str, str] | None]:
        start = time.monotonic()
        cmd = f"GET https://{target.hostname}/ via {target.connect_ip}:{target.port}"
        try:
            resp = http.fetch_headers(
                target.connect_ip, target.port, target.hostname, self.s.connect_timeout_s
            )
        except (OSError, ValueError) as exc:
            ev_id = ev.add(
                "http_headers",
                cmd,
                None,
                int((time.monotonic() - start) * 1000),
                f"[scanner] error: {exc}",
            )
            return HTTPCheck(
                state="error", error=f"HTTPS request failed: {exc}", evidence_id=ev_id
            ), None
        ev_id = ev.add(
            "http_headers", cmd, resp.status_code, int((time.monotonic() - start) * 1000), resp.raw
        )
        check = HTTPCheck(
            state="completed",
            status_code=resp.status_code,
            location=resp.headers.get("location"),
            server_header=resp.headers.get("server"),
            evidence_id=ev_id,
        )
        hsts = resp.headers.get("strict-transport-security")
        if hsts:
            check.hsts = hsts
            check.hsts_max_age, check.hsts_include_subdomains, check.hsts_preload = http.parse_hsts(
                hsts
            )
        return check, resp.headers

    def _ptr_names(self, target: ResolvedTarget) -> list[str]:
        try:
            rev = dns.reversename.from_address(str(target.connect_ip))
            answer = dns.resolver.resolve(rev, "PTR", lifetime=3.0)
            return [str(r.target).rstrip(".").lower() for r in answer]
        except (dns.exception.DNSException, ValueError):
            return []

    # ------------------------------------------------------------------ helpers
    def _early_result(
        self,
        hostname: str,
        port: int,
        status: ScanStatus,
        detail: str,
        started: float,
        protocol: Protocol = "https",
    ) -> ScanResult:
        return ScanResult(
            hostname=hostname.strip()[:253],
            port=port,
            protocol=protocol,
            status=status,
            status_detail=detail,
            posture="unreachable" if status == "unreachable" else "not_checked",
            checked_at=datetime.now(UTC),
            duration_ms=int((time.monotonic() - started) * 1000),
            scanner_version=__version__,
            openssl_version=self.openssl_version,
        )

    def _raw_hello(
        self,
        target: ResolvedTarget,
        ev: _EvidenceLog,
        check: str,
        version: int,
        suites: dict[int, str],
    ) -> tuple[rawhello.HelloReply, str]:
        reply = rawhello.HelloReply("connection_failed")
        for _ in range(1 + self.s.max_retries):
            start = time.monotonic()
            reply = rawhello.send_hello(
                str(target.connect_ip),
                target.port,
                target.hostname,
                version,
                list(suites),
                self.s.connect_timeout_s,
            )
            if reply.outcome != "connection_failed":
                break
        names = ", ".join(suites.values())
        ev_id = ev.add(
            check,
            f"raw ClientHello version {version:#06x} to {target.connect_ip}:{target.port} "
            f"(SNI {target.hostname}) offering: {names}",
            None,
            int((time.monotonic() - start) * 1000),
            f"{reply.outcome}: {reply.detail}",
        )
        return reply, ev_id

    def _weak_family(
        self, target: ResolvedTarget, ev: _EvidenceLog, family: WeakFamily
    ) -> tuple[WeakCipherFamily, list[str]]:
        """Offer only this family's suites; each one the server picks is removed and
        we ask again, so the result lists exactly which ones it accepts."""
        suites = dict(rawhello.WEAK_SUITES[family])
        remaining = dict(suites)
        accepted: list[str] = []
        ev_ids: list[str] = []
        supported: bool | None = None
        while remaining:
            reply, ev_id = self._raw_hello(
                target, ev, f"weak_cipher:{family}", rawhello.TLS12, remaining
            )
            ev_ids.append(ev_id)
            if reply.outcome == "accepted" and reply.cipher in remaining:
                accepted.append(remaining.pop(reply.cipher))
                supported = True
                continue
            if reply.outcome == "rejected":
                supported = bool(accepted)
            else:
                # No connection, or a ServerHello naming a suite we never offered
                # (a broken server): "don't know", unless we already saw one accepted.
                supported = True if accepted else None
            break
        return (
            WeakCipherFamily(
                family=family, supported=supported, accepted=accepted, offered=list(suites.values())
            ),
            ev_ids,
        )

    def _legacy_crypto(self, target: ResolvedTarget, ev: _EvidenceLog) -> LegacyCryptoCheck:
        families: list[WeakFamily] = ["rc4", "3des", "des", "export", "null", "anon"]
        with ThreadPoolExecutor(max_workers=self._concurrency(target)) as pool:
            fam_futs = [pool.submit(self._weak_family, target, ev, f) for f in families]
            ssl3_fut = pool.submit(
                self._raw_hello, target, ev, "ssl3", rawhello.SSL3, rawhello.SSL3_SUITES
            )
            fam_results = [f.result() for f in fam_futs]
            ssl3_reply, ssl3_ev = ssl3_fut.result()
        if ssl3_reply.outcome == "accepted":
            # A server that answers an SSL 3.0 hello with a newer version is broken,
            # but it isn't speaking SSL 3.0.
            ssl3: bool | None = ssl3_reply.version == rawhello.SSL3
        elif ssl3_reply.outcome == "rejected":
            ssl3 = False
        else:
            ssl3 = None
        fams = [f for f, _ in fam_results]
        ev_ids = sorted(
            [*(e for _, ids in fam_results for e in ids), ssl3_ev], key=lambda e: int(e[2:])
        )
        unknown = ssl3 is None or any(f.supported is None for f in fams)
        return LegacyCryptoCheck(
            state="error" if unknown else "completed",
            error="Some probes got no clear answer; those items are unknown." if unknown else None,
            families=fams,
            ssl3_supported=ssl3,
            evidence_ids=ev_ids,
        )

    def _concurrency(self, target: ResolvedTarget) -> int:
        if target.protocol == "smtp":
            return self.s.smtp_per_target_concurrency
        return self.s.per_target_concurrency

    def smtp_egress_ok(self) -> bool:
        """Can this scanner open port 25 at all? Cached for 10 minutes."""
        with self._egress_lock:
            if self._smtp_egress and time.monotonic() - self._smtp_egress[0] < 600:
                return self._smtp_egress[1]
            try:
                with socket.create_connection((self.s.smtp_egress_probe_host, 25), timeout=8):
                    ok = True
            except OSError:
                ok = False
            self._smtp_egress = (time.monotonic(), ok)
            return ok

    @staticmethod
    def _finish(result: ScanResult, ev: _EvidenceLog, started: float) -> ScanResult:
        result.evidence = ev.items
        result.duration_ms = int((time.monotonic() - started) * 1000)
        return result


def _supported(hs: sclient.Handshake) -> bool | None:
    if hs.outcome == "accepted":
        return True
    if hs.outcome == "rejected":
        return False
    return None  # connection_failed / local_error: we don't know


def _posture(r: ScanResult) -> Posture:
    if r.status == "unreachable":
        return "unreachable"
    if r.pq.supported:
        return "pq_ready"
    tls13 = next((x.supported for x in r.tls_versions.results if x.version == "TLSv1.3"), None)
    if tls13 is False:
        return "legacy"
    if tls13 is True and r.pq.supported is False:
        return "tls13_no_pq"
    return "not_checked"
