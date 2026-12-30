import { motion, useReducedMotion } from "framer-motion";
import { ArrowDown, ArrowUpRight, CalendarDays, MapPin, Trophy } from "lucide-react";
import { AssociationMarks } from "../../../components/AssociationMarks";
import { HeroRouteTrack } from "./HeroRouteTrack";
import { EVENT } from "../constants";
import { eventCountdown } from "../eventUrgency";
import { rideAgeLabel } from "../rideOptions";
import artwork from "../../../assets/nv-cyclothon-hero.webp";
import { formatEventDate, getMergedRideOptions, useSiteSettings } from "../../../state/SiteSettingsContext";
import { resolveApiAssetUrl } from "../../../api/http";
import "../heroStage.css";

export function BicycleHero() {
  const { settings, loading } = useSiteSettings();
  const reduce = useReducedMotion();
  const managedImage = settings.hero_images?.[0];
  const rides = getMergedRideOptions(settings.race_categories, settings.early_bird_enabled, settings.registration_availability);
  const countdown = loading ? null : eventCountdown(settings);
  const past = !loading && !countdown && Date.parse(`${settings.event_date}T23:59:59+05:30`) < Date.now();
  const open = !loading && !past && settings.registration_open !== false;
  const prize = settings.prize_pool;
  const prizeTotal = prize?.enabled ? prize.total || prize.prizes?.[0]?.amount : null;
  const date = loading ? "…" : formatEventDate(settings.event_date) || EVENT.date;

  let status = "Checking registration…";
  if (past) status = `${date} has passed. Dates for the next edition are yet to be announced.`;
  else if (!loading) {
    const days = countdown ? (countdown.days > 0 ? `${countdown.days} days to go. ` : "Race day is almost here. ") : "";
    status = `${days}${open ? "Registration is open." : "Registration is currently closed."}`;
  }

  const rise = (delay) => ({
    initial: reduce ? false : { opacity: 0, y: 18 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: .6, delay: reduce ? 0 : delay, ease: [.22, 1, .36, 1] },
  });

  return (
    <section data-event-designed className="nvh">
      <div className="nvh-stage">
        <img className="nvh-photo" src={managedImage ? resolveApiAssetUrl(managedImage) : artwork} alt={managedImage ? "NV Cyclothon featured image" : "Promotional artwork of a group cycle ride"} fetchpriority="high" width="1823" height="863" />
        <motion.div className="nvh-copy event-container" {...rise(0)}>
          <p className="nvh-kicker">{EVENT.name} {settings.edition_label || EVENT.editionLabel}</p>
          <h1><span>Rewa.</span> <span>Ready.</span> <em>Ride.</em></h1>
          <p className="nvh-intro">One morning on the roads of Vindhya. Four ways to ride it.</p>
          <ul className="nvh-facts">
            <li><CalendarDays size={18} aria-hidden="true" />{date}{!loading && `, ${settings.event_start_time || EVENT.startTime}`}</li>
            <li><MapPin size={18} aria-hidden="true" />{settings.event_location || EVENT.location}</li>
            {!loading && prizeTotal && <li><Trophy size={18} aria-hidden="true" />{prize.total ? `${prize.total} cash prizes` : `Winner gets ${prizeTotal}`}, {prize.eyebrow}</li>}
          </ul>
          <p className="nvh-status" role="status">{status}</p>
          <div className="nvh-actions">
            <a className="nvh-primary" href={open ? "/register" : "#routes"}>{open ? "Register for a ride" : "See the ride categories"}<ArrowUpRight size={20} aria-hidden="true" /></a>
            <a className="nvh-secondary" href="#event-day">Explore the experience<ArrowDown size={17} aria-hidden="true" /></a>
          </div>
          <AssociationMarks compact className="mt-5" />
          <p className="nvh-credit">{managedImage ? "Featured by the NV Cyclothon team" : "Promotional artwork"}</p>
        </motion.div>
      </div>
      {settings.sections?.routes !== false && (
        <motion.ul className="nvh-board event-container" aria-label="Choose your distance" {...rise(.15)}>
          {rides.map((ride) => {
            const canEnter = open && ride.registrationOpen !== false && !ride.isFull;
            const [value, unit] = ride.length.split(" ");
            return (
              <li key={ride.distance}>
                <a href={canEnter ? `/register?route=${encodeURIComponent(ride.distance)}#register` : "#routes"}>
                  <span className="nvh-distance">{value === "KIDS" ? "Kids" : value}{unit && <small>km</small>}</span>
                  <span className="nvh-title">{ride.title}<ArrowUpRight size={18} aria-hidden="true" /></span>
                  <span className="nvh-meta">{loading ? "Loading details…" : rideAgeLabel(ride)}</span>
                  <span className="nvh-meta">{loading ? "\u00a0" : canEnter ? ride.fee : ride.isFull && open ? "Category full" : "Entries closed"}</span>
                </a>
              </li>
            );
          })}
        </motion.ul>
      )}
      <HeroRouteTrack />
    </section>
  );
}
