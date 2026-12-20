"""Downloadable report: one self-contained HTML file (inline SVG charts, no external
resources) plus CSV of the per-second measurements. Printable to PDF from a browser.

Every number in the report comes from the stored run; nothing is estimated here.
"""

from __future__ import annotations

import csv
import io
from collections.abc import Sequence
from html import escape

from bench.models import BreakingPointConfig, Finding, PqcRun, Snapshot, TestRun

# Colors: one hue (blue) for measured series, ordered light to dark for p50/p95/p99.
# Zone bands use the reserved status colors, always with a text label.
BLUE = ["#86b6ef", "#2a78d6", "#104281"]  # validated light ordinal ramp
ZONE = {
    "stable": ("#e7f6ec", "#1f7a3a", "Stable"),
    "degraded": ("#fff4d6", "#8a5a00", "Degradation"),
    "critical": ("#fde4e4", "#a52a2a", "Critical"),
}
SEVERITY = {"high": "#a52a2a", "medium": "#8a5a00", "low": "#3d4b66", "info": "#1c3fa8"}


def _fmt(v: float | int | None, unit: str = "", digits: int = 1) -> str:
    if v is None:
        return "Not measured"
    if isinstance(v, float) and not v.is_integer():
        return f"{v:,.{digits}f}{unit}"
    return f"{v:,.0f}{unit}"


def _nice_max(v: float) -> float:
    if v <= 0:
        return 1.0
    mag = 10 ** (len(str(int(v))) - 1)
    for m in (1, 2, 2.5, 5, 10):
        if v <= m * mag:
            return float(m * mag)
    return float(10 * mag)


def line_chart(
    series: Sequence[tuple[str, str, Sequence[tuple[float, float | None]]]],
    x_label: str,
    y_label: str,
    bands: Sequence[tuple[float, float, str]] = (),
    width: int = 720,
    height: int = 240,
) -> str:
    """Single-axis line chart. `bands` are (x0, x1, zone) background regions."""
    pad_l, pad_r, pad_t, pad_b = 56, 16, 26, 40
    xs = [x for _, _, pts in series for x, _ in pts]
    ys = [y for _, _, pts in series for _, y in pts if y is not None]
    if not xs or not ys:
        return "<p class='muted'>No data for this chart.</p>"
    x0, x1 = min(xs), max(xs) if max(xs) > min(xs) else min(xs) + 1
    ymax = _nice_max(max(ys))

    def sx(x: float) -> float:
        return pad_l + (x - x0) / (x1 - x0) * (width - pad_l - pad_r)

    def sy(y: float) -> float:
        return height - pad_b - y / ymax * (height - pad_t - pad_b)

    parts = [
        f'<svg viewBox="0 0 {width} {height}" role="img" aria-label="{escape(y_label)} by {escape(x_label)}">'
    ]
    for bx0, bx1, zone in bands:
        fill, _, _ = ZONE[zone]
        parts.append(
            f'<rect x="{sx(bx0):.1f}" y="{pad_t}" width="{max(1.0, sx(bx1) - sx(bx0)):.1f}" '
            f'height="{height - pad_t - pad_b}" fill="{fill}"/>'
        )
    for i in range(5):
        v = ymax * i / 4
        y = sy(v)
        parts.append(
            f'<line x1="{pad_l}" x2="{width - pad_r}" y1="{y:.1f}" y2="{y:.1f}" stroke="#e3e7ef"/>'
        )
        parts.append(
            f'<text x="{pad_l - 6}" y="{y + 4:.1f}" text-anchor="end" class="ax">{v:g}</text>'
        )
    for i in range(6):
        xv = x0 + (x1 - x0) * i / 5
        parts.append(
            f'<text x="{sx(xv):.1f}" y="{height - pad_b + 16}" text-anchor="middle" class="ax">{xv:.0f}</text>'
        )
    parts.append(
        f'<text x="{(pad_l + width - pad_r) / 2}" y="{height - 6}" text-anchor="middle" class="ax">{escape(x_label)}</text>'
    )
    parts.append(f'<text x="4" y="12" class="ax">{escape(y_label)}</text>')
    for _, color, pts in series:
        segs: list[str] = []
        cur: list[str] = []
        for x, yv in pts:
            if yv is None:
                if cur:
                    segs.append(" ".join(cur))
                cur = []
                continue
            cur.append(f"{sx(x):.1f},{sy(yv):.1f}")
        if cur:
            segs.append(" ".join(cur))
        for seg in segs:
            parts.append(
                f'<polyline points="{seg}" fill="none" stroke="{color}" stroke-width="2" stroke-linejoin="round"/>'
            )
    parts.append("</svg>")
    legend = (
        "".join(
            f'<span class="key"><i style="background:{c}"></i>{escape(n)}</span>'
            for n, c, _ in series
        )
        if len(series) > 1
        else ""
    )
    zones = "".join(
        f'<span class="key"><i style="background:{ZONE[z][0]};border:1px solid {ZONE[z][1]}"></i>{ZONE[z][2]}</span>'
        for z in dict.fromkeys(b[2] for b in bands)
    )
    return "".join(parts) + (
        f'<div class="legend">{legend}{zones}</div>' if legend or zones else ""
    )


