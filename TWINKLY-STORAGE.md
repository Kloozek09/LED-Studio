# How Twinkly lights store effects

Notes for anyone curious about Twinkly lights, or writing software for them. Twinkly does not publish this. It was worked out on one 400-light RGBW string (`TWS400SPP`, firmware 2.11.0) in December 2026; other models may differ.

## In short

- **Effects play from the controller**, not from your phone or Twinkly's servers.
- **They survive a power cut.** Plugged back in, the lights play the stored effect that was chosen last, even if something else was playing live.
- **The app's gallery and the lights are two separate places.** Deleting an effect from the gallery frees no space on the lights.
- **"Saved effects", in the app's Effect tab, is what is really on the lights.** Press and hold one to delete it.
- **Only the effect added last can be deleted.** For any other, the app says "only the last element can be deleted".
- **Space is counted in frames.** This string holds 2,536 frames, in at most 55 effects. A typical LED Studio design uses about 200.

## Two ways to show something

| | Live (`rt`) | Stored (`movie`) |
|---|---|---|
| Frames come from | Another device, over Wi-Fi, all the time | The controller's own memory |
| Sender can be turned off | No | Yes |
| Used by | LED Studio, normally | The Twinkly app, and LED Studio's [Save to lights](SAVE-TO-LIGHTS.md) |

## Compatibility Mode has to be on

LED Studio, and anything else that is not Twinkly's own, can only reach the lights while **Compatibility Mode** is on. [Twinkly says](https://help.twinkly.com/hc/en-gb/articles/30221117179165-What-is-Compatibility-Mode) it is on by default. If LED Studio cannot connect, check it in the Twinkly app:

1. Open **Devices** and choose your lights, then **Object Information**.
2. Press the three dots at the top right, then **Compatibility Mode**.
3. The switch should be on. It reads "Make the device compatible for 3rd party integrations".

While it is on, the lights ask for no password: anything on the same Wi-Fi can control them, and change or delete their effects. At home that is usually fine. Twinkly suggests turning it off in shared places, such as hotels, schools and offices; LED Studio will not work there.

## For developers

Requests go to `http://<lights>/xled/v1/`. The [unofficial xled documentation](https://xled-docs.readthedocs.io/en/latest/rest_api.html) covers logging in and most of the rest.

**Storing an effect**

1. `POST movies/new` with `name`, `unique_id`, `descriptor_type` (`rgbw_raw` or `rgb_raw`), `leds_per_frame`, `frames_number` and `fps`
2. `POST movies/full` with the raw frames, as `application/octet-stream`
3. `GET movies` to find its `id`
4. `POST movies/current` with `{"id": ...}`, then `POST led/mode` with `{"mode": "movie"}`

A design of 240 frames (384 KB) took about 7 seconds, and can be sent while the lights are playing live.

**Deleting one effect**

`DELETE movies/<id>` removes a single effect. The xled documentation does not list it; [twinkly-studio](https://github.com/kennethjsmith/twinkly-studio) found it on Twinkly Squares, and it works here too. Use it on the newest effect, while another stored one is playing.

**Take care:** `DELETE movies`, with no id, removes every effect. It is documented as refused in `movie` mode, so delete single effects in that mode, and check the list after each one. (The refusal was not tested here.)

**Also**

- Effects keep the `unique_id` they were stored with. LED Studio starts its own with `1ED57D`, to tell them from everyone else's.
- twinkly-studio found that names over 15 characters are refused, and that a new login ends the previous one. Two programs talking to the lights at once can interrupt each other.
- twinkly-studio also reports that removing the lights from the Twinkly app and adding them again wipes the stored effects.
