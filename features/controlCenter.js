// Quick Settings split up like macOS Sonoma's Control Center:
//
// - The Quick Settings button can show one Control Center icon instead of a
//   row of status icons.
// - Wi-Fi, Bluetooth, Sound, Battery and the other items can each get their
//   own top bar menu next to it, like macOS menu bar modules.
// - Items in Quick Settings can be put in another order or removed.
//
// The top bar menus reuse GNOME's own toggles: the switch in a menu flips the
// real toggle, a slider is tied to the real slider, and the list under it
// (networks, devices, outputs) is GNOME's own list, lent to the menu while it
// is open and handed back when it closes. So everything keeps working the
// way GNOME does it, and nothing is duplicated.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as Slider from 'resource:///org/gnome/shell/ui/slider.js';
import * as Util from 'resource:///org/gnome/shell/misc/util.js';

import {CC_ITEMS, completeOrder} from '../lib/ccItems.js';
import {Feature} from '../lib/feature.js';
import {SignalManager} from '../lib/signals.js';

const ROLE_PREFIX = 'maclike-cc-';

// Status icons that stay next to the Control Center icon, because they tell
// you something is using your camera, microphone, location or screen.
const KEEP_INDICATORS = [
    '_remoteAccess', '_camera', '_volumeInput', '_location', '_thunderbolt',
    '_unsafeMode',
    // GNOME inserts other extensions' icons next to this one, so it stays.
    '_brightness',
];

const NETWORK_TOGGLES = {
    wifi: ['_wirelessToggle', 'NMWirelessToggle'],
    wired: ['_wiredToggle', 'NMWiredToggle'],
    vpn: ['_vpnToggle', 'NMVpnToggle'],
};

const SINGLE_ITEM_INDICATORS = {
    'bluetooth': '_bluetooth',
    'sound': '_volumeOutput',
    'microphone': '_volumeInput',
    'brightness': '_brightness',
    'power-mode': '_powerProfiles',
    'night-light': '_nightLight',
    'dark-style': '_darkMode',
    'do-not-disturb': '_doNotDisturb',
    'airplane-mode': '_rfkill',
    'keyboard-brightness': '_backlight',
    'auto-rotate': '_autoRotate',
};

/**
 * GNOME's own Quick Settings item for an id, or null if this system or
 * GNOME version has none.
 *
 * @param {object} qs - Main.panel.statusArea.quickSettings
 * @param {string} id - item id from CC_ITEMS
 * @returns {St.Widget|null}
 */
function findItem(qs, id) {
    if (id in NETWORK_TOGGLES) {
        const [field, className] = NETWORK_TOGGLES[id];
        return qs._network?.[field] ??
            qs._network?.quickSettingsItems?.find(i => i.constructor.name === className) ??
            null;
    }
    if (id === 'battery')
        return qs._system?._systemItem?._powerToggle ?? null;
    return qs[SINGLE_ITEM_INDICATORS[id]]?.quickSettingsItems?.[0] ?? null;
}

function openSettingsPanel(panel) {
    try {
        Util.spawn(['gnome-control-center', panel]);
    } catch (e) {
        console.warn(`[Mac-Like Shell] Could not open Settings: ${e.message}`);
    }
}

// --- a top bar menu for one item --------------------------------------------------

