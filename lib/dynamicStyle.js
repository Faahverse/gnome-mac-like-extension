// CSS that depends on a setting (a gap or spacing in pixels) cannot live in
// stylesheet.css, so it is written to a small file in the user's runtime
// directory and loaded into the shell theme while the feature is on.
// GNOME Shell carries loaded stylesheets over when the theme reloads.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

export class DynamicStylesheet {
    /** @param {string} name - file name, unique per feature */
    constructor(name) {
        const dir = GLib.build_filenamev([GLib.get_user_runtime_dir(), 'maclike-shell']);
        this._dir = Gio.File.new_for_path(dir);
        this._file = this._dir.get_child(`${name}.css`);
        this._loaded = false;
    }

    /** @param {string} css - the stylesheet's text */
    load(css) {
        this.unload();
        try {
            this._dir.make_directory_with_parents(null);
        } catch (e) {
            if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS))
                throw e;
        }
        this._file.replace_contents(new TextEncoder().encode(css), null, false,
            Gio.FileCreateFlags.REPLACE_DESTINATION, null);
        St.ThemeContext.get_for_stage(global.stage).get_theme().load_stylesheet(this._file);
        this._loaded = true;
    }

    unload() {
        if (!this._loaded)
            return;
        St.ThemeContext.get_for_stage(global.stage).get_theme().unload_stylesheet(this._file);
        this._loaded = false;
        try {
            this._file.delete(null);
        } catch {
            // Already gone; nothing to clean up.
        }
    }
}
