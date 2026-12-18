> **LED Studio v1.392 BETA8** uses your existing installation. Back up your setup first. To try it separately, [run from source](README.md#run-from-source).

# Install on Windows

For a Windows 10 or 11 PC that is **on the same network as your lights** (the same WiFi or router) and stays switched on while you want to use them.

## Install

1. Download `LED-Studio-v1.392-BETA8-Windows-Setup.zip` from the [downloads page](https://github.com/Kloozek09/LED-Studio/releases/tag/v1.392-BETA8). It is the only file you need.
2. Open the zip, run `LED-Studio-v1.392-BETA8-Windows-Setup.exe` inside it, and follow the steps. If Python is not on the PC yet, Setup offers to add it.
3. Windows asks once for permission. Choose **Yes**: that is what lets it start with the PC and lets phones reach it.

Windows may first show "Windows protected your PC", because the setup program is not signed by a registered publisher. Choose **More info**, then **Run anyway**.

When it finishes, LED Studio opens in your browser and its Setup Wizard helps you find your lights. The last screen also shows the address to type into a phone for the Remote.

LED Studio then runs in the background as a Windows service. It starts with the PC, before anyone signs in, and starts again by itself if it ever stops.

## Day to day

| To do this | Do this |
|---|---|
| Open LED Studio | Start menu > LED Studio |
| Stop it | Start menu > Stop LED Studio |
| Update it | Download the new `LED-Studio-v1.392-BETA8-Windows-Setup.zip` and run the setup program inside it. Everything you made is kept. |
| See its logs | Start menu > LED Studio logs |
| Remove it | Start menu > Uninstall LED Studio, or Settings > Apps |

## If something does not work

- **Phones cannot open the Remote.** Windows may have your network marked as Public. In Settings > Network & internet, open your connection and choose **Private network**.
- **Forgot a PIN, or cannot reach it after changing a port.** Open the folder `%LOCALAPPDATA%\LED Studio` in a terminal and run `python server.py --clear-pin` or `python server.py --reset-ports`, then use Stop LED Studio and LED Studio from the Start menu.
- **Asking for help.** In LED Studio, open **Advanced** and press **Download report**, and send that file. It says what the server has been doing, errors included, and holds no PINs or passwords.
- **LED Studio will not open at all.** Open Start menu > **LED Studio logs** and send the files in that folder (`setup.log` is from the setup program, `led-studio.log` from the server). The folder is `%LOCALAPPDATA%\LED Studio\logs`. If Setup itself failed before it could install anything, its log is `LED-Studio-setup.log` in `%TEMP%`.
