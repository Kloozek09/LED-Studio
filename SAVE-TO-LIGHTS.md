# Save to lights

**Save to lights puts a design on the Twinkly controller itself. You can then turn LED Studio off, and the design keeps playing. It even comes back by itself after the lights are unplugged.**

Normally LED Studio sends a design to the lights live, frame by frame, so the computer it runs on has to stay on.

| | Playing live | Saved to the lights |
|---|---|---|
| LED Studio can be turned off | No | **Yes** |
| Still there after the lights are unplugged | No, LED Studio has to start it again | **Yes** |
| On, off and brightness from the Twinkly app | Choosing an effect there stops the live design | Yes |
| Fades, playlists and scenes in step | Yes | No |
| LED Studio's timers | Yes | Only while LED Studio is running |

## How to use it

1. On the Remote, play one of LED Studio's designs and set its speed.
2. Close the Twinkly app, so that the two do not get in each other's way.
3. Press **Save to lights**. It takes a few seconds.

When it says "Playing from the lights", LED Studio can be turned off.

The lights keep one LED Studio design at a time: saving another replaces it. LED Studio always has the original.

## Good to know

- **Your own Twinkly effects are never removed.** LED Studio only removes copies it made itself.
- **Playing another design is live again**, and so is changing the saved one or its speed. Press **Save to lights** again to keep the new version there.
- **Space is limited.** If there is no room, LED Studio tells you. To make some, delete effects in the Twinkly app: press and hold one under **Saved effects**, in the Effect tab.
- **Two LED Studio designs under Saved effects?** Twinkly lights can only delete the effect that was added last, so one you add from the Twinkly app keeps an older LED Studio copy in place. It does no harm.
- To have LED Studio never remove anything from the lights, start it with `LED_STUDIO_TIDY_LIGHTS=0`.

How Twinkly lights store effects, for the curious: [TWINKLY-STORAGE.md](TWINKLY-STORAGE.md).
