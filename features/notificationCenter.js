// The calendar popup made to look and work like Notification Center in
// macOS Sequoia: one column of separate frosted cards floating over the
// desktop, with no panel behind them. Notifications sit at the top, and the
// date, month, events, world clocks and weather widgets follow below, with
// an even gap between every card.
//
// GNOME puts the notification list and the calendar column side by side in
// one horizontal box. This turns that box vertical (the notification list is
// already its first child, so it ends up on top), makes the popup itself
// see-through, and gives every card its own live blur. All of it is undone
// on disable.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {MacBlurEffect, trackPaintedViews, untrackPaintedViews} from '../lib/blurEffect.js';
import {completeWidgetOrder} from '../lib/ccItems.js';
import {createWidget} from '../lib/ncWidgets.js';
import {DynamicStylesheet} from '../lib/dynamicStyle.js';
import {Feature} from '../lib/feature.js';
import {SignalManager} from '../lib/signals.js';

const LAYOUT_CLASS = 'maclike-nc';
const EFFECT_NAME = 'maclike-nc-blur';

function isVertical(box) {
    if (box.orientation !== undefined)
        return box.orientation === Clutter.Orientation.VERTICAL;
    return box.vertical;
}

function setVertical(box, vertical) {
    // GNOME 48 added `orientation`; 51 removed `vertical`.
    if (box.orientation !== undefined) {
        box.orientation = vertical
            ? Clutter.Orientation.VERTICAL : Clutter.Orientation.HORIZONTAL;
    } else {
        box.vertical = vertical;
    }
}

function* descendants(actor) {
    for (const child of actor.get_children()) {
        yield child;
        yield* descendants(child);
    }
}

export class NotificationCenterFeature extends Feature {
    static keys = [
        'notification-center-layout', 'notification-center-spacing',
        'notification-center-width', 'notification-center-widget-order',
        'notification-center-hidden-widgets',
        'blur-popups', 'popup-sigma', 'popup-brightness',
    ];

    constructor(settings) {
        super('notification-center', settings);
    }

    shouldEnable() {
        return this.settings.get_boolean('notification-center-layout');
    }

    enable() {
        const dateMenu = Main.panel.statusArea.dateMenu;
        const messageList = dateMenu?._messageList;
        const area = messageList?.get_parent();
        if (!area || !dateMenu.menu?.box)
            throw new Error('calendar panel layout not found');

        this._signals = new SignalManager();
        this._effects = new Set();
        this._redirects = new Map();
        this._fades = [];
        this._watched = new Set();

        this._dateMenu = dateMenu;
        this._area = area;
        this._menuBox = dateMenu.menu.box;
        this._wasVertical = isVertical(area);
        setVertical(area, true);
        // Notifications first, then the widgets.
        area.set_child_at_index(messageList, 0);
        this._menuBox.add_style_class_name(LAYOUT_CLASS);

        // macOS shows nothing at all when there are no notifications.
        this._placeholder = messageList._placeholder ?? null;
        if (this._placeholder) {
            this._placeholderOpacity = this._placeholder.opacity;
            this._placeholder.opacity = 0;
            this._placeholder.set_height(0);
        }

        this._setUpControls(messageList);
        this._setUpWidgets();
        this._setUpScrolling();
        this._setUpStacks(messageList);

        this._stylesheet = new DynamicStylesheet('notification-center');
        this._monthSide = 0;
        this._loadStylesheet();
        // The month is centered in its card once it has its real size, so
        // its numbers never run past the right edge.
        this._signals.connect(this._dateMenu.menu, 'open-state-changed', (_m, open) => {
            if (open)
                this._centerMonthLater();
        });
        if (this._dateMenu.menu.isOpen)
            this._centerMonthLater();

        if (this.settings.get_boolean('blur-popups'))
            this._setUpBlur();
    }

