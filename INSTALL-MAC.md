> **LED Studio v1.392 BETA8** uses your existing installation. Back up your setup first. To try it separately, [run from source](README.md#run-from-source).

# Install on a Mac

For a Mac that is **on the same network as your lights** and stays switched on, such as a Mac mini. It needs Python 3; the installer tells you if it is missing.

## Install

Open **Terminal** (in Applications > Utilities) and run these:

```bash
cd ~
curl -fL -o LED-Studio-v1.392-BETA8-macOS.tar.gz https://github.com/Kloozek09/LED-Studio/releases/download/v1.392-BETA8/LED-Studio-v1.392-BETA8-macOS.tar.gz
tar -xzf LED-Studio-v1.392-BETA8-macOS.tar.gz
cd led-studio
bash install.sh
```

The installer sets the server to start by itself whenever you log in, and prints two addresses.

- **If it says Python 3 is needed:** install it from [python.org](https://www.python.org/downloads/), then run `bash install.sh` again.
- **If macOS asks** whether Python may find devices on your local network, or accept incoming connections, choose **Allow** both times. It cannot reach your lights, and phones cannot reach it, otherwise.
- **Keep the `led-studio` folder in your home folder**, as above. macOS does not let a background program read files in Desktop, Documents or Downloads.

Then open the LED Studio address it printed (`http://<address>:8080/studio/`) in a browser, on this Mac or another computer. Its Setup Wizard tells you what to do in your lights' own app, then finds them.

Phones use the other address (`http://<address>:8080/`). Add it to the home screen.

LED Studio was built and tested on Windows and Ubuntu. On a Mac it should behave the same, but that has not yet been confirmed on a real one, so if something goes wrong please send a problem report (see below).

## Keep the Mac awake

The lights stop when the Mac sleeps. In System Settings, under Energy (on a laptop: Battery > Options), switch on **Prevent automatic sleeping when the display is off**.

The server starts when you log in. For a Mac that should come back by itself after a power cut, also switch on **Start up automatically after a power failure** in the same place, and automatic login under Users & Groups.

## Day to day

| To do this | Run this in Terminal |
|---|---|
| Restart it | `launchctl kickstart -k gui/$(id -u)/com.led-studio.server` |
| Stop it | `launchctl bootout gui/$(id -u)/com.led-studio.server` |
| Start it again | `bash install.sh` (in the `led-studio` folder) |
| See what it is saying | the files in `led-studio/logs` |
| Forgot a PIN | `python3 server.py --clear-pin` (in the `led-studio` folder) |
| Cannot reach it after changing a port | `python3 server.py --reset-ports`, then restart it |

## If something does not work

- **It never finds the lights.** Open System Settings > Privacy & Security > Local Network and switch **Python** on, then restart it.
- **Phones cannot open the Remote.** If the firewall is on (System Settings > Network > Firewall), allow incoming connections for Python.
- **Asking for help.** In LED Studio, open **Advanced** and press **Download report**, and send that file. It says what the server has been doing, errors included, and holds no PINs or passwords.
- **LED Studio will not open at all.** Send the files in the `logs` folder inside `led-studio`.

## Update

```bash
cd ~
curl -fL -o LED-Studio-v1.392-BETA8-macOS.tar.gz https://github.com/Kloozek09/LED-Studio/releases/download/v1.392-BETA8/LED-Studio-v1.392-BETA8-macOS.tar.gz
tar -xzf LED-Studio-v1.392-BETA8-macOS.tar.gz --exclude='led-studio/studio/my-effects'
tar -xzkf LED-Studio-v1.392-BETA8-macOS.tar.gz
cd led-studio
bash install.sh
```

The first `tar` line brings the program up to date. The second adds any new effects without touching the ones you already have (one you deleted in LED Studio is taken away again when the server starts). The installer then restarts the server with the current startup settings. Your lights' setup, effects, scenes and settings are kept.

## Remove

```bash
launchctl bootout gui/$(id -u)/com.led-studio.server
rm ~/Library/LaunchAgents/com.led-studio.server.plist
```

Then delete the `led-studio` folder.