def bar_rows(rows: Sequence[tuple[str, float, str]], unit: str) -> str:
    """Horizontal bars with the value printed on each row (rows: label, value, family)."""
    top = max((v for _, v, _ in rows), default=0) or 1
    out = ['<table class="bars">']
    for label, v, fam in rows:
        color = "#2a78d6" if fam != "classical" else "#eb6834"  # validated categorical pair
        out.append(
            f'<tr><td>{escape(label)}</td><td><div class="bar" style="width:{max(1, v / top * 100):.1f}%;'
            f'background:{color}"></div></td><td class="num">{v:,.0f} {unit}</td></tr>'
        )
    out.append("</table>")
    return "".join(out)


def _findings(fs: Sequence[Finding]) -> str:
    if not fs:
        return "<p class='muted'>No findings.</p>"
    return "".join(
        f'<div class="finding"><span class="sev" style="color:{SEVERITY[f.severity]}">{f.severity.upper()}</span> '
        f"<strong>{escape(f.title)}</strong><p>{escape(f.detail)}</p></div>"
        for f in fs
    )


def _recs(rs: Sequence[str]) -> str:
    return (
        "<ol>" + "".join(f"<li>{escape(r)}</li>" for r in rs) + "</ol>"
        if rs
        else "<p class='muted'>None.</p>"
    )


def _kv(rows: Sequence[tuple[str, str]]) -> str:
    return (
        "<table class='kv'>"
        + "".join(f"<tr><th>{escape(k)}</th><td>{escape(v)}</td></tr>" for k, v in rows)
        + "</table>"
    )