    disable() {
        this._signals?.disconnectAll();
        this._signals = null;
        this._watched = null;

        for (const actor of this._effects ?? [])
            actor.remove_effect_by_name(EFFECT_NAME);
        if (this._blurTracked)
            untrackPaintedViews();
        this._blurTracked = false;
        this._effects = null;

        for (const [actor, redirect] of this._redirects ?? [])
            actor.set_offscreen_redirect(redirect);
        this._redirects = null;

        for (const view of this._fades ?? [])
            view.add_style_class_name('vfade');
        this._fades = null;

        if (this._monthLater)
            GLib.source_remove(this._monthLater);
        this._monthLater = 0;
        this._stylesheet?.unload();
        this._stylesheet = null;

        this._removeWidgets();

        this._removeStacks();
        this._removeScrolling();
        this._restoreControls();

        if (this._placeholder) {
            this._placeholder.set_height(-1);
            this._placeholder.opacity = this._placeholderOpacity ?? 255;
        }
        this._placeholder = null;

        this._menuBox?.remove_style_class_name(LAYOUT_CLASS);
        this._menuBox = null;

        if (this._area)
            setVertical(this._area, this._wasVertical);
        this._area = null;
        this._dateMenu = null;
    }

    // --- the Clear row ---

    // The Clear row goes above the notifications, and only shows when at
    // least one of them can be cleared (GNOME's clearable list leaves out
    // things like a playing media player). With nothing in the list, the
    // list takes no room either, so the first widget moves up to the top.
    _setUpControls(messageList) {
        this._controls = [...descendants(messageList)]
            .find(a => a.has_style_class_name?.('message-list-controls')) ?? null;
        this._clearButton = messageList._clearButton ?? null;
        this._messageList = messageList;
        if (!this._controls)
            return;

        // Above the list.
        const parent = this._controls.get_parent();
        this._controlsIndex = parent.get_children().indexOf(this._controls);
        parent.set_child_at_index(this._controls, 0);
        if (this._clearButton) {
            // A small pill on the right.
            this._clearAlign = [this._clearButton.x_expand, this._clearButton.x_align];
            this._clearButton.x_expand = true;
            this._clearButton.x_align = Clutter.ActorAlign.END;
        }

        const view = messageList._messageView ?? null;
        const clearable = () => {
            if (view && view.canClear !== undefined)
                return view.canClear;
            // Older GNOME: the button only reacts when there is something
            // to clear.
            return this._clearButton?.reactive ?? true;
        };

        const sync = () => {
            if (!this._controls)
                return;
            const empty = this._placeholder?.visible ?? false;
            if (this._clearButton)
                this._clearButton.visible = !empty && clearable();
            this._controls.visible = this._controls.get_children()
                .some(child => child.visible);
            if (this._placeholder)
                this._messageList.visible = !empty;
        };
        if (this._placeholder)
            this._signals.connect(this._placeholder, 'notify::visible', sync);
        if (view && view.canClear !== undefined)
            this._signals.connect(view, 'notify::can-clear', sync);
        if (this._clearButton)
            this._signals.connect(this._clearButton, 'notify::reactive', sync);
        const watchChild = child => this._signals.connect(child, 'notify::visible', sync);
        this._controls.get_children().forEach(watchChild);
        this._signals.connect(this._controls, 'child-added', (_box, child) => {
            watchChild(child);
            sync();
        });
        sync();
    }

    _restoreControls() {
        if (this._controls) {
            const parent = this._controls.get_parent();
            if (parent && this._controlsIndex >= 0)
                parent.set_child_at_index(this._controls, this._controlsIndex);
            this._controls.visible = true;
            if (this._clearButton && this._clearAlign)
                [this._clearButton.x_expand, this._clearButton.x_align] = this._clearAlign;
            if (this._clearButton && this._placeholder)
                this._clearButton.visible = !this._placeholder.visible;
        }
        this._controls = null;
        this._clearButton = null;
        if (this._messageList)
            this._messageList.visible = true;
        this._messageList = null;
    }

    // --- stacks of notifications ---

    // GNOME stacks notifications from one app, with the older ones peeking
    // out behind the newest. Only a real stack (collapsed, more than one)
    // gets the maclike-stacked class, which makes its cards near solid; a
    // single notification keeps the same glass as every other card.
    _setUpStacks(messageList) {
        const view = messageList._messageView;
        if (!view)
            return;
        this._stackView = view;
        this._watchedGroups = new Set();
        const mark = () => this._markStacks();
        this._signals.connect(view, 'child-added', mark);
        this._signals.connect(view, 'child-removed', mark);
        this._signals.connect(this._dateMenu.menu, 'open-state-changed', mark);
        mark();
    }

