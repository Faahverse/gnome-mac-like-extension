// Notification Center layout for the calendar panel, like macOS: one column
// with the notifications on top and the calendar, events, world clocks and
// weather widgets below, with an even gap between every card.
//
// GNOME puts the notification list and the calendar column side by side in
// one horizontal box. This turns that box vertical (the notification list is
// already its first child, so it ends up on top) and restores it on disable.

import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {DynamicStylesheet} from '../lib/dynamicStyle.js';
import {Feature} from '../lib/feature.js';

const LAYOUT_CLASS = 'maclike-nc';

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

export class NotificationCenterFeature extends Feature {
    static keys = ['notification-center-layout', 'notification-center-spacing'];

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

        this._area = area;
        this._menuBox = dateMenu.menu.box;
        this._wasVertical = isVertical(area);
        setVertical(area, true);
        // Notifications first, then the calendar column.
        area.set_child_at_index(messageList, 0);
        this._menuBox.add_style_class_name(LAYOUT_CLASS);

        this._stylesheet = new DynamicStylesheet('notification-center');
        this._stylesheet.load(this._gapCss(this.settings.get_int('notification-center-spacing')));
    }

    disable() {
        this._stylesheet?.unload();
        this._stylesheet = null;

        this._menuBox?.remove_style_class_name(LAYOUT_CLASS);
        this._menuBox = null;

        if (this._area)
            setVertical(this._area, this._wasVertical);
        this._area = null;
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
