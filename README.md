# Crease and Kerb

A pixel-art cricketer, BS 55, who lives on your Windows 11 taskbar and on the title
bar of the window you are using. Built with Tauri v2, plain JavaScript and one canvas.

## Download

**[Download for Windows 11](https://github.com/adizzsk23/crease-and-kerb/releases/latest/download/Crease-and-Kerb-Setup.exe)**,
then open the file. It installs for your user only and does not need admin rights.

The installer is not code-signed, so Windows may show "Windows protected your PC".
If you trust this project, choose **More info**, then **Run anyway**.

To have him start with Windows, right-click his tray icon and tick **Start with Windows**.
To remove him, quit from the tray icon, then uninstall "Crease and Kerb" in
Settings > Apps.

With an auto-hiding taskbar he walks along the bottom of the screen. He leaves while a
fullscreen game or video is in front.

## Build it yourself

1. **Rust**: install from <https://rustup.rs>. It needs the Visual Studio Build Tools
   with "Desktop development with C++", including a Windows 10 or 11 SDK.
2. **Node.js** 20 or newer.
3. **WebView2**: already part of Windows 11. To check, look for a version folder in
   `C:\Program Files (x86)\Microsoft\EdgeWebView\Application`.
4. In this folder, run `npm install`.

Keep a few hundred MB free on C:. WebView2 stores its profile in
`%LOCALAPPDATA%\com.creaseandkerb.pet`.

## Run and build

| Command | What it does |
| --- | --- |
| `npm run tauri dev` | Runs the pet from source |
| `npm run tauri build` | Makes the installer in `src-tauri/target/release/bundle/nsis` |
| `npm run preview` | Browser preview, no Rust needed |
| `npm test` | Physics and effects tests |

The installer is per-user and does not need admin rights.

In the browser preview: **F** fullscreen, **X** maximize, **M** mode, **S** slog,
**6** guaranteed six. The fake window can be dragged by its title bar.

## Controls

| Action | Result |
| --- | --- |
| Click him | Lofted SIX (35% chance), otherwise a straight drive for FOUR |
| Hold, then release | Charged slog. A full red bar is always a SIX |
| Drag and let go | Throw him |
| Ctrl+Alt+M, or left-click the tray icon | Switch chill and focus mode |
| Ctrl+Alt+P | Show or hide him |
| Right-click the tray icon | Menu: sound, start with Windows, quit |

Settings are saved in `%APPDATA%\com.creaseandkerb.pet\settings.json`.

## How it fits together

- `src-tauri/src/winenv.rs`: all Win32 calls, with stubs for other systems.
- `src-tauri/src/main.rs`: overlay window, tray, shortcuts, settings, sensor threads.
- `src/pet.js`: state machine and physics, no DOM.
- `src/main.js`: render loop, pointer input, hitboxes.
- `src/effects.js`, `src/sound.js`: ball, popups, crowd and synthesised audio.
- `src/characters/`: one file per character, plus shared pixel helpers in `art.js`.

## Change the art or add a character

Everything about BS 55 is in `src/characters/stokes.js`: the palette is `C`, the head
is the letter grid `HEAD`, the shots are the keyframe lists `SLOG` (six) and `DRIVE` (four), and each entry in
`poses` returns one frame.

A character is an object with:

- `allowsWindows`, `speeds`, `behaviours` (weights and durations), `sleep`, `flipChance`
- `contact`: where the bat meets the ball for a `six` and a `four`, in art pixels
- `pose(state, t, pet)`: returns a pose
- `draw(g, pose, flip)`: draws it facing right, feet at (24, 46) of a 48x48 box that has an
  8px margin for the bat.
  The caller mirrors it. `flip` only says so, so that text can be pre-mirrored.

To use image files instead, load a sprite sheet and have `draw` copy the right cell.

For LH 44, add `src/characters/hamilton.js`, swap it in for the stand-in in
`src/characters/index.js`, and enable the `hamilton` menu item in `main.rs`.

The icons are drawn by `python scripts/make_icons.py` (needs Pillow).
