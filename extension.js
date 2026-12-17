// Mac-Like Shell: one extension that makes GNOME Shell look and feel more
// like macOS. Each feature lives in its own module under features/ and can be
// turned on or off in the settings window; changing a setting reloads only
// the feature it belongs to.

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {ActivitiesButtonFeature} from './features/activitiesButton.js';
import {BlurFeature} from './features/blur.js';
import {GlassFeature} from './features/glass.js';
import {ClockPositionFeature} from './features/clockPosition.js';
import {ControlCenterFeature} from './features/controlCenter.js';
import {MenuAnimationsFeature} from './features/menuAnimations.js';
import {MenuSwitchingFeature} from './features/menuSwitching.js';
import {NotificationCenterFeature} from './features/notificationCenter.js';
import {NotificationsFeature} from './features/notifications.js';
import {PanelSpacingFeature} from './features/panelSpacing.js';
import {PanelStyleFeature} from './features/panelStyle.js';

export default class MacLikeShellExtension extends Extension {
    enable() {
        this._settings = this.getSettings();

        // Order matters a little: the clock is moved before the menu
        // animations read where it is, and styles go on before the blur.
        this._features = [
            new ClockPositionFeature(this._settings),
            new ControlCenterFeature(this._settings),
            new PanelSpacingFeature(this._settings),
            new ActivitiesButtonFeature(this._settings),
            new PanelStyleFeature(this._settings),
            new GlassFeature(this._settings),
            new NotificationCenterFeature(this._settings),
            new BlurFeature(this._settings),
            new MenuSwitchingFeature(this._settings),
            new MenuAnimationsFeature(this._settings),
            new NotificationsFeature(this._settings),
        ];

        this._settingsIds = [];
        for (const feature of this._features) {
            this._enableFeature(feature);
            for (const key of feature.constructor.keys) {
                this._settingsIds.push(this._settings.connect(`changed::${key}`,
                    () => this._reloadFeature(feature)));
            }
        }
    }

    disable() {
        for (const id of this._settingsIds ?? [])
            this._settings.disconnect(id);
        this._settingsIds = null;

        for (const feature of [...this._features ?? []].reverse())
            this._disableFeature(feature);
        this._features = null;

        this._settings = null;
    }

    _enableFeature(feature) {
        if (feature.active || !feature.shouldEnable())
            return;

        try {
            feature.enable();
            feature.active = true;
        } catch (e) {
            console.error(`[Mac-Like Shell] Could not enable ${feature.name}:`, e);
            // Undo whatever part of it did get set up.
            feature.active = true;
            this._disableFeature(feature);
        }
    }

    _disableFeature(feature) {
        if (!feature.active)
            return;

        try {
            feature.disable();
        } catch (e) {
            console.error(`[Mac-Like Shell] Could not disable ${feature.name}:`, e);
        }
        feature.active = false;
    }

    _reloadFeature(feature) {
        this._disableFeature(feature);
        this._enableFeature(feature);
    }
}
