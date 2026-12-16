// macOS-style notification banners: shown at the top right, sliding in from
// the right edge, with a rounded translucent look.

import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {CurveAnimation, readAnimationSettings} from '../lib/animation.js';
import {Feature} from '../lib/feature.js';
import {SignalManager} from '../lib/signals.js';
import {panelInlineStyle} from './panelStyle.js';

const SLIDE_MARGIN = 24; // px past the banner's own width

export class NotificationsFeature extends Feature {
    static keys = [
        'macos-notifications',
        'notification-banner-width',
        'panel-corner-radius',
        'panel-opacity',
        'animation-style',
        'animation-duration',
        'animation-bounce',
    ];

    constructor(settings) {
        super('notifications', settings);
    }

    shouldEnable() {
        return this.settings.get_boolean('macos-notifications') ||
            this.settings.get_int('notification-banner-width') > 0;
    }

    get _macos() {
        return this.settings.get_boolean('macos-notifications');
    }

    enable() {
        this._signals = new SignalManager();
        this._banners = new Map(); // banner -> {oldStyle, animation}

        const tray = Main.messageTray;
        this._bin = tray?._bannerBin ?? null;
        if (!this._bin) {
            console.warn('[Mac-Like Shell] Notification banner container not found; banner style is off.');
            return;
        }

        if (this._macos) {
            this._oldAlignment = tray.bannerAlignment;
            tray.bannerAlignment = Clutter.ActorAlign.END;
        }

        for (const child of this._bin.get_children())
            this._styleBanner(child);
        this._signals.connect(this._bin, 'child-added', (_bin, banner) => {
            this._styleBanner(banner);
            if (this._macos)
                this._slideIn(banner);
        });
    }

    disable() {
        this._signals?.disconnectAll();
        this._signals = null;

        for (const [banner, entry] of this._banners ?? []) {
            entry.animation?.stop();
            banner.translation_x = 0;
            banner.remove_style_class_name('maclike-banner');
            banner.set_style(entry.oldStyle ?? null);
        }
        this._banners = null;

        if (this._bin && this._oldAlignment !== undefined)
            Main.messageTray.bannerAlignment = this._oldAlignment;
        this._bin = null;
        this._oldAlignment = undefined;
    }

    _styleBanner(banner) {
        if (this._banners.has(banner))
            return;

        const oldStyle = banner.get_style();
        let style = oldStyle ?? '';
        if (this._macos) {
            banner.add_style_class_name('maclike-banner');
            style += panelInlineStyle(this.settings);
        }
        const width = this.settings.get_int('notification-banner-width');
        if (width > 0)
            style += `width: ${Math.max(width, 240)}px;`;
        banner.set_style(style || null);
        this._banners.set(banner, {oldStyle, animation: null});

        this._signals.connect(banner, 'destroy', () => {
            this._banners?.get(banner)?.animation?.stop();
            this._banners?.delete(banner);
            this._signals?.disconnectFrom(banner);
        });
    }

    _slideIn(banner) {
        const params = readAnimationSettings(this.settings);
        const entry = this._banners.get(banner);
        if (!params || !entry)
            return;

        let distance = 0;
        entry.animation = new CurveAnimation(banner, {
            ...params,
            onUpdate: value => {
                if (!distance) {
                    // The banner is laid out after it is added; until then
                    // keep it pushed off to the right by a safe amount.
                    distance = banner.has_allocation() && banner.width > 0
                        ? banner.width + SLIDE_MARGIN
                        : 0;
                }
                banner.translation_x = (distance || 480) * (1 - value);
            },
            onComplete: () => {
                entry.animation = null;
                banner.translation_x = 0;
            },
        });
        entry.animation.start();
    }
}
