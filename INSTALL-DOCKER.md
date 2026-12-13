# Test LED Studio v1.392 BETA5 with Docker

Use a fresh copy of this repository. Open the folder containing `compose.yaml` and set the time zone in that file. The beta builds from the source in this folder and stores its settings and effects in `led-studio-beta-data`.

```sh
docker compose up -d --build
```

Open Studio at `http://localhost:18080/studio/` and use `https://<server-address>:18443/` on your phone for camera mapping. Avoid controlling the same device from two installations at once.

## Network

Linux uses the host network for discovery. On Docker Desktop, remove the `network_mode: host` line and uncomment the `ports` section. If discovery fails, enter the device address in the Setup Wizard. Govee also needs UDP port 4002 for replies.

## Stop or update

- Read the log with `docker compose logs --tail 100`.
- Stop the beta with `docker compose down`. This keeps the data folder.
- To update, back up the data folder, update the source and run `docker compose up -d --build` again.
