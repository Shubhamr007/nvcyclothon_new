import { AssociationMarks } from "../../../components/AssociationMarks";
import { EDITIONS } from "../constants";
import { Reveal } from "../../../components/Reveal";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight } from "lucide-react";
import "../memberProfiles.css";
import { request, resolveApiAssetUrl } from "../../../api/http";
import { isPublishedEventPhoto } from "../publicEventContent";

export function Editions() {
  return <section id="editions" className="event-canvas px-5 py-12 event-ink sm:px-8"><div className="mx-auto max-w-6xl"><h2 className="text-3xl font-bold tracking-tight">NV Cyclothon through the years</h2><ol className="mt-6 grid gap-4 sm:grid-cols-3">{EDITIONS.map((edition) => <li key={edition.number} className="border-l-2 border-[#9f3126] pl-4"><span className="text-2xl font-bold">{edition.year}</span><p className="mt-2 text-sm">Edition {edition.number}</p></li>)}</ol></div></section>;
}

export function Gallery() {
  const [items, setItems] = useState([]);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const dialog = useRef(null);
  useEffect(() => {
    let cancelled = false;
    request("/content/gallery").then((data) => {
      if (!cancelled) setItems(Array.isArray(data) ? data.filter(isPublishedEventPhoto) : []);
    }).catch(() => { if (!cancelled) setFailed(true); }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (selected && !dialog.current.open) dialog.current.showModal();
  }, [selected]);
  return <section id="gallery" aria-labelledby="gallery-heading" className="event-canvas px-5 py-16 event-ink sm:px-8"><div className="mx-auto max-w-6xl">
    <h2 id="gallery-heading" className="text-4xl font-bold tracking-tight">From the event album</h2>
    <p className="mt-4 max-w-2xl leading-7 event-muted">Photos published by the NV Cyclothon team.</p>
    {!items.length && <p role="status" className="mt-6 rounded-xl border event-border p-5 text-sm leading-6">{loading ? "Loading the event album…" : failed ? "The album could not be loaded. Please try again later." : "The event team has not published event photos here yet. Check back for the album."}</p>}
    <div className="mt-7 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{items.map((item) => <figure key={item.id} className="min-w-0"><button type="button" onClick={() => setSelected(item)} className="block w-full overflow-hidden rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#071313]" aria-label={`Enlarge ${item.title || "event photo"}`}><img src={resolveApiAssetUrl(item.image_url)} alt={item.title || "NV Cyclothon event photo"} loading="lazy" className="aspect-[4/3] w-full object-cover" /></button><figcaption className="mt-3 text-sm leading-6">{item.caption || item.title}</figcaption></figure>)}</div>
    <dialog ref={dialog} onClose={() => setSelected(null)} aria-labelledby="event-photo-title" className="m-auto max-h-[90dvh] w-[min(92vw,1000px)] overflow-auto rounded-xl event-canvas p-4 event-ink backdrop:bg-black/80">
      <div className="mb-4 flex items-center justify-between gap-4"><h3 id="event-photo-title" className="font-bold">{selected?.title || "Event photo"}</h3><button type="button" autoFocus onClick={() => dialog.current.close()} className="rounded-full border event-border px-4 py-2">Close</button></div>
      {selected && <img src={resolveApiAssetUrl(selected.image_url)} alt={selected.title || "NV Cyclothon event photo"} className="max-h-[65dvh] w-full object-contain" />}<p className="mt-3 text-sm leading-6">{selected?.caption}</p>
    </dialog>
  </div></section>;
}

export function WhySport() {
  return <section className="event-canvas px-5 py-12 event-ink sm:px-8"><div className="mx-auto max-w-6xl"><h2 className="text-3xl font-bold tracking-tight">Why we ride</h2><p className="mt-4 max-w-2xl leading-7">For fitness, safer roads and a greener Vindhya. NV Cyclothon welcomes a community that wants to make cycling part of everyday life.</p></div></section>;
}

export function OrganizingMembers() {
  const [members, setMembers] = useState([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const tabs = useRef([]);
  const tabRail = useRef(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    let cancelled = false;
    request("/content/organizing-members")
      .then((data) => { if (!cancelled) setMembers(Array.isArray(data) ? data : []); })
      .catch(() => { if (!cancelled) setMembers([]); });
    return () => { cancelled = true; };
  }, []);
  if (!members.length) return null;
  const activeIndex = selectedIndex < members.length ? selectedIndex : 0;
  const member = members[activeIndex];
  const initials = (name) => String(name || "NV").split(" ").map((part) => part[0]).slice(0, 2).join("");
  function choose(index, focus = false) {
    const next = (index + members.length) % members.length;
    setSelectedIndex(next);
    if (focus) tabs.current[next]?.focus({ preventScroll: true });
    const button = tabs.current[next];
    if (button && tabRail.current) tabRail.current.scrollTo({ left: button.offsetLeft - (tabRail.current.clientWidth - button.offsetWidth) / 2, behavior: reduce ? "auto" : "smooth" });
  }
  function onTabKey(event, index) {
    const next = event.key === "ArrowRight" ? index + 1 : event.key === "ArrowLeft" ? index - 1 : event.key === "Home" ? 0 : event.key === "End" ? members.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    choose(next, true);
  }
  return (
    <section id="members" className="event-members event-canvas" aria-labelledby="members-heading">
      <div className="event-container">
        <header className="event-section-heading"><p className="event-eyebrow"><span /> The people behind the ride</p><h2 id="members-heading">Local roots.<br /><em>Shared ambition.</em></h2><p>Meet the people bringing NV Cyclothon to life. Select a team member to read their story.</p></header>
        <motion.div layout={!reduce} transition={{ layout: { duration: .4 } }} className="member-feature-shell">
          <div className="member-feature-topline"><span>THE NV PEOPLE</span><div><span className="member-feature-count">{String(activeIndex + 1).padStart(2, "0")} / {String(members.length).padStart(2, "0")}</span>{members.length > 1 && <><button type="button" onClick={() => choose(activeIndex - 1)} aria-label="Previous team member"><ArrowLeft size={19} /></button><button type="button" onClick={() => choose(activeIndex + 1)} aria-label="Next team member"><ArrowRight size={19} /></button></>}</div></div>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={member.id} id="member-profile-panel" role="tabpanel" aria-labelledby={`member-tab-${member.id}`} tabIndex={0} className="member-feature" initial={reduce ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: reduce ? 0 : -10 }} transition={{ duration: reduce ? 0 : .3 }}>
              <div className="member-feature-portrait">{member.image_url ? <motion.img src={resolveApiAssetUrl(member.image_url)} alt={`Portrait of ${member.name}`} initial={reduce ? false : { scale: 1.06 }} animate={{ scale: 1 }} transition={{ duration: .8, ease: [.22, 1, .36, 1] }} /> : <div className="member-feature-initials" aria-label={`Portrait unavailable for ${member.name}`}>{initials(member.name)}</div>}<span className="member-portrait-mark" aria-hidden="true">NV / REWA</span></div>
              <div className="member-feature-story"><p className="event-eyebrow">{member.role}</p><h3>{member.name}</h3><div className="member-story-rule" aria-hidden="true" /><p className="member-feature-message">{member.message || "Part of the team bringing NV Cyclothon to life."}</p><p className="member-feature-signoff">NV Cyclothon · Rewa, Madhya Pradesh</p></div>
            </motion.div>
          </AnimatePresence>
          <div ref={tabRail} className="member-profile-tabs" role="tablist" aria-label="Organizing team">{members.map((item, index) => <button key={item.id} ref={(element) => { tabs.current[index] = element; }} id={`member-tab-${item.id}`} role="tab" type="button" aria-selected={activeIndex === index} aria-controls="member-profile-panel" tabIndex={activeIndex === index ? 0 : -1} onClick={() => choose(index)} onKeyDown={(event) => onTabKey(event, index)} className="member-profile-tab">{item.image_url ? <img src={resolveApiAssetUrl(item.image_url)} alt="" loading="lazy" /> : <span className="member-tab-initials" aria-hidden="true">{initials(item.name)}</span>}<span><strong>{item.name}</strong><small>{item.role}</small></span></button>)}</div>
        </motion.div>
      </div>
    </section>
  );
}

export function PeopleAndSponsors() {
  return (
    <section aria-labelledby="people-heading" className="event-contrast px-5 py-12 text-white sm:px-8">
      <div className="mx-auto grid max-w-6xl gap-8 md:grid-cols-2">
        <div>
          <h2 id="people-heading" className="text-2xl font-bold">Our associations</h2>
          <AssociationMarks className="mt-6" />
          <p className="mt-5 max-w-lg leading-7 text-white/80">NV Cyclothon is organized in association with the Rewa District Cycling Association (RDCA) and Madhya Pradesh Cycling Association (MPCA).</p>
        </div>
        <div><h3 className="text-2xl font-bold">Be part of the event</h3><p className="mt-4 leading-7 text-white/80">Explore partnership and vendor opportunities with the event team.</p><div className="mt-5 flex flex-wrap gap-5"><a href="/partners" className="rounded py-3 font-semibold event-accent underline underline-offset-4">Partnership enquiries →</a><a href="/vendors" className="rounded py-3 font-semibold event-accent underline underline-offset-4">Vendor enquiries →</a></div></div>
      </div>
    </section>
  );
}
