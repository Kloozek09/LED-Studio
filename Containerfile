# LED Studio and the Remote for Apple's `container`. How to use it is in INSTALL-APPLE-CONTAINER.md.
# Unlike the Dockerfile it runs as an ordinary user, and on the newest Python.
FROM python:alpine

RUN apk upgrade --no-cache \
 && apk add --no-cache tzdata \
 && python -m pip uninstall -y --root-user-action=ignore pip \
 && rm -rf /usr/local/lib/python3*/ensurepip /root/.cache \
 && addgroup -g 10001 led && adduser -D -H -u 10001 -G led led

# LED Studio uses JSON files. Leave the unused SQLite extension and its
# shared library out of the runtime, keeping Python's other dependencies.
RUN set -eu; \
    deps="$(apk info -R .python-rundeps | tr ' ' '\n' | grep '^so:' | grep -v '^so:libsqlite3\.')"; \
    test -n "$deps"; \
    apk add --no-network --virtual .led-runtime $deps; \
    apk del --no-network .python-rundeps; \
    rm -rf /usr/local/lib/python3*/sqlite3 /usr/local/lib/python3*/lib-dynload/_sqlite3*.so; \
    if apk info -e sqlite-libs; then exit 1; fi; \
    python -c "import bz2, ctypes, hashlib, http.server, json, lzma, ssl, zipfile"

COPY led-studio/ /app/
COPY docker/start.py /start.py

# start.py wants /app/studio/my-effects to link into /data. Made here, so /app can stay read-only to the app.
RUN mv /app/studio/my-effects /app/studio/bundled-effects \
 && rm -f /app/install.sh \
 && ln -s /data/my-effects /app/studio/my-effects \
 && mkdir -p /data && chown led:led /data

ENV LED_STUDIO_DATA=/data \
    LED_STUDIO_CONFIG=/data/config.json \
    LED_STUDIO_LAYOUT=/data/layout.json \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1
# 8080: both pages. 8443: the mobile view over https, which a phone's camera needs (mapping the lights).
EXPOSE 8080 8443
USER 10001:10001
STOPSIGNAL SIGINT
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD ["python", "/start.py", "--healthy"]
ENTRYPOINT ["python", "/start.py"]
