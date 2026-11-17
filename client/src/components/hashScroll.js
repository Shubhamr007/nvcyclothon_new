// Wait for lazy route content before scrolling; cancel cleanly on the next navigation.
export function scrollToHashWhenReady({ hash, document, observe, schedule, cancel, setTimer, clearTimer, reducedMotion = false }) {
  if (!hash || hash === '#') return () => {};
  let id;
  try { id = decodeURIComponent(hash.slice(1)); } catch { return () => {}; }
  let observer, frame, timer, stopped = false;
  const cleanup = () => {
    stopped = true;
    observer?.disconnect();
    if (frame != null) cancel(frame);
    if (timer != null) clearTimer(timer);
  };
  const find = () => {
    if (stopped) return;
    const target = document.getElementById(id);
    if (!target) return;
    observer?.disconnect();
    if (timer != null) clearTimer(timer);
    frame = schedule(() => {
      if (stopped) return;
      target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
      if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    });
  };
  observer = observe(find);
  timer = setTimer(cleanup, 10000);
  find();
  return cleanup;
}
