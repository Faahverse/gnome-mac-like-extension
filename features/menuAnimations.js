// macOS-style open and close animations for top bar menus.
//
// Quick Settings "pops" out of its top bar button the way Control Center
// does: it starts slightly smaller and springs to full size, growing from
// the point under the button. With the clock on the right, the calendar and
// notification panel slides in from the right edge like Notification Center.
//
// GNOME Shell's own BoxPointer fade still runs on the menu's outer actor;
// this feature only scales and moves the menu's content box, so the two
// animations never fight over the same property.

import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {CurveAnimation, readAnimationSettings} from '../lib/animation.js';
import {Feature} from '../lib/feature.js';
import {syncQuickSettingsOverlay} from '../lib/qsOverlay.js';
import {SignalManager} from '../lib/signals.js';

const POP_START_SCALE = 0.86;
const SLIDE_START_SCALE = 0.97;
const SLIDE_DISTANCE = 64; // px
const CLOSE_DURATION = 150; // ms, matches the shell's own fade-out
const CLOSE_SCALE = 0.95;

export class MenuAnimationsFeature extends Feature {
    static keys = [
        'animate-quick-settings',
        'animate-date-menu',
        'animate-all-menus',
        'animation-style',
        'animation-duration',
        'animation-bounce',
        'clock-position',
    ];

    constructor(settings) {
        super('menu-animations', settings);
    }

    shouldEnable() {
        const s = this.settings;
        if (s.get_string('animation-style') === 'none')
            return false;
        return s.get_boolean('animate-quick-settings') ||
            s.get_boolean('animate-date-menu') ||
            s.get_boolean('animate-all-menus');
    }

    enable() {
        this._signals = new SignalManager();
        this._states = new Map();

        const s = this.settings;
        const area = Main.panel.statusArea;

        if (s.get_boolean('animate-quick-settings'))
            this._watch(area.quickSettings?.menu, 'pop');

        if (s.get_boolean('animate-date-menu')) {
            const kind = s.get_string('clock-position') === 'right' ? 'slide' : 'pop';
            this._watch(area.dateMenu?.menu, kind);
        }

        if (s.get_boolean('animate-all-menus')) {
            for (const [role, button] of Object.entries(area)) {
                if (role === 'quickSettings' || role === 'dateMenu')
                    continue;
                this._watch(button?.menu, 'pop');
            }
        }
    }

    disable() {
        this._signals?.disconnectAll();
        this._signals = null;

        for (const state of this._states?.values() ?? []) {
            this._stop(state);
            this._resetBox(state);
            state.menu.box.set_pivot_point(...state.originalPivot);
        }
        this._states = null;
    }

    _watch(menu, kind) {
        // Buttons without a real menu have a PopupDummyMenu with no box.
        if (!menu?.box || !menu.actor || this._states.has(menu))
            return;

        const state = {
            menu,
            kind,
            animation: null,
            originalPivot: menu.box.get_pivot_point(),
        };
        this._states.set(menu, state);

        this._signals.connect(menu, 'open-state-changed',
            (_menu, open) => this._onOpenStateChanged(state, open));
        // The BoxPointer hides itself once its fade-out has finished.
        this._signals.connect(menu.actor, 'hide', () => {
            this._stop(state);
            this._resetBox(state);
        });
        // When a menu goes away (its indicator was removed, or the shell is
        // shutting down) its actors are already being disposed, so only drop
        // our bookkeeping and never touch them again.
        const forget = obj => {
            state.animation?.stop();
            state.animation = null;
            this._signals?.disconnectFrom(obj);
            this._states?.delete(menu);
        };
        this._signals.connect(menu.actor, 'destroy', () => forget(menu.actor));
        this._signals.connect(menu, 'destroy', () => forget(menu));
    }

    _onOpenStateChanged(state, open) {
        this._stop(state);

        const params = readAnimationSettings(this.settings);
        if (!params) {
            this._resetBox(state);
            return;
        }

        if (open)
            this._animateOpen(state, params);
        else
            this._animateClose(state);
    }

    _animateOpen(state, params) {
        const box = state.menu.box;
        const slide = state.kind === 'slide';
        const fromScale = slide ? SLIDE_START_SCALE : POP_START_SCALE;
        const fromX = slide ? SLIDE_DISTANCE : 0;
        let pivotSet = false;

        box.set_pivot_point(slide ? 1 : 0.5, 0);

        state.animation = new CurveAnimation(box, {
            ...params,
            onUpdate: value => {
                // The menu is only laid out after it starts opening, so the
                // grow point under the button is worked out on the first frame.
                if (!pivotSet && box.has_allocation()) {
                    box.set_pivot_point(this._pivotX(state), 0);
                    pivotSet = true;
                }
                const scale = fromScale + (1 - fromScale) * value;
                box.set_scale(scale, scale);
                box.translation_x = fromX * (1 - value);
            },
            onComplete: () => {
                state.animation = null;
                this._resetBox(state);
                // GNOME placed the Quick Settings menus while the panel was
                // still moving, so place them again now it has settled.
                syncQuickSettingsOverlay(state.menu);
            },
        });
        state.animation.start();
    }

    _animateClose(state) {
        const box = state.menu.box;
        // A menu closed without animation is hidden before we hear about it,
        // so there is nothing to animate and the 'hide' reset already ran.
        if (!state.menu.actor.visible) {
            this._resetBox(state);
            return;
        }

        box.ease({
            scale_x: CLOSE_SCALE,
            scale_y: CLOSE_SCALE,
            translation_x: state.kind === 'slide' ? SLIDE_DISTANCE / 2 : 0,
            duration: CLOSE_DURATION,
            mode: Clutter.AnimationMode.EASE_IN_QUAD,
            onStopped: isFinished => {
                // If the menu hid before our ease ended, the 'hide' handler
                // has already run, so put the box back now.
                if (isFinished && !state.menu.actor.visible)
                    this._resetBox(state);
            },
        });
    }

    _pivotX(state) {
        if (state.kind === 'slide')
            return 1;

        const box = state.menu.box;
        const source = state.menu.sourceActor;
        const parent = box.get_parent();
        if (!source || !parent)
            return 0.5;

        const alloc = box.get_allocation_box();
        const width = alloc.get_width();
        if (width <= 0)
            return 0.5;

        const [parentX] = parent.get_transformed_position();
        const [sourceX] = source.get_transformed_position();
        const [sourceWidth] = source.get_transformed_size();
        const pivot = (sourceX + sourceWidth / 2 - (parentX + alloc.x1)) / width;
        return Math.min(1, Math.max(0, pivot));
    }

    _stop(state) {
        state.animation?.stop();
        state.animation = null;
        state.menu.box.remove_all_transitions();
    }

    _resetBox(state) {
        const box = state.menu.box;
        box.set_scale(1, 1);
        box.translation_x = 0;
    }
}