def _test_section(run: TestRun) -> str:
    cfg = run.config
    t = run.totals
    a = run.analysis
    snaps = run.snapshots
    out = [f"<h2>{'Breaking point analysis' if run.kind == 'breaking_point' else 'Load test'}</h2>"]
    out.append(
        _kv(
            [
                ("Run", run.id),
                ("Status", run.status + (f" ({run.stop_reason})" if run.stop_reason else "")),
                ("Started", run.started_at.strftime("%Y-%m-%d %H:%M:%S UTC")),
                ("Target", f"{run.target.url} (local test server)"),
                (
                    "Target limits",
                    f"{_fmt(run.target.cpu_limit_cores, ' CPU cores')}, "
                    f"{_fmt(run.target.mem_limit_bytes / 1e6 if run.target.mem_limit_bytes else None, ' MB memory')}",
                ),
                ("Configuration", ", ".join(f"{k}={v}" for k, v in cfg.model_dump().items())),
            ]
        )
    )
    if t:
        out.append(
            '<div class="tiles">'
            + "".join(
                f"<div><span>{escape(k)}</span><b>{escape(v)}</b></div>"
                for k, v in [
                    ("Requests", f"{t.requests:,}"),
                    ("Succeeded", f"{t.ok:,}"),
                    ("Failed", f"{t.failed:,} ({t.error_pct:g}%)"),
                    ("Average req/s", _fmt(t.rps_avg)),
                    ("Peak req/s", _fmt(t.rps_peak)),
                    ("p50 latency", _fmt(t.p50_ms, " ms")),
                    ("p95 latency", _fmt(t.p95_ms, " ms")),
                    ("p99 latency", _fmt(t.p99_ms, " ms")),
                ]
            )
            + "</div>"
        )
        out.append("<p class='muted'>Latency percentiles are over successful requests.</p>")

    if run.kind == "breaking_point" and run.steps and a:
        if not isinstance(cfg, BreakingPointConfig):
            raise TypeError("breaking-point run without a breaking-point config")
        half = cfg.step_vus / 2
        bands = [(s.vus - half, s.vus + half, s.zone) for s in run.steps]
        out.append("<h3>Capacity</h3>")
        out.append(
            _kv(
                [
                    ("Baseline p95", _fmt(a.baseline_p95_ms, " ms")),
                    ("First performance degradation", _cap(a.first_degradation)),
                    ("Critical performance threshold", _cap(a.critical_threshold)),
                    ("Maximum stable capacity", _cap(a.max_stable_capacity)),
                    ("Maximum tested capacity", _cap(a.max_tested_capacity)),
                    (
                        "Recovery after load decreased",
                        a.recovery.note if a.recovery else "Not measured",
                    ),
                ]
            )
        )
        out.append("<h3>p95 latency as load increases</h3>")
        out.append(
            line_chart(
                [("p95 latency", BLUE[1], [(s.vus, s.p95_ms) for s in run.steps])],
                "Virtual users",
                "p95 latency (ms)",
                bands,
            )
        )
        out.append("<h3>Throughput as load increases</h3>")
        out.append(
            line_chart(
                [("Requests per second", BLUE[1], [(s.vus, s.rps) for s in run.steps])],
                "Virtual users",
                "Requests per second",
                bands,
            )
        )
        out.append(
            "<h3>Steps</h3><table class='grid'><tr><th>Step</th><th>Users</th><th>Req/s</th><th>p50</th>"
            "<th>p95</th><th>p99</th><th>Errors</th><th>Server CPU</th><th>Zone</th><th>Why</th></tr>"
        )
        for s in run.steps:
            fill, ink, label = ZONE[s.zone]
            out.append(
                f"<tr><td>{s.index + 1}</td><td>{s.vus}</td><td>{_fmt(s.rps)}</td><td>{_fmt(s.p50_ms)}</td>"
                f"<td>{_fmt(s.p95_ms)}</td><td>{_fmt(s.p99_ms)}</td><td>{s.error_pct:g}%</td>"
                f"<td>{_fmt(s.target_cpu_pct, '%')}</td><td style='background:{fill};color:{ink}'>{label}</td>"
                f"<td>{escape('; '.join(s.reasons))}</td></tr>"
            )
        out.append("</table>")

    if snaps:
        out.append("<h3>Requests per second over time</h3>")
        out.append(
            line_chart(
                [("Requests per second", BLUE[1], [(s.t, s.rps) for s in snaps])],
                "Seconds",
                "Requests/s",
            )
        )
        out.append("<h3>Latency over time</h3>")
        out.append(
            line_chart(
                [
                    (n, c, [(s.t, getattr(s, f)) for s in snaps])
                    for n, c, f in (
                        ("p50", BLUE[0], "p50_ms"),
                        ("p95", BLUE[1], "p95_ms"),
                        ("p99", BLUE[2], "p99_ms"),
                    )
                ],
                "Seconds",
                "Latency (ms)",
            )
        )
        if any(s.target_cpu_pct is not None for s in snaps):
            out.append("<h3>Test server CPU (% of one core)</h3>")
            out.append(
                line_chart(
                    [("CPU", BLUE[1], [(s.t, s.target_cpu_pct) for s in snaps])], "Seconds", "CPU %"
                )
            )
    if run.endpoints:
        out.append(
            "<h3>By endpoint</h3><table class='grid'><tr><th>Endpoint</th><th>Requests</th><th>Failed</th>"
            "<th>p50</th><th>p95</th><th>p99</th></tr>"
            + "".join(
                f"<tr><td>{escape(e.path)}</td><td>{e.requests:,}</td><td>{e.failed:,}</td><td>{_fmt(e.p50_ms, ' ms')}</td>"
                f"<td>{_fmt(e.p95_ms, ' ms')}</td><td>{_fmt(e.p99_ms, ' ms')}</td></tr>"
                for e in run.endpoints
            )
            + "</table>"
        )
    if t and t.errors:
        out.append("<h3>Errors</h3>" + _kv([(k, f"{v:,}") for k, v in sorted(t.errors.items())]))
    if a:
        out.append("<h3>Findings and bottlenecks</h3>" + _findings(a.findings))
        out.append("<h3>Recommendations</h3>" + _recs(a.recommendations))
    return "".join(out)


