import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { scrollToHashWhenReady } from "./hashScroll.js";

export function HashNavigation() {
  const location = useLocation();
  useEffect(() => {
    if (!location.hash) { window.scrollTo({ top: 0, left: 0, behavior: "instant" }); return; }
    return scrollToHashWhenReady({
      hash: location.hash, document,
      observe: (callback) => {
        const observer = new MutationObserver(callback);
        observer.observe(document.getElementById("main-content") || document.body, { childList: true, subtree: true });
        return observer;
      },
      schedule: requestAnimationFrame, cancel: cancelAnimationFrame,
      setTimer: window.setTimeout, clearTimer: window.clearTimeout,
      reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    });
  }, [location.pathname, location.hash, location.key]);
  return null;
}
