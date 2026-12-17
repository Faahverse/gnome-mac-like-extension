# Mac-Like Shell

A GNOME Shell extension that makes GNOME look and feel more like macOS (the Big Sur to Sonoma style, with frosted blur and no Liquid Glass). It does the work of several extensions in one, and every feature can be switched off in its settings window.

Supports GNOME Shell 46, 47, 48, 49, 50 and 51.

## Features

**Blur (works like Blur my Shell)**
- Top bar and dock: choose **static** blur (a blurred copy of the wallpaper lined up behind them, cheap and the default, as in Blur my Shell) or **dynamic** blur (blurs whatever is behind them, windows included).
- Docks: Dash to Dock and Ubuntu Dock, with an optional glass background. The blur follows the dock when it moves or is rebuilt.
- Overview and app grid: blurred wallpaper behind them. The top bar blur fades out in the overview.
- App grid and folders: folder tiles and the open folder get the shared glass blur, and app icons get a soft glass highlight on hover.
- Overview search results: each group of results sits on the shared blurred glass. It stays dark in the light style, because the overview keeps white text.
- Live, rounded blur behind Quick Settings, the calendar, every other top bar and right-click menu, notification banners, Alt+Tab and other switchers, and the volume and brightness pop-ups.
- Separate strength (sigma), brightness and tint opacity for the top bar, the dock and the overview. The dock tint is dark or light with the system style. Each part can be switched off.
- Control Center, Notification Center, notification banners and every other menu share one blur strength, brightness and tint, so they all look the same.
- In blurred menus, the hovered item is a see-through tint instead of GNOME's solid grey block, so the blur shows through it.

**Top bar**
- Stops menus switching when you hover another top bar button while a menu is open. Keyboard navigation (arrow keys) still moves between menus.
- Optional macOS clock position: moves the clock to the right edge, so the calendar and notifications open on the right like Notification Center.
- Optionally hides the Activities button on the left; the overview still opens with the Super key, the hot corner or a gesture.
- Adjustable space between top bar buttons, such as Quick Settings and the clock.
- Adjustable padding inside each top bar button (6 pixels by default, GNOME uses 12), so the status icons sit closer together like the macOS menu bar.
- The open or hovered item, the clock included, is marked with the same rounded rectangle.

**Control Center, split like macOS Sonoma**
- One Control Center button in the top bar opens the full Quick Settings. It can show a single Control Center icon instead of a row of status icons. Icons that warn you (camera, microphone, location, screen sharing) still show next to it.
- Wi-Fi, Bluetooth, Sound, Battery and the other items can each get their own top bar menu next to it, like macOS menu bar modules. Each menu has the item's switch or slider (a thick macOS slider with its icon inside, as in Control Center), GNOME's own list (networks, devices, outputs, power modes) and a link to its page in Settings.
- Quick Settings is laid out like Control Center in macOS Big Sur to Sequoia: Wi-Fi, Bluetooth, Airplane Mode and VPN in one card with round icons, the first toggle as a wide tile beside it and the next two as square tiles under that, the other toggles as square tiles in rows of four, and Sound and Display as their own modules with thick macOS sliders: a white fill with the icon inside the pill. Small tiles open their menu with a right click. An item's menu (Wi-Fi, Bluetooth and so on) takes the place of the items on the panel's own frosted glass, as in macOS, with no grey box and nothing dimmed; clicking its title, its back button or the panel's edge goes back. Like macOS, the title row has a back button at the left and, for Wi-Fi, Bluetooth, Wired and VPN, an on/off switch at the right instead of the big round icon; networks and devices get a round icon that turns blue for the one that is connected, with the lock at the right in place of a check mark. GNOME's own layout can be chosen instead.
- Control Center uses its own macOS-like icons for Wi-Fi (with the signal level), Bluetooth, Airplane Mode, Do Not Disturb, Power Mode, Dark Style, Night Light, keyboard and display brightness and the speaker. They were drawn for this extension and can be turned off in the settings. Round icons are grey when off and blue when on; hovering lifts the circle a little and pressing darkens it, with no light box over the tile. The top bar item whose menu is open gets a rounded highlight, like the macOS menu bar.
- The Control Center page in the settings window shows a copy of Quick Settings as it is laid out. Drag an item onto another to move it there, drag it to Other items (or press its minus) to remove it, and drag it back or press it to add it again. Pressing an item also offers Move earlier, Move later and Remove, for the keyboard.
- The top bar has its own settings, apart from Quick Settings: switch each item's own top bar menu on or off, and drag or use the arrows to set their order.