def _cap(p: object) -> str:
    from bench.models import CapacityPoint

    if not isinstance(p, CapacityPoint):
        return "Not reached in this run"
    s = f"{p.vus} users, {p.rps:g} req/s, p95 {_fmt(p.p95_ms, ' ms')}, {p.error_pct:g}% errors"
    return s + (f" ({p.reason})" if p.reason else "")


def _pqc_section(run: PqcRun) -> str:
    out = [
        "<h2>Post-quantum cryptography benchmark</h2>",
        _kv(
            [
                ("Run", run.id),
                ("Status", run.status + (f" ({run.stop_reason})" if run.stop_reason else "")),
                ("OpenSSL", run.openssl_version or "Not recorded"),
                (
                    "Method",
                    f"openssl speed, {run.config.seconds_per_algorithm} s per operation; full TLS 1.3 handshakes "
                    f"on loopback with openssl s_time, {run.config.seconds_per_handshake_test} s per configuration",
                ),
            ]
        ),
    ]
    for kind, title in (("key_exchange", "Key exchange"), ("signature", "Signatures")):
        prims = [p for p in run.primitives if p.kind == kind]
        if not prims:
            continue
        out.append(f"<h3>{title} (operations per second, one core)</h3>")
        for op in dict.fromkeys(p.op for p in prims):
            rows = [(p.algorithm, p.ops_per_sec, p.family) for p in prims if p.op == op]
            out.append(f"<h4>{escape(op)}</h4>" + bar_rows(rows, "/s"))
    hs = [h for h in run.handshakes if h.available]
    if run.handshakes:
        out.append("<h3>TLS 1.3 handshakes</h3>")
        out.append(
            bar_rows(
                [
                    (
                        h.label,
                        h.handshakes_per_sec or 0,
                        "classical" if h.group_kind == "classical" else "pq",
                    )
                    for h in hs
                ],
                "handshakes/s",
            )
        )
        out.append(
            "<table class='grid'><tr><th>Configuration</th><th>Handshakes/s</th><th>Mean</th><th>Client sent</th>"
            "<th>Client received</th><th>Negotiated</th><th>Signature</th></tr>"
            + "".join(
                f"<tr><td>{escape(h.label)}</td><td>{_fmt(h.handshakes_per_sec)}</td><td>{_fmt(h.mean_ms, ' ms', 3)}</td>"
                f"<td>{_fmt(h.client_hello_bytes, ' B')}</td><td>{_fmt(h.server_bytes, ' B')}</td>"
                f"<td>{escape(h.negotiated_group or '-')}</td><td>{escape(h.signature_type or '-')}</td></tr>"
                if h.available
                else f"<tr><td>{escape(h.label)}</td><td colspan='6'>Not available: {escape(h.error or '')}</td></tr>"
                for h in run.handshakes
            )
            + "</table>"
        )
    out.append(
        "<p class='legend'><span class='key'><i style='background:#eb6834'></i>Classical</span>"
        "<span class='key'><i style='background:#2a78d6'></i>Post-quantum or hybrid</span></p>"
    )
    out.append("<h3>Findings</h3>" + _findings(run.findings))
    out.append("<h3>Recommendations</h3>" + _recs(run.recommendations))
    return "".join(out)


