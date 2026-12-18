# Test LED Studio v1.392 BETA8 with Docker

The BETA8 image supports 64-bit PCs, ARM64 and ARMv7. Pull this version with `docker pull ghcr.io/kloozek09/led-studio:v1.392-BETA8`. Use `ghcr.io/kloozek09/led-studio:beta` to follow future betas.

Download and extract the [BETA8 source ZIP](https://github.com/Kloozek09/LED-Studio/releases/download/v1.392-BETA8/LED-Studio-v1.392-BETA8-Source.zip). Open the folder containing `compose.yaml` and set the time zone in that file. To use the downloaded image, remove `build: .` and set `image: ghcr.io/kloozek09/led-studio:v1.392-BETA8` in that file. Run `docker compose up -d`. The beta keeps its settings and effects in `led-studio-beta-data`.

To build the image yourself, keep the original Compose file and run the command below.

```sh
docker compose up -d --build
```

Open Studio at `http://localhost:18080/studio/` and use `https://<server-address>:18443/` on your phone for camera mapping. Avoid controlling the same device from two installations at once.

## Network

Linux uses the host network for discovery. On Docker Desktop, remove the `network_mode: host` line and uncomment the `ports` section. If discovery fails, enter the device address in the Setup Wizard. Govee also needs UDP port 4002 for replies.

## Stop or update

- Read the log with `docker compose logs --tail 100`.
- Stop the beta with `docker compose down`. This keeps the data folder.
- To update, back up the data folder, then update the image tag and run `docker compose pull && docker compose up -d`. For local builds, update the source and run `docker compose up -d --build` again.
