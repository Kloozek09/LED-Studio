# LED Studio Beta · v1.392 beta5

Design effects on your computer and play them from your phone. This build is for testing. [Get the stable version](https://github.com/Kloozek09/LED-Studio/releases/latest) · [Report a beta issue](https://github.com/Kloozek09/LED-Studio-Beta/issues)

## New in beta5 · Twinkly Gen 1

Choose **Setup Wizard → Add Twinkly Lights**. LED Studio identifies Gen 1 controllers and selects the streaming format for each device. Gen 1 support is experimental. Thanks to [DhKDc](https://github.com/DhKDc) for [the original implementation and hardware testing](https://github.com/Kloozek09/LED-Studio/pull/5).

If a Gen 1 controller has no stored map, first-time setup shows a temporary cone. Choose **Map with LED Studio** to map the lights with your phone or **Map later** to try an effect first. Refreshing an existing map never substitutes a cone for a missing controller map.

<p align="center">
  <img src="docs/beta5/gen1.png" width="47%" alt="The setup wizard recognizes a 210-LED Twinkly Gen 1 tree">
  <img src="docs/beta5/layout.png" width="47%" alt="Temporary cone with options to map now or later">
</p>

The screenshots use a simulated controller. The contributor tested a PT600W01P09 running firmware 2.3.8. Older devices using UDP v1 support up to 255 LEDs per controller. If your model behaves differently, include its model, firmware and the last message shown when reporting an issue.

## Also included from beta4

- **Switch lights in one tap.** Open the mobile menu and tap a device or scene to control it. The gear opens **Find strand ends** and **Exclude LEDs**.
- **Choose what to map.** Pick a device or a whole scene in **Map lights**. Your remote stays on the lights you were controlling.
- **Keep part of a strand dark.** Preview and exclude one LED or a range from Studio or your phone. Restore any of them later.
- **Recover stalled camera mapping.** Playback retries the same recording once without flashing the lights again. Phones that can record keep their normal capture quality.
- **Pair Hue bridges over HTTPS.** This addresses the [Bridge Pro pairing error](https://github.com/Kloozek09/LED-Studio/issues/7) where the bridge reported an unexpected GET request.
- **Troubleshoot Twinkly Pro setup.** The wizard reports which sign-in step failed and can try another verification format on the TWPRO500WRLP. Support is experimental.

## Mobile controls and mapping

Tap a name to switch. Tap its gear to open tools without changing the active selection. **Scenes** lists groups with more than one device.

<p align="center">
  <img src="docs/beta4/settings.png" width="32%" alt="Garden settings with Find strand ends and Exclude LEDs while Front porch stays selected">
  <img src="docs/beta4/devices.png" width="32%" alt="Map lights with the Devices tab open and five devices available">
  <img src="docs/beta4/scenes.png" width="32%" alt="The Scenes tab lists Garden and Patio with their device and light counts">
</p>

## Exclude LEDs

If your strand crosses a doorway, choose **Range** and mark the first and last LEDs over the gap. Move either end by 1, 10 or 50 LEDs. Only the selection lights up on that device during preview. Already excluded LEDs stay dark.

<p align="center">
  <img src="docs/beta4/range.png" width="39%" alt="Range preview from LED 50 through 74, covering 25 LEDs">
  <img src="docs/beta4/restore.png" width="39%" alt="Single LED 4 and range 50 through 74 with separate Restore controls">
</p>

**Studio → Tools → Exclude LEDs** opens the same controls on your computer. The first LED on each device is #1. Backups include saved ranges. Restoring adds them to the exclusions on matching devices.

LED Studio keeps excluded LEDs dark while streaming. With exclusions active, choose a Studio effect instead of a movie stored on the Twinkly controller. If no Studio effect was previously selected, choose one to turn the lights on. Other apps and the controller itself can still light the strand when Studio loses control.

<p><img src="docs/beta4/studio.png" width="100%" alt="Studio Tools showing the saved Fence exclusion and the option to restore LEDs 50 through 74"></p>

## Try beta5

Download this repository with **Code → Download ZIP** and extract it into a new folder. Open a terminal in that folder. You need Python 3 with no extra packages.

```sh
python3 led-studio/server.py --port 18080 --secure-port 18443
```

On Windows, use `py -3` in place of `python3`. Keep the terminal open. You can also [build the beta with Docker](INSTALL-DOCKER.md).

- Open Studio at `http://localhost:18080/studio/` on the computer running it.
- Open `https://<server-address>:18443/` on your phone for camera mapping. Use the server’s local address.
- Keep beta data separate from your regular installation. Use only one server to control a given light at a time.

## What to test

Hue Bridge Pro pairing and Twinkly Pro sign-in still need real hardware feedback. For a controller issue, include the model, firmware and exact message. For camera mapping, include the phone, browser and the last message you saw. Check reports for personal or network details before posting.

[Changelog](CHANGELOG.md) · [Community](https://www.reddit.com/r/LEDstudio/) · [Support the project](https://ko-fi.com/kloozek09) · [License](LICENSE)
