❤️If you enjoy this consider chipping in so i can buy more lights to test! https://ko-fi.com/kloozek09 ❤️

# Join on reddit! Share your effects, make requests, point out any bugs or features that could be altered to make life easier  - https://www.reddit.com/r/LEDstudio/

# LED Studio v1.392 BETA5

**Public beta** · Test the changes since v1.392 and tell us what worked with your lights. [Get the stable version](https://github.com/Kloozek09/LED-Studio/releases/latest) · [Report a beta issue](https://github.com/Kloozek09/LED-Studio/issues)

## BETA5 downloads

**Back up your setup before installing.** The Windows installer and the Linux and macOS update commands use your existing installation. To try BETA5 separately, [run from source](#try-beta5).

| Platform | Download | Instructions |
| --- | --- | --- |
| Windows | [LED-Studio-v1.392-BETA5-Windows-Setup.zip](https://github.com/Kloozek09/LED-Studio/releases/download/v1.392-BETA5/LED-Studio-v1.392-BETA5-Windows-Setup.zip) | [Guide](INSTALL-WINDOWS.md) |
| Linux | [LED-Studio-v1.392-BETA5-Linux.tar.gz](https://github.com/Kloozek09/LED-Studio/releases/download/v1.392-BETA5/LED-Studio-v1.392-BETA5-Linux.tar.gz) | [Guide](INSTALL-LINUX.md) |
| macOS | [LED-Studio-v1.392-BETA5-macOS.tar.gz](https://github.com/Kloozek09/LED-Studio/releases/download/v1.392-BETA5/LED-Studio-v1.392-BETA5-macOS.tar.gz) | [Guide](INSTALL-MAC.md) |
| Source | [LED-Studio-v1.392-BETA5-Source.zip](https://github.com/Kloozek09/LED-Studio/releases/download/v1.392-BETA5/LED-Studio-v1.392-BETA5-Source.zip) | [Guide](#try-beta5) |

[Release notes](https://github.com/Kloozek09/LED-Studio/releases/tag/v1.392-BETA5) · [SHA-256 checksums](https://github.com/Kloozek09/LED-Studio/releases/download/v1.392-BETA5/LED-Studio-v1.392-BETA5-SHA256SUMS.txt)

## What’s changed since v1.392

### New features

- **Twinkly Gen 1 support is experimental.** BETA5 detects older controllers and selects the streaming format for each device.
- **Map now or later.** If a Gen 1 controller has no stored map, try effects on a temporary cone or map your lights with your phone.
- **Exclude LEDs.** Keep individual LEDs or entire ranges dark during Studio playback. Backups now include saved exclusions.
- **Twinkly Pro diagnostics.** See which sign-in step failed and try an alternate verification method on the TWPRO500WRLP. Support is experimental.

### Interface changes

- Tap a device or scene in the mobile menu to control it immediately.
- Open the gear beside a name for **Find strand ends** and **Exclude LEDs**.
- Choose **Devices** or **Scenes** in **Map lights** without changing the active remote selection.
- Preview a single LED or a range. Adjust either endpoint by 1, 10 or 50 LEDs and restore exclusions individually.

### Fixes

- Retry stalled camera playback using the same recording at its original quality. Stop recording if the lights fail to respond.
- Protect existing maps when devices are offline, missing from a pass or unable to return a valid map.
- Keep one phone from interrupting another’s mapping session. Reject effect updates drawn for an older map.
- Skip excluded LEDs when counting camera detections. Block stored Twinkly movies that would bypass exclusions.
- Start LED numbering at 1 in Studio and show separate connection states for devices with identical names.
- Use HTTPS for [Hue Bridge Pro pairing](https://github.com/Kloozek09/LED-Studio/issues/7) to prevent the unexpected GET error.
- Space out Gen 1 requests, report failed sign-ins and warn when a UDP v1 controller exceeds 255 LEDs.
- Restore startup on Python installations without SSL when HTTPS is disabled.

## Twinkly Gen 1 setup

Choose **Setup Wizard → Add Twinkly Lights**. These screenshots show a simulated 210-LED tree.

<p align="center">
  <img src="docs/beta5/gen1.png" width="47%" alt="The setup wizard recognizes a 210-LED Twinkly Gen 1 tree">
  <img src="docs/beta5/layout.png" width="47%" alt="Temporary cone with options to map now or later">
</p>

Thanks to [DhKDc](https://github.com/DhKDc) for [the original Gen 1 implementation](https://github.com/Kloozek09/LED-Studio/pull/5) and testing it on a PT600W01P09 running firmware 2.3.8.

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

## Try BETA5

Download the [BETA5 source ZIP](https://github.com/Kloozek09/LED-Studio/releases/download/v1.392-BETA5/LED-Studio-v1.392-BETA5-Source.zip) and extract it into a new folder. Open a terminal in that folder. You need Python 3 with no extra packages.

```sh
python3 led-studio/server.py --port 18080 --secure-port 18443
```

On Windows, use `py -3` in place of `python3`. Keep the terminal open. You can also [build the beta with Docker](INSTALL-DOCKER.md).

- Open Studio at `http://localhost:18080/studio/` on the computer running it.
- Open `https://<server-address>:18443/` on your phone for camera mapping. Use the server’s local address.
- Keep beta data separate from your regular installation. Use only one server to control a given light at a time.

## Known limitations

- Twinkly Gen 1 and Pro support is experimental. Gen 1 controllers using UDP v1 can stream up to 255 LEDs.
- Exclusions apply while LED Studio streams to your lights. A controller or another app can still light excluded LEDs.
- Installing the Windows beta updates your existing copy. Use the source ZIP above to test it separately.

## What to test

We’d like feedback on Twinkly Gen 1 playback, Twinkly Pro sign-in and Hue Bridge Pro pairing. For a controller issue, include the model, firmware and exact message. For camera mapping, include the phone, browser and the last message you saw. Check reports for personal or network details before posting.

[Changelog](CHANGELOG.md) · [Community](https://www.reddit.com/r/LEDstudio/) · [Support the project](https://ko-fi.com/kloozek09) · [License](LICENSE)
