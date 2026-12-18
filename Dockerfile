# LED Studio and the Remote in a container. How to use it is in INSTALL-DOCKER.md.
FROM python:3.12-alpine

# The newest fixes for what the base image comes with. pip is not needed here, so it goes.
# Time zones, so that timers fire at the local time given in TZ.
RUN apk upgrade --no-cache \
 && apk add --no-cache tzdata \
 && python -m pip uninstall -y --root-user-action=ignore pip \
 && rm -rf /usr/local/lib/python3*/ensurepip /root/.cache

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

# The effects that come with it are kept aside: start.py copies them into the data folder, where the ones you
# make are kept too, so that nothing of yours is inside the container itself.
RUN mv /app/studio/my-effects /app/studio/bundled-effects && rm -f /app/install.sh

# Everything that is yours (your lights' setup, effects, scenes, settings, logs) lives in /data.
ENV LED_STUDIO_DATA=/data \
    LED_STUDIO_CONFIG=/data/config.json \
    LED_STUDIO_LAYOUT=/data/layout.json \
    PYTHONUNBUFFERED=1
VOLUME /data
# 8080: both pages. 8443: the mobile view over https, which a phone's camera needs (mapping the lights).
EXPOSE 8080 8443

# Python stops cleanly on this signal even as the container's first program.
STOPSIGNAL SIGINT
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD ["python", "/start.py", "--healthy"]
ENTRYPOINT ["python", "/start.py"]
