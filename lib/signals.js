// Small helper that remembers every signal connection so a feature can drop
// all of them in one call when it is disabled. Connections on an actor are
// dropped by themselves when that actor is destroyed, so disabling later never
// touches a disposed object.

import Clutter from 'gi://Clutter';

export class SignalManager {
    constructor() {
        this._connections = [];
        this._destroyHooks = new Map();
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
        if (obj instanceof Clutter.Actor && !this._destroyHooks.has(obj)) {
            // Connected after the caller's own handlers, so a caller's
            // 'destroy' handler still runs before its connections are dropped.
            const hookId = obj.connect_after('destroy', () => this.disconnectFrom(obj));
            this._destroyHooks.set(obj, hookId);
        }
        return id;
    }

    /**
     * Disconnect every handler that was connected on `obj`.
     *
     * @param {object} obj - the object whose handlers to drop
     */
    disconnectFrom(obj) {
        const hookId = this._destroyHooks.get(obj);
        if (hookId !== undefined) {
            this._destroyHooks.delete(obj);
            this._safeDisconnect({obj, id: hookId});
        }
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
        for (const [obj, id] of this._destroyHooks)
            this._safeDisconnect({obj, id});
        this._destroyHooks.clear();
    }

    _safeDisconnect({obj, id}) {
        try {
            obj.disconnect(id);
        } catch {
            // The object was already disposed; nothing left to disconnect.
        }
    }
}
