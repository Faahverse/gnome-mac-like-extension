// Settings window for Mac-Like Shell (GTK 4 / libadwaita).

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {CC_ITEMS, NC_WIDGETS, completeOrder, completeWidgetOrder, itemInfo} from './lib/ccItems.js';
import {QuickSettingsEditor, addPreviewCss, orderedSwitchList} from './prefs/editors.js';

export default class MacLikeShellPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        // Keep the settings object alive as long as the window is open.
        window._settings = settings;
        window.set_default_size(640, 760);

        // The look of the copy of Quick Settings, for as long as the window
        // is open.
        const removeCss = addPreviewCss();
        window.connect('close-request', () => {
            removeCss();
            return false;
        });

        window.add(this._lookPage(settings));
        window.add(this._controlCenterPage(settings));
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
            _('Corner radius'), _('In pixels, for the panels and the Notification Center cards'), 0, 40, 1, 0));
        page.add(panels);

        const topBar = new Adw.PreferencesGroup({title: _('Top bar')});
        topBar.add(switchRow(settings, 'disable-menu-switching',
            _('Disable menu switching on hover'),
            _('While a menu is open, hovering another top bar button does not open its menu')));
        topBar.add(switchRow(settings, 'hide-activities-button',
            _('Hide the Activities button'), _('The overview still opens with the Super key or the hot corner')));
        topBar.add(comboRow(settings, 'clock-position', _('Clock position'),
            _('On the right, the notification panel opens on the right like macOS'),
            [['center', _('Center')], ['right', _('Right, like macOS')]]));
        topBar.add(spinRow(settings, 'panel-button-spacing',
            _('Space between buttons'), _('In pixels, for example between Quick Settings and the clock'),
            0, 32, 1, 0));
        topBar.add(spinRow(settings, 'panel-button-padding',
            _('Padding inside buttons'), _('In pixels on each side; smaller brings the icons closer. GNOME uses 12'),
            0, 16, 1, 0));
        page.add(topBar);

        const center = new Adw.PreferencesGroup({title: _('Notification Center')});
        center.add(switchRow(settings, 'notification-center-layout',
            _('Notification Center layout'),
            _('Notifications and widgets as separate frosted cards, like macOS Sequoia')));
        center.add(spinRow(settings, 'notification-center-spacing',
            _('Gap between cards'), _('In pixels, between notifications and widgets'), 0, 32, 1, 0));
        center.add(spinRow(settings, 'notification-center-width',
            _('Width'), _('In pixels, 300 or more (380 by default). 0 keeps GNOME\'s width.'), 0, 800, 10, 0));
        page.add(center);

        const widgets = new Adw.PreferencesGroup({
            title: _('Notification Center widgets'),
            description: _('Shown under the notifications. Drag to reorder.'),
        });
        const resetWidgets = new Gtk.Button({
            label: _('Reset'),
            valign: Gtk.Align.CENTER,
            css_classes: ['flat'],
        });
        resetWidgets.connect('clicked', () => {
            settings.reset('notification-center-widget-order');
            settings.reset('notification-center-hidden-widgets');
        });
        widgets.set_header_suffix(resetWidgets);
        widgets.add(orderedSwitchList({
            settings,
            keys: ['notification-center-widget-order', 'notification-center-hidden-widgets'],
            info: id => NC_WIDGETS.find(w => w.id === id),
            read: () => {
                const order = completeWidgetOrder(settings.get_strv('notification-center-widget-order'));
                const hidden = settings.get_strv('notification-center-hidden-widgets');
                return {order, on: new Set(order.filter(id => !hidden.includes(id)))};
            },
            write: (order, on) => {
                settings.set_strv('notification-center-widget-order', order);
                settings.set_strv('notification-center-hidden-widgets', order.filter(id => !on.has(id)));
            },
            gettext: _,
        }));
        settings.bind('notification-center-layout', widgets, 'sensitive', Gio.SettingsBindFlags.GET);
        page.add(widgets);

        const notifications = new Adw.PreferencesGroup({title: _('Notification banners')});
        notifications.add(switchRow(settings, 'macos-notifications',
            _('macOS-style banners'),
            _('Show banners at the top right and slide them in from the right')));
        notifications.add(spinRow(settings, 'notification-banner-width',
            _('Width'), _('In pixels, 240 or more (380 by default). 0 keeps GNOME\'s width.'), 0, 800, 10, 0));
        page.add(notifications);

        return page;
    }

    _controlCenterPage(settings) {
        const page = new Adw.PreferencesPage({
            title: _('Control Center'),
            icon_name: 'view-grid-symbolic',
        });

        // Quick Settings itself.
        const general = new Adw.PreferencesGroup({
            title: _('Quick Settings'),
            description: _('The menu that opens from the Control Center icon.'),
        });
        general.add(comboRow(settings, 'control-center-layout', _('Layout'),
            _('macOS lays items out like Control Center in Big Sur to Sequoia'),
            [['macos', _('macOS')], ['gnome', _('GNOME')]]));
        general.add(switchRow(settings, 'control-center-single-icon',
            _('One Control Center icon'),
            _('Instead of a row of status icons. Camera, microphone, location and screen sharing icons stay.')));
        page.add(general);

        const look = new Adw.PreferencesGroup({
            title: _('Item style'),
            description: _('For the macOS layout'),
        });
        general.add(switchRow(settings, 'control-center-mac-icons',
            _('macOS-like icons'),
            _('Draws Wi-Fi, Bluetooth, sound and the other items with icons like macOS')));
        look.add(spinRow(settings, 'control-center-item-radius',
            _('Corner radius'), _('In pixels'), 0, 30, 1, 0));
        look.add(spinRow(settings, 'control-center-item-shadow',
            _('Shadow'), _('How dark, in percent. 0 means no shadow.'), 0, 100, 5, 0));
        look.add(spinRow(settings, 'control-center-padding',
            _('Padding'), _('Space around the items, in pixels'), 0, 32, 1, 0));
        look.add(spinRow(settings, 'control-center-spacing',
            _('Spacing'), _('Gap between items, in pixels'), 0, 24, 1, 0));
        const syncLook = () => {
            look.sensitive = settings.get_string('control-center-layout') === 'macos';
        };
        const lookId = settings.connect('changed::control-center-layout', syncLook);
        look.connect('destroy', () => settings.disconnect(lookId));
        syncLook();
        page.add(look);

        const layout = new Adw.PreferencesGroup({
            title: _('Quick Settings items'),
            description: _('Drag an item to move it. Drag it to Other items, or press its minus, to remove it. Items this computer doesn\'t have are left out of the real menu.'),
        });
        const reset = new Gtk.Button({
            label: _('Reset'),
            valign: Gtk.Align.CENTER,
            css_classes: ['flat'],
        });
        reset.connect('clicked', () => {
            settings.reset('control-center-order');
            settings.reset('control-center-hidden');
        });
        layout.set_header_suffix(reset);
        layout.add(new QuickSettingsEditor(settings, _).widget);
        page.add(layout);

        // The top bar, set apart from Quick Settings.
        const topBar = new Adw.PreferencesGroup({
            title: _('Top bar'),
            description: _('Like macOS menu bar modules: items with their own menu next to the Control Center icon. They stay in Quick Settings too.'),
        });
        const resetTop = new Gtk.Button({
            label: _('Reset'),
            valign: Gtk.Align.CENTER,
            css_classes: ['flat'],
        });
        resetTop.connect('clicked', () => settings.reset('control-center-top-bar'));
        topBar.set_header_suffix(resetTop);
        topBar.add(switchRow(settings, 'control-center-split',
            _('Separate top bar menus'),
            _('Show the items switched on below in the top bar')));
        page.add(topBar);

        const topItems = new Adw.PreferencesGroup();
        topItems.add(orderedSwitchList({
            settings,
            keys: ['control-center-top-bar', 'control-center-order'],
            info: itemInfo,
            read: () => {
                const known = CC_ITEMS.filter(i => i.topBar).map(i => i.id);
                const on = settings.get_strv('control-center-top-bar').filter(id => known.includes(id));
                const rest = completeOrder(settings.get_strv('control-center-order'))
                    .filter(id => known.includes(id) && !on.includes(id));
                return {order: [...new Set(on), ...rest], on: new Set(on)};
            },
            write: (order, on) =>
                settings.set_strv('control-center-top-bar', order.filter(id => on.has(id))),
            gettext: _,
            onFirst: true,
        }));
        settings.bind('control-center-split', topItems, 'sensitive', Gio.SettingsBindFlags.GET);
        page.add(topItems);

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

        // Each part has its own strength and brightness.
        const strength = (group, part) => {
            group.add(spinRow(settings, `${part}-blur-sigma`,
                _('Strength'), _('Blur sigma, in pixels'), 0, 100, 1, 0));
            group.add(spinRow(settings, `${part}-blur-brightness`,
                _('Brightness'), _('Lower is darker'), 0, 1, 0.05, 2));
        };

        const panel = new Adw.PreferencesGroup({
            title: _('Top bar'),
            description: _('Works like Blur my Shell: a blurred copy of the wallpaper by default'),
        });
        panel.add(switchRow(settings, 'blur-panel', _('Blur the top bar'), null));
        panel.add(comboRow(settings, 'panel-blur-mode', _('Blur type'), null, blurTypes));
        panel.add(spinRow(settings, 'panel-tint-opacity',
            _('Tint opacity'), _('A dark tint over the blur. 0 shows only the blur.'), 0, 1, 0.05, 2));
        panel.add(switchRow(settings, 'panel-unblur-in-overview',
            _('Remove blur in the overview'), _('The overview background is blurred already')));
        strength(panel, 'panel');
        page.add(panel);

        const dock = new Adw.PreferencesGroup({
            title: _('Dock'),
            description: _('Dash to Dock and Ubuntu Dock'),
        });
        dock.add(switchRow(settings, 'blur-dock', _('Blur the dock'), null));
        dock.add(comboRow(settings, 'dock-blur-mode', _('Blur type'), null, blurTypes));
        dock.add(switchRow(settings, 'dock-transparent',
            _('Glass background'), _('Replaces the dock background with a tint that is dark or light with the system style')));
        dock.add(spinRow(settings, 'dock-tint-opacity',
            _('Tint opacity'), _('For the glass background. 0 shows only the blur.'), 0, 1, 0.05, 2));
        strength(dock, 'dock');
        page.add(dock);

        const overview = new Adw.PreferencesGroup({title: _('Overview')});
        overview.add(switchRow(settings, 'blur-overview', _('Overview and app grid'), null));
        overview.add(switchRow(settings, 'blur-app-folders', _('App grid and folders'),
            _('Folder tiles, app hover and the open folder')));
        overview.add(spinRow(settings, 'overview-tint-opacity',
            _('Tint opacity'), _('A dark tint over the blurred background. 0 shows only the blur.'), 0, 1, 0.05, 2));
        strength(overview, 'overview');
        page.add(overview);

        const popups = new Adw.PreferencesGroup({
            title: _('Menus and popups'),
            description: _('One shared blur and tint for Control Center, Notification Center, notification banners and every other menu, so they all look the same'),
        });
        popups.add(switchRow(settings, 'blur-popups', _('Control Center and Notification Center'), null));
        popups.add(switchRow(settings, 'blur-menus',
            _('Other menus'), _('Top bar indicators, app menus and right-click menus')));
        popups.add(switchRow(settings, 'blur-notifications', _('Notification banners'), null));
        popups.add(switchRow(settings, 'blur-switchers', _('Alt+Tab switcher'), null));
        popups.add(switchRow(settings, 'blur-osd', _('Volume and brightness pop-ups'), null));
        popups.add(switchRow(settings, 'blur-search', _('Search results in the overview'), null));
        popups.add(spinRow(settings, 'popup-sigma',
            _('Strength'), _('Blur sigma, in pixels'), 0, 100, 1, 0));
        popups.add(spinRow(settings, 'popup-brightness',
            _('Brightness'), _('Lower is darker'), 0, 1, 0.05, 2));
        popups.add(spinRow(settings, 'panel-opacity',
            _('Tint opacity'), _('Lower is more see-through'), 0, 1, 0.05, 2));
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
