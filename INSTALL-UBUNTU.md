# Install on Ubuntu

For a computer that is **on the same network as your lights** and stays switched on: a small PC, a home server or a Raspberry Pi running Ubuntu (20.04 or newer). Python 3 is already there; nothing else is needed.

## Install

1. Download `LED-Studio-Ubuntu.tar.gz` from the [downloads page](https://github.com/Kloozek09/LED-Studio/releases/latest) and put it in your home folder on that computer. It is the only file you need.

2. Unpack it and run the installer:

   ```bash
   tar -xzf LED-Studio-Ubuntu.tar.gz
   cd led-studio
   bash install.sh
   ```

   It asks for your password once, sets the server to start by itself, and prints two addresses.

3. If the computer has a firewall switched on, let the port through:

   ```bash
   sudo ufw allow 8080/tcp
   ```

4. On another computer on your network, open the LED Studio address it printed (`http://<address>:8080/studio/`). Its Setup Wizard tells you what to do in your lights' own app, then finds them.

Phones use the other address (`http://<address>:8080/`). Add it to the home screen.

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

Download the new `LED-Studio-Ubuntu.tar.gz` into the folder that holds `led-studio` (your home folder), then:

```bash
tar -xzf LED-Studio-Ubuntu.tar.gz --exclude='led-studio/studio/my-effects'
tar -xzf LED-Studio-Ubuntu.tar.gz --skip-old-files
sudo systemctl restart led-studio
```

The first line brings the program up to date. The second adds any new effects without touching the ones you already have. Your lights' setup, effects, scenes and settings are kept.

## Remove

```bash
sudo systemctl disable --now led-studio
sudo rm /etc/systemd/system/led-studio.service
```

Then delete the folder.
