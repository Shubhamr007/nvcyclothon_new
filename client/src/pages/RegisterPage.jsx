import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, CalendarDays, MapPin, ShieldCheck, Check } from "lucide-react";
import { initialRideCategory } from "../features/cyclothon/registrationSteps";
import { RegistrationForm } from "../features/cyclothon/components/RegistrationForm";
import { EventMomentum } from "../features/cyclothon/components/EventMomentum";
import { EVENT } from "../features/cyclothon/constants";
import { rideAgeLabel } from "../features/cyclothon/rideOptions";
import { formatEventDate, useSiteSettings, getMergedRideOptions } from "../state/SiteSettingsContext";
import { useTheme } from "../state/ThemeContext";
import "../features/cyclothon/registration.css";

import "../features/cyclothon/eventTypography.css";

export function RegisterPage() {
  const { settings } = useSiteSettings();
  const { theme } = useTheme();
  const reduce = useReducedMotion();
  const initialRoute = initialRideCategory(window.location.search);
  const [category, setCategory] = useState(initialRoute);
  const rides = getMergedRideOptions(settings.race_categories, settings.early_bird_enabled, settings.registration_availability);
  const selected = rides.find((ride) => ride.distance === category);
  return (
    <div className="participant-registration registration-page" data-registration-theme={theme}>
      <div className="registration-layout">
        <motion.aside className="registration-story" initial={reduce ? false : { opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .5 }}>
          <a href="/#routes" className="registration-back"><ArrowLeft size={17} aria-hidden="true" /> Back to the rides</a>
          <p className="registration-kicker">{EVENT.name} · {settings.edition_label || EVENT.editionLabel}</p>
          <h1>Your next<br /><em>great story.</em><br /><span>Starts here.</span></h1>
          <p className="registration-intro">A morning on two wheels. A challenge to remember. Choose <strong>your ride</strong> and make the start line yours.</p>
          <a href="#register" className="registration-start">Start your entry →</a>
          <div className="registration-event-facts"><p><CalendarDays size={18} aria-hidden="true" /><span><strong>{formatEventDate(settings.event_date) || EVENT.date}</strong><small>{settings.event_start_time || EVENT.startTime}</small></span></p><p><MapPin size={18} aria-hidden="true" /><span>{settings.event_location || EVENT.location}</span></p></div>
          <EventMomentum compact />
          <div className="registration-ticket" aria-live="polite">
            <p className="registration-kicker">Your ride preview</p><h2>{selected ? selected.title : "Find your kind of ride."}</h2>
            {selected ? <><div className="registration-ticket-facts"><strong>{selected.length}</strong><span>{rideAgeLabel(selected)}</span></div><p className="registration-ticket-price">{selected.fee}</p><ul>{selected.kit.slice(0,4).map((item) => <li key={item}><Check size={15} aria-hidden="true" />{item}</li>)}</ul><p className="registration-ticket-note">Your final fee and available place are checked before payment.</p></> : <p className="registration-ticket-note">60 km Road Challenge · 30 km MTB Challenge · 10 km Green Ride · Kid-o-thon</p>}
          </div>
        </motion.aside>
        <section id="register" aria-labelledby="registration-heading" className="registration-form-panel">
          <div className="registration-form-intro"><span>01 Choose · 02 Your details · 03 Review</span><p>A few details.<br /><strong>One unforgettable morning.</strong></p></div>
          <RegistrationForm initialRoute={initialRoute} onCategoryChange={setCategory} />
          <div className="registration-payment-note"><ShieldCheck size={22} aria-hidden="true" /><p><strong>Review first. Pay securely.</strong><br />Cashfree processes your payment. Your entry is confirmed after verification.</p></div>
          <p className="registration-guardian-note">Registering a rider under 18? Have their <strong>parent or lawful guardian’s contact details</strong> ready. They must accompany the rider at the event.</p>
        </section>
      </div>
    </div>
  );
}
