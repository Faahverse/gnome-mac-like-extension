// Small helper that remembers every signal connection so a feature can drop
// all of them in one call when it is disabled.

export class SignalManager {
    constructor() {
        this._connections = [];
    }

    /**
     * Connect a handler and remember it.
     *
     * @param {object} obj - GObject or Signals.EventEmitter
     * @param {string} signal - signal name
     * @param {Function} callback - handler
     * @returns {number} the handler id
     */
    connect(obj, signal, callback) {
        const id = obj.connect(signal, callback);
        this._connections.push({obj, id});
        return id;
    }

    /**
     * Disconnect every handler that was connected on `obj`.
     *
     * @param {object} obj - the object whose handlers to drop
     */
    disconnectFrom(obj) {
        this._connections = this._connections.filter(c => {
            if (c.obj !== obj)
                return true;
            this._safeDisconnect(c);
            return false;
        });
    }

    disconnectAll() {
        for (const c of this._connections)
            this._safeDisconnect(c);
        this._connections = [];
    }

    _safeDisconnect({obj, id}) {
        try {
            obj.disconnect(id);
        } catch {
            // The object was already disposed; nothing left to disconnect.
        }
    }
}
