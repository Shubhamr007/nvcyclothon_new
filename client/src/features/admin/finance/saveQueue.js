/** Serialize writes and coalesce waiting edits; revision always comes from the last acknowledgement. */
export function createFinanceSaveQueue(write) {
  let revision = null, pending = null, running = false, blocked = null;
  const drain = async () => {
    if (running) return;
    running = true;
    try {
      while (pending) {
        const item = pending; pending = null;
        try {
          const saved = await write(item.payload, revision);
          revision = saved.updated_at || null;
          item.waiters.forEach(({resolve}) => resolve(saved));
        } catch (error) {
          blocked = error;
          item.waiters.forEach(({reject}) => reject(error));
          pending?.waiters.forEach(({reject}) => reject(error));
          pending = null;
        }
      }
    } finally { running = false; }
  };
  return {
    reset(nextRevision) { revision = nextRevision || null; blocked = null; },
    save(payload) {
      if (blocked) return Promise.reject(blocked);
      return new Promise((resolve,reject) => {
        if (pending) { pending.payload = payload; pending.waiters.push({resolve,reject}); }
        else pending = {payload,waiters:[{resolve,reject}]};
        void drain();
      });
    },
  };
}
