"""Settings and the hard limits every test is held to."""

from __future__ import annotations

from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="", extra="ignore")

    bench_api_token: str = Field(min_length=32)
    # Fixed by deployment, never by a request: the only host that ever gets traffic.
    bench_target_url: str = "http://bench-target:8200"
    data_dir: str = "/data"
    openssl_bin: str = "openssl"

    # Hard limits. Requests above these are rejected, not clamped, so nobody is
    # surprised by a test that silently ran smaller than they asked for.
    max_vus: int = 500
    max_duration_s: int = 600
    max_rps: int = 5000
    max_breaking_point_s: int = 900
    request_timeout_s: float = 10.0
    # Safety stop: a run whose generator falls this far behind (event-loop lag)
    # is measuring the load generator, not the server.
    max_loop_lag_ms: float = 500.0


@lru_cache
def get_settings() -> Settings:
    return Settings()
