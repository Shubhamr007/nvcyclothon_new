import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { FaArrowRight, FaMoon, FaSun } from "react-icons/fa6";
import {
  Bike,
  Compass,
  Handshake,
  MapPin,
  Menu,
  Store,
  Trophy,
  X,
} from "lucide-react";
import { EVENT } from "../features/cyclothon/constants";
import nvCyclothonLogo from "../../assets/NV_Cyclothon_logo.png";
import { useTheme } from "../state/ThemeContext";
import { SiteHeaderMobileDrawer } from "./SiteHeaderMobileDrawer";

const NAV_ITEMS = [
  { label: "The Ride", href: "/#about", description: "Movement & philosophy", icon: Bike },
  { label: "Routes", href: "/#routes", description: "4 ride categories & event information", icon: Compass },
  { label: "Editions", href: "/#editions", description: "Rewa's cycling legacy", icon: Trophy },
  { label: "Partners", href: "/partners", description: "Sponsorship & brand packages", icon: Handshake },
  { label: "Vendors", href: "/vendors", description: "Stalls & event expo", icon: Store },
  { label: "Contact", href: "/#contact", description: "Office & venue location", icon: MapPin },
];

export function SiteHeader({ theme, onToggleTheme }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { isDark: ctxIsDark } = useTheme();
  const isDark = theme ? theme === "dark" : ctxIsDark;

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname, location.hash]);

  useEffect(() => {
    document.body.style.overflow = mobileMenuOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && mobileMenuOpen) setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileMenuOpen]);

  const handleLinkClick = (event, href) => {
    if (event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    setMobileMenuOpen(false);
    if (href.startsWith("/#")) {
      const targetId = href.replace("/#", "");
      if (location.pathname === "/") {
        event.preventDefault();
        const element = document.getElementById(targetId);
        if (element) {
          element.scrollIntoView({ behavior: "smooth" });
          window.history.pushState(null, "", href);
        } else {
          navigate(href);
        }
        return;
      }
    }
    event.preventDefault();
    navigate(href);
  };

  return (
    <>
      <header
        className={`site-header site-header--glass fixed inset-x-0 top-0 z-40 border-b transition-colors duration-200 ${
          isDark
            ? "border-white/10 bg-[#071313] text-white"
            : "border-[#071313]/10 bg-[#f4f1e9] text-[#071313]"
        }`}
      >
        <a
          href="#main-content"
          className={`skip-link absolute left-3 top-2 rounded px-3 py-2 text-xs font-black ${
            isDark ? "bg-[#d9ff38] text-[#071313]" : "bg-[#1a6b1a] text-white"
          }`}
        >
          Skip to main content
        </a>
        <div
          className={`mx-auto flex h-20 w-full max-w-[1400px] items-center justify-between px-4 sm:px-6 lg:px-8 ${
            isDark ? "text-white" : "text-[#071313]"
          }`}
        >
          {/* Logo with high-contrast badge in light theme */}
          <Link
            to="/"
            aria-label={`${EVENT.name} home`}
            className="block shrink-0 rounded-xl focus:outline-none focus:ring-4 focus:ring-[#1a6b1a]"
          >
            <div
              className={`flex items-center justify-center transition-all ${
                isDark
                  ? ""
                  : "rounded-xl bg-[#071313] px-3 py-1.5 shadow-sm border border-black/15"
              }`}
            >
              <img
                src={nvCyclothonLogo}
                alt="NV Cyclothon"
                className={isDark ? "h-11 sm:h-14 w-auto object-contain" : "h-8 sm:h-10 w-auto object-contain"}
              />
            </div>
          </Link>

          {/* Desktop Navigation */}
          <nav
            aria-label="Main navigation"
            className="hidden items-center gap-5 lg:gap-8 text-xs font-bold tracking-[.16em] uppercase md:flex"
          >
            {NAV_ITEMS.map((item) => {
              const isActive =
                item.href.startsWith("/#")
                  ? location.pathname === "/" && location.hash === item.href.slice(1)
                  : location.pathname === item.href;
              return (
                <a
                  key={item.label}
                  href={item.href}
                  onClick={(e) => handleLinkClick(e, item.href)}
                  className={`relative py-1 transition ${
                    isDark
                      ? isActive
                        ? "font-black text-[#d9ff38]"
                        : "text-white/80 hover:text-[#d9ff38]"
                      : isActive
                        ? "font-black text-[#1a6b1a]"
                        : "text-[#1e2d2f] hover:text-[#1a6b1a]"
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span
                      className={`absolute -bottom-1 left-0 right-0 h-0.5 rounded-full ${
                        isDark ? "bg-[#d9ff38]" : "bg-[#1a6b1a]"
                      }`}
                    />
                  )}
                </a>
              );
            })}
          </nav>

          {/* Header Controls */}
          <div className="flex items-center gap-2 sm:gap-3">
            {/* Theme Toggle */}
            <button
              type="button"
              onClick={onToggleTheme}
              className={`grid h-10 w-10 place-items-center rounded-full border transition focus:outline-none focus:ring-4 ${
                isDark
                  ? "border-white/30 text-white hover:bg-white/15 focus:ring-[#d9ff38]"
                  : "border-[#071313]/25 text-[#071313] hover:bg-[#071313]/10 focus:ring-[#1a6b1a]"
              }`}
              aria-label={`Switch to ${isDark ? "light" : "dark"} theme`}
              title={`Switch to ${isDark ? "light" : "dark"} theme`}
            >
              {isDark ? <FaSun aria-hidden="true" /> : <FaMoon aria-hidden="true" />}
            </button>

            {/* Register CTA */}
            <Link
              to="/register"
              className={`rounded-full px-3.5 py-2.5 sm:px-5 sm:py-3 text-xs font-black tracking-wider transition focus:outline-none focus:ring-4 hover:-translate-y-0.5 ${
                isDark
                  ? "bg-[#d9ff38] text-[#071313] focus:ring-white"
                  : "bg-[#1a6b1a] text-white focus:ring-[#071313]"
              }`}
            >
              <span className="inline-flex items-center gap-1.5 sm:gap-2">
                Register <span className="hidden sm:inline">now</span>
                <FaArrowRight aria-hidden="true" className="h-3 w-3" />
              </span>
            </Link>

            {/* Mobile Hamburger / Close Button */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              className={`grid h-10 w-10 place-items-center rounded-xl border transition md:hidden focus:outline-none focus:ring-4 ${
                isDark
                  ? "border-white/20 bg-white/5 text-white hover:bg-white/10 focus:ring-[#d9ff38]"
                  : "border-[#071313]/20 bg-[#071313]/5 text-[#071313] hover:bg-[#071313]/10 focus:ring-[#1a6b1a]"
              }`}
              aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-navigation"
            >
              {mobileMenuOpen ? (
                <X className={`h-5 w-5 ${isDark ? "text-[#d9ff38]" : "text-[#1a6b1a]"}`} />
              ) : (
                <Menu className="h-5 w-5" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile Navigation Drawer inside header */}
        <SiteHeaderMobileDrawer
          isOpen={mobileMenuOpen}
          onClose={() => setMobileMenuOpen(false)}
          navItems={NAV_ITEMS}
          isDark={isDark}
          location={location}
          onLinkClick={handleLinkClick}
        />
      </header>

      {/* Backdrop overlay for mobile menu: placed outside header at z-30 (behind header z-40) */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 z-30 bg-black/60 backdrop-blur-xs md:hidden"
            aria-hidden="true"
          />
        )}
      </AnimatePresence>
    </>
  );
}
