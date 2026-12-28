import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  CalendarDays,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Gamepad2,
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
  Users,
  UsersRound,
  X,
} from "lucide-react";
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { lazy, Suspense, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { CircleArtwork } from "./components/CircleArtwork";
import { PageSkeleton } from "./components/Skeleton";
import { useAuth } from "./context/AuthContext";
import {
  CURRENT_DEMO_USER_ID,
  DEMO_FAMILY_NAME,
  DEMO_MEMBERS,
  getMemberById,
} from "./data/demoFamily";

import {
  checkDemoAccess,
  getMyProfile,
  listFamilies,
  listFamilyActivities,
  listFamilyMembers,
  listGameSessions,
  listMyContacts,
  listMyConversations,
} from "./lib/api";
import type { Family, Profile } from "./lib/api";

import { DashboardPage } from "./pages/DashboardPage";

import { HomePage } from "./pages/HomePage";

import { useChatStore } from "./store/chatStore";
import { useUiStore } from "./uiStore";

const loadCreateFamilyPage = () => import("./pages/CreateFamilyPage").then(m => ({ default: m.CreateFamilyPage }));
const CreateFamilyPage = lazy(loadCreateFamilyPage);
const FloatingCompanion = lazy(() => import("./components/FloatingCompanion").then(m => ({ default: m.FloatingCompanion })));
const FamilyMembersPage = lazy(() => import("./pages/FamilyMembersPage").then(m => ({ default: m.FamilyMembersPage })));
const ForgotPasswordPage = lazy(() => import("./pages/ForgotPasswordPage").then(m => ({ default: m.ForgotPasswordPage })));
const JoinFamilyPage = lazy(() => import("./pages/JoinFamilyPage").then(m => ({ default: m.JoinFamilyPage })));
const LoginPage = lazy(() => import("./pages/LoginPage").then(m => ({ default: m.LoginPage })));
const ProfilePage = lazy(() => import("./pages/ProfilePage").then(m => ({ default: m.ProfilePage })));
const loadRealCatchUpPage = () => import("./pages/RealCatchUpPage").then(m => ({ default: m.RealCatchUpPage }));
const RealCatchUpPage = lazy(loadRealCatchUpPage);
const loadRealChatPage = () => import("./pages/RealChatPage").then(m => ({ default: m.RealChatPage }));
const RealChatPage = lazy(loadRealChatPage);
const RegisterPage = lazy(() => import("./pages/RegisterPage").then(m => ({ default: m.RegisterPage })));
const ResetPasswordPage = lazy(() => import("./pages/ResetPasswordPage").then(m => ({ default: m.ResetPasswordPage })));
const TasksPage = lazy(() => import("./pages/TasksPage").then(m => ({ default: m.TasksPage })));
const CatchUpPage = lazy(() => import("./features/catchup/CatchUpPage").then(m => ({ default: m.CatchUpPage })));
const ChatPage = lazy(() => import("./features/chat/ChatPage").then(m => ({ default: m.ChatPage })));

const loadActivitiesPage = () => import("./pages/ActivitiesPage").then(m => ({ default: m.ActivitiesPage }));
const ActivitiesPage = lazy(loadActivitiesPage);
const loadFamilyAssistantPage = () => import("./pages/FamilyAssistantPage").then(m => ({ default: m.FamilyAssistantPage }));
const FamilyAssistantPage = lazy(loadFamilyAssistantPage);
const loadGamesPage = () => import("./pages/GamesPage").then(m => ({ default: m.GamesPage }));
const GamesPage = lazy(loadGamesPage);

function ExperiencePage({ children }: { children: ReactNode }) {
  return <Suspense fallback={<PageSkeleton cards={3} />}>{children}</Suspense>;
}

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";

type HealthResponse = {
  status: string;
  service: string;
  environment: string;
};

const realNavigation = [
  { label: "Dashboard", path: "/", icon: Home },
  { label: "Messages", path: "/chat", icon: MessageCircle, showUnread: true },
  { label: "Catch-Up AI", path: "/catch-up", icon: Sparkles, accent: true },
  { label: "Family Assistant", path: "/assistant", icon: CircleHelp },
  { label: "Activities", path: "/activities", icon: CalendarDays },
  { label: "Games", path: "/games", icon: Gamepad2 },
  { label: "Tasks", path: "/tasks", icon: CheckSquare },
  { label: "Groups & Members", path: "/members", icon: UsersRound },
  { label: "Create Group", path: "/families/new", icon: Plus },
  { label: "Settings", path: "/profile", icon: Settings2 },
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

function DemoGuard({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const demoQuery = useQuery({
    queryKey: ["demo-access", user?.id],
    queryFn: checkDemoAccess,
    enabled: Boolean(user?.id),
    retry: false,
  });

  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (demoQuery.isPending) {
    return (
      <div className="auth-shell">
        <div className="status-banner status-info">
          <Loader2 size={16} className="spin" /> Verifying demo access...
        </div>
      </div>
    );
  }
  if (demoQuery.isError || !demoQuery.data?.demo_access) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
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
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <ExperiencePage><LoginPage /></ExperiencePage>} />
      <Route path="/register" element={user ? <Navigate to="/" replace /> : <ExperiencePage><RegisterPage /></ExperiencePage>} />
      <Route path="/forgot-password" element={<ExperiencePage><ForgotPasswordPage /></ExperiencePage>} />
      <Route path="/reset-password" element={<ExperiencePage><ResetPasswordPage /></ExperiencePage>} />
      <Route
        path="/join"
        element={user ? <AuthenticatedShell><ExperiencePage><JoinFamilyPage /></ExperiencePage></AuthenticatedShell> : <ExperiencePage><JoinFamilyPage /></ExperiencePage>}
      />

      {/* Designated Demo Explorer (backend-verified demo accounts only) */}
      <Route
        path="/demo/*"
        element={
          <DemoGuard>
            <DemoShell>
              <Routes>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/chat" element={<ExperiencePage><ChatPage /></ExperiencePage>} />
                <Route path="/catch-up" element={<ExperiencePage><CatchUpPage /></ExperiencePage>} />
                <Route path="*" element={<DemoFuturePage />} />
              </Routes>
            </DemoShell>
          </DemoGuard>
        }
      />

      {/* Public Landing Page at / when unauthenticated, Real App when authenticated */}
      <Route
        path="/*"
        element={
          user ? (
            <AuthenticatedShell>
              <Routes>
                <Route path="/" element={<RealDashboard />} />
                <Route path="/chat" element={<ExperiencePage><RealChatPage /></ExperiencePage>} />
                <Route path="/catch-up" element={<ExperiencePage><RealCatchUpPage /></ExperiencePage>} />
                <Route path="/assistant" element={<ExperiencePage><FamilyAssistantPage /></ExperiencePage>} />
                <Route path="/activities" element={<ExperiencePage><ActivitiesPage /></ExperiencePage>} />
                <Route path="/games" element={<ExperiencePage><GamesPage /></ExperiencePage>} />
                <Route path="/games/:sessionId" element={<ExperiencePage><GamesPage /></ExperiencePage>} />
                <Route path="/tasks" element={<ExperiencePage><TasksPage /></ExperiencePage>} />
                <Route path="/members" element={<ExperiencePage><FamilyMembersPage /></ExperiencePage>} />
                <Route path="/families/new" element={<ExperiencePage><CreateFamilyPage /></ExperiencePage>} />
                <Route path="/profile" element={<ExperiencePage><ProfilePage /></ExperiencePage>} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </AuthenticatedShell>
          ) : location.pathname === "/" ? (
            <HomePage />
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
  const queryClient = useQueryClient();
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

  const conversationsQuery = useQuery({
    queryKey: ["real-conversations"],
    queryFn: listMyConversations,
  });

  const totalUnread = (conversationsQuery.data ?? []).reduce((sum, c) => sum + c.unread_count, 0);
  const families = familiesQuery.data ?? [];
  const activeFamily: Family | null =
    families.find((f) => f.id === activeFamilyId) ?? families[0] ?? null;

  function prefetchRoute(path: string) {
    if (path === "/chat") {
      void loadRealChatPage();
      void queryClient.prefetchQuery({ queryKey: ["real-conversations"], queryFn: listMyConversations, staleTime: 60_000 });
      void queryClient.prefetchQuery({ queryKey: ["my-contacts"], queryFn: () => listMyContacts(), staleTime: 60_000 });
    } else if (path === "/assistant") {
      void loadFamilyAssistantPage();
      void queryClient.prefetchQuery({ queryKey: ["my-contacts"], queryFn: () => listMyContacts(), staleTime: 60_000 });
    } else if (path === "/games") {
      void loadGamesPage();
      if (activeFamily?.id) {
        void queryClient.prefetchQuery({ queryKey: ["game-sessions", activeFamily.id], queryFn: () => listGameSessions(activeFamily.id), staleTime: 60_000 });
      }
    } else if (path === "/activities") {
      void loadActivitiesPage();
      if (activeFamily?.id) {
        void queryClient.prefetchQuery({ queryKey: ["family-activities", activeFamily.id], queryFn: () => listFamilyActivities(activeFamily.id), staleTime: 60_000 });
      }
    } else if (path === "/catch-up") {
      void loadRealCatchUpPage();
    } else if (path === "/families/new") {
      void loadCreateFamilyPage();
    }
  }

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
    (location.pathname === "/join" ? "Join Group" : "Workspace");

  useEffect(() => {
    if (!mobileNavOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") closeMobileNav();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileNavOpen, closeMobileNav]);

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
              <strong>{activeFamily ? activeFamily.name : "No group yet"}</strong>
              <small>
                {activeFamily
                  ? `${activeFamily.kind === "friends" ? "Friends" : "Family"} · ${activeFamily.member_count} members`
                  : "Create or join"}
              </small>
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
                  <small>{fam.kind === "friends" ? "friends" : "family"}</small>
                </button>
              ))}
              <Link to="/families/new" className="switcher-action">
                <Plus size={14} /> Create a group
              </Link>
              <Link to="/join" className="switcher-action">
                <UsersRound size={14} /> Join with invite
              </Link>
            </div>
          )}
        </div>

        <div className="sidebar-label">YOUR SPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          {[
            { title: "Workspace", paths: ["/", "/chat", "/catch-up", "/assistant"] },
            { title: "Create & play", paths: ["/activities", "/games", "/tasks"] },
            { title: "Manage", paths: ["/members", "/families/new", "/profile"] },
          ].map((group) => (
            <div className="nav-group" key={group.title}>
              <div className="nav-group-title">{group.title}</div>
              {realNavigation.filter(item => group.paths.includes(item.path)).map(({ label, path, icon: Icon, showUnread, accent }) => (
            <NavLink
              key={path}
              to={path}
              end={path === "/"}
              onMouseEnter={() => prefetchRoute(path)}
              onFocus={() => prefetchRoute(path)}
              onClick={() => { closeMobileNav(); setSwitcherOpen(false); }}
              className={({ isActive }) => `nav-link ${isActive ? "nav-link-active" : ""} ${accent ? "nav-link-accent" : ""}`}
            >
              <Icon size={19} strokeWidth={1.8} />
              <span>{label}</span>
              {showUnread && totalUnread > 0 && (
                <span className="nav-badge">{totalUnread > 99 ? "99+" : totalUnread}</span>
              )}
              {accent && <span className="nav-sparkle"><Sparkles size={14} /></span>}
            </NavLink>
              ))}
            </div>
          ))}
        </nav>

        {profile?.is_demo_account && (
          <div style={{ marginTop: 8 }}>
            <NavLink
              to="/demo"
              onClick={() => { closeMobileNav(); setSwitcherOpen(false); }}
              className={({ isActive }) => `nav-link ${isActive ? "nav-link-active" : ""}`}
            >
              <Users size={19} strokeWidth={1.8} />
              <span>Explore Demo</span>
            </NavLink>
          </div>
        )}

        <div className="sidebar-members">
          <div className="sidebar-label">
            MEMBERS ({members.length})
            <Link to="/members" aria-label="Manage or invite members">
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
          <button type="button" className="sidebar-mobile-signout" onClick={handleSignOut}>
            <LogOut size={17} aria-hidden="true" /> Sign out
          </button>
          <div className="privacy-note"><Heart size={15} /> Private &amp; encrypted</div>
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
          <button className="icon-button mobile-menu" aria-label="Open navigation menu" aria-expanded={mobileNavOpen} onClick={toggleMobileNav}>
            <Menu size={21} />
          </button>
          <Link to="/" className="mobile-brand" aria-label="MyFamily home">
            <span className="brand-mark"><Heart size={17} fill="currentColor" /></span>
            <span>my family</span>
          </Link>
          <div className="breadcrumb">
            <span>{activeFamily ? activeFamily.name : "My Family"}</span>
            <ChevronRight size={14} />
            <strong>{routeLabel}</strong>
          </div>
          <div className="topbar-actions">
            <Link to="/assistant" className="topbar-ai-pill surface-3d">
              <Sparkles size={13} aria-hidden="true" />
              <span>AI Companion</span>
            </Link>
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

        <div className={`page-container ${location.pathname === "/chat" ? "page-container-chat" : ""}`}>
          {children}
        </div>

        <nav className="mobile-bottom-nav" aria-label="Mobile quick navigation">
          <NavLink to="/" end className={({ isActive }) => `mobile-bottom-link ${isActive ? "mobile-bottom-active" : ""}`}>
            <Home size={18} />
            <span>Home</span>
          </NavLink>
          <NavLink to="/chat" className={({ isActive }) => `mobile-bottom-link ${isActive ? "mobile-bottom-active" : ""}`}>
            <span className="mobile-bottom-icon-wrap">
              <MessageCircle size={18} />
              {totalUnread > 0 && <span className="mobile-bottom-badge" aria-label={`${totalUnread} unread`}>{totalUnread > 99 ? "99+" : totalUnread}</span>}
            </span>
            <span>Chat</span>
          </NavLink>
          <NavLink to="/assistant" className={({ isActive }) => `mobile-bottom-link mobile-bottom-ai ${isActive ? "mobile-bottom-active" : ""}`}>
            <Sparkles size={18} />
            <span>Assistant</span>
          </NavLink>
          <NavLink to="/games" className={({ isActive }) => `mobile-bottom-link ${isActive ? "mobile-bottom-active" : ""}`}>
            <Gamepad2 size={18} />
            <span>Games</span>
          </NavLink>
          <NavLink to="/activities" className={({ isActive }) => `mobile-bottom-link ${isActive ? "mobile-bottom-active" : ""}`}>
            <CalendarDays size={18} />
            <span>Activities</span>
          </NavLink>
        </nav>
      </main>
      <Suspense fallback={null}><FloatingCompanion /></Suspense>
    </div>
  );
}

function RealDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const setActiveFamilyId = useUiStore((state) => state.setActiveFamilyId);

  const profileQuery = useQuery({ queryKey: ["my-profile"], queryFn: getMyProfile });
  const familiesQuery = useQuery({ queryKey: ["families"], queryFn: listFamilies });
  const conversationsQuery = useQuery({ queryKey: ["real-conversations"], queryFn: listMyConversations });

  const families = familiesQuery.data ?? [];
  const familyGroups = families.filter((f) => (f.kind ?? "family") === "family");
  const friendsGroups = families.filter((f) => f.kind === "friends");
  const conversations = conversationsQuery.data ?? [];
  const totalUnread = conversations.reduce((sum, c) => sum + c.unread_count, 0);

  const displayName =
    profileQuery.data?.full_name ||
    (user?.user_metadata?.full_name as string | undefined) ||
    user?.email?.split("@")[0] ||
    "Friend";

  return (
    <div className="real-dashboard">
      <div className="welcome-row">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> YOUR PRIVATE WORKSPACE</div>
          <h1>{new Date().getHours() < 12 ? "Good morning" : new Date().getHours() < 17 ? "Good afternoon" : "Good evening"}, {displayName.split(" ")[0]}</h1>
          <p className="welcome-subtitle">
            {families.length} {families.length === 1 ? "group" : "groups"} · {totalUnread} unread{" "}
            {totalUnread === 1 ? "message" : "messages"}
          </p>
        </div>
        <div className="form-actions">
          <Link to="/chat" className="button button-dark">
            <MessageCircle size={16} /> Open Messages
          </Link>
          <Link to="/families/new" className="button button-outline">
            <Plus size={16} /> New group
          </Link>
        </div>
      </div>

      <section className="dashboard-feature" aria-labelledby="dashboard-feature-title">
        <div className="dashboard-feature-copy">
          <div className="feature-kicker"><Sparkles size={15} aria-hidden="true" /> YOUR AI COMPANION</div>
          <h2 id="dashboard-feature-title">Bring your circle together.</h2>
          <p>
            {totalUnread > 0
              ? `You have ${totalUnread} unread messages across your groups. Catch up, plan something or start a shared story.`
              : "Plan a gathering, play a game or start a shared story with your companion."}
          </p>
          <Link to="/assistant" className="button feature-cta">
            Ask your companion <ArrowRight size={17} aria-hidden="true" />
          </Link>
        </div>
        <CircleArtwork />
      </section>

      <section className="dashboard-shortcuts" aria-label="Quick actions">
        {[
          { title: "Play a game", detail: "Multiplayer rooms", path: "/games", icon: Gamepad2, tone: "sage" },
          { title: "Plan an activity", detail: "Ideas and voting", path: "/activities", icon: CalendarDays, tone: "coral" },
          { title: "Catch up", detail: "Summarize chats", path: "/catch-up", icon: MessageCircle, tone: "gold" },
          { title: "Write a story", detail: "Create together", path: "/assistant", icon: Sparkles, tone: "lilac" },
        ].map(({ title, detail, path, icon: Icon, tone }) => (
          <Link key={title} to={path} className={`dashboard-shortcut shortcut-${tone}`}
            state={title === "Write a story" ? { openStories: true } : undefined}
            >
            <span className="shortcut-icon"><Icon size={22} strokeWidth={1.7} aria-hidden="true" /></span>
            <span className="shortcut-copy"><strong>{title}</strong><small>{detail}</small></span>
            <ArrowRight size={16} className="shortcut-arrow" aria-hidden="true" />
          </Link>
        ))}
      </section>

      <div className="dashboard-section-heading"><div><span className="section-overline">YOUR WORKSPACE</span><h2>At a glance</h2></div></div>
      <div className="dashboard-grid">
        <section className="panel form-panel">
          <div className="panel-heading">
            <div><h3>Family Groups ({familyGroups.length})</h3></div>
            <Link to="/families/new" className="text-link">Create <Plus size={13} /></Link>
          </div>
          {familyGroups.length === 0 ? (
            <p className="muted-copy" style={{ marginTop: 12 }}>No family groups yet.</p>
          ) : (
            <div className="member-cards">
              {familyGroups.map((fg) => (
                <button
                  key={fg.id}
                  type="button"
                  className="member-card-row surface-3d"
                  style={{ width: "100%", textAlign: "left", cursor: "pointer" }}
                  onClick={() => {
                    setActiveFamilyId(fg.id);
                    navigate("/members");
                  }}
                >
                  <div className="family-monogram">{fg.name.charAt(0).toUpperCase()}</div>
                  <div className="member-card-copy">
                    <strong>{fg.name}</strong>
                    <span>{fg.member_count} members · {fg.role}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="panel form-panel">
          <div className="panel-heading">
            <div><h3>Friends Groups ({friendsGroups.length})</h3></div>
            <Link to="/families/new" className="text-link">Create <Plus size={13} /></Link>
          </div>
          {friendsGroups.length === 0 ? (
            <p className="muted-copy" style={{ marginTop: 12 }}>No friends groups yet.</p>
          ) : (
            <div className="member-cards">
              {friendsGroups.map((fg) => (
                <button
                  key={fg.id}
                  type="button"
                  className="member-card-row surface-3d"
                  style={{ width: "100%", textAlign: "left", cursor: "pointer" }}
                  onClick={() => {
                    setActiveFamilyId(fg.id);
                    navigate("/members");
                  }}
                >
                  <div className="family-monogram" style={{ background: "#c8795e" }}>{fg.name.charAt(0).toUpperCase()}</div>
                  <div className="member-card-copy">
                    <strong>{fg.name}</strong>
                    <span>{fg.member_count} members · {fg.role}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="panel form-panel">
          <div className="panel-heading">
            <div><h3>Recent Conversations</h3></div>
            <Link to="/chat" className="text-link">See all <ArrowRight size={13} /></Link>
          </div>
          {conversations.length === 0 ? (
            <p className="muted-copy" style={{ marginTop: 12 }}>No conversations yet.</p>
          ) : (
            <div className="conversation-list">
              {conversations.slice(0, 4).map((conv) => (
                <button
                  key={conv.id}
                  type="button"
                  className="conversation-row conversation-row-btn"
                  onClick={() => navigate(`/chat?conv=${encodeURIComponent(conv.id)}`)}
                >
                  <div className={`conversation-icon ${conv.kind === "group" ? "conversation-family" : "conversation-parents"}`}>
                    {conv.kind === "group" ? <UsersRound size={17} /> : <Heart size={16} />}
                  </div>
                  <div className="conversation-copy">
                    <strong>{conv.title}</strong>
                    <span>{conv.last_message?.content || "No messages yet"}</span>
                  </div>
                  <div className="conversation-meta">
                    {conv.unread_count > 0 && <b>{conv.unread_count}</b>}
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="panel form-panel">
          <div className="panel-heading">
            <div><h3>Profile &amp; Quick Actions</h3></div>
          </div>
          <div className="auth-form" style={{ marginTop: 12 }}>
            <div className="member-card-row">
              <div className="avatar avatar-profile">{displayName.charAt(0).toUpperCase()}</div>
              <div className="member-card-copy">
                <strong>{displayName}</strong>
                <span>{profileQuery.data?.username ? `@${profileQuery.data.username}` : profileQuery.data?.email}</span>
              </div>
            </div>
            <Link to="/members" className="button button-outline">Manage members &amp; invites</Link>
            <Link to="/profile" className="button button-outline">Edit profile &amp; settings</Link>
          </div>
        </section>
      </div>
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

export default App;
