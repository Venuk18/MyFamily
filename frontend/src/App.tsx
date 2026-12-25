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
  Loader2,
  LogOut,
  Menu,
  MessageCircle,
  Mic2,
  Plus,
  Search,
  Settings2,
  Sparkles,
  UsersRound,
  X,
} from "lucide-react";
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useAuth } from "./context/AuthContext";
import {
  CURRENT_DEMO_USER_ID,
  DEMO_FAMILY_NAME,
  DEMO_MEMBERS,
  getMemberById,
} from "./data/demoFamily";
import { CatchUpPage } from "./features/catchup/CatchUpPage";
import { ChatPage } from "./features/chat/ChatPage";
import { getMyProfile, listFamilies, listFamilyMembers } from "./lib/api";
import type { Family, FamilyMember, Profile } from "./lib/api";
import { CreateFamilyPage } from "./pages/CreateFamilyPage";
import { DashboardPage } from "./pages/DashboardPage";
import { FamilyMembersPage } from "./pages/FamilyMembersPage";
import { ForgotPasswordPage } from "./pages/ForgotPasswordPage";
import { JoinFamilyPage } from "./pages/JoinFamilyPage";
import { LoginPage } from "./pages/LoginPage";
import { ProfilePage } from "./pages/ProfilePage";
import { RegisterPage } from "./pages/RegisterPage";
import { ResetPasswordPage } from "./pages/ResetPasswordPage";
import { useChatStore } from "./store/chatStore";
import { useUiStore } from "./uiStore";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";

type HealthResponse = {
  status: string;
  service: string;
  environment: string;
};

const realNavigation = [
  { label: "Home", path: "/", icon: Home },
  { label: "Family Members", path: "/members", icon: UsersRound },
  { label: "Create Family", path: "/families/new", icon: Plus },
  { label: "Profile", path: "/profile", icon: Settings2 },
  { label: "Explore Demo", path: "/demo", icon: Sparkles, accent: true },
];

const demoNavigation = [
  { label: "Demo Home", path: "/demo", icon: Home },
  { label: "Family Chat", path: "/demo/chat", icon: MessageCircle, showUnread: true },
  { label: "Catch-up AI", path: "/demo/catch-up", icon: Sparkles, accent: true },
  { label: "Family Assistant", path: "/demo/assistant", icon: CircleHelp },
  { label: "Memories", path: "/demo/memories", icon: Image },
  { label: "Activities", path: "/demo/activities", icon: CalendarDays },
  { label: "Family Care", path: "/demo/care", icon: HeartHandshake },
];

async function getHealth(): Promise<HealthResponse> {
  const response = await fetch(`${API_BASE_URL}/health`);
  if (!response.ok) {
    throw new Error(`Health check failed (${response.status})`);
  }
  return response.json() as Promise<HealthResponse>;
}

function App() {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="auth-shell">
        <div className="status-banner status-info">
          <Loader2 size={16} className="spin" /> Restoring your session...
        </div>
      </div>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route path="/register" element={user ? <Navigate to="/" replace /> : <RegisterPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route
        path="/join"
        element={user ? <AuthenticatedShell><JoinFamilyPage /></AuthenticatedShell> : <JoinFamilyPage />}
      />

      {/* Isolated Demo Explorer (never mixes with real user data) */}
      <Route
        path="/demo/*"
        element={
          <DemoShell>
            <Routes>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/chat" element={<ChatPage />} />
              <Route path="/catch-up" element={<CatchUpPage />} />
              <Route path="*" element={<DemoFuturePage />} />
            </Routes>
          </DemoShell>
        }
      />

      {/* Protected Real User Routes */}
      <Route
        path="/*"
        element={
          user ? (
            <AuthenticatedShell>
              <Routes>
                <Route path="/" element={<RealDashboard />} />
                <Route path="/members" element={<FamilyMembersPage />} />
                <Route path="/families/new" element={<CreateFamilyPage />} />
                <Route path="/profile" element={<ProfilePage />} />
                <Route path="*" element={<RealFuturePage />} />
              </Routes>
            </AuthenticatedShell>
          ) : (
            <Navigate
              to={`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`}
              replace
            />
          )
        }
      />
    </Routes>
  );
}

