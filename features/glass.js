// One shared glass look for every menu and popup: Control Center, Notification
// Center cards and widgets, notification banners, top bar menus, app and
// right-click menus, the window switcher and volume or brightness pop-ups.
// They all take the same dark tint (from the "Tint opacity" setting) and the
// same corner radius, so they look alike. The blur behind them already comes
// from the one shared "Menus and popups" strength and brightness.

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Feature} from '../lib/feature.js';
import {DynamicStylesheet} from '../lib/dynamicStyle.js';

/**
 * The shared tint, and slightly lighter ones for hover and press.
 *
 * @param {number} opacity - from 0 to 1
 * @returns {{base: string, hover: string, active: string, stacked: string}} CSS colors
 */
export function glassColors(opacity) {
    const o = Math.max(0, Math.min(1, opacity));
    const up = d => Math.min(1, o + d).toFixed(2);
    return {
        // A stack of notifications from one app shows the older ones
        // peeking out behind the newest, so those cards are near solid or
        // their text would show through each other.
        stacked: `rgba(30, 30, 32, ${Math.max(o, 0.92).toFixed(2)})`,
        base: `rgba(30, 30, 32, ${o.toFixed(2)})`,
        hover: `rgba(50, 50, 54, ${up(0.06)})`,
        active: `rgba(64, 64, 68, ${up(0.12)})`,
    };
}

const POPUPS = [
    '.maclike-blurred-popup.popup-menu-content',
    '.maclike-blurred-popup.message',
    '.maclike-blurred-popup.notification-banner',
    '.maclike-blurred-popup.switcher-list',
    '.maclike-blurred-popup.osd-window',
    '.maclike-blurred-popup',
];

const NC_CARDS = [
    '.maclike-nc .message',
    '.maclike-nc .datemenu-today-button',
    '.maclike-nc .calendar',
    '.maclike-nc .events-button',
    '.maclike-nc .world-clocks-button',
    '.maclike-nc .weather-button',
    '.maclike-nc .maclike-nc-widget',
];

const NC_BUTTONS = [
    '.maclike-nc .message',
    '.maclike-nc .datemenu-today-button',
    '.maclike-nc .events-button',
    '.maclike-nc .world-clocks-button',
    '.maclike-nc .weather-button',
    '.maclike-nc .message-list-clear-button',
];

export class GlassFeature extends Feature {
    static keys = ['panel-opacity', 'panel-corner-radius'];

    constructor(settings) {
        super('glass', settings);
    }

    shouldEnable() {
        return true;
    }

    enable() {
        this._stylesheet = new DynamicStylesheet('glass');
        // While the shell is still starting, a theme change makes Ubuntu Dock
        // style widgets it has not put on screen yet, which logs warnings.
        // So the stylesheet waits until startup is complete.
        if (Main.layoutManager._startingUp) {
            this._startupId = Main.layoutManager.connect('startup-complete', () => {
                Main.layoutManager.disconnect(this._startupId);
                this._startupId = 0;
                this._stylesheet?.load(this._css());
            });
        } else {
            this._stylesheet.load(this._css());
        }
    }

    disable() {
        if (this._startupId) {
            Main.layoutManager.disconnect(this._startupId);
            this._startupId = 0;
        }
        this._stylesheet?.unload();
        this._stylesheet = null;
    }

    _css() {
        const {base, hover, active, stacked} = glassColors(this.settings.get_double('panel-opacity'));
        const radius = this.settings.get_int('panel-corner-radius');
        const state = (list, pseudo) => list.map(s => `${s}:${pseudo}`).join(',\n');
        return `
${POPUPS.join(',\n')} {
  background-color: ${base};
}

.maclike-blurred-popup.message:hover,
.maclike-blurred-popup.notification-banner:hover {
  background-color: ${hover};
}

${NC_CARDS.join(',\n')},
.maclike-nc .message-list-clear-button {
  background-color: ${base} !important;
}

${NC_CARDS.join(',\n')} {
  border-radius: ${radius}px !important;
}

${state(NC_BUTTONS, 'hover')} {
  background-color: ${hover} !important;
}

${state(NC_BUTTONS, 'active')} {
  background-color: ${active} !important;
}

.maclike-nc .message-notification-group.maclike-stacked .message {
  background-color: ${stacked} !important;
}
`;
    }
}
