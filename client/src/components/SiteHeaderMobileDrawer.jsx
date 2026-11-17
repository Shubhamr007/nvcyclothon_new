import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { FaArrowRight } from "react-icons/fa6";
import { ChevronRight } from "lucide-react";
import { SocialLinks } from "./SocialLinks";

export function SiteHeaderMobileDrawer({
  isOpen,
  onClose,
  navItems,
  isDark,
  location,
  onLinkClick,
}) {
  return (
    <AnimatePresence>
      {isOpen && (
        <motion.nav
          id="mobile-navigation"
          aria-label="Mobile navigation"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.25, ease: "easeInOut" }}
          className={`mobile-nav-panel relative z-50 overflow-hidden border-b md:hidden shadow-2xl ${
            isDark
              ? "border-white/15 bg-[#071313] text-white"
              : "border-[#071313]/15 bg-[#f4f1e9] text-[#071313]"
          }`}
        >
          <div className="mx-auto max-h-[calc(100vh-5.5rem)] overflow-y-auto px-4 py-5 space-y-3">
            <p
              className={`px-1 text-[10px] font-black uppercase tracking-[.25em] ${
                isDark ? "text-[#d9ff38]" : "text-[#1a6b1a]"
              }`}
            >
              Menu & Categories
            </p>
            <div className="grid gap-2">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive =
                  item.href.startsWith("/#")
                    ? location.pathname === "/" && location.hash === item.href.slice(1)
                    : location.pathname === item.href;
                return (
                  <a
                    key={item.label}
                    href={item.href}
                    onClick={(e) => onLinkClick(e, item.href)}
                    className={`mobile-nav-card group flex items-center justify-between rounded-2xl border p-3.5 transition ${
                      isActive
                        ? isDark
                          ? "border-[#d9ff38] bg-[#d9ff38]/10 text-white"
                          : "border-[#1a6b1a] bg-[#1a6b1a]/10 text-[#071313]"
                        : isDark
                          ? "border-white/10 bg-white/5 text-white hover:border-[#d9ff38]/50 hover:bg-white/10"
                          : "border-[#071313]/10 bg-[#071313]/5 text-[#071313] hover:border-[#1a6b1a]/50 hover:bg-[#071313]/10"
                    }`}
                  >
                    <div className="flex items-center gap-3.5">
                      <div
                        className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl border transition ${
                          isActive
                            ? isDark
                              ? "border-[#d9ff38] bg-[#d9ff38] text-[#071313]"
                              : "border-[#1a6b1a] bg-[#1a6b1a] text-white"
                            : isDark
                              ? "border-white/10 bg-white/5 text-[#d9ff38] group-hover:border-[#d9ff38]/40 group-hover:bg-[#d9ff38] group-hover:text-[#071313]"
                              : "border-[#071313]/10 bg-white text-[#1a6b1a] group-hover:border-[#1a6b1a]/40 group-hover:bg-[#1a6b1a] group-hover:text-white"
                        }`}
                      >
                        <Icon className="h-5 w-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-black tracking-wide uppercase">
                            {item.label}
                          </span>
                          {isActive && (
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                isDark ? "bg-[#d9ff38]" : "bg-[#1a6b1a]"
                              }`}
                            />
                          )}
                        </div>
                        <p
                          className={`mobile-nav-subtext text-xs ${
                            isDark ? "text-white/50" : "text-[#071313]/60"
                          }`}
                        >
                          {item.description}
                        </p>
                      </div>
                    </div>
                    <ChevronRight
                      className={`h-4 w-4 transition group-hover:translate-x-0.5 ${
                        isActive
                          ? isDark ? "text-[#d9ff38]" : "text-[#1a6b1a]"
                          : isDark ? "text-white/40" : "text-[#071313]/40"
                      }`}
                    />
                  </a>
                );
              })}
            </div>

            {/* Mobile Menu Quick Register CTA & Event Info */}
            <div
              className={`mt-4 border-t pt-4 space-y-3 ${
                isDark ? "border-white/10" : "border-[#071313]/10"
              }`}
            >
              <Link
                to="/register"
                onClick={onClose}
                className={`flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-xs font-black uppercase tracking-wider transition ${
                  isDark
                    ? "bg-[#d9ff38] text-[#071313] hover:brightness-105"
                    : "bg-[#1a6b1a] text-white hover:brightness-110"
                }`}
              >
                <span>Register for NV Cyclothon</span>
                <FaArrowRight className="h-3.5 w-3.5" />
              </Link>
              <div
                className={`flex items-center justify-between px-2 text-[11px] font-bold ${
                  isDark ? "text-white/60" : "text-[#071313]/70"
                }`}
              >
                <span>22 Nov 2026 • Rewa, MP</span>
                <span className={isDark ? "text-[#d9ff38]" : "text-[#1a6b1a]"}>3rd Edition</span>
              </div>
              <div
                className={`pt-2 flex items-center justify-between border-t px-1 ${
                  isDark ? "border-white/10" : "border-[#071313]/10"
                }`}
              >
                <span
                  className={`text-[10px] font-black uppercase tracking-wider ${
                    isDark ? "text-white/50" : "text-[#071313]/55"
                  }`}
                >
                  Follow us
                </span>
                <SocialLinks variant="compact" />
              </div>
            </div>
          </div>
        </motion.nav>
      )}
    </AnimatePresence>
  );
}
