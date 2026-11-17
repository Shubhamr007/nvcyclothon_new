import { shouldRefreshOnReturn } from '../api/refreshPolicy';
import { createContext, useContext, useEffect, useState, useRef, useCallback } from "react";
import { getRegistrationAvailability, getSiteSettings } from "../api/http";

export const DEFAULT_SECTIONS = {
  experience: true,
  editions: true,
  about: true,
  members: true,
  routes: true,
  updates: true,
  gallery: true,
  why_sport: true,
  faq: true,
  contact: true,
  sponsors: true,
  community: true,
};


export const DEFAULT_RACE_CATEGORIES = {
  "60 Km Road Challenge": {
    capacity: 100,
    min_age: 18,
    max_age: null,
    early_bird: 89_900,
    regular: 109_900,
    last_week: 129_900,
  },
  "30 Km MTB Challenge": {
    capacity: 150,
    min_age: 16,
    max_age: null,
    early_bird: 79_900,
    regular: 99_900,
    last_week: 119_900,
  },
  "10 Km Green Ride": {
    capacity: 200,
    min_age: 10,
    max_age: null,
    early_bird: 39_900,
    regular: 49_900,
    last_week: 59_900,
  },
  "Kid-o-thon": {
    capacity: 50,
    min_age: 10,
    max_age: 13,
    early_bird: 29_900,
    regular: 29_900,
    last_week: 29_900,
  },
};

const DEFAULT_SETTINGS = {
  event_date: "2026-11-22",
  event_start_time: "5:30 AM",
  event_location: "Rewa, Madhya Pradesh",
  edition_label: "3rd Edition",
  registration_open: true,
  registration_tentative_date: "Upcoming Monday at 10:00 AM",
  partner_applications_open: true,
  vendor_applications_open: true,
  early_bird_limit: 50,
  early_bird_enabled: true,
  event_capacity: 500,
  race_categories: DEFAULT_RACE_CATEGORIES,
  hero_images: [],
  feature_section: { enabled: false, eyebrow: "", title: "", body: "", image_url: "" },
  prize_pool: {
    enabled: true,
    eyebrow: "60 Km Road Challenge",
    title: "Cash prizes",
    body: "One podium allocation for the top three finishers.",
    total: "₹37,000",
    prizes: [
      { label: "1st place", amount: "₹21,000", detail: "60 Km Road Challenge" },
      { label: "2nd place", amount: "₹10,000", detail: "60 Km Road Challenge" },
      { label: "3rd place", amount: "₹6,000", detail: "60 Km Road Challenge" },
    ],
    terms: "",
  },
  participant_kit: {
    enabled: true, eyebrow: "Included with your category", title: "Your ride-day kit.",
    body: "Each ride has its own kit. Check the inclusions for your selected category.",
    items: ["Category-specific rider kit", "See your selected category for inclusions"],
    note: "Jerseys are included with the 60 km Road and 30 km MTB challenges.",
  },
  sections: DEFAULT_SECTIONS,
  social_links: {
    instagram: "https://www.instagram.com/nvcyclothon", youtube: "https://www.youtube.com/@nvcyclothon",
    facebook: "https://www.facebook.com/nvcyclothon", linkedin: "https://www.linkedin.com/company/nvcyclothon",
  },
  updated_at: null,
};

const SiteSettingsContext = createContext({
  settings: DEFAULT_SETTINGS,
  loading: true,
  error: null,
  refreshSettings: () => Promise.resolve(),
});

