// Settings window for Mac-Like Shell (GTK 4 / libadwaita).

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Gdk from 'gi://Gdk';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {CC_ITEMS, completeOrder} from './lib/ccItems.js';

export default class MacLikeShellPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        // Keep the settings object alive as long as the window is open.
        window._settings = settings;
        window.set_default_size(640, 720);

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
            _('Notification Center layout'),
            _('Notifications and widgets as separate frosted cards, like macOS Sequoia')));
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

    _controlCenterPage(settings) {
        const page = new Adw.PreferencesPage({
            title: _('Control Center'),
            icon_name: 'view-grid-symbolic',
        });

        const general = new Adw.PreferencesGroup({
            title: _('Control Center'),
            description: _('Like macOS Sonoma: one Control Center button, with the items you use most as their own menus in the top bar.'),
        });
        general.add(switchRow(settings, 'control-center-split',
            _('Top bar menus and editing'),
            _('Give items their own top bar menu, and reorder or remove items in Quick Settings')));
        const single = switchRow(settings, 'control-center-single-icon',
            _('One Control Center icon'),
            _('Instead of a row of status icons. Camera, microphone, location and screen sharing icons stay.'));
        general.add(single);
        settings.bind('control-center-split', single, 'sensitive', Gio.SettingsBindFlags.GET);
        page.add(general);

        const group = new Adw.PreferencesGroup({
            title: _('Items'),
            description: _('Drag an item to change its place in the top bar and in Quick Settings, and choose where it shows.'),
        });
        const reset = new Gtk.Button({
            label: _('Reset'),
            valign: Gtk.Align.CENTER,
            css_classes: ['flat'],
        });
        reset.connect('clicked', () => {
            for (const key of ['control-center-order', 'control-center-top-bar', 'control-center-hidden'])
                settings.reset(key);
        });
        group.set_header_suffix(reset);

        const list = new Gtk.ListBox({
            selection_mode: Gtk.SelectionMode.NONE,
            css_classes: ['boxed-list'],
        });
        group.add(list);
        settings.bind('control-center-split', group, 'sensitive', Gio.SettingsBindFlags.GET);
        page.add(group);

        // Rebuilt after the change that caused it has finished, since the
        // change may come from a control inside the list.
        let fillId = 0;
        const fill = () => {
            fillId = 0;
            list.remove_all();
            const order = completeOrder(settings.get_strv('control-center-order'));
            order.forEach((id, index) =>
                list.append(itemRow(settings, CC_ITEMS.find(i => i.id === id), index, order)));
        };
        const ids = ['control-center-order', 'control-center-top-bar', 'control-center-hidden']
            .map(key => settings.connect(`changed::${key}`, () => {
                fillId ||= GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                    fill();
                    return GLib.SOURCE_REMOVE;
                });
            }));
        page.connect('destroy', () => {
            ids.forEach(id => settings.disconnect(id));
            if (fillId)
                GLib.source_remove(fillId);
        });
        fill();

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

// --- Control Center items ---------------------------------------------------

const PLACES = [
    // [in top bar, in Quick Settings, label]
    [true, true, 'Top bar and Quick Settings'],
    [false, true, 'Quick Settings only'],
    [true, false, 'Top bar only'],
    [false, false, "Don't show"],
];

function moveItem(settings, order, id, toIndex) {
    const next = order.filter(i => i !== id);
    next.splice(Math.max(0, Math.min(toIndex, next.length)), 0, id);
    settings.set_strv('control-center-order', next);
}

function itemRow(settings, info, index, order) {
    const topBar = settings.get_strv('control-center-top-bar');
    const hidden = settings.get_strv('control-center-hidden');
    const inTop = topBar.includes(info.id);
    const inCc = !hidden.includes(info.id);

    const row = new Adw.ActionRow({title: _(info.title)});
    row.add_prefix(new Gtk.Image({icon_name: 'list-drag-handle-symbolic', css_classes: ['dim-label']}));
    row.add_prefix(new Gtk.Image({icon_name: info.icon}));

    // Where it shows, like the menus in macOS's Control Center settings.
    const places = info.hideable ? PLACES : PLACES.filter(p => p[1]);
    const dropDown = Gtk.DropDown.new_from_strings(places.map(p => _(p[2])));
    dropDown.valign = Gtk.Align.CENTER;
    dropDown.selected = Math.max(0, places.findIndex(p => p[0] === inTop && p[1] === inCc));
    dropDown.connect('notify::selected', () => {
        const [top, cc] = places[dropDown.selected];
        const topList = settings.get_strv('control-center-top-bar').filter(i => i !== info.id);
        const hiddenList = settings.get_strv('control-center-hidden').filter(i => i !== info.id);
        if (top)
            topList.push(info.id);
        if (!cc)
            hiddenList.push(info.id);
        settings.set_strv('control-center-top-bar', topList);
        settings.set_strv('control-center-hidden', hiddenList);
    });
    row.add_suffix(dropDown);

    // Buttons as well as dragging, for the keyboard.
    const up = new Gtk.Button({
        icon_name: 'go-up-symbolic',
        valign: Gtk.Align.CENTER,
        css_classes: ['flat'],
        tooltip_text: _('Move up'),
        sensitive: index > 0,
    });
    up.connect('clicked', () => moveItem(settings, order, info.id, index - 1));
    const down = new Gtk.Button({
        icon_name: 'go-down-symbolic',
        valign: Gtk.Align.CENTER,
        css_classes: ['flat'],
        tooltip_text: _('Move down'),
        sensitive: index < order.length - 1,
    });
    down.connect('clicked', () => moveItem(settings, order, info.id, index + 1));
    row.add_suffix(up);
    row.add_suffix(down);

    // Drag and drop.
    const drag = new Gtk.DragSource({actions: Gdk.DragAction.MOVE});
    drag.connect('prepare', () => {
        const value = new GObject.Value();
        value.init(GObject.TYPE_STRING);
        value.set_string(info.id);
        return Gdk.ContentProvider.new_for_value(value);
    });
    drag.connect('drag-begin', (_source, gdkDrag) => {
        const icon = Gtk.DragIcon.get_for_drag(gdkDrag);
        icon.set_child(new Gtk.Label({label: _(info.title), margin_start: 12, margin_end: 12, margin_top: 6, margin_bottom: 6}));
    });
    row.add_controller(drag);

    const drop = Gtk.DropTarget.new(GObject.TYPE_STRING, Gdk.DragAction.MOVE);
    drop.connect('drop', (_target, value) => {
        const id = typeof value === 'string' ? value : value?.get_string?.();
        if (!id || id === info.id)
            return false;
        // Dropping on an item puts the dragged one in its place.
        moveItem(settings, order, id, index);
        return true;
    });
    row.add_controller(drop);

    return row;
}
