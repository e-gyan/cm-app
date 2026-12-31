import React, { useState, useEffect, useMemo, useCallback, lazy, Suspense } from "react";
import { subscribeToData, subscribeSyncStatus, loadData, getInstantData, markNotificationRead, clearNotifications, recordActivityNotification, flushPendingWrites, resetDemoData, clearAllCachedPii } from "./services/storageService";
import { subscribeCoherence } from "./services/coherenceEngine";
import { isDemoMode } from "./services/demoData";
import { sanitizeUserForStorage } from "./services/securityService";
import { verifyPasscode } from "./services/storageService";
import { AppData, Church, Member, MemberStatus, MemberType, Role, Notification as AppNotification, ShareableComponentLink } from "./types";
import Login from "./components/Login";
import { hasRoleFeature, hasRoleSubfeature } from "./lib/permissions";
import { applyTheme } from "./lib/theme";
import {
  LayoutDashboard,
  CalendarCheck,
  Users,
  Share2,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  Building2,
  UserCog,
  LogOut,
  Loader2,
  RefreshCw,
  Zap,
  ChevronDown,
  Bell,
  Check,
  HeartHandshake,
  PieChart,
  Settings as SettingsIcon,
  Maximize,
  Minimize,
  Tag,
  Smartphone,
  Download,
} from "lucide-react";
import { DEFAULT_SETTINGS } from "./constants";
import { matchesScope, getScopeDisplayLabel, formatMemberDisplayName, getEffectiveChurchConfigs } from "./lib/teacherDivision";
import { APP_VERSION } from "./version";
import { ModalPortal } from "./components/ModalPortal";
import { SmoothHorizontalMenu } from "./components/SmoothHorizontalMenu";
import { AppLogoSlot } from "./components/AppLogoSlot";
import { FestiveAmbientOverlay } from "./components/FestiveAmbientOverlay";
import {
  resolveActiveFestiveTheme,
  getEffectiveFestiveConfig,
  applyFestiveCssVariables,
} from "./lib/festiveSeasons";
import { SUITE_APPS } from "./config/suiteApps";
import {
  AppSuiteSwitcherButton,
  SuiteLauncherView,
  ExternalAppFrame,
  ActiveSuiteView,
} from "./components/AppSuiteSwitcher";

// Route-level lazy loaders (each major module loads as its own async chunk on demand)
const loadDashboard = () => import("./components/Dashboard");
const loadAttendanceTaker = () => import("./components/AttendanceTaker");
const loadMembersList = () => import("./components/MembersList");
const loadOutreachHub = () => import("./components/OutreachHub");
const loadAnalyticsHub = () => import("./components/AnalyticsHub");
const loadFinances = () => import("./components/Finances");
const loadReportExport = () => import("./components/ReportExport");
const loadSettings = () => import("./components/Settings");

const Dashboard = lazy(loadDashboard);
const AttendanceTaker = lazy(loadAttendanceTaker);
const MembersList = lazy(loadMembersList);
const OutreachHub = lazy(loadOutreachHub);
const AnalyticsHub = lazy(loadAnalyticsHub);
const Finances = lazy(loadFinances);
const ReportExport = lazy(loadReportExport);
const Settings = lazy(loadSettings);
const ChangelogModal = lazy(() =>
  import("./components/ChangelogModal").then((m) => ({ default: m.ChangelogModal })),
);

const ViewLoadingFallback: React.FC = () => (
  <div className="w-full min-h-[300px] flex flex-col items-center justify-center gap-3 p-8 text-slate-400 animate-in fade-in duration-150">
    <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shadow-xs border border-indigo-100">
      <Loader2 size={20} className="animate-spin" />
    </div>
    <span className="text-xs font-bold tracking-wide text-slate-500">Loading module...</span>
  </div>
);

/**
 * Lightweight zero-dependency SVG sparkline for the header trend indicator.
 * Avoids pulling Recharts/D3 into the root application chunk.
 */
const MiniTrendSparkline: React.FC<{ data: Array<{ count: number }> }> = ({ data }) => {
  if (!data || data.length === 0) return null;
  const width = 80;
  const height = 28;
  const pad = 3;
  const values = data.map((d) => Number(d.count) || 0);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = maxVal - minVal || 1;
  const points = values.map((v, idx) => {
    const x =
      values.length === 1
        ? width / 2
        : pad + (idx / (values.length - 1)) * (width - pad * 2);
    const y = height - pad - ((v - minVal) / span) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-full overflow-visible"
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke="#4f46e5"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points.join(" ")}
      />
    </svg>
  );
};

enum View {
  DASHBOARD = "Dashboard",
  ATTENDANCE = "Attendance",
  MEMBERS = "People Hub",
  OUTREACH = "Outreach",
  ANALYTICS = "Analytics",
  FINANCES = "Finances",
  EXPORT = "Reports",
  SETTINGS = "Settings", // New View Enum
}

const prefetchView = (view: View) => {
  switch (view) {
    case View.DASHBOARD:
      loadDashboard().catch(() => {});
      break;
    case View.ATTENDANCE:
      loadAttendanceTaker().catch(() => {});
      break;
    case View.MEMBERS:
      loadMembersList().catch(() => {});
      break;
    case View.OUTREACH:
      loadOutreachHub().catch(() => {});
      break;
    case View.ANALYTICS:
      loadAnalyticsHub().catch(() => {});
      break;
    case View.FINANCES:
      loadFinances().catch(() => {});
      break;
    case View.EXPORT:
      loadReportExport().catch(() => {});
      break;
    case View.SETTINGS:
      loadSettings().catch(() => {});
      break;
  }
};

