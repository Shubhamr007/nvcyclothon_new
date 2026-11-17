import "../features/cyclothon/eventPublic.css";
import { EventMomentum } from "../features/cyclothon/components/EventMomentum";
import { BicycleHero } from "../features/cyclothon/components/BicycleHero";
import { RideCards } from "../features/cyclothon/components/RideCards";
import { RiderBenefits } from "../features/cyclothon/components/RiderBenefits";
import {
  Editions,
  Gallery,
  PeopleAndSponsors,
  OrganizingMembers,
  WhySport,
} from "../features/cyclothon/components/EventStory";
import { ExperienceHighlights, Faq } from "../features/cyclothon/components/EventExperience";
import { EventUpdates } from "../features/cyclothon/components/EventUpdates";
import { CommunityWall } from "../features/cyclothon/components/CommunityWall";
import { RouteNavigator } from "../features/cyclothon/components/RouteNavigator";
import { Reveal } from "../components/Reveal";
import { SocialLinks } from "../components/SocialLinks";
import { useSiteSettings } from "../state/SiteSettingsContext";
import { resolveApiAssetUrl } from "../api/http";

import { useTheme } from "../state/ThemeContext";

import "../features/cyclothon/eventTypography.css";
import "../features/cyclothon/eventResponsive.css";

export function HomePage() {
  const { theme } = useTheme();
  const { settings } = useSiteSettings();
  const sections = settings.sections || {};
  return (
    <div className="participant-home" data-event-theme={theme}>
      <BicycleHero />
      <EventMomentum />
      {settings.feature_section?.enabled && <ManagedFeatureSection feature={settings.feature_section} />}
      {sections.routes !== false && <RideCards />}
      <RiderBenefits />
      {sections.gallery !== false && <Gallery />}
      {sections.experience !== false && <ExperienceHighlights />}
      {sections.routes !== false && <RouteNavigator />}
      {sections.updates !== false && <EventUpdates />}
      {sections.about !== false && <section id="about" className="event-canvas px-5 py-16 event-ink sm:px-8"><div className="mx-auto max-w-6xl"><h2 className="text-3xl font-bold tracking-tight">A ride rooted in Rewa</h2><p className="mt-5 max-w-2xl text-lg leading-8">NV Cyclothon brings riders together in Vindhya, with categories for different distances and age groups. Choose your challenge and make a morning of it with your cycling community.</p></div></section>}
      {sections.why_sport !== false && <WhySport />}
      {sections.faq !== false && <Faq />}
      {settings.registration_open !== false && <section className="event-highlight px-5 py-12 event-ink sm:px-8"><div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6"><div><h2 className="text-3xl font-bold tracking-tight">Found your ride?</h2><p className="mt-3 leading-7">Choose a category and review your entry before payment.</p></div><a href="/register" className="inline-flex min-h-12 items-center rounded-full event-contrast px-6 py-3 font-bold text-white">Start registration →</a></div></section>}
      {sections.contact !== false && (
      <section id="contact" className="event-contrast px-4 py-20 sm:px-6 sm:py-28 lg:px-8 text-white overflow-hidden">
        <div className="mx-auto max-w-[1400px]">
          <Reveal>
            <p className="text-xs font-black tracking-[.2em] event-accent uppercase">Point of contact</p>
            <h2 className="mt-4 text-4xl font-black leading-none tracking-[-.06em] uppercase md:text-5xl">
              Find us <span className="event-coral">here.</span>
            </h2>
          </Reveal>
          <div className="mt-10 grid gap-10 md:grid-cols-2">
            <Reveal delay={0.1}>
              <div className="space-y-4">
                <p className="text-lg leading-8 text-white/75">
                  Event team<br />
                  Rewa, Madhya Pradesh, India
                </p>
                <p className="text-sm text-white/60">
                  Questions about your entry? Email nvcyclothon@gmail.com or call +91 88395 03099.
                </p>
                <div className="pt-4 border-t border-white/10">
                  <p className="text-xs font-black uppercase tracking-[.18em] event-accent mb-3">
                    Follow & Connect
                  </p>
                  <SocialLinks variant="buttons" />
                </div>
              </div>
            </Reveal>
            <div className="self-start rounded-2xl border border-white/20 p-6"><h3 className="text-xl font-bold">Need help choosing a category?</h3><p className="mt-3 leading-7 text-white/75">The event team can help with eligibility, registration and participation questions.</p><a href="mailto:nvcyclothon@gmail.com" className="mt-5 inline-block rounded py-2 font-semibold event-accent underline underline-offset-4">Email the organizers →</a></div>
          </div>
        </div>
      </section>
      )}
      {sections.editions !== false && <Editions />}
      {sections.members !== false && <OrganizingMembers />}
      {sections.sponsors !== false && <PeopleAndSponsors />}
      {sections.community !== false && <CommunityWall />}
    </div>
  );
}

function ManagedFeatureSection({ feature }) {
  return (
    <section className="event-feature px-4 py-16 sm:px-6 sm:py-20 lg:px-8 text-white overflow-hidden">
      <div className="mx-auto grid max-w-[1400px] gap-8 md:grid-cols-[1fr_.9fr] md:items-center">
        <Reveal>
          {feature.eyebrow && <p className="text-xs font-black tracking-[.22em] event-ink uppercase">{feature.eyebrow}</p>}
          {feature.title && <h2 className="mt-4 text-4xl font-black leading-none tracking-[-.05em] uppercase md:text-6xl">{feature.title}</h2>}
          {feature.body && <p className="mt-6 max-w-2xl text-base leading-7 text-white/85">{feature.body}</p>}
        </Reveal>
        {feature.image_url && (
          <Reveal delay={0.1}>
            <img
              src={resolveApiAssetUrl(feature.image_url)}
              alt={feature.title || "Featured update"}
              className="aspect-[4/3] w-full rounded-2xl object-cover shadow-[4px_4px_0_#071313] sm:shadow-[8px_8px_0_#071313]"
              loading="lazy"
            />
          </Reveal>
        )}
      </div>
    </section>
  );
}
