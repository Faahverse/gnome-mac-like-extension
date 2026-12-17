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

import {
    QuickMenuToggle, QuickSlider, QuickToggle,
} from 'resource:///org/gnome/shell/ui/quickSettings.js';

import {CC_ITEMS, completeOrder} from '../lib/ccItems.js';
import {DynamicStylesheet} from '../lib/dynamicStyle.js';
import {MacControlCenterLayout, Role} from '../lib/macCcLayout.js';
import {MacIcons} from '../lib/macIcons.js';
import {MacSubmenus} from '../lib/macSubmenu.js';
import {syncQuickSettingsOverlay} from '../lib/qsOverlay.js';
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

const CONNECTIVITY_IDS = CC_ITEMS.filter(i => i.kind === 'connectivity').map(i => i.id);
const SLIDER_TITLES = Object.fromEntries(
    CC_ITEMS.filter(i => i.kind === 'slider').map(i => [i.id, i.title]));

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

// Items whose macOS-style menu gets an on/off switch in its title row.
const SWITCH_IN_MENU = ['wifi', 'bluetooth', 'wired', 'vpn'];

// Turns a Quick Settings item on or off, the way clicking it would.
function flipItem(item) {
    if (item.toggleMode)
        item.checked = !item.checked;
    else
        item.emit('clicked', Clutter.BUTTON_PRIMARY);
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
            // Like macOS: a thick pill with the icon inside it, at the left.
            const row = new St.BoxLayout({style_class: 'maclike-module-slider-row'});
            const track = new St.Widget({
                style_class: 'maclike-slider-track',
                layout_manager: new Clutter.BinLayout(),
                x_expand: true,
            });
            const slider = new Slider.Slider(item.slider.value);
            slider.add_style_class_name('maclike-mac-slider');
            slider.x_expand = true;
            slider.accessible_name = this._info.title;
            this._bind(item.slider, 'maximum-value', slider, 'maximum-value');
            this._bind(item.slider, 'value', slider, 'value',
                GObject.BindingFlags.SYNC_CREATE | GObject.BindingFlags.BIDIRECTIONAL);
            const icon = new St.Icon({
                style_class: 'maclike-slider-icon',
                // BinLayout only lines a child up at the start when it expands.
                x_expand: true,
                x_align: Clutter.ActorAlign.START,
                y_align: Clutter.ActorAlign.CENTER,
                reactive: false,
            });
            this._followIcon(icon);
            track.add_child(slider);
            track.add_child(icon);
            row.add_child(track);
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
        flipItem(this._item);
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
        'control-center-layout',
        'control-center-item-radius', 'control-center-item-shadow',
        'control-center-spacing', 'control-center-padding',
        'control-center-mac-icons',
    ];

    constructor(settings) {
        super('control-center', settings);
    }

    shouldEnable() {
        return true;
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

        this._removeMacLayout();
        this._restoreGrid();
        this._restoreIndicators();
        this._restoreIcons();
        this._macIcons?.unwatchAll();
        this._macIcons = null;
        this._qs = null;
    }

    // GNOME gives the keyboard backlight the same sun icon as the display,
    // so the two can't be told apart. Use the keyboard brightness icon.
    _fixIcons() {
        this._oldIcons = [];
        const item = findItem(this._qs, 'keyboard-brightness');
        const icon = 'keyboard-brightness-symbolic';
        let exists = true;
        try {
            exists = new St.IconTheme().has_icon(icon);
        } catch (e) {
            // Older St: assume the icon theme has it.
        }
        if (!item || !exists || item.iconName === icon)
            return;
        this._oldIcons.push([item, item.iconName]);
        item.iconName = icon;
    }

    _restoreIcons() {
        for (const [item, icon] of this._oldIcons ?? [])
            item.iconName = icon;
        this._oldIcons = null;
    }

    _setUp() {
        this._order = completeOrder(this.settings.get_strv('control-center-order'));
        this._fixIcons();

        if (this.settings.get_boolean('control-center-single-icon'))
            this._useSingleIcon();
        if (this.settings.get_string('control-center-layout') === 'macos')
            this._applyMacLayout();
        this._arrangeGrid();
        // Items added later (network devices, other extensions) get the same
        // order and hiding.
        this._signals.connect(this._qs.menu._grid, 'child-added', () => this._queueArrange());

        // The top bar has its own list and order, left to right.
        if (this.settings.get_boolean('control-center-split')) {
            const topBar = this.settings.get_strv('control-center-top-bar');
            for (const id of [...new Set(topBar)])
                this._addModule(id);
        }

        if (this.settings.get_boolean('control-center-mac-icons'))
            this._useMacIcons();
    }

    // macOS-like icons inside Control Center and the top bar item menus.
    // Rows such as networks come and go, so look again whenever one opens.
    _useMacIcons() {
        const dir = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent()
            .get_child('icons');
        this._macIcons = new MacIcons(dir);
        const watchMenu = menu => {
            this._macIcons?.watchTree(menu.box);
            this._signals.connect(menu, 'open-state-changed', (_m, open) => {
                if (open)
                    this._macIcons?.watchTree(menu.box);
            });
        };
        watchMenu(this._qs.menu);
        for (const button of this._buttons)
            watchMenu(button.menu);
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
                this._originalOrder = grid.get_children()
                    .filter(c => !this._decorations?.includes(c));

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
            if (this._macLayout)
                this._assignRoles();
        } finally {
            this._applying = false;
        }
    }

    // --- the macOS layout ---

    _applyMacLayout() {
        const grid = this._qs.menu._grid;
        const gnomeLayout = grid.layout_manager;
        const overlay = gnomeLayout?._overlay;
        if (!overlay)
            return;

        this._gnomeLayout = gnomeLayout;
        // Changing the layout drops GNOME's column spans, so keep them to put
        // back later.
        this._spans = new Map();
        for (const child of grid) {
            if (child !== overlay)
                this._spans.set(child, gnomeLayout.get_child_meta(grid, child)?.columnSpan ?? 1);
        }

        const spacing = this.settings.get_int('control-center-spacing');
        this._macLayout = new MacControlCenterLayout(overlay, spacing, spacing);
        grid.layout_manager = this._macLayout;
        for (const [child, span] of this._spans)
            this._macLayout.child_set_property(grid, child, 'column-span', span);

        this._qs.menu.box.add_style_class_name('maclike-cc-mac');
        // An item's menu takes the place of the items, as in macOS, so the
        // rest of the panel is not dimmed behind it.
        const qsMenu = this._qs.menu;
        qsMenu._setDimmed = () => {};
        if (qsMenu._dimEffect) {
            qsMenu._boxPointer?.remove_transition('@effects.dim.brightness');
            qsMenu._dimEffect.enabled = false;
        }
        this._decorations = [];
        this._reactiveHeaders = [];
        // A click on the panel around an open menu goes back to the items.
        this._signals.connect(qsMenu._boxPointer, 'button-press-event', () => {
            if (this._macLayout && qsMenu._activeMenu)
                qsMenu._activeMenu.close();
            return Clutter.EVENT_PROPAGATE;
        });
        this._tweaks = [];
        this._styled = new Map();
        this._watchedItems = new Set();

        this._card = new St.Widget({style_class: 'maclike-cc-card'});
        this._addDecoration(this._card, Role.CARD, null);

        this._itemStyle = new DynamicStylesheet('control-center');
        this._itemStyle.load(this._itemCss());
    }

    // Padding of the panel, and corner radius and shadow of the modules and
    // tiles, from the settings.
    _itemCss() {
        const radius = this.settings.get_int('control-center-item-radius');
        const shadow = this.settings.get_int('control-center-item-shadow') / 100;
        const scope = '.quick-settings.maclike-cc-mac';
        const items = ['maclike-cc-card', 'maclike-cc-module', 'maclike-cc-wide', 'maclike-cc-tile']
            .map(c => `${scope} .${c}`).join(',\n');
        // A soft, wide shadow sitting a little under each module, like macOS
        // Sonoma and Sequoia, rather than a tight dark outline. Light panels
        // need less of it than dark ones to look the same.
        const softShadow = strength => {
            if (shadow <= 0)
                return 'none';
            const y = Math.round(2 + shadow * 6);
            const blur = Math.round(10 + shadow * 20);
            const alpha = Math.min(1, shadow * strength).toFixed(2);
            return `0 ${y}px ${blur}px -2px rgba(0, 0, 0, ${alpha})`;
        };
        const boxShadow = softShadow(0.95);
        const lightItems = items.split(',\n').map(sel => `.maclike-light ${sel}`).join(',\n');
        const padding = this.settings.get_int('control-center-padding');
        return `
${scope} {
  padding: ${padding}px !important;
}

${items} {
  border-radius: ${radius}px !important;
  box-shadow: ${boxShadow} !important;
}

${lightItems} {
  box-shadow: ${softShadow(0.6)} !important;
}

${scope} .maclike-cc-row,
${scope} .maclike-cc-row .quick-toggle {
  border-radius: ${Math.max(0, radius - 4)}px !important;
}
`;
    }

    _addDecoration(actor, role, owner) {
        const grid = this._qs.menu._grid;
        const wasApplying = this._applying;
        this._applying = true;
        // Behind the items, after GNOME's menu stand-in.
        grid.insert_child_at_index(actor, 1);
        this._applying = wasApplying;
        this._macLayout.roles.set(actor, role);
        if (owner)
            this._macLayout.owners.set(actor, owner);
        this._decorations.push(actor);
    }

    _spanOf(child) {
        const grid = this._qs.menu._grid;
        return grid.layout_manager.get_child_meta(grid, child)?.columnSpan ?? 1;
    }

    _assignRoles() {
        const grid = this._qs.menu._grid;
        const layout = this._macLayout;
        const decorations = new Set(this._decorations);
        const connectivity = new Set([
            ...CONNECTIVITY_IDS.map(id => findItem(this._qs, id)),
            ...this._qs._network?.quickSettingsItems ?? [],
        ].filter(Boolean));
        const sliderIds = new Map(Object.keys(SLIDER_TITLES)
            .map(id => [findItem(this._qs, id), id]).filter(([item]) => item));

        const toggles = [];
        for (const child of grid) {
            if (child === layout._overlay || decorations.has(child))
                continue;
            this._watchItem(child);
            let role;
            if (connectivity.has(child)) {
                role = Role.CONNECTIVITY;
            } else if (child instanceof QuickSlider) {
                role = Role.SLIDER;
                this._decorateSlider(child, sliderIds.get(child));
            } else if (this._spanOf(child) >= 2) {
                role = Role.FULL;
            } else if (child instanceof QuickToggle || child instanceof QuickMenuToggle) {
                role = Role.TILE;
                if (child.visible)
                    toggles.push(child);
            } else {
                role = Role.FULL;
            }
            layout.roles.set(child, role);
        }

        // Beside the connectivity card: one wide tile and two small ones.
        const hasCard = [...connectivity].some(c => c.visible && c.get_parent() === grid);
        if (hasCard) {
            toggles.slice(0, 1).forEach(t => layout.roles.set(t, Role.WIDE));
            toggles.slice(1, 3).forEach(t => layout.roles.set(t, Role.SIDE));
        }

        for (const [child, role] of layout.roles) {
            if (!decorations.has(child))
                this._styleItem(child, role);
        }
        layout.layout_changed();
    }

    _watchItem(item) {
        if (this._watchedItems.has(item))
            return;
        this._watchedItems.add(item);
        if (item.menu?.actor) {
            item.menu.actor.add_style_class_name('maclike-cc-mac-menu');
            this._signals.connect(item.menu, 'open-state-changed', (_m, open) => {
                if (open)
                    syncQuickSettingsOverlay(this._qs?.menu);
            });
            // Like macOS: a back button, and a switch for items that turn on
            // and off, in the menu's title row; macOS-style list rows.
            this._submenus ??= new MacSubmenus();
            const switchable = SWITCH_IN_MENU.some(id => findItem(this._qs, id) === item);
            this._submenus.decorateHeader(item, switchable ? () => flipItem(item) : null);
            this._signals.connect(item.menu, 'open-state-changed', (_m, open) => {
                if (!open)
                    return;
                this._submenus?.decorateRows(item.menu);
                this._macIcons?.watchTree(item.menu.box);
            });
            // The menu covers the items, so its title takes you back to them.
            const header = item.menu._header;
            if (header && !header.reactive) {
                header.reactive = true;
                this._reactiveHeaders.push(header);
                this._signals.connect(header, 'button-release-event', () => {
                    item.menu.close();
                    return Clutter.EVENT_STOP;
                });
            }
        }
        // Which toggle is the wide one depends on which are showing.
        this._signals.connect(item, 'notify::visible', () => this._queueArrange());
        this._signals.connect(item, 'destroy', () => {
            this._watchedItems?.delete(item);
            this._macLayout?.roles.delete(item);
            this._styled?.delete(item);
        });
    }

    _decorateSlider(slider, id) {
        if (this._decorations.some(d => this._macLayout.owners.get(d) === slider))
            return;
        const bg = new St.Widget({style_class: 'maclike-cc-module'});
        const title = new St.Label({
            style_class: 'maclike-cc-module-title',
            text: SLIDER_TITLES[id] ?? '',
            visible: !!SLIDER_TITLES[id],
        });
        this._addDecoration(bg, Role.SLIDER_CARD, slider);
        this._addDecoration(title, Role.SLIDER_TITLE, slider);
        slider.bind_property('visible', bg, 'visible', GObject.BindingFlags.SYNC_CREATE);
        if (SLIDER_TITLES[id])
            slider.bind_property('visible', title, 'visible', GObject.BindingFlags.SYNC_CREATE);
    }

    // Style classes for each part, and the small tiles laid out with the
    // icon above the name, like macOS modules.
    _styleItem(item, role) {
        const classes = {
            [Role.CONNECTIVITY]: 'maclike-cc-row',
            [Role.WIDE]: 'maclike-cc-wide',
            [Role.SIDE]: 'maclike-cc-tile',
            [Role.TILE]: 'maclike-cc-tile',
            [Role.SLIDER]: 'maclike-cc-slider',
        };
        const wanted = classes[role] ?? null;
        const current = this._styled.get(item);
        if (current?.className === wanted)
            return;
        if (current) {
            item.remove_style_class_name(current.className);
            current.undo.forEach(f => f());
        }
        if (!wanted) {
            this._styled.delete(item);
            return;
        }
        item.add_style_class_name(wanted);
        let undo = [];
        if (wanted === 'maclike-cc-tile')
            undo = this._makeSquare(item);
        else if (wanted === 'maclike-cc-slider')
            undo = this._insetSliderIcon(item);
        this._styled.set(item, {className: wanted, undo});
    }

    // Like macOS, the slider's icon goes inside the pill, at the left. The
    // icon stays GNOME's own button, so clicking it still mutes the sound.
    _insetSliderIcon(item) {
        const button = item._iconButton;
        const box = button?.get_parent();
        const bin = box?.get_children().find(c => c.has_style_class_name?.('slider-bin'));
        if (!button || !bin || bin.get_parent() !== box)
            return [];
        const children = box.get_children();
        const buttonIndex = children.indexOf(button);
        const binIndex = children.indexOf(bin);
        const track = new St.Widget({
            style_class: 'maclike-slider-track',
            layout_manager: new Clutter.BinLayout(),
            x_expand: true,
        });
        const oldAlign = [button.x_align, button.y_align, button.x_expand];
        box.remove_child(button);
        box.remove_child(bin);
        track.add_child(bin);
        track.add_child(button);
        button.x_align = Clutter.ActorAlign.START;
        button.y_align = Clutter.ActorAlign.CENTER;
        // BinLayout only lines a child up at the start when it expands.
        button.x_expand = true;
        button.add_style_class_name('maclike-slider-icon');
        bin.get_child?.()?.add_style_class_name('maclike-mac-slider');
        box.insert_child_at_index(track, Math.min(buttonIndex, binIndex));
        return [() => {
            bin.get_child?.()?.remove_style_class_name('maclike-mac-slider');
            button.remove_style_class_name('maclike-slider-icon');
            [button.x_align, button.y_align, button.x_expand] = oldAlign;
            track.remove_child(button);
            track.remove_child(bin);
            box.insert_child_at_index(button, Math.min(buttonIndex, box.get_n_children()));
            box.insert_child_at_index(bin, Math.min(binIndex, box.get_n_children()));
            track.destroy();
        }];
    }

    _makeSquare(item) {
        const undo = [];
        const set = (obj, prop, value) => {
            if (!obj || !(prop in obj))
                return;
            const old = obj[prop];
            obj[prop] = value;
            undo.push(() => {
                obj[prop] = old;
            });
        };
        // A toggle with a menu holds a plain toggle, a separator and the
        // arrow; the arrow goes, and a right click opens the menu instead.
        const toggle = item instanceof QuickMenuToggle ? item._box?.get_first_child() : item;
        if (item instanceof QuickMenuToggle && item._menuButton) {
            const button = item._menuButton;
            const separator = button.get_previous_sibling?.();
            for (const a of [button, separator].filter(Boolean)) {
                const width = a.width;
                a.set_width(0);
                set(a, 'opacity', 0);
                undo.push(() => a.set_width(-1));
                void width;
            }
        }
        const box = toggle?._box;
        if (box) {
            if (box.orientation !== undefined)
                set(box, 'orientation', Clutter.Orientation.VERTICAL);
            else
                set(box, 'vertical', true);
            set(box, 'y_align', Clutter.ActorAlign.CENTER);
            set(toggle._icon, 'x_align', Clutter.ActorAlign.CENTER);
            const titleBox = toggle._title?.get_parent();
            set(titleBox, 'x_align', Clutter.ActorAlign.CENTER);
            set(toggle._title, 'x_align', Clutter.ActorAlign.CENTER);
            const text = toggle._title?.clutter_text;
            if (text) {
                set(text, 'line_wrap', true);
                set(text, 'ellipsize', 0);
                set(text, 'line_alignment', 1); // Pango.Alignment.CENTER
            }
            if (toggle._subtitle) {
                toggle._subtitle.set_height(0);
                set(toggle._subtitle, 'opacity', 0);
                undo.push(() => toggle._subtitle.set_height(-1));
            }
        }
        const id = item.connect('button-press-event', (_a, event) => {
            if (event.get_button() !== Clutter.BUTTON_SECONDARY ||
                !item.menu || item.menuEnabled === false)
                return Clutter.EVENT_PROPAGATE;
            item.menu.open();
            return Clutter.EVENT_STOP;
        });
        undo.push(() => item.disconnect(id));
        return undo.reverse();
    }

    _removeMacLayout() {
        this._itemStyle?.unload();
        this._itemStyle = null;
        if (!this._macLayout)
            return;
        const grid = this._qs?.menu?._grid;
        for (const {className, undo} of this._styled?.values() ?? []) {
            undo.forEach(f => f());
            void className;
        }
        for (const [item, {className}] of this._styled ?? [])
            item.remove_style_class_name(className);
        this._styled = null;

        for (const actor of this._decorations ?? [])
            actor.destroy();
        this._decorations = null;
        this._card = null;
        for (const item of this._watchedItems ?? []) {
            item.menu?.actor?.remove_style_class_name('maclike-cc-mac-menu');
            if (item.menu?.actor)
                item.menu.actor.translation_y = 0;
        }
        this._submenus?.undo();
        this._submenus = null;
        for (const header of this._reactiveHeaders ?? [])
            header.reactive = false;
        this._reactiveHeaders = null;
        this._watchedItems = null;
        if (this._qs?.menu)
            delete this._qs.menu._setDimmed;
        for (const child of grid ?? [])
            child.opacity = 255;

        if (grid && this._gnomeLayout) {
            const spans = new Map();
            for (const child of grid) {
                if (child !== this._gnomeLayout._overlay)
                    spans.set(child, this._spans.get(child) ?? this._spanOf(child));
            }
            grid.layout_manager = this._gnomeLayout;
            for (const [child, span] of spans)
                this._gnomeLayout.child_set_property(grid, child, 'column-span', span);
        }
        this._qs?.menu?.box.remove_style_class_name('maclike-cc-mac');
        this._gnomeLayout = null;
        this._macLayout = null;
        this._spans = null;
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
