// Settings window parts for the Control Center and Notification Center:
// a copy of the Quick Settings layout to drag items around in, and a list
// with switches that can be reordered by dragging.

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

import {completeOrder, itemInfo, macLayout, quickSettingsOrder} from '../lib/ccItems.js';

// --- dragging ids --------------------------------------------------------------

function stringValue(text) {
    const value = new GObject.Value();
    value.init(GObject.TYPE_STRING);
    value.set_string(text);
    return value;
}

function droppedId(value) {
    if (typeof value === 'string')
        return value;
    return value?.get_string?.() ?? null;
}

/**
 * Lets a widget be dragged, carrying an id.
 *
 * @param {Gtk.Widget} widget - what to drag
 * @param {string} id - the item id
 */
export function makeDraggable(widget, id) {
    const drag = new Gtk.DragSource({actions: Gdk.DragAction.MOVE});
    // Before buttons inside get the press, so a drag starts from anywhere.
    // A press without moving still clicks.
    drag.set_propagation_phase(Gtk.PropagationPhase.CAPTURE);
    drag.connect('prepare', () => Gdk.ContentProvider.new_for_value(stringValue(id)));
    drag.connect('drag-begin', source => {
        source.set_icon(new Gtk.WidgetPaintable({widget}), widget.get_width() / 2, widget.get_height() / 2);
        widget.add_css_class('maclike-prev-dragging');
    });
    drag.connect('drag-end', () => widget.remove_css_class('maclike-prev-dragging'));
    widget.add_controller(drag);
}

/**
 * Lets ids be dropped on a widget.
 *
 * @param {Gtk.Widget} widget - where to drop
 * @param {function(string): boolean} onDrop - handles the id, returns
 *   whether it was used
 */
export function makeDropTarget(widget, onDrop) {
    const drop = Gtk.DropTarget.new(GObject.TYPE_STRING, Gdk.DragAction.MOVE);
    drop.connect('drop', (_target, value) => {
        const id = droppedId(value);
        return id ? onDrop(id) : false;
    });
    widget.add_controller(drop);
}

/**
 * Runs a function once, after the current event has finished. Used to
 * rebuild a widget after a change that may come from a control inside it.
 *
 * @param {Function} fn - what to run
 * @returns {{queue: Function, cancel: Function}}
 */
function idleRunner(fn) {
    let id = 0;
    return {
        queue() {
            id ||= GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                id = 0;
                fn();
                return GLib.SOURCE_REMOVE;
            });
        },
        cancel() {
            if (id)
                GLib.source_remove(id);
            id = 0;
        },
    };
}

// --- the look of the copy --------------------------------------------------------

const PREVIEW_CSS = `
.maclike-prev-wall {
    background-image: linear-gradient(160deg, #4b6a8f, #6b4a7a 55%, #2f3550);
    border-radius: 14px;
    padding: 24px 18px;
}
.maclike-prev-panel {
    background-color: rgba(38, 38, 42, 0.78);
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 18px;
    padding: 10px;
    color: white;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
}
.maclike-prev-panel.gnome {
    border-radius: 24px;
    background-color: rgba(48, 48, 52, 0.92);
}
.maclike-prev-card {
    background-color: rgba(255, 255, 255, 0.10);
    border: 1px solid rgba(255, 255, 255, 0.08);
    border-radius: 12px;
    padding: 8px;
}
.maclike-prev-pill {
    background-color: rgba(255, 255, 255, 0.10);
    border-radius: 999px;
    padding: 8px 12px;
}
.maclike-prev-pill.on { background-color: #3584e4; }
.maclike-prev-dot {
    background-color: rgba(255, 255, 255, 0.16);
    border-radius: 999px;
    min-width: 26px;
    min-height: 26px;
}
.maclike-prev-dot.on { background-color: #0a84ff; }
.maclike-prev-title { font-weight: bold; font-size: 9pt; }
.maclike-prev-small { font-size: 8pt; }
.maclike-prev-dim { color: rgba(255, 255, 255, 0.6); font-size: 8pt; }
.maclike-prev-bar {
    background-color: rgba(255, 255, 255, 0.16);
    border-radius: 999px;
    min-height: 18px;
}
.maclike-prev-fill {
    background-color: rgba(255, 255, 255, 0.92);
    border-radius: 999px;
    min-height: 18px;
}
.maclike-prev-item > button {
    padding: 0;
    min-width: 0;
    min-height: 0;
    background: none;
    box-shadow: none;
    color: inherit;
    border-radius: 12px;
}
.maclike-prev-item > button:hover .maclike-prev-card,
.maclike-prev-item > button:hover .maclike-prev-pill,
.maclike-prev-item > button:hover .maclike-prev-row {
    background-color: rgba(255, 255, 255, 0.18);
}
.maclike-prev-item > button:focus-visible {
    outline: 2px solid #0a84ff;
    outline-offset: 1px;
}
.maclike-prev-row { border-radius: 8px; padding: 2px; }
.maclike-prev-item:drop(active) {
    box-shadow: inset 0 0 0 2px #0a84ff;
    border-radius: 12px;
}
.maclike-prev-dragging { opacity: 0.4; }
.maclike-prev-remove {
    min-width: 18px;
    min-height: 18px;
    padding: 0;
    border-radius: 999px;
    background-color: rgba(120, 120, 128, 0.95);
    color: white;
    opacity: 0;
}
.maclike-prev-slot:hover .maclike-prev-remove,
.maclike-prev-remove:focus-visible { opacity: 1; }
.maclike-prev-tray {
    border: 2px dashed alpha(currentColor, 0.25);
    border-radius: 12px;
    padding: 8px;
    min-height: 48px;
}
.maclike-prev-tray:drop(active) { border-color: #3584e4; }
`;

