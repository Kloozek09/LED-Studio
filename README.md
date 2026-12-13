[![Latest release][release-badge]][release]
[![Container image][image-badge]][image]
[![Trivy scan][scan-badge]][scan]
[![License: MIT with the Commons Clause][license-badge]][license]
[![Reddit: r/LEDstudio][reddit-badge]][reddit]
[![Support on Ko-fi][kofi-badge]][kofi]

❤️If you enjoy this consider chipping in so i can buy more lights to test! https://ko-fi.com/kloozek09 ❤️

# Join on reddit! Share your effects, make requests, point out any bugs or features that could be altered to make life easier  - https://www.reddit.com/r/LEDstudio/

# Check the beta! **https://github.com/Kloozek09/LED-Studio/tree/beta#readme**

- Experimental twinkly gen1 support
- Twinkly pro controller support reported as working - Must enable compatibility mode on the controller in the twinkly pro app.
- Exclude LED's feature to disable leds on a strand if for example you run one strand across windows and don't want the in-between leds to be included.

**Compatibility**
- Twinkly Gen2 controllers (includes 3d mapping)
- Twinkly pro controllers (must enable compatibility mode for the controller in the twinkly pro app.
- Philips Hue, through a Hue bridge
- Govee lights that are LAN control capable.

**This is just the start. The plan is to bring in more ecosystems providing widespread compatibility under one server.**


# LED Studio and Remote

Make your own light effects on a PC and play them from a phone.

Port's can be changed in the advanced tab.
- **LED Studio**, at `http://<server>:8080/studio/`: design effects on a 3D view of your lights.
- **Remote**, at `http://<server>:8080/`: choose what the lights play, from any phone on your WiFi.
- **Secure Remote**, at `https://<server>:8443/`: Required for the camera to work if mapping lights via LED Studio.


<p><img src="docs/effect-wizard.png" alt="The Effect Wizard with an effect for a whole house open: the lights in 3D above, and below them a timeline of twenty-two layers, each on its own sets of lights" width="100%"></p>

<p><img src="docs/tour.png" alt="Six more screens: choosing an effect in the Effect Wizard with each one shown moving, Playlists, the new presets, the Scene Builder, the Schedule, and My effects" width="100%"></p>

<p><img src="docs/whats-new.png" alt="Six of the newer screens: the Mobile view page with a QR code for the phone, step 3 of the Setup Wizard, choosing which map a scene uses on the Devices page, warm white on a Kelvin scale, the Water Drops effect, and Add a layer with its groups folded" width="100%"></p>

<p><img src="docs/phone-tour.png" alt="Eight phone screens: the mobile view playing a playlist, then mapping the lights with the phone's camera, from the notice and the start screen through filming a pass to the finished 3D map" width="100%"></p>

What changed in each version is in the [changelog](CHANGELOG.md).

## Set it up

Must be installed on a computer, server, raspberry PI(3 or better recommended), that is connected to the same networks as the lights you would like to control. Data is streamed in real time so whatever you are hosting on needs to remain turned on for it to run. 

1. Get the download for your computer from the [downloads page](https://github.com/Kloozek09/LED-Studio/releases/latest), and install it:
   - **Windows:** download `LED-Studio-Windows-Setup.zip`, open it, and run the setup program inside. More in [INSTALL-WINDOWS.md](INSTALL-WINDOWS.md).
   - **Mac:** download `LED-Studio-macOS.tar.gz`, unpack it in your home folder, and run `bash install.sh` in the `led-studio` folder. More in [INSTALL-MAC.md](INSTALL-MAC.md).
   - **Linux (Ubuntu, Debian, Raspberry Pi):** download `LED-Studio-Linux.tar.gz`, unpack it, and run `bash install.sh` in the `led-studio` folder. More in [INSTALL-LINUX.md](INSTALL-LINUX.md).
   - **Docker:** fetch `compose.yaml` and run `docker compose up -d` (the image is `ghcr.io/kloozek09/led-studio`). More in [INSTALL-DOCKER.md](INSTALL-DOCKER.md).
   - **Apple container (Mac with Apple silicon, no Docker):** build it from the `Containerfile`. More in [INSTALL-APPLE-CONTAINER.md](INSTALL-APPLE-CONTAINER.md).
2. Open LED Studio. Its Setup Wizard tells you what to do in your lights' own app, then finds them and reads their map.

## On a Raspberry Pi

A Raspberry Pi is a good device to host on small, quiet and always on. A **Pi 3 or newer** is recommended, running Raspberry Pi OS or Ubuntu, on a network cable if you can. On the Pi, in a terminal:

```bash
cd ~
wget -O LED-Studio-Linux.tar.gz https://github.com/Kloozek09/LED-Studio/releases/latest/download/LED-Studio-Linux.tar.gz
tar -xzf LED-Studio-Linux.tar.gz
cd led-studio
bash install.sh
```

It prints two addresses. Open the LED Studio one from a PC on the same network and follow its Setup Wizard; the Pi needs no screen after that. It was built and tested on Windows and Ubuntu and has not yet been confirmed on a real Pi, so please say how it goes. More in [INSTALL-LINUX.md](INSTALL-LINUX.md).

## Use it

- **Make an effect:** Open the Effect Wizard in LED Studio, pick a starting point, change the layers, and press Save.
- **Play it:** Open the Remote on a phone and tap an effect. Everything saved in LED Studio appears there by itself.
- **Add more lights:** Run the Setup Wizard again. Each group of lights becomes a scene; Sync makes scenes play together.
- **Map your lights with a phone:** On the Remote, open Settings (the gear) and tap **Map lights**. A phone only gives a page its camera over a secure address, so the Remote has one as well, `https://<this computer's address>:8443/`, and the page takes you there. The first time, the phone warns that the page is "not private": the certificate is one LED Studio makes for itself. Tell it to go ahead. The phone has to be on the same WiFi as the computer, not a guest network.
- **Keep it private:** Mobile view sets a PIN for the Remote; Preset Protection sets a PIN for deleting.

## If something does not work

In LED Studio, open **Advanced** and press **Download report**. That one file says what the server has been doing, errors included, and is what to send when asking for help. If LED Studio will not open at all, the same logs are in the `logs` folder where it is installed; the install guides say where.

<p><img src="docs/problem-report.png" alt="The Problem report card on LED Studio's Advanced page" width="45%"></p>

LED Studio answers when it is opened by this computer's address, or by its name on your home network. To open it by a name of your own as well (your own domain, a VPN's name for the computer, a proxy in front of it), add the name on LED Studio's **Advanced** page, under "Other names this server is opened by". (Starting the server with `--hosts that.name`, or setting `LED_STUDIO_HOSTS`, does the same.)

## License

LED Studio is free to use, change and share. It may not be sold: not by itself, and not as a product or service whose value comes mainly from it. The full terms are in [LICENSE](LICENSE) (the MIT license with the Commons Clause).

<!-- Where the badges at the top come from, and where they lead -->
[release]: https://github.com/Kloozek09/LED-Studio/releases/latest
[release-badge]: https://img.shields.io/github/v/release/Kloozek09/LED-Studio?label=release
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
