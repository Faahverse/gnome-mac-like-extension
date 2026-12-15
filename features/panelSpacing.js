// Space between the top bar's buttons, for example between Quick Settings
// and the clock when the clock sits on the right. The left, center and right
// parts of the top bar are each a box of buttons; this sets the gap between
// the buttons in all three, including buttons other extensions add later.

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Feature} from '../lib/feature.js';

export class PanelSpacingFeature extends Feature {
    static keys = ['panel-button-spacing'];

    constructor(settings) {
        super('panel-spacing', settings);
    }

    shouldEnable() {
        return this.settings.get_int('panel-button-spacing') > 0;
    }

    enable() {
        const spacing = this.settings.get_int('panel-button-spacing');
        this._boxes = [];
        for (const box of [Main.panel._leftBox, Main.panel._centerBox, Main.panel._rightBox]) {
            if (!box)
                continue;
            const oldStyle = box.get_style();
            box.set_style(`${oldStyle ?? ''}spacing: ${spacing}px;`);
            this._boxes.push({box, oldStyle});
        }
    }

    disable() {
        for (const {box, oldStyle} of this._boxes ?? [])
            box.set_style(oldStyle);
        this._boxes = null;
    }
}
