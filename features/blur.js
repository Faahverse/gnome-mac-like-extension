// Blur for the whole shell, working the way "Blur my Shell" does:
//
// - Top bar and docks: by default a "static" blur, a blurred copy of the
//   wallpaper behind them (cheap, never shows windows). They can use a live
//   "dynamic" blur instead, which frosts whatever is behind them, windows
//   included. Their own background is made transparent so the blur shows.
//   The top bar's blur fades out in the overview, where the overview's own
//   blurred background is already behind it.
// - Overview and app grid: a blurred, darkened copy of the wallpaper.
// - App folders, menus, Quick Settings, the calendar panel, notification
//   banners, the Alt+Tab switcher, on-screen displays and the overview's
//   search result cards: live blur behind them, cut to their rounded corners.
//
// The blur itself is written for this extension (lib/blurEffect.js and
// lib/staticBlur.js); no code is taken from Blur my Shell.

import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as AppDisplay from 'resource:///org/gnome/shell/ui/appDisplay.js';
import * as Background from 'resource:///org/gnome/shell/ui/background.js';
import * as Overview from 'resource:///org/gnome/shell/ui/overview.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as SwitcherPopup from 'resource:///org/gnome/shell/ui/switcherPopup.js';

import {MacBlurEffect, trackPaintedViews, untrackPaintedViews} from '../lib/blurEffect.js';
import {Feature} from '../lib/feature.js';
import {SignalManager} from '../lib/signals.js';
import {StaticBlurSurface} from '../lib/staticBlur.js';

const EFFECT_NAME = 'maclike-shell-blur';
const OVERVIEW_EFFECT_NAME = 'maclike-shell-overview-blur';
const DOCK_CONTAINER_NAME = 'dashtodockContainer';

export class BlurFeature extends Feature {
    static keys = [
        'notification-center-layout',
        'panel-blur-sigma',
        'panel-blur-brightness',
        'dock-blur-sigma',
        'dock-blur-brightness',
        'overview-blur-sigma',
        'overview-blur-brightness',
        'popup-sigma',
        'popup-brightness',
        'blur-panel',
        'panel-blur-mode',
        'panel-unblur-in-overview',
        'blur-overview',
        'blur-dock',
        'dock-blur-mode',
        'dock-transparent',
        'blur-app-folders',
        'blur-popups',
        'blur-menus',
        'blur-notifications',
        'blur-switchers',
        'blur-osd',
        'blur-search',
    ];

    constructor(settings) {
        super('blur', settings);
    }

    shouldEnable() {
        const s = this.settings;
        return ['blur-panel', 'blur-overview', 'blur-dock', 'blur-app-folders',
            'blur-popups', 'blur-menus', 'blur-notifications', 'blur-switchers',
            'blur-osd', 'blur-search'].some(key => s.get_boolean(key));
    }

    enable() {
        trackPaintedViews();
        this._signals = new SignalManager();
        this._injections = new InjectionManager();
        this._effects = new Set(); // actors with a live blur effect on them
        this._styled = []; // {actor, styleClass}
        this._redirects = new Map(); // actor -> original offscreen redirect
        this._surfaces = new Set(); // StaticBlurSurface
        this._docks = new Map(); // dock container -> {dash, surface} or null
        this._overviewGroup = null;
        this._overviewManagers = [];

        const s = this.settings;
        const parts = [
            ['blur-panel', () => this._blurPanel()],
            ['blur-overview', () => this._blurOverview()],
            ['blur-dock', () => this._blurDocks()],
            ['blur-app-folders', () => this._blurAppFolders()],
            ['blur-popups', () => this._blurPanelMenus()],
            ['blur-menus', () => this._blurOtherMenus()],
            ['blur-notifications', () => this._blurBanners()],
            ['blur-switchers', () => this._blurSwitchers()],
            ['blur-osd', () => this._blurOsd()],
            ['blur-search', () => this._blurSearch()],
        ];
        // One part failing (say, a shell version without the actor it needs)
        // should not take the other parts down with it.
        for (const [key, setUp] of parts) {
            if (!s.get_boolean(key))
                continue;
            try {
                setUp();
            } catch (e) {
                console.error(`[Mac-Like Shell] ${key} failed:`, e);
            }
        }
    }

    disable() {
        this._injections?.clear();
        this._injections = null;

        this._signals?.disconnectAll();
        this._signals = null;

        for (const surface of [...this._surfaces ?? []])
            surface.destroy();
        this._surfaces = null;
        this._docks = null;
        this._docksWatched = false;

        for (const actor of this._effects ?? [])
            actor.remove_effect_by_name(EFFECT_NAME);
        this._effects = null;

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

        untrackPaintedViews();
    }

