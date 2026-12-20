"""Command-line scanner.

scan example.com                 # full scan, JSON to stdout (evidence summarized)
scan example.com --evidence      # include raw handshake output
scan example.com --profile quick
scan --self-test                 # report this machine's OpenSSL + PQ support
"""

import argparse
import json
import sys

from app.config import get_settings
from app.engine import Scanner
from app.openssl import available_pq_groups, get_info


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="scan", description="Passive TLS / PQC readiness scan")
    parser.add_argument("hostname", nargs="?")
    parser.add_argument("--port", type=int, default=443)
    parser.add_argument("--profile", choices=["quick", "full"], default="full")
    parser.add_argument("--evidence", action="store_true", help="Include raw tool output")
    parser.add_argument(
        "--self-test",
        action="store_true",
        help="Report the local OpenSSL build and PQ group support",
    )
    args = parser.parse_args(argv)
    settings = get_settings()

    if args.self_test:
        info = get_info(settings.openssl_bin)
        print(
            json.dumps(
                {
                    "openssl_version": info.version_string,
                    "openssl_meets_minimum": info.meets_minimum,
                    "pq_groups_available": available_pq_groups(settings.openssl_bin),
                },
                indent=2,
            )
        )
        return 0
    if not args.hostname:
        parser.error("hostname is required")

    result = Scanner(settings).scan(args.hostname, args.port, args.profile)
    data = result.model_dump(mode="json")
    if not args.evidence:
        # Keep the IDs (findings reference them) but drop the bulky raw output.
        data["evidence"] = [{k: v for k, v in e.items() if k != "output"} for e in data["evidence"]]
    json.dump(data, sys.stdout, indent=2)
    print()
    return 2 if result.status == "invalid" else 0


if __name__ == "__main__":
    sys.exit(main())
