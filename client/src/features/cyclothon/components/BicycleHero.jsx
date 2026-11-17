import { motion, useReducedMotion } from "framer-motion";
import { ArrowUpRight, ArrowDown, MapPin, CalendarDays } from "lucide-react";
import { AssociationMarks } from "../../../components/AssociationMarks";
import { HeroRouteTrack } from "./HeroRouteTrack";
import { EVENT } from "../constants";
import artwork from "../../../assets/nv-cyclothon-hero.webp";
import { formatEventDate, useSiteSettings } from "../../../state/SiteSettingsContext";
import { resolveApiAssetUrl } from "../../../api/http";

export function BicycleHero() {
  const { settings } = useSiteSettings();
  const reduce = useReducedMotion();
  const managedImage = settings.hero_images?.[0];
  return (
    <section data-event-designed className="event-hero">
      <div className="event-hero-grid event-container">
        <motion.div className="event-hero-copy" initial={reduce ? false : { opacity: 0, y: 22 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .7 }}>
          <p className="event-eyebrow"><span /> {EVENT.name} · {settings.edition_label || EVENT.editionLabel}</p>
          <h1><span>Rewa.</span><span className="event-hero-ready">Ready.</span><em>Ride.</em></h1>
          <p className="event-hero-intro">One morning. Your kind of challenge. Find your rhythm on two wheels with the cycling community of Vindhya.</p>
          <dl className="event-hero-facts">
            <div><dt><CalendarDays size={17} aria-hidden="true" />The date</dt><dd>{formatEventDate(settings.event_date) || EVENT.date}<small>{settings.event_start_time || EVENT.startTime}</small></dd></div>
            <div><dt><MapPin size={17} aria-hidden="true" />The place</dt><dd>{settings.event_location || EVENT.location}</dd></div>
          </dl>
          <div className="event-hero-actions"><a href="#routes" className="event-primary-link">Find your ride <ArrowUpRight size={21} aria-hidden="true" /></a><a href="#event-day" className="event-text-link">Explore the experience <ArrowDown size={17} aria-hidden="true" /></a></div>
          <AssociationMarks compact className="mt-5" />
          <p className="event-hero-note">{settings.registration_open === false ? "Registration is currently closed. Explore the categories below." : "60 km · 30 km · 10 km · Kid-o-thon. Which one is yours?"}</p>
          <p className="event-hero-mobile-credit">{managedImage ? "Featured by the NV Cyclothon team" : "Promotional artwork · NV Cyclothon"}</p>
        </motion.div>
        <motion.figure className="event-hero-visual" initial={reduce ? false : { opacity: 0, scale: .97 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: .85, delay: reduce ? 0 : .1 }}>
          <div className="event-visual-frame"><img src={managedImage ? resolveApiAssetUrl(managedImage) : artwork} alt={managedImage ? "NV Cyclothon featured image" : "Promotional artwork of a group cycle ride"} fetchpriority="high" width="800" height="1000" /><div className="event-image-caption"><span>REWA / MADHYA PRADESH</span><strong>A city. A community.<br /><em>A reason to ride.</em></strong></div></div>
          <div className="event-edition-stamp"><span>NV</span><strong>{settings.edition_label || EVENT.editionLabel}</strong><span>Rewa, India</span></div>
          <figcaption>{managedImage ? "Featured by the NV Cyclothon team" : "Promotional artwork · NV Cyclothon"}</figcaption>
        </motion.figure>
      </div>
      <HeroRouteTrack />
    </section>
  );
}
