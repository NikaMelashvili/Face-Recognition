# ---- build stage: compile dlib (slow, so it lives in its own cached layer) ----
FROM python:3.11-slim-bookworm AS build

RUN apt-get update && apt-get install -y --no-install-recommends \
        build-essential cmake git \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /wheels
COPY requirements.txt .
RUN pip wheel --no-cache-dir dlib==19.24.6 \
    && pip wheel --no-cache-dir -r requirements.txt

# ---- runtime stage ----
FROM python:3.11-slim-bookworm

# libgl/libglib: required by opencv (pulled in by mediapipe)
RUN apt-get update && apt-get install -y --no-install-recommends \
        libgl1 libglib2.0-0 libgomp1 curl \
    && rm -rf /var/lib/apt/lists/*

COPY --from=build /wheels /wheels
RUN pip install --no-cache-dir --no-index --find-links=/wheels /wheels/*.whl \
    && rm -rf /wheels

WORKDIR /app
COPY *.py ./

ENV PYTHONUNBUFFERED=1 PORT=3200
EXPOSE 3200

HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=5 \
    CMD curl -fs http://localhost:3200/api/health || exit 1

# One worker so the in-memory face cache stays consistent; threads serve
# concurrent HTTP requests and long-lived live-video websockets.
CMD ["sh", "-c", "gunicorn --worker-class gthread --workers 1 --threads ${GUNICORN_THREADS:-16} --timeout 120 --bind 0.0.0.0:${PORT} app:app"]
