// Frame-driven animations with a macOS-like damped spring curve.
//
// Clutter's built-in easing modes have no real spring, so this drives a
// Clutter.Timeline and maps its linear progress through a spring function.
// The caller receives a value that goes from 0 to 1 (and may overshoot 1
// slightly when the spring bounces) and applies it to whatever it animates.

import Clutter from 'gi://Clutter';
import St from 'gi://St';

/**
 * Damped spring step response, normalised so that it has settled by t = 1.
 *
 * @param {number} t - linear progress from 0 to 1
 * @param {number} bounce - 0 (no overshoot) to about 0.6 (bouncy)
 * @returns {number} the eased value
 */
export function springCurve(t, bounce) {
    if (t <= 0)
        return 0;
    if (t >= 1)
        return 1;

    // Damping ratio: 1 is critically damped (no overshoot).
    const zeta = Math.min(1, Math.max(0.2, 1 - bounce));
    // Natural frequency chosen so the motion has settled by the end.
    const omega = Math.max(7, 6.5 / zeta);

    if (zeta >= 1)
        return 1 - Math.exp(-omega * t) * (1 + omega * t);

    const omegaD = omega * Math.sqrt(1 - zeta * zeta);
    const decay = Math.exp(-zeta * omega * t);
    return 1 - decay * (Math.cos(omegaD * t) +
        (zeta * omega / omegaD) * Math.sin(omegaD * t));
}

/**
 * Cubic ease-out, used for the "smooth" style.
 *
 * @param {number} t - linear progress from 0 to 1
 * @returns {number} the eased value
 */
export function easeOutCubic(t) {
    const p = 1 - Math.min(1, Math.max(0, t));
    return 1 - p * p * p;
}

/**
 * Whether the user wants motion. GNOME 51 added a "reduce motion" setting
 * (St.ReducedMotion); older versions only have enable-animations.
 *
 * @returns {boolean} whether the user has animations turned on
 */
export function animationsEnabled() {
    const settings = St.Settings.get();
    if (!settings.enable_animations)
        return false;
    if (St.ReducedMotion !== undefined &&
        settings.reduced_motion === St.ReducedMotion.REDUCE)
        return false;
    return true;
}

/**
 * Scale a duration by the shell's slow-down factor (used when debugging).
 *
 * @param {number} ms - duration in milliseconds
 * @returns {number} adjusted duration
 */
export function adjustDuration(ms) {
    return Math.max(1, Math.round(ms * St.Settings.get().slow_down_factor));
}

/**
 * Read the animation settings shared by every animated feature.
 *
 * @param {import('gi://Gio').default.Settings} settings - extension settings
 * @returns {{style: string, duration: number, bounce: number}|null}
 *   null when the user turned the extra animations off
 */
export function readAnimationSettings(settings) {
    const style = settings.get_string('animation-style');
    if (style === 'none' || !animationsEnabled())
        return null;

    return {
        style,
        duration: adjustDuration(settings.get_int('animation-duration')),
        bounce: style === 'spring' ? settings.get_double('animation-bounce') : 0,
    };
}

/**
 * One running animation. Call stop() to cancel it early; the update callback
 * is not called again after stop().
 */
export class CurveAnimation {
    /**
     * @param {Clutter.Actor} actor - actor whose stage drives the frames
     * @param {object} params - animation parameters
     * @param {string} params.style - "spring" or "smooth"
     * @param {number} params.duration - duration in milliseconds
     * @param {number} params.bounce - spring bounce
     * @param {function(number): void} params.onUpdate - receives the eased value
     * @param {function(): void} [params.onComplete] - called when it finishes
     */
    constructor(actor, {style, duration, bounce, onUpdate, onComplete}) {
        this._curve = style === 'spring'
            ? t => springCurve(t, bounce)
            : easeOutCubic;
        this._onUpdate = onUpdate;
        this._onComplete = onComplete ?? null;

        this._timeline = new Clutter.Timeline({actor, duration});
        this._frameId = this._timeline.connect('new-frame', () => {
            this._onUpdate(this._curve(this._timeline.get_progress()));
        });
        this._completedId = this._timeline.connect('completed', () => {
            this._onUpdate(1);
            const onComplete = this._onComplete;
            this.stop();
            onComplete?.();
        });
    }

    start() {
        this._onUpdate(0);
        this._timeline?.start();
    }

    stop() {
        if (!this._timeline)
            return;

        this._timeline.disconnect(this._frameId);
        this._timeline.disconnect(this._completedId);
        this._timeline.stop();
        this._timeline = null;
        this._onComplete = null;
    }

    get running() {
        return this._timeline !== null;
    }
}