**macOS-style panels**
- Quick Settings becomes a rounded, translucent Control Center with grouped tiles.
- The calendar popup becomes a Notification Center like macOS Sequoia: no panel behind it, just separate frosted cards floating over the desktop, with notifications on top and the date, calendar and other widgets below. Today is marked in red, this month's days are bright, weekends a little softer and the days of the months either side faint, and the month's seven columns spread across the whole card at any width. The Clear button sits above the notifications and only shows when at least one of them can be cleared. The whole Notification Center scrolls as one, and scrolling over the calendar scrolls the Notification Center rather than changing the month (the arrows still do that). The gap between cards is adjustable.
- The Notification Center is 380 pixels wide by default, and can be set from 300 to 800 pixels. Its widgets can be switched on or off and reordered: Date, Calendar, Events, World Clocks and Weather from GNOME, plus three new ones: a big Clock (it adds the date above the time only when the Date widget is off, so the date never shows twice), Batteries (this computer and connected devices, from UPower) and a System monitor (CPU, memory and free disk space). The new widgets only refresh while the popup is open.
- Adjustable corner radius and tint opacity.
- Every other menu (top bar menus, app and right-click menus) takes Control Center's outline, corner radius and shadow, so they all look the same.
- Follows the system's light or dark style: Control Center, Notification Center, banners and menus turn light or dark with Settings > Appearance, and switch straight away when you change it.
- In the macOS Control Center layout, its padding (14 pixels by default) and the corner radius, shadow and spacing of its cards and tiles are adjustable. The shadow is soft and wide under each card, like macOS, and lighter in the light style.
- The keyboard brightness toggle gets its own keyboard icon (GNOME uses the display brightness icon for it).

**Animations**
- Quick Settings springs open from the button you clicked, with a small overshoot like macOS.
- The calendar panel slides in from the right edge.
- Optional: the same animation for every top bar menu.
- Choose spring, smooth or none, and set the duration and bounce.
- Follows GNOME's Animations setting, and Reduce Motion on GNOME 51.

**Notifications**
- Banners appear at the top right and slide in from the edge, with the frosted macOS look.
- Banners are 380 pixels wide by default, and the width is adjustable.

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
- The Clear button sits above the notifications, hides when the last notification is cleared and comes back when a new one arrives.
- With more notifications than fit, the whole Notification Center scrolls with a simulated mouse wheel over a notification, and a wheel over the calendar scrolls it too without changing the month, sideways included.
- Banner width, the per-part blur settings, the Control Center radius, shadow and spacing, the keyboard brightness icon, and one shared tint for menus, Control Center and Notification Center cards, checked by reading the values back and with screenshots.
- The macOS Control Center layout: each item gets the right place, opening a toggle's menu pushes the tiles under it down, and switching to GNOME's layout or disabling puts GNOME's layout and column widths back, checked with screenshots.
- The Control Center page in the settings window with the macOS and GNOME copies, Other items, the Top bar group and the Notification Center widget list, checked with screenshots. Moving, removing and adding items back through the editor's own code, and switching a top bar item on, change the settings as expected.
- Notification Center width, widget order, hidden widgets and the Clock, Batteries and System widgets, checked with screenshots, and GNOME's widgets go back where they were when disabled.
- Light and dark style: switching the system's color scheme between dark, light and default while the shell runs turns the Notification Center cards, Control Center, its tiles, banners and their text light or dark straight away, checked by reading the colors back and with screenshots in both styles. Disabling removes the light style.
- The default width of 380 pixels for banners and the Notification Center.
- Top bar menus (Wi-Fi, Accessibility, Keyboard) read back the same outline, corner radius and shadow as Control Center in both styles, and go back to GNOME's own when the macOS-style panels are off. Control Center padding, and the top bar, dock and overview tints apply and clear when disabled.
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
- Dash to Dock itself (Ubuntu Dock is built from the same code), switchers and volume pop-ups were not checked on screen.
- A real GPU, multiple monitors and HiDPI scaling.
- Changing the style in the Settings app itself. The switch was made with the same setting Settings changes (color-scheme), from the command line.
- Light style with other menus beyond Control Center and Notification Center, on screen.
- Dragging with a real mouse in the settings window. The code behind each drop was run directly, but no drag was done by hand.
- Right-clicking a small tile to open its menu.
- Scrolling with a real mouse wheel or touchpad. The scrolling was checked with a simulated wheel.
- A real keyboard backlight. The keyboard brightness toggle was switched on by hand to check its icon.
- Real Wi-Fi, Bluetooth, audio, battery and power profile hardware. The test machine has none, so those items were switched on by hand. That is why the Wi-Fi row and the Power Mode tile show no icon or name in the test screenshots, and the Batteries widget shows "No batteries found".

## Known limits

- Not included from Blur my Shell: lock screen and screenshot blur, the power-saving toggle, and making the top bar solid when a window touches it.
- Dynamic blur redraws the blur every frame something behind it changes, so it costs more than static blur, as in Blur my Shell.
- No code from Blur my Shell is used. The blur is written from scratch.
- On GNOME 50, Ubuntu Dock sometimes logs "st_widget_get_theme_node called on the widget ... which is not in the stage" warnings while the shell starts. They also show up with this extension turned off, so they come from the dock, not from here.
- With hover switching turned off, clicking another top bar button while a menu is open closes the open menu. Click again to open the new one.

## Before publishing on extensions.gnome.org

Change the `uuid` in `metadata.json` (and the folder name) to your own namespace, for example `maclike-shell@yourname.github.io`, and update `build.sh` to match.

## License

No license has been chosen yet.
