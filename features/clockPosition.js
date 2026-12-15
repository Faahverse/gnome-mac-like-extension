// Moves the clock (and with it the calendar and notification panel) to the
// right end of the top bar, where macOS keeps it.

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Feature} from '../lib/feature.js';
import {SignalManager} from '../lib/signals.js';

export class ClockPositionFeature extends Feature {
    static keys = ['clock-position'];

    constructor(settings) {
        super('clock-position', settings);
    }

    shouldEnable() {
        return this.settings.get_string('clock-position') === 'right';
    }

    enable() {
        this._container = Main.panel.statusArea.dateMenu?.container ?? null;
        if (!this._container)
            return;

        this._oldParent = this._container.get_parent();
        this._oldIndex = this._oldParent?.get_children().indexOf(this._container) ?? -1;
        this._moveRight();

        // The panel puts the clock back in place when the session mode
        // changes, so move it again afterwards.
        this._signals = new SignalManager();
        this._signals.connect(Main.sessionMode, 'updated', () => this._moveRight());
    }

    disable() {
        this._signals?.disconnectAll();
        this._signals = null;

        const container = this._container;
        if (container && this._oldParent) {
            container.get_parent()?.remove_child(container);
            const count = this._oldParent.get_n_children();
            const index = this._oldIndex < 0 ? count : Math.min(this._oldIndex, count);
            this._oldParent.insert_child_at_index(container, index);
        }

        this._container = null;
        this._oldParent = null;
        this._oldIndex = -1;
    }

    _moveRight() {
        const container = this._container;
        const rightBox = Main.panel._rightBox;
        if (!container || !rightBox)
            return;

        const parent = container.get_parent();
        if (parent === rightBox &&
            rightBox.get_child_at_index(rightBox.get_n_children() - 1) === container)
            return;

        parent?.remove_child(container);
        rightBox.add_child(container);
    }
}