/**
 * Adds the CSS for the copy of Quick Settings to the window's display.
 *
 * @returns {Function} removes it again
 */
export function addPreviewCss() {
    const provider = new Gtk.CssProvider();
    if (provider.load_from_string)
        provider.load_from_string(PREVIEW_CSS);
    else
        provider.load_from_data(PREVIEW_CSS, -1);
    const display = Gdk.Display.get_default();
    Gtk.StyleContext.add_provider_for_display(display, provider,
        Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
    return () => Gtk.StyleContext.remove_provider_for_display(display, provider);
}

// --- the copy of Quick Settings --------------------------------------------------

// Which items look switched on in the copy, so it reads like a real panel.
const SHOWN_ON = new Set(['wifi', 'bluetooth', 'wired', 'night-light', 'dark-style']);

const TILE = 70;
const GAP = 8;

/**
 * A copy of the Quick Settings menu as the extension lays it out, where items
 * can be dragged to a new place or out to remove them.
 */
export class QuickSettingsEditor {
    /**
     * @param {Gio.Settings} settings - the extension's settings
     * @param {function(string): string} gettext - translates a string
     */
    constructor(settings, gettext) {
        this._settings = settings;
        this._ = gettext;

        this.widget = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 12,
        });

        this._wall = new Gtk.Box({
            css_classes: ['maclike-prev-wall'],
            halign: Gtk.Align.FILL,
        });
        this.widget.append(this._wall);

        const trayTitle = new Gtk.Label({
            label: gettext('Other items'),
            xalign: 0,
            css_classes: ['heading'],
            margin_top: 6,
        });
        this.widget.append(trayTitle);

        this._tray = new Gtk.FlowBox({
            selection_mode: Gtk.SelectionMode.NONE,
            column_spacing: 6,
            row_spacing: 6,
            css_classes: ['maclike-prev-tray'],
            homogeneous: false,
            max_children_per_line: 6,
        });
        makeDropTarget(this._tray, id => this._hide(id));
        this.widget.append(this._tray);

        const runner = idleRunner(() => this._build());
        const ids = ['control-center-order', 'control-center-hidden', 'control-center-layout']
            .map(key => settings.connect(`changed::${key}`, () => runner.queue()));
        this.widget.connect('destroy', () => {
            ids.forEach(id => settings.disconnect(id));
            runner.cancel();
        });

        this._build();
    }

    // --- changes ---

    _order() {
        return completeOrder(this._settings.get_strv('control-center-order'));
    }

    _hidden() {
        return this._settings.get_strv('control-center-hidden');
    }

    _writeOrder(order) {
        this._settings.set_strv('control-center-order', order);
    }

    _show(id) {
        const hidden = this._hidden();
        if (hidden.includes(id))
            this._settings.set_strv('control-center-hidden', hidden.filter(i => i !== id));
    }

    _hide(id) {
        if (!itemInfo(id)?.hideable)
            return false;
        const hidden = this._hidden();
        if (!hidden.includes(id))
            this._settings.set_strv('control-center-hidden', [...hidden, id]);
        return true;
    }

    // Puts the dragged item where the item it was dropped on is.
    _moveBefore(id, targetId) {
        if (!itemInfo(id))
            return false;
        if (id !== targetId) {
            const order = this._order().filter(i => i !== id);
            order.splice(order.indexOf(targetId), 0, id);
            this._writeOrder(order);
        }
        this._show(id);
        return true;
    }

    _moveToEnd(id) {
        if (!itemInfo(id))
            return false;
        this._writeOrder([...this._order().filter(i => i !== id), id]);
        this._show(id);
        return true;
    }

    // Swaps with the next or previous item of the same group, for the
    // keyboard.
    _neighbour(id, delta) {
        const group = this._groups().find(g => g.includes(id)) ?? [];
        return group[group.indexOf(id) + delta] ?? null;
    }

    _swap(id, otherId) {
        const order = this._order();
        const a = order.indexOf(id), b = order.indexOf(otherId);
        [order[a], order[b]] = [order[b], order[a]];
        this._writeOrder(order);
    }

    _isMac() {
        return this._settings.get_string('control-center-layout') === 'macos';
    }

    _shownOrder() {
        const hidden = this._hidden();
        return quickSettingsOrder(this._order()).filter(id => !hidden.includes(id));
    }

    // The runs of items that move among each other.
    _groups() {
        if (!this._isMac())
            return [this._shownOrder()];
        const l = macLayout(quickSettingsOrder(this._order()), this._hidden());
        return [l.connectivity, [...l.wide, ...l.side, ...l.tiles], l.sliders];
    }

    // --- drawing ---

    _build() {
        const _ = this._;
        let child;
        while ((child = this._wall.get_first_child()))
            this._wall.remove(child);
        while ((child = this._tray.get_first_child()))
            this._tray.remove(child);

        const panel = this._isMac() ? this._macPanel() : this._gnomePanel();
        panel.halign = Gtk.Align.CENTER;
        panel.hexpand = true;
        // Dropping on the panel but not on an item puts it at the end.
        makeDropTarget(panel, id => this._moveToEnd(id));
        this._wall.append(panel);

        const hidden = this._hidden().filter(id => itemInfo(id) && itemInfo(id).kind !== 'system');
        for (const id of quickSettingsOrder(this._order()).filter(i => hidden.includes(i)))
            this._tray.append(this._trayChip(id));
        if (!hidden.length) {
            this._tray.append(new Gtk.Label({
                label: _('Drag items here to remove them from Quick Settings'),
                css_classes: ['dim-label'],
                margin_top: 6,
                margin_bottom: 6,
            }));
        }
    }

    _macPanel() {
        const l = macLayout(quickSettingsOrder(this._order()), this._hidden());
        const width = TILE * 4 + GAP * 3;
        const half = (width - GAP) / 2;
        const panel = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: GAP,
            css_classes: ['maclike-prev-panel'],
        });

        // Wi-Fi, Bluetooth and the rest in one card, with the first toggles
        // beside it.
        if (l.connectivity.length) {
            const top = new Gtk.Box({spacing: GAP});
            const card = new Gtk.Box({
                orientation: Gtk.Orientation.VERTICAL,
                spacing: 4,
                css_classes: ['maclike-prev-card'],
                width_request: half,
            });
            for (const id of l.connectivity)
                card.append(this._slot(id, this._rowFace(id), Gtk.Align.FILL));
            top.append(card);

            const right = new Gtk.Box({
                orientation: Gtk.Orientation.VERTICAL,
                spacing: GAP,
                width_request: half,
            });
            for (const id of l.wide)
                right.append(this._slot(id, this._wideFace(id, half), Gtk.Align.FILL));
            if (l.side.length) {
                const squares = new Gtk.Box({spacing: GAP});
                for (const id of l.side)
                    squares.append(this._slot(id, this._squareFace(id), Gtk.Align.START));
                right.append(squares);
            }
            top.append(right);
            panel.append(top);
        }

        if (l.tiles.length) {
            const grid = new Gtk.Grid({column_spacing: GAP, row_spacing: GAP});
            l.tiles.forEach((id, i) =>
                grid.attach(this._slot(id, this._squareFace(id), Gtk.Align.START), i % 4, Math.floor(i / 4), 1, 1));
            panel.append(grid);
        }

        for (const id of l.sliders)
            panel.append(this._slot(id, this._sliderFace(id, true), Gtk.Align.FILL));

        panel.append(this._systemRow(width));
        return panel;
    }

    _gnomePanel() {
        const panel = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: GAP,
            css_classes: ['maclike-prev-panel', 'gnome'],
            width_request: 2 * 150 + GAP + 20,
        });
        panel.append(this._systemRow(2 * 150 + GAP));

        // GNOME fills two columns in order, sliders taking a whole row.
        const grid = new Gtk.Grid({column_spacing: GAP, row_spacing: GAP, column_homogeneous: true});
        let row = 0, col = 0;
        for (const id of this._shownOrder()) {
            if (itemInfo(id).kind === 'slider') {
                if (col)
                    row++;
                grid.attach(this._slot(id, this._sliderFace(id, false), Gtk.Align.FILL), 0, row++, 2, 1);
                col = 0;
            } else {
                grid.attach(this._slot(id, this._pillFace(id), Gtk.Align.FILL), col, row, 1, 1);
                col = (col + 1) % 2;
                if (!col)
                    row++;
            }
        }
        panel.append(grid);
        return panel;
    }

    // GNOME's row with the battery and the power button, which stays.
    _systemRow(width) {
        const row = new Gtk.Box({spacing: 6, width_request: width, margin_top: 2});
        row.append(new Gtk.Image({icon_name: 'battery-good-symbolic'}));
        row.append(new Gtk.Label({label: '80 %', css_classes: ['maclike-prev-small']}));
        row.append(new Gtk.Box({hexpand: true}));
        for (const icon of ['emblem-system-symbolic', 'system-lock-screen-symbolic', 'system-shutdown-symbolic']) {
            const dot = new Gtk.Box({css_classes: ['maclike-prev-dot'], valign: Gtk.Align.CENTER});
            dot.append(new Gtk.Image({icon_name: icon, hexpand: true, halign: Gtk.Align.CENTER}));
            row.append(dot);
        }
        return row;
    }

    _icon(id, on) {
        const dot = new Gtk.Box({
            css_classes: on ? ['maclike-prev-dot', 'on'] : ['maclike-prev-dot'],
            valign: Gtk.Align.CENTER,
            halign: Gtk.Align.CENTER,
        });
        dot.append(new Gtk.Image({
            icon_name: itemInfo(id).icon,
            hexpand: true,
            halign: Gtk.Align.CENTER,
            valign: Gtk.Align.CENTER,
        }));
        return dot;
    }

    _label(text, classes, props = {}) {
        return new Gtk.Label({
            label: text,
            xalign: 0,
            css_classes: classes,
            ellipsize: 3, // end
            ...props,
        });
    }

    _rowFace(id) {
        const _ = this._;
        const on = SHOWN_ON.has(id);
        const row = new Gtk.Box({spacing: 8, css_classes: ['maclike-prev-row']});
        row.append(this._icon(id, on));
        const text = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, valign: Gtk.Align.CENTER, hexpand: true});
        text.append(this._label(_(itemInfo(id).title), ['maclike-prev-title']));
        text.append(this._label(on ? _('On') : _('Off'), ['maclike-prev-dim']));
        row.append(text);
        return row;
    }

    _wideFace(id, width) {
        const face = new Gtk.Box({spacing: 8, css_classes: ['maclike-prev-card'], width_request: width});
        face.append(this._icon(id, SHOWN_ON.has(id)));
        face.append(this._label(this._(itemInfo(id).title), ['maclike-prev-title'], {hexpand: true}));
        return face;
    }

    _squareFace(id) {
        const face = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 4,
            css_classes: ['maclike-prev-card'],
            width_request: TILE,
            height_request: TILE,
        });
        const icon = this._icon(id, SHOWN_ON.has(id));
        icon.vexpand = true;
        icon.valign = Gtk.Align.END;
        face.append(icon);
        face.append(new Gtk.Label({
            label: this._(itemInfo(id).title),
            css_classes: ['maclike-prev-small'],
            justify: Gtk.Justification.CENTER,
            wrap: true,
            lines: 2,
            ellipsize: 3,
            max_width_chars: 8,
            vexpand: true,
            valign: Gtk.Align.START,
        }));
        return face;
    }

    _sliderFace(id, titled) {
        const face = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 6,
            css_classes: titled ? ['maclike-prev-card'] : [],
        });
        if (titled)
            face.append(this._label(this._(itemInfo(id).title), ['maclike-prev-title']));
        const line = new Gtk.Box({spacing: 8});
        if (!titled)
            line.append(new Gtk.Image({icon_name: itemInfo(id).icon}));
        const bar = new Gtk.Box({css_classes: ['maclike-prev-bar'], hexpand: true});
        const fill = new Gtk.Box({css_classes: ['maclike-prev-fill'], width_request: 140});
        if (titled) {
            const icon = new Gtk.Image({icon_name: itemInfo(id).icon, margin_start: 4, css_classes: ['maclike-prev-dim']});
            fill.append(icon);
        }
        bar.append(fill);
        line.append(bar);
        face.append(line);
        return face;
    }

    _pillFace(id) {
        const face = new Gtk.Box({
            spacing: 8,
            css_classes: SHOWN_ON.has(id) ? ['maclike-prev-pill', 'on'] : ['maclike-prev-pill'],
        });
        face.append(new Gtk.Image({icon_name: itemInfo(id).icon}));
        face.append(this._label(this._(itemInfo(id).title), ['maclike-prev-title'], {hexpand: true}));
        return face;
    }

    /**
     * One item in the copy: a button that opens a menu for the keyboard,
     * can be dragged, takes drops and has a remove badge.
     *
     * @param {string} id - item id
     * @param {Gtk.Widget} face - how it looks
     * @param {Gtk.Align} halign - how it fills its place
     * @returns {Gtk.Widget}
     */
    _slot(id, face, halign) {
        const _ = this._;
        const info = itemInfo(id);

        if (halign === Gtk.Align.FILL) {
            face.hexpand = true;
            face.halign = Gtk.Align.FILL;
        }
        const button = new Gtk.MenuButton({
            child: face,
            hexpand: halign === Gtk.Align.FILL,
            has_frame: false,
            css_classes: ['maclike-prev-item'],
            tooltip_text: _('%s. Drag to move, or open for more.').replace('%s', _(info.title)),
        });
        button.set_popover(this._itemMenu(id));

        const slot = new Gtk.Overlay({
            child: button,
            css_classes: ['maclike-prev-slot'],
            halign,
        });

        if (info.hideable) {
            const remove = new Gtk.Button({
                icon_name: 'list-remove-symbolic',
                css_classes: ['maclike-prev-remove'],
                halign: Gtk.Align.START,
                valign: Gtk.Align.START,
                tooltip_text: _('Remove from Quick Settings'),
            });
            remove.connect('clicked', () => this._hide(id));
            slot.add_overlay(remove);
        }

        makeDraggable(slot, id);
        makeDropTarget(button, dragged => this._moveBefore(dragged, id));
        return slot;
    }

    _itemMenu(id) {
        const _ = this._;
        const popover = new Gtk.Popover();
        const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 2});
        const add = (label, sensitive, action) => {
            const b = new Gtk.Button({
                label,
                sensitive,
                css_classes: ['flat'],
            });
            b.get_child().xalign = 0;
            b.connect('clicked', () => {
                popover.popdown();
                action();
            });
            box.append(b);
        };
        const before = this._neighbour(id, -1);
        const after = this._neighbour(id, 1);
        add(_('Move earlier'), !!before, () => this._swap(id, before));
        add(_('Move later'), !!after, () => this._swap(id, after));
        if (itemInfo(id).hideable)
            add(_('Remove from Quick Settings'), true, () => this._hide(id));
        popover.set_child(box);
        return popover;
    }

    _trayChip(id) {
        const _ = this._;
        const info = itemInfo(id);
        const box = new Gtk.Box({spacing: 6});
        box.append(new Gtk.Image({icon_name: info.icon}));
        box.append(new Gtk.Label({label: _(info.title)}));
        box.append(new Gtk.Image({icon_name: 'list-add-symbolic'}));
        const chip = new Gtk.Button({
            child: box,
            css_classes: ['pill'],
            tooltip_text: _('Add to Quick Settings'),
        });
        chip.halign = Gtk.Align.START;
        chip.connect('clicked', () => this._moveToEnd(id));
        makeDraggable(chip, id);
        return chip;
    }
}

