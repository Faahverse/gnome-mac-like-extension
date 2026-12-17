// One shared glass look for every menu and popup: Control Center, Notification
// Center cards and widgets, notification banners, top bar menus, app and
// right-click menus, the window switcher and volume or brightness pop-ups.
// They all take the same tint (from the "Tint opacity" setting) and the same
// corner radius, and with the macOS-style panels every menu also takes
// Control Center's outline and shadow, so they look alike. The tints over the
// top bar, dock and overview blur are set here too. The blur behind them already comes from
// the one shared "Menus and popups" strength and brightness.
//
// The glass follows the system style: dark glass with light text when GNOME
// Shell uses its dark style, light glass with dark text when it uses its
// light style (Settings > Appearance). It switches as soon as that changes.
// For light mode, the maclike-light class goes on the shell's top-level
// group, and stylesheet.css has the light colors under that class.

import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Feature} from '../lib/feature.js';
import {DynamicStylesheet} from '../lib/dynamicStyle.js';
import {SignalManager} from '../lib/signals.js';

export const LIGHT_CLASS = 'maclike-light';
// On the shell's top-level group while the macOS-style panels are on, so
// every other menu takes Control Center's outline, corners and shadow.
const MENUS_CLASS = 'maclike-mac-menus';

/**
 * Whether GNOME Shell is using its light style now. This asks the shell
 * itself, so it agrees with how the rest of the shell looks.
 *
 * @returns {boolean}
 */
export function isLightStyle() {
    try {
        if (typeof Main.getStyleVariant === 'function')
            return Main.getStyleVariant() === 'light';
    } catch {
        // Fall through to the system setting.
    }
    return St.Settings.get().color_scheme === St.SystemColorScheme?.PREFER_LIGHT;
}

/**
 * The shared tint, and slightly different ones for hover and press.
 *
 * @param {number} opacity - from 0 to 1
 * @param {boolean} light - light style
 * @returns {{base: string, hover: string, active: string, stacked: string, border: string}} CSS colors
 */
