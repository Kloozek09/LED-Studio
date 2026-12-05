❤️If you enjoy this consider chipping in so i can buy more lights to test! https://ko-fi.com/kloozek09 ❤️

# CURRENTLY ONLY COMPATIBLE WITH TWINKLY GEN2 CONTROLLERS (THIS WAS TESTED ON TWINKLY STRINGS AND TOPPER ONLY FOR NOW AS I DON'T OWN ANY OF THE OTHERS..yet, BUT SHOULD WORK WITH ANY GEN2 CONTROLLER)
**This is just the start. The plan is to bring in more ecosystems providing widespread capability under one server.**


# LED Studio and Remote

Make your own light effects on a PC and play them from a phone. One small server on your home network gives you two pages:

- **LED Studio**, at `http://<server>:8080/studio/`: design effects on a 3D view of your lights.
- **Remote**, at `http://<server>:8080/`: choose what the lights play, from any phone on your Wi-Fi.

<p>
  <img src="docs/led-studio.png" alt="LED Studio: the effects, each shown on a 3D view of the lights" width="68%">
  <img src="docs/remote.png" alt="The Remote on a phone" width="21%">
</p>

## Set it up

It goes on a computer that is on the same network as your lights and stays switched on.

1. Get the download for your computer from the [downloads page](https://github.com/Kloozek09/LED-Studio/releases/latest), and install it:
   - **Windows:** download `LED-Studio-Windows-Setup.zip`, open it, and run the setup program inside. More in [INSTALL-WINDOWS.md](INSTALL-WINDOWS.md).
   - **Ubuntu:** download `LED-Studio-Ubuntu.tar.gz`, unpack it, and run `bash install.sh` in the `led-studio` folder. More in [INSTALL-UBUNTU.md](INSTALL-UBUNTU.md).
2. Open LED Studio. Its Setup Wizard tells you what to do in your lights' own app, then finds them and reads their map.

## Use it

- **Make an effect:** open the Effect Wizard in LED Studio, pick a starting point, change the layers, and press Save.
- **Play it:** open the Remote on a phone and tap an effect. Everything saved in LED Studio appears there by itself.
- **Add more lights:** run the Setup Wizard again. Each group of lights becomes a scene; Sync makes scenes play together.
- **Keep it private:** Mobile view sets a PIN for the Remote; Preset Protection sets a PIN for deleting.

## If something does not work

In LED Studio, open **Advanced** and press **Download report**. That one file says what the server has been doing, errors included, and is what to send when asking for help. It holds no PINs or passwords. If LED Studio will not open at all, the same logs are in the `logs` folder where it is installed; the install guides say where.

<p><img src="docs/problem-report.png" alt="The Problem report card on LED Studio's Advanced page" width="80%"></p>
