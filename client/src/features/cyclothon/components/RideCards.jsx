import { motion, useReducedMotion } from "framer-motion";
import { ArrowUpRight, Plus, Check, Bike } from "lucide-react";
import { rideAgeLabel } from "../rideOptions";
import { useSiteSettings, getMergedRideOptions } from "../../../state/SiteSettingsContext";

const CATEGORY_STYLE = ["blue", "coral", "green", "violet"];
const CATEGORY_LABEL = ["Go the distance", "Find your adventure", "Ride for your city", "Small wheels. Big smiles."];

export function RideCards() {
  const { settings } = useSiteSettings();
  const reduce = useReducedMotion();
  const rides = getMergedRideOptions(settings.race_categories, settings.early_bird_enabled, settings.registration_availability);
  return (
    <section id="routes" data-event-designed className="event-rides event-canvas">
      <div className="event-container">
        <header className="event-section-heading">
          <p className="event-eyebrow"><span /> Four ways to be part of it</p>
          <h2>Find your pace.<br /><em>Make it your ride.</em></h2>
          <p>Long-distance ambition or a first finish line. Compare the age requirements, entry fee and kit, then choose your place on the start line.</p>
        </header>
        <div className="event-ride-grid">
          {rides.map((ride, index) => {
            const closed = settings.registration_open === false || ride.registrationOpen === false || ride.isFull;
            const limited = !closed && ride.hasLiveAvailability && ride.capacity > 0 && ride.available_slots > 0 && ride.available_slots <= Math.ceil(ride.capacity * .2);
            return (
              <motion.article key={ride.distance} className={`event-ride-card event-category-${CATEGORY_STYLE[index]}`}
                initial={reduce ? false : { opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: .1 }} transition={{ duration: .5, delay: index % 2 * .08 }}>
                <div className="event-card-top"><p>{CATEGORY_LABEL[index]}</p><Bike size={23} aria-hidden="true" /></div>
                <div className="event-distance" aria-hidden="true">{ride.length.replace(" KM", "")}<span>{ride.distance === "Kid-o-thon" ? "" : "km"}</span></div>
                <div className="event-card-title"><h3>{ride.title}</h3><span className="event-age">{rideAgeLabel(ride)}</span></div>
                <p className="event-card-description">{ride.description}</p>
                <div className="event-card-price"><strong>{ride.fee}</strong><span>/ rider</span></div>
                <p className="event-card-pricing">{ride.pricing}</p>
                <p className={`event-availability ${limited ? "is-limited" : ""}`}>
                  <span aria-hidden="true" />{closed ? (ride.isFull ? "Category full" : "Registration closed") : ride.hasLiveAvailability ? `${ride.available_slots} places currently available${limited ? " · Limited availability" : ""}` : "Availability checked at registration"}
                </p>
                <details className="event-card-details">
                  <summary><span>Explore your rider kit</span><Plus size={19} aria-hidden="true" /></summary>
                  <div className="event-card-detail-content">
                    <ul>{ride.kit.map((item) => <li key={item}><Check size={16} aria-hidden="true" />{item}</li>)}</ul>
                    <p>Course details and reporting instructions will be published by the organizers. Participants under 18 need a parent or lawful guardian.</p>
                  </div>
                </details>
                {closed ? <p className="event-card-closed">{ride.isFull ? "This category is full" : "Registration is closed"}</p> : <a href={`/register?route=${encodeURIComponent(ride.distance)}#register`} className="event-card-cta">Choose {ride.title}<ArrowUpRight size={21} aria-hidden="true" /></a>}
              </motion.article>
            );
          })}
        </div>
        <p className="event-fine-print">Published fees and places can change. Your final fee and eligibility are verified before payment.</p>
      </div>
    </section>
  );
}
