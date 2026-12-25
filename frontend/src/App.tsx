import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowRight,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Heart,
  HeartHandshake,
  Home,
  Image,
  Menu,
  MessageCircle,
  Mic2,
  Search,
  Settings2,
  Sparkles,
  X,
} from "lucide-react";
import { NavLink, Route, Routes, useLocation } from "react-router-dom";
import { useEffect } from "react";
import {
  CURRENT_DEMO_USER_ID,
  DEMO_FAMILY_NAME,
  DEMO_MEMBERS,
  getMemberById,
} from "./data/demoFamily";
import { ChatPage } from "./features/chat/ChatPage";
import { DashboardPage } from "./pages/DashboardPage";
import { useChatStore } from "./store/chatStore";
import { useUiStore } from "./uiStore";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";

type HealthResponse = {
  status: string;
  service: string;
  environment: string;
};

const navigation = [
  { label: "Home", path: "/", icon: Home },
  { label: "Family Chat", path: "/chat", icon: MessageCircle, showUnread: true },
  { label: "Catch-up AI", path: "/catch-up", icon: Sparkles, accent: true },
  { label: "Family Assistant", path: "/assistant", icon: CircleHelp },
  { label: "Memories", path: "/memories", icon: Image },
  { label: "Activities", path: "/activities", icon: CalendarDays },
  { label: "Family Care", path: "/care", icon: HeartHandshake },
];

async function getHealth(): Promise<HealthResponse> {
  const response = await fetch(`${API_BASE_URL}/health`);
  if (!response.ok) {
    throw new Error(`Health check failed (${response.status})`);
  }
  return response.json() as Promise<HealthResponse>;
}

function App() {
  const location = useLocation();
  const mobileNavOpen = useUiStore((state) => state.mobileNavOpen);
  const closeMobileNav = useUiStore((state) => state.closeMobileNav);
  const toggleMobileNav = useUiStore((state) => state.toggleMobileNav);
  const conversations = useChatStore((state) => state.conversations);

  const totalUnread = conversations.reduce((sum, conv) => sum + conv.unreadCount, 0);
  const currentUser = getMemberById(CURRENT_DEMO_USER_ID);

  useEffect(() => {
    closeMobileNav();
  }, [location.pathname, closeMobileNav]);

  const currentNav = navigation.find((item) => item.path === location.pathname);

  return (
    <div className="app-shell">
      {mobileNavOpen && (
        <button
          aria-label="Close navigation menu"
          className="nav-backdrop"
          onClick={closeMobileNav}
        />
      )}
      <aside className={`sidebar ${mobileNavOpen ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark">
            <Heart size={19} fill="currentColor" />
          </div>
          <div>
            <div className="brand-name">my family</div>
            <div className="brand-caption">a little closer, every day</div>
          </div>
          <button
            className="icon-button sidebar-close"
            aria-label="Close menu"
            onClick={closeMobileNav}
          >
            <X size={19} />
          </button>
        </div>

        <div className="family-switcher" role="status" aria-label={DEMO_FAMILY_NAME}>
          <div className="family-monogram">S</div>
          <span className="family-switcher-copy">
            <strong>{DEMO_FAMILY_NAME}</strong>
            <small>{DEMO_MEMBERS.length} members · Demo space</small>
          </span>
          <ChevronDown size={16} />
        </div>

        <div className="sidebar-label">YOUR SPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          {navigation.map(({ label, path, icon: Icon, showUnread, accent }) => (
            <NavLink
              key={path}
              to={path}
              end={path === "/"}
              className={({ isActive }) =>
                `nav-link ${isActive ? "nav-link-active" : ""} ${accent ? "nav-link-accent" : ""}`
              }
            >
              <Icon size={19} strokeWidth={1.8} />
              <span>{label}</span>
              {showUnread && totalUnread > 0 && (
                <span className="nav-badge">{totalUnread > 99 ? "99+" : totalUnread}</span>
              )}
              {accent && (
                <span className="nav-sparkle">
                  <Sparkles size={14} />
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-members">
          <div className="sidebar-label">YOUR PEOPLE ({DEMO_MEMBERS.length})</div>
          {DEMO_MEMBERS.map((member) => (
            <div key={member.id} className="member-row">
              <span className={`avatar ${member.avatarTone}`}>{member.initials}</span>
              <span className="member-name-truncate">{member.shortName}</span>
              {member.online && <span className="online-dot" title="Active recently" />}
            </div>
          ))}
        </div>

        <div className="sidebar-bottom">
          <div className="privacy-note">
            <Heart size={15} /> Just for your family
          </div>
          <NavLink to="/chat" className="profile-link">
            <div className="avatar avatar-profile">{currentUser.initials}</div>
            <span className="profile-copy">
              <strong>{currentUser.name}</strong>
              <small>{currentUser.relation} · Demo user</small>
            </span>
            <Settings2 size={17} />
          </NavLink>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <button
            className="icon-button mobile-menu"
            aria-label="Open navigation menu"
            onClick={toggleMobileNav}
          >
            <Menu size={21} />
          </button>
          <div className="breadcrumb">
            <span>{DEMO_FAMILY_NAME}</span>
            <ChevronRight size={14} />
            <strong>{currentNav?.label ?? "Your space"}</strong>
          </div>
          <div className="topbar-actions">
            <div className="service-status">
              <HealthIndicator />
            </div>
            <NavLink to="/chat" className="icon-button search-button" aria-label="Search messages">
              <Search size={19} />
            </NavLink>
            <div className="topbar-divider" />
            <div className="topbar-profile" title={currentUser.name}>
              <span className="avatar avatar-profile">{currentUser.initials}</span>
            </div>
          </div>
        </header>

        <div className={`page-container ${location.pathname === "/chat" ? "page-container-chat" : ""}`}>
          <Routes>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/chat" element={<ChatPage />} />
            <Route path="*" element={<NextStepPage />} />
          </Routes>
        </div>
      </main>
    </div>
  );
}

function HealthIndicator() {
  const { data, isPending, isError } = useQuery({
    queryKey: ["health"],
    queryFn: getHealth,
  });
  const label = isPending ? "Checking API" : isError ? "API offline" : "All systems ready";
  return (
    <span className={`health-pill ${isError ? "health-error" : ""}`} aria-live="polite">
      <span className="health-dot" />
      {label}
      {data && <span className="sr-only">({data.environment})</span>}
    </span>
  );
}

function NextStepPage() {
  const location = useLocation();
  const current = navigation.find((item) => item.path === location.pathname);
  const Icon = current?.icon ?? ArrowDownLeft;
  return (
    <div className="future-page">
      <div className="future-icon">
        <Icon size={25} />
      </div>
      <span className="eyebrow">
        <span className="eyebrow-line" /> NEXT BUILD STEP
      </span>
      <h1>{current?.label ?? "This section"} is next</h1>
      <p>
        The Sharma Family dashboard and Family Chat are live. Next up: Family Catch-Up AI with
        Sarvam AI integration, followed by the Family Assistant and shared modules.
      </p>
      <div className="form-actions">
        <NavLink to="/" className="button button-dark">
          Back to dashboard <ArrowRight size={16} />
        </NavLink>
        <NavLink to="/chat" className="button button-outline">
          Open Family Chat <ArrowRight size={16} />
        </NavLink>
      </div>
      <div className="future-note">
        <Mic2 size={15} /> Ready to implement Catch-Up AI next.
      </div>
    </div>
  );
}

export default App;