const App: React.FC = () => {
  const [data, setData] = useState<AppData>(() => getInstantData());
  const [currentView, setCurrentView] = useState<View>(() => {
    const saved = sessionStorage.getItem("currentView");
    return (saved as View) || View.DASHBOARD;
  });

  const [visitedViews, setVisitedViews] = useState<Set<View>>(
    () => new Set([currentView]),
  );

  // Exact Scroll Position Preservation across views and actions
  const mainScrollRef = React.useRef<HTMLDivElement>(null);
  const scrollPositionsMap = React.useRef<Record<string, number>>(
    (() => {
      try {
        const raw = sessionStorage.getItem("cm_view_scroll_positions");
        return raw ? JSON.parse(raw) : {};
      } catch {
        return {};
      }
    })()
  );

  useEffect(() => {
    sessionStorage.setItem("currentView", currentView);
    setVisitedViews((prev) => {
      if (prev.has(currentView)) return prev;
      const next = new Set(prev);
      next.add(currentView);
      return next;
    });
  }, [currentView]);

  // GLOBAL CONTEXT STATE
  const [currentUser, setCurrentUser] = useState<Member | null>(null);
  const [activeChurch, setActiveChurch] = useState<Church>(() => {
    const saved = sessionStorage.getItem("activeChurch");
    return (saved as Church) || "CM";
  });
  const [activeBranchId, setActiveBranchId] = useState<string>(() => {
    return sessionStorage.getItem("activeBranchId") || "";
  });

  useEffect(() => {
    sessionStorage.setItem("activeChurch", activeChurch);
  }, [activeChurch]);

  useEffect(() => {
    sessionStorage.setItem("activeBranchId", activeBranchId);
    // When branch changes, we must refresh the data to re-filter it
    refreshData();
  }, [activeBranchId]);

  const normalizeOrgToken = (val?: string): string =>
    (val || "").trim().toLowerCase().replace(/\s+hq$/i, "");

  const findOrgBranch = useCallback(
    (branchVal?: string) => {
      if (!branchVal) return undefined;
      const raw = branchVal.trim();
      const rawLower = raw.toLowerCase();
      const rawNorm = normalizeOrgToken(raw);
      const allBranches =
        data.settings?.organization?.zones?.flatMap((z) => z.branches || []) || [];
      return allBranches.find(
        (b) =>
          b.id === raw ||
          b.name.trim().toLowerCase() === rawLower ||
          (rawNorm.length > 0 && normalizeOrgToken(b.name) === rawNorm)
      );
    },
    [data.settings?.organization]
  );

  const findOrgZone = useCallback(
    (zoneVal?: string, fallbackBranchVal?: string) => {
      const zones = data.settings?.organization?.zones || [];
      if (zoneVal) {
        const raw = zoneVal.trim().replace(/^ZONE:/i, "");
        const rawLower = raw.toLowerCase();
        const direct = zones.find(
          (z) => z.id === raw || z.name.trim().toLowerCase() === rawLower
        );
        if (direct) return direct;
      }
      if (fallbackBranchVal) {
        const matchedBranch = findOrgBranch(fallbackBranchVal);
        if (matchedBranch) {
          return zones.find((z) =>
            (z.branches || []).some((b) => b.id === matchedBranch.id || b.name === matchedBranch.name)
          );
        }
      }
      return undefined;
    },
    [data.settings?.organization, findOrgBranch]
  );

  const resolveDefaultScopeForUser = useCallback(
    (user: Member | null) => {
      if (!user) return "ALL";
      const role = user.role || "";
      const normName = (user.name || "").trim().toLowerCase();
      const isCentral =
        role === "SUPER_ADMIN" ||
        role === "ADMIN" ||
        role === "DIRECTORATE_HEAD" ||
        normName === "emmanuel gyan" ||
        normName === "admin" ||
        normName === "main admin";

      if (role === "ZONAL_HEAD") {
        const z = findOrgZone(user.zoneId, user.branchId);
        if (z) return `ZONE:${z.id}`;
        const b = findOrgBranch(user.branchId);
        return b ? b.id || b.name : user.branchId || "ALL";
      }

      if (role === "BRANCH_COORDINATOR") {
        const b = findOrgBranch(user.branchId);
        return b ? b.id || b.name : user.branchId || "";
      }

      if (isCentral) {
        if (user.branchId) {
          const b = findOrgBranch(user.branchId);
          if (b) return b.id || b.name;
        }
        if (user.zoneId) {
          const z = findOrgZone(user.zoneId);
          if (z) return `ZONE:${z.id}`;
        }
        return "ALL";
      }

      const b = findOrgBranch(user.branchId);
      return b ? b.id || b.name : user.branchId || "";
    },
    [findOrgBranch, findOrgZone]
  );

  // Keep currentUser synced with live member updates (role, zoneId, branchId, assignedChurch)
  useEffect(() => {
    if (!currentUser || !data.members || data.members.length === 0) return;
    const live = data.members.find((m) => m.id === currentUser.id);
    if (!live) return;
    const changed =
      live.role !== currentUser.role ||
      live.zoneId !== currentUser.zoneId ||
      live.branchId !== currentUser.branchId ||
      live.assignedChurch !== currentUser.assignedChurch ||
      live.type !== currentUser.type ||
      live.name !== currentUser.name;
    if (changed) {
      const safeLive = sanitizeUserForStorage(live);
      setCurrentUser(safeLive);
      try {
        sessionStorage.setItem("currentUser", JSON.stringify(safeLive));
        localStorage.setItem("cmd_current_user", JSON.stringify(safeLive));
      } catch {}
    }
  }, [data.members, currentUser]);

  // Reconcile and enforce activeBranchId per user role and live organization structure
  useEffect(() => {
    const zones = data.settings?.organization?.zones || [];
    if (zones.length === 0) return;

    const role = currentUser?.role || "";
    const normName = (currentUser?.name || "").trim().toLowerCase();
    const isCentral =
      role === "SUPER_ADMIN" ||
      role === "ADMIN" ||
      role === "DIRECTORATE_HEAD" ||
      normName === "emmanuel gyan" ||
      normName === "admin" ||
      normName === "main admin";

    // 1. Zonal Head: must stay within their assigned zone (either ZONE:<id> or one of its branches)
    if (currentUser && role === "ZONAL_HEAD") {
      const userZone = findOrgZone(currentUser.zoneId, currentUser.branchId);
      if (userZone) {
        const zoneScope = `ZONE:${userZone.id}`;
        if (activeBranchId === zoneScope) return;
        const matchedBranchInZone = (userZone.branches || []).find((b) => {
          const matched = findOrgBranch(activeBranchId);
          return matched && (matched.id === b.id || matched.name === b.name);
        });
        if (matchedBranchInZone) {
          const canonical = matchedBranchInZone.id || matchedBranchInZone.name;
          if (activeBranchId !== canonical) setActiveBranchId(canonical);
          return;
        }
        setActiveBranchId(zoneScope);
        return;
      }
    }

    // 2. Branch Coordinator: strictly locked to their assigned branch (canonical id/name)
    if (currentUser && role === "BRANCH_COORDINATOR") {
      const userBranch = findOrgBranch(currentUser.branchId);
      if (userBranch) {
        const canonical = userBranch.id || userBranch.name;
        if (activeBranchId !== canonical) setActiveBranchId(canonical);
        return;
      }
    }

    // 3. Central Leadership (Super Admin, Admin, Directorate Head)
    if (currentUser && isCentral) {
      if (!activeBranchId) {
        setActiveBranchId(resolveDefaultScopeForUser(currentUser));
        return;
      }
      if (activeBranchId === "ALL") return;
      if (activeBranchId.startsWith("ZONE:")) {
        const z = findOrgZone(activeBranchId);
        if (!z) {
          setActiveBranchId("ALL");
        } else if (activeBranchId !== `ZONE:${z.id}`) {
          setActiveBranchId(`ZONE:${z.id}`);
        }
        return;
      }
      const b = findOrgBranch(activeBranchId);
      if (!b) {
        setActiveBranchId("ALL");
      } else {
        const canonical = b.id || b.name;
        if (activeBranchId !== canonical) setActiveBranchId(canonical);
      }
      return;
    }

    // 4. Other roles (Shepherd / Volunteer): canonicalize branch if set
    if (activeBranchId && activeBranchId !== "ALL" && !activeBranchId.startsWith("ZONE:")) {
      const b = findOrgBranch(activeBranchId);
      if (b) {
        const canonical = b.id || b.name;
        if (activeBranchId !== canonical) setActiveBranchId(canonical);
      }
    }
  }, [
    data.settings?.organization,
    currentUser,
    activeBranchId,
    findOrgBranch,
    findOrgZone,
    resolveDefaultScopeForUser,
  ]);

  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSynced, setLastSynced] = useState<Date | null>(null);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [festiveBannerDismissed, setFestiveBannerDismissed] = useState(false);

  const effectiveFestiveCfg = useMemo(
    () => getEffectiveFestiveConfig(data.settings?.festiveTheme),
    [data.settings?.festiveTheme],
  );
  const activeFestiveTheme = useMemo(
    () => resolveActiveFestiveTheme(effectiveFestiveCfg),
    [effectiveFestiveCfg],
  );

  useEffect(() => {
    applyFestiveCssVariables(activeFestiveTheme);
  }, [activeFestiveTheme]);

  // Keep custom uploaded app logo synchronized across devices and AppLogoSlot instances
  useEffect(() => {
    try {
      const cloudLogo = data.settings?.customAppLogoUrl;
      if (cloudLogo) {
        localStorage.setItem("cm_app_custom_logo", cloudLogo);
      } else if (data.settings && "customAppLogoUrl" in data.settings) {
        localStorage.removeItem("cm_app_custom_logo");
      }
      window.dispatchEvent(new Event("appLogoUpdated"));
    } catch {
      // Ignore storage quota errors
    }
  }, [data.settings?.customAppLogoUrl]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isChangelogOpen, setIsChangelogOpen] = useState(false);
  const [liveAlertToast, setLiveAlertToast] = useState<{
    id: string;
    title: string;
    body: string;
    isOffline: boolean;
  } | null>(null);
  const hasSeededNotifsRef = React.useRef<boolean>(false);
  const alertToastTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const triggerMobileFriendlyAlert = useCallback(async (title: string, body: string) => {
    if (typeof window === "undefined") return;
    const isOffline = navigator.onLine === false;

    // 1. Always show in-app foreground alert banner (works online & offline while app is open)
    setLiveAlertToast({
      id: `${Date.now()}-${Math.random()}`,
      title,
      body,
      isOffline,
    });
    if (alertToastTimerRef.current) clearTimeout(alertToastTimerRef.current);
    alertToastTimerRef.current = setTimeout(() => {
      setLiveAlertToast(null);
    }, 7500);

    // 2. Gentle mobile haptic vibration when supported
    try {
      if ("vibrate" in navigator && typeof navigator.vibrate === "function") {
        navigator.vibrate([140, 60, 140]);
      }
    } catch {}

    // 3. OS / Device Notification via Service Worker (works on mobile PWAs while open AND offline)
    if ("Notification" in window && Notification.permission === "granted") {
      try {
        if ("serviceWorker" in navigator) {
          const reg = await navigator.serviceWorker.ready;
          await reg.showNotification(title, {
            body,
            icon: "/icon-192.svg",
            badge: "/icon-192.svg",
            tag: `cm-alert-${title}`,
          });
          return;
        }
        new Notification(title, { body, icon: "/icon-192.svg" });
      } catch (e) {
        console.warn("Could not dispatch device notification:", e);
      }
    }
  }, []);
  const [activeSuiteApp, setActiveSuiteApp] = useState<ActiveSuiteView>("cm-app");
  const [deferredPwaPrompt, setDeferredPwaPrompt] = useState<any>(null);
  const [isPwaInstalled, setIsPwaInstalled] = useState<boolean>(false);
  const [showIosInstallModal, setShowIosInstallModal] = useState<boolean>(false);

  // Restore exact scroll position whenever returning to a view or suite app
  const activeScrollKey = activeSuiteApp === "cm-app" ? currentView : activeSuiteApp;
  useEffect(() => {
    const el = mainScrollRef.current;
    if (!el) return;
    const savedTop = scrollPositionsMap.current[activeScrollKey] ?? 0;
    requestAnimationFrame(() => {
      if (mainScrollRef.current) {
        mainScrollRef.current.scrollTo({
          top: savedTop,
          behavior: "instant" as ScrollBehavior,
        });
      }
    });
  }, [activeScrollKey]);

  const isIosDevice = useMemo(() => {
    if (typeof window === "undefined") return false;
    return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
  }, []);

  // Register PWA Service Worker & Install Prompt Listener
  useEffect(() => {
    if (typeof window === "undefined") return;

    const isStandalone =
      window.matchMedia?.("(display-mode: standalone)")?.matches ||
      (window.navigator as any).standalone === true;
    setIsPwaInstalled(isStandalone);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js")
        .catch((err) => console.warn("SW registration skipped:", err));
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPwaPrompt(e);
    };

    const handleAppInstalled = () => {
      setIsPwaInstalled(true);
      setDeferredPwaPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const handleInstallPwaClick = async () => {
    if (deferredPwaPrompt) {
      deferredPwaPrompt.prompt();
      const choice = await deferredPwaPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setDeferredPwaPrompt(null);
      }
    } else if (isIosDevice && !isPwaInstalled) {
      setShowIosInstallModal(true);
    }
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      sessionStorage.setItem("userExitedFullscreen", "false");
      document.documentElement.requestFullscreen().catch((err) => {
        console.error(`Error attempting to enable fullscreen: ${err.message}`);
      });
    } else {
      sessionStorage.setItem("userExitedFullscreen", "true");
      document.exitFullscreen().catch((err) => {
        console.error(`Error attempting to disable fullscreen: ${err.message}`);
      });
    }
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };

    document.addEventListener("fullscreenchange", handleFullscreenChange);

    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
    };
  }, []);

  const [isSidebarCollapsed, setSidebarCollapsed] = useState(() => {
    const savedState = sessionStorage.getItem("sidebarState");
    return savedState !== null ? JSON.parse(savedState) : true;
  });

  useEffect(() => {
    const colorName = data.settings.themeColors?.[activeChurch] || "indigo";
    applyTheme(colorName);
  }, [activeChurch, data.settings.themeColors]);

  useEffect(() => {
    sessionStorage.setItem("sidebarState", JSON.stringify(isSidebarCollapsed));
  }, [isSidebarCollapsed]);

  // Initial load & Session Restore
  useEffect(() => {
    let unsubscribeRealtime: (() => void) | undefined;

    const init = async () => {
      // 1. Load local cache immediately to avoid any startup delay
      refreshData();

      // Auto-sign-in when viewing the public /demo link
      if (isDemoMode()) {
        const demoData = getInstantData();
        const demoAdmin = demoData.members.find((m) => m.id === "demo-admin-1") || demoData.members[0];
        if (demoAdmin) {
          setCurrentUser(demoAdmin);
          setActiveBranchId("ALL");
          setActiveChurch("CM");
        }
        setSyncStatus("Demo Sandbox");
        setIsLoading(false);
        return;
      }

      const savedUserRaw = sessionStorage.getItem("currentUser") || localStorage.getItem("cmd_current_user");
      if (savedUserRaw) {
        try {
          const savedUser = JSON.parse(savedUserRaw);
          if (savedUser && savedUser.id) {
            setCurrentUser(savedUser);
            const initialScope = resolveDefaultScopeForUser(savedUser);
            if (initialScope) {
              setActiveBranchId(initialScope);
            }
            if (savedUser.role === "TEACHER") {
              setActiveChurch(savedUser.assignedChurch as Church);
            } else if (savedUser.role === "BRANCH_COORDINATOR" || savedUser.role === "ZONAL_HEAD") {
              setActiveChurch("All");
            } else {
              setActiveChurch("CM");
            }
          }
        } catch (e) {
          console.warn("Failed to parse saved user", e);
        }
      }
      setIsLoading(false);

      // 2. Start streaming and background syncing in parallel
      try {
        unsubscribeRealtime = () => {};
      } catch (e) {
        console.warn("Realtime sync listener failed to initialize", e);
      }

      Promise.resolve({ success: true })
        .then((result) => {
          if (result && result.success) {
            setLastSynced(new Date());
            setSyncStatus("Cloud Synced");
          } else {
            setSyncStatus("Offline Mode");
          }
        })
        .catch((e) => {
          console.warn("Background initial cloud sync failed", e);
          setSyncStatus("Sync Error");
        });
    };

    init();

    // Subscribe to background data changes and update state immediately with fresh reference
    const unsubData = subscribeToData((freshData) => {
      setData({ ...freshData });
    });

    // Subscribe to real Firestore write confirmation status (never falsely claiming synced on failed writes)
    const unsubSyncStatus = subscribeSyncStatus((info) => {
      if (isDemoMode()) return;
      if (info.state === "SAVING") {
        setSyncStatus("Saving...");
        setSyncError(null);
      } else if (info.state === "SYNCED") {
        setSyncStatus("Cloud Synced");
        setSyncError(null);
        if (info.lastSyncedAt) setLastSynced(new Date(info.lastSyncedAt));
      } else if (info.state === "OFFLINE_QUEUED") {
        setSyncStatus("Offline (Queued)");
        setSyncError(null);
      } else if (info.state === "ERROR") {
        setSyncStatus("Retrying Save...");
        setSyncError(info.errorMessage || "Save retrying");
      }
    });

    // Cross-component coherence listener: propagate any domain mutation across all views immediately
    const unsubCoherence = subscribeCoherence((evt) => {
      if (evt.data) {
        setData({ ...evt.data });
      }
    });

    // Reflect branch renames immediately in activeBranchId and currentUser across the whole UI
    const handleBranchRenamed = (evt: Event) => {
      const detail = (evt as CustomEvent<{ oldBranchId?: string; oldName?: string; newName?: string }>).detail;
      if (!detail?.newName) return;
      const matchesOld = (val?: string) => {
        if (!val) return false;
        const v = val.trim().toLowerCase();
        return (
          (detail.oldBranchId && v === detail.oldBranchId.trim().toLowerCase()) ||
          (detail.oldName && v === detail.oldName.trim().toLowerCase())
        );
      };
      setActiveBranchId((prev) => (matchesOld(prev) ? detail.newName! : prev));
      setCurrentUser((prev) =>
        prev && matchesOld(prev.branchId) ? { ...prev, branchId: detail.newName! } : prev,
      );
    };
    window.addEventListener("branchRenamed", handleBranchRenamed);

    return () => {
      if (unsubscribeRealtime) unsubscribeRealtime();
      unsubData();
      unsubSyncStatus();
      unsubCoherence();
      window.removeEventListener("branchRenamed", handleBranchRenamed);
    };
  }, []);

  useEffect(() => {
    sessionStorage.setItem("sidebarState", JSON.stringify(isSidebarCollapsed));
  }, [isSidebarCollapsed]);

  useEffect(() => {
    if (currentUser) {
      sessionStorage.setItem("currentView", currentView);
    }
  }, [currentView, currentUser]);

  // Rights-aware view coherence: if permissions or user role change and currentView is no longer permitted,
  // smoothly redirect to the user's first allowed module.
  useEffect(() => {
    if (!currentUser) return;
    const role = currentUser.role || "NONE";
    if (role === "SUPER_ADMIN" || role === "ADMIN") return;
    const orderedViews: View[] = [
      View.DASHBOARD,
      View.ATTENDANCE,
      View.MEMBERS,
      View.OUTREACH,
      View.ANALYTICS,
      View.FINANCES,
      View.EXPORT,
      View.SETTINGS,
    ];
    const isPermitted = hasRoleFeature(data.settings, role, currentView);
    if (!isPermitted) {
      const fallback = orderedViews.find((v) => hasRoleFeature(data.settings, role, v));
      if (fallback && fallback !== currentView) {
        setCurrentView(fallback);
      }
    }
  }, [currentUser, currentView, data.settings?.permissions]);

  useEffect(() => {
    let interval: ReturnType<typeof setInterval>;
    if (currentUser) {
      // Periodic background sync safety net every 60 seconds (flushes any pending/retried writes)
      interval = setInterval(async () => {
        if (!isSyncing && navigator.onLine !== false) {
          await flushPendingWrites().catch(console.warn);
        }
      }, 60000);

      const handleVisibilityChange = async () => {
        if (document.visibilityState === "visible" && !isSyncing) {
          if (navigator.onLine !== false) {
            await flushPendingWrites().catch(console.warn);
            await loadData(true).catch(console.warn);
            refreshData();
          } else {
            setSyncStatus("Offline (Saved Locally)");
          }
        }
      };

      const handleOnline = async () => {
        setSyncStatus("Syncing...");
        await flushPendingWrites().catch(console.warn);
        await loadData(true).catch(console.warn);
        await refreshData();
      };

      const handleOffline = () => {
        setSyncStatus("Offline (Saved Locally)");
      };

      document.addEventListener("visibilitychange", handleVisibilityChange);
      window.addEventListener("online", handleOnline);
      window.addEventListener("offline", handleOffline);

      return () => {
        clearInterval(interval);
        document.removeEventListener(
          "visibilitychange",
          handleVisibilityChange,
        );
        window.removeEventListener("online", handleOnline);
        window.removeEventListener("offline", handleOffline);
      };
    }
  }, [currentUser]);

  const prevNotificationIds = React.useRef<Set<string>>(new Set());

  const refreshData = useCallback(async () => {
    try {
      // Instant 0ms local state update first so UI never lags behind a save
      const instant = getInstantData();
      setData({ ...instant });
      const dbData = await loadData();
      setData({ ...dbData });
      return { success: true };
    } catch (err) {
      console.error(err);
      return { success: false };
    }
  }, []);

  const handleCloudSync = async () => {
    setIsSyncing(true);
    setSyncError(null);
    if (typeof window !== "undefined" && navigator.onLine === false) {
      setSyncStatus("Offline Mode (Saved Locally)");
      setIsSyncing(false);
      return;
    }
    setSyncStatus("Syncing...");
    try {
      await flushPendingWrites();
      const fresh = await loadData(true);
      setData(fresh);
      setLastSynced(new Date());
      setSyncStatus("Cloud Synced");
    } catch {
      setSyncError("Sync failed");
      setSyncStatus("Sync Failed");
    }
    setIsSyncing(false);
  };

  const handleLogin = (user: Member) => {
    const safeUser = sanitizeUserForStorage(user);
    setCurrentUser(safeUser);
    try {
      sessionStorage.setItem("currentUser", JSON.stringify(safeUser));
      localStorage.setItem("cmd_current_user", JSON.stringify(safeUser));
    } catch (e) {
      console.warn("Storage quota exceeded", e);
    }
    const initialScope = resolveDefaultScopeForUser(user);
    setActiveBranchId(initialScope);
    if (user.role === "TEACHER") {
      setActiveChurch(user.assignedChurch as Church);
    } else if (user.role === "BRANCH_COORDINATOR" || user.role === "ZONAL_HEAD") {
      setActiveChurch("All");
    } else {
      setActiveChurch("CM");
    }
    if (typeof window !== "undefined" && navigator.onLine !== false && !isDemoMode()) {
      loadData(true)
        .then((fresh) => {
          setData(fresh);
          setLastSynced(new Date());
          setSyncStatus("Cloud Synced");
        })
        .catch(() => refreshData());
    } else {
      refreshData();
    }
  };

  const handleLogout = useCallback(() => {
    setCurrentUser(null);
    setCurrentView(View.DASHBOARD);
    if (!isDemoMode()) {
      clearAllCachedPii();
    } else {
      try {
        sessionStorage.clear();
      } catch {}
    }
  }, []);

  // Automatic 30-minute inactivity lock on shared devices to protect minors' PII (disabled in /demo)
  useEffect(() => {
    if (!currentUser || isDemoMode()) return;
    const IDLE_LIMIT_MS = 30 * 60 * 1000;
    let idleTimer: ReturnType<typeof setTimeout>;
    const resetIdleTimer = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(async () => {
        try {
          await flushPendingWrites();
        } catch {}
        handleLogout();
      }, IDLE_LIMIT_MS);
    };
    const events = ["mousedown", "keydown", "touchstart", "scroll"];
    events.forEach((evt) => window.addEventListener(evt, resetIdleTimer, { passive: true }));
    resetIdleTimer();
    return () => {
      clearTimeout(idleTimer);
      events.forEach((evt) => window.removeEventListener(evt, resetIdleTimer));
    };
  }, [currentUser, handleLogout]);

  const toggleNotifications = () => {
    setIsNotificationsOpen(!isNotificationsOpen);
    if (
      !isNotificationsOpen &&
      typeof window !== "undefined" &&
      "Notification" in window &&
      Notification.permission === "default"
    ) {
      Notification.requestPermission();
    }
  };

  const normalizedName = currentUser?.name?.toLowerCase().trim() || "";
  const isSuperAdminUser =
    normalizedName === "emmanuel gyan" ||
    normalizedName === "admin" ||
    normalizedName === "main admin" ||
    currentUser?.role === "SUPER_ADMIN";
  const isAdmin = currentUser?.role === "ADMIN" || isSuperAdminUser;

  const myNotifications = useMemo(() => {
    if (!data.notifications || !currentUser) return [];

    return data.notifications
      .filter((n) => {
        if (n.isRead) return false;

        // 1. Full Central Access: SUPER_ADMIN, ADMIN, DIRECTORATE_HEAD see all activities
        if (
          currentUser.role === "SUPER_ADMIN" ||
          currentUser.role === "ADMIN" ||
          currentUser.role === "DIRECTORATE_HEAD" ||
          isSuperAdminUser
        ) {
          // If viewing a specific branch or zone scope, strictly isolate notifications
          if (activeBranchId && activeBranchId !== "ALL") {
            return matchesScope(n, activeBranchId, data.settings.organization);
          }
          return true;
        }

        // 2. Zonal Head: Activities inside their assigned zone and all its branches
        if (currentUser.role === "ZONAL_HEAD") {
          const userZone = findOrgZone(currentUser.zoneId, currentUser.branchId);
          const scope = activeBranchId && activeBranchId !== "ALL"
            ? activeBranchId
            : userZone
              ? `ZONE:${userZone.id}`
              : currentUser.branchId;
          if (!scope) return true;
          return matchesScope(n, scope, data.settings.organization);
        }

        // 3. Branch Coordinator: Activities inside their assigned branch
        if (currentUser.role === "BRANCH_COORDINATOR") {
          const userBranch = findOrgBranch(currentUser.branchId);
          const scope = userBranch ? userBranch.id || userBranch.name : currentUser.branchId;
          if (!scope) return true;
          return matchesScope(n, scope, data.settings.organization);
        }

        // 4. Teacher & Volunteer: Activities matching their assigned church class or branch
        const matchesChurch =
          !n.targetChurch ||
          n.targetChurch === "ALL" ||
          n.targetChurch === currentUser.assignedChurch ||
          n.targetChurch === activeChurch;

        const matchesBranch =
          !n.branchId ||
          n.branchId === "ALL" ||
          !currentUser.branchId ||
          n.branchId === currentUser.branchId ||
          n.branchId === activeBranchId;

        return matchesChurch && matchesBranch;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [data.notifications, activeChurch, activeBranchId, currentUser, isSuperAdminUser, data.settings.organization]);

  // Dispatch mobile-friendly foreground & OS notifications when new activities arrive (online & offline)
  useEffect(() => {
    if (!currentUser) return;
    if (!hasSeededNotifsRef.current) {
      prevNotificationIds.current = new Set(myNotifications.map((n) => n.id));
      hasSeededNotifsRef.current = true;
      return;
    }
    if (myNotifications.length === 0) return;

    const newItems = myNotifications.filter((n) => !prevNotificationIds.current.has(n.id));
    if (newItems.length > 0) {
      const latest = newItems[0];
      triggerMobileFriendlyAlert("Children's Ministry Alert", latest.message);
    }

    prevNotificationIds.current = new Set(myNotifications.map((n) => n.id));
  }, [myNotifications, currentUser, triggerMobileFriendlyAlert]);

  // Scheduled Accountability Notification Engine (runs locally online & offline, foreground & background)
  useEffect(() => {
    if (!currentUser) return;
    const cfg = data.settings.notificationConfig || DEFAULT_SETTINGS.notificationConfig;
    if (!cfg || !cfg.enabled) return;

    const dispatchDeviceNotification = async (title: string, body: string) => {
      await triggerMobileFriendlyAlert(title, body);
    };

    const runAccountabilityCheck = () => {
      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      const currentMinutes = now.getHours() * 60 + now.getMinutes();
      const dayOfWeek = now.getDay(); // 0 = Sun, 1..5 = Mon..Fri, 6 = Sat
      const dayNames = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];

      const parseTimeMinutes = (timeStr?: string, fallback = 18 * 60) => {
        if (!timeStr || !timeStr.includes(":")) return fallback;
        const [h, m] = timeStr.split(":").map((n) => parseInt(n, 10));
        if (isNaN(h) || isNaN(m)) return fallback;
        return h * 60 + m;
      };

      const targetChurch =
        activeChurch !== "All" && activeChurch !== "CM"
          ? activeChurch
          : currentUser.assignedChurch || "ALL";

      // 1. Daily Prayer Schedule Alert (Mon–Fri)
      if ((cfg.prayerAlertEnabled ?? cfg.prayerAlertsEnabled) && dayOfWeek >= 1 && dayOfWeek <= 5) {
        const alertMins = parseTimeMinutes(cfg.prayerAlertTime || cfg.prayerReminderTime, 18 * 60);
        const storageKey = `cm_alert_prayer_${todayStr}_${currentUser.id}`;
        if (currentMinutes >= alertMins && !localStorage.getItem(storageKey)) {
          const pendingTodayPrayers = (data.prayerSchedule || []).filter(
            (p) =>
              p.date === todayStr &&
              !p.isCompleted &&
              (targetChurch === "ALL" || p.teacherId === currentUser.id)
          );
          if (pendingTodayPrayers.length > 0) {
            localStorage.setItem(storageKey, "1");
            const msg = `Prayer Accountability: ${pendingTodayPrayers.length} scheduled prayer slot(s) for today (${todayStr}) are awaiting completion and duration logging.`;
            dispatchDeviceNotification("Prayer Schedule Reminder", msg);
            recordActivityNotification({
              type: "PRAYER",
              message: msg,
              targetChurch,
              actorName: "System Accountability",
              branchId: activeBranchId || "ALL",
            }).catch(console.error);
          }
        }
      }

      // 2. Weekly Outreach & Follow-Up Alert
      if (cfg.outreachAlertEnabled ?? cfg.outreachAlertsEnabled) {
        const alertDayName = (cfg.outreachAlertDay || cfg.outreachReminderDay || "SATURDAY").toUpperCase();
        const alertMins = parseTimeMinutes(cfg.outreachAlertTime || cfg.outreachReminderTime, 9 * 60);
        const storageKey = `cm_alert_outreach_${todayStr}_${currentUser.id}`;
        if (dayNames[dayOfWeek] === alertDayName && currentMinutes >= alertMins && !localStorage.getItem(storageKey)) {
          const pendingOutreach = (data.outreachSessions || []).filter(
            (s) =>
              s.status === "PLANNED" &&
              (targetChurch === "ALL" || s.teacherId === currentUser.id)
          );
          if (pendingOutreach.length > 0) {
            localStorage.setItem(storageKey, "1");
            const msg = `Outreach Accountability: You have ${pendingOutreach.length} scheduled visit/call follow-up session(s) pending completion.`;
            dispatchDeviceNotification("Outreach and Visitation Reminder", msg);
            recordActivityNotification({
              type: "OUTREACH",
              message: msg,
              targetChurch,
              actorName: "System Accountability",
              branchId: activeBranchId || "ALL",
            }).catch(console.error);
          }
        }
      }

      // 3. Sunday Attendance & Reporting Accountability Alert
      if ((cfg.reportingAlertEnabled ?? cfg.reportingAlertsEnabled) && dayOfWeek === 0) {
        const alertMins = parseTimeMinutes(cfg.reportingAlertTime || cfg.reportingReminderTime, 13 * 60);
        const storageKey = `cm_alert_reporting_${todayStr}_${targetChurch}`;
        if (currentMinutes >= alertMins && !localStorage.getItem(storageKey)) {
          const hasRecordedToday = (data.attendance || []).some(
            (r) =>
              r.date === todayStr &&
              (targetChurch === "ALL" || r.churchId === targetChurch) &&
              r.presentMemberIds.length > 0
          );
          if (!hasRecordedToday) {
            localStorage.setItem(storageKey, "1");
            const msg = `Reporting Accountability: Sunday attendance & report for ${targetChurch === "ALL" ? "your branch" : `${targetChurch} Church`} (${todayStr}) has not been submitted yet.`;
            dispatchDeviceNotification("Sunday Reporting Accountability", msg);
            recordActivityNotification({
              type: "ATTENDANCE",
              message: msg,
              targetChurch,
              actorName: "System Accountability",
              branchId: activeBranchId || "ALL",
            }).catch(console.error);
          }
        }
      }

      // 4. Church Transition / Due Soon Alert (< 3 Months to Age Limit)
      if (cfg.promotionsAlertEnabled ?? cfg.promotionAlertsEnabled) {
        const weekKey = `cm_alert_promotions_${now.getFullYear()}_w${Math.ceil(now.getDate() / 7)}_${targetChurch}`;
        if (!localStorage.getItem(weekKey)) {
          const ageLimits: Record<string, { to: string; age: number }> = {};
          getEffectiveChurchConfigs(data.settings).forEach((cfg) => {
            if (cfg.maxAge > 0) {
              ageLimits[cfg.code] = { to: cfg.nextChurch || "Teens", age: cfg.maxAge };
            }
          });
          const dueSoonKids = (data.members || []).filter((m) => {
            const rawDob = m.birthDate || (m as any).dob;
            if (!rawDob || m.status === MemberStatus.ARCHIVED || m.status === MemberStatus.TRANSFERRED) return false;
            if (["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) || m.type === MemberType.TEACHER || (m.role && m.role !== "NONE")) return false;
            const memberChurch = m.assignedChurch || "";
            if (targetChurch !== "ALL" && memberChurch !== targetChurch) return false;
            const rule = ageLimits[memberChurch];
            if (!rule) return false;
            const dob = new Date(rawDob);
            if (isNaN(dob.getTime())) return false;
            const limitDate = new Date(dob.getFullYear() + rule.age, dob.getMonth(), dob.getDate());
            const diffDays = Math.ceil((limitDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
            return diffDays >= 0 && diffDays <= 92;
          });
          if (dueSoonKids.length > 0) {
            localStorage.setItem(weekKey, "1");
            const msg = `Transition Notice: ${dueSoonKids.length} child(ren) in ${targetChurch === "ALL" ? "your scope" : `${targetChurch} Church`} are less than 3 months away from moving to the next church. Check Reports → Due Soon.`;
            dispatchDeviceNotification("Upcoming Church Transitions", msg);
            recordActivityNotification({
              type: "PROMOTION",
              message: msg,
              targetChurch,
              actorName: "System Accountability",
              branchId: activeBranchId || "ALL",
            }).catch(console.error);
          }
        }
      }
    };

    runAccountabilityCheck();
    const timer = setInterval(runAccountabilityCheck, 120000);
    return () => clearInterval(timer);
  }, [currentUser, data.settings.notificationConfig, data.prayerSchedule, data.outreachSessions, data.attendance, data.members, activeChurch, activeBranchId]);

  const branchTrendData = useMemo(() => {
    if (!data.attendance || data.attendance.length === 0) return [];

    const filtered = data.attendance.filter((r) =>
      matchesScope(r, activeBranchId, data.settings.organization, data.members)
    );

    const grouped = filtered.reduce((acc, curr) => {
      if (!acc[curr.date]) acc[curr.date] = 0;
      acc[curr.date] += curr.presentMemberIds.length;
      return acc;
    }, {} as Record<string, number>);

    const sortedDates = Object.keys(grouped).sort((a, b) => new Date(a).getTime() - new Date(b).getTime());
    const last7Dates = sortedDates.slice(-7);

    return last7Dates.map(date => ({
      date,
      count: grouped[date]
    }));
  }, [data.attendance, activeBranchId, data.settings.organization]);

  const handleMarkRead = (id: string) => {
    markNotificationRead(id);
    refreshData();
  };

  const handleClearAll = () => {
    clearNotifications();
    refreshData();
  };

  const hasPermission = (moduleName: string, subfeature?: string) => {
    if (!currentUser) return false;
    if (isSuperAdminUser) return true;
    if (!currentUser.role) return false;
    if (subfeature) {
      return hasRoleSubfeature(data, currentUser.role, moduleName, subfeature);
    }
    return hasRoleFeature(data, currentUser.role, moduleName);
  };

  const showDashboard = hasPermission("Dashboard");
  const showAttendance = hasPermission("Attendance");
  const showMembers = hasPermission("People Hub");
  const showAnalytics = hasPermission("Analytics");
  const showOutreach = hasPermission("Outreach");
  const showFinances = hasPermission("Finances");
  const showReports = hasPermission("Reports");
  const showSettings = isSuperAdminUser || hasPermission("Settings");

  const allowedViews = useMemo(() => {
    if (!currentUser) return [];
    const list: View[] = [];
    if (showDashboard) list.push(View.DASHBOARD);
    if (showAttendance) list.push(View.ATTENDANCE);
    if (showMembers) list.push(View.MEMBERS);
    if (showAnalytics) list.push(View.ANALYTICS);
    if (showOutreach) list.push(View.OUTREACH);
    if (showFinances) list.push(View.FINANCES);
    if (showReports) list.push(View.EXPORT);
    if (showSettings) list.push(View.SETTINGS);
    return list;
  }, [currentUser, showDashboard, showAttendance, showMembers, showAnalytics, showOutreach, showFinances, showReports, showSettings]);

  // Direct credential-free shareable church link (?link=<slug> or /l/<slug>)
  const directLinkSlug = useMemo<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const params = new URLSearchParams(window.location.search);
      const fromQuery = params.get("link")?.trim();
      if (fromQuery) return fromQuery;
      const pathMatch = /^\/l\/([a-zA-Z0-9_-]+)\/?$/.exec(window.location.pathname);
      if (pathMatch?.[1]) return pathMatch[1];
      return null;
    } catch {
      return null;
    }
  }, []);

  const [isResolvingDirectLink, setIsResolvingDirectLink] = useState<boolean>(
    () => Boolean(directLinkSlug),
  );

  const matchedDirectLink = useMemo<ShareableComponentLink | undefined>(() => {
    if (!directLinkSlug) return undefined;
    return (data.settings?.shareLinks || []).find(
      (l) => l.slug.toLowerCase() === directLinkSlug.toLowerCase(),
    );
  }, [directLinkSlug, data.settings?.shareLinks]);

  // On fresh devices opening a direct link, fetch live Firestore settings before resolving
  useEffect(() => {
    if (!directLinkSlug) {
      setIsResolvingDirectLink(false);
      return;
    }
    if (matchedDirectLink) {
      setIsResolvingDirectLink(false);
      return;
    }
    let cancelled = false;
    setIsResolvingDirectLink(true);
    loadData(true)
      .then((fresh) => {
        if (!cancelled && fresh) {
          setData(fresh);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsResolvingDirectLink(false);
      });
    return () => {
      cancelled = true;
    };
  }, [directLinkSlug, matchedDirectLink]);

  useEffect(() => {
    if (currentUser && allowedViews.length > 0 && !allowedViews.includes(currentView)) {
      setCurrentView(allowedViews[0]);
    }
  }, [currentUser, allowedViews, currentView]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 flex-col gap-6">
        <div className="relative">
          <div className="w-16 h-16 border-4 border-indigo-200 border-t-indigo-600 rounded-full animate-spin"></div>
          <div className="absolute inset-0 flex items-center justify-center">
            <Zap size={24} className="text-indigo-600 fill-indigo-600" />
          </div>
        </div>
        <p className="text-sm font-semibold text-slate-500 animate-pulse">
          Syncing with data...
        </p>
      </div>
    );
  }

  // Credential-free locked Direct Access Link View (?link=<slug> or /l/<slug>)
  if (directLinkSlug) {
    if (isResolvingDirectLink) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 flex-col gap-5 p-6">
          <AppLogoSlot size={56} />
          <div className="w-8 h-8 border-4 border-indigo-200 border-t-indigo-600 rounded-full animate-spin"></div>
          <p className="text-sm font-semibold text-slate-500">
            Opening direct church link...
          </p>
        </div>
      );
    }

    // Reject missing, paused, or sensitive Settings targets
    if (!matchedDirectLink || !matchedDirectLink.isActive || matchedDirectLink.targetView === "SETTINGS") {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
          <div className="bg-white rounded-3xl shadow-xl border border-slate-200 max-w-md w-full p-8 text-center space-y-4">
            <div className="mx-auto w-14 h-14 flex items-center justify-center">
              <AppLogoSlot size={56} />
            </div>
            <h2 className="text-xl font-extrabold text-slate-900">
              {matchedDirectLink && !matchedDirectLink.isActive
                ? "Direct Link Paused"
                : "Direct Link Unavailable"}
            </h2>
            <p className="text-sm text-slate-500 leading-relaxed">
              {matchedDirectLink && !matchedDirectLink.isActive
                ? `"${matchedDirectLink.label}" is currently paused by an administrator.`
                : "This church access link is no longer active or does not exist."}
            </p>
            <a
              href="/"
              className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold transition-colors"
            >
              Go to Sign In
            </a>
          </div>
        </div>
      );
    }

    const lockedChurch = (matchedDirectLink.church || "UJ") as Church;
    const lockedBranchId = matchedDirectLink.branchId || "ALL";
    const isZoneScope = lockedBranchId.startsWith("ZONE:");
    const isAllBranchScope = lockedBranchId === "ALL" || !lockedBranchId;
    const strictOnly = matchedDirectLink.strictComponentOnly !== false;
    const defaultRoleForScope = isAllBranchScope
      ? "DIRECTORATE_HEAD"
      : isZoneScope
        ? "ZONAL_HEAD"
        : lockedChurch === "CM"
          ? "BRANCH_COORDINATOR"
          : "TEACHER";
    // When strictComponentOnly is enabled (default), use a dedicated synthetic role so ONLY
    // the configured component and subcomponents are shown regardless of any role's standard rights.
    const safeLinkRole = strictOnly
      ? `DIRECT_LINK_${matchedDirectLink.id}`
      : matchedDirectLink.allowedRoles?.find((r) => r !== "SUPER_ADMIN") || defaultRoleForScope;
    const directLinkUser: Member = {
      id: `direct-link-${matchedDirectLink.id}`,
      name: matchedDirectLink.label,
      type: MemberType.TEACHER,
      status: MemberStatus.ACTIVE,
      role: safeLinkRole,
      assignedChurch: lockedChurch,
      branchId: !isAllBranchScope && !isZoneScope ? lockedBranchId : "",
      zoneId: isZoneScope ? lockedBranchId.replace(/^ZONE:/i, "") : "",
    };

    // Map targetView to APP_FEATURES_REGISTRY feature ID and enforce exact subcomponents via permissions override
    const featureIdByTarget: Record<string, string> = {
      DASHBOARD: "Dashboard",
      ATTENDANCE: "Attendance",
      MEMBERS: "People Hub",
      OUTREACH: "Outreach",
      ANALYTICS: "Analytics",
      FINANCES: "Finances",
      EXPORT: "Reports",
    };
    const targetFeatureId = featureIdByTarget[matchedDirectLink.targetView] || "Attendance";
    const configuredSubfeatures = matchedDirectLink.allowedSubfeatures || [];
    const effectiveLinkPerms =
      configuredSubfeatures.length > 0
        ? configuredSubfeatures.map((sf) => `${targetFeatureId}.${sf}`)
        : [targetFeatureId];

    const directLinkData: AppData = {
      ...data,
      settings: {
        ...data.settings,
        permissions: {
          ...(data.settings?.permissions || {}),
          ...(strictOnly
            ? { [safeLinkRole]: effectiveLinkPerms }
            : configuredSubfeatures.length > 0
              ? { [safeLinkRole]: effectiveLinkPerms }
              : {}),
        },
      },
    };

    const lockedScopeLabel = getScopeDisplayLabel(lockedBranchId, data.settings?.organization);

    const renderLockedDirectComponent = () => {
      switch (matchedDirectLink.targetView) {
        case "ATTENDANCE":
          return (
            <AttendanceTaker
              data={directLinkData}
              onUpdate={refreshData}
              activeChurch={lockedChurch}
              currentUser={directLinkUser}
              activeBranchId={lockedBranchId}
            />
          );
        case "MEMBERS":
          return (
            <MembersList
              data={directLinkData}
              onUpdate={refreshData}
              activeChurch={lockedChurch}
              currentUser={directLinkUser}
              activeBranchId={lockedBranchId}
            />
          );
        case "OUTREACH":
          return (
            <OutreachHub
              data={directLinkData}
              onUpdate={refreshData}
              activeChurch={lockedChurch}
              currentUser={directLinkUser}
              activeBranchId={lockedBranchId}
            />
          );
        case "DASHBOARD":
          return (
            <Dashboard
              data={directLinkData}
              activeChurch={lockedChurch}
              currentUser={directLinkUser}
              activeBranchId={lockedBranchId}
            />
          );
        case "ANALYTICS":
          return (
            <AnalyticsHub
              data={directLinkData}
              activeChurch={lockedChurch}
              currentUser={directLinkUser}
              activeBranchId={lockedBranchId}
            />
          );
        case "FINANCES":
          return (
            <Finances
              data={directLinkData}
              onUpdate={refreshData}
              activeChurch={lockedChurch}
              currentUser={directLinkUser}
              activeBranchId={lockedBranchId}
            />
          );
        case "EXPORT":
          return (
            <ReportExport
              data={directLinkData}
              onUpdate={refreshData}
              activeChurch={lockedChurch}
              currentUser={directLinkUser}
              activeBranchId={lockedBranchId}
            />
          );
        default:
          return (
            <AttendanceTaker
              data={directLinkData}
              onUpdate={refreshData}
              activeChurch={lockedChurch}
              currentUser={directLinkUser}
              activeBranchId={lockedBranchId}
            />
          );
      }
    };

    return (
      <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 font-sans">
        {/* Minimalist Locked Component Header */}
        <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl overflow-hidden shrink-0 shadow-sm">
              <AppLogoSlot size={36} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-extrabold text-sm sm:text-base text-slate-900 truncate">
                  {matchedDirectLink.label}
                </h1>
                <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-extrabold uppercase shrink-0">
                  {lockedChurch === "CM" ? "All Churches" : `${lockedChurch} Church`}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-bold shrink-0">
                  {lockedScopeLabel}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCloudSync}
              disabled={isSyncing}
              className="p-2 rounded-xl border border-slate-200 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 transition-colors"
              title="Sync Now"
            >
              <RefreshCw size={16} className={isSyncing ? "animate-spin text-indigo-600" : ""} />
            </button>
            <a
              href="/"
              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors"
            >
              Full App
            </a>
          </div>
        </header>

        {/* Locked Single Component Canvas */}
        <main className="flex-1 w-full max-w-7xl mx-auto p-3 sm:p-6">
          <Suspense fallback={<ViewLoadingFallback />}>
            {renderLockedDirectComponent()}
          </Suspense>
        </main>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <Login
        onLogin={handleLogin}
        festiveConfig={data.settings?.festiveTheme}
      />
    );
  }

  const NavItem = ({
    view,
    icon: Icon,
  }: {
    view: View;
    icon: React.ElementType;
  }) => (
    <button
      data-menu-id={view}
      onMouseEnter={() => prefetchView(view)}
      onTouchStart={() => prefetchView(view)}
      onClick={() => {
        setActiveSuiteApp("cm-app");
        setCurrentView(view);
      }}
      className={`
        w-full flex items-center gap-3 px-4 py-3.5 rounded-2xl text-sm font-semibold transition-all duration-200 group relative overflow-hidden
        ${
          currentView === view
            ? "bg-indigo-600 text-white shadow-lg shadow-indigo-200"
            : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        }
        ${isSidebarCollapsed ? "justify-center px-2" : ""}
      `}
      title={isSidebarCollapsed ? view : ""}
    >
      <Icon
        size={22}
        className={`shrink-0 transition-transform group-hover:scale-110 ${currentView === view ? "animate-pulse-once" : ""}`}
      />
      {!isSidebarCollapsed && <span className="whitespace-nowrap">{view}</span>}
    </button>
  );

  const MobileNavItem = ({
    view,
    icon: Icon,
    label,
  }: {
    view: View;
    icon: React.ElementType;
    label: string;
  }) => (
    <button
      data-menu-id={view}
      onMouseEnter={() => prefetchView(view)}
      onTouchStart={() => prefetchView(view)}
      onClick={() => {
        setActiveSuiteApp("cm-app");
        setCurrentView(view);
      }}
      className={`
        flex flex-col items-center justify-center min-w-[4.5rem] flex-1 py-2 gap-1 active:scale-95 transition-transform
        ${currentView === view ? "text-indigo-600" : "text-slate-400 hover:text-slate-600"}
      `}
    >
      <div
        className={`p-1 rounded-xl transition-colors ${currentView === view ? "bg-indigo-50" : "bg-transparent"}`}
      >
        <Icon size={24} strokeWidth={currentView === view ? 2.5 : 2} />
      </div>
      <span
        className={`text-[10px] font-bold tracking-tight ${currentView === view ? "text-indigo-700" : "text-slate-500"}`}
      >
        {label}
      </span>
    </button>
  );

  const NotificationDropdown = () => (
    <>
      <div
        className="fixed inset-0 z-[95] bg-slate-900/20 backdrop-blur-[1px] sm:hidden"
        onClick={() => setIsNotificationsOpen(false)}
        aria-hidden="true"
      />
      <div className="fixed inset-x-3 top-[calc(max(0.75rem,env(safe-area-inset-top))+3.25rem)] sm:inset-x-auto sm:absolute sm:top-12 sm:right-0 sm:w-96 max-h-[calc(100dvh-6rem)] sm:max-h-none flex flex-col bg-white rounded-2xl shadow-2xl border border-slate-100 overflow-hidden z-[100] animate-in fade-in zoom-in-95 origin-top sm:origin-top-right">
        <div className="p-3 sm:p-3.5 bg-slate-50 border-b border-slate-100 flex justify-between items-center gap-2 shrink-0">
          <span className="text-[11px] sm:text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5 min-w-0 truncate">
            <span className="w-2 h-2 rounded-full bg-indigo-600 animate-pulse shrink-0"></span>
            <span className="truncate">Notifications ({myNotifications.length})</span>
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {myNotifications.length > 0 && (
              <button
                onClick={handleClearAll}
                className="text-xs font-bold text-indigo-600 hover:text-indigo-800 transition-colors px-1.5 py-0.5 rounded-md hover:bg-indigo-50"
              >
                Clear All
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsNotificationsOpen(false)}
              className="sm:hidden p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-200/70 transition-colors"
              aria-label="Close notifications"
            >
              <X size={16} />
            </button>
          </div>
        </div>
        <div className="flex-1 max-h-[65dvh] sm:max-h-96 overflow-y-auto divide-y divide-slate-100 overscroll-contain">
          {myNotifications.length === 0 ? (
            <div className="p-6 sm:p-8 text-center text-slate-400 text-sm">
              No new activity notifications in your scope
            </div>
          ) : (
            myNotifications.map((n) => {
              const typeConfig = (() => {
                switch (n.type) {
                  case "ATTENDANCE":
                    return { label: "Attendance", color: "bg-emerald-500", text: "text-emerald-700", bg: "bg-emerald-50" };
                  case "MEMBER_ADDED":
                    return { label: "Member Added", color: "bg-blue-600", text: "text-blue-700", bg: "bg-blue-50" };
                  case "TRANSACTION":
                    return { label: "Finances", color: "bg-amber-500", text: "text-amber-700", bg: "bg-amber-50" };
                  case "OUTREACH":
                    return { label: "Outreach", color: "bg-purple-600", text: "text-purple-700", bg: "bg-purple-50" };
                  case "PRAYER":
                    return { label: "Prayer", color: "bg-sky-500", text: "text-sky-700", bg: "bg-sky-50" };
                  case "ORGANIZATION":
                    return { label: "Organization", color: "bg-rose-500", text: "text-rose-700", bg: "bg-rose-50" };
                  case "PROMOTION":
                    return { label: "Promotion", color: "bg-indigo-600", text: "text-indigo-700", bg: "bg-indigo-50" };
                  case "STATUS_CHANGE":
                    return { label: "Status Update", color: "bg-teal-500", text: "text-teal-700", bg: "bg-teal-50" };
                  case "BIRTHDAY":
                    return { label: "Birthday", color: "bg-pink-500", text: "text-pink-700", bg: "bg-pink-50" };
                  default:
                    return { label: (n.type || "Activity").replace("_", " "), color: "bg-slate-500", text: "text-slate-700", bg: "bg-slate-50" };
                }
              })();

              const formattedTime = (() => {
                try {
                  const d = new Date(n.createdAt);
                  return `${d.toLocaleDateString([], { month: "short", day: "numeric" })} • ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
                } catch {
                  return n.createdAt;
                }
              })();

              return (
                <div
                  key={n.id}
                  className="p-3 sm:p-3.5 hover:bg-slate-50/80 transition-colors relative group"
                >
                  <div className="flex items-start gap-2.5 sm:gap-3">
                    <span className={`shrink-0 w-2.5 h-2.5 mt-1.5 rounded-full ${typeConfig.color}`}></span>
                    <div className="flex-1 min-w-0 space-y-1">
                      <p className="text-xs font-semibold text-slate-800 break-words whitespace-normal leading-relaxed">
                        {n.message}
                      </p>
                      <div className="flex items-center gap-1.5 flex-wrap text-[10px] text-slate-400 font-medium">
                        <span className={`px-1.5 py-0.5 rounded font-bold uppercase tracking-wider ${typeConfig.bg} ${typeConfig.text}`}>
                          {typeConfig.label}
                        </span>
                        {n.actorName && <span className="break-words">by {n.actorName}</span>}
                        {n.branchId && n.branchId !== "ALL" && (
                          <span className="font-semibold text-slate-500">[{n.branchId}]</span>
                        )}
                        <span>• {formattedTime}</span>
                      </div>
                    </div>
                    <button
                      onClick={() => handleMarkRead(n.id)}
                      className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity p-1.5 text-slate-400 hover:text-indigo-600 rounded-lg hover:bg-slate-100 shrink-0"
                      title="Mark as read"
                      aria-label="Mark as read"
                    >
                      <Check size={15} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </>
  );

  return (
    <div className="flex h-screen bg-[#f5f5f7] text-[#1d1d1f] font-sans overflow-hidden relative">
      <FestiveAmbientOverlay
        theme={activeFestiveTheme}
        enabled={effectiveFestiveCfg.enabled && effectiveFestiveCfg.showSubtleParticles}
      />
      {/* Sidebar Navigation (Desktop Only) */}
      <aside
        className={`
        hidden md:flex flex-col
        bg-white border-r border-slate-100 shadow-xl shadow-slate-200/50 transition-all duration-300 ease-out z-50
        ${isSidebarCollapsed ? "w-24" : "w-72"}
      `}
      >
        <div className="h-full flex flex-col p-6">
          {/* Brand */}
          <div
            className={`flex items-center gap-3 mb-10 ${isSidebarCollapsed ? "justify-center" : "px-1"}`}
          >
            <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-md shadow-indigo-200/70 overflow-hidden">
              <AppLogoSlot size={40} />
            </div>
            {!isSidebarCollapsed && (
              <div className="overflow-hidden whitespace-nowrap animate-in slide-in-from-left-2 duration-300">
                <h1 className="text-lg font-bold leading-none tracking-tight text-slate-900">
                  {activeChurch === "CM" ? "CM Directorate" : activeChurch}
                </h1>
                <span className="text-xs text-slate-400 font-medium">
                  {getScopeDisplayLabel(activeBranchId, data.settings.organization)}
                </span>
              </div>
            )}
          </div>

          <nav className="space-y-2 flex-1">
            {showDashboard && <NavItem view={View.DASHBOARD} icon={LayoutDashboard} />}
            {showAttendance && <NavItem view={View.ATTENDANCE} icon={CalendarCheck} />}
            {showMembers && <NavItem view={View.MEMBERS} icon={Users} />}
            {showAnalytics && <NavItem view={View.ANALYTICS} icon={PieChart} />}
            {showOutreach && (
              <NavItem view={View.OUTREACH} icon={HeartHandshake} />
            )}
            {showFinances && <NavItem view={View.FINANCES} icon={Building2} />}
            {showReports && <NavItem view={View.EXPORT} icon={Share2} />}
            {showSettings && (
              <div className="pt-4 mt-4 border-t border-slate-100">
                <NavItem view={View.SETTINGS} icon={SettingsIcon} />
              </div>
            )}
          </nav>

          {/* Sync Status */}
          <div
            className={`mt-auto mb-4 ${isSidebarCollapsed ? "flex justify-center" : "px-4"}`}
          >
            {!isSidebarCollapsed && (
              <div className="mb-3">
                <div className="flex justify-between items-center text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                  <span>Status</span>
                  {lastSynced && (
                    <span>
                      {lastSynced.toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  )}
                </div>
                <div
                  className="text-xs font-medium text-slate-600 truncate"
                  title={syncStatus || "Ready"}
                >
                  {isSyncing ? "Syncing..." : syncStatus || "Ready to sync"}
                </div>
              </div>
            )}
            <button
              onClick={handleCloudSync}
              className={`w-full py-2.5 rounded-xl border border-dashed flex items-center justify-center gap-2 text-xs font-semibold transition-all
                  ${
                    isSyncing
                      ? "border-indigo-300 bg-indigo-50 text-indigo-600"
                      : "border-slate-200 text-slate-400 hover:border-slate-300 hover:text-slate-600 hover:bg-slate-50"
                  }
                  ${syncError ? "border-red-200 bg-red-50 text-red-500" : ""}
                `}
              title={syncError || "Force Sync"}
              disabled={isSyncing}
            >
              <RefreshCw
                size={14}
                className={isSyncing ? "animate-spin" : ""}
              />
              {!isSidebarCollapsed &&
                (isSyncing
                  ? "Syncing..."
                  : syncError
                    ? "Retry Sync"
                    : "Sync Now")}
            </button>
          </div>

          {/* User Info / Logout */}
          <div
            className={`pt-4 border-t border-slate-100 ${isSidebarCollapsed ? "items-center" : ""} flex flex-col gap-1`}
          >
            <button
              onClick={handleLogout}
              className="flex items-center gap-3 p-2.5 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-xl transition-colors w-full group"
            >
              <LogOut
                size={18}
                className="group-hover:-translate-x-0.5 transition-transform"
              />
              {!isSidebarCollapsed && (
                <span className="text-sm font-semibold">Sign Out</span>
              )}
            </button>
            {!isSidebarCollapsed && (
              <div className="px-2 mt-2 flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-green-500"></div>
                  <div className="text-xs text-slate-400 font-medium truncate">
                    {formatMemberDisplayName(currentUser)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsChangelogOpen(true)}
                  className="text-[11px] text-slate-400 hover:text-indigo-600 transition-colors font-bold pl-4 flex items-center gap-1.5 group text-left mt-0.5"
                  title="View What's New"
                >
                  <Tag size={11} className="text-indigo-500 group-hover:rotate-12 transition-transform" />
                  <span>v{APP_VERSION}</span>
                </button>
              </div>
            )}
          </div>

          {/* Desktop Collapse Toggle */}
          <button
            onClick={() => setSidebarCollapsed(!isSidebarCollapsed)}
            className="hidden md:flex absolute -right-3 top-1/2 -translate-y-1/2 w-6 h-12 bg-white border border-slate-200 rounded-full items-center justify-center text-slate-400 hover:text-indigo-600 hover:border-indigo-200 hover:shadow-md transition-all z-20"
          >
            {isSidebarCollapsed ? (
              <ChevronRight size={14} />
            ) : (
              <ChevronLeft size={14} />
            )}
          </button>
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
        {/* Live Foreground Mobile/Offline Notification Alert Toast */}
        {liveAlertToast && (
          <div className="fixed inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 top-[max(0.75rem,env(safe-area-inset-top))] z-[140] sm:w-full sm:max-w-md pointer-events-none">
            <div className="pointer-events-auto bg-slate-900/95 backdrop-blur-md text-white p-3 sm:p-3.5 rounded-2xl shadow-2xl border border-indigo-500/40 flex items-start gap-2.5 sm:gap-3 animate-in fade-in slide-in-from-top-3">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-indigo-600/30 border border-indigo-400/40 text-indigo-300 flex items-center justify-center shrink-0 mt-0.5">
                <Bell size={16} className="sm:w-[18px] sm:h-[18px]" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                  <span className="font-extrabold text-xs text-white break-words">
                    {liveAlertToast.title}
                  </span>
                  {liveAlertToast.isOffline && (
                    <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/30 shrink-0">
                      Offline Alert
                    </span>
                  )}
                </div>
                <p className="text-[11px] sm:text-xs text-slate-200 mt-0.5 leading-snug break-words line-clamp-3">
                  {liveAlertToast.body}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLiveAlertToast(null)}
                className="p-1.5 -mr-1 -mt-0.5 text-slate-400 hover:text-white rounded-lg transition-colors shrink-0"
                aria-label="Dismiss alert"
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}
        {/* Festive Christian Season Ribbon (Christmas, New Year, Easter, Pentecost, Harvest) */}
        {activeFestiveTheme.id !== "NONE" && !festiveBannerDismissed && (
          <div
            className={`bg-gradient-to-r ${activeFestiveTheme.bannerGradientClass} text-white px-4 sm:px-6 py-1.5 flex items-center justify-between gap-2 text-xs z-30 shrink-0 shadow-xs`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-2 py-0.5 rounded-full bg-white/15 border border-white/25 text-[10px] font-bold tracking-wide shrink-0">
                {activeFestiveTheme.badgeText}
              </span>
              <span className="font-semibold text-white/95 truncate">
                {activeFestiveTheme.greeting}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setFestiveBannerDismissed(true)}
              className="p-1 text-white/75 hover:text-white rounded-lg transition-colors shrink-0"
              aria-label="Dismiss seasonal banner"
            >
              <X size={13} />
            </button>
          </div>
        )}
        {/* Interactive Demo Mode Banner (/demo) */}
        {isDemoMode() && (
          <div className="bg-indigo-950 text-white px-3 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs z-40 border-b border-indigo-800/80 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 font-extrabold uppercase tracking-wider text-[10px] shrink-0">
                Demo Mode
              </span>
              <span className="text-indigo-200 font-medium truncate hidden sm:inline">
                Interactive sandbox using sample data — changes never affect the live database.
              </span>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-bold uppercase text-indigo-300 hidden md:inline mr-1">
                View As:
              </span>
              {[
                { id: "demo-admin-1", label: "Admin" },
                { id: "demo-zonal-1", label: "Zonal Head" },
                { id: "demo-branch-coord-1", label: "Branch Coord" },
                { id: "demo-shep-uj-1", label: "Shepherd" },
              ].map((preset) => {
                const isActive = currentUser.id === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      const target = data.members.find((m) => m.id === preset.id);
                      if (target) {
                        setCurrentUser(target);
                        if (target.role === "TEACHER") {
                          setActiveChurch((target.assignedChurch as Church) || "UJ");
                          setActiveBranchId(target.branchId || "demo-branch-main");
                        } else if (target.role === "BRANCH_COORDINATOR") {
                          setActiveChurch("All");
                          setActiveBranchId(target.branchId || "demo-branch-main");
                        } else if (target.role === "ZONAL_HEAD") {
                          setActiveChurch("All");
                          setActiveBranchId(`ZONE:${target.zoneId || "demo-zone-central"}`);
                        } else {
                          setActiveChurch("CM");
                          setActiveBranchId("ALL");
                        }
                      }
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all ${
                      isActive
                        ? "bg-white text-indigo-950 shadow-xs"
                        : "bg-indigo-900/80 text-indigo-200 hover:bg-indigo-800"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  resetDemoData();
                  refreshData();
                }}
                className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-800/80 hover:bg-indigo-700 text-indigo-100 border border-indigo-700 transition-colors"
                title="Reset all demo changes"
              >
                Reset
              </button>
              <a
                href="/"
                className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white/10 hover:bg-white/20 text-white transition-colors"
              >
                Exit
              </a>
            </div>
          </div>
        )}
        {/* Mobile Header */}
        <header className="bg-white/90 backdrop-blur-md border-b border-slate-200 px-4 py-3 md:hidden flex items-center justify-between sticky top-0 z-30">
          {/* Brand */}
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-sm overflow-hidden">
              <AppLogoSlot size={36} />
            </div>
            <div className="text-left">
              <h1 className="font-bold text-slate-800 text-sm leading-tight flex items-baseline gap-2">
                {activeChurch === "CM" ? "CM Directorate" : activeChurch} <span className="text-[9px] font-normal text-slate-400">v{APP_VERSION}</span>
              </h1>
              <p className="text-[10px] text-slate-500 font-medium">
                {getScopeDisplayLabel(activeBranchId, data.settings.organization)}
              </p>
            </div>
          </div>

          {/* Mobile Header Actions (App Switcher, PWA Install, Notification & Logout) */}
          <div className="flex items-center gap-1">
            <AppSuiteSwitcherButton
              activeSuiteApp={activeSuiteApp}
              onSelectApp={setActiveSuiteApp}
              compact
            />
            {!isPwaInstalled && (deferredPwaPrompt || isIosDevice) && (
              <button
                onClick={handleInstallPwaClick}
                className="px-2.5 py-1.5 bg-indigo-600 text-white rounded-xl text-[10px] font-extrabold flex items-center gap-1 shadow-sm"
                title="Install App on Phone"
              >
                <Download size={13} /> Install
              </button>
            )}
            <button
              onClick={toggleFullscreen}
              className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-slate-100 rounded-full transition-colors"
              title="Toggle Fullscreen"
            >
              {isFullscreen ? <Minimize size={20} /> : <Maximize size={20} />}
            </button>
            {/* Notification Bell Mobile */}
            <div className="relative">
              <button
                onClick={toggleNotifications}
                className={`p-2 rounded-full ${isNotificationsOpen ? "bg-slate-100 text-indigo-600" : "text-slate-400"}`}
              >
                <Bell size={20} />
                {myNotifications.length > 0 && (
                  <span className="absolute top-1 right-1 w-2.5 h-2.5 bg-red-500 rounded-full border-2 border-white"></span>
                )}
              </button>
              {isNotificationsOpen && <NotificationDropdown />}
            </div>

            <button
              onClick={handleLogout}
              className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-full"
            >
              <LogOut size={20} />
            </button>
          </div>
        </header>

        <div
          ref={mainScrollRef}
          onScroll={(e) => {
            scrollPositionsMap.current[activeScrollKey] = e.currentTarget.scrollTop;
            try {
              sessionStorage.setItem(
                "cm_view_scroll_positions",
                JSON.stringify(scrollPositionsMap.current)
              );
            } catch {}
          }}
          className="flex-1 overflow-y-auto p-4 md:p-10 pb-24 md:pb-10"
        >
          <div className="max-w-7xl mx-auto space-y-8">
            
            {/* Branch Switcher for Mobile (Grouped by Zones & Branches) */}
            <div className="md:hidden">
              {(currentUser.role === "SUPER_ADMIN" ||
                currentUser.role === "ADMIN" ||
                currentUser.role === "DIRECTORATE_HEAD" ||
                currentUser.role === "ZONAL_HEAD" ||
                currentUser.role === "BRANCH_COORDINATOR" ||
                isSuperAdminUser) &&
                data.settings.organization?.zones && (
                  <div className="flex items-center bg-white p-2 rounded-2xl shadow-sm border border-slate-100 gap-2">
                    <div className="flex-1 flex items-center">
                      <label className="text-xs font-bold text-slate-400 uppercase tracking-wider ml-2 mr-3">Scope</label>
                      <select
                        value={activeBranchId}
                        onChange={(e) => setActiveBranchId(e.target.value)}
                        className="flex-1 text-sm font-bold bg-slate-50 border-none rounded-xl px-4 py-2 text-slate-700 outline-none hover:bg-slate-100 cursor-pointer"
                      >
                        {(currentUser.role === "SUPER_ADMIN" ||
                          currentUser.role === "ADMIN" ||
                          currentUser.role === "DIRECTORATE_HEAD" ||
                          isSuperAdminUser) && (
                          <option value="ALL">All Directorate (All Zones and Branches)</option>
                        )}
                        {data.settings.organization.zones
                          .filter((z) => {
                            if (currentUser.role === "SUPER_ADMIN" || currentUser.role === "ADMIN" || currentUser.role === "DIRECTORATE_HEAD" || isSuperAdminUser) return true;
                            if (currentUser.role === "ZONAL_HEAD") {
                              const myZone = findOrgZone(currentUser.zoneId, currentUser.branchId);
                              return !myZone || z.id === myZone.id;
                            }
                            if (currentUser.role === "BRANCH_COORDINATOR") {
                              const myBranch = findOrgBranch(currentUser.branchId);
                              const myZone = findOrgZone(currentUser.zoneId, currentUser.branchId);
                              return (
                                (myZone && z.id === myZone.id) ||
                                (myBranch && z.branches?.some((b) => b.id === myBranch.id || b.name === myBranch.name))
                              );
                            }
                            return true;
                          })
                          .map((zone) => (
                            <optgroup key={zone.id} label={`Zone: ${zone.name}`}>
                              {currentUser.role !== "BRANCH_COORDINATOR" && (
                                <option value={`ZONE:${zone.id}`}>All {zone.name} Branches</option>
                              )}
                              {(zone.branches || [])
                                .filter((b) => {
                                  if (currentUser.role === "BRANCH_COORDINATOR") {
                                    const myBranch = findOrgBranch(currentUser.branchId);
                                    return !myBranch || b.id === myBranch.id || b.name === myBranch.name;
                                  }
                                  return true;
                                })
                                .map((b) => (
                                  <option key={b.id || b.name} value={b.id || b.name}>
                                    {b.name}
                                  </option>
                                ))}
                            </optgroup>
                          ))}
                      </select>
                    </div>
                    {branchTrendData.length > 0 && (
                      <div className="h-8 w-20 hidden sm:block">
                        <MiniTrendSparkline data={branchTrendData} />
                      </div>
                    )}
                  </div>
              )}
            </div>

            {/* Desktop Header */}
            <div className="hidden md:flex items-end justify-between pb-2">
              <div>
                <h2 className="text-3xl font-extrabold text-slate-900 tracking-tight flex items-center gap-3">
                  {currentView}

                  {/* Branch Switcher for Desktop (Grouped by Zones & Branches) */}
                  {(currentUser.role === "SUPER_ADMIN" ||
                    currentUser.role === "ADMIN" ||
                    currentUser.role === "DIRECTORATE_HEAD" ||
                    currentUser.role === "ZONAL_HEAD" ||
                    currentUser.role === "BRANCH_COORDINATOR" ||
                    isSuperAdminUser) &&
                    data.settings.organization?.zones && (
                      <div className="ml-4 flex items-center bg-white p-1 pr-2 rounded-xl border border-slate-200 shadow-sm gap-2">
                        <select
                          value={activeBranchId}
                          onChange={(e) => setActiveBranchId(e.target.value)}
                          className="text-sm font-bold bg-slate-50 border-none rounded-lg px-4 py-2 text-slate-700 outline-none hover:bg-slate-100 cursor-pointer"
                        >
                          {(currentUser.role === "SUPER_ADMIN" ||
                            currentUser.role === "ADMIN" ||
                            currentUser.role === "DIRECTORATE_HEAD" ||
                            isSuperAdminUser) && (
                            <option value="ALL">All Directorate (All Zones and Branches)</option>
                          )}
                          {data.settings.organization.zones
                            .filter((z) => {
                              if (currentUser.role === "SUPER_ADMIN" || currentUser.role === "ADMIN" || currentUser.role === "DIRECTORATE_HEAD" || isSuperAdminUser) return true;
                              if (currentUser.role === "ZONAL_HEAD") {
                                const myZone = findOrgZone(currentUser.zoneId, currentUser.branchId);
                                return !myZone || z.id === myZone.id;
                              }
                              if (currentUser.role === "BRANCH_COORDINATOR") {
                                const myBranch = findOrgBranch(currentUser.branchId);
                                const myZone = findOrgZone(currentUser.zoneId, currentUser.branchId);
                                return (
                                  (myZone && z.id === myZone.id) ||
                                  (myBranch && z.branches?.some((b) => b.id === myBranch.id || b.name === myBranch.name))
                                );
                              }
                              return true;
                            })
                            .map((zone) => (
                              <optgroup key={zone.id} label={`Zone: ${zone.name}`}>
                                {currentUser.role !== "BRANCH_COORDINATOR" && (
                                  <option value={`ZONE:${zone.id}`}>All {zone.name} Branches</option>
                                )}
                                {(zone.branches || [])
                                  .filter((b) => {
                                    if (currentUser.role === "BRANCH_COORDINATOR") {
                                      const myBranch = findOrgBranch(currentUser.branchId);
                                      return !myBranch || b.id === myBranch.id || b.name === myBranch.name;
                                    }
                                    return true;
                                  })
                                  .map((b) => (
                                    <option key={b.id || b.name} value={b.id || b.name}>
                                      {b.name}
                                    </option>
                                  ))}
                              </optgroup>
                            ))}
                        </select>
                        {branchTrendData.length > 0 && (
                          <div className="h-8 w-20">
                            <MiniTrendSparkline data={branchTrendData} />
                          </div>
                        )}
                      </div>
                    )}
                </h2>
                <p className="text-slate-500 mt-1 font-medium">
                  Managing ministry activities for{" "}
                  <span className="text-indigo-600 font-bold">
                    {activeChurch === "CM" ? "CM Directorate" : `${activeChurch} Church`}
                  </span>
                  .
                </p>
              </div>

              <div className="flex items-center gap-4">
                <AppSuiteSwitcherButton
                  activeSuiteApp={activeSuiteApp}
                  onSelectApp={setActiveSuiteApp}
                />
                {!isPwaInstalled && (deferredPwaPrompt || isIosDevice) && (
                  <button
                    onClick={handleInstallPwaClick}
                    className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all"
                    title="Install CM App on your device"
                  >
                    <Smartphone size={15} /> Install App
                  </button>
                )}
                <button
                  onClick={toggleFullscreen}
                  className="p-2.5 rounded-xl border bg-white border-slate-200 text-slate-400 hover:text-indigo-600 hover:border-indigo-200 transition-all"
                  title="Toggle Fullscreen"
                >
                  {isFullscreen ? (
                    <Minimize size={20} />
                  ) : (
                    <Maximize size={20} />
                  )}
                </button>

                {/* Notification Bell Desktop */}
                <div className="relative">
                  <button
                    onClick={toggleNotifications}
                    className={`p-2.5 rounded-xl border transition-all ${isNotificationsOpen ? "bg-indigo-50 border-indigo-200 text-indigo-600" : "bg-white border-slate-200 text-slate-400 hover:text-slate-600 hover:border-slate-300"}`}
                  >
                    <Bell size={20} />
                    {myNotifications.length > 0 && (
                      <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[9px] font-bold text-white border-2 border-white">
                        {myNotifications.length}
                      </span>
                    )}
                  </button>
                  {isNotificationsOpen && <NotificationDropdown />}
                </div>

                <div className="flex items-center gap-3 bg-white px-4 py-2 rounded-2xl shadow-sm border border-slate-200">
                  <div
                    className={`p-1.5 rounded-lg ${isAdmin ? "bg-purple-100 text-purple-600" : "bg-indigo-100 text-indigo-600"}`}
                  >
                    {isAdmin ? <UserCog size={16} /> : <Users size={16} />}
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-slate-400 font-bold uppercase tracking-wider">
                      Session
                    </p>
                    <p className="text-sm font-bold text-slate-700">
                      {formatMemberDisplayName(currentUser)}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* View Content - State Preservation & Lazy Mount */}
            {activeSuiteApp === "launcher" && (
              <SuiteLauncherView
                activeSuiteApp={activeSuiteApp}
                onSelectApp={setActiveSuiteApp}
              />
            )}

            {activeSuiteApp !== "cm-app" && activeSuiteApp !== "launcher" && (() => {
              const targetApp = SUITE_APPS.find((a) => a.id === activeSuiteApp);
              if (!targetApp) return null;
              return (
                <ExternalAppFrame
                  app={targetApp}
                  onBackToCm={() => setActiveSuiteApp("cm-app")}
                  onSelectApp={setActiveSuiteApp}
                />
              );
            })()}

            <div
              className="relative"
              style={{ display: activeSuiteApp === "cm-app" ? "block" : "none" }}
            >
              <Suspense fallback={<ViewLoadingFallback />}>
                {showDashboard && visitedViews.has(View.DASHBOARD) && (
                  <div
                    style={{
                      display: currentView === View.DASHBOARD ? "block" : "none",
                    }}
                  >
                    <Dashboard
                      data={data}
                      activeChurch={activeChurch}
                      currentUser={currentUser}
                      activeBranchId={activeBranchId}
                    />
                  </div>
                )}
                {showAttendance && visitedViews.has(View.ATTENDANCE) && (
                  <div
                    style={{
                      display: currentView === View.ATTENDANCE ? "block" : "none",
                    }}
                  >
                    <AttendanceTaker
                      data={data}
                      onUpdate={refreshData}
                      activeChurch={activeChurch}
                      currentUser={currentUser}
                      activeBranchId={activeBranchId}
                    />
                  </div>
                )}
                {showMembers && visitedViews.has(View.MEMBERS) && (
                  <div
                    style={{
                      display: currentView === View.MEMBERS ? "block" : "none",
                    }}
                  >
                    <MembersList
                      data={data}
                      onUpdate={refreshData}
                      activeChurch={activeChurch}
                      currentUser={currentUser}
                      activeBranchId={activeBranchId}
                    />
                  </div>
                )}
                {showAnalytics && visitedViews.has(View.ANALYTICS) && (
                  <div
                    style={{
                      display: currentView === View.ANALYTICS ? "block" : "none",
                    }}
                  >
                    <AnalyticsHub
                      data={data}
                      activeChurch={activeChurch}
                      currentUser={currentUser}
                      activeBranchId={activeBranchId}
                    />
                  </div>
                )}
                {showOutreach && visitedViews.has(View.OUTREACH) && (
                  <div
                    style={{
                      display: currentView === View.OUTREACH ? "block" : "none",
                    }}
                  >
                    <OutreachHub
                      data={data}
                      onUpdate={refreshData}
                      currentUser={currentUser}
                      activeChurch={activeChurch}
                      activeBranchId={activeBranchId}
                    />
                  </div>
                )}
                {showFinances && visitedViews.has(View.FINANCES) && (
                  <div
                    style={{
                      display: currentView === View.FINANCES ? "block" : "none",
                    }}
                  >
                    <Finances
                      data={data}
                      onUpdate={refreshData}
                      activeChurch={activeChurch}
                      currentUser={currentUser}
                      activeBranchId={activeBranchId}
                    />
                  </div>
                )}
                {showReports && visitedViews.has(View.EXPORT) && (
                  <div
                    style={{
                      display: currentView === View.EXPORT ? "block" : "none",
                    }}
                  >
                    <ReportExport
                      data={data}
                      onUpdate={refreshData}
                      activeChurch={activeChurch}
                      currentUser={currentUser}
                      activeBranchId={activeBranchId}
                    />
                  </div>
                )}
                {showSettings && visitedViews.has(View.SETTINGS) && (
                  <div
                    style={{
                      display: currentView === View.SETTINGS ? "block" : "none",
                    }}
                  >
                    <Settings
                      data={data}
                      onUpdate={refreshData}
                      currentUser={currentUser}
                      activeChurch={activeChurch}
                      activeBranchId={activeBranchId}
                    />
                  </div>
                )}
              </Suspense>
            </div>
          </div>
        </div>

        {/* Mobile Bottom Navigation */}
        <SmoothHorizontalMenu
          as="nav"
          storageKey="mobile_bottom_nav"
          activeId={currentView}
          className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 z-40 px-2 py-1 pb-safe flex justify-start sm:justify-around items-center shadow-[0_-4px_20px_-5px_rgba(0,0,0,0.05)] overflow-x-auto gap-2 hide-scrollbar"
        >
          {showDashboard && (
            <MobileNavItem
              view={View.DASHBOARD}
              icon={LayoutDashboard}
              label="Home"
            />
          )}
          {showAttendance && (
            <MobileNavItem
              view={View.ATTENDANCE}
              icon={CalendarCheck}
              label="Attend"
            />
          )}
          {showMembers && (
            <MobileNavItem view={View.MEMBERS} icon={Users} label="People" />
          )}
          {showAnalytics && (
            <MobileNavItem
              view={View.ANALYTICS}
              icon={PieChart}
              label="Stats"
            />
          )}
          {showOutreach && (
            <MobileNavItem
              view={View.OUTREACH}
              icon={HeartHandshake}
              label="Outreach"
            />
          )}
          {showFinances && (
            <MobileNavItem
              view={View.FINANCES}
              icon={Building2}
              label="Finances"
            />
          )}
          {showReports && (
            <MobileNavItem view={View.EXPORT} icon={Share2} label="Reports" />
          )}
          {showSettings && (
            <MobileNavItem
              view={View.SETTINGS}
              icon={SettingsIcon}
              label="Config"
            />
          )}
        </SmoothHorizontalMenu>
      </main>

      {/* Release Notes / Changelog Modal (lazy-loaded only when opened) */}
      {isChangelogOpen && (
        <Suspense fallback={null}>
          <ChangelogModal
            isOpen={isChangelogOpen}
            onClose={() => setIsChangelogOpen(false)}
          />
        </Suspense>
      )}

      {/* iOS / iPhone Add to Home Screen Guide Modal */}
      {showIosInstallModal && (
        <ModalPortal onClose={() => setShowIosInstallModal(false)} zIndexClass="z-[10030]">
          <div className="bg-white rounded-3xl max-w-sm w-full max-h-[90dvh] overflow-y-auto p-6 shadow-2xl border border-slate-100 space-y-4 animate-in zoom-in-95">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2.5 bg-indigo-100 text-indigo-600 rounded-2xl">
                  <Smartphone size={20} />
                </div>
                <h3 className="font-extrabold text-slate-800 text-base">
                  Install on iPhone / iPad
                </h3>
              </div>
              <button
                onClick={() => setShowIosInstallModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-xl"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Install <strong>CM Ministry</strong> on your iPhone home screen for instant full-screen access and accountability notifications:
            </p>
            <ol className="text-xs text-slate-700 space-y-2.5 bg-slate-50 p-4 rounded-2xl border border-slate-200 font-medium">
              <li>
                1. Tap the <strong>Share</strong> button <span className="inline-block px-1.5 py-0.5 bg-white border rounded font-bold">↑</span> at the bottom of Safari.
              </li>
              <li>
                2. Scroll down and tap <strong>"Add to Home Screen"</strong>.
              </li>
              <li>
                3. Tap <strong>"Add"</strong> in the top-right corner, then open the app from your Home Screen and enable Phone Alerts in <strong>Settings</strong>.
              </li>
            </ol>
            <button
              onClick={() => setShowIosInstallModal(false)}
              className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-sm"
            >
              Got It
            </button>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};

export default App;