function AuthenticatedShell({ children }: { children: ReactNode }) {
  const { user, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const mobileNavOpen = useUiStore((state) => state.mobileNavOpen);
  const closeMobileNav = useUiStore((state) => state.closeMobileNav);
  const toggleMobileNav = useUiStore((state) => state.toggleMobileNav);
  const activeFamilyId = useUiStore((state) => state.activeFamilyId);
  const setActiveFamilyId = useUiStore((state) => state.setActiveFamilyId);
  const [switcherOpen, setSwitcherOpen] = useState(false);

  const profileQuery = useQuery({
    queryKey: ["my-profile"],
    queryFn: getMyProfile,
  });

  const familiesQuery = useQuery({
    queryKey: ["families"],
    queryFn: listFamilies,
  });

  const families = familiesQuery.data ?? [];
  const activeFamily: Family | null =
    families.find((f) => f.id === activeFamilyId) ?? families[0] ?? null;

  useEffect(() => {
    if (activeFamily && activeFamily.id !== activeFamilyId) {
      setActiveFamilyId(activeFamily.id);
    }
  }, [activeFamily, activeFamilyId, setActiveFamilyId]);

  const membersQuery = useQuery({
    queryKey: ["family-members", activeFamily?.id],
    queryFn: () => listFamilyMembers(activeFamily!.id),
    enabled: Boolean(activeFamily?.id),
  });

  const members = membersQuery.data ?? [];
  const profile: Profile | undefined = profileQuery.data;
  const displayName =
    profile?.full_name ||
    (user?.user_metadata?.full_name as string | undefined) ||
    user?.email ||
    "Family Member";
  const userInitial = displayName.trim().charAt(0).toUpperCase() || "M";

  useEffect(() => {
    closeMobileNav();
    setSwitcherOpen(false);
  }, [location.pathname, closeMobileNav]);

  const routeLabel =
    realNavigation.find((item) => item.path === location.pathname)?.label ??
    (location.pathname === "/join" ? "Join Family" : "Your space");

  async function handleSignOut() {
    await signOut();
    navigate("/login", { replace: true });
  }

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
          <div className="brand-mark"><Heart size={19} fill="currentColor" /></div>
          <div>
            <div className="brand-name">my family</div>
            <div className="brand-caption">a little closer, every day</div>
          </div>
          <button className="icon-button sidebar-close" aria-label="Close menu" onClick={closeMobileNav}>
            <X size={19} />
          </button>
        </div>

        <div className="switcher-wrap">
          <button
            type="button"
            className="family-switcher"
            onClick={() => setSwitcherOpen((prev) => !prev)}
            aria-expanded={switcherOpen}
          >
            <div className="family-monogram">
              {(activeFamily?.name ?? "M").charAt(0).toUpperCase()}
            </div>
            <span className="family-switcher-copy">
              <strong>{activeFamily ? activeFamily.name : "No family yet"}</strong>
              <small>{activeFamily ? `${activeFamily.role} · ${activeFamily.member_count} members` : "Create or join"}</small>
            </span>
            <ChevronDown size={16} />
          </button>

          {switcherOpen && (
            <div className="switcher-menu">
              {families.map((fam) => (
                <button
                  key={fam.id}
                  type="button"
                  className={`switcher-item ${fam.id === activeFamily?.id ? "switcher-item-active" : ""}`}
                  onClick={() => {
                    setActiveFamilyId(fam.id);
                    setSwitcherOpen(false);
                  }}
                >
                  <span>{fam.name}</span>
                  <small>{fam.role}</small>
                </button>
              ))}
              <Link to="/families/new" className="switcher-action">
                <Plus size={14} /> Create a family
              </Link>
              <Link to="/join" className="switcher-action">
                <UsersRound size={14} /> Join with invite
              </Link>
            </div>
          )}
        </div>

        <div className="sidebar-label">YOUR SPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          {realNavigation.map(({ label, path, icon: Icon, accent }) => (
            <NavLink
              key={path}
              to={path}
              end={path === "/"}
              className={({ isActive }) => `nav-link ${isActive ? "nav-link-active" : ""} ${accent ? "nav-link-accent" : ""}`}
            >
              <Icon size={19} strokeWidth={1.8} />
              <span>{label}</span>
              {accent && <span className="nav-sparkle"><Sparkles size={14} /></span>}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-members">
          <div className="sidebar-label">
            YOUR PEOPLE
            <Link to="/members" aria-label="Manage or invite family members">
              <Plus size={14} />
            </Link>
          </div>
          {members.length === 0 ? (
            <div className="member-row">
              <span className="muted-copy">No members yet</span>
            </div>
          ) : (
            members.slice(0, 5).map((member, index) => (
              <div key={member.id} className="member-row">
                <span className={`avatar ${avatarTone(index)}`}>
                  {(member.full_name || member.email || "?").charAt(0).toUpperCase()}
                </span>
                <span className="member-name-truncate">{member.full_name}</span>
              </div>
            ))
          )}
        </div>

        <div className="sidebar-bottom">
          <div className="privacy-note"><Heart size={15} /> Just for your family</div>
          <NavLink to="/profile" className={({ isActive }) => `profile-link ${isActive ? "nav-link-active" : ""}`}>
            <div className="avatar avatar-profile">{userInitial}</div>
            <span className="profile-copy">
              <strong>{displayName}</strong>
              <small>{profile?.username ? `@${profile.username}` : "Your profile"}</small>
            </span>
            <Settings2 size={17} />
          </NavLink>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <button className="icon-button mobile-menu" aria-label="Open navigation menu" onClick={toggleMobileNav}>
            <Menu size={21} />
          </button>
          <div className="breadcrumb">
            <span>{activeFamily ? activeFamily.name : "My Family"}</span>
            <ChevronRight size={14} />
            <strong>{routeLabel}</strong>
          </div>
          <div className="topbar-actions">
            <div className="service-status">
              <HealthIndicator />
            </div>
            <div className="topbar-divider" />
            <button
              type="button"
              className="icon-button"
              aria-label="Sign out"
              title="Sign out"
              onClick={handleSignOut}
            >
              <LogOut size={17} />
            </button>
            <Link to="/profile" className="topbar-profile" aria-label="Your profile">
              <span className="avatar avatar-profile">{userInitial}</span>
            </Link>
          </div>
        </header>

        <div className="page-container">
          {children}
        </div>
      </main>
    </div>
  );
}

function RealDashboard() {
  const { user } = useAuth();
  const activeFamilyId = useUiStore((state) => state.activeFamilyId);

  const profileQuery = useQuery({
    queryKey: ["my-profile"],
    queryFn: getMyProfile,
  });
  const familiesQuery = useQuery({
    queryKey: ["families"],
    queryFn: listFamilies,
  });

  const families = familiesQuery.data ?? [];
  const activeFamily = families.find((f) => f.id === activeFamilyId) ?? families[0] ?? null;

  const membersQuery = useQuery({
    queryKey: ["family-members", activeFamily?.id],
    queryFn: () => listFamilyMembers(activeFamily!.id),
    enabled: Boolean(activeFamily?.id),
  });

  const members: FamilyMember[] = membersQuery.data ?? [];
  const displayName =
    profileQuery.data?.full_name ||
    (user?.user_metadata?.full_name as string | undefined) ||
    user?.email?.split("@")[0] ||
    "Friend";

  return (
    <div className="real-dashboard">
      <div className="welcome-row">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> YOUR PRIVATE FAMILY SPACE</div>
          <h1>Welcome, {displayName.split(" ")[0]} <span className="wave">✳</span></h1>
          <p className="welcome-subtitle">
            {activeFamily
              ? `${activeFamily.name} · ${activeFamily.member_count} members · Role: ${activeFamily.role}`
              : "Create your first family or join one with an invitation link."}
          </p>
        </div>
        <div className="form-actions">
          <Link to="/families/new" className="button button-dark">
            <Plus size={16} /> Create family
          </Link>
          <Link to="/join" className="button button-outline">
            Join with invite
          </Link>
        </div>
      </div>

      {!activeFamily ? (
        <div className="panel form-panel">
          <h3>Get started with My Family</h3>
          <p className="page-subtitle">
            You aren&apos;t a member of any family yet. Create a new family circle or accept an invitation from someone you love.
          </p>
          <div className="form-actions">
            <Link to="/families/new" className="button button-dark">Create your family</Link>
            <Link to="/demo" className="button button-outline">Explore Demo Family</Link>
          </div>
        </div>
      ) : (
        <div className="dashboard-grid">
          <section className="panel form-panel">
            <div className="panel-heading">
              <div><h3>{activeFamily.name}</h3></div>
              <Link to="/members" className="text-link">Manage <ArrowRight size={14} /></Link>
            </div>
            <p className="page-subtitle">
              {activeFamily.description || "Private space for your family conversations and memories."}
            </p>
            <div className="family-avatars">
              {members.slice(0, 6).map((m, idx) => (
                <span key={m.id} className={`avatar avatar-large ${avatarTone(idx)}`} title={m.full_name}>
                  {(m.full_name || m.email || "?").charAt(0).toUpperCase()}
                </span>
              ))}
            </div>
            <div className="family-count">
              <strong>{members.length} {members.length === 1 ? "member" : "members"}</strong>
              <span>Private &amp; isolated from demo data</span>
            </div>
          </section>

          <section className="panel form-panel">
            <div className="panel-heading">
              <div><h3>Quick Actions</h3></div>
            </div>
            <div className="auth-form" style={{ marginTop: 12 }}>
              <Link to="/members" className="button button-dark">Invite or manage members</Link>
              <Link to="/profile" className="button button-outline">Edit your profile &amp; username</Link>
              <Link to="/demo" className="button button-outline">Explore Demo Family (Chat &amp; Catch-Up AI)</Link>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function DemoShell({ children }: { children: ReactNode }) {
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

  const currentNav = demoNavigation.find((item) => item.path === location.pathname);

  return (
    <div className="app-shell">
      {mobileNavOpen && (
        <button aria-label="Close navigation menu" className="nav-backdrop" onClick={closeMobileNav} />
      )}
      <aside className={`sidebar ${mobileNavOpen ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark"><Heart size={19} fill="currentColor" /></div>
          <div>
            <div className="brand-name">my family</div>
            <div className="brand-caption">demo explorer</div>
          </div>
          <button className="icon-button sidebar-close" aria-label="Close menu" onClick={closeMobileNav}>
            <X size={19} />
          </button>
        </div>

        <div className="family-switcher" role="status" aria-label={DEMO_FAMILY_NAME}>
          <div className="family-monogram">S</div>
          <span className="family-switcher-copy">
            <strong>{DEMO_FAMILY_NAME}</strong>
            <small>{DEMO_MEMBERS.length} members · Demo</small>
          </span>
        </div>

        <div className="sidebar-label">DEMO EXPERIENCE</div>
        <nav className="main-nav" aria-label="Demo navigation">
          {demoNavigation.map(({ label, path, icon: Icon, showUnread, accent }) => (
            <NavLink
              key={path}
              to={path}
              end={path === "/demo"}
              className={({ isActive }) =>
                `nav-link ${isActive ? "nav-link-active" : ""} ${accent ? "nav-link-accent" : ""}`
              }
            >
              <Icon size={19} strokeWidth={1.8} />
              <span>{label}</span>
              {showUnread && totalUnread > 0 && (
                <span className="nav-badge">{totalUnread > 99 ? "99+" : totalUnread}</span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-members">
          <div className="sidebar-label">DEMO MEMBERS ({DEMO_MEMBERS.length})</div>
          {DEMO_MEMBERS.map((member) => (
            <div key={member.id} className="member-row">
              <span className={`avatar ${member.avatarTone}`}>{member.initials}</span>
              <span className="member-name-truncate">{member.shortName}</span>
              {member.online && <span className="online-dot" />}
            </div>
          ))}
        </div>

        <div className="sidebar-bottom">
          <Link to="/" className="button button-dark" style={{ width: "100%", marginBottom: 10 }}>
            Back to real account
          </Link>
          <div className="profile-link">
            <div className="avatar avatar-profile">{currentUser.initials}</div>
            <span className="profile-copy">
              <strong>{currentUser.name}</strong>
              <small>Demo user</small>
            </span>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <div className="demo-banner">
          <span>
            <strong>Demo Mode:</strong> Exploring {DEMO_FAMILY_NAME} with sample data (isolated from real accounts).
          </span>
          <Link to="/login" className="text-link">Sign in / Real account →</Link>
        </div>

        <header className="topbar">
          <button className="icon-button mobile-menu" aria-label="Open navigation menu" onClick={toggleMobileNav}>
            <Menu size={21} />
          </button>
          <div className="breadcrumb">
            <span>{DEMO_FAMILY_NAME} (Demo)</span>
            <ChevronRight size={14} />
            <strong>{currentNav?.label ?? "Demo"}</strong>
          </div>
          <div className="topbar-actions">
            <div className="service-status"><HealthIndicator /></div>
            <NavLink to="/demo/chat" className="icon-button search-button" aria-label="Search demo messages">
              <Search size={19} />
            </NavLink>
          </div>
        </header>

        <div className={`page-container ${location.pathname === "/demo/chat" ? "page-container-chat" : ""}`}>
          {children}
        </div>
      </main>
    </div>
  );
}

function avatarTone(index: number): string {
  const tones = ["avatar-sun", "avatar-blue", "avatar-pink", "avatar-green", "avatar-profile"];
  return tones[index % tones.length];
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

function DemoFuturePage() {
  return (
    <div className="future-page">
      <div className="future-icon"><Mic2 size={25} /></div>
      <span className="eyebrow"><span className="eyebrow-line" /> DEMO MODULE</span>
      <h1>Coming soon in Demo Explorer</h1>
      <p>Try the Demo Family Chat and Catch-Up AI right now.</p>
      <div className="form-actions">
        <NavLink to="/demo" className="button button-dark">Demo Home <ArrowRight size={16} /></NavLink>
        <NavLink to="/demo/catch-up" className="button button-outline">Try Catch-Up AI <ArrowRight size={16} /></NavLink>
      </div>
    </div>
  );
}

function RealFuturePage() {
  return (
    <div className="future-page">
      <div className="future-icon"><ArrowDownLeft size={25} /></div>
      <span className="eyebrow"><span className="eyebrow-line" /> PHASE 4–8 ROADMAP</span>
      <h1>This section is coming next</h1>
      <p>Your account, profile, and family management are live. Real-time family chat and invitations are next.</p>
      <NavLink to="/" className="button button-dark">Back to home <ArrowRight size={16} /></NavLink>
    </div>
  );
}

export default App;
