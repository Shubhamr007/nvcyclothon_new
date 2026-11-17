/** Share concurrent reads only. Never cache completed responses or mutation requests. */
export function createReadCoalescer() {
  const pending = new Map();
  return {
    read(key, load) {
      if (pending.has(key)) return pending.get(key);
      const promise = Promise.resolve().then(load).finally(() => {
        if (pending.get(key) === promise) pending.delete(key);
      });
      pending.set(key, promise);
      return promise;
    },
    invalidate() { pending.clear(); },
  };
}
