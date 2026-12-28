# Claude Android Pane (native pane version)

A Claude Code mod that shows an Android emulator's screen in a native Claude Desktop pane, with Back, Home, Apps and Swipe buttons, a field to touch a point on the screen and a field to type text.

This is the first version of the project. The `main` branch replaced it with a clickable video in Claude Desktop's browser pane.

## The limits that led to the `main` branch

They come from the mod interface, not from this mod's code:

- **Images, not video.** A mod only shows still images. This mod takes a screenshot every 1.5 s and sends it whole (about 500 KB). Claude Desktop swaps the whole image, so the screen stutters and flickers.
- **No clicks on the image.** A mod's image element does not receive the mouse. To touch the screen, you type a position ("50 90" = bottom center) into a field.
- **The command does not always arrive.** Claude Desktop does not always pass `/emu-android` to the mod, so the pane also opens by itself when the mod loads.

## Install

Copy this folder into the session's mods folder, or start Claude Code with `--plugin-dir <this folder>`. You need a running emulator and `adb` on your `PATH` (it lives in the Android SDK's `platform-tools` folder, for example `~/Library/Android/sdk/platform-tools` on a Mac).

## License

MIT
