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
 */

/** @type {CcItemInfo[]} */
export const CC_ITEMS = [
    {id: 'wifi', title: 'Wi-Fi', icon: 'network-wireless-symbolic', topBar: true, hideable: true, settingsPanel: 'wifi'},
    {id: 'wired', title: 'Wired', icon: 'network-wired-symbolic', topBar: true, hideable: true, settingsPanel: 'network'},
    {id: 'bluetooth', title: 'Bluetooth', icon: 'bluetooth-active-symbolic', topBar: true, hideable: true, settingsPanel: 'bluetooth'},
    {id: 'vpn', title: 'VPN', icon: 'network-vpn-symbolic', topBar: true, hideable: true, settingsPanel: 'network'},
    {id: 'sound', title: 'Sound', icon: 'audio-volume-high-symbolic', topBar: true, hideable: true, settingsPanel: 'sound'},
    {id: 'microphone', title: 'Microphone', icon: 'audio-input-microphone-symbolic', topBar: true, hideable: true, settingsPanel: 'sound'},
    {id: 'brightness', title: 'Display', icon: 'display-brightness-symbolic', topBar: true, hideable: true, settingsPanel: 'display'},
    {id: 'battery', title: 'Battery', icon: 'battery-good-symbolic', topBar: true, hideable: false, settingsPanel: 'power'},
    {id: 'power-mode', title: 'Power Mode', icon: 'power-profile-balanced-symbolic', topBar: true, hideable: true, settingsPanel: 'power'},
    {id: 'night-light', title: 'Night Light', icon: 'night-light-symbolic', topBar: true, hideable: true, settingsPanel: 'display'},
    {id: 'dark-style', title: 'Dark Style', icon: 'dark-mode-symbolic', topBar: true, hideable: true, settingsPanel: null},
    {id: 'do-not-disturb', title: 'Do Not Disturb', icon: 'notifications-disabled-symbolic', topBar: true, hideable: true, settingsPanel: 'notifications'},
    {id: 'airplane-mode', title: 'Airplane Mode', icon: 'airplane-mode-symbolic', topBar: true, hideable: true, settingsPanel: null},
    {id: 'keyboard-brightness', title: 'Keyboard Brightness', icon: 'keyboard-brightness-symbolic', topBar: true, hideable: true, settingsPanel: null},
    {id: 'auto-rotate', title: 'Auto Rotate', icon: 'rotation-allowed-symbolic', topBar: true, hideable: true, settingsPanel: null},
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