    // --- settings ------------------------------------------------------------

    // Strength and brightness for one part: 'panel', 'dock' or 'overview'
    // (the overview's also covers app folders).
    _shellParams(part) {
        return {
            sigma: this.settings.get_int(`${part}-blur-sigma`),
            brightness: this.settings.get_double(`${part}-blur-brightness`),
        };
    }

    get _popupParams() {
        return {
            sigma: this.settings.get_int('popup-sigma'),
            brightness: this.settings.get_double('popup-brightness'),
        };
    }

    // --- helpers -------------------------------------------------------------

    /** Live blur behind `actor`, cut to its rounded corners. */
    _addLiveBlur(actor, params) {
        if (!actor || actor.get_effect(EFFECT_NAME))
            return;

        actor.add_effect_with_name(EFFECT_NAME, new MacBlurEffect({
            mode: 'background',
            ...params,
        }));
        this._effects.add(actor);
        this._signals.connect(actor, 'destroy', () => this._effects?.delete(actor));
    }

    // A live blur reads the screen behind the actor. If the actor or a parent
    // is drawn into an offscreen buffer first (Clutter does this to fade
    // things in and out), the blur would only see that empty buffer, so that
    // buffering is turned off while the blur is on.
    _noOffscreen(actor) {
        if (!actor || this._redirects.has(actor))
            return;
        this._redirects.set(actor, actor.get_offscreen_redirect());
        actor.set_offscreen_redirect(Clutter.OffscreenRedirect.NONE);
        this._signals.connect(actor, 'destroy', () => this._redirects?.delete(actor));
    }

    _addStyle(actor, styleClass) {
        if (!actor || actor.has_style_class_name(styleClass))
            return;
        actor.add_style_class_name(styleClass);
        const entry = {actor, styleClass};
        this._styled.push(entry);
        this._signals.connect(actor, 'destroy', () => {
            this._styled = this._styled?.filter(e => e !== entry) ?? null;
        });
    }

    _addSurface(params) {
        const surface = new StaticBlurSurface(params);
        this._surfaces.add(surface);
        surface.holder.connect('destroy', () => this._surfaces?.delete(surface));
        return surface;
    }

    // --- top bar ---------------------------------------------------------------

    _blurPanel() {
        // The bar's own background goes; its tint comes from glass.js.
        this._addStyle(Main.panel, 'maclike-transparent-panel');

        let setBlurred;
        if (this.settings.get_string('panel-blur-mode') === 'dynamic') {
            this._noOffscreen(Main.panel);
            this._addLiveBlur(Main.panel, this._shellParams('panel'));
            const effect = Main.panel.get_effect(EFFECT_NAME);
            setBlurred = blurred => {
                effect.enabled = blurred;
            };
        } else {
            const surface = this._addSurface({
                target: Main.panel,
                parent: Main.layoutManager.panelBox,
                below: null,
                ...this._shellParams('panel'),
            });
            setBlurred = blurred => {
                surface.holder?.ease({
                    opacity: blurred ? 255 : 0,
                    duration: Overview.ANIMATION_TIME,
                    mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                });
            };
        }

        // In the overview the bar sits on the overview's own blurred
        // background, so its blur fades out there, like Blur my Shell.
        if (this.settings.get_boolean('panel-unblur-in-overview')) {
            this._signals.connect(Main.overview, 'showing', () => setBlurred(false));
            this._signals.connect(Main.overview, 'hiding', () => setBlurred(true));
            if (Main.overview.visible)
                setBlurred(false);
        }
    }

    // --- overview --------------------------------------------------------------

    _blurOverview() {
        this._overviewGroup = new Meta.BackgroundGroup({
            name: 'maclike-overview-background',
        });
        Main.layoutManager.overviewGroup.insert_child_at_index(this._overviewGroup, 0);

        const {sigma, brightness} = this._shellParams('overview');
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        this._overviewGroup.add_effect_with_name(OVERVIEW_EFFECT_NAME,
            new Shell.BlurEffect({
                mode: Shell.BlurMode.ACTOR,
                brightness,
                // Shell.BlurEffect takes a radius, which is twice the sigma.
                radius: sigma * 2 * scale,
            }));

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

        // A tint over the blurred wallpaper, from the settings (glass.js
        // gives it its color). It is above the backgrounds, so the blur
        // effect on the group leaves it a flat color.
        for (const monitor of Main.layoutManager.monitors) {
            this._overviewGroup.add_child(new St.Widget({
                style_class: 'maclike-overview-tint',
                x: monitor.x,
                y: monitor.y,
                width: monitor.width,
                height: monitor.height,
            }));
        }
    }

