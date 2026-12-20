import pytest
from pydantic import ValidationError

from bench.config import Settings
from bench.engine import LimitError, check_limits
from bench.guard import TargetNotAllowedError, check_target
from bench.models import BreakingPointConfig, LoadConfig

S = Settings(bench_api_token="t" * 32)


@pytest.mark.parametrize(
    "url",
    [
        "http://127.0.0.1:8200",
        "http://10.1.2.3:80",
        "http://192.168.0.5:8200",
        "http://localhost:8200",
    ],
)
def test_private_targets_allowed(url: str) -> None:
    check_target(url)


@pytest.mark.parametrize(
    "url",
    [
        "http://8.8.8.8",
        "http://example.com",
        "https://127.0.0.1:8200",
        "http://127.0.0.1:8200/path",
        "http://user:pw@127.0.0.1",
        "ftp://127.0.0.1",
        "http://[2001:4860:4860::8888]",
    ],
)
def test_public_or_odd_targets_refused(url: str) -> None:
    with pytest.raises(TargetNotAllowedError):
        check_target(url)


def test_configs_only_accept_known_endpoints() -> None:
    with pytest.raises(ValidationError):
        LoadConfig(endpoints={"https://example.com/": 100})
    with pytest.raises(ValidationError):
        LoadConfig(endpoints={"/static": 0})
    assert LoadConfig(endpoints={"/static": 5, "/api/io": 0}).endpoints == {"/static": 5}


def test_configs_reject_nonsense() -> None:
    with pytest.raises(ValidationError):
        LoadConfig(duration_s=10, ramp_up_s=10)
    with pytest.raises(ValidationError):
        BreakingPointConfig(start_vus=50, max_vus=50)
    with pytest.raises(ValidationError):
        BreakingPointConfig(degradation_factor=3, critical_factor=2)
    with pytest.raises(ValidationError):
        LoadConfig.model_validate(
            {"mode": "load", "target": "http://example.com"}
        )  # no URL field exists


def test_hard_limits_reject_rather_than_clamp() -> None:
    with pytest.raises(LimitError):
        check_limits(LoadConfig(vus=501), S)
    with pytest.raises(LimitError):
        check_limits(LoadConfig(duration_s=601), S)
    with pytest.raises(LimitError):
        check_limits(LoadConfig(rate_limit_rps=5001), S)
    with pytest.raises(LimitError):
        check_limits(
            BreakingPointConfig(start_vus=1, step_vus=1, max_vus=200, step_duration_s=60), S
        )
    check_limits(LoadConfig(vus=500, duration_s=600, rate_limit_rps=5000), S)
