import {canOpenTab} from "../permissions";
import React from "react";
import { useAppSelector } from "../../../store/hooks";
import { EVENT } from "../../cyclothon/constants";
import { formatEventDate } from "../../../state/SiteSettingsContext";
import {
  LayoutDashboard,
  BarChart3,
  Users,
  UserCheck,
  Flag,
  Handshake,
  Store,
  MessageSquare,
  Award,
  UsersRound,
  Tag,
  Camera,
  Settings,
  ChevronRight,
  Calendar,
  IndianRupee,
} from "lucide-react";

export const NAVIGATION_GROUPS = [
  {
    title: "Workspace",
    items: [
      { id: "overview", label: "Overview", icon: LayoutDashboard },
      { id: "finance", label: "Finance & Budget", icon: IndianRupee },
      { id: "visitors", label: "Visitor Analytics", icon: BarChart3 },
    ],
  },
  {
    title: "People",
    items: [
      { id: "riders", label: "Participants", icon: Users },
      { id: "volunteers", label: "Volunteers", icon: UserCheck },
      { id: "delegations", label: "Delegations & Guests", icon: Flag },
    ],
  },
  {
    title: "Applications",
    items: [
      { id: "partners", label: "Partners", icon: Handshake },
      { id: "vendors", label: "Vendors", icon: Store },
      { id: "community", label: "Community Wall", icon: MessageSquare },
    ],
  },
  {
    title: "Website",
    items: [
      { id: "gallery", label: "Photo Gallery", icon: Camera },
      { id: "members", label: "Organizing Members", icon: UsersRound },
      { id: "offers", label: "Promo Offers", icon: Tag },
    ],
  },
  {
    title: "Administration",
    items: [
      { id: "settings", label: "Site Settings", icon: Settings },
      { id: "access", label: "Accounts & Audit", icon: UserCheck },
    ],
  },
];

const SidebarNavItem = React.memo(function SidebarNavItem({
  item,
  isActive,
  badgeCount,
  onSelect,
  onCloseMobile,
}) {
  const handleClick = React.useCallback(() => {
    onSelect(item.id);
    onCloseMobile?.();
  }, [item.id, onSelect, onCloseMobile]);

  const Icon = item.icon;

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-current={isActive ? "page" : undefined}
      className={`ops-nav-item ${isActive ? "is-active" : ""}`}
    >

      <div className="flex items-center gap-2.5">
        <Icon
          className={`h-4 w-4 shrink-0 transition-colors ${
            isActive
              ? "text-[#0078d4]"
              : "text-slate-500 group-hover:text-[#0078d4]"
          }`}
        />
        <span>{item.label}</span>
      </div>

      <div className="flex items-center gap-1.5">
        {badgeCount !== undefined && badgeCount > 0 && (
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-black ${
              isActive
                ? "bg-[#deecf9] text-[#005a9e]"
                : "bg-amber-100 text-amber-800"
            }`}
          >
            {badgeCount}
          </span>
        )}
        <ChevronRight
          className={`h-3.5 w-3.5 transition-opacity ${
            isActive
              ? "opacity-0"
              : "opacity-0 group-hover:opacity-75 text-slate-400"
          }`}
        />
      </div>
    </button>
  );
});

export function AdminSidebar({
  currentTab,
  onSelectTab,
  mobileOpen = false,
  onCloseMobile,
  badges = {},
  width,
}) {
  const user = useAppSelector(state=>state.auth.user);
  const groups = NAVIGATION_GROUPS.map(group=>({...group,items:group.items.filter(item=>canOpenTab(user,item.id))})).filter(group=>group.items.length);
  const settings = useAppSelector((state) => state.settings?.data);
  return (
    <>
      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-slate-900/25 backdrop-blur-xs lg:hidden"
          aria-hidden="true"
        />
      )}

      {/* Sidebar navigation */}
      <aside
        id="ops-navigation"
        style={typeof width === "number" ? { width: `${width}px` } : undefined}
        className={`ops-sidebar fixed top-[4.25rem] bottom-0 left-0 z-40 w-72 flex-col justify-between overflow-y-auto border-r border-slate-200 bg-[#faf9f6] p-3.5 shadow-xl transition-transform duration-200 lg:static lg:z-auto lg:h-full ${
          typeof width === "number" ? "" : "lg:w-64"
        } lg:shrink-0 lg:shadow-none lg:translate-x-0 lg:flex ${
          mobileOpen ? "translate-x-0 flex" : "-translate-x-full lg:flex"
        }`}
      >
        {/* Navigation Sections */}
        <div className="ops-nav-groups">
          {groups.map((group) => (
            <div key={group.title}>
              <p className="ops-nav-group-label">
                {group.title}
              </p>
              <nav aria-label={group.title} className="mt-1.5 space-y-0.5">
                {group.items.map((item) => (
                  <SidebarNavItem
                    key={item.id}
                    item={item}
                    isActive={currentTab === item.id}
                    badgeCount={badges[item.id]}
                    onSelect={onSelectTab}
                    onCloseMobile={onCloseMobile}
                  />
                ))}
              </nav>
            </div>
          ))}
        </div>

        <div className="ops-sidebar-event">
          <Calendar size={17} aria-hidden="true" />
          <div><strong>{EVENT.name}</strong><span>{formatEventDate(settings?.event_date) || EVENT.date}</span><small>{settings?.event_location || EVENT.location}</small></div>
        </div>
      </aside>
    </>
  );
}
