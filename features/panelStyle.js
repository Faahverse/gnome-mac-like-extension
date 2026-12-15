// macOS-style look for Quick Settings (like Control Center) and the
// calendar and notification panel (like Notification Center): rounded,
// translucent panels with grouped tiles. The tile styling lives in
// stylesheet.css under the classes added here; the corner radius and tint
// come from the settings and are applied as inline style.

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Feature} from '../lib/feature.js';

export class PanelStyleFeature extends Feature {
    static keys = ['macos-style-panels', 'panel-corner-radius', 'panel-opacity', 'notification-center-layout'];

    constructor(settings) {
        super('panel-style', settings);
    }

    shouldEnable() {
        return this.settings.get_boolean('macos-style-panels');
    }

    enable() {
        this._styled = [];
        const area = Main.panel.statusArea;
        this._restyle(area.quickSettings?.menu?.box, 'maclike-qs');
        // The Notification Center layout has no panel behind its cards.
        if (!this.settings.get_boolean('notification-center-layout'))
            this._restyle(area.dateMenu?.menu?.box, 'maclike-calendar');
    }

    disable() {
        for (const {box, styleClass, oldStyle} of this._styled ?? []) {
            box.remove_style_class_name('maclike-panel');
            box.remove_style_class_name(styleClass);
            box.set_style(oldStyle);
        }
        this._styled = null;
    }

    _restyle(box, styleClass) {
        if (!box)
            return;

        const oldStyle = box.get_style();
        box.add_style_class_name('maclike-panel');
        box.add_style_class_name(styleClass);
        box.set_style(`${oldStyle ?? ''}${panelInlineStyle(this.settings)}`);
        this._styled.push({box, styleClass, oldStyle});
    }
}

/**
 * Inline CSS for a macOS-style panel, from the user's radius and tint.
 *
 * @param {import('gi://Gio').default.Settings} settings - extension settings
 * @returns {string} CSS declarations
 */
export function panelInlineStyle(settings) {
    const radius = settings.get_int('panel-corner-radius');
    const opacity = settings.get_double('panel-opacity').toFixed(2);
    return `border-radius: ${radius}px; background-color: rgba(30, 30, 32, ${opacity});`;
}
