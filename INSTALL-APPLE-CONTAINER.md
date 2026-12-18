> **LED Studio v1.392 BETA8** uses a separate container, volume and host ports.

# Run in an Apple container

For a Mac with Apple silicon that is **on the same network as your lights** and stays awake, with Apple's [`container`](https://github.com/apple/container) installed. Docker is not needed.

An earlier build was tried with `container` 1.7.1 on macOS 27.2, driving one 400-light Twinkly string.

## Install

1. Start the container service with `container system start`. To use the prebuilt image, substitute `ghcr.io/kloozek09/led-studio:v1.392-BETA8-apple` for `led-studio-beta:v1.392-BETA8` in steps 2 and 3.

   To build locally instead, download the [BETA8 source ZIP](https://github.com/Kloozek09/LED-Studio/releases/download/v1.392-BETA8/LED-Studio-v1.392-BETA8-Source.zip), extract it and run these commands in the folder containing `Containerfile`.

   ```bash
   container build --pull -f Containerfile -t led-studio-beta:v1.392-BETA8 .
   ```

2. Make a volume for your data, and give it to the user LED Studio runs as:

   ```bash
   container volume create led-studio-beta-data
   container run --rm -u 0 -v led-studio-beta-data:/data --entrypoint chown led-studio-beta:v1.392-BETA8 10001:10001 /data
   ```

3. Start it, with your own time zone and home network in place of these. If your Mac's address is `192.168.1.20`, your network is `192.168.1.0/24`.

   ```bash
   container run -d --name led-studio-beta \
     --cap-drop ALL --read-only --tmpfs /tmp -m 512m \
     -e TZ=Europe/London \
     -e LED_STUDIO_FIND_IN=192.168.1.0/24 \
     -e LED_STUDIO_PORT=18080 -e LED_STUDIO_SECURE_PORT=18443 \
     -p 0.0.0.0:18080:18080 \
     -p 0.0.0.0:18443:18443 \
     -v led-studio-beta-data:/data \
     led-studio-beta:v1.392-BETA8
   ```

4. On the Mac, open `http://127.0.0.1:18080/studio/` and follow the Setup Wizard. Phones use `http://<the Mac's address>:18080/`.

Anyone on your WiFi can open it until you set a PIN. For access from the Mac alone, use `-p 127.0.0.1:18080:18080` and `-p 127.0.0.1:18443:18443`.

## Finding your lights

The container has a network of its own, and the usual search, a broadcast, does not leave it. With `LED_STUDIO_FIND_IN` set, the search also asks each address in your home network in turn. That needs no extra permissions, and it only happens when the Setup Wizard searches. It takes private networks of up to 256 addresses (`/24`), up to four of them with commas between.

Without it, type each set's address into the Setup Wizard's address box and press **Add**.

## Day to day

| To do this | Run this |
|---|---|
| Start it after the Mac restarts | `container system start`, then `container start led-studio-beta` |
| Stop it | `container stop led-studio-beta` |
| See what it is saying | `container logs led-studio-beta` |
| Forgot a PIN | `container exec led-studio-beta python /app/server.py --clear-pin` |

Keep the ports at 18080 and 18443 so the phone opens the correct address for camera mapping.

## Update

Back up your data volume. Choose the new image tag or build the new source as in step 1. Then remove the old container and start a new one (step 3):

```bash
container stop led-studio-beta
container rm led-studio-beta
```

Your setup and effects are in the `led-studio-beta-data` volume, so they are kept.

## Remove

```bash
container stop led-studio-beta
container rm led-studio-beta
container volume delete led-studio-beta-data
```

The last line deletes your setup and effects.