    // --- Dash to Dock and Ubuntu Dock -----------------------------------------

    _blurDocks() {
        // While the shell starts, the docks build and move their widgets
        // around; touching them then makes St log warnings. Start after.
        if (Main.layoutManager._startingUp) {
            this._signals.connect(Main.layoutManager, 'startup-complete', () => {
                if (this._docks && !this._docksWatched)
                    this._blurDocks();
            });
            return;
        }
        this._docksWatched = true;

        // The docks add their container to the stage and recreate it when
        // their settings or the monitors change, so keep watching for it.
        this._signals.connect(Main.uiGroup, 'child-added',
            (_group, actor) => this._watchDock(actor));
        this._signals.connect(Main.uiGroup, 'child-removed',
            (_group, actor) => this._forgetDock(actor));
        for (const actor of Main.uiGroup.get_children())
            this._watchDock(actor);
    }

    _watchDock(container) {
        if (container.get_name?.() !== DOCK_CONTAINER_NAME || this._docks.has(container))
            return;
        this._docks.set(container, null);

        // The dash is filled in after the container is added; try now and
        // again whenever the container gets a new size.
        const attach = () => {
            if (!this._docks?.has(container) || this._docks.get(container))
                return;
            const dash = container.dash;
            const background = dash?._background;
            // Wait until the dock is on screen and laid out. Asking an actor
            // that is not on the stage yet for its size makes St log warnings.
            if (!dash || !background || !background.get_stage() || !background.has_allocation())
                return;
            // Ubuntu Dock moves its widgets around while it sets itself up;
            // changing how they draw before the dock is shown makes St log
            // warnings, so wait until it is on screen.
            if (!container.mapped)
                return;
            if (background.get_allocation_box().get_width() < 1)
                return;
            this._docks.set(container, this._blurDock(container, dash, background));
        };
        this._signals.connect(container, 'notify::allocation', attach);
        this._signals.connect(container, 'notify::mapped', attach);
        this._signals.connect(container, 'destroy', () => this._forgetDock(container));
        attach();
    }

    _blurDock(container, dash, background) {
        if (this.settings.get_boolean('dock-transparent'))
            this._addStyle(dash, 'maclike-transparent-dock');

        if (this.settings.get_string('dock-blur-mode') === 'dynamic') {
            // The dock draws its dash through an offscreen buffer; a live
            // blur needs every parent drawn straight to the screen.
            for (let a = background.get_parent(); a && a !== Main.uiGroup; a = a.get_parent())
                this._noOffscreen(a);
            this._addLiveBlur(background, this._shellParams('dock'));
            return {dash, surface: null};
        }

        const surface = this._addSurface({
            target: background,
            parent: dash,
            below: background,
            ...this._shellParams('dock'),
        });
        return {dash, surface};
    }

    _forgetDock(container) {
        if (!this._docks?.has(container))
            return;
        const entry = this._docks.get(container);
        this._docks.delete(container);
        entry?.surface?.destroy();
        this._signals?.disconnectFrom(container);
    }

    // --- app folders -----------------------------------------------------------

    _blurAppFolders() {
        const feature = this;
        const proto = AppDisplay.AppFolderDialog?.prototype;
        if (!proto?.popup)
            return;
        this._injections.overrideMethod(proto, 'popup', original => {
            return function (...args) {
                feature._blurAppFolder(this);
                return original.apply(this, args);
            };
        });
        this._blurAppGrid();
    }

    _blurAppFolder(dialog) {
        if (!this._effects)
            return;
        const box = dialog._viewBox ?? dialog.child;
        this._noOffscreen(dialog);
        this._noOffscreen(box);
        this._addLiveBlur(box, this._shellParams('overview'));
        this._addStyle(box, 'maclike-blurred-folder');
        // Hover on the apps inside takes the same glass as the app grid.
        this._addStyle(dialog, 'maclike-glass-grid');
    }

    // The app grid: folder tiles get a live blur and glass instead of a solid
    // grey square, and hovering an app shows glass (see .maclike-glass-grid
    // in stylesheet.css). Folders can be made or removed at any time, so
    // look again each time the overview opens.
    _blurAppGrid() {
        const appDisplay = Main.overview?._overview?._controls?._appDisplay;
        if (!appDisplay)
            return;
        this._addStyle(appDisplay, 'maclike-glass-grid');
        const blurFolders = () => {
            if (!this._effects)
                return;
            const walk = actor => {
                for (const child of actor.get_children()) {
                    if (child.has_style_class_name?.('app-folder')) {
                        this._addLiveBlur(child, this._shellParams('overview'));
                        this._addStyle(child, 'maclike-blurred-folder-icon');
                    } else {
                        walk(child);
                    }
                }
            };
            walk(appDisplay);
        };
        blurFolders();
        this._signals.connect(Main.overview, 'showing', blurFolders);
        this._signals.connect(appDisplay, 'view-loaded', blurFolders);
    }

