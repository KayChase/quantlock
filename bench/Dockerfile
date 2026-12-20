# Same base as the scanner: Debian 13 ships OpenSSL 3.5 with ML-KEM, ML-DSA and the
# hybrid TLS groups the PQC benchmark measures.
FROM python:3.12-slim-trixie AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY pyproject.toml ./
COPY bench ./bench
RUN pip install --upgrade "pip==26.3" && pip install .

FROM base AS dev
RUN pip install ".[dev]"
COPY tests ./tests
CMD ["uvicorn", "bench.api:app", "--host", "0.0.0.0", "--port", "8100"]

# The load engine + PQC benchmark (API on 8100).
FROM base AS engine
RUN useradd --system --uid 10001 --no-create-home bench && mkdir -p /data && chown bench /data
USER bench
EXPOSE 8100
CMD ["uvicorn", "bench.api:app", "--host", "0.0.0.0", "--port", "8100", "--no-access-log"]

# The local test server: the only thing the engine sends traffic to.
FROM base AS target
RUN useradd --system --uid 10001 --no-create-home target
USER target
EXPOSE 8200
CMD ["python", "-m", "bench.target"]
