// Swaps GNOME's icons inside Control Center for the extension's own
// macOS-like ones (icons/maclike-*-symbolic.svg, drawn for this extension).
// Every St.Icon that is watched is checked whenever its icon changes, so
// GNOME can keep setting its own names and the look follows: a Wi-Fi signal
// level, a muted speaker and so on. Unwatching puts GNOME's icon back.

import Gio from 'gi://Gio';
import St from 'gi://St';

// GNOME icon name, without -symbolic, to our icon.
const MAP = [
    [/^network-wireless-signal-(excellent|good)/, 'wifi-3'],
    [/^network-wireless-signal-ok/, 'wifi-2'],
    [/^network-wireless-signal-(weak|none)/, 'wifi-1'],
    [/^network-wireless-(offline|disabled|hardware-disabled|no-route)/, 'wifi-0'],
    [/^network-wireless(-connected|-acquiring)?$/, 'wifi-3'],
    [/^bluetooth(-active|-disabled|-hardware-disabled|-acquiring)?$/, 'bluetooth'],
    [/^airplane-mode(-disabled)?$/, 'airplane'],
    [/^notifications-disabled$/, 'moon'],
    [/^power-profile-performance$/, 'gauge-high'],
    [/^power-profile-balanced$/, 'gauge-mid'],
    [/^power-profile-power-saver$/, 'gauge-low'],
    [/^dark-mode$/, 'dark'],
    [/^night-light(-disabled)?$/, 'sunset'],
    [/^keyboard-brightness$/, 'keyboard'],
    [/^display-brightness$/, 'sun'],
    [/^audio-volume-(high|overamplified)$/, 'speaker-3'],
    [/^audio-volume-medium$/, 'speaker-2'],
    [/^audio-volume-low$/, 'speaker-1'],
    [/^audio-volume-muted(-blocking)?$/, 'speaker-muted'],
];

/**
 * Our icon for a GNOME icon name, if there is one.
 *
 * @param {string} name - icon name, with or without -symbolic
 * @returns {string|null} our icon's short name
 */
export function macIconFor(name) {
    const bare = name.replace(/-symbolic$/, '');
    for (const [re, ours] of MAP) {
        if (re.test(bare))
            return ours;
    }
    return null;
}

export class MacIcons {
    /**
     * @param {Gio.File} dir - the extension's icons folder
     */
    constructor(dir) {
        this._dir = dir;
        this._cache = new Map();
        this._watched = new Map();
    }

    _fileIcon(short) {
        let icon = this._cache.get(short);
        if (!icon) {
            icon = new Gio.FileIcon({
                file: this._dir.get_child(`maclike-${short}-symbolic.svg`),
            });
            this._cache.set(short, icon);
        }
        return icon;
    }

    /**
     * Watch every St.Icon under an actor.
     *
     * @param {Clutter.Actor} root - where to look
     */
    watchTree(root) {
        if (!root)
            return;
        if (root instanceof St.Icon)
            this.watch(root);
        for (const child of root.get_children())
            this.watchTree(child);
    }

    /**
     * @param {St.Icon} icon - the icon to keep macOS-like
     */
    watch(icon) {
        if (this._watched.has(icon))
            return;
        const state = {orig: null, ids: []};
        this._watched.set(icon, state);
        state.ids.push(icon.connect('notify::gicon', () => this._apply(icon, state)));
        state.ids.push(icon.connect('destroy', () => this._watched.delete(icon)));
        this._apply(icon, state);
    }

    _apply(icon, state) {
        const gicon = icon.gicon;
        if (!(gicon instanceof Gio.ThemedIcon))
            return;
        // Only the name asked for: the rest are fallbacks, and a lock's
        // fallback is the plain Wi-Fi icon.
        const [name] = gicon.get_names();
        const ours = name ? macIconFor(name) : null;
        if (ours) {
            state.orig = gicon;
            icon.gicon = this._fileIcon(ours);
        }
    }

    unwatchAll() {
        for (const [icon, state] of this._watched) {
            state.ids.forEach(id => icon.disconnect(id));
            if (state.orig && icon.gicon instanceof Gio.FileIcon &&
                [...this._cache.values()].includes(icon.gicon))
                icon.gicon = state.orig;
        }
        this._watched.clear();
    }
}