    _markStacks() {
        if (!this._stackView || !this._watchedGroups)
            return;
        for (const group of descendants(this._stackView)) {
            if (!group.has_style_class_name?.('message-notification-group') ||
                group.expanded === undefined)
                continue;
            if (!this._watchedGroups.has(group)) {
                this._watchedGroups.add(group);
                const mark = () => this._markStacks();
                this._signals.connect(group, 'notify::expanded', mark);
                for (const child of [group, ...group.get_children()]) {
                    this._signals.connect(child, 'child-added', mark);
                    this._signals.connect(child, 'child-removed', mark);
                }
                this._signals.connect(group, 'destroy', () => this._watchedGroups?.delete(group));
            }
            if (group.expanded)
                group.remove_style_class_name('maclike-stacked');
            else
                group.add_style_class_name('maclike-stacked');
        }
    }

    _removeStacks() {
        for (const group of this._watchedGroups ?? [])
            group.remove_style_class_name('maclike-stacked');
        this._watchedGroups = null;
        this._stackView = null;
    }

    // --- one scroller for everything ---

    // GNOME scrolls the notifications and the widgets each on their own.
    // Here the whole column scrolls as one, like macOS: the two inner
    // scrollers stop scrolling and clipping, and one scroller is put around
    // the whole column. It never scrolls sideways.
    _setUpScrolling() {
        const area = this._area;
        const bin = area.get_parent();
        if (!bin)
            return;

        this._innerScrolls = [];
        for (const scroll of [this._messageList?._scrollView, this._dateMenu._displaysSection]) {
            if (!(scroll instanceof St.ScrollView))
                continue;
            const viewport = scroll.get_child?.() ?? scroll.child;
            const saved = {
                scroll,
                viewport,
                vpolicy: scroll.vscrollbar_policy,
                hpolicy: scroll.hscrollbar_policy,
                mouse: scroll.enable_mouse_scrolling,
                clip: viewport?.clip_to_view,
            };
            this._innerScrolls.push(saved);
            scroll.vscrollbar_policy = St.PolicyType.NEVER;
            scroll.hscrollbar_policy = St.PolicyType.NEVER;
            scroll.enable_mouse_scrolling = false;
            // Clipping would cut off the cards' shadows at the sides.
            if (viewport && saved.clip !== undefined)
                viewport.clip_to_view = false;
        }

        // The column goes in a box inside the new scroller, with room
        // around it for the cards' shadows.
        this._areaIndex = bin.get_children().indexOf(area);
        bin.remove_child(area);
        this._scrollBox = new St.BoxLayout({
            style_class: 'maclike-nc-scroll-box',
            x_expand: true,
        });
        this._scrollBox.add_child(area);
        this._scroll = new St.ScrollView({
            style_class: 'maclike-nc-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true,
            x_expand: true,
            y_expand: true,
        });
        if (this._scroll.set_child)
            this._scroll.set_child(this._scrollBox);
        else
            this._scroll.add_actor(this._scrollBox);
        bin.insert_child_at_index(this._scroll, Math.max(0, this._areaIndex));

        // Scrolling over the month scrolls the Notification Center instead
        // of changing the month, and sideways scrolling does nothing. The
        // arrows still change the month.
        const calendar = this._dateMenu._calendar;
        this._calendarActions = (calendar?.get_actions?.() ?? [])
            .filter(a => Clutter.ScrollController && a instanceof Clutter.ScrollController && a.enabled);
        this._calendarActions.forEach(a => (a.enabled = false));
        if (calendar) {
            this._signals.connect(calendar, 'scroll-event', (_actor, event) => {
                let dy = 0;
                switch (event.get_scroll_direction()) {
                case Clutter.ScrollDirection.UP:
                    dy = -1;
                    break;
                case Clutter.ScrollDirection.DOWN:
                    dy = 1;
                    break;
                case Clutter.ScrollDirection.SMOOTH:
                    dy = event.get_scroll_delta()[1];
                    break;
                }
                const adjustment = this._scroll?.vadjustment ?? this._scroll?.get_vscroll_bar?.()?.get_adjustment?.();
                if (dy && adjustment)
                    adjustment.adjust_for_scroll_event(dy);
                return Clutter.EVENT_STOP;
            });
        }

        // Back to the top each time it opens.
        this._signals.connect(this._dateMenu.menu, 'open-state-changed', (_m, open) => {
            if (open && this._scroll?.vadjustment)
                this._scroll.vadjustment.value = 0;
        });
    }

