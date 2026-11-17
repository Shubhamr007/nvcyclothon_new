const { adminEvents } = require("./adminEvents");
const CHANNEL = "nvc_admin_changes";

/** One dedicated LISTEN connection per worker; batched notifications only on changes. */
function createAdminEventBridge({
  pool,
  bus = adminEvents,
  logger = console,
  channel = CHANNEL,
}) {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(channel))
    throw new Error("Invalid notification channel");
  let client = null,
    stopped = false,
    reconnectTimer,
    flushTimer,
    connecting = null;
  let retries = 0,
    connectedBefore = false,
    flushing = false;
  const pending = new Map();
  const publicJobFields = [
    "id",
    "created_by",
    "type",
    "status",
    "progress",
    "created_at",
    "updated_at",
  ];
  const compact = (event) => ({
    type: String(event.type).slice(0, 80),
    action: String(event.action).slice(0, 80),
    id: event.id == null ? null : String(event.id).slice(0, 160),
    data:
      event.type === "jobs" && event.data
        ? Object.fromEntries(
            publicJobFields
              .filter((key) =>
                ["string", "number", "boolean"].includes(
                  typeof event.data[key],
                ),
              )
              .map((key) => [
                key,
                typeof event.data[key] === "string"
                  ? event.data[key].slice(0, 160)
                  : event.data[key],
              ]),
          )
        : null,
  });

  function lost(current) {
    if (stopped || client !== current) return;
    client = null;
    pending.clear();
    clearTimeout(flushTimer);
    flushTimer = undefined;
    current.release(true);
    logger.warn?.(
      "[Admin sync] Notification connection interrupted; reconnecting.",
    );
    const delay = Math.min(30000, 1000 * 2 ** Math.min(retries++, 5));
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      void connect().catch(retryConnect);
    }, delay);
  }

  function retryConnect() {
    if (stopped) return;
    logger.warn?.(
      "[Admin sync] Notification connection unavailable; retrying.",
    );
    const delay = Math.min(30000, 1000 * 2 ** Math.min(retries++, 5));
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      void connect().catch(retryConnect);
    }, delay);
  }

  async function flush() {
    flushTimer = undefined;
    const current = client;
    if (!current || stopped) {
      pending.clear();
      return;
    }
    if (flushing) return;
    flushing = true;
    const events = [...pending.values()];
    pending.clear();
    let batch = [];
    const send = async () => {
      if (!batch.length || stopped || current !== client) return;
      await current.query("SELECT pg_notify($1, $2)", [
        channel,
        JSON.stringify({ origin: bus.serverId, events: batch }),
      ]);
    };
    try {
      for (const event of events) {
        if (
          Buffer.byteLength(
            JSON.stringify({ origin: bus.serverId, events: [...batch, event] }),
          ) > 7000
        ) {
          await send();
          batch = [];
        }
        batch.push(event);
      }
      await send();
    } catch {
      lost(current);
    } finally {
      flushing = false;
      if (!stopped && client && pending.size && !flushTimer)
        flushTimer = setTimeout(() => {
          void flush();
        }, 100);
    }
  }

  function outbound(event) {
    if (stopped || !client) return;
    const item = compact(event);
    // Remote dashboards need one dataset invalidation, not one message per rider.
    pending.set(item.type === "jobs" ? `jobs:${item.id}` : item.type, item);
    if (!flushTimer && !flushing)
      flushTimer = setTimeout(() => {
        void flush();
      }, 100);
  }

  async function connect() {
    if (stopped || client) return;
    if (connecting) return connecting;
    connecting = (async () => {
      const current = await pool.connect();
      if (stopped) {
        current.release(true);
        return;
      }
      client = current;
      current.on("error", () => lost(current));
      current.on("end", () => lost(current));
      current.on("notification", (message) => {
        if (stopped || current !== client || message.channel !== channel)
          return;
        try {
          const payload = JSON.parse(message.payload);
          if (payload.origin === bus.serverId || !Array.isArray(payload.events))
            return;
          for (const event of payload.events.slice(0, 100)) {
            if (
              typeof event.type === "string" &&
              typeof event.action === "string"
            )
              bus.receiveRemote(event);
          }
        } catch {
          /* Ignore malformed notifications; never execute message content. */
        }
      });
      try {
        await current.query(`LISTEN ${channel}`);
      } catch (error) {
        if (client === current) {
          client = null;
          current.release(true);
        }
        throw error;
      }
      if (stopped || current !== client) return;
      const recovering = connectedBefore || retries > 0;
      retries = 0;
      if (recovering) bus.publish({ type: "sync", action: "catch_up" });
      connectedBefore = true;
    })();
    try {
      await connecting;
    } finally {
      connecting = null;
    }
  }

  return {
    async start() {
      bus.on("outbound", outbound);
      try {
        await connect();
      } catch {
        retryConnect();
      }
    },
    async stop() {
      stopped = true;
      clearTimeout(reconnectTimer);
      clearTimeout(flushTimer);
      bus.off("outbound", outbound);
      pending.clear();
      const current = client;
      client = null;
      if (current) current.release(true);
      if (connecting) await connecting.catch(() => {});
    },
  };
}
module.exports = { createAdminEventBridge, CHANNEL };
