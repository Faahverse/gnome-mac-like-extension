// Widgets of our own for the Notification Center, as cards that sit with
// GNOME's date, calendar, events, world clocks and weather: a big clock,
// battery levels of this computer and connected devices, and a small system
// monitor. They only refresh while the popup is open.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

const CARD_CLASS = 'maclike-nc-widget';

/** A card with a small grey title, like a macOS widget. */
class WidgetCard {
    constructor(id, title) {
        this.actor = new St.BoxLayout({
            style_class: `${CARD_CLASS} maclike-nc-widget-${id}`,
            x_expand: true,
            reactive: true,
        });
        setVertical(this.actor);
        if (title) {
            this.actor.add_child(new St.Label({
                text: title,
                style_class: 'maclike-nc-widget-title',
            }));
        }
        this._timer = 0;
    }

    /** Called when the popup opens, and every interval while it is open. */
    refresh() {}

    get interval() {
        return 0;
    }

    start() {
        this.refresh();
        if (this.interval && !this._timer) {
            this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, this.interval, () => {
                this.refresh();
                return GLib.SOURCE_CONTINUE;
            });
        }
    }

    stop() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
    }

    destroy() {
        this.stop();
        this.actor.destroy();
    }
}

function setVertical(box) {
    // GNOME 48 added `orientation`; 51 removed `vertical`.
    if (box.orientation !== undefined)
        box.orientation = Clutter.Orientation.VERTICAL;
    else
        box.vertical = true;
}

// Lays its one child out from the left edge, as wide as a fraction of the
// whole.
const MeterLayout = GObject.registerClass(
class MacLikeShellMeterLayout extends Clutter.LayoutManager {
    _init() {
        super._init();
        this._fraction = 0;
    }

    set fraction(value) {
        this._fraction = Math.max(0, Math.min(1, value));
        this.layout_changed();
    }

    vfunc_get_preferred_width(_container, _forHeight) {
        return [0, 0];
    }

    vfunc_get_preferred_height(container, _forWidth) {
        const child = container.get_first_child();
        return child ? child.get_preferred_height(-1) : [0, 0];
    }

    vfunc_allocate(container, box) {
        const child = container.get_first_child();
        if (!child)
            return;
        const fill = box.copy();
        fill.x2 = fill.x1 + Math.round((box.x2 - box.x1) * this._fraction);
        child.allocate(fill);
    }
});

