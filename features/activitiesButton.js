// Hides the Activities button on the left of the top bar, as macOS has no
// such button. The overview still opens with the Super key, a hot corner
// or a gesture. GNOME shows its top bar buttons again when the session
// changes (after unlocking, for example), so the button is hidden again
// whenever it comes back.

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Feature} from '../lib/feature.js';

export class ActivitiesButtonFeature extends Feature {
    static keys = ['hide-activities-button'];

    constructor(settings) {
        super('activities-button', settings);
    }

    shouldEnable() {
        return this.settings.get_boolean('hide-activities-button');
    }

    enable() {
        this._container = Main.panel.statusArea.activities?.container ?? null;
        if (!this._container)
            return;
        this._container.hide();
        this._visibleId = this._container.connect('notify::visible', () => {
            if (this._container.visible && !Main.sessionMode.isLocked)
                this._container.hide();
        });
    }

    disable() {
        if (!this._container)
            return;
        this._container.disconnect(this._visibleId);
        if (!Main.sessionMode.isLocked)
            this._container.show();
        this._container = null;
    }
}