// --- a list with switches that can be reordered ------------------------------------

/**
 * A boxed list of items, each with a switch, that can be reordered by
 * dragging or with buttons.
 *
 * @param {object} params
 * @param {Gio.Settings} params.settings - settings to watch
 * @param {string[]} params.keys - keys whose changes rebuild the list
 * @param {function(string): {title: string, icon: string}} params.info - item details
 * @param {function(): {order: string[], on: Set<string>}} params.read - current state
 * @param {function(string[], Set<string>): void} params.write - saves a new state
 * @param {function(string): string} params.gettext - translates a string
 * @param {boolean} [params.onFirst] - keep switched-on items above the others
 * @returns {Gtk.ListBox}
 */
export function orderedSwitchList({settings, keys, info, read, write, gettext: _, onFirst = false}) {
    const list = new Gtk.ListBox({
        selection_mode: Gtk.SelectionMode.NONE,
        css_classes: ['boxed-list'],
    });

    const normalise = (order, on) =>
        onFirst ? [...order.filter(i => on.has(i)), ...order.filter(i => !on.has(i))] : order;

    const save = (order, on) => write(normalise(order, on), on);

    const move = (id, targetIndex) => {
        const {order, on} = read();
        const next = order.filter(i => i !== id);
        next.splice(Math.max(0, Math.min(targetIndex, next.length)), 0, id);
        save(next, on);
    };

    const fill = () => {
        list.remove_all();
        const {order: raw, on} = read();
        const order = normalise(raw, on);
        order.forEach((id, index) => {
            const item = info(id);
            const row = new Adw.ActionRow({title: _(item.title)});
            // Prefixes go in from the outside in.
            row.add_prefix(new Gtk.Image({icon_name: item.icon}));
            row.add_prefix(new Gtk.Image({icon_name: 'list-drag-handle-symbolic', css_classes: ['dim-label']}));

            // Moving only makes sense among the switched-on items when they
            // come first.
            const last = onFirst ? order.filter(i => on.has(i)).length - 1 : order.length - 1;
            const movable = !onFirst || on.has(id);
            const up = new Gtk.Button({
                icon_name: 'go-up-symbolic',
                valign: Gtk.Align.CENTER,
                css_classes: ['flat'],
                tooltip_text: _('Move up'),
                sensitive: movable && index > 0,
            });
            up.connect('clicked', () => move(id, index - 1));
            const down = new Gtk.Button({
                icon_name: 'go-down-symbolic',
                valign: Gtk.Align.CENTER,
                css_classes: ['flat'],
                tooltip_text: _('Move down'),
                sensitive: movable && index < last,
            });
            down.connect('clicked', () => move(id, index + 1));
            row.add_suffix(up);
            row.add_suffix(down);

            const toggle = new Gtk.Switch({active: on.has(id), valign: Gtk.Align.CENTER});
            toggle.connect('notify::active', () => {
                const state = read();
                if (toggle.active)
                    state.on.add(id);
                else
                    state.on.delete(id);
                // Newly switched on items go to the end of the ones on.
                let next = state.order;
                if (onFirst && toggle.active)
                    next = [...state.order.filter(i => i !== id && state.on.has(i)), id, ...state.order.filter(i => i !== id && !state.on.has(i))];
                save(next, state.on);
            });
            row.add_suffix(toggle);
            row.activatable_widget = toggle;

            makeDraggable(row, id);
            makeDropTarget(row, dragged => {
                if (dragged === id || !read().order.includes(dragged))
                    return false;
                const state = read();
                // Dropping a switched-off item among the switched-on ones
                // switches it on.
                if (onFirst && on.has(id))
                    state.on.add(dragged);
                const next = state.order.filter(i => i !== dragged);
                next.splice(next.indexOf(id), 0, dragged);
                save(next, state.on);
                return true;
            });
            list.append(row);
        });
    };

    const runner = idleRunner(fill);
    const ids = keys.map(key => settings.connect(`changed::${key}`, () => runner.queue()));
    list.connect('destroy', () => {
        ids.forEach(id => settings.disconnect(id));
        runner.cancel();
    });
    fill();
    return list;
}
