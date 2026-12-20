# Debian 13 (trixie) ships OpenSSL 3.5.x, the first release with native ML-KEM
# hybrid TLS groups, so we don't need to compile OpenSSL ourselves.
FROM python:3.12-slim-trixie AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
      libpango-1.0-0 libpangoft2-1.0-0 libharfbuzz0b fontconfig fonts-inter fonts-dejavu-core \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY pyproject.toml ./
COPY app ./app
# Upgrade pip first: the base image ships an old pip with known CVEs.
RUN pip install --upgrade "pip==26.3" && pip install .

# Fail the build if OpenSSL is too old or can't really do a PQ hybrid handshake.
COPY scripts/verify_openssl.py /tmp/verify_openssl.py
RUN python -I /tmp/verify_openssl.py && rm /tmp/verify_openssl.py

# ---- dev/test image: adds test tooling ----
FROM base AS dev
RUN pip install ".[dev]"
COPY tests ./tests
CMD ["uvicorn", "app.api:app", "--host", "0.0.0.0", "--port", "8000", "--reload"]

# ---- production image ----
FROM base AS prod
RUN useradd --system --uid 10001 --no-create-home scanner
USER scanner
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/livez',timeout=2).status==200 else 1)"
CMD ["uvicorn", "app.api:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
