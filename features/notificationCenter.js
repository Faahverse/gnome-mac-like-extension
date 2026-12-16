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

        this._stylesheet = new DynamicStylesheet('notification-center');
        this._stylesheet.load(
            this._gapCss(this.settings.get_int('notification-center-spacing')) +
            this._widthCss(this.settings.get_int('notification-center-width')));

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

        this._stylesheet?.unload();
        this._stylesheet = null;

        this._removeWidgets();

        if (this._controls) {
            this._controls.visible = true;
            if (this._clearButton && this._placeholder)
                this._clearButton.visible = !this._placeholder.visible;
        }
        this._controls = null;
        this._clearButton = null;
        if (this._messageList)
            this._messageList.visible = true;
        this._messageList = null;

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

    // macOS shows no Clear button when there are no notifications. GNOME
    // hides the button itself, but here its row is a card of its own, so
    // the whole row goes when nothing in it is showing, and comes back
    // when a notification arrives.
    _setUpControls(messageList) {
        this._controls = [...descendants(messageList)]
            .find(a => a.has_style_class_name?.('message-list-controls')) ?? null;
        this._clearButton = messageList._clearButton ?? null;
        this._messageList = messageList;
        if (!this._controls)
            return;

        const sync = () => {
            if (!this._controls)
                return;
            if (this._clearButton && this._placeholder)
                this._clearButton.visible = !this._placeholder.visible;
            this._controls.visible = this._controls.get_children()
                .some(child => child.visible);
            // With nothing in it, the list takes no room either, so the
            // date card moves up to the top.
            if (this._placeholder)
                this._messageList.visible = !this._placeholder.visible;
        };
        if (this._placeholder)
            this._signals.connect(this._placeholder, 'notify::visible', sync);
        const watchChild = child => this._signals.connect(child, 'notify::visible', sync);
        this._controls.get_children().forEach(watchChild);
        this._signals.connect(this._controls, 'child-added', (_box, child) => {
            watchChild(child);
            sync();
        });
        sync();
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
                const widget = createWidget(id);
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
        // The month keeps its size, so it is centered in its wider card
        // (8px is its own padding in stylesheet.css).
        const [, natural] = this._dateMenu?._calendar?.get_preferred_width(-1) ?? [0, 0];
        const side = Math.floor((width - natural) / 2) + 8;
        if (natural > 0 && side > 8) {
            css += `
.${LAYOUT_CLASS} #calendarArea .calendar {
  padding-left: ${side}px !important;
  padding-right: ${side}px !important;
}
`;
        }
        return css;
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
                actor.has_style_class_name?.('message-list-controls'))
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
