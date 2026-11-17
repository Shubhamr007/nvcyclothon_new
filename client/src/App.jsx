import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { lazy, Suspense, useEffect, useState } from "react";
import { HashNavigation } from "./components/HashNavigation.jsx";
import { SiteFooter } from "./components/SiteFooter";
import { SiteHeader } from "./components/SiteHeader";
import { LoadingIndicator, LoadingScreen } from "./components/LoadingIndicator";
import { SiteSettingsProvider } from "./state/SiteSettingsContext";
import { useTheme } from "./state/ThemeContext";
import { apiUrl } from "./api/http";

import { ErrorBoundary } from "./components/ErrorBoundary";

const HomePage = lazy(() => import("./pages/HomePage").then((module) => ({ default: module.HomePage })));
const RegisterPage = lazy(() => import("./pages/RegisterPage").then((module) => ({ default: module.RegisterPage })));
const CheckinPage = lazy(() => import("./pages/CheckinPage").then((module) => ({ default: module.CheckinPage })));
const RegistrationDetailsPage = lazy(() => import("./pages/RegistrationDetailsPage").then((module) => ({ default: module.RegistrationDetailsPage })));
const PartnerPage = lazy(() => import('./pages/PartnerPage').then((module) => ({ default: module.PartnerPage })));
const VendorPage = lazy(() => import('./pages/VendorPage').then((module) => ({ default: module.VendorPage })));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage').then((module) => ({ default: module.NotFoundPage })));
const PageFallback = () => <LoadingScreen label="Gearing up for the ride…" />;

const SITE_URL = (
  import.meta.env.VITE_SITE_URL ||
  (typeof window !== "undefined" && window.location.origin && !window.location.origin.includes("localhost")
    ? window.location.origin
    : "https://nvcyclothon.com")
).replace(/\/$/, "");
const DEFAULT_IMAGE = `${SITE_URL}/og-preview.jpg`;
const metadata = {
  "/": {
    title: "NV Cyclothon 2026 | Cycling Event in Rewa, Madhya Pradesh",
    description: "Join NV Cyclothon 2026 in Rewa: 60 Km Road Challenge, 30 Km MTB Challenge, 10 Km Green Ride, and Kid-o-thon.",
  },
  "/register": {
    title: "Register for NV Cyclothon 2026 | Rewa Cycling Event",
    description: "Register for NV Cyclothon 2026 in Rewa and choose the cycling route that fits your ride.",
  },
  "/partners": {
    title: "Partner with NV Cyclothon 2026 | Rewa, Madhya Pradesh",
    description: "Explore sponsorship and partnership opportunities with NV Cyclothon 2026, Rewa's community cycling event.",
  },
  "/vendors": {
    title: "Become an Official Vendor | NV Cyclothon 2026",
    description: "Apply to showcase your products and services as an official vendor at NV Cyclothon 2026 in Rewa.",
  },
  "/checkin": {
    title: "Volunteer Check-in | NV Cyclothon 2026",
    description: "Race-day volunteer workspace for scanning QR codes and checking in riders.",
  },
};

const canonicalPaths = {
  "/partners/apply": "/partners",
  "/vendors/apply": "/vendors",
};

function setMeta(selector, attribute, content) {
  let element = document.head.querySelector(selector);
  if (!element) {
    element = document.createElement("meta");
    const [name, value] = selector.match(/\[([^=]+)=\"([^\"]+)\"\]/)?.slice(1) || [];
    if (name && value) element.setAttribute(name, value);
    document.head.appendChild(element);
  }
  element.setAttribute(attribute, content);
}

function Seo() {
  const { pathname } = useLocation();
  useEffect(() => {
    const canonicalPath = canonicalPaths[pathname] || pathname;
    const page = metadata[canonicalPath] || metadata["/"];
    const shouldNoIndex = pathname.startsWith("/checkin") || pathname.startsWith("/registration-details/");
    const canonicalUrl = shouldNoIndex ? SITE_URL : `${SITE_URL}${canonicalPath}`;
    const title = page.title;
    const description = page.description;
    document.title = title;
    setMeta('meta[name="description"]', "content", description);
    setMeta('meta[name="robots"]', "content", shouldNoIndex ? "noindex, nofollow" : "index, follow");
    setMeta('meta[property="og:title"]', "content", title);
    setMeta('meta[property="og:description"]', "content", description);
    setMeta('meta[property="og:url"]', "content", canonicalUrl);
    setMeta('meta[property="og:image"]', "content", DEFAULT_IMAGE);
    setMeta('meta[name="twitter:title"]', "content", title);
    setMeta('meta[name="twitter:description"]', "content", description);
    setMeta('meta[name="twitter:image"]', "content", DEFAULT_IMAGE);

    let canonical = document.head.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.setAttribute("rel", "canonical");
      document.head.appendChild(canonical);
    }
    canonical.setAttribute("href", canonicalUrl);
  }, [pathname]);
  return null;
}

export default function App() {
  const { pathname } = useLocation();
  const isCheckinRoute = pathname.startsWith("/checkin");
  const { theme, toggleTheme } = useTheme();

  useEffect(() => {
    if (isCheckinRoute || pathname.startsWith("/registration-details/") || sessionStorage.getItem(`nv-visit:${pathname}`)) return;
    sessionStorage.setItem(`nv-visit:${pathname}`, "1");
    fetch(apiUrl("/content/visits"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: pathname, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, locale: navigator.language }), keepalive: true }).catch(() => {});
  }, [pathname, isCheckinRoute]);

  return (
    isCheckinRoute ? (
      <PublicAppContent isCheckinRoute={isCheckinRoute} theme={theme} onToggleTheme={toggleTheme} />
    ) : (
      <SiteSettingsProvider>
        <PublicAppContent isCheckinRoute={isCheckinRoute} theme={theme} onToggleTheme={toggleTheme} />
      </SiteSettingsProvider>
    )
  );
}

function PublicAppContent({ isCheckinRoute, theme, onToggleTheme }) {
  return (
      <div className="app-shell relative min-h-screen w-full max-w-full overflow-x-hidden">
        <Seo />
        <HashNavigation />
        {!isCheckinRoute && <SiteHeader theme={theme} onToggleTheme={onToggleTheme} />}
        <main id="main-content" className="w-full max-w-full overflow-x-hidden">
          <ErrorBoundary>
            <Suspense fallback={<PageFallback />}>
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/register" element={<RegisterPage />} />
                <Route path="/checkin" element={<CheckinPage />} />
                <Route path="/registration-details/:token" element={<RegistrationDetailsPage />} />
                <Route path="/partners" element={<PartnerPage />} />
                <Route path="/partners/apply" element={<PartnerPage />} />
                <Route path="/vendors" element={<VendorPage />} />
                <Route path="/vendors/apply" element={<VendorPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
          </ErrorBoundary>
        </main>
        {!isCheckinRoute && <SiteFooter />}
      </div>
  );
}
