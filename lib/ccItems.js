// The Quick Settings items that the Control Center settings know about.
// Shared by the extension and the settings window, so it imports nothing
// from GNOME Shell.
//
// Each item can be shown in the top bar as its own menu (like macOS menu bar
// modules), in Quick Settings (Control Center), in both or in neither.

/**
 * @typedef {object} CcItemInfo
 * @property {string} id - stable id stored in the settings
 * @property {string} title - name shown in the settings window and menus
 * @property {string} icon - symbolic icon for the settings window
 * @property {boolean} topBar - whether it can have its own top bar menu
 * @property {boolean} hideable - whether it can be removed from Quick Settings
 * @property {string|null} settingsPanel - GNOME Settings panel for its menu
 * @property {'connectivity'|'toggle'|'slider'|'system'} kind - where it goes
 *   in the macOS layout: the connectivity card, a tile, a slider module, or
 *   GNOME's system row (Battery, which can't be moved in Quick Settings)
 */

/** @type {CcItemInfo[]} */
export const CC_ITEMS = [
    {id: 'wifi', title: 'Wi-Fi', icon: 'network-wireless-symbolic', topBar: true, hideable: true, settingsPanel: 'wifi', kind: 'connectivity'},
    {id: 'wired', title: 'Wired', icon: 'network-wired-symbolic', topBar: true, hideable: true, settingsPanel: 'network', kind: 'connectivity'},
    {id: 'bluetooth', title: 'Bluetooth', icon: 'bluetooth-active-symbolic', topBar: true, hideable: true, settingsPanel: 'bluetooth', kind: 'connectivity'},
    {id: 'vpn', title: 'VPN', icon: 'network-vpn-symbolic', topBar: true, hideable: true, settingsPanel: 'network', kind: 'connectivity'},
    {id: 'sound', title: 'Sound', icon: 'audio-volume-high-symbolic', topBar: true, hideable: true, settingsPanel: 'sound', kind: 'slider'},
    {id: 'microphone', title: 'Microphone', icon: 'audio-input-microphone-symbolic', topBar: true, hideable: true, settingsPanel: 'sound', kind: 'slider'},
    {id: 'brightness', title: 'Display', icon: 'display-brightness-symbolic', topBar: true, hideable: true, settingsPanel: 'display', kind: 'slider'},
    {id: 'battery', title: 'Battery', icon: 'battery-good-symbolic', topBar: true, hideable: false, settingsPanel: 'power', kind: 'system'},
    {id: 'power-mode', title: 'Power Mode', icon: 'power-profile-balanced-symbolic', topBar: true, hideable: true, settingsPanel: 'power', kind: 'toggle'},
    {id: 'night-light', title: 'Night Light', icon: 'night-light-symbolic', topBar: true, hideable: true, settingsPanel: 'display', kind: 'toggle'},
    {id: 'dark-style', title: 'Dark Style', icon: 'weather-clear-night-symbolic', topBar: true, hideable: true, settingsPanel: null, kind: 'toggle'},
    {id: 'do-not-disturb', title: 'Do Not Disturb', icon: 'notifications-disabled-symbolic', topBar: true, hideable: true, settingsPanel: 'notifications', kind: 'toggle'},
    {id: 'airplane-mode', title: 'Airplane Mode', icon: 'airplane-mode-symbolic', topBar: true, hideable: true, settingsPanel: null, kind: 'connectivity'},
    {id: 'keyboard-brightness', title: 'Keyboard Brightness', icon: 'keyboard-brightness-symbolic', topBar: true, hideable: true, settingsPanel: null, kind: 'toggle'},
    {id: 'auto-rotate', title: 'Auto Rotate', icon: 'rotation-allowed-symbolic', topBar: true, hideable: true, settingsPanel: null, kind: 'toggle'},
];

export const CC_ITEM_IDS = CC_ITEMS.map(i => i.id);

