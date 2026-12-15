// Stops top bar menus from switching when the pointer merely hovers another
// top bar button while a menu is open (the behaviour the "Disable Menu
// Switching" extension removes).
//
// GNOME Shell's PopupMenuManager calls _changeMenu() both when the pointer
// enters another menu's button and when keyboard focus moves to it (Left and
// Right arrow keys). Keyboard focus is then already on the new menu's button,
// so only calls where it is not (pointer hover) are blocked. Keyboard
// navigation and clicking keep working.

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {Feature} from '../lib/feature.js';

export class MenuSwitchingFeature extends Feature {
    static keys = ['disable-menu-switching'];

    constructor(settings) {
        super('menu-switching', settings);
    }

    shouldEnable() {
        return this.settings.get_boolean('disable-menu-switching');
    }

    enable() {
        const proto = PopupMenu.PopupMenuManager.prototype;
        if (typeof proto._changeMenu !== 'function') {
            console.warn('[Mac-Like Shell] PopupMenuManager._changeMenu not found; menu switching stays on.');
            return;
        }

        this._injections = new InjectionManager();
        this._injections.overrideMethod(proto, '_changeMenu', original => {
            return function (newMenu, ...args) {
                if (this.activeMenu && !keyFocusIsOn(newMenu))
                    return;

                original.call(this, newMenu, ...args);
            };
        });
    }

    disable() {
        this._injections?.clear();
        this._injections = null;
    }
}

/**
 * @param {object} menu - a PopupMenu
 * @returns {boolean} whether keyboard focus is on the menu's button
 */
function keyFocusIsOn(menu) {
    const focus = global.stage.get_key_focus();
    return Boolean(focus && menu?.sourceActor?.contains(focus));
}
