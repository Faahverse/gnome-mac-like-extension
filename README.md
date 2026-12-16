# Mac-Like Shell

A GNOME Shell extension that makes GNOME look and feel more like macOS (the Big Sur to Sonoma style, with frosted blur and no Liquid Glass). It does the work of several extensions in one, and every feature can be switched off in its settings window.

Supports GNOME Shell 46, 47, 48, 49, 50 and 51.

## Features

**Blur (works like Blur my Shell)**
- Top bar and dock: choose **static** blur (a blurred copy of the wallpaper lined up behind them, cheap and the default, as in Blur my Shell) or **dynamic** blur (blurs whatever is behind them, windows included).
- Docks: Dash to Dock and Ubuntu Dock, with an optional glass background. The blur follows the dock when it moves or is rebuilt.
- Overview and app grid: blurred wallpaper behind them. The top bar blur fades out in the overview.
- App folders.
- Live, rounded blur behind Quick Settings, the calendar, every other top bar and right-click menu, notification banners, Alt+Tab and other switchers, and the volume and brightness pop-ups.
- Separate strength (sigma) and brightness for the bar, dock and overview, and for menus and pop-ups. Each part can be switched off.

**Top bar**
- Stops menus switching when you hover another top bar button while a menu is open. Keyboard navigation (arrow keys) still moves between menus.
- Optional macOS clock position: moves the clock to the right edge, so the calendar and notifications open on the right like Notification Center.
- Adjustable space between top bar buttons, such as Quick Settings and the clock.

**Control Center, split like macOS Sonoma**
- One Control Center button in the top bar opens the full Quick Settings. It can show a single Control Center icon instead of a row of status icons. Icons that warn you (camera, microphone, location, screen sharing) still show next to it.
- Wi-Fi, Bluetooth, Sound, Battery and the other items can each get their own top bar menu next to it, like macOS menu bar modules. Each menu has the item's switch or slider, GNOME's own list (networks, devices, outputs, power modes) and a link to its page in Settings.
- A Control Center page in the settings window lists every item. Drag an item, or use the arrows, to change its order in the top bar and in Quick Settings. For each one choose: top bar and Quick Settings, Quick Settings only, top bar only, or don't show. Reset puts everything back.

**macOS-style panels**
- Quick Settings becomes a rounded, translucent Control Center with grouped tiles.
- The calendar popup becomes a Notification Center like macOS Sequoia: no panel behind it, just separate frosted cards floating over the desktop, with notifications on top and the date, calendar and other widgets below. Today is marked in red. The Clear button only shows when there are notifications. The gap between cards is adjustable.
- Adjustable corner radius and tint opacity.

**Animations**
- Quick Settings springs open from the button you clicked, with a small overshoot like macOS.
- The calendar panel slides in from the right edge.
- Optional: the same animation for every top bar menu.
- Choose spring, smooth or none, and set the duration and bounce.
- Follows GNOME's Animations setting, and Reduce Motion on GNOME 51.

**Notifications**
- Banners appear at the top right and slide in from the edge, with the frosted macOS look.

## Install

### From the zip

```sh
gnome-extensions install --force maclike-shell@local.shell-extension.zip
```

Log out and back in (on Wayland GNOME only picks up new extensions after a new login). Then enable it:

```sh
gnome-extensions enable maclike-shell@local
```

Open the settings with `gnome-extensions prefs maclike-shell@local` or from the Extensions app.

### From source

```sh
git clone https://github.com/Faahverse/gnome-mac-like-extension.git
cd gnome-mac-like-extension
bash build.sh
gnome-extensions install --force dist/maclike-shell@local.shell-extension.zip
```

`build.sh` compiles the settings schema (`glib-compile-schemas --strict schemas/`) and writes the zip to `dist/`. It needs `glib-compile-schemas` and `zip`.

For development you can also link the folder straight into place:

```sh
glib-compile-schemas schemas/
ln -s "$PWD" ~/.local/share/gnome-shell/extensions/maclike-shell@local
```

## Test without logging out

Run a nested GNOME Shell in a window. Changes to the code need a fresh nested session.

GNOME 46, 47 and 48:

```sh
dbus-run-session -- gnome-shell --nested --wayland
```

GNOME 49, 50 and 51:

```sh
dbus-run-session -- gnome-shell --devkit --wayland
```

In the nested shell's terminal, enable the extension with `gnome-extensions enable maclike-shell@local`. Errors show up in the terminal you started it from, or with `journalctl -f -o cat /usr/bin/gnome-shell` on a real session.

## What was tested

Tested on GNOME Shell 50.1 and 51.0 (this version), and 46.0 (an earlier version), each in a headless session with software rendering and Ubuntu Dock installed:
- Control Center: the single icon, top bar menus for Wi-Fi, Bluetooth, Sound and Battery, their switches, sliders and GNOME's lists inside them, checked with screenshots.
- Hiding and reordering items in Quick Settings and in the top bar from settings, turning the split off and on, and getting GNOME's own order and icons back when disabled.
- The Notification Center cards, each with its own blur, checked with screenshots.
- The Clear button hides when the last notification is cleared and comes back when a new one arrives.
- The Control Center page in the settings window, checked with a screenshot.
- Installs from the zip with `gnome-extensions install`, and enables with no errors.
- Static and dynamic blur on the top bar and Ubuntu Dock, lined up with the wallpaper, checked with screenshots.
- Overview, Quick Settings, calendar and banner blur, with rounded corners, checked with screenshots.
- Notifications above the calendar, and the gap setting changes the spacing.
- Top bar button spacing applies and clears.
- Hover switching is blocked when the setting is on and works again when it's off, using a simulated mouse. Keyboard switching still works.
- Spring and slide animations run and settle where they should. Closing resets the menus.
- Changing settings while running reloads each feature cleanly.
- Disabling the extension puts everything back as it was, and re-enabling works.
- The settings window opens with its four pages.

Not tested:
- This version on GNOME 46 to 49. The blur code uses only APIs that exist in 46, 50 and 51, so they should work, but they haven't been run.
- Dash to Dock itself (Ubuntu Dock is built from the same code), app folders, switchers and volume pop-ups were not checked on screen.
- A real GPU, multiple monitors, HiDPI scaling and the light theme.
- Toggling every control in the settings window by hand, including dragging items in the Control Center list.
- Real Wi-Fi, Bluetooth, audio and battery hardware. The test machine has none, so those items were switched on by hand to check their menus.

## Known limits

- Not included from Blur my Shell: lock screen and screenshot blur, the power-saving toggle, and making the top bar solid when a window touches it.
- Dynamic blur redraws the blur every frame something behind it changes, so it costs more than static blur, as in Blur my Shell.
- No code from Blur my Shell is used. The blur is written from scratch.
- With hover switching turned off, clicking another top bar button while a menu is open closes the open menu. Click again to open the new one.

## Before publishing on extensions.gnome.org

Change the `uuid` in `metadata.json` (and the folder name) to your own namespace, for example `maclike-shell@yourname.github.io`, and update `build.sh` to match.

## License

No license has been chosen yet.
