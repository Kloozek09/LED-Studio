> **Stable installation guide.** To test v1.392 beta5 in a separate folder, use the [beta instructions](README.md#try-beta5).

# Run in an Apple container

For a Mac with Apple silicon that is **on the same network as your lights** and stays awake, with Apple's [`container`](https://github.com/apple/container) installed. Docker is not needed.

It was tried with `container` 1.7.1 on macOS 27.2, driving one 400-light Twinkly string.

## Install

1. In a copy of this repository, build the image:

   ```bash
   container system start
   container build --pull -f Containerfile -t led-studio:local .
   ```

2. Make a volume for your data, and give it to the user LED Studio runs as:

   ```bash
   container volume create led-studio-data
   container run --rm -u 0 -v led-studio-data:/data --entrypoint chown led-studio:local 10001:10001 /data
   ```

3. Start it, with your own time zone and home network in place of these. If your Mac's address is `192.168.1.20`, your network is `192.168.1.0/24`.

   ```bash
   container run -d --name led-studio \
     --cap-drop ALL --read-only --tmpfs /tmp -m 512m \
     -e TZ=Europe/London \
     -e LED_STUDIO_FIND_IN=192.168.1.0/24 \
     -p 0.0.0.0:8080:8080 \
     -p 0.0.0.0:8443:8443 \
     -v led-studio-data:/data \
     led-studio:local
   ```

4. On the Mac, open `http://127.0.0.1:8080/studio/` and follow the Setup Wizard. Phones use `http://<the Mac's address>:8080/`.

Anyone on your WiFi can open it until you set a PIN. To keep it to the Mac alone, use `-p 127.0.0.1:8080:8080` instead.

## Finding your lights

The container has a network of its own, and the usual search, a broadcast, does not leave it. With `LED_STUDIO_FIND_IN` set, the search also asks each address in your home network in turn. That needs no extra permissions, and it only happens when the Setup Wizard searches. It takes private networks of up to 256 addresses (`/24`), up to four of them with commas between.

Without it, type each set's address into the Setup Wizard's address box and press **Add**.

## Day to day

| To do this | Run this |
|---|---|
| Start it after the Mac restarts | `container system start`, then `container start led-studio` |
| Stop it | `container stop led-studio` |
| See what it is saying | `container logs led-studio` |
| Forgot a PIN | `container exec led-studio python /app/server.py --clear-pin` |

Leave the port set to 8080 on LED Studio's Advanced page.

## Update

Fetch the new version of this repository and build the image again (step 1). Then remove the old container and start a new one (step 3):

```bash
container stop led-studio
container rm led-studio
```

Your setup and effects are in the `led-studio-data` volume, so they are kept.

## Remove

```bash
container stop led-studio
container rm led-studio
container volume delete led-studio-data
```

The last line deletes your setup and effects.
