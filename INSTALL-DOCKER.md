# Run in Docker

For a computer that is **on the same network as your lights**, stays switched on, and has Docker with Docker Compose. A Linux computer is best, because there the container can use the computer's own network.

The image supports AMD64, ARM64 and ARMv7, including Raspberry Pis. Each build checks that the pages load and effects appear in the data folder. Tests use simulated lights.

The default image for new and existing installations is `ghcr.io/kloozek09/led-studio:latest`. It now follows the public beta. To stay on this specific build, change `:latest` to `:v1.392-BETA8` in `compose.yaml`.

## Install

1. Make a folder for it and fetch the compose file:

   ```bash
   mkdir led-studio && cd led-studio
   curl -L -o compose.yaml https://raw.githubusercontent.com/Kloozek09/LED-Studio/main/compose.yaml
   ```

2. Open `compose.yaml` and change `TZ` to your own time zone (for example `America/New_York`), so that timers fire at the right time of day.

3. Start it:

   ```bash
   docker compose up -d
   ```

4. In a browser, open `http://<that computer's address>:8080/studio/`. Its Setup Wizard tells you what to do in your lights' own app, then finds them.

Phones use `http://<that computer's address>:8080/`. Add it to the home screen.

Everything that is yours (your lights' setup, effects, scenes, settings and logs) is kept in the `led-studio-data` folder next to `compose.yaml`, not inside the container, so it survives updates.

Without a compose file, this one command does the same on a Linux computer (put your own time zone in it):

```bash
docker run -d --name led-studio --network host --restart unless-stopped -e TZ=Europe/London -v "$PWD/led-studio-data:/data" ghcr.io/kloozek09/led-studio:latest
```

## The network

- **On a Linux computer** the compose file puts the container on the computer's own network (`network_mode: host`). Nothing more is needed: it can search for your lights and reach them.
- **On Docker Desktop (Windows or Mac)**, or if you would rather not use the host's network: in `compose.yaml`, take out the `network_mode: host` line and remove the `#` from the `ports` lines (8443 is the mobile view over https, which a phone's camera needs for mapping the lights). The container can then still reach your lights, but its search cannot see them. In the Setup Wizard, type each set's address into the address box and press **Add** instead. Or add your home network to the `environment` lines, such as `- LED_STUDIO_FIND_IN=192.168.1.0/24`, and the search asks each address in it (tried with Apple's `container`, not yet with Docker Desktop). With `ports`, leave the port set to 8080 on LED Studio's Advanced page.
- **Hue and Govee lights** need nothing more on the host's network. With `ports` instead: a Hue bridge is found by typing its address in the Setup Wizard. A Govee light sends its answers to this computer on UDP port 4002, so add `- "4002:4002/udp"` under `ports` and type the light's address in the Setup Wizard (not yet tried on Docker Desktop).

- **Updating an older setup that uses `ports`:** add `- "8443:8443"` beside the `8080` line, or mapping the lights with a phone's camera will not open. Keep both numbers as they are on both sides: the page sends phones to port 8443.

## With Home Assistant

- **Home Assistant running in Docker:** run this beside it on the same computer. You can paste the `led-studio` service from `compose.yaml` into the compose file you already use.
- **Home Assistant OS:** it only runs containers that are packaged as add-ons, and LED Studio is not available as an add-on yet.

LED Studio stays a page of its own; it does not add your lights to Home Assistant.

## Day to day

| To do this | Run this (in the folder with `compose.yaml`) |
|---|---|
| Restart it | `docker compose restart` |
| Stop it | `docker compose stop` |
| See what it is saying | `docker compose logs --tail 50`, or the files in `led-studio-data/logs` |
| Forgot a PIN | `docker compose exec led-studio python /app/server.py --clear-pin` |
| Cannot reach it after changing a port | `docker compose exec led-studio python /app/server.py --reset-ports`, then restart it |

## If something does not work

In LED Studio, open **Advanced** and press **Download report**, and send that file when asking for help. It says what the server has been doing, errors included, and holds no PINs or passwords. Remove personal and network details before posting it publicly.

If LED Studio will not open at all, send the files in `led-studio-data/logs` and what this prints:

```bash
docker compose logs --tail 100
```

## Update

Back up your data folder and keep your existing `compose.yaml`. If you ran BETA8 with the separate test setup, keep its `./led-studio-beta-data:/data` mount and ports 18080 and 18443. To use the published image in that file, remove the `build: .` line and set `image: ghcr.io/kloozek09/led-studio:latest`.

```bash
docker compose pull
docker compose up -d
```

Effects that come with a new version are added; the ones you have changed or deleted are left as they are.

## Remove

```bash
docker compose down
```

Then delete the folder. Deleting `led-studio-data` deletes your setup and effects.
