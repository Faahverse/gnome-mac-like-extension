// Base class for one toggleable feature of the extension.
//
// The extension creates every feature once in enable(), calls enable() on the
// ones whose settings say they should run, and calls disable() on them in
// reverse order when the extension is disabled. When any of a feature's
// settings keys changes, the feature is disabled and enabled again, so each
// feature only has to know how to set itself up and tear itself down cleanly.

export class Feature {
    /** Settings keys that, when changed, reload this feature. */
    static keys = [];

    /**
     * @param {string} name - short name used in log messages
     * @param {import('gi://Gio').default.Settings} settings - extension settings
     */
    constructor(name, settings) {
        this.name = name;
        this.settings = settings;
        this.active = false;
    }

    /** @returns {boolean} whether the settings ask for this feature to run */
    shouldEnable() {
        return true;
    }

    enable() {}

    disable() {}
}
