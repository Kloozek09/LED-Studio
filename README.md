❤️If you enjoy this consider chipping in so i can buy more lights to test! https://ko-fi.com/kloozek09 ❤️

# Join on reddit! Share your effects, make requests, point out any bugs or features that could be altered to make life easier  - https://www.reddit.com/r/LEDstudio/

# LED Studio v1.392 BETA8

**20 FPS is now the default for Twinkly.** Paint on individual LEDs, aim layers across a scene and fit 60 new outline and curtain effects to your lights.

[Download BETA8](#beta8-downloads) · [See what changed](#whats-new-in-beta8) · [Report an issue](https://github.com/Kloozek09/LED-Studio/issues) · [Get the stable version](https://github.com/Kloozek09/LED-Studio/releases/latest)

## BETA8 downloads

**Back up your setup before installing.** The Windows installer and the Linux and macOS update commands use your existing installation. Refresh open Studio and mobile tabs after updating. To try BETA8 separately, [run from source](#try-beta8).

| Platform | Download | Instructions |
| --- | --- | --- |
| Windows | [LED-Studio-v1.392-BETA8-Windows-Setup.zip](https://github.com/Kloozek09/LED-Studio/releases/download/v1.392-BETA8/LED-Studio-v1.392-BETA8-Windows-Setup.zip) | [Guide](INSTALL-WINDOWS.md) |
| Linux | [LED-Studio-v1.392-BETA8-Linux.tar.gz](https://github.com/Kloozek09/LED-Studio/releases/download/v1.392-BETA8/LED-Studio-v1.392-BETA8-Linux.tar.gz) | [Guide](INSTALL-LINUX.md) |
| macOS | [LED-Studio-v1.392-BETA8-macOS.tar.gz](https://github.com/Kloozek09/LED-Studio/releases/download/v1.392-BETA8/LED-Studio-v1.392-BETA8-macOS.tar.gz) | [Guide](INSTALL-MAC.md) |
| Source | [LED-Studio-v1.392-BETA8-Source.zip](https://github.com/Kloozek09/LED-Studio/releases/download/v1.392-BETA8/LED-Studio-v1.392-BETA8-Source.zip) | [Guide](#try-beta8) |
| Docker | `ghcr.io/kloozek09/led-studio:v1.392-BETA8` | [Guide](INSTALL-DOCKER.md) |
| Apple container | `ghcr.io/kloozek09/led-studio:v1.392-BETA8-apple` | [Guide](INSTALL-APPLE-CONTAINER.md) |

[Release notes](https://github.com/Kloozek09/LED-Studio/releases/tag/v1.392-BETA8) · [SHA-256 checksums](https://github.com/Kloozek09/LED-Studio/releases/download/v1.392-BETA8/LED-Studio-v1.392-BETA8-SHA256SUMS.txt)

## What's new in BETA8

Changes since the [BETA5 release](https://github.com/Kloozek09/LED-Studio/releases/tag/v1.392-BETA5).

### Performance and playback

- **Twinkly now defaults to 20 FPS**, up from 12. Sorry I missed this one! I recommend starting at 20 FPS, especially for larger scenes.
- Choose **9, 12, 15, 20, 25, 30 or 40 FPS** for each Twinkly controller. If your lights and WiFi can handle a faster rate, try it on one device at a time.
- LED Studio checks frame timing. If it detects trouble and a lower setting is available, you’ll see “Frame timing issues detected. Try lowering FPS for this device.”
- Improved Windows frame scheduling, synchronization between controllers and playback in setups that mix frame rates or RGB and RGBW lights.
- Speed changes are smoother during playback. Changing FPS preserves the effect’s duration.
- Better diagnostics help identify failed frame transmissions.

### Effect Wizard

- **Draw in 2D** lets you paint directly on LEDs. Hide devices that block your view, rotate the scene, snap to an angle and adjust the brush size.
- Adjust the **projection plane** in the main preview. Rotate or tilt it to sweep a layer across the yard in any direction. Layers that don’t support this show **No plane support**.
- Favorite the layers you use most. Categories start collapsed, and the layer selection and editing menus are simpler.

### New effects

- **30 outline layers** for windows, doorways and borders. Adjust the border thickness to fit your lights.
- **30 light curtain layers** with patterns you can resize and skew to fit your display.
- Use **Shapeable line** to draw arches, rectangles, curves and closed shapes.

To try the new layers, open **Effect Wizard → Blank → Add layer**. Choose **2D Outline effects** or **2D Light curtains**, then resize or skew the layer in the preview.

![Resizing a Christmas Tree layer on a simulated 400-light curtain in the Effect Wizard](docs/beta8/fit.png)

### Mobile view

- Search for presets beside the category buttons. Filter within categories, Favorites and the playlist view.
- Scrolling past brightness and speed is less likely to change either slider. Tapping outside the device menu closes it without triggering a preset or button underneath.
- Open the gear beside a Twinkly device to set its FPS and see playback warnings.
- Check the current build in the header.

<p align="center">
  <img src="docs/beta8/search.png" width="35%" alt="Mobile preset search for Snow with Snow Globe playing">
  <img src="docs/beta8/gear.png" width="35%" alt="The mobile device gear showing the recommended 20 FPS setting">
</p>

### Studio interface

- Find the build version at the bottom of the sidebar.
- Set each Twinkly controller’s FPS and check its playback warnings under **Devices**.
- Improved map identification, status messages, effect previews and editing controls.

### Devices and mapping

- Improved Twinkly group detection, validation, controller map imports and recovery.
- Adding or refreshing devices preserves existing camera maps. Compatible older Govee and Hue maps can be recovered.
- Improved camera startup, cancellation and recording recovery. An older mapping session can no longer overwrite a newer map.
- Recordings are checked against controller order before playback. LED Studio can recover verified Twinkly controllers that exchange IP addresses.
- Improved reconnection and authentication. Controllers that refuse live mode no longer receive playback frames.
- Improved handoff to manufacturer apps and power recovery for Hue and Govee.
- Adding lights no longer undoes device renames.

### General fixes

- Delayed imports no longer overwrite newer drafts. Switching selections quickly opens the right effect.
- Improved playlist editing, scheduling and synchronization, including sleep timers and saving to a sync group.
- Improved backup and restore reliability. Device edits and LED exclusions follow verified controller identities when addresses change.
- Improved Windows installation, updates, uninstallation and diagnostic reports.
- Fixed additional issues with interrupted saves, scene changes and recovery after a restart.

## Try BETA8

Download the [BETA8 source ZIP](https://github.com/Kloozek09/LED-Studio/releases/download/v1.392-BETA8/LED-Studio-v1.392-BETA8-Source.zip) and extract it into a new folder. Open a terminal in that folder. You need Python 3 with no extra packages.

```sh
python3 led-studio/server.py --port 18080 --secure-port 18443
```

On Windows, use `py -3` in place of `python3`. Keep the terminal open. You can also [build the beta with Docker](INSTALL-DOCKER.md).

- Open Studio at `http://localhost:18080/studio/` on the computer running it.
- Open `https://<server-address>:18443/` on your phone for camera mapping. Use the server’s local address.
- Keep beta data separate from your regular installation. Use only one server to control a given light at a time.

## Known limitations

- Twinkly Gen 1 and Pro support is experimental. Gen 1 controllers using UDP v1 can stream up to 255 LEDs.
- A swipe that starts sideways on a mobile slider can still change the setting. Start vertical scrolling beside the slider if this happens.
- Previewing many transitions in a large, high-FPS scene can use a lot of browser memory. Reload Studio to clear the previews.
- LED exclusions apply during LED Studio playback. Another app can still light excluded LEDs. If an older backup can’t identify a controller, check its exclusions after restoring.

## What to test

Try a window outline or light curtain, check your maps and compare Twinkly playback at 20 FPS with other rates. When [reporting an issue](https://github.com/Kloozek09/LED-Studio/issues/new), include the build, controller model, LED count, FPS and whether the issue appears on the physical lights or in the preview. Remove personal and network details from reports before sharing.

[Changelog](CHANGELOG.md) · [Community](https://www.reddit.com/r/LEDstudio/) · [Support the project](https://ko-fi.com/kloozek09) · [License](LICENSE)
