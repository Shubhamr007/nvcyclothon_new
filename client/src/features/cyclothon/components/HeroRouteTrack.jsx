import { useEffect, useRef, useState } from "react";
import { useInView, useReducedMotion } from "framer-motion";
import { ArrowUpRight, Pause, Play } from "lucide-react";
import { getMergedRideOptions, useSiteSettings } from "../../../state/SiteSettingsContext";
import "../heroRouteTrack.css";

export function HeroRouteTrack() {
  const { settings } = useSiteSettings();
  const rides = getMergedRideOptions(settings.race_categories, settings.early_bird_enabled, settings.registration_availability);
  const track = useRef(null);
  const inView = useInView(track, { amount: .05 });
  const reduce = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(() => typeof document === "undefined" || !document.hidden);
  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  const running = inView && visible && !paused && !reduce;
  return (
    <div ref={track} className="hero-route-track" data-running={running} aria-label="Explore the ride categories">
      <ul className="sr-only">{rides.map((ride) => <li key={ride.distance}>{ride.length} · {ride.title}</li>)}</ul>
      <div className="route-track-stage" aria-hidden="true">
        <div className="route-track-band">
          <div className="route-track-shoulder"><span>NV CYCLOTHON / REWA</span><span>FIND YOUR DISTANCE · FIND YOUR PEOPLE</span></div>
          <div className="route-track-window">
            <div className="route-track-marquee">
              {[0, 1].map((copy) => <div className="route-track-group" key={copy}>
                {rides.map((ride) => <span className="route-track-word" key={ride.distance}><span className="route-track-distance">{ride.length}</span><span>{ride.title}</span><i>↗</i></span>)}
              </div>)}
            </div>
          </div>
          <div className="route-track-road" />
          <div className="route-track-cyclist">
            <div className="route-track-wake">
              {rides.map((ride, index) => <span className="route-track-flying-word" key={ride.distance} style={{ '--wake-delay': `${index * .85}s` }}>{ride.length}</span>)}
              <i /><i /><i />
            </div>
            <Cyclist />
          </div>
        </div>
      </div>
      <div className="route-track-controls">
        <a href="#routes">Explore all four rides <ArrowUpRight size={16} aria-hidden="true" /></a>
        {!reduce && <button type="button" aria-pressed={paused} onClick={() => setPaused((value) => !value)}>
          {paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}{paused ? "Resume motion" : "Pause motion"}
        </button>}
      </div>
    </div>
  );
}

function Cyclist() {
  return (
    <svg viewBox="0 0 180 126" className="route-track-bike" focusable="false">
      <ellipse cx="94" cy="119" rx="74" ry="4" fill="#030d22" opacity=".25" />
      {[45,139].map((cx) => <g key={cx}>
        <circle cx={cx} cy="92" r="23" fill="#10243c" stroke="#e8f3ff" strokeWidth="3" />
        <g className="route-track-wheel" style={{ transformOrigin: `${cx}px 92px` }} stroke="#b5d3ed" strokeWidth="1" opacity=".65">
          <path d={`M${cx-21} 92h42M${cx} 71v42M${cx-15} 77l30 30M${cx-15} 107l30-30`} />
        </g>
        <circle cx={cx} cy="92" r="3" fill="#e8f3ff" />
      </g>)}
      <g fill="none" stroke="#91cfff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M45 92 70 58 95 92H45l25-34h53L95 92M123 58l16 34M68 51l4 13M61 51h16M122 58l-4-12h12" />
      </g>
      <g className="route-track-rider-body">
        <path d="m83 49-15 16 24 14-7 22" fill="none" stroke="#f4b393" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
        <path d="m77 47 8 20-11 18 19 8" fill="none" stroke="#e58e71" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
        <path d="m91 26-20 19 12 11 22-22z" fill="#d9ff78" stroke="#10243c" strokeWidth="2" strokeLinejoin="round" />
        <path d="m100 34 10 15 16-1" fill="none" stroke="#f4b393" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
        <path d="m71 45 13 9-8 10-13-9z" fill="#10243c" />
        <circle cx="107" cy="17" r="9" fill="#f4b393" />
        <path d="M96 16q1-13 13-12 11 1 12 11l-13-2-6 6z" fill="#d9ff78" stroke="#10243c" strokeWidth="2" />
        <path d="m109 6-5 8m11-5-3 5" stroke="#10243c" strokeWidth="2" />
        <path d="m108 18 8 1" stroke="#10243c" strokeWidth="3" strokeLinecap="round" />
        <path d="m80 103 10 1m-1-10 10 1" stroke="#e8f3ff" strokeWidth="4" strokeLinecap="round" />
      </g>
      <circle cx="95" cy="92" r="6" fill="none" stroke="#e8f3ff" strokeWidth="2" />
    </svg>
  );
}