export function SiteSettingsProvider({ children }) {
  const [state, setState] = useState({
    settings: DEFAULT_SETTINGS,
    loading: true,
    error: null,
  });

  const lastAttempt = useRef(0);
  const loadVersion = useRef(0);
  const loadSettings = useCallback(() => {
    lastAttempt.current = Date.now();
    const version = ++loadVersion.current;
    return Promise.all([
      getSiteSettings(),
      getRegistrationAvailability().catch(() => null),
    ])
      .then(([settings, registrationAvailability]) => {
        if (version !== loadVersion.current) return;
        setState({
          settings: { ...mergeWithDefaults(settings), registration_availability: registrationAvailability },
          loading: false,
          error: null,
        });
      })
      .catch((error) => {
        if (version !== loadVersion.current) return;
        setState((current) => ({ ...current, loading: false, error }));
      });
  }, []);

  useEffect(() => {
    loadSettings();
    const refreshOnReturn = () => {
      if (document.visibilityState === 'visible' && shouldRefreshOnReturn(lastAttempt.current)) void loadSettings();
    };

    const handleVisibility = () => {
      refreshOnReturn();
    };

    const handleStorage = (e) => {
      if (e.key === "nv_site_settings_updated") {
        loadSettings();
      }
    };

    const handleCustomUpdate = (e) => {
      if (e.detail) {
        loadSettings();
      } else {
        loadSettings();
      }
    };

    window.addEventListener("focus", refreshOnReturn);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("storage", handleStorage);
    window.addEventListener("nv:settings-updated", handleCustomUpdate);

    return () => {
      window.removeEventListener("focus", refreshOnReturn);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("nv:settings-updated", handleCustomUpdate);
    };
  }, [loadSettings]);

  return (
    <SiteSettingsContext.Provider value={{ ...state, refreshSettings: loadSettings }}>
      {children}
    </SiteSettingsContext.Provider>
  );
}

export function useSiteSettings() {
  return useContext(SiteSettingsContext);
}

function mergeWithDefaults(raw) {
  const rawSections = raw?.sections || {};
  const sections = {};
  for (const key of Object.keys(DEFAULT_SECTIONS)) {
    sections[key] = rawSections[key] !== undefined ? Boolean(rawSections[key]) : DEFAULT_SECTIONS[key];
  }
  return {
    event_date: raw?.event_date || DEFAULT_SETTINGS.event_date,
    event_start_time:
      raw?.event_start_time || DEFAULT_SETTINGS.event_start_time,
    event_location: raw?.event_location || DEFAULT_SETTINGS.event_location,
    edition_label: raw?.edition_label || DEFAULT_SETTINGS.edition_label,
    registration_open:
      typeof raw?.registration_open === "boolean"
        ? raw.registration_open
        : DEFAULT_SETTINGS.registration_open,
    registration_tentative_date:
      raw?.registration_tentative_date ||
      DEFAULT_SETTINGS.registration_tentative_date,
    partner_applications_open:
      typeof raw?.partner_applications_open === "boolean"
        ? raw.partner_applications_open
        : DEFAULT_SETTINGS.partner_applications_open,
    vendor_applications_open:
      typeof raw?.vendor_applications_open === "boolean"
        ? raw.vendor_applications_open
        : DEFAULT_SETTINGS.vendor_applications_open,
      hero_images: Array.isArray(raw?.hero_images) ? raw.hero_images : [],
      feature_section: { ...DEFAULT_SETTINGS.feature_section, ...(raw?.feature_section || {}) },
      prize_pool: { ...DEFAULT_SETTINGS.prize_pool, ...(raw?.prize_pool || {}) },
      participant_kit: { ...DEFAULT_SETTINGS.participant_kit, ...(raw?.participant_kit || {}) },
    early_bird_limit:
      typeof raw?.early_bird_limit === "number"
        ? raw.early_bird_limit
        : DEFAULT_SETTINGS.early_bird_limit,
    early_bird_enabled:
      typeof raw?.early_bird_enabled === "boolean"
        ? raw.early_bird_enabled
        : DEFAULT_SETTINGS.early_bird_enabled,
    event_capacity: Number.isInteger(raw?.event_capacity) && raw.event_capacity > 0
      ? raw.event_capacity
      : DEFAULT_SETTINGS.event_capacity,
    race_categories: Object.fromEntries(Object.entries({ ...DEFAULT_RACE_CATEGORIES, ...(raw?.race_categories || {}) }).map(([name, category]) => [
      name,
      { ...(DEFAULT_RACE_CATEGORIES[name] || {}), ...category },
    ])),
    sections,
    social_links: {
      ...DEFAULT_SETTINGS.social_links,
      ...(raw?.social_links || {}),
    },
    updated_at: raw?.updated_at || null,
  };
}

export { getMergedRideOptions } from "../features/cyclothon/rideOptions";

export function formatEventDate(isoDate) {
  if (!isoDate) return "";
  const [year, month, day] = String(isoDate).split("-").map(Number);
  if (!year || !month || !day) return isoDate;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
