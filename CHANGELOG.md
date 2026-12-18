# Changelog

## LED Studio v1.392 BETA8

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

### Mobile view

- Search for presets beside the category buttons. Filter within categories, Favorites and the playlist view.
- Scrolling past brightness and speed is less likely to change either slider. Tapping outside the device menu closes it without triggering a preset or button underneath.
- Open the gear beside a Twinkly device to set its FPS and see playback warnings.
- Check the current build in the header.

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

## LED Studio v1.392 BETA5

- Add experimental Twinkly Gen 1 support, adapted from [DhKDc’s PR #5](https://github.com/Kloozek09/LED-Studio/pull/5). Select UDP v1, v2 or v3 per device and preserve the selection after a restart.
- Space out requests to Gen 1 controllers and skip unsupported requests during setup and playback.
- Offer a temporary cone on first setup when a signed-in Gen 1 controller reports no stored map. Keep existing maps intact on failed refreshes.
- Reject oversized UDP v1 frames before playing and keep the current streaming protocol during discovery.

## LED Studio v1.392 beta4

- Switch devices or scenes with one tap in the mobile menu. Each row has a gear for strand tools.
- Exclude individual LEDs or ranges in Studio Tools or on your phone. Preview the selection, save it and restore it later.
- Choose a device or a whole scene inside Map lights. The remote keeps its current selection.
- Retry stalled camera playback with the same recording. Keep normal recording quality and offer frame-by-frame capture as a manual retry.
- Connect directly over HTTPS when identifying and pairing Hue bridges to keep the pairing request intact.
- Show which step failed during Twinkly sign-in and try an alternate verification format on eligible TWPRO500WRLP controllers. Pro support is experimental.
- Stop mapping when a selected device is unavailable or missing from the camera passes. Skip excluded LEDs when counting lights and estimate gaps within each device.
- End stalled flash requests and keep a second phone’s mapping session independent. Reject redraws from an older map.
- Match Studio LED numbers to the exclusion editor, keep exclusions in backups and prevent controller-stored movies from bypassing them in the remote.
- Show independent connection status for devices with the same name. Restore startup on Python installations without SSL.

## LED Studio 1.392

- Fixed: changing a preset's settings in mobile view and pressing "Save & Apply" now applies to every device in the sync group, not just the one the phone is showing.

## LED Studio 1.391

- Enabled editing the presets native sliders that are found on the studio page in the effects wizard during mobile view allowing for more on the fly customization.

## LED Studio 1.39

### Being worked on now

- Effect wizard revamp to include full support for 2d scenes such as curtains, ropes, etc. 2d maps will work right now but there is no way to draw on them per led to setup static effects or create affects based strictly on that geometry.
- Language packs for the UI
- Have a suggestion for the next update? Let me know

### New features

- Camera mapping, yes it actually works from the testing I have done, gave it all kinds of scenarios and it handled it pretty well, putting it out in the wild to get more trial and error out of it just remember this is utilizing an experimental custom algorithm. Map your lights with your phone's camera from the mobile view page. This has been untested with govee but I have had pretty great results when testing on twinkly lights in various situations. YOU MAY ENCOUNTER ISSUES, please let me know about them, good or bad i definitely need feedback on this one. During the mapping process no footage is shared or saved: everything is processed locally on your own phone and server and the film data is deleted from your phones temp browser data after a map is generated based off of it. You can also set a brightness to use during mapping, useful depending on your setup and camera as sometimes it's hard to pickup clearly if they are running too bright.
- The new UI is now in place.
- Two maps can be logged per scene/device. You can have the controller's map created with your vendors software and LED Studio's own map logged at the same time. You can cycle between both and pick which one to use on the Devices page.
- "Refresh map from controller" button on the Devices page.
- QR codes for the phone addresses, on the Mobile view page and at the end of the Setup Wizard to save you from having to type in the IP manually.
- Separate "Standard Address" and "Mapping Address" (secure https, needed for the camera during mapping)
- Remove every scene and start over without reinstalling. Previously it forced you to retain at least one scene/device.
- Warm white on a Kelvin scale (2000 K to 6500 K) for RGBW lights: a "W" button on any layer color that uses the white LED

### Effects and the Effect Wizard

- New effect: Water Drops, with sliders for water level, how many balls drop and how hard they splash
- New preset: Wishing Well (gold coins dropping into teal water - utilizes the water drops effect)
- All 56 original presets now open in the Effect Wizard and can be edited, with their look unchanged. When they were originally created LED Studio didn't have half of the features it has now including the effect editor so you were unable to edit these, this is resolved now. The original presets are also available as layer effects to stack in your own presets.
- "Add a layer" categories now fold and unfold.
- LEDs are drawn %50 larger in every 3D view.

### Setup and devices

- First-launch notice explaining how LED Studio works and basic requirements.

### Networking and reliability

- The server only answers to its own address and home-network names (protects against a malicious web page reaching it); extra names can be added on the Advanced page
- Clear start-up message when LED Studio is already running or another program has the port
- Effects draw with far less network traffic: the browser keeps the effect engine and stops re-downloading it for every effect

### Fixes

- Mapped lights being displayed at incorrect scales/aspect ratios. Previously the server would draw the visuals for the first time while depending on resolution and aspect sizes from the browser causing maps to look squished.
- Scene height being lost after re-reading the map from the controller
- Text cut off in the Playlists drop-down
- The Setup Wizard on the studio page could be closed mid-save, leaving the page out of date
- Use Favorites as a playlist source
- Designs redraw themselves in the background after a new map, even if the page is refreshed
- Use LED Studio before setting up any lights: it runs on an example tree until you add your devices. You were previously forced to add a device before exploring the app.
- Clearer text throughout the app, most of the fluff has been removed
- Overall decluttered UI layouts. For example the effect wizard doesn't have a mile of things to scroll through anymore.
- Scene pill at the top no longer stretches when no lights are set up
- Various minor coding fixes
