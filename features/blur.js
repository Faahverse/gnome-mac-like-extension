// Frosted blur for the top bar, the overview, Quick Settings, the calendar
// panel and notification banners, in the spirit of "Blur my Shell".
//
// Two kinds of blur are used:
// - Background blur (Shell.BlurMode.BACKGROUND) blurs whatever is drawn
//   behind an actor, live. It is used for the top bar, the menus and the
//   notification banners, so windows behind them show through frosted.
// - Actor blur (Shell.BlurMode.ACTOR) blurs an actor's own content. The
//   overview gets its own wallpaper copy, blurred this way, placed at the
//   bottom of the overview so the app grid and workspaces sit on top of it.

import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Background from 'resource:///org/gnome/shell/ui/background.js';

import {Feature} from '../lib/feature.js';
import {SignalManager} from '../lib/signals.js';

const EFFECT_NAME = 'maclike-shell-blur';

// The top bar and the menus' outer BoxPointer draw themselves into an
// offscreen buffer (OffscreenRedirect.ALWAYS). A background blur inside such
// an actor only sees that empty buffer, not the screen behind it, so the
// redirect is turned off while the blur is on and restored afterwards.
const NO_REDIRECT = Clutter.OffscreenRedirect.NONE;

export class BlurFeature extends Feature {
    static keys = [
        'blur-panel',
        'blur-overview',
        'blur-popups',
        'blur-notifications',
        'blur-radius',
        'blur-brightness',
        'overview-brightness',
    ];

    constructor(settings) {
        super('blur', settings);
    }

    shouldEnable() {
        const s = this.settings;
        return s.get_boolean('blur-panel') ||
            s.get_boolean('blur-overview') ||
            s.get_boolean('blur-popups') ||
            s.get_boolean('blur-notifications');
    }

    enable() {
        this._signals = new SignalManager();
        this._blurred = new Set(); // actors we added an effect to
        this._styled = new Set(); // [actor, styleClass] pairs, as strings below
        this._overviewGroup = null;
        this._overviewManagers = [];
        this._redirects = new Map(); // actor -> original offscreen redirect

        const s = this.settings;
        if (s.get_boolean('blur-panel'))
            this._blurPanel();
        if (s.get_boolean('blur-overview'))
            this._blurOverview();
        if (s.get_boolean('blur-popups'))
            this._blurPopups();
        if (s.get_boolean('blur-notifications'))
            this._blurBanners();

        const themeContext = St.ThemeContext.get_for_stage(global.stage);
        this._signals.connect(themeContext, 'notify::scale-factor',
            () => this._updateRadius());
    }

    disable() {
        this._signals?.disconnectAll();
        this._signals = null;

        for (const actor of this._blurred ?? [])
            actor.remove_effect_by_name(EFFECT_NAME);
        this._blurred = null;

        for (const {actor, styleClass} of this._styled ?? [])
            actor.remove_style_class_name(styleClass);
        this._styled = null;

        for (const [actor, redirect] of this._redirects ?? [])
            actor.set_offscreen_redirect(redirect);
        this._redirects = null;

        for (const manager of this._overviewManagers ?? [])
            manager.destroy();
        this._overviewManagers = null;

        this._overviewGroup?.destroy();
        this._overviewGroup = null;
    }

    // --- helpers -----------------------------------------------------------

    get _radius() {
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        return this.settings.get_int('blur-radius') * scale;
    }

    _makeEffect(mode, brightness) {
        return new Shell.BlurEffect({
            mode,
            brightness,
            radius: this._radius,
        });
    }

    _updateRadius() {
        const radius = this._radius;
        for (const actor of this._blurred)
            actor.get_effect(EFFECT_NAME)?.set({radius});
    }

    _addBlur(actor, mode, brightness) {
        if (!actor || actor.get_effect(EFFECT_NAME))
            return;

        actor.add_effect_with_name(EFFECT_NAME, this._makeEffect(mode, brightness));
        this._blurred.add(actor);

        // Forget actors that go away while we are enabled (banners do).
        this._signals.connect(actor, 'destroy', () => {
            this._blurred?.delete(actor);
            this._signals?.disconnectFrom(actor);
            for (const entry of this._styled ?? []) {
                if (entry.actor === actor)
                    this._styled.delete(entry);
            }
        });
    }

    _disableRedirect(actor) {
        if (!actor || this._redirects.has(actor))
            return;

        this._redirects.set(actor, actor.get_offscreen_redirect());
        actor.set_offscreen_redirect(NO_REDIRECT);
        this._signals.connect(actor, 'destroy', () => {
            this._redirects?.delete(actor);
            this._signals?.disconnectFrom(actor);
        });
    }

    _addStyle(actor, styleClass) {
        if (!actor)
            return;
        actor.add_style_class_name(styleClass);
        this._styled.add({actor, styleClass});
    }

    // --- top bar -----------------------------------------------------------

    _blurPanel() {
        this._addBlur(Main.panel, Shell.BlurMode.BACKGROUND,
            this.settings.get_double('blur-brightness'));
        this._addStyle(Main.panel, 'maclike-translucent-panel');
        this._disableRedirect(Main.panel);
    }

    // --- overview ----------------------------------------------------------

    _blurOverview() {
        this._overviewGroup = new Meta.BackgroundGroup({
            name: 'maclike-overview-background',
        });
        Main.layoutManager.overviewGroup.insert_child_at_index(
            this._overviewGroup, 0);

        this._addBlur(this._overviewGroup, Shell.BlurMode.ACTOR,
            this.settings.get_double('overview-brightness'));

        this._createOverviewBackgrounds();
        this._signals.connect(Main.layoutManager, 'monitors-changed',
            () => this._createOverviewBackgrounds());
    }

    _createOverviewBackgrounds() {
        for (const manager of this._overviewManagers)
            manager.destroy();
        this._overviewManagers = [];
        this._overviewGroup.destroy_all_children();

        for (let i = 0; i < Main.layoutManager.monitors.length; i++) {
            this._overviewManagers.push(new Background.BackgroundManager({
                container: this._overviewGroup,
                monitorIndex: i,
                vignette: false,
            }));
        }
    }

    // --- Quick Settings and calendar panel ---------------------------------

    _blurPopups() {
        const area = Main.panel.statusArea;
        const brightness = this.settings.get_double('blur-brightness');

        for (const menu of [area.quickSettings?.menu, area.dateMenu?.menu]) {
            if (!menu?.box || !menu.actor)
                continue;
            this._addBlur(menu.box, Shell.BlurMode.BACKGROUND, brightness);
            this._addStyle(menu.box, 'maclike-blurred-popup');
            // Quick Settings wraps its BoxPointer in another actor, so
            // look for the BoxPointer itself first.
            this._disableRedirect(menu._boxPointer ?? menu.actor);
        }
    }

    // --- notification banners ----------------------------------------------

    _blurBanners() {
        const bin = Main.messageTray?._bannerBin;
        if (!bin) {
            console.warn('[Mac-Like Shell] Notification banner container not found; banner blur is off.');
            return;
        }

        const brightness = this.settings.get_double('blur-brightness');
        const blurBanner = banner => {
            this._addBlur(banner, Shell.BlurMode.BACKGROUND, brightness);
            this._addStyle(banner, 'maclike-blurred-popup');
        };

        for (const child of bin.get_children())
            blurBanner(child);
        this._signals.connect(bin, 'child-added', (_bin, child) => blurBanner(child));
    }
}
