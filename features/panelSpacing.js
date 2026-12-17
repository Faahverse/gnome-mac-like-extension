// Space between the top bar's buttons, for example between Quick Settings
// and the clock when the clock sits on the right. The left, center and right
// parts of the top bar are each a box of buttons; this sets the gap between
// the buttons in all three, including buttons other extensions add later.
// It also sets each button's own side padding: GNOME pads every top bar
// button by 12 px on each side, so the status icons sit far apart; macOS
// keeps them closer.

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Feature} from '../lib/feature.js';
import {DynamicStylesheet} from '../lib/dynamicStyle.js';

// GNOME's own side padding for a top bar button.
const GNOME_PADDING = 12;

export class PanelSpacingFeature extends Feature {
    static keys = ['panel-button-spacing', 'panel-button-padding'];

    constructor(settings) {
        super('panel-spacing', settings);
    }

    shouldEnable() {
        return this.settings.get_int('panel-button-spacing') > 0 ||
            this.settings.get_int('panel-button-padding') !== GNOME_PADDING;
    }

    enable() {
        const padding = this.settings.get_int('panel-button-padding');
        if (padding !== GNOME_PADDING) {
            // The button box reads these two values whenever its style
            // changes, so buttons added later pick them up too.
            this._stylesheet = new DynamicStylesheet('panel-spacing');
            this._stylesheet.load(`#panel .panel-button {
  -natural-hpadding: ${padding}px;
  -minimum-hpadding: ${Math.min(padding, 6)}px;
}

#panel .panel-button .system-status-icon {
  padding: 0 2px;
  margin: 0;
}
`);
            this._relayout();
        }

        const spacing = this.settings.get_int('panel-button-spacing');
        this._boxes = [];
        for (const box of [Main.panel._leftBox, Main.panel._centerBox, Main.panel._rightBox]) {
            if (!box || spacing === 0)
                continue;
            const oldStyle = box.get_style();
            box.set_style(`${oldStyle ?? ''}spacing: ${spacing}px;`);
            this._boxes.push({box, oldStyle});
        }
    }

    disable() {
        if (this._stylesheet) {
            this._stylesheet.unload();
            this._stylesheet = null;
            this._relayout();
        }
        for (const {box, oldStyle} of this._boxes ?? [])
            box.set_style(oldStyle);
        this._boxes = null;
    }

    // A button keeps its old width until something asks it to measure
    // again, so ask each one after the padding changes.
    _relayout() {
        for (const box of [Main.panel._leftBox, Main.panel._centerBox, Main.panel._rightBox]) {
            for (const container of box?.get_children() ?? []) {
                container.get_first_child()?.queue_relayout();
                container.queue_relayout();
            }
        }
    }
}