    // --- Quick Settings and the calendar panel ----------------------------------

    _blurPanelMenus() {
        const area = Main.panel.statusArea;
        this._blurMenu(area.quickSettings?.menu);
        // The Notification Center layout blurs each of its cards itself.
        if (!this.settings.get_boolean('notification-center-layout'))
            this._blurMenu(area.dateMenu?.menu);
    }

    _blurMenu(menu) {
        if (!menu?.box || !this._effects)
            return;
        this._noOffscreen(menu._boxPointer ?? menu.actor);
        this._addLiveBlur(menu.box, this._popupParams);
        this._addStyle(menu.box, 'maclike-blurred-popup');
    }

    // --- every other menu (app menus, right-click menus, indicators) -----------

    _blurOtherMenus() {
        const feature = this;
        const area = Main.panel.statusArea;
        const panelMenus = [area.quickSettings?.menu, area.dateMenu?.menu];
        const blurPanelMenus = this.settings.get_boolean('blur-popups');
        const ncLayout = this.settings.get_boolean('notification-center-layout');
        this._injections.overrideMethod(PopupMenu.PopupMenu.prototype, 'open', original => {
            return function (...args) {
                // Quick Settings and the calendar follow their own switch,
                // and the Notification Center layout blurs its own cards.
                const skip = (ncLayout && this === area.dateMenu?.menu) ||
                    (!blurPanelMenus && panelMenus.includes(this));
                if (!skip)
                    feature._blurMenu(this);
                return original.apply(this, args);
            };
        });
    }

    // --- notification banners --------------------------------------------------

    _blurBanners() {
        const bin = Main.messageTray?._bannerBin;
        if (!bin) {
            console.warn('[Mac-Like Shell] Notification banner container not found; banner blur is off.');
            return;
        }

        this._noOffscreen(bin);
        this._noOffscreen(Main.messageTray);
        const blurBanner = banner => {
            this._addLiveBlur(banner, this._popupParams);
            this._addStyle(banner, 'maclike-blurred-popup');
        };
        for (const child of bin.get_children())
            blurBanner(child);
        this._signals.connect(bin, 'child-added', (_bin, child) => blurBanner(child));
    }

    // --- Alt+Tab and other switchers --------------------------------------------

    _blurSwitchers() {
        const feature = this;
        this._injections.overrideMethod(SwitcherPopup.SwitcherPopup.prototype, 'show', original => {
            return function (...args) {
                const shown = original.apply(this, args);
                if (shown && this._switcherList && feature._effects) {
                    feature._noOffscreen(this);
                    feature._addLiveBlur(this._switcherList, feature._popupParams);
                    feature._addStyle(this._switcherList, 'maclike-blurred-popup');
                }
                return shown;
            };
        });
    }

    // --- search results in the overview ------------------------------------------

    _blurSearch() {
        const view = Main.overview?.searchController?._searchResults;
        const content = view?._content;
        if (!content) {
            console.warn('[Mac-Like Shell] Overview search results not found; their blur is off.');
            return;
        }
        // The results fade in when a search starts; the blur needs to see the
        // screen, not a fading copy of the results.
        this._noOffscreen(view);
        const blurCard = card => {
            this._addLiveBlur(card, this._popupParams);
            this._addStyle(card, 'maclike-blurred-search');
        };
        // Each app's results sit in a rounded card. GNOME makes a section
        // for each search provider, so look in new sections too.
        const blurSection = section => {
            const find = actor => {
                if (actor.has_style_class_name?.('search-section-content')) {
                    blurCard(actor);
                    return;
                }
                actor.get_children().forEach(find);
            };
            find(section);
        };
        content.get_children().forEach(blurSection);
        this._signals.connect(content, 'child-added', (_c, child) => blurSection(child));
    }

    // --- on-screen displays (volume, brightness) ---------------------------------

    _blurOsd() {
        const apply = () => {
            for (const osd of Main.osdWindowManager?._osdWindows ?? []) {
                if (!osd?._hbox)
                    continue;
                this._noOffscreen(osd);
                this._addLiveBlur(osd._hbox, this._popupParams);
                this._addStyle(osd._hbox, 'maclike-blurred-popup');
            }
        };
        apply();
        // The OSD manager makes new windows when the monitors change.
        this._signals.connect(Main.layoutManager, 'monitors-changed', () => {
            global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
                if (this._effects)
                    apply();
                return false;
            });
        });
    }
}
