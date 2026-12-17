// macOS-style detail views for Control Center items (Wi-Fi, Bluetooth and
// the like) in the macOS layout: a back button at the left of the title, an
// on/off switch at the right instead of GNOME's big round icon, and list
// rows with a round icon that turns blue for the connected network or
// device, with the lock at the right. Everything added is taken out again,
// and GNOME's own actors go back where they were, on undo().

import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

export class MacSubmenus {
    constructor() {
        this._undo = [];
        this._rows = new Set();
    }

    /**
     * Adds a back button and, for items that can be switched, a switch.
     *
     * @param {QuickToggle} item - the Control Center item
     * @param {(() => void)|null} flip - turns the item on or off, or null
     */
    decorateHeader(item, flip) {
        const menu = item.menu;
        const header = menu?._header;
        const layout = header?.layout_manager;
        if (!header || !(layout instanceof Clutter.GridLayout) || !menu._headerIcon)
            return;

        const rtl = menu.actor.text_direction === Clutter.TextDirection.RTL;
        const back = new St.Button({
            style_class: 'maclike-cc-back',
            can_focus: true,
            y_align: Clutter.ActorAlign.CENTER,
            accessible_name: 'Back',
            child: new St.Icon({
                icon_name: rtl ? 'go-next-symbolic' : 'go-previous-symbolic',
            }),
        });
        back.connect('clicked', () => menu.close());
        // It takes the cell of GNOME's round icon, which macOS doesn't show.
        layout.attach(back, 0, 0, 1, 2);
        menu._headerIcon.hide();
        this._undo.push(() => {
            back.destroy();
            menu._headerIcon?.show();
        });

        if (!flip || !menu._headerSpacer)
            return;
        const sw = new PopupMenu.Switch(item.checked);
        const binding = item.bind_property('checked', sw, 'state', 0);
        const button = new St.Button({
            style_class: 'maclike-cc-switch',
            child: sw,
            can_focus: true,
            y_align: Clutter.ActorAlign.CENTER,
            accessible_name: item.title ?? '',
        });
        button.connect('clicked', () => flip());
        layout.attach_next_to(button, menu._headerSpacer,
            rtl ? Clutter.GridPosition.LEFT : Clutter.GridPosition.RIGHT, 1, 2);
        this._undo.push(() => {
            binding.unbind();
            button.destroy();
        });
    }

    /**
     * Restyles network and device rows in an open menu. Rows come and go,
     * so this runs each time the menu opens and skips rows already done.
     *
     * @param {PopupMenu.PopupMenuBase} menu - an item's menu
     */
    decorateRows(menu) {
        const walk = actor => {
            for (const child of actor.get_children()) {
                if (child.has_style_class_name?.('nm-network-item'))
                    this._wifiRow(child);
                else if (child.has_style_class_name?.('bt-device-item'))
                    this._btRow(child);
                else
                    walk(child);
            }
        };
        walk(menu.box);
    }

    _track(row, setup) {
        if (this._rows.has(row))
            return;
        this._rows.add(row);
        const undo = [];
        setup(undo);
        const id = row.connect('destroy', () => this._rows.delete(row));
        this._undo.push(() => {
            if (!this._rows.has(row))
                return;
            row.disconnect(id);
            undo.reverse().forEach(f => f());
        });
    }

    // A round icon stays round in a taller row.
    _center(icon, undo) {
        const yAlign = icon.y_align;
        icon.y_align = Clutter.ActorAlign.CENTER;
        undo.push(() => {
            icon.y_align = yAlign;
        });
    }

    _active(row, object, prop, undo) {
        const sync = () => {
            if (object[prop])
                row.add_style_class_name('maclike-row-active');
            else
                row.remove_style_class_name('maclike-row-active');
        };
        const id = object.connect(`notify::${prop.replace(/_/g, '-')}`, sync);
        sync();
        undo.push(() => {
            object.disconnect(id);
            row.remove_style_class_name('maclike-row-active');
        });
    }

    _wifiRow(row) {
        const icon = row._signalIcon;
        const lock = row._secureIcon;
        const check = row._selectedIcon;
        const network = row._network ?? row.network;
        if (!icon || !network)
            return;
        this._track(row, undo => {
            row.add_style_class_name('maclike-mac-row');
            icon.add_style_class_name('maclike-row-icon');
            check?.add_style_class_name('maclike-row-check');
            this._center(icon, undo);
            undo.push(() => {
                row.remove_style_class_name('maclike-mac-row');
                icon.remove_style_class_name('maclike-row-icon');
                check?.remove_style_class_name('maclike-row-check');
            });
            // The lock goes to the right, before the (hidden) check.
            const box = lock?.get_parent();
            if (lock && box && box !== row) {
                const index = box.get_children().indexOf(lock);
                box.remove_child(lock);
                const yAlign = lock.y_align;
                lock.x_expand = true;
                lock.x_align = Clutter.ActorAlign.END;
                lock.y_align = Clutter.ActorAlign.CENTER;
                if (check && check.get_parent() === row)
                    row.insert_child_below(lock, check);
                else
                    row.add_child(lock);
                undo.push(() => {
                    lock.get_parent()?.remove_child(lock);
                    lock.x_expand = false;
                    lock.x_align = Clutter.ActorAlign.FILL;
                    lock.y_align = yAlign;
                    box.insert_child_at_index(lock, index);
                });
            }
            this._active(row, network, 'is_active', undo);
        });
    }

    _btRow(row) {
        const icon = row._icon;
        const device = row._device;
        if (!icon || !device)
            return;
        this._track(row, undo => {
            row.add_style_class_name('maclike-mac-row');
            icon.add_style_class_name('maclike-row-icon');
            this._center(icon, undo);
            undo.push(() => {
                row.remove_style_class_name('maclike-mac-row');
                icon.remove_style_class_name('maclike-row-icon');
            });
            this._active(row, device, 'connected', undo);
        });
    }

    undo() {
        this._undo.reverse().forEach(f => {
            try {
                f();
            } catch (e) {
                logError(e, 'maclike-shell: undoing a Control Center menu');
            }
        });
        this._undo = [];
        this._rows.clear();
    }
}
