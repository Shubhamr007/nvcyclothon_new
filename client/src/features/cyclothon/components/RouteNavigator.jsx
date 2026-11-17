import { useEffect, useRef, useState } from "react";
import { motion, useMotionValue, useMotionValueEvent, useReducedMotion, useScroll } from "framer-motion";
import { Bike, Flag, Heart, Sunrise, ArrowUpRight } from "lucide-react";
import { EVENT } from "../constants";
import { formatEventDate, useSiteSettings } from "../../../state/SiteSettingsContext";

const TRACK = "M 100 55 C 360 30 440 120 295 190 C 45 300 65 365 300 385 C 535 400 475 525 235 565 C 80 595 95 665 390 700";
const STOPS = [
  { icon: Flag, label: "01 / Find your start line", title: "A challenge with your name on it.", body: "60 km Road Challenge, 30 km MTB Challenge, 10 km Green Ride or Kid-o-thon. Pick the distance and age category that suits your rider." },
  { icon: Sunrise, label: "02 / Make a morning of it", title: "Rewa wakes up. You roll out.", body: "Join the cycling community in Vindhya. Keep your registration confirmation handy and check the organizer’s reporting instructions before travelling." },
  { icon: Bike, label: "03 / Ride your own rhythm", title: "Your pace. Your people.", body: "Come for a personal challenge, a community ride or a young cyclist’s first event. Review your category’s rider kit and safety requirements before the day." },
  { icon: Heart, label: "04 / Carry it forward", title: "The ride ends. The feeling stays.", body: "Share your ride memory with the community. Every photo and story submitted to the website is reviewed by the event team before publication." },
];

export function RouteNavigator() {
  const { settings } = useSiteSettings();
  const section = useRef(null);
  const track = useRef(null);
  const trackLength = useRef(0);
  const reduce = useReducedMotion();
  const [active, setActive] = useState(0);
  const { scrollYProgress } = useScroll({ target: section, offset: ["start center", "end center"] });
  const x = useMotionValue(100);
  const y = useMotionValue(55);
  function update(progress) {
    setActive((previous) => { const next = Math.min(3, Math.floor(progress * 4)); return next === previous ? previous : next; });
    if (reduce || !track.current || trackLength.current <= 0) return;
    const point = track.current.getPointAtLength(trackLength.current * progress);
    x.set(point.x); y.set(point.y);
  }
  useMotionValueEvent(scrollYProgress, "change", update);
  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 760px)");
    const measure = () => {
      // Hidden mobile SVGs need no geometry; unfolding restores the desktop rider.
      trackLength.current = !mobile.matches && track.current ? track.current.getTotalLength() : 0;
      update(scrollYProgress.get());
    };
    measure();
    mobile.addEventListener("change", measure);
    return () => mobile.removeEventListener("change", measure);
  }, [reduce, scrollYProgress]);
  return (
    <section ref={section} id="event-day" data-event-designed className="event-journey event-canvas">
      <div className="event-container">
        <header className="event-section-heading"><p className="event-eyebrow"><span /> Follow the feeling</p><h2>A little anticipation.<br /><em>A whole lot of ride.</em></h2><p>Scroll through the event experience. An illustration of the day’s spirit; official course maps and category reporting details will be published separately.</p></header>
        <div className="event-journey-grid">
          <div className="event-track-sticky" aria-hidden="true">
            <div className="event-track-label"><span>THE NV EXPERIENCE</span><span>SCROLL TO FOLLOW ↓</span></div>
            <svg viewBox="0 0 560 760" className="event-track-svg">
              <defs><pattern id="nv-track-grid" width="38" height="38" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="currentColor" opacity=".18" /></pattern></defs>
              <rect width="560" height="760" fill="url(#nv-track-grid)" />
              <text x="380" y="115" className="event-map-word">REWA</text><text x="36" y="490" className="event-map-word">VINDHYA</text>
              <path d={TRACK} className="event-track-bed" />
              <path d={TRACK} className="event-track-dashes" />
              <motion.path ref={track} d={TRACK} className="event-track-progress" style={{ pathLength: reduce ? 1 : scrollYProgress }} />
              {[[100,55],[295,190],[300,385],[390,700]].map(([cx,cy],i) => <g key={i}><circle cx={cx} cy={cy} r="16" className={`event-track-stop ${reduce || active >= i ? "is-passed" : ""}`} /><text x={cx} y={cy + 4} textAnchor="middle" className="event-track-stop-number">{i+1}</text></g>)}
              {!reduce && <motion.g style={{ x, y }}><circle r="21" className="event-track-rider-halo" /><circle r="10" className="event-track-rider" /><circle r="3" fill="white" /></motion.g>}
            </svg>
            <p className="event-track-caption">Illustrative experience track · Course map to be announced</p>
          </div>
          <div className="event-journey-list-wrap"><div className="event-mobile-route-line" aria-hidden="true"><motion.span style={{ scaleY: reduce ? 1 : scrollYProgress }} /></div><ol className="event-journey-stops">{STOPS.map(({ icon: Icon, label, title, body }, index) => <li key={label} className={`event-journey-stop ${reduce || active === index ? "is-active" : ""}`}>
            <span className="event-mobile-waypoint" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
            <motion.div initial={reduce ? false : { opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: .3 }} transition={{ duration: .55 }}>
              <span className="event-stop-icon"><Icon size={25} aria-hidden="true" /></span><p className="event-eyebrow">{label}</p><h3>{title}</h3><p>{body}</p>
              {index === 0 && <a href="#routes" className="event-text-link">Meet the categories <ArrowUpRight size={18} aria-hidden="true" /></a>}
              {index === 1 && <div className="event-journey-date">{formatEventDate(settings.event_date) || EVENT.date}<span>{settings.event_start_time || EVENT.startTime} · {settings.event_location || EVENT.location}</span></div>}
            </motion.div>
          </li>)}</ol></div>
        </div>
      </div>
    </section>
  );
}