/** A thin bar that fills to a fraction. */
class Meter {
    constructor() {
        this._layout = new MeterLayout();
        this.actor = new St.Widget({
            style_class: 'maclike-nc-meter',
            layout_manager: this._layout,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.actor.add_child(new St.Widget({style_class: 'maclike-nc-meter-fill'}));
    }

    set fraction(value) {
        this._layout.fraction = value;
    }
}

// --- Clock --------------------------------------------------------------------

class ClockWidget extends WidgetCard {
    /**
     * @param {object} [opts]
     * @param {boolean} [opts.showDate] - false when the date card already shows the date
     */
    constructor(opts = {}) {
        super('clock', null);
        this._interface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._time = new St.Label({style_class: 'maclike-nc-clock-time', x_align: Clutter.ActorAlign.START});
        this._date = new St.Label({style_class: 'maclike-nc-clock-date', x_align: Clutter.ActorAlign.START});
        this._date.visible = opts.showDate !== false;
        this.actor.add_child(this._date);
        this.actor.add_child(this._time);
    }

    get interval() {
        return 1;
    }

    refresh() {
        const now = GLib.DateTime.new_now_local();
        const twelve = this._interface.get_string('clock-format') === '12h';
        this._time.text = now.format(twelve ? '%l:%M %p' : '%H:%M').trim();
        this._date.text = now.format('%A, %e %B').replace(/ {2,}/g, ' ');
    }
}

// --- Batteries ------------------------------------------------------------------

const UPOWER = 'org.freedesktop.UPower';
const UPOWER_PATH = '/org/freedesktop/UPower';
const DEVICE_IFACE = 'org.freedesktop.UPower.Device';
// UPower device types.
const TYPE_LINE_POWER = 1;
const TYPE_BATTERY = 2;
const TYPE_NAMES = {
    2: 'This Computer', 3: 'UPS', 5: 'Mouse', 6: 'Keyboard', 7: 'Tablet',
    8: 'Phone', 17: 'Headphones', 18: 'Headset', 23: 'Speakers',
    25: 'Game Controller', 27: 'Pen', 29: 'Touchpad',
};

function systemCall(name, path, iface, method, args, replyType) {
    return new Promise((resolve, reject) => {
        Gio.DBus.system.call(name, path, iface, method, args,
            replyType ? new GLib.VariantType(replyType) : null,
            Gio.DBusCallFlags.NONE, 2000, null, (conn, res) => {
                try {
                    resolve(conn.call_finish(res));
                } catch (e) {
                    reject(e);
                }
            });
    });
}

class BatteryWidget extends WidgetCard {
    constructor() {
        super('battery', _('Batteries'));
        this._list = new St.BoxLayout({style_class: 'maclike-nc-widget-list'});
        setVertical(this._list);
        this.actor.add_child(this._list);
        this._serial = 0;
    }

    get interval() {
        return 30;
    }

    async refresh() {
        const serial = ++this._serial;
        let devices = [];
        try {
            const [paths] = (await systemCall(UPOWER, UPOWER_PATH, UPOWER,
                'EnumerateDevices', null, '(ao)')).deepUnpack();
            for (const path of paths) {
                const [props] = (await systemCall(UPOWER, path,
                    'org.freedesktop.DBus.Properties', 'GetAll',
                    new GLib.Variant('(s)', [DEVICE_IFACE]), '(a{sv})')).deepUnpack();
                const get = key => props[key]?.deepUnpack();
                const type = get('Type');
                if (type === TYPE_LINE_POWER || !get('IsPresent') && type === TYPE_BATTERY)
                    continue;
                if (type !== TYPE_BATTERY && !(get('Percentage') > 0))
                    continue;
                devices.push({
                    name: type === TYPE_BATTERY ? _(TYPE_NAMES[2]) : get('Model') || _(TYPE_NAMES[type] ?? 'Device'),
                    icon: get('IconName') || 'battery-good-symbolic',
                    percent: Math.round(get('Percentage') ?? 0),
                    main: type === TYPE_BATTERY,
                });
            }
        } catch (e) {
            devices = [];
        }
        // A newer refresh started, or the widget is gone.
        if (serial !== this._serial || !this._list)
            return;

        devices.sort((a, b) => b.main - a.main);
        this._list.destroy_all_children();
        if (!devices.length) {
            this._list.add_child(new St.Label({
                text: _('No batteries found'),
                style_class: 'maclike-nc-widget-empty',
            }));
            return;
        }
        for (const device of devices) {
            const row = new St.BoxLayout({style_class: 'maclike-nc-widget-row'});
            row.add_child(new St.Icon({icon_name: device.icon, style_class: 'maclike-nc-widget-icon'}));
            row.add_child(new St.Label({
                text: device.name,
                x_expand: true,
                y_align: Clutter.ActorAlign.CENTER,
            }));
            row.add_child(new St.Label({
                text: `${device.percent}%`,
                style_class: 'maclike-nc-widget-value',
                y_align: Clutter.ActorAlign.CENTER,
            }));
            this._list.add_child(row);
        }
    }

    destroy() {
        super.destroy();
        this._list = null;
    }
}

// --- System monitor -------------------------------------------------------------

function readText(path) {
    return new Promise(resolve => {
        Gio.File.new_for_path(path).load_contents_async(null, (file, res) => {
            try {
                const [, bytes] = file.load_contents_finish(res);
                resolve(new TextDecoder().decode(bytes));
            } catch (e) {
                resolve('');
            }
        });
    });
}

function formatBytes(bytes) {
    const gib = bytes / 1024 ** 3;
    return gib >= 100 ? `${Math.round(gib)} GB` : `${gib.toFixed(1)} GB`;
}

class SystemWidget extends WidgetCard {
    constructor() {
        super('system', _('System'));
        this._rows = {};
        for (const [key, label] of [['cpu', _('CPU')], ['memory', _('Memory')], ['disk', _('Disk')]]) {
            const row = new St.BoxLayout({style_class: 'maclike-nc-widget-row'});
            row.add_child(new St.Label({
                text: label,
                style_class: 'maclike-nc-widget-name',
                y_align: Clutter.ActorAlign.CENTER,
            }));
            const meter = new Meter();
            row.add_child(meter.actor);
            const value = new St.Label({
                text: '…',
                style_class: 'maclike-nc-widget-value',
                y_align: Clutter.ActorAlign.CENTER,
            });
            row.add_child(value);
            this.actor.add_child(row);
            this._rows[key] = {meter, value};
        }
        this._lastCpu = null;
    }

    get interval() {
        return 2;
    }

    async refresh() {
        const [stat, meminfo] = await Promise.all([readText('/proc/stat'), readText('/proc/meminfo')]);
        if (!this._rows)
            return;

        // CPU: busy time since the last look, out of all time.
        const fields = stat.split('\n')[0]?.trim().split(/\s+/).slice(1).map(Number) ?? [];
        if (fields.length >= 4) {
            const idle = fields[3] + (fields[4] || 0);
            const total = fields.reduce((a, b) => a + b, 0);
            if (this._lastCpu) {
                const dTotal = total - this._lastCpu.total;
                const dIdle = idle - this._lastCpu.idle;
                const used = dTotal > 0 ? 1 - dIdle / dTotal : 0;
                this._set('cpu', used, `${Math.round(used * 100)}%`);
            }
            this._lastCpu = {idle, total};
        }

        const mem = key => Number(meminfo.match(new RegExp(`^${key}:\\s+(\\d+)`, 'm'))?.[1] ?? 0) * 1024;
        const memTotal = mem('MemTotal');
        if (memTotal) {
            const used = memTotal - mem('MemAvailable');
            this._set('memory', used / memTotal, `${formatBytes(used)} / ${formatBytes(memTotal)}`);
        }

        Gio.File.new_for_path('/').query_filesystem_info_async(
            'filesystem::size,filesystem::free', GLib.PRIORITY_DEFAULT, null, (file, res) => {
                try {
                    const info = file.query_filesystem_info_finish(res);
                    const size = info.get_attribute_uint64('filesystem::size');
                    const free = info.get_attribute_uint64('filesystem::free');
                    if (size && this._rows)
                        this._set('disk', (size - free) / size, `${formatBytes(free)} ${_('free')}`);
                } catch (e) {
                    // Leave the last value.
                }
            });
    }

    _set(key, fraction, text) {
        const row = this._rows?.[key];
        if (!row)
            return;
        row.meter.fraction = fraction;
        row.value.text = text;
    }

    destroy() {
        super.destroy();
        this._rows = null;
    }
}

const WIDGETS = {
    clock: ClockWidget,
    battery: BatteryWidget,
    system: SystemWidget,
};

/**
 * Makes one of our own widgets.
 *
 * @param {string} id - widget id from NC_WIDGETS
 * @param {object} [opts] - passed to the widget
 * @returns {WidgetCard|null}
 */
export function createWidget(id, opts = {}) {
    const Widget = WIDGETS[id];
    return Widget ? new Widget(opts) : null;
}
