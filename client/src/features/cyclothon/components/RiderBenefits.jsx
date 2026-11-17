import { FaTrophy } from "react-icons/fa6";
import { useSiteSettings, getMergedRideOptions } from "../../../state/SiteSettingsContext";

export function RiderBenefits() {
  const { settings } = useSiteSettings();
  const prizePool = settings.prize_pool;
  const kit = settings.participant_kit;
  const rides = getMergedRideOptions(settings.race_categories, settings.early_bird_enabled, settings.registration_availability);
  const showPrizes = prizePool?.enabled && (prizePool.total || prizePool.body || prizePool.prizes?.length);
  const showKit = kit?.enabled && (kit.body || kit.items?.length || kit.note);

  if (!showPrizes && !showKit) return null;

  return (
    <section aria-labelledby="rider-benefits-heading" className="event-canvas px-4 py-16 event-ink sm:px-6 sm:py-20 lg:px-8">
      <div className="mx-auto max-w-[1400px]">
        <h2 id="rider-benefits-heading" className="sr-only">Rider benefits</h2>
        <div className={`grid gap-8 ${showPrizes && showKit ? "lg:grid-cols-[1.35fr_.65fr] lg:items-stretch" : "max-w-4xl"}`}>
          {showPrizes && <PrizePool prizePool={prizePool} />}
          {showKit && <ParticipantKit kit={kit} rides={rides} />}
        </div>
      </div>
    </section>
  );
}

function PrizePool({ prizePool }) {
  const podium = prizePool.prizes?.slice(0, 3) || [];

  return (
    <article className="prize-showcase relative isolate overflow-hidden rounded-[2rem] event-contrast p-6 text-white sm:p-9 lg:p-11" aria-label={`${prizePool.title}, total ${prizePool.total}`}>

      <div className="relative z-10 grid gap-7 lg:items-center">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-[#d9ff38]/40 bg-white/[.04] px-3 py-2 text-[10px] font-black tracking-[.18em] event-accent uppercase">
            <FaTrophy aria-hidden="true" /> {prizePool.eyebrow || "Ride for the podium"}
          </div>
          <p className="mt-6 text-xs font-black tracking-[.2em] text-white/60 uppercase">The finish line is worth it</p>
          <h3 className="mt-2 text-4xl font-black leading-[.92] tracking-[-.07em] sm:text-5xl lg:text-6xl">{prizePool.title}</h3>
          {prizePool.body && <p className="mt-4 max-w-lg text-sm leading-6 text-white/75">{prizePool.body}</p>}
          <div className="mt-6 flex flex-wrap items-end gap-x-3 gap-y-1">
            <span className="text-[10px] font-black tracking-[.18em] text-white/55 uppercase">Total podium prize</span>
            <span className="prize-showcase__total text-4xl font-black leading-none tracking-[-.06em] event-accent sm:text-5xl">{prizePool.total}</span>
          </div>
        </div>

      </div>

      {podium.length > 0 && (
        <dl className={`relative z-10 mt-8 grid gap-3 ${podium.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
          {podium.map((prize, index) => (
            <div key={`${prize.label}-${index}`} className={`prize-place prize-place--${index + 1}`}>
              <dt className="flex items-center gap-2 text-xs font-black uppercase tracking-[.08em]">
                <span className="prize-place__medal" aria-hidden="true">{index + 1}</span>
                {prize.label}
              </dt>
              <dd className="mt-3 text-3xl font-black tracking-[-.06em] event-accent">{prize.amount}</dd>
              {prize.detail && <p className="mt-1 text-[11px] text-white/55">{prize.detail}</p>}
            </div>
          ))}
        </dl>
      )}
      {prizePool.terms && <p className="relative z-10 mt-5 text-xs leading-5 text-white/60">{prizePool.terms}</p>}
      <a href="/register?route=60%20Km%20Road%20Challenge" className="relative z-10 mt-7 inline-flex min-h-12 items-center justify-center rounded-full event-highlight px-6 py-3 text-sm font-black event-ink transition hover:-translate-y-1 hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#d9ff38]">
        Take on the 60 km challenge <span className="ml-2" aria-hidden="true">→</span>
      </a>
    </article>
  );
}

function ParticipantKit({ kit, rides }) {
  const legacyNote = kit.note === "Included with every registered category.";
  const legacyBody = kit.body === "Every registered participant receives these essentials on race day.";
  return (
    <article className="rounded-2xl border event-border event-panel p-6 sm:p-8">
      <p className="text-sm font-semibold event-accent">Included with your category</p>
      <h3 className="mt-3 text-3xl font-bold tracking-tight">{kit.title || "Your ride-day kit"}</h3>
      <p className="mt-4 text-sm leading-7 event-muted">{legacyBody || !kit.body ? "Each ride has its own kit. Jerseys are included with the Road and MTB challenges." : kit.body}</p>
      <dl className="mt-6 space-y-4">
        {rides.map((ride) => <div key={ride.distance} className="border-t event-border pt-4"><dt className="font-bold">{ride.title}</dt><dd className="mt-2 text-sm leading-6 event-muted">{ride.kit.join(" · ")}</dd></div>)}
      </dl>
      {kit.note && !legacyNote && <p className="mt-6 border-t event-border pt-4 text-sm leading-6">{kit.note}</p>}
    </article>
  );
}