    _removeScrolling() {
        this._calendarActions?.forEach(a => (a.enabled = true));
        this._calendarActions = null;

        if (this._scroll) {
            const bin = this._scroll.get_parent();
            const area = this._area;
            if (area?.get_parent() === this._scrollBox)
                this._scrollBox.remove_child(area);
            this._scroll.destroy();
            if (bin && area && !area.get_parent())
                bin.insert_child_at_index(area, Math.max(0, this._areaIndex ?? 0));
        }
        this._scroll = null;
        this._scrollBox = null;

        for (const saved of this._innerScrolls ?? []) {
            saved.scroll.vscrollbar_policy = saved.vpolicy;
            saved.scroll.hscrollbar_policy = saved.hpolicy;
            saved.scroll.enable_mouse_scrolling = saved.mouse;
            if (saved.viewport && saved.clip !== undefined)
                saved.viewport.clip_to_view = saved.clip;
        }
        this._innerScrolls = null;
    }

    // --- widgets ---

    // Puts GNOME's widgets in the order from the settings, adds ours, and
    // moves hidden ones out of sight. The date and month stay at the top of
    // the column when they come first; everything after them goes in the
    // scrolling box GNOME uses for events, clocks and weather, so a tall
    // column still fits on screen.
    _setUpWidgets() {
        const dateMenu = this._dateMenu;
        const column = dateMenu._date?.get_parent();
        const scroll = dateMenu._displaysSection;
        const box = scroll?.get_child?.() ?? scroll?.child;
        const gnome = {
            date: dateMenu._date,
            calendar: dateMenu._calendar,
            events: dateMenu._eventsItem,
            'world-clocks': dateMenu._clocksItem,
            weather: dateMenu._weatherItem,
        };
        if (!column || !box || Object.values(gnome).some(a => !a))
            return;

        // Where each was, to put it back.
        this._homes = Object.values(gnome).map(actor => {
            const parent = actor.get_parent();
            return {actor, parent, index: parent.get_children().indexOf(actor)};
        });
        this._column = column;

        const hidden = this.settings.get_strv('notification-center-hidden-widgets');
        const order = completeWidgetOrder(this.settings.get_strv('notification-center-widget-order'));

        this._stash = new St.Widget({visible: false});
        column.add_child(this._stash);

        this._ownWidgets = [];
        let top = true;
        let topIndex = 0;
        for (const id of order) {
            let actor = gnome[id];
            if (!actor) {
                if (hidden.includes(id))
                    continue;
                // The date card already shows the day; the clock then shows
                // only the time, so the date never appears twice.
                const widget = createWidget(id, {showDate: hidden.includes('date')});
                if (!widget)
                    continue;
                this._ownWidgets.push(widget);
                actor = widget.actor;
            }
            actor.get_parent()?.remove_child(actor);
            if (hidden.includes(id)) {
                this._stash.add_child(actor);
                continue;
            }
            if (top && (id === 'date' || id === 'calendar')) {
                column.insert_child_at_index(actor, topIndex++);
            } else {
                top = false;
                box.add_child(actor);
            }
        }

        this._signals.connect(dateMenu.menu, 'open-state-changed', (_m, open) => {
            for (const widget of this._ownWidgets ?? []) {
                if (open)
                    widget.start();
                else
                    widget.stop();
            }
        });
        if (dateMenu.menu.isOpen)
            this._ownWidgets.forEach(w => w.start());
    }

    _removeWidgets() {
        // GNOME's widgets back where they were, in their old order.
        for (const {actor, parent, index} of [...this._homes ?? []].sort((a, b) => a.index - b.index)) {
            actor.get_parent()?.remove_child(actor);
            parent.insert_child_at_index(actor, index);
        }
        this._homes = null;

        for (const widget of this._ownWidgets ?? [])
            widget.destroy();
        this._ownWidgets = null;

        this._stash?.destroy();
        this._stash = null;
        this._column = null;
    }

    _loadStylesheet() {
        this._stylesheet.load(
            this._gapCss(this.settings.get_int('notification-center-spacing')) +
            this._widthCss(this.settings.get_int('notification-center-width')));
    }

    _widthCss(width) {
        if (!width)
            return '';
        // Narrower than the month would squash it.
        width = Math.max(width, 300);
        let css = `
.${LAYOUT_CLASS} .datemenu-calendar-column {
  width: ${width}px;
}
`;
        if (this._monthSide > 0) {
            css += `
.${LAYOUT_CLASS} #calendarArea .calendar {
  padding-left: ${this._monthSide}px !important;
  padding-right: ${this._monthSide}px !important;
}
`;
        }
        return css;
    }

