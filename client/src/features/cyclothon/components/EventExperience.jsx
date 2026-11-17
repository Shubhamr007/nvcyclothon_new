import { rideAgeLabel } from "../rideOptions";
import { useEffect, useState } from "react";
import { useSiteSettings, getMergedRideOptions } from "../../../state/SiteSettingsContext";
import { getCommunityPosts, resolveApiAssetUrl } from "../../../api/http";

export function ExperienceHighlights() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    let cancelled = false;
    getCommunityPosts().then((data) => {
      if (!cancelled) setItems(data?.enabled !== false && Array.isArray(data?.items) ? data.items.filter((item) => item.message && item.name).slice(0, 6) : []);
    }).catch(() => { if (!cancelled) setItems([]); });
    return () => { cancelled = true; };
  }, []);
  if (!items.length) return null;
  return (
    <section id="stories" className="event-highlight px-5 py-16 event-ink sm:px-8">
      <div className="mx-auto max-w-6xl">
        <h2 className="text-4xl font-bold tracking-tight">From the cycling community</h2>
        <div className="mt-8 grid gap-5 md:grid-cols-3">
          {items.map((item) => <figure key={item.id} className="rounded-2xl event-panel p-6">
            {item.image_url && <img src={resolveApiAssetUrl(item.image_url)} alt={`Shared by ${item.name}`} loading="lazy" className="mb-5 aspect-video w-full rounded-xl object-cover" />}
            <blockquote className="leading-7">“{item.message}”</blockquote><figcaption className="mt-5 font-semibold">{item.name}</figcaption>
          </figure>)}
        </div>
      </div>
    </section>
  );
}

export function SocialProofAndExperience() { return <><ExperienceHighlights /><Faq /></>; }

export function Faq() {
  const { settings } = useSiteSettings();
  const rides = getMergedRideOptions(settings.race_categories, settings.early_bird_enabled, settings.registration_availability);
  const questions = [
    [
      "Can children ride?",
      `Eligibility depends on the category: ${rides.map((ride) => `${ride.title}: ${rideAgeLabel(ride)}`).join("; ")}. Participants under 18 must be accompanied by a parent or lawful guardian.`,
    ],
    [
      "Is this a bicycle-only event?",
      "Yes. NV Cyclothon is exclusively for pedal bicycles; no motorised vehicles are part of the ride.",
    ],
    ["Where can I find the course map and reporting instructions?", "The organizers will publish detailed course maps, the exact start point and reporting instructions in event updates. Check these before travelling."],
    ["Can I review my details before paying?", "Yes. Choose your ride, enter your details, then review your entry and the required policies before continuing to Cashfree payment."],
    [
      "What does registration include?",
      `Each category has its own kit. ${rides.map((ride) => `${ride.title}: ${ride.kit.join(", ")}`).join(". ")}.`,
    ],
  ];
  return (
    <section id="faq" className="event-canvas px-4 py-20 sm:px-6 sm:py-28 lg:px-8 event-ink">
      <div className="mx-auto grid max-w-[1400px] gap-10 md:grid-cols-[.7fr_1.3fr]">
        <h2 className="text-5xl font-black leading-[.86] tracking-[-.08em] uppercase md:text-7xl">
          Good
          <br />
          to know.
        </h2>
        <div>
          {questions.map(([question, answer]) => (
            <details
              key={question}
              className="border-b event-border py-5"
            >
              <summary className="cursor-pointer rounded pr-6 text-lg font-bold">
                {question}
                <span className="float-right event-coral">+</span>
              </summary>
              <p className="mt-3 max-w-xl text-sm leading-6 event-muted">
                {answer}
              </p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
