// "Static" blur: a blurred copy of the wallpaper placed behind a piece of
// the shell, such as the top bar or a dock, lined up with the real wallpaper
// so it looks like the shell element is frosted glass over the desktop.
// It is cheap because the wallpaper rarely changes, and it never picks up
// windows behind it. This is the default way Blur my Shell blurs the top bar
// and docks too.
//
// Layout:
//   parent (the shell's own container)
//     holder   - zero-size, so it does not change the parent's layout
//       window - clipped to the area of `target`
//         group - a Meta.BackgroundGroup positioned so the wallpaper copy
//                 lines up with the monitor
// The blur effect sits on `window`, so only the visible part is blurred.

import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Background from 'resource:///org/gnome/shell/ui/background.js';

import {MacBlurEffect} from './blurEffect.js';
import {SignalManager} from './signals.js';

export class StaticBlurSurface {
    /**
     * @param {object} params
     * @param {Clutter.Actor} params.target - the actor to put the blur behind
     * @param {Clutter.Actor} params.parent - container to add the blur to
     * @param {Clutter.Actor|null} params.below - sibling to stack under, or
     *   null to go to the bottom of `parent`
     * @param {number} params.sigma - blur strength
     * @param {number} params.brightness - 1 keeps the colors, lower darkens
     * @param {St.Widget|null} params.radiusSource - widget whose CSS corner
     *   radius the blur copies (defaults to `target`)
     */
    constructor({target, parent, below = null, sigma, brightness, radiusSource = null}) {
        this._target = target;
        this._signals = new SignalManager();
        this._laterId = 0;
        this._backgroundManager = null;
        this._monitorIndex = -1;

        this.holder = new Clutter.Actor({name: 'maclike-static-blur'});
        this.holder.set_size(0, 0);
        // Hidden until it has been lined up with the target the first time.
        this._window = new Clutter.Actor({clip_to_allocation: true, visible: false});
        this._group = new Meta.BackgroundGroup();
        this._window.add_child(this._group);
        this.holder.add_child(this._window);

        this.effect = new MacBlurEffect({
            mode: 'actor',
            sigma,
            brightness,
            radiusSource: radiusSource ?? target,
        });
        this._window.add_effect(this.effect);

        if (below)
            parent.insert_child_below(this.holder, below);
        else
            parent.insert_child_at_index(this.holder, 0);

        // Follow the target and every container above it, since docks slide
        // in and out by moving a parent.
        for (let actor = target; actor && actor !== global.stage; actor = actor.get_parent()) {
            this._signals.connect(actor, 'notify::allocation', () => this._queueUpdate());
            this._signals.connect(actor, 'notify::translation-x', () => this._queueUpdate());
            this._signals.connect(actor, 'notify::translation-y', () => this._queueUpdate());
        }
        this._signals.connect(this.holder, 'notify::allocation', () => this._queueUpdate());
        this._signals.connect(Main.layoutManager, 'monitors-changed', () => {
            this._monitorIndex = -1;
            this._queueUpdate();
        });
        // The target or its container may be destroyed (a dock is rebuilt
        // when its settings change); clean up before its children go.
        this._signals.connect(target, 'destroy', () => this.destroy());
        this._signals.connect(parent, 'destroy', () => this.destroy());
        this._signals.connect(this.holder, 'destroy', () => {
            this._holderGone = true;
            this.destroy();
        });

        this._update();
    }

    get destroyed() {
        return this.holder === null;
    }

    setParams(params) {
        this.effect?.setParams(params);
    }

    destroy() {
        if (!this.holder)
            return;
        this._signals.disconnectAll();
        if (this._laterId) {
            global.compositor.get_laters().remove(this._laterId);
            this._laterId = 0;
        }
        if (!this._holderGone) {
            this._backgroundManager?.destroy();
            this.holder.destroy();
        }
        this._backgroundManager = null;
        this.holder = null;
        this.effect = null;
    }

    _queueUpdate() {
        if (this._laterId || !this.holder)
            return;
        this._laterId = global.compositor.get_laters().add(
            Meta.LaterType.BEFORE_REDRAW, () => {
                this._laterId = 0;
                this._update();
                return false;
            });
    }

    _update() {
        if (!this.holder)
            return;

        const target = this._target;
        // Not on screen yet (a dock while the shell starts): measuring it
        // now would make St log warnings. Its first allocation updates it.
        if (!target.get_stage())
            return;
        const monitorIndex = Main.layoutManager.findIndexForActor(target);
        const monitor = Main.layoutManager.monitors[monitorIndex];
        if (!monitor)
            return;

        if (monitorIndex !== this._monitorIndex) {
            this._monitorIndex = monitorIndex;
            this._backgroundManager?.destroy();
            this._group.destroy_all_children();
            this._backgroundManager = new Background.BackgroundManager({
                container: this._group,
                monitorIndex,
                controlPosition: false,
                vignette: false,
            });
        }

        // Use the last known layout even when a relayout is pending: if the
        // places change, notify::allocation brings us back here. (Waiting
        // for has_allocation() could miss the only update we get.)
        // transform_stage_point() fails on a zero-size actor such as the
        // holder, so work in stage coordinates. The shell does not scale the
        // top bar or a dock, so a plain offset is enough.
        const [x, y] = target.get_transformed_position();
        const [holderX, holderY] = this.holder.get_transformed_position();
        const {width, height} = target;
        if (![x, y, holderX, holderY, width, height].every(Number.isFinite) || !width || !height)
            return;

        this._window.set_position(Math.round(x - holderX), Math.round(y - holderY));
        this._window.set_size(Math.round(width), Math.round(height));
        this._window.show();
        // The wallpaper copy starts at the monitor's corner.
        this._group.set_position(Math.round(monitor.x - x), Math.round(monitor.y - y));
    }
}