    _centerMonthLater() {
        if (this._monthLater)
            return;
        // After the menu has been laid out, so the sizes are real.
        this._monthLater = GLib.idle_add(GLib.PRIORITY_LOW, () => {
            this._monthLater = 0;
            this._centerMonth();
            return GLib.SOURCE_REMOVE;
        });
    }

    /**
     * Pads the month evenly on both sides, from the size its days really
     * take, so the grid sits in the middle of its card.
     */
    _centerMonth() {
        const calendar = this._dateMenu?._calendar;
        if (!this._stylesheet || !calendar?.mapped || !calendar.width)
            return;
        const node = calendar.get_theme_node();
        const borders = node.get_border_width(St.Side.LEFT) + node.get_border_width(St.Side.RIGHT);
        const [, natural] = calendar.get_preferred_width(-1);
        const content = natural - borders -
            node.get_padding(St.Side.LEFT) - node.get_padding(St.Side.RIGHT);
        const side = Math.max(8, Math.floor((calendar.width - borders - content) / 2));
        if (content <= 0 || side === this._monthSide)
            return;
        this._monthSide = side;
        this._loadStylesheet();
    }

    // --- blur behind every card ---

    _setUpBlur() {
        const dateMenu = this._dateMenu;
        const menu = dateMenu.menu;
        trackPaintedViews();
        this._blurTracked = true;

        // A live blur reads what is drawn under it. Anything drawn through an
        // offscreen buffer first (fading menus, the scroll fade) would hide
        // the desktop from it, so those are switched off here.
        this._noOffscreen(menu._boxPointer ?? menu.actor);
        for (const actor of descendants(this._menuBox)) {
            if (actor instanceof St.ScrollView && actor.has_style_class_name('vfade')) {
                actor.remove_style_class_name('vfade');
                this._fades.push(actor);
            }
        }

        // The widget cards.
        for (const card of [
            dateMenu._date, dateMenu._calendar, dateMenu._eventsItem,
            dateMenu._clocksItem, dateMenu._weatherItem,
            ...(this._ownWidgets ?? []).map(w => w.actor),
        ])
            this._addBlur(card);

        // The notifications come and go, so look for them each time the
        // popup opens and whenever one is added while it is open.
        this._signals.connect(menu, 'open-state-changed', (_m, open) => {
            if (open)
                this._blurMessages();
        });
        this._blurMessages();
    }

    _blurMessages() {
        const list = this._dateMenu?._messageList;
        if (!list || !this._effects)
            return;
        this._watch(list);
        for (const actor of descendants(list)) {
            if (actor.has_style_class_name?.('message') ||
                actor.has_style_class_name?.('message-list-clear-button'))
                this._addBlur(actor);
            this._watch(actor);
        }
    }

    _watch(container) {
        if (this._watched.has(container) || !(container instanceof Clutter.Actor))
            return;
        this._watched.add(container);
        this._signals.connect(container, 'child-added', () => this._blurMessages());
        this._signals.connect(container, 'destroy', () => this._watched?.delete(container));
    }

    _addBlur(actor) {
        if (!actor || actor.get_effect(EFFECT_NAME))
            return;
        actor.add_effect_with_name(EFFECT_NAME, new MacBlurEffect({
            mode: 'background',
            sigma: this.settings.get_int('popup-sigma'),
            brightness: this.settings.get_double('popup-brightness'),
        }));
        this._effects.add(actor);
        this._signals.connect(actor, 'destroy', () => this._effects?.delete(actor));
    }

    _noOffscreen(actor) {
        if (!actor || this._redirects.has(actor))
            return;
        this._redirects.set(actor, actor.get_offscreen_redirect());
        actor.set_offscreen_redirect(Clutter.OffscreenRedirect.NONE);
        this._signals.connect(actor, 'destroy', () => this._redirects?.delete(actor));
    }

    _gapCss(gap) {
        const scope = `.${LAYOUT_CLASS}`;
        return `
${scope} #calendarArea,
${scope} .datemenu-calendar-column,
${scope} .datemenu-displays-box,
${scope} .message-list-sections,
${scope} .message-list-section,
${scope} .message-list-section-list {
  spacing: ${gap}px;
}

${scope} .message-view .message {
  margin-bottom: ${gap}px !important;
}
`;
    }
}
