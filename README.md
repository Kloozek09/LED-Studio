[![Latest release][release-badge]][release]
[![Container image][image-badge]][image]
[![Trivy scan][scan-badge]][scan]
[![License: MIT with the Commons Clause][license-badge]][license]
[![Reddit: r/LEDstudio][reddit-badge]][reddit]
[![Support on Ko-fi][kofi-badge]][kofi]

❤️If you enjoy this consider chipping in so i can buy more lights to test! https://ko-fi.com/kloozek09 ❤️

# Join on reddit! Share your effects, make requests, point out any bugs or features that could be altered to make life easier  - https://www.reddit.com/r/LEDstudio/

# [Download LED Studio v1.392 BETA8][release]

**Beta versions are now the main releases of LED Studio.** Choose Latest on GitHub or pull the default Docker image to get the current beta. [See what changed in BETA8](https://github.com/Kloozek09/LED-Studio/releases/tag/v1.392-BETA8) or [browse older versions](https://github.com/Kloozek09/LED-Studio/releases).

- **Paint directly on your lights.** Hide the tree in front of a window, paint the window frame and bring the tree back into view.
- **Try 60 new layers.** Fit 30 outline effects to windows and doorways and 30 curtain effects to grids. Bend a line around an arch or rotate a projection plane to sweep across the yard.
- **Set the frame rate for each Twinkly controller.** Start at the recommended 20 FPS. Choose from 9 to 40 FPS in Studio or on your phone.
- **Search presets on your phone** and open a device or scene with one tap.
- **Exclude LEDs** to keep the stretch of lights between windows dark during playback.

**Compatibility**

- Twinkly Gen 2 controllers, including 3D mapping.
- Twinkly Gen 1 controllers (experimental). Controllers using UDP v1 can stream up to 255 LEDs.
- Twinkly Pro controllers (experimental). For supported setups, enable compatibility mode in the Twinkly Pro app.
- Philips Hue lights through a Hue Bridge with an entertainment area.
- Govee lights that support LAN Control.

**This is just the start. The plan is to bring in more ecosystems so you can control more of your lights from one server.**

# LED Studio and Remote

Make your own light effects on a computer and play them from a phone.

- **LED Studio** at `http://<server>:8080/studio/` lets you map your lights, design effects in 2D or 3D and schedule playback.
- **Remote** at `http://<server>:8080/` lets you choose what plays from any phone on your WiFi.
- **Secure Remote** at `https://<server>:8443/` lets you use the phone's camera to map lights.

Replace `<server>` with your computer's address. You can change the ports in **Advanced**.

<p><img src="docs/beta8/yard.png" alt="The BETA8 Effect Wizard showing a holiday yard, Christmas tree and snowman on two window curtains, and the timeline for each layer" width="100%"></p>

<p>
  <img src="docs/beta8/effects.png" alt="Previewing Christmas presets on a mapped tree" width="49%">
  <img src="docs/beta8/layers.png" alt="Choosing Christmas layers for a light curtain and marking favorites" width="49%">
</p>
<p>
  <img src="docs/beta8/paint.png" alt="Painting a rainbow heart directly on a 400-LED curtain in Draw in 2D" width="49%">
  <img src="docs/beta8/projection.png" alt="Tilting the projection plane to sweep diagonally across a tree" width="49%">
</p>
<p>
  <img src="docs/beta8/playlists.png" alt="Adding tree presets to the Winter evenings playlist" width="49%">
  <img src="docs/beta8/devices.png" alt="Checking the map and the frame rate of each simulated Twinkly controller" width="49%">
</p>

<p>
  <img src="docs/beta8/search.png" alt="Searching for Snow on the Remote while Snow Globe plays" width="24%">
  <img src="docs/beta8/adjust.png" alt="Changing the colors and timing of Gift Wrap on a phone" width="24%">
  <img src="docs/beta8/gear.png" alt="Setting a Twinkly controller to the recommended 20 FPS" width="24%">
  <img src="docs/beta8/exclude.png" alt="Selecting LEDs 50 through 74 for exclusion" width="24%">
</p>

What changed in each version is in the [changelog](CHANGELOG.md).

## Set it up

Install LED Studio on a computer, home server or Raspberry Pi connected to the same network as your lights. Leave it running while the lights play. **Back up your setup before updating.** The Windows installer and the Linux and macOS update commands use your existing installation.

1. Get the [latest beta][release] for your computer.
   - **Windows** — Extract [LED-Studio-v1.392-BETA8-Windows-Setup.zip][windows] and run the setup program inside. [Windows guide](INSTALL-WINDOWS.md)
   - **Mac** — Unpack [LED-Studio-v1.392-BETA8-macOS.tar.gz][mac] in your home folder and run `bash install.sh` in the `led-studio` folder. [Mac guide](INSTALL-MAC.md)
   - **Linux (Ubuntu, Debian, Raspberry Pi)** — Unpack [LED-Studio-v1.392-BETA8-Linux.tar.gz][linux] and run `bash install.sh` in the `led-studio` folder. [Linux guide](INSTALL-LINUX.md)
   - **Docker** — Download [compose.yaml](https://raw.githubusercontent.com/Kloozek09/LED-Studio/main/compose.yaml), set your time zone and run `docker compose up -d`. [Docker guide](INSTALL-DOCKER.md)
   - **Apple container (Apple silicon)** — Use `ghcr.io/kloozek09/led-studio:v1.392-BETA8-apple`. [Apple container guide](INSTALL-APPLE-CONTAINER.md) - I have no way of testing Mac/Apple builds myself, please let me know if you have issues.
2. Open LED Studio. The Setup Wizard walks you through the steps in your lights' own app, finds the controllers and reads their maps where available.

Already installed? Follow the update section in your platform's guide, then refresh any open Studio and Remote tabs. Look for **v1.392 BETA8** at the bottom left in Studio and beside the power button on your phone.

### Run from source

To try the beta separately, extract the [source ZIP][source] into a new folder. Open a terminal in the folder containing `led-studio` and run `python3 led-studio/server.py --port 18080 --secure-port 18443`. On Windows, use `py -3` in place of `python3`. Keep the terminal open and visit `http://localhost:18080/studio/`. Only one installation should control a given light at a time.

## On a Raspberry Pi

A Pi 3 or newer running Raspberry Pi OS or Ubuntu makes a small, quiet server. Use a network cable if you can. For a new installation, run these commands on the Pi.

```bash
cd ~
wget -O LED-Studio-v1.392-BETA8-Linux.tar.gz https://github.com/Kloozek09/LED-Studio/releases/download/v1.392-BETA8/LED-Studio-v1.392-BETA8-Linux.tar.gz
tar -xzf LED-Studio-v1.392-BETA8-Linux.tar.gz
cd led-studio
bash install.sh
```

Open the Studio address printed by the installer on a computer on the same network. After setup, the Pi needs no screen. Feedback from real Pi installations is welcome. More in the [Linux guide](INSTALL-LINUX.md).

## Use it

- **Make an effect.** Open the Effect Wizard, choose a starting point, adjust the layers and press **Save**. Use **Draw in 2D** to paint on specific LEDs.
- **Play it.** Leave Studio open on the computer while it prepares the effects. On your phone, tap the device or scene at the top, choose what to control and tap a preset.
- **Add more lights.** Run the Setup Wizard again. Use the Scene Builder to place lights together in one view, or Sync to play separate scenes in step.
- **Adjust a device.** In Studio, open **Devices** to change Twinkly FPS or **Tools** to exclude LEDs. On your phone, open the device menu and tap the gear beside a device.
- **Map your lights with a phone.** Open **Settings → Map lights** on the Remote. Use the secure address on port 8443 so your browser can access the camera. Check that the address is your own server before accepting its self-signed certificate. Connect the phone to your home WiFi.
- **Keep it private.** Set a PIN for the Remote under **Mobile view**. Use **Preset Protection** to require a PIN for deletions.

## If something does not work

Open **Advanced** and press **Download report**. If Studio won't open, check the `logs` folder shown in your installation guide. When [reporting an issue](https://github.com/Kloozek09/LED-Studio/issues/new), include the version, controller model and what you saw. Remove personal and network details before posting a report.

<p><img src="docs/beta8/report.png" alt="Download report on the Advanced page in LED Studio" width="45%"></p>

To use your own domain, VPN name or proxy, add it under **Advanced → Other names this server is opened by**. You can also use `--hosts that.name` or set `LED_STUDIO_HOSTS`.

## License

LED Studio is free to use, change and share. The license prohibits selling it on its own or as part of a product or service whose value comes mainly from LED Studio. The full terms are in [LICENSE](LICENSE) (the MIT license with the Commons Clause).

<!-- Where the badges at the top come from, and where they lead -->
[release]: https://github.com/Kloozek09/LED-Studio/releases/latest
[release-badge]: https://img.shields.io/github/v/release/Kloozek09/LED-Studio?label=latest
[image]: https://github.com/Kloozek09/LED-Studio/actions/workflows/docker.yml
[image-badge]: https://github.com/Kloozek09/LED-Studio/actions/workflows/docker.yml/badge.svg?branch=main
[scan]: https://github.com/Kloozek09/LED-Studio/actions/workflows/scan.yml
[scan-badge]: https://github.com/Kloozek09/LED-Studio/actions/workflows/scan.yml/badge.svg?branch=main
[license]: LICENSE
[license-badge]: https://img.shields.io/badge/license-MIT%20%2B%20Commons%20Clause-blue
[reddit]: https://www.reddit.com/r/LEDstudio/
[reddit-badge]: https://img.shields.io/badge/reddit-r%2FLEDstudio-FF4500?logo=reddit&logoColor=white
[kofi]: https://ko-fi.com/kloozek09
[kofi-badge]: https://img.shields.io/badge/Ko--fi-support-FF5E5B?logo=kofi&logoColor=white
[windows]: https://github.com/Kloozek09/LED-Studio/releases/download/v1.392-BETA8/LED-Studio-v1.392-BETA8-Windows-Setup.zip
[linux]: https://github.com/Kloozek09/LED-Studio/releases/download/v1.392-BETA8/LED-Studio-v1.392-BETA8-Linux.tar.gz
[mac]: https://github.com/Kloozek09/LED-Studio/releases/download/v1.392-BETA8/LED-Studio-v1.392-BETA8-macOS.tar.gz
[source]: https://github.com/Kloozek09/LED-Studio/releases/download/v1.392-BETA8/LED-Studio-v1.392-BETA8-Source.zip
