// Settings window for Mac-Like Shell (GTK 4 / libadwaita).

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class MacLikeShellPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        // Keep the settings object alive as long as the window is open.
        window._settings = settings;
        window.set_default_size(640, 720);

        window.add(this._lookPage(settings));
        window.add(this._blurPage(settings));
        window.add(this._animationPage(settings));
    }

    // --- pages ------------------------------------------------------------

    _lookPage(settings) {
        const page = new Adw.PreferencesPage({
            title: _('Look'),
            icon_name: 'preferences-desktop-appearance-symbolic',
        });

        const panels = new Adw.PreferencesGroup({
            title: _('macOS-style panels'),
            description: _('Quick Settings looks like Control Center and the calendar like Notification Center.'),
        });
        panels.add(switchRow(settings, 'macos-style-panels',
            _('macOS-style panels'),
            _('Rounded translucent panels with grouped tiles')));
        panels.add(spinRow(settings, 'panel-corner-radius',
            _('Corner radius'), _('In pixels'), 0, 40, 1, 0));
        panels.add(spinRow(settings, 'panel-opacity',
            _('Tint opacity'), _('Lower is more see-through'), 0, 1, 0.05, 2));
        page.add(panels);

        const topBar = new Adw.PreferencesGroup({title: _('Top bar')});
        topBar.add(switchRow(settings, 'disable-menu-switching',
            _('Disable menu switching on hover'),
            _('While a menu is open, hovering another top bar button does not open its menu')));
        topBar.add(comboRow(settings, 'clock-position', _('Clock position'),
            _('On the right, the notification panel opens on the right like macOS'),
            [['center', _('Center')], ['right', _('Right, like macOS')]]));
        topBar.add(spinRow(settings, 'panel-button-spacing',
            _('Space between buttons'), _('In pixels, for example between Quick Settings and the clock'),
            0, 32, 1, 0));
        page.add(topBar);

        const center = new Adw.PreferencesGroup({title: _('Notification Center')});
        center.add(switchRow(settings, 'notification-center-layout',
            _('Notifications above the calendar'),
            _('One column, like Notification Center on macOS')));
        center.add(spinRow(settings, 'notification-center-spacing',
            _('Gap between cards'), _('In pixels, between notifications and widgets'), 0, 32, 1, 0));
        page.add(center);

        const notifications = new Adw.PreferencesGroup({title: _('Notification banners')});
        notifications.add(switchRow(settings, 'macos-notifications',
            _('macOS-style banners'),
            _('Show banners at the top right and slide them in from the right')));
        page.add(notifications);

        return page;
    }

    _blurPage(settings) {
        const page = new Adw.PreferencesPage({
            title: _('Blur'),
            icon_name: 'weather-fog-symbolic',
        });

        const blurTypes = [
            ['static', _('Static (wallpaper, fast)')],
            ['dynamic', _('Dynamic (shows windows behind)')],
        ];

        const shell = new Adw.PreferencesGroup({
            title: _('Top bar, dock and overview'),
            description: _('Works like Blur my Shell: a blurred copy of the wallpaper by default'),
        });
        shell.add(spinRow(settings, 'blur-sigma',
            _('Strength'), _('Blur sigma, in pixels'), 0, 100, 1, 0));
        shell.add(spinRow(settings, 'blur-brightness',
            _('Brightness'), _('Lower is darker'), 0, 1, 0.05, 2));
        page.add(shell);

        const panel = new Adw.PreferencesGroup({title: _('Top bar')});
        panel.add(switchRow(settings, 'blur-panel', _('Blur the top bar'), null));
        panel.add(comboRow(settings, 'panel-blur-mode', _('Blur type'), null, blurTypes));
        panel.add(switchRow(settings, 'panel-transparent',
            _('Transparent background'), _('Only the blur shows behind the bar')));
        panel.add(switchRow(settings, 'panel-unblur-in-overview',
            _('Remove blur in the overview'), _('The overview background is blurred already')));
        page.add(panel);

        const dock = new Adw.PreferencesGroup({
            title: _('Dock'),
            description: _('Dash to Dock and Ubuntu Dock'),
        });
        dock.add(switchRow(settings, 'blur-dock', _('Blur the dock'), null));
        dock.add(comboRow(settings, 'dock-blur-mode', _('Blur type'), null, blurTypes));
        dock.add(switchRow(settings, 'dock-transparent',
            _('Glass background'), _('Replaces the dock background with a faint tint')));
        page.add(dock);

        const overview = new Adw.PreferencesGroup({title: _('Overview')});
        overview.add(switchRow(settings, 'blur-overview', _('Overview and app grid'), null));
        overview.add(switchRow(settings, 'blur-app-folders', _('App folders'), null));
        page.add(overview);

        const popups = new Adw.PreferencesGroup({
            title: _('Menus and popups'),
            description: _('Live blur behind them, with rounded corners'),
        });
        popups.add(switchRow(settings, 'blur-popups', _('Quick Settings and calendar'), null));
        popups.add(switchRow(settings, 'blur-menus',
            _('Other menus'), _('Top bar indicators, app menus and right-click menus')));
        popups.add(switchRow(settings, 'blur-notifications', _('Notification banners'), null));
        popups.add(switchRow(settings, 'blur-switchers', _('Alt+Tab switcher'), null));
        popups.add(switchRow(settings, 'blur-osd', _('Volume and brightness pop-ups'), null));
        popups.add(spinRow(settings, 'popup-sigma',
            _('Strength'), _('Blur sigma, in pixels'), 0, 100, 1, 0));
        popups.add(spinRow(settings, 'popup-brightness',
            _('Brightness'), _('Lower is darker'), 0, 1, 0.05, 2));
        page.add(popups);

        return page;
    }

    _animationPage(settings) {
        const page = new Adw.PreferencesPage({
            title: _('Animations'),
            icon_name: 'media-playlist-repeat-symbolic',
        });

        const what = new Adw.PreferencesGroup({title: _('What to animate')});
        what.add(switchRow(settings, 'animate-quick-settings',
            _('Quick Settings'), _('Pops out of the top bar like Control Center')));
        what.add(switchRow(settings, 'animate-date-menu',
            _('Calendar and notifications'), _('Slides in from the right when the clock is on the right')));
        what.add(switchRow(settings, 'animate-all-menus',
            _('All other top bar menus'), null));
        page.add(what);

        const how = new Adw.PreferencesGroup({title: _('Motion')});
        how.add(comboRow(settings, 'animation-style', _('Style'), null,
            [['spring', _('Spring')], ['smooth', _('Smooth')], ['none', _('Off')]]));
        how.add(spinRow(settings, 'animation-duration',
            _('Duration'), _('In milliseconds'), 100, 1200, 10, 0));
        how.add(spinRow(settings, 'animation-bounce',
            _('Spring bounce'), _('0 means no overshoot'), 0, 0.6, 0.02, 2));
        page.add(how);

        return page;
    }
}

// --- row helpers ------------------------------------------------------------

function switchRow(settings, key, title, subtitle) {
    const row = new Adw.SwitchRow({title});
    if (subtitle)
        row.subtitle = subtitle;
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

function spinRow(settings, key, title, subtitle, min, max, step, digits) {
    const row = Adw.SpinRow.new_with_range(min, max, step);
    row.title = title;
    if (subtitle)
        row.subtitle = subtitle;
    row.digits = digits;
    settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

function comboRow(settings, key, title, subtitle, options) {
    const ids = options.map(([id]) => id);
    const row = new Adw.ComboRow({
        title,
        model: Gtk.StringList.new(options.map(([, label]) => label)),
    });
    if (subtitle)
        row.subtitle = subtitle;

    const sync = () => {
        const index = ids.indexOf(settings.get_string(key));
        row.selected = index < 0 ? 0 : index;
    };
    sync();

    row.connect('notify::selected', () => {
        const id = ids[row.selected];
        if (id && settings.get_string(key) !== id)
            settings.set_string(key, id);
    });
    const changedId = settings.connect(`changed::${key}`, sync);
    row.connect('destroy', () => settings.disconnect(changedId));

    return row;
}
