import os
import shutil

import pytest

# Tests need a real OpenSSL >= 3.5 CLI. macOS's /usr/bin/openssl is LibreSSL,
# so locally point OPENSSL_BIN at Homebrew's openssl@3.
# Tests own their token, regardless of the environment they run in.
os.environ["SCANNER_API_TOKEN"] = "t" * 48
_brew = "/opt/homebrew/opt/openssl@3/bin/openssl"
if "OPENSSL_BIN" not in os.environ and os.path.exists(_brew):
    os.environ["OPENSSL_BIN"] = _brew


@pytest.fixture(scope="session")
def openssl_bin() -> str:
    path = os.environ.get("OPENSSL_BIN", "openssl")
    if shutil.which(path) is None and not os.path.exists(path):
        pytest.fail(f"OpenSSL binary not found: {path}")
    return path
