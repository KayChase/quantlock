# Scanner check reference

Every scan targets one `hostname:port`. Each check reports a `state`:
`completed`, `not_checked` (didn't run), or `error` (ran but couldn't conclude).
A `supported` value of `null` always means "we don't know", never "no".

All handshakes go to the **single IP validated by the SSRF guard**, with the
hostname sent as SNI. Raw output of every probe is kept in `evidence[]`, and each
check points at its evidence by `evidence_id`.

| Check | How | Field(s) |
|---|---|---|
| Browser-like handshake | `s_client -groups *X25519MLKEM768:*X25519:secp256r1:secp384r1 -showcerts` (what Chrome/Firefox offer). Also serves as the reachability test. | `default_handshake.negotiated_group`, `pq_negotiated` |
| PQ hybrid key exchange | One handshake per group, offering **only** that group with `-tls1_3`: `X25519MLKEM768`, `SecP256r1MLKEM768`, `SecP384r1MLKEM1024` | `pq.supported`, `pq.groups[]` |
| TLS versions | One handshake per version (`-tls1`, `-tls1_1`, `-tls1_2`, `-tls1_3`). Legacy probes use `@SECLEVEL=0` so OpenSSL doesn't refuse locally. | `tls_versions.results[]`, `legacy_enabled` |
| Certificate | Parsed from the served chain with `cryptography`. Trust is OpenSSL's verify result against the system CA store with `-verify_hostname`. | `certificate.*` |
| TLS 1.2 cipher suites | *Full profile only.* Per key-exchange family: offer all, record the server's pick, remove it, repeat until refused. Families run in parallel. | `cipher_suites.tls12[]`, `has_insecure` |
| Weak ciphers and SSL 3.0 | *Both profiles, HTTPS only.* Our OpenSSL can't offer RC4, 3DES, DES or export suites, so we send a hand-built ClientHello offering only one family (RC4, 3DES, DES, export, NULL, anonymous) and read the ServerHello. Each suite the server picks is removed and we ask again, so the result names every accepted suite. SSL 3.0: one ClientHello with version 0x0300. Nothing is sent after the ClientHello. Runs alongside the other probes. | `legacy_crypto.families[]`, `legacy_crypto.ssl3_supported` |
| HSTS / headers | One `GET /` over HTTPS to the pinned IP. Headers only; redirects are not followed. | `http.*` |
| Hosting / CDN | Signals from CNAME chain, response headers and reverse DNS. Header evidence outranks CNAME, which outranks PTR. `provider: null` if unknown. | `hosting.*` |

## How probe results are interpreted

From real `openssl s_client` output (fixtures in `scanner/tests/fixtures/sclient/`):

| Output | Meaning | `outcome` |
|---|---|---|
| `New, TLSv1.x, Cipher is <suite>` | Handshake succeeded | `accepted` |
| `CONNECTED(` but no success line (alert, reset) | Server refused what we offered | `rejected` |
| No `CONNECTED(` (refused, timeout) | Network failure; retried once | `connection_failed` |
| `no protocols/ciphers available` | Our client refused locally (scanner bug) | `local_error` |

`Protocol: TLSv1.3` is printed even for failed handshakes, so it is ignored.

## Posture (status chip)

| `posture` | Rule |
|---|---|
| `pq_ready` | At least one PQ hybrid group accepted |
| `tls13_no_pq` | TLS 1.3 accepted and every PQ probe refused |
| `legacy` | TLS 1.3 refused |
| `unreachable` | DNS failed or TCP connect failed (after one retry) |
| `not_checked` | Anything inconclusive, or the target was blocked/invalid |

## Profiles

- `quick` (public free check): everything except full cipher enumeration (`not_checked`). The weak-cipher probe still runs. Usually 1–10 s; slow, misconfigured servers up to about 20 s.
- `full` (audits and monitoring): everything. Can take 30 s+ against slow servers.

## Limits and safety

- Timeout per connection: `CONNECT_TIMEOUT_S` (default 10 s), with 1 retry on network failure only.
- At most `PER_TARGET_CONCURRENCY` (4) simultaneous connections to a target.
- At most `MAX_CONCURRENT_SCANS` (4) scans at once. Only one scan per hostname at a time (HTTP 429 otherwise).
- Cipher enumeration stops after `MAX_CIPHER_PROBES` (40) probes per family.
- Refused targets: IP literals, reserved names (`localhost`, `.local`, `.internal`...), and any name whose DNS answers include a non-public address (private, loopback, link-local/metadata, CGNAT, multicast, reserved, IPv4-in-IPv6).

## Known limitations

- Cipher enumeration (full profile) only covers suites the scanner's OpenSSL build supports, which excludes RC4, 3DES, DES and export suites. `has_insecure` therefore only reflects NULL and anonymous suites; the weak-cipher probe above covers the rest.
- The weak-cipher probe doesn't run for mail servers (it would need the STARTTLS exchange first), so those report `not_checked`.
- Results stored before schema version 2 have no `legacy_crypto`; the web app shows those checks as "not checked", never as passed.
- Hosting detection is a best guess from public signals, and is labeled as such.
- IPv4 is preferred when both families resolve. IPv6-only hosts are scanned over IPv6.