export function glassColors(opacity, light = false) {
    const o = Math.max(0, Math.min(1, opacity));
    const up = d => Math.min(1, o + d).toFixed(2);
    if (light) {
        // Light glass needs a little more body than dark glass for dark
        // text to stay readable over a busy wallpaper.
        const l = Math.min(1, o + 0.15);
        const lup = d => Math.min(1, l + d).toFixed(2);
        return {
            stacked: `rgba(246, 246, 248, ${Math.max(l, 0.94).toFixed(2)})`,
            base: `rgba(246, 246, 248, ${l.toFixed(2)})`,
            hover: `rgba(234, 234, 238, ${lup(0.05)})`,
            active: `rgba(222, 222, 228, ${lup(0.1)})`,
            border: 'rgba(0, 0, 0, 0.08)',
        };
    }
    return {
        // A stack of notifications from one app shows the older ones
        // peeking out behind the newest, so those cards are near solid or
        // their text would show through each other.
        stacked: `rgba(30, 30, 32, ${Math.max(o, 0.92).toFixed(2)})`,
        base: `rgba(30, 30, 32, ${o.toFixed(2)})`,
        hover: `rgba(50, 50, 54, ${up(0.06)})`,
        active: `rgba(64, 64, 68, ${up(0.12)})`,
        border: 'rgba(255, 255, 255, 0.10)',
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

// The macOS-style panels (Control Center, and the calendar when it is not a
// Notification Center) and banners.
const PANELS = [
    '.maclike-panel',
    '.message.maclike-banner',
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
    static keys = [
        'panel-opacity', 'panel-corner-radius', 'macos-style-panels',
        'panel-tint-opacity', 'dock-tint-opacity', 'overview-tint-opacity',
    ];

    constructor(settings) {
        super('glass', settings);
    }

    shouldEnable() {
        return true;
    }

    enable() {
        this._signals = new SignalManager();
        this._stylesheet = new DynamicStylesheet('glass');

        const stSettings = St.Settings.get();
        this._signals.connect(stSettings, 'notify::color-scheme', () => this._sync());
        // Ubuntu adds a separate setting for the shell's own style.
        if ('shell_color_scheme' in stSettings || 'shellColorScheme' in stSettings)
            this._signals.connect(stSettings, 'notify::shell-color-scheme', () => this._sync());

        // While the shell is still starting, a theme change makes Ubuntu Dock
        // style widgets it has not put on screen yet, which logs warnings.
        // So the stylesheet waits until startup is complete.
        if (Main.layoutManager._startingUp) {
            this._signals.connect(Main.layoutManager, 'startup-complete', () => {
                if (!this._started)
                    this._sync();
            });
        } else {
            this._sync();
        }
    }

    disable() {
        this._signals?.disconnectAll();
        this._signals = null;
        this._stylesheet?.unload();
        this._stylesheet = null;
        Main.uiGroup.remove_style_class_name(LIGHT_CLASS);
        Main.uiGroup.remove_style_class_name(MENUS_CLASS);
        this._light = undefined;
        this._started = false;
    }

    _sync() {
        if (!this._stylesheet)
            return;
        this._started = true;
        const light = isLightStyle();
        if (light === this._light)
            return;
        this._light = light;
        if (light)
            Main.uiGroup.add_style_class_name(LIGHT_CLASS);
        else
            Main.uiGroup.remove_style_class_name(LIGHT_CLASS);
        if (this.settings.get_boolean('macos-style-panels'))
            Main.uiGroup.add_style_class_name(MENUS_CLASS);
        else
            Main.uiGroup.remove_style_class_name(MENUS_CLASS);
        this._stylesheet.load(this._css(light));
    }

    _css(light) {
        const {base, hover, active, stacked, border} =
            glassColors(this.settings.get_double('panel-opacity'), light);
        const radius = this.settings.get_int('panel-corner-radius');
        // The overview keeps white text in both styles, so the search
        // result cards keep dark glass in both.
        const search = glassColors(this.settings.get_double('panel-opacity'), false);
        const tint = key => this.settings.get_double(key).toFixed(2);
        // The dock's glass is dark or light with the system style. The top
        // bar and the overview keep white text in both styles, so their tint
        // stays dark.
        const dockRgb = light ? '246, 246, 248' : '30, 30, 32';
        const menuShadow = `0 4px 16px 0 rgba(0, 0, 0, ${light ? 0.14 : 0.25})`;
        const state = (list, pseudo) => list.map(s => `${s}:${pseudo}`).join(',\n');
        return `
.${MENUS_CLASS} .popup-menu-content {
  border: 1px solid ${border};
  border-radius: ${radius}px;
  box-shadow: ${menuShadow};
}

#panel.maclike-transparent-panel {
  background-color: rgba(0, 0, 0, ${tint('panel-tint-opacity')}) !important;
}

.maclike-transparent-dock .dash-background {
  background-color: rgba(${dockRgb}, ${tint('dock-tint-opacity')}) !important;
  border: 1px solid ${border} !important;
}

.maclike-overview-tint {
  background-color: rgba(0, 0, 0, ${tint('overview-tint-opacity')});
}

${POPUPS.join(',\n')} {
  background-color: ${base};
}

.maclike-blurred-popup.message:hover,
.maclike-blurred-popup.notification-banner:hover {
  background-color: ${hover};
}

/* Overview search results: the shared glass, always dark. */
.maclike-blurred-search.search-section-content {
  background-color: ${search.base} !important;
  border-color: ${search.border};
}

${PANELS.join(',\n')} {
  background-color: ${base} !important;
}

.message.maclike-banner:hover {
  background-color: ${hover} !important;
}

${NC_CARDS.join(',\n')},
.maclike-nc .message-list-clear-button {
  background-color: ${base} !important;
  border-color: ${border} !important;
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
