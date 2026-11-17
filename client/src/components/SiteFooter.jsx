import { useState } from "react";
import { AssociationMarks } from "./AssociationMarks";
import nvCyclothonLogo from "../../assets/NV_Cyclothon_logo.png";
import { PolicyModal } from "./PolicyModal";
import { SocialLinks } from "./SocialLinks";

export function SiteFooter() {
  const [modalState, setModalState] = useState({ isOpen: false, tab: "refund" });

  const openPolicy = (tab) => {
    setModalState({ isOpen: true, tab });
  };

  const closePolicy = () => {
    setModalState({ isOpen: false, tab: "refund" });
  };

  return (
    <>
      <footer className="site-footer border-t border-white/10 bg-[#071313] px-5 py-12 text-white/60 overflow-hidden">
        <div className="mx-auto max-w-[1400px] space-y-8">
          {/* Social Media Channels Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-6">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[.25em] text-[#d9ff38]">
                Follow the ride
              </p>
              <p className="text-sm font-bold text-white mt-0.5">
                News and updates from the NV Cyclothon team
              </p>
            </div>
            <SocialLinks variant="pills" showLabels={true} />
          </div>

          <div className="flex flex-col gap-6 text-xs md:flex-row md:items-center md:justify-between">
            {/* Logo & Identity */}
            <div className="flex items-center gap-3">
            <img src={nvCyclothonLogo} alt="NV Cyclothon" className="h-10 w-16 rounded object-cover" />
            <div className="flex flex-col">
              <span className="font-bold text-white tracking-wide">NV CYCLOTHON · 2026</span>
              <span className="text-xs text-white/60">3rd Edition · Ride for Vindhya</span>
            </div>
          </div>

          {/* Legal & Policy Links */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-white/80">
            <button
              type="button"
              onClick={() => openPolicy("refund")}
              className="transition-colors hover:text-[#ff5f3d] underline decoration-white/30 underline-offset-4"
            >
              Cancellation & Refund Policy
            </button>
            <span className="text-white/20">|</span>
            <button
              type="button"
              onClick={() => openPolicy("terms")}
              className="transition-colors hover:text-[#ff5f3d] underline decoration-white/30 underline-offset-4"
            >
              Terms & Conditions
            </button>
            <span className="text-white/20">|</span>
            <button
              type="button"
              onClick={() => openPolicy("waiver")}
              className="transition-colors hover:text-[#ff5f3d] underline decoration-white/30 underline-offset-4"
            >
              Rider Waiver
            </button>
            <button
              type="button"
              onClick={() => openPolicy("privacy")}
              className="transition-colors hover:text-[#ff5f3d] underline decoration-white/30 underline-offset-4"
            >
              Privacy Policy
            </button>
            <span className="text-white/20">|</span>
            <button
              type="button"
              onClick={() => openPolicy("copyright")}
              className="transition-colors hover:text-[#ff5f3d] underline decoration-white/30 underline-offset-4"
            >
              Copyright & IP
            </button>
          </div>


          <div className="space-y-3">
            <p className="text-xs font-semibold">In association with</p>
            <AssociationMarks />
          </div>
        </div>
        </div>
        <div className="mx-auto mt-6 max-w-[1400px] border-t border-white/10 pt-4 text-center text-xs text-white/70">
          © 2026 NV Cyclothon. All rights reserved. Registration fees are strictly non-refundable and non-transferable under all circumstances.
        </div>
      </footer>

      <PolicyModal
        isOpen={modalState.isOpen}
        onClose={closePolicy}
        initialTab={modalState.tab}
      />
    </>
  );
}