/**
 * The saved order with any ids it is missing added at the end, and unknown
 * ids dropped, so new items show up after an update.
 *
 * @param {string[]} saved - order from the settings
 * @returns {string[]} every known id, in order
 */
export function completeOrder(saved) {
    const known = saved.filter(id => CC_ITEM_IDS.includes(id));
    const seen = new Set(known);
    return [...new Set([...known, ...CC_ITEM_IDS.filter(id => !seen.has(id))])];
}

/**
 * The order of the items in Quick Settings: the saved order with missing ids
 * added, without Battery, which stays in GNOME's system row.
 *
 * @param {string[]} saved - order from the settings
 * @returns {string[]}
 */
export function quickSettingsOrder(saved) {
    return completeOrder(saved).filter(id => itemInfo(id).kind !== 'system');
}

/**
 * @param {string} id - item id
 * @returns {CcItemInfo|undefined}
 */
export function itemInfo(id) {
    return CC_ITEMS.find(i => i.id === id);
}

/**
 * Where each shown item goes in the macOS layout, in the same way the
 * extension places them: connectivity items in one card, the first toggle as
 * a wide tile beside it, the next two as small tiles under that, the other
 * toggles as small tiles in rows of four, and sliders as modules of their
 * own. Used to draw the copy of the layout in the settings window.
 *
 * @param {string[]} order - item ids in order
 * @param {string[]} hidden - ids not shown in Quick Settings
 * @returns {{connectivity: string[], wide: string[], side: string[],
 *   tiles: string[], sliders: string[]}}
 */
export function macLayout(order, hidden) {
    const shown = order.filter(id => !hidden.includes(id));
    const byKind = kind => shown.filter(id => itemInfo(id)?.kind === kind);
    const connectivity = byKind('connectivity');
    const toggles = byKind('toggle');
    // Beside the connectivity card only when there is one.
    const besideCount = connectivity.length ? 3 : 0;
    return {
        connectivity,
        wide: toggles.slice(0, Math.min(1, besideCount)),
        side: toggles.slice(1, besideCount),
        tiles: toggles.slice(besideCount),
        sliders: byKind('slider'),
    };
}

// --- Notification Center widgets ---------------------------------------------------

/**
 * @typedef {object} NcWidgetInfo
 * @property {string} id - stable id stored in the settings
 * @property {string} title - name in the settings window
 * @property {string} icon - symbolic icon for the settings window
 * @property {boolean} gnome - one of GNOME's own calendar popup widgets
 */

/** @type {NcWidgetInfo[]} */
export const NC_WIDGETS = [
    {id: 'date', title: 'Date', icon: 'x-office-calendar-symbolic', gnome: true},
    {id: 'calendar', title: 'Calendar', icon: 'view-grid-symbolic', gnome: true},
    {id: 'events', title: 'Events', icon: 'view-list-symbolic', gnome: true},
    {id: 'world-clocks', title: 'World Clocks', icon: 'preferences-system-time-symbolic', gnome: true},
    {id: 'weather', title: 'Weather', icon: 'weather-few-clouds-symbolic', gnome: true},
    {id: 'clock', title: 'Clock', icon: 'alarm-symbolic', gnome: false},
    {id: 'battery', title: 'Batteries', icon: 'battery-good-symbolic', gnome: false},
    {id: 'system', title: 'System Monitor', icon: 'computer-symbolic', gnome: false},
];

export const NC_WIDGET_IDS = NC_WIDGETS.map(w => w.id);

/**
 * The saved widget order with missing ids added at the end.
 *
 * @param {string[]} saved - order from the settings
 * @returns {string[]}
 */
export function completeWidgetOrder(saved) {
    const known = saved.filter(id => NC_WIDGET_IDS.includes(id));
    const seen = new Set(known);
    return [...new Set([...known, ...NC_WIDGET_IDS.filter(id => !seen.has(id))])];
}
