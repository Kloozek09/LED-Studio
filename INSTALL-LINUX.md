> **LED Studio v1.392 BETA5** shares the normal installation. Back up your setup first. You can also [test in a separate folder](README.md#try-beta5).

# Install on Linux (Ubuntu, Debian, Raspberry Pi)

For a computer that is **on the same network as your lights** and stays switched on: a small PC, a home server or a Raspberry Pi. It needs Python 3, which Ubuntu (20.04 or newer), Debian and Raspberry Pi OS already have. Nothing else is needed.

## Install

Run these on that computer, in a terminal:

```bash
cd ~
wget -O LED-Studio-v1.392-BETA5-Linux.tar.gz https://github.com/Kloozek09/LED-Studio-BETA/releases/download/v1.392-BETA5/LED-Studio-v1.392-BETA5-Linux.tar.gz
tar -xzf LED-Studio-v1.392-BETA5-Linux.tar.gz
cd led-studio
bash install.sh
```

The installer asks for your password once, sets the server to start by itself, and prints two addresses.

Then, on another computer on your network, open the LED Studio address it printed (`http://<address>:8080/studio/`). Its Setup Wizard tells you what to do in your lights' own app, then finds them.

Phones use the other address (`http://<address>:8080/`). Add it to the home screen.

If the computer has a firewall switched on, let the port through:

```bash
sudo ufw allow 8080/tcp
sudo ufw allow 8443/tcp
```

(8443 is the mobile view's secure address, which a phone's camera needs for mapping the lights.)

You can also get `LED-Studio-v1.392-BETA5-Linux.tar.gz` from the [downloads page](https://github.com/Kloozek09/LED-Studio-BETA/releases/tag/v1.392-BETA5) in a browser and copy it into your home folder, instead of the `wget` line.

## On a Raspberry Pi

The steps are the same as above. What to use:

- **A Raspberry Pi 3 or newer** is recommended. A Pi Zero 2 W should also manage; the first Pi Zero and Pi 1 are too slow for a large set of lights.
- **Raspberry Pi OS** (the Lite version is enough) or Ubuntu.
- **A network cable** if the Pi has a socket for one. WiFi works, but a cable is steadier.
- **The official power supply**, or one as strong. A Pi that is short of power misbehaves in ways that look like faults in the program.

The Pi needs no screen or keyboard once it is installed: everything is done from the two pages. To run the commands without a screen, switch on SSH when you write the SD card (Raspberry Pi Imager offers it) and connect from another computer with `ssh <user>@<address>`.

LED Studio was built and tested on Windows and Ubuntu. On a Raspberry Pi it should behave the same, but that has not yet been confirmed on a real one, so if something goes wrong please send a problem report (see below).

## Day to day

| To do this | Run this |
|---|---|
| Restart it | `sudo systemctl restart led-studio` |
| Stop it | `sudo systemctl stop led-studio` |
| See what it is saying | `journalctl -u led-studio -n 50`, or the files in `led-studio/logs` |
| Forgot a PIN | `python3 server.py --clear-pin` (in the `led-studio` folder) |
| Cannot reach it after changing a port | `python3 server.py --reset-ports`, then restart it |

## If something does not work

In LED Studio, open **Advanced** and press **Download report**, and send that file when asking for help. It says what the server has been doing, errors included, and holds no PINs or passwords.

If LED Studio will not open at all, send the files in the `logs` folder inside `led-studio`, and what this prints:

```bash
journalctl -u led-studio -n 100 --no-pager
```

## Update

```bash
cd ~
wget -O LED-Studio-v1.392-BETA5-Linux.tar.gz https://github.com/Kloozek09/LED-Studio-BETA/releases/download/v1.392-BETA5/LED-Studio-v1.392-BETA5-Linux.tar.gz
tar -xzf LED-Studio-v1.392-BETA5-Linux.tar.gz --exclude='led-studio/studio/my-effects'
tar -xzf LED-Studio-v1.392-BETA5-Linux.tar.gz --skip-old-files
sudo systemctl restart led-studio
```

This assumes `led-studio` is in your home folder; if it is somewhere else, run it from the folder that holds it. The first `tar` line brings the program up to date. The second adds any new effects without touching the ones you already have (one you deleted in LED Studio is taken away again when the server starts). Your lights' setup, effects, scenes and settings are kept.

## Remove

```bash
sudo systemctl disable --now led-studio
sudo rm /etc/systemd/system/led-studio.service
```

Then delete the folder.
