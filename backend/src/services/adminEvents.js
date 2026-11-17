const { randomUUID } = require("crypto");
const { EventEmitter } = require("events");

class AdminEventBus extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(200);
    this.serverId = randomUUID();
    this.revision = 1;
    this.lastEvent = {
      type: "system",
      action: "initialized",
      timestamp: Date.now(),
      revision: this.revision,
    };
  }

  /**
   * Publishes an event to all connected admin SSE clients.
   * @param {Object} event
   * @param {string} event.type - e.g. "registrations", "analytics", "finance", "settings", "volunteers", "partners", "vendors", "delegations"
   * @param {string} event.action - e.g. "created", "paid", "updated", "deleted", "bulk_updated"
   * @param {string|number} [event.id] - Optional ID of the affected entity
   * @param {Object} [event.data] - Optional metadata payload
   */
  publish({ type = "general", action = "updated", id = null, data = null }) {
    const payload = this.receiveRemote({ type, action, id, data });
    this.emit('outbound', payload);
    return payload;
  }

  // Apply a remote invalidation to this worker's stream without echoing it to PostgreSQL.
  receiveRemote({ type = 'general', action = 'updated', id = null, data = null }) {
    this.revision += 1;
    const payload = { serverId: this.serverId, type, action, id, data, timestamp: Date.now(), revision: this.revision };
    this.lastEvent = payload;
    this.emit('admin_event', payload);
    return payload;
  }

  /**
   * Subscribes a listener to admin events and returns an unsubscribe function.
   * @param {Function} listener
   * @returns {Function} unsubscribe
   */
  subscribe(listener) {
    this.on("admin_event", listener);
    return () => {
      this.off("admin_event", listener);
    };
  }

  getRevision() {
    return this.revision;
  }

  getLastEvent() {
    return this.lastEvent;
  }

  getSyncStatus() {
    const { type, action, id, timestamp, revision } = this.lastEvent;
    return {
      serverId: this.serverId,
      revision: this.revision,
      serverTime: Date.now(),
      lastEvent: { type, action, id, timestamp, revision },
    };
  }

}

// Singleton instance shared across the entire backend process
const adminEvents = new AdminEventBus();

module.exports = {
  adminEvents,
  AdminEventBus,
};
