# Claude Android Pane

An Android phone inside Claude Desktop, next to the conversation: the screen as smooth video, and you click, swipe and type right on it.

Same idea as Android Studio: the emulator runs without a window and a small local bridge relays its screen. The bridge is built on [scrcpy](https://github.com/Genymobile/scrcpy), so it also works with a real phone plugged in over USB.

## Requirements

- Android Studio (for `adb` and the emulator), or at least the `platform-tools`
- `scrcpy`: `brew install scrcpy`
- [Bun](https://bun.sh)

## Run

1. Start the bridge: `bun viewer/server.ts`
2. Open `http://localhost:8790` in Claude Desktop's browser pane. With the provided `.claude/launch.json`, Claude opens it by itself when you ask it to "open the Android phone".
3. Pick the device with the first button of the right toolbar. The menu lists the emulators created in Android Studio, running or not, and plugged-in phones. Picking a stopped emulator boots it without a window; it keeps running when the bridge stops. The same menu offers "Shut down" for the emulator on screen, while the toolbar's power button only puts the screen to sleep.

## Controls

| Gesture | Effect |
| --- | --- |
| Click, drag | Touch, scroll |
| Mouse wheel, trackpad | Scroll |
| Right click | Back |
| Middle click | Home |
| Keyboard | Types into the focused field (accents included) |
| ⌘ V | Pastes the Mac clipboard into the phone |
| ⌘ +, ⌘ −, ⌘ 0, pinch | Zoom, fit to the available space |

Copying text on the phone also puts it in the Mac clipboard, only while the phone page is in front. The right toolbar mirrors the emulator's: device picker, sleep, volume, rotation, screenshot (saved to the Desktop), notifications, back, home, recent apps, zoom.

## Environment variables

- `PORT`: bridge port (8790 by default)
- `ANDROID_SERIAL`: the device shown when the bridge starts (otherwise the first one ready)
- `ADB`, `SCRCPY_SERVER_PATH`: paths, if the tools are not in their usual locations

## Good to know

- Android 16 system image with the Pixel 7 profile: the status bar can be cropped at the top (the clock is cut off). Fix: `adb shell cmd overlay disable com.android.internal.emulation.pixel_7` then `adb shell cmd overlay disable com.android.systemui.emulation.pixel_7`.
- The bridge only listens on `127.0.0.1`. It refuses pages from other sites, including sites that point their domain name at your machine (DNS rebinding).
- A program running on your Mac can see and control the phone through the bridge. That is already true of `adb` itself, which has no local authentication: the bridge does not open a new door.
- The phone clipboard only replaces the Mac clipboard while you are on the phone page, so an Android app cannot slip a trapped text into what you paste elsewhere.

## Why the browser pane and not a native pane

The first version, kept on the `pane-only` branch, was a Claude Code mod: a native Claude Desktop pane. The mod interface quickly limited it:

- **Images, not video.** A mod only shows still images. To follow the screen, it sends a full screenshot (about 500 KB) on every change, and Claude Desktop swaps the whole image. The result: a few frames per second at best, and a flickering screen.
- **No clicks on the image.** A mod's image element does not receive the mouse. The only element that does (`Client`) cannot draw an image: it would have to sit on top and guess where each pixel lands.
- **No access to the HTML.** Antigravity embeds the emulator because it changes its own code. A mod cannot touch Claude Desktop's HTML.

Claude Desktop's browser pane shows a real web page: the video is decoded by the browser (WebCodecs), and mouse and keyboard events arrive as they are. Hence this version.

## Ideas for later

- Create an emulator from the menu (it often needs a system image download of about 1.5 GB).

## License

MIT
