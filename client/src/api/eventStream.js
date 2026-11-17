// EventSource-compatible subset using a header rather than URL credentials.
export function createAuthenticatedEventStream(url, token) {
  const controller = new AbortController();
  const stream = { readyState: 0, close() { this.readyState = 2; controller.abort(); } };
  void (async () => {
    let reader;
    try {
      const response = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' }, signal: controller.signal });
      if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/event-stream')) throw new Error('Stream unavailable');
      if (controller.signal.aborted) return;
      stream.readyState = 1; stream.onopen?.();
      reader = response.body.getReader();
      const decoder = new TextDecoder();
      let pending = '', data = [];
      const line = (value) => {
        const text = value.replace(/\r$/, '');
        if (text === '') {
          if (data.length) {
            const message = data.join('\n');
            try { if (JSON.parse(message)?.type==='session' && JSON.parse(message)?.action==='ended') window.dispatchEvent(new CustomEvent('nv:admin-session-ended',{detail:{token}})); } catch {}
            stream.onmessage?.({data:message});
          }
          data=[];
        }
        else if (text.startsWith('data:')) data.push(text.slice(5).replace(/^ /, ''));
      };
      while (!controller.signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        pending += decoder.decode(value, { stream: true });
        const lines = pending.split('\n'); pending = lines.pop();
        for (const item of lines) line(item);
        if (pending.length > 1048576 || data.join('').length > 1048576) throw new Error('Invalid event frame');
      }
      if (!controller.signal.aborted) throw new Error('Stream disconnected');
    } catch (error) {
      stream.readyState = 2;
      if (!controller.signal.aborted) stream.onerror?.(error);
    } finally {
      if (reader) { await reader.cancel().catch(() => {}); reader.releaseLock(); }
    }
  })();
  return stream;
}