CSS = """
html{background:#fff;color-scheme:light}
body{font-family:system-ui,-apple-system,sans-serif;color:#141a2b;background:#fff;margin:0;line-height:1.5}
header{background:#0b1220;color:#eef2ff;padding:28px 40px;border-bottom:4px solid #2a78d6}
header h1{margin:0;font-size:24px} header p{margin:4px 0 0;color:#aab6d3}
main{padding:24px 40px;max-width:980px} h2{margin-top:36px;border-bottom:2px solid #2a78d6;padding-bottom:4px}
h3{margin-top:28px} h4{margin:12px 0 4px;font-size:14px;color:#3d4b66}
.muted{color:#5b6680} svg{width:100%;height:auto} .ax{font-size:11px;fill:#5b6680}
.legend{display:flex;gap:16px;flex-wrap:wrap;font-size:12px;color:#3d4b66;margin-top:4px}
.key i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:6px;vertical-align:-1px}
table{border-collapse:collapse;width:100%;font-size:13px} .kv th{text-align:left;width:240px;color:#3d4b66;font-weight:600;padding:4px 8px 4px 0;vertical-align:top}
.kv td{padding:4px 0} .grid th,.grid td{border:1px solid #dfe4ee;padding:5px 8px;text-align:left}
.grid th{background:#f2f5fb} .tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:16px 0}
.tiles div{background:#f2f5fb;border-radius:8px;padding:10px} .tiles span{display:block;font-size:12px;color:#5b6680}
.tiles b{font-size:18px} .bars td{padding:3px 6px;font-size:13px} .bars td:first-child{width:230px}
.bars td:nth-child(2){width:55%} .bar{height:14px;border-radius:0 4px 4px 0} .num{text-align:right;white-space:nowrap}
.finding{border-left:3px solid #dfe4ee;padding:4px 12px;margin:10px 0} .finding p{margin:2px 0 0;color:#3d4b66}
.sev{font-size:11px;font-weight:700;letter-spacing:.04em}
@media print{header{-webkit-print-color-adjust:exact;print-color-adjust:exact} h2{break-before:page}}
"""


def render_html(test: TestRun | None, pqc: PqcRun | None, product: str = "QuantLock") -> str:
    sections = []
    if test:
        sections.append(_test_section(test))
    if pqc:
        sections.append(_pqc_section(pqc))
    method = (
        "<h2>Method and limits</h2><ul>"
        "<li>All traffic went to the project's own test server on an isolated local network; no external "
        "site was contacted.</li>"
        "<li>Load generator and server share one machine, so absolute numbers depend on this hardware. Compare "
        "runs on the same machine rather than reading the numbers as production capacity.</li>"
        "<li>Latency is measured from the client: from sending the request to receiving the full response.</li>"
        '<li>Values shown as "Not measured" weren\'t available on this host; they are never filled in with '
        "estimates.</li></ul>"
    )
    return (
        f"<!doctype html><html lang='en'><head><meta charset='utf-8'><title>{escape(product)} benchmark report"
        f"</title><style>{CSS}</style></head><body><header><h1>{escape(product)} performance and PQC benchmark</h1>"
        "<p>Website performance, resilience and post-quantum cryptography measurements</p></header><main>"
        + "".join(sections)
        + method
        + "</main></body></html>"
    )


def snapshots_csv(snaps: Sequence[Snapshot]) -> str:
    buf = io.StringIO()
    fields = [
        "t",
        "phase",
        "active_vus",
        "requests",
        "ok",
        "failed",
        "rps",
        "p50_ms",
        "p95_ms",
        "p99_ms",
        "max_ms",
        "mean_ms",
        "target_cpu_pct",
        "target_mem_bytes",
        "target_in_flight",
        "engine_cpu_pct",
        "loop_lag_ms",
    ]
    w = csv.writer(buf)
    w.writerow([*fields, "errors"])
    for s in snaps:
        d = s.model_dump()
        w.writerow(
            [
                *("" if d[f] is None else d[f] for f in fields),
                ";".join(f"{k}={v}" for k, v in s.errors.items()),
            ]
        )
    return buf.getvalue()
