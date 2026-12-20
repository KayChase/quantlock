from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

# OpenSSL 3.5 is the first release with native ML-KEM hybrid TLS groups.
MIN_OPENSSL = (3, 5, 0)

# Hybrid groups we probe for. Pure ML-KEM groups are excluded on purpose: hybrids
# are what browsers and CDNs actually deploy, and they keep classical security
# if ML-KEM is ever broken.
PQ_HYBRID_GROUPS: tuple[str, ...] = (
    "X25519MLKEM768",
    "SecP256r1MLKEM768",
    "SecP384r1MLKEM1024",
)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="", env_file=".env", extra="ignore")

    scanner_api_token: str = Field(min_length=32)
    openssl_bin: str = "openssl"
    connect_timeout_s: float = 10.0
    max_retries: int = 1
    per_target_concurrency: int = 4
    max_concurrent_scans: int = 4
    max_cipher_probes: int = 40
    # Mail servers greet slowly (and some tarpit), so SMTP probes get longer.
    smtp_timeout_s: float = 20.0
    smtp_per_target_concurrency: int = 2
    # Name we announce in EHLO. Must be a plausible hostname or some servers hang up.
    smtp_ehlo_name: str = "pqc-readiness-scanner.example"
    # Known-good mail server used to tell "target unreachable" from "our port 25 is blocked".
    smtp_egress_probe_host: str = "gmail-smtp-in.l.google.com"
    certspotter_api_key: str | None = None
    # Worker only: direct Postgres connection (bypasses RLS; never give this to the web app).
    database_url: str | None = None
    job_target_concurrency: int = 3  # targets scanned at once within one org job
    max_mx_per_domain: int = 5


@lru_cache
def get_settings() -> Settings:
    return Settings()  # required values come from the environment