const ModuleButton = GObject.registerClass({
    GTypeName: 'MacLikeShellModuleButton',
}, class ModuleButton extends PanelMenu.Button {
    _init(info, item, qs) {
        super._init(0.5, info.title, false);
        this._info = info;
        this._item = item;
        this._qs = qs;
        this._signals = new SignalManager();
        this._bindings = [];
        this._lent = null;

        this.add_style_class_name('maclike-cc-module');
        const box = new St.BoxLayout({style_class: 'panel-status-indicators-box'});
        this._icon = new St.Icon({style_class: 'system-status-icon'});
        box.add_child(this._icon);
        this.add_child(box);

        this._followIcon(this._icon);
        this._bind(item, 'visible', this, 'visible');

        if (info.id === 'battery' && qs._system?._percentageLabel) {
            const label = new St.Label({
                style_class: 'power-status',
                y_align: Clutter.ActorAlign.CENTER,
            });
            box.add_child(label);
            this._bind(qs._system._percentageLabel, 'text', label, 'text');
            this._bind(qs._system._percentageLabel, 'visible', label, 'visible');
        }

        this.menu.box.add_style_class_name('maclike-module-menu');
        this._buildMenu();
        this._signals.connect(this.menu, 'open-state-changed', (_m, open) => {
            if (open)
                this._lend();
            else
                this._giveBack();
        });
    }

    // GNOME items set either `gicon` or `icon-name`, so follow both, and
    // fall back to our own icon for the item.
    _followIcon(icon) {
        const item = this._item;
        const update = () => {
            if (item.gicon)
                icon.gicon = item.gicon;
            else
                icon.icon_name = item.iconName || this._info.icon;
        };
        this._signals.connect(item, 'notify::gicon', update);
        this._signals.connect(item, 'notify::icon-name', update);
        update();
    }

    _bind(source, sourceProp, target, targetProp, flags = GObject.BindingFlags.SYNC_CREATE) {
        this._bindings.push(source.bind_property(sourceProp, target, targetProp, flags));
    }

    _buildMenu() {
        const item = this._item;
        const isSlider = !!item.slider;
        const isBattery = this._info.id === 'battery';

        // Title row: the name, what it is connected to, and a switch.
        const header = new St.BoxLayout({style_class: 'maclike-module-header'});
        const titles = new St.BoxLayout({x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        // GNOME 48 added `orientation`; 51 removed `vertical`.
        if ('orientation' in titles)
            titles.orientation = Clutter.Orientation.VERTICAL;
        else
            titles.vertical = true;
        titles.add_child(new St.Label({style_class: 'maclike-module-title', text: this._info.title}));
        if ('subtitle' in item && !isBattery) {
            const subtitle = new St.Label({style_class: 'maclike-module-subtitle'});
            this._bind(item, 'subtitle', subtitle, 'text');
            this._bindings.push(item.bind_property_full('subtitle', subtitle, 'visible',
                GObject.BindingFlags.SYNC_CREATE, (_b, s) => [true, !!s], null));
            titles.add_child(subtitle);
        }
        header.add_child(titles);

        if (isBattery) {
            const percent = new St.Label({
                style_class: 'maclike-module-value',
                y_align: Clutter.ActorAlign.CENTER,
            });
            this._bind(item, 'title', percent, 'text');
            header.add_child(percent);
        } else if (!isSlider) {
            const sw = new PopupMenu.Switch(item.checked);
            this._bind(item, 'checked', sw, 'state');
            const button = new St.Button({
                style_class: 'maclike-module-switch',
                child: sw,
                can_focus: true,
                y_align: Clutter.ActorAlign.CENTER,
                accessible_name: this._info.title,
            });
            button.connect('clicked', () => this._flip());
            header.add_child(button);
        }
        this.menu.box.add_child(header);

        // A slider tied to GNOME's own one, for Sound, Microphone, Display.
        if (isSlider) {
            const row = new St.BoxLayout({style_class: 'maclike-module-slider-row'});
            const icon = new St.Icon({style_class: 'popup-menu-icon'});
            this._followIcon(icon);
            const slider = new Slider.Slider(item.slider.value);
            slider.x_expand = true;
            slider.accessible_name = this._info.title;
            this._bind(item.slider, 'maximum-value', slider, 'maximum-value');
            this._bind(item.slider, 'value', slider, 'value',
                GObject.BindingFlags.SYNC_CREATE | GObject.BindingFlags.BIDIRECTIONAL);
            row.add_child(icon);
            row.add_child(slider);
            this.menu.box.add_child(row);
        }

        // GNOME's list for this item (networks, devices, outputs) goes here
        // while the menu is open.
        this._listHolder = new St.Bin({
            style_class: 'maclike-module-list',
            x_expand: true,
            visible: false,
        });
        this.menu.box.add_child(this._listHolder);

        if (this._info.settingsPanel) {
            this._settingsSeparator = new PopupMenu.PopupSeparatorMenuItem();
            this.menu.addMenuItem(this._settingsSeparator);
            this._settingsAction = this.menu.addAction(`${this._info.title} Settings…`,
                () => openSettingsPanel(this._info.settingsPanel));
        }
    }

    _flip() {
        const item = this._item;
        if (item.toggleMode)
            item.checked = !item.checked;
        else
            item.emit('clicked', Clutter.BUTTON_PRIMARY);
    }

    // The menu whose list is shown: the item's own, or for Battery the
    // power mode list.
    _listMenu() {
        if (this._info.id === 'battery') {
            const powerMode = findItem(this._qs, 'power-mode');
            return powerMode?.visible ? powerMode.menu : null;
        }
        const {menu} = this._item;
        if (!menu?.box || this._item.menuEnabled === false)
            return null;
        return menu;
    }

    _lend() {
        const menu = this._listMenu();
        if (!menu || this._lent)
            return;
        const {box} = menu;
        const parent = box.get_parent();
        if (!parent)
            return;
        this._lent = {
            menu,
            parent,
            index: parent.get_children().indexOf(box),
            opacity: box.opacity,
            headerVisible: menu._header?.visible,
            activateId: menu.connect('activate', () => this.menu.close()),
        };
        // GNOME's own header repeats the name and icon, which the menu
        // already shows.
        if (menu._header && this._info.id !== 'battery')
            menu._header.visible = false;
        parent.remove_child(box);
        this._listHolder.set_child(box);
        this._listHolder.show();
        box.opacity = 255;

        // Some of GNOME's lists end with their own Settings item already.
        const ownSettings = Object.values(menu._settingsActions ?? {})
            .some(action => action.visible);
        this._settingsSeparator?.set({visible: !ownSettings});
        this._settingsAction?.set({visible: !ownSettings});
    }

    _giveBack() {
        const lent = this._lent;
        if (!lent)
            return;
        this._lent = null;
        const {menu, parent, index} = lent;
        const {box} = menu;
        menu.disconnect(lent.activateId);
        if (this._listHolder.get_child() === box)
            this._listHolder.set_child(null);
        this._listHolder.hide();
        this._settingsSeparator?.set({visible: true});
        this._settingsAction?.set({visible: true});
        if (!box.get_parent())
            parent.insert_child_at_index(box, Math.max(0, index));
        box.opacity = menu.isOpen ? 255 : lent.opacity;
        if (menu._header && lent.headerVisible !== undefined)
            menu._header.visible = lent.headerVisible;
    }

    _onDestroy() {
        this._giveBack();
        this._signals.disconnectAll();
        for (const binding of this._bindings)
            binding.unbind();
        this._bindings = [];
        super._onDestroy();
    }
});

// --- the feature -------------------------------------------------------------------

export class ControlCenterFeature extends Feature {
    static keys = [
        'control-center-split', 'control-center-single-icon',
        'control-center-order', 'control-center-top-bar', 'control-center-hidden',
    ];

    constructor(settings) {
        super('control-center', settings);
    }

    shouldEnable() {
        return this.settings.get_boolean('control-center-split');
    }

    enable() {
        this._qs = Main.panel.statusArea.quickSettings;
        if (!this._qs)
            throw new Error('Quick Settings not found');

        this._signals = new SignalManager();
        this._buttons = [];
        this._stashedIndicators = [];
        this._stashedItems = [];
        this._ccIcon = null;
        this._applying = false;
        this._waitId = 0;

        // GNOME fills in Quick Settings asynchronously at startup.
        if (this._qs._system) {
            this._setUp();
        } else {
            let tries = 0;
            this._waitId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => {
                if (this._qs._system || ++tries > 50) {
                    this._waitId = 0;
                    if (this._qs._system)
                        this._setUp();
                    return GLib.SOURCE_REMOVE;
                }
                return GLib.SOURCE_CONTINUE;
            });
        }
    }

    disable() {
        if (this._waitId) {
            GLib.source_remove(this._waitId);
            this._waitId = 0;
        }
        this._signals?.disconnectAll();
        this._signals = null;

        for (const button of this._buttons ?? [])
            button.destroy();
        this._buttons = null;

        this._restoreGrid();
        this._restoreIndicators();
        this._qs = null;
    }

    _setUp() {
        const order = completeOrder(this.settings.get_strv('control-center-order'));
        const topBar = this.settings.get_strv('control-center-top-bar');
        this._order = order;

        if (this.settings.get_boolean('control-center-single-icon'))
            this._useSingleIcon();
        this._arrangeGrid();
        // Items added later (network devices, other extensions) get the same
        // order and hiding.
        this._signals.connect(this._qs.menu._grid, 'child-added', () => this._queueArrange());

        for (const id of order.filter(i => topBar.includes(i)))
            this._addModule(id);
    }

    // --- top bar menus ---

    _addModule(id) {
        const info = CC_ITEMS.find(i => i.id === id);
        const item = findItem(this._qs, id);
        if (!info?.topBar || !item)
            return;
        const button = new ModuleButton(info, item, this._qs);
        const rightBox = Main.panel._rightBox;
        const index = rightBox.get_children().indexOf(this._qs.container);
        Main.panel.addToStatusArea(`${ROLE_PREFIX}${id}`, button,
            index < 0 ? 0 : index, 'right');
        this._buttons.push(button);
        this._signals.connect(button, 'destroy', () => {
            this._buttons = this._buttons?.filter(b => b !== button) ?? null;
        });
    }

    // --- one Control Center icon ---

    _useSingleIcon() {
        const indicators = this._qs._indicators;
        if (!indicators)
            return;
        const keep = new Set(KEEP_INDICATORS.map(f => this._qs[f]).filter(Boolean));
        for (const child of indicators.get_children()) {
            const field = Object.keys(this._qs).find(k => this._qs[k] === child);
            // Only GNOME's own icons are hidden; other extensions' stay.
            if (!field || keep.has(child))
                continue;
            this._stashedIndicators.push({
                actor: child,
                index: indicators.get_children().indexOf(child),
            });
            indicators.remove_child(child);
        }
        // Put back in reverse when restoring, so the saved indices still fit.
        this._stashedIndicators.reverse();

        const file = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent()
            .get_child('icons').get_child('maclike-control-center-symbolic.svg');
        this._ccIcon = new St.Icon({
            style_class: 'system-status-icon maclike-cc-icon',
            gicon: new Gio.FileIcon({file}),
        });
        indicators.add_child(this._ccIcon);
    }

    _restoreIndicators() {
        this._ccIcon?.destroy();
        this._ccIcon = null;
        const indicators = this._qs?._indicators;
        for (const {actor, index} of this._stashedIndicators ?? []) {
            if (!indicators || actor.get_parent())
                continue;
            indicators.insert_child_at_index(actor,
                Math.min(index, indicators.get_n_children()));
        }
        this._stashedIndicators = null;
    }

    // --- order and hiding inside Quick Settings ---

    _queueArrange() {
        if (this._applying || this._arrangeId)
            return;
        this._arrangeId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._arrangeId = 0;
            if (this._qs)
                this._arrangeGrid();
            return GLib.SOURCE_REMOVE;
        });
    }

    _arrangeGrid() {
        const grid = this._qs.menu._grid;
        const hidden = this.settings.get_strv('control-center-hidden');
        this._applying = true;
        try {
            if (!this._originalOrder)
                this._originalOrder = grid.get_children();

            for (const id of hidden) {
                const info = CC_ITEMS.find(i => i.id === id);
                const item = findItem(this._qs, id);
                if (!info?.hideable || !item || item.get_parent() !== grid)
                    continue;
                this._stashedItems.push({item, index: grid.get_children().indexOf(item)});
                grid.remove_child(item);
            }

            const rank = new Map();
            this._order.forEach((id, i) => {
                const item = findItem(this._qs, id);
                if (item?.get_parent() === grid)
                    rank.set(item, i);
            });
            this._sortWithin(grid, [...rank.keys()], (a, b) => rank.get(a) - rank.get(b));
        } finally {
            this._applying = false;
        }
    }

    // Reorders `members` among the places they already take in `grid`,
    // leaving every other child where it is.
    _sortWithin(grid, members, compare) {
        const set = new Set(members);
        const sorted = [...members].sort(compare);
        let next = 0;
        const wanted = grid.get_children().map(c => (set.has(c) ? sorted[next++] : c));
        wanted.forEach((child, i) => grid.set_child_at_index(child, i));
    }

    _restoreGrid() {
        if (this._arrangeId) {
            GLib.source_remove(this._arrangeId);
            this._arrangeId = 0;
        }
        const grid = this._qs?.menu?._grid;
        if (!grid) {
            this._stashedItems = null;
            return;
        }
        for (const {item, index} of (this._stashedItems ?? []).reverse()) {
            if (!item.get_parent())
                grid.insert_child_at_index(item, Math.min(index, grid.get_n_children()));
        }
        this._stashedItems = null;

        if (this._originalOrder) {
            const original = this._originalOrder.filter(c => c.get_parent() === grid);
            const rank = new Map(original.map((c, i) => [c, i]));
            this._sortWithin(grid, original, (a, b) => rank.get(a) - rank.get(b));
        }
        this._originalOrder = null;
    }
}
