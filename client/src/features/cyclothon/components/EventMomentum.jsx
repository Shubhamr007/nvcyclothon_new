import { useEffect, useState } from "react";
import { ArrowUpRight, Timer, Ticket } from "lucide-react";
import { useSiteSettings } from "../../../state/SiteSettingsContext";
import { eventCountdown, registrationMomentum } from "../eventUrgency";
import "../eventMomentum.css";

export function EventMomentum({ compact = false }) {
  const { settings } = useSiteSettings();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => { if (!document.hidden) setNow(Date.now()); }, 1000);
    const onVisible = () => { if (!document.hidden) setNow(Date.now()); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, []);
  const countdown = eventCountdown(settings, now);
  const momentum = registrationMomentum(settings);
  return (
    <aside className={`event-momentum ${compact ? "is-compact" : ""}`} aria-label="Event countdown and registration availability">
      <div className="momentum-heading"><p><Timer size={17} aria-hidden="true" />The start line is calling</p><h2>{momentum.closed ? "Keep the date." : "Be there."} <em>{momentum.closed ? "Follow the ride." : "Be part of it."}</em></h2></div>
      {countdown && <div className="momentum-countdown" role="timer" aria-label={`${countdown.days} days, ${countdown.hours} hours, ${countdown.minutes} minutes until ${countdown.hasStartTime ? "event start" : "event day"}`}>
        {[['days', countdown.days], ['hours', countdown.hours], ['mins', countdown.minutes], ['secs', countdown.seconds]].map(([label, value]) => <div key={label}><strong>{String(value).padStart(2, "0")}</strong><span>{label}</span></div>)}
      </div>}
      <div className="momentum-status"><Ticket size={19} aria-hidden="true" /><div><strong>{momentum.closed ? "Registration currently closed" : momentum.available != null ? `${momentum.available} places left · ${momentum.capacity} total` : "Choose your category. Make the date yours."}</strong><p>{momentum.earlyBird ? momentum.earlyBirdRemaining > 0 ? `${momentum.earlyBirdRemaining} early-bird entries remain at the current pricing tier.` : "Early-bird pricing is currently available on eligible rides." : "Your place is confirmed after successful payment verification."}</p></div></div>
      {momentum.reservedPercent != null && <><div className="momentum-capacity" role="progressbar" aria-label="Event capacity reserved, including active payment reservations" aria-valuenow={momentum.reservedPercent} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${momentum.reservedPercent}%` }} /></div><p className="momentum-note">{momentum.reservedPercent}% of places reserved, including active payment reservations. Availability can change.</p></>}
      {!compact && !momentum.closed && <a href="#routes" className="momentum-link">Find your place on the start line <ArrowUpRight size={19} aria-hidden="true" /></a>}
    </aside>
  );
}
