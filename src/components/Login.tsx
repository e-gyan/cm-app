import React, { useState, useEffect, useMemo } from "react";
import { Member, MemberType, MemberStatus, FestiveSeasonConfig } from "../types";
import {
  ArrowRight,
  AlertCircle, Database,
  Users,
  Tag,
  RefreshCw,
  Cloud,
  Eye,
  EyeOff,
} from "lucide-react";
import { sanitizeInput } from "../services/securityService";
import { loadData, verifyPasscode, getInstantData } from "../services/storageService";
import { APP_VERSION, APP_RELEASE_NAME } from "../version";
import { ChangelogModal } from "./ChangelogModal";
import { AppLogoSlot } from "./AppLogoSlot";
import { FestiveAmbientOverlay } from "./FestiveAmbientOverlay";
import {
  resolveActiveFestiveTheme,
  getEffectiveFestiveConfig,
  applyFestiveCssVariables,
} from "../lib/festiveSeasons";

interface LoginProps {
  onLogin: (user: Member) => void;
  pendingLinkLabel?: string;
  festiveConfig?: FestiveSeasonConfig;
}

const Login: React.FC<LoginProps> = ({ onLogin, pendingLinkLabel, festiveConfig }) => {
  const [name, setName] = useState("");
  const [passcode, setPasscode] = useState("");
  const [showPasscode, setShowPasscode] = useState(false);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isChangelogOpen, setIsChangelogOpen] = useState(false);

  // Check if data is loaded or default
  const [dataCount, setDataCount] = useState(0);

  
  
  const [hasLocalData, setHasLocalData] = useState(false);
  const [isMigrating, setIsMigrating] = useState(false);

  const effectiveFestiveCfg = useMemo(
    () => getEffectiveFestiveConfig(festiveConfig || getInstantData().settings?.festiveTheme),
    [festiveConfig],
  );
  const activeFestive = useMemo(
    () => resolveActiveFestiveTheme(effectiveFestiveCfg),
    [effectiveFestiveCfg],
  );

  useEffect(() => {
    applyFestiveCssVariables(activeFestive);
  }, [activeFestive]);

  useEffect(() => {
    try {
      const keys = ["appData", "attendance_data", "childrens_ministry_data", "cm_app_data", "settings"];
      for (const k of keys) {
        if (localStorage.getItem(k)) {
          setHasLocalData(true);
          break;
        }
      }
    } catch (e) {
      console.warn("Local storage check failed", e);
    }
  }, []);

  const handleMigrateLocalData = async () => {
    setIsMigrating(true);
    setError("");
    try {
      // Find the most likely data payload
      let rawData = localStorage.getItem("appData") || localStorage.getItem("attendance_data") || localStorage.getItem("cm_app_data");
      
      if (!rawData) {
        setError("No compatible local data found.");
        setIsMigrating(false);
        return;
      }

      const parsed = JSON.parse(rawData);
      
      // We need to import this data. Let's use the DB directly
      const { db } = await import("../services/firebase");
      const { collection, doc, writeBatch } = await import("firebase/firestore");
      
      const batch = writeBatch(db);
      
      let memberCount = 0;
      let attCount = 0;

      if (parsed.members && Array.isArray(parsed.members)) {
        parsed.members.forEach((m: any) => {
          if (!m.id) m.id = doc(collection(db, "members")).id;
          batch.set(doc(db, "members", m.id), m);
          memberCount++;
        });
      }

      if (parsed.attendance && Array.isArray(parsed.attendance)) {
        parsed.attendance.forEach((a: any) => {
          if (!a.id) a.id = doc(collection(db, "attendance")).id;
          batch.set(doc(db, "attendance", a.id), a);
          attCount++;
        });
      }

      await batch.commit();
      
      // Clean up to prevent re-migration
      localStorage.removeItem("appData");
      localStorage.removeItem("attendance_data");
      
      setHasLocalData(false);
      await refreshDataCount();
      setError(`Successfully migrated ${memberCount} members and ${attCount} attendance records from your browser! You can now log in.`);
    } catch (e: any) {
      console.error(e);
      setError("Migration failed: " + e.message);
    } finally {
      setIsMigrating(false);
    }
  };

  const handleInitialSetup = async () => {
    setIsLoading(true);
    try {
      
      await refreshDataCount();
      setError("Database synced!");
    } catch (e: any) {
      console.error(e);
      setError("Failed to initialize database.");
    } finally {
      setIsLoading(false);
    }
  };

  const refreshDataCount = async () => {
    try {
      const data = await loadData();
      setDataCount(data.members?.length || 0);
    } catch (e) {
      console.warn("Could not load data for count", e);
      setDataCount(0);
    }
  };

  useEffect(() => {
    // Initial check
    refreshDataCount();

    // Auto-sync on mount to ensure fresh credentials (e.g. after logout or on new device)
    handleSync();
  }, []);

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      // Force sync when online; fallback to local cache when offline
      if (typeof window === "undefined" || navigator.onLine !== false) {
        await loadData(true);
      }
      refreshDataCount();
    } catch (e: any) {
      console.warn("Login background sync failed", e);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError("");

    const cleanName = sanitizeInput(name);

    try {
      // Optimistic fast login using local data (works both online & offline)
      let result = await verifyPasscode(cleanName, passcode, true);

      // If local authentication fails and user is online, refresh from cloud and retry
      if (!result.success && (result.message === "Invalid credentials." || dataCount === 0) && (typeof window === "undefined" || navigator.onLine !== false)) {
        const fresh = await loadData(true);
        setDataCount(fresh.members?.length || 0);
        if (!fresh.members || fresh.members.length === 0) {
          setError("Could not connect to the cloud database (0 accounts loaded). Verify Firestore rules are deployed and tap Sync.");
          setIsLoading(false);
          return;
        }
        result = await verifyPasscode(cleanName, passcode, false);
      } else if (!result.success) {
        setError(result.message || "Login failed");
        setIsLoading(false);
        return;
      }

      if (result.success && result.member) {
        onLogin(result.member);
      } else {
        setError(result.message || "Login failed");
      }
    } catch (err) {
      setError("An unexpected error occurred.");
    } finally {
      setIsLoading(false);
    }
  };

  const isChristmas = activeFestive.id === "CHRISTMAS";
  const isFestiveActive = activeFestive.id !== "NONE";

  return (
    <div className="min-h-screen bg-[#f5f5f7] flex items-center justify-center p-4 relative overflow-hidden">
      <FestiveAmbientOverlay
        theme={activeFestive}
        enabled={effectiveFestiveCfg.enabled && effectiveFestiveCfg.showSubtleParticles}
      />

      {/* Abstract Purpose-Driven Ministry Background (Adapts Automatically to Christian Festive Seasons) */}
      <div className="absolute inset-0 overflow-hidden z-0 pointer-events-none" aria-hidden="true">
        <svg
          className="w-full h-full object-cover"
          viewBox="0 0 1440 900"
          preserveAspectRatio="xMidYMid slice"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id="loginSky" x1="0" y1="0" x2="1440" y2="900" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={isChristmas ? "#fef2f2" : "#eef2ff"} />
              <stop offset="48%" stopColor="#f5f5f7" />
              <stop offset="100%" stopColor={isChristmas ? "#ecfdf5" : "#e0e7ff"} />
            </linearGradient>
            <radialGradient id="loginWarmDawn" cx="82%" cy="18%" r="45%">
              <stop offset="0%" stopColor={activeFestive.goldHex} stopOpacity={isFestiveActive ? "0.34" : "0.42"} />
              <stop offset="55%" stopColor={activeFestive.primaryHex} stopOpacity="0.14" />
              <stop offset="100%" stopColor="#f5f5f7" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="loginIndigoMist" cx="16%" cy="84%" r="48%">
              <stop offset="0%" stopColor={activeFestive.secondaryHex} stopOpacity="0.22" />
              <stop offset="100%" stopColor="#f5f5f7" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="loginWave1" x1="0" y1="620" x2="1440" y2="900" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={activeFestive.primaryHex} stopOpacity="0.10" />
              <stop offset="100%" stopColor={activeFestive.secondaryHex} stopOpacity="0.03" />
            </linearGradient>
            <linearGradient id="loginWave2" x1="0" y1="700" x2="1440" y2="900" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={activeFestive.secondaryHex} stopOpacity="0.09" />
              <stop offset="100%" stopColor={activeFestive.goldHex} stopOpacity="0.04" />
            </linearGradient>
          </defs>

          <rect width="1440" height="900" fill="url(#loginSky)" />
          <rect width="1440" height="900" fill="url(#loginWarmDawn)" />
          <rect width="1440" height="900" fill="url(#loginIndigoMist)" />

          {/* Concentric Sanctuary Arches (Shelter and Continuity) */}
          <g stroke={activeFestive.primaryHex} strokeOpacity="0.11" strokeWidth="1.5">
            <path d="M980 900V430C980 280.883 1100.88 160 1250 160C1399.12 160 1520 280.883 1520 430V900" />
            <path d="M1040 900V450C1040 334.02 1134.02 240 1250 240C1365.98 240 1460 334.02 1460 450V900" />
            <path d="M-80 900V520C-80 398.497 18.497 300 140 300C261.503 300 360 398.497 360 520V900" />
          </g>

          {/* Ascending Growth / Snowdrift Curves */}
          <path
            d="M0 710C260 620 470 760 760 660C1050 560 1230 650 1440 570V900H0V710Z"
            fill="url(#loginWave1)"
          />
          <path
            d="M0 790C310 710 610 835 940 735C1170 665 1310 725 1440 695V900H0V790Z"
            fill="url(#loginWave2)"
          />

          {/* Subtle Guiding Light Orbs */}
          <circle cx="1180" cy="190" r="7" fill={activeFestive.goldHex} fillOpacity="0.48" />
          <circle cx="1232" cy="155" r="4.5" fill={activeFestive.primaryHex} fillOpacity="0.35" />
          <circle cx="176" cy="245" r="6" fill={activeFestive.secondaryHex} fillOpacity="0.28" />
          <circle cx="222" cy="212" r="3.5" fill={activeFestive.goldHex} fillOpacity="0.45" />
        </svg>
      </div>

      <div className="bg-white/82 backdrop-blur-2xl rounded-[28px] shadow-[0_24px_64px_-16px_rgba(15,23,42,0.16)] w-full max-w-5xl flex overflow-hidden z-10 min-h-[600px] border border-white/80 animate-in fade-in zoom-in-95 duration-500">
        {/* Left Side - Abstract Purpose-Driven Visual (Apple + Seasonal Adaptation) */}
        <div
          className={`hidden md:flex w-1/2 bg-gradient-to-br ${activeFestive.loginPanelGradient} p-12 flex-col justify-between text-white relative overflow-hidden`}
        >
          <svg
            className="absolute inset-0 w-full h-full pointer-events-none"
            viewBox="0 0 600 720"
            preserveAspectRatio="xMidYMid slice"
            fill="none"
            aria-hidden="true"
          >
            <defs>
              <radialGradient id="panelLight" cx="76%" cy="22%" r="54%">
                <stop offset="0%" stopColor="#fde68a" stopOpacity="0.34" />
                <stop offset="60%" stopColor="#ffffff" stopOpacity="0.08" />
                <stop offset="100%" stopColor="#000000" stopOpacity="0" />
              </radialGradient>
              <linearGradient id="panelArch" x1="120" y1="680" x2="520" y2="140" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#fde68a" stopOpacity="0.08" />
              </linearGradient>
            </defs>
            <rect width="600" height="720" fill="url(#panelLight)" />
            {/* Layered Sanctuary Arches */}
            <path d="M120 720V380C120 225.36 245.36 100 400 100C554.64 100 680 225.36 680 380V720" stroke="url(#panelArch)" strokeWidth="2.5" />
            <path d="M185 720V400C185 281.259 281.259 185 400 185C518.741 185 615 281.259 615 400V720" stroke="url(#panelArch)" strokeWidth="2" />
            <path d="M250 720V425C250 342.157 317.157 275 400 275C482.843 275 550 342.157 550 425V720" stroke="#ffffff" strokeOpacity="0.14" strokeWidth="1.5" />
            {/* Christmas Garland Sweeps and Warm Ornaments */}
            {isChristmas && (
              <g opacity="0.55">
                <path d="M-20 40 C 120 120, 260 115, 420 25 C 490 -10, 560 40, 620 85" stroke="#fde68a" strokeWidth="2" strokeDasharray="3 6" />
                <circle cx="145" cy="96" r="10" fill="#dc2626" stroke="#fde68a" strokeWidth="2" />
                <circle cx="295" cy="82" r="8" fill="#10b981" stroke="#fde68a" strokeWidth="1.8" />
                <circle cx="445" cy="36" r="11" fill="#f59e0b" stroke="#fef3c7" strokeWidth="2" />
                {/* Subtle evergreen pine bough silhouette along bottom */}
                <path d="M0 720 L55 620 L110 720 Z" fill="#064e3b" fillOpacity="0.45" />
                <path d="M75 720 L150 580 L225 720 Z" fill="#065f46" fillOpacity="0.38" />
                <path d="M440 720 L515 595 L590 720 Z" fill="#064e3b" fillOpacity="0.42" />
              </g>
            )}
            {/* Protective Shepherd Embrace Sweep */}
            <path d="M-40 610C130 500 295 510 640 370" stroke="#fde68a" strokeOpacity="0.22" strokeWidth="2" />
            <path d="M-40 660C155 560 330 570 640 450" stroke="#ffffff" strokeOpacity="0.16" strokeWidth="1.5" />
            {/* Four Subtle Church Unit Nodes */}
            <circle cx="400" cy="224" r="6" fill="#fde68a" fillOpacity="0.78" />
            <circle cx="342" cy="252" r="3.5" fill="#fef3c7" fillOpacity="0.65" />
            <circle cx="458" cy="252" r="3.5" fill="#fef3c7" fillOpacity="0.65" />
            <circle cx="400" cy="280" r="3" fill="#ffffff" fillOpacity="0.55" />
          </svg>
          <div className="relative z-10">
            <div className="flex items-center justify-between gap-3 mb-6">
              <div className="w-14 h-14 bg-white/15 backdrop-blur-md rounded-2xl flex items-center justify-center shadow-lg border border-white/25 p-1.5">
                <AppLogoSlot size={42} />
              </div>
              {isFestiveActive && (
                <span className="px-3.5 py-1.5 rounded-full bg-white/15 backdrop-blur-md border border-amber-200/40 text-amber-100 text-xs font-bold tracking-tight shadow-sm">
                  {activeFestive.greeting}
                </span>
              )}
            </div>
            <h1 className="text-4xl font-bold mb-4 tracking-tight leading-[1.12]">
              Children's Ministry Directorate
              <br />
              Platform
            </h1>
            <p className="text-white/85 text-lg leading-relaxed font-medium">
              {isFestiveActive
                ? `${activeFestive.subtitle} Seamlessly track attendance, shepherd every child, and celebrate a thriving ministry family.`
                : "Seamlessly track attendance, shepherd every child, and generate insights for a thriving ministry family."}
            </p>
          </div>
          <div className="relative z-10 flex justify-between items-center text-sm text-indigo-200">
            <button
              type="button"
              onClick={() => setIsChangelogOpen(true)}
              className="hover:text-white transition-colors flex items-center gap-2 font-semibold group text-left"
              title="View Release Changelog"
            >
              <span>© {new Date().getFullYear()} CMD Platform</span>
              <span className="px-2 py-0.5 rounded-full bg-white/20 text-white text-[11px] font-bold group-hover:bg-white/30 transition-all flex items-center gap-1">
                <Tag size={10} /> v{APP_VERSION}
              </span>
            </button>
            <span className="flex items-center gap-1 opacity-70">
              <Cloud size={12} /> Connected
            </span>
          </div>
        </div>

        {/* Right Side - Form */}
        <div className="w-full md:w-1/2 p-8 md:p-12 flex flex-col justify-center relative">
          {/* Mobile Sync/Status */}
          <div className="absolute top-4 right-4 flex items-center gap-2">
            <button
              onClick={handleSync}
              disabled={isSyncing}
              className={`p-2 rounded-full text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-all ${isSyncing ? "animate-spin text-indigo-600" : ""}`}
              title="Refresh Data"
            >
              <RefreshCw size={18} />
            </button>
          </div>

          <div className="max-w-sm mx-auto w-full">
            <div className="text-center mb-8">
              <div className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg overflow-hidden">
                <AppLogoSlot size={64} />
              </div>
              <h2 className="text-3xl font-extrabold text-slate-900 tracking-tight">
                {isFestiveActive ? activeFestive.greeting : "Welcome Back"}
              </h2>
              <p className="text-slate-500 mt-2 font-medium">
                Sign in to continue
              </p>
              {isFestiveActive && (
                <div className={`mt-2.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-bold ${activeFestive.pillClass}`}>
                  <span>{activeFestive.badgeText}</span>
                </div>
              )}
              {pendingLinkLabel && (
                <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-bold">
                  <span>Opening: {pendingLinkLabel}</span>
                </div>
              )}
              
              
              {hasLocalData && dataCount === 0 && (
                <div className="mt-3 flex flex-col items-center gap-3 bg-emerald-50 p-4 rounded-xl border border-emerald-100">
                  <div className="inline-flex items-center gap-2 text-emerald-700 text-xs font-bold">
                    <Database size={14} />
                    <span>Previous Local Data Detected!</span>
                  </div>
                  <p className="text-xs text-emerald-600 text-center">We found your old records saved in this browser. Migrate them to the new cloud database now.</p>
                  <button type="button" onClick={handleMigrateLocalData} disabled={isMigrating} className="text-xs bg-emerald-600 text-white px-4 py-2 rounded-lg font-bold hover:bg-emerald-700 w-full">
                    {isMigrating ? "Migrating..." : "Restore My 9 Months of Records"}
                  </button>
                </div>
              )}

              {dataCount === 0 && !isSyncing && (
                <div className="mt-3 flex flex-col items-center gap-3 bg-indigo-50 p-4 rounded-xl border border-indigo-100">
                  <div className="inline-flex items-center gap-2 text-indigo-700 text-xs font-bold">
                    <AlertCircle size={14} />
                    <span>Database Empty (First Time Setup)</span>
                  </div>
                  <button type="button" onClick={handleInitialSetup} disabled={isLoading} className="text-xs bg-indigo-600 text-white px-4 py-2 rounded-lg font-bold hover:bg-indigo-700">
                    Generate Initial Admin & Demo Data
                  </button>
                </div>
              )}

              {isSyncing && (
                <div className="mt-3 inline-flex items-center gap-2 px-3 py-1 bg-blue-50 text-blue-700 text-xs font-bold rounded-full border border-blue-100">
                  <RefreshCw size={12} className="animate-spin" />
                  <span>Syncing Credentials...</span>
                </div>
              )}
            </div>

            <form onSubmit={handleLogin} className="space-y-6">
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider ml-1">
                  Full Name
                </label>
                <input
                  type="text"
                  placeholder="provide your assigned name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-5 py-4 bg-slate-50 border border-slate-200 rounded-2xl focus:ring-4 focus:ring-indigo-100 focus:border-indigo-500 focus:bg-white outline-none transition-all duration-200 font-medium text-slate-900 placeholder:text-slate-400"
                  required
                />
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider ml-1">
                  Access Code
                </label>
                <div className="relative">
                  <input
                    type={showPasscode ? "text" : "password"}
                    placeholder="••••"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    className="w-full px-5 py-4 bg-slate-50 border border-slate-200 rounded-2xl focus:ring-4 focus:ring-indigo-100 focus:border-indigo-500 focus:bg-white outline-none transition-all duration-200 font-mono tracking-widest text-lg text-slate-900 placeholder:text-slate-300 pr-12"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode(!showPasscode)}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-indigo-600 transition-colors p-1"
                    tabIndex={-1}
                  >
                    {showPasscode ? <EyeOff size={20} /> : <Eye size={20} />}
                  </button>
                </div>
              </div>

              {error && (
                <div className="bg-red-50 text-red-600 p-4 rounded-2xl text-sm flex items-center gap-3 animate-in slide-in-from-top-2 border border-red-100 shadow-sm">
                  <AlertCircle size={20} className="shrink-0" />
                  <span className="font-bold">{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full bg-indigo-600 hover:bg-indigo-700 text-white py-4 rounded-2xl font-bold text-lg shadow-lg shadow-indigo-200 hover:shadow-xl hover:shadow-indigo-300 transition-all active:scale-[0.98] flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed disabled:transform-none"
              >
                {isLoading ? "Verifying..." : "Sign In"}
                {!isLoading && <ArrowRight size={20} />}
              </button>
            </form>

            {/* Version & Sync Footer */}
            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
              <button
                type="button"
                onClick={() => setIsChangelogOpen(true)}
                className="hover:text-indigo-600 transition-colors font-bold flex items-center gap-1.5 py-1 px-2 rounded-lg hover:bg-indigo-50/60"
                title="View Release Changelog"
              >
                <Tag size={13} className="text-indigo-600" />
                <span>v{APP_VERSION}</span>
                <span className="text-[10px] text-slate-400 font-medium hidden sm:inline">
                  • What's New
                </span>
              </button>

              <button
                type="button"
                onClick={handleSync}
                disabled={isSyncing}
                className="font-bold text-slate-400 hover:text-indigo-600 transition-colors flex items-center gap-1 py-1 px-2 rounded-lg hover:bg-slate-50"
              >
                <RefreshCw
                  size={12}
                  className={isSyncing ? "animate-spin text-indigo-600" : ""}
                />
                {isSyncing ? "Syncing..." : "Refresh Data"}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Changelog Modal */}
      <ChangelogModal
        isOpen={isChangelogOpen}
        onClose={() => setIsChangelogOpen(false)}
      />
    </div>
  );
};

export default Login;
