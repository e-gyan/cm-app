import React, { useState, useEffect, useMemo, useRef } from "react";
import { AppData, Member, AppSettings, RoleCategoryConfig, ChurchUnitConfig, StatusAutomationConfig, ShareableComponentLink } from "../types";
import {
  updateSettings,
  updateMember,
  renameBranchCascade,
  renameZoneCascade,
  regroupFnfAndFirstTimers,
  getEffectiveStatusAutomationConfig,
  applyStatusAutomationRulesNow,
  computeStorageArchitectureHealth,
  migrateToPartitionedShardsNow,
  deleteAttendanceRecord,
  flushPendingWrites,
  loadData,
  getLastSyncStatus,
} from "../services/storageService";
import {
  getDriveArchiveStatus,
  syncExistingDbPhotosToDrive,
  DriveArchiveStatusResponse,
} from "../services/driveArchiveClient";
import {
  getPythonComputeStatus,
  PythonServiceStatus,
} from "../services/pythonBridgeClient";
import { getEffectiveRoleCategories, getEffectiveChurchConfigs } from "../lib/teacherDivision";
import { hasRoleSubfeature } from "../lib/permissions";
import { doc, getDoc } from "firebase/firestore";
import { db, loginWithGoogle } from "../services/firebase";
import { APP_VERSION, APP_RELEASE_NAME } from "../version";
import { SmoothHorizontalMenu } from "./SmoothHorizontalMenu";
import { AppLogoSlot } from "./AppLogoSlot";
import { SmoothNumberInput, SmoothTextInput } from "./SmoothInputs";
import { getEffectiveHumanIntelligenceConfig } from "../services/humanIntelligenceService";

const ChangelogModal = React.lazy(() =>
  import("./ChangelogModal").then((m) => ({ default: m.ChangelogModal })),
);
const ShepherdAllocationManager = React.lazy(() =>
  import("./ShepherdAllocationManager").then((m) => ({ default: m.ShepherdAllocationManager })),
);
const CertificateDesignerPanel = React.lazy(() =>
  import("./CertificateDesignerPanel").then((m) => ({ default: m.CertificateDesignerPanel })),
);
import {
  Settings as SettingsIcon,
  Cloud,
  List,
  Save,
  RefreshCw,
  AlertCircle,
  CheckCircle,
  Database,
  Activity,
  Terminal,
  Palette,
  Wrench,
  Trash2,
  Building2,
  MapPin,
  Layers,
  Plus,
  ChevronRight,
  ChevronDown,
  ShieldCheck,
  Check,
  Search,
  Tag,
  RotateCcw,
  LayoutDashboard,
  Users,
  CalendarCheck,
  HeartHandshake,
  PieChart,
  Share2,
  Lock,
  Unlock,
  Edit2,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  ChevronLeft,
  Calendar,
  Sliders,
  UserCheck,
  Info,
  Bell,
  Smartphone,
  Link2,
  Copy,
  Award,
  Upload,
  Heart,
} from "lucide-react";
import { themeColorPalettes, applyTheme } from "../lib/theme";
import {
  FESTIVE_THEME_META,
  getEffectiveFestiveConfig,
  resolveActiveFestiveTheme,
  applyFestiveCssVariables,
} from "../lib/festiveSeasons";
import { FestiveSeasonConfig, FestiveSeasonId } from "../types";
import { APP_FEATURES_REGISTRY, DEFAULT_SETTINGS } from "../constants";

interface SettingsProps {
  data: AppData;
  onUpdate: () => void;
  currentUser: Member;
  activeChurch: string;
  activeBranchId?: string;
}

const Settings: React.FC<SettingsProps> = ({
  data,
  onUpdate,
  currentUser,
  activeChurch,
  activeBranchId,
}) => {
  const isAdmin =
    currentUser.role === "ADMIN" || currentUser.role === "SUPER_ADMIN";
  const [activeTab, setActiveTab] = useState<
    "GENERAL" | "COMPONENTS" | "ALLOCATIONS" | "CHURCHES" | "ORGANIZATION" | "CLOUD" | "THEME" | "PERMISSIONS" | "MAINTENANCE"
  >(() => {
    return (
      (sessionStorage.getItem("settings_activeTab") as
        "GENERAL" | "COMPONENTS" | "ALLOCATIONS" | "CHURCHES" | "ORGANIZATION" | "CLOUD" | "THEME" | "PERMISSIONS" | "MAINTENANCE") ||
      "GENERAL"
    );
  });

  useEffect(() => {
    sessionStorage.setItem("settings_activeTab", activeTab);
  }, [activeTab]);

  const [isSettingsMenuCollapsed, setIsSettingsMenuCollapsed] = useState<boolean>(() => {
    return sessionStorage.getItem("settings_menu_collapsed") === "true";
  });
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);

  useEffect(() => {
    sessionStorage.setItem("settings_menu_collapsed", String(isSettingsMenuCollapsed));
  }, [isSettingsMenuCollapsed]);

  // Local state for editing — only resync from props when external settings actually changed
  const [localSettings, setLocalSettings] = useState<AppSettings>(
    data.settings,
  );
  const lastExternalSettingsJsonRef = useRef<string>(
    JSON.stringify(data.settings || {}),
  );

  useEffect(() => {
    if (!data.settings) return;
    const incomingJson = JSON.stringify(data.settings);
    if (incomingJson !== lastExternalSettingsJsonRef.current) {
      lastExternalSettingsJsonRef.current = incomingJson;
      setLocalSettings(data.settings);
    }
  }, [data.settings]);

  const [isSavingPerms, setIsSavingPerms] = useState(false);
  const [permsSaveSuccess, setPermsSaveSuccess] = useState(false);

  const [newChurch, setNewChurch] = useState("");
  const [newChurchName, setNewChurchName] = useState("");
  const [newChurchMinAge, setNewChurchMinAge] = useState<string>("0");
  const [newChurchMaxAge, setNewChurchMaxAge] = useState<string>("13");
  const [newChurchNext, setNewChurchNext] = useState<string>("Teens");
  const [editingChurchCode, setEditingChurchCode] = useState<string | null>(null);
  const [editingChurchDraft, setEditingChurchDraft] = useState<ChurchUnitConfig | null>(null);
  const [statusMsg, setStatusMsg] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [selectedConfigChurch, setSelectedConfigChurch] = useState(activeChurch);
  const [isChangelogOpen, setIsChangelogOpen] = useState(false);
  const [isRegrouping, setIsRegrouping] = useState(false);
  const [isApplyingStatusRules, setIsApplyingStatusRules] = useState(false);
  const [isMigratingShards, setIsMigratingShards] = useState(false);
  const [pythonSidecarStatus, setPythonSidecarStatus] = useState<PythonServiceStatus | null>(null);
  const [isCheckingPython, setIsCheckingPython] = useState(false);

  useEffect(() => {
    if (activeTab !== "CLOUD") return;
    let active = true;
    getPythonComputeStatus().then((st) => {
      if (active) setPythonSidecarStatus(st);
    });
    return () => {
      active = false;
    };
  }, [activeTab]);

  const [duplicateRecords, setDuplicateRecords] = useState<{
    date: string;
    churchId: string;
    records: any[];
  }[]>([]);

  const scanForDuplicates = () => {
    const recordsByDateAndChurch = {};
    data.attendance.forEach(record => {
      const key = `${record.date}_${record.churchId}`;
      if (!recordsByDateAndChurch[key]) recordsByDateAndChurch[key] = [];
      recordsByDateAndChurch[key].push(record);
    });

    const duplicates = Object.keys(recordsByDateAndChurch)
      .filter(key => recordsByDateAndChurch[key].length > 1)
      .map(key => {
        const [date, churchId] = key.split('_');
        return { date, churchId, records: recordsByDateAndChurch[key] };
      });

    setDuplicateRecords(duplicates);
    
    if (duplicates.length === 0) {
      setStatusMsg({ type: "success", text: "No duplicates found!" });
    } else {
      setStatusMsg({ type: "error", text: `Found ${duplicates.length} duplicate groups.` });
    }
  };

  const deleteDuplicateRecord = async (recordToDelete: any) => {
    if (!window.confirm("Are you sure you want to delete this attendance record? This action cannot be undone.")) return;
    if (recordToDelete?.id) {
      await deleteAttendanceRecord(recordToDelete.id);
      onUpdate();
      setStatusMsg({ type: "success", text: "Duplicate record deleted and synced to database." });
      scanForDuplicates();
    }
  };

  const [permTab, setPermTab] = useState<"MATRIX" | "INDIVIDUAL">("INDIVIDUAL");
  const [selectedRoleForPerms, setSelectedRoleForPerms] = useState<string>("TEACHER");
  const [permSearchQuery, setPermSearchQuery] = useState<string>("");
  const [expandedFeatures, setExpandedFeatures] = useState<Set<string>>(
    new Set(["Dashboard", "People Hub", "Attendance", "Outreach", "Analytics", "Finances", "Reports", "Settings"])
  );
  const [newZoneName, setNewZoneName] = useState<string>("");
  const [isAddingZone, setIsAddingZone] = useState<boolean>(false);
  const [branchInputByZone, setBranchInputByZone] = useState<Record<string, string>>({});
  const [editingZoneId, setEditingZoneId] = useState<string | null>(null);
  const [editingZoneName, setEditingZoneName] = useState<string>("");
  const [editingBranchId, setEditingBranchId] = useState<string | null>(null);
  const [editingBranchName, setEditingBranchName] = useState<string>("");
  const [newRoleLabel, setNewRoleLabel] = useState<string>("");
  const [newRoleGroup, setNewRoleGroup] = useState<"SHEPHERD" | "MEMBER">("SHEPHERD");
  const [newRolePrefix, setNewRolePrefix] = useState<string>("");
  const [editingRoleCatId, setEditingRoleCatId] = useState<string | null>(null);
  const [editingRoleCatLabel, setEditingRoleCatLabel] = useState<string>("");
  const [editingRoleCatPrefix, setEditingRoleCatPrefix] = useState<string>("");
  const [isSyncing, setIsSyncing] = useState(false);
  const [cloudLastUpdated, setCloudLastUpdated] = useState<number | null>(null);
  const [driveStatus, setDriveStatus] = useState<DriveArchiveStatusResponse | null>(null);
  const [isSyncingDrivePhotos, setIsSyncingDrivePhotos] = useState(false);
  const [driveSyncProgress, setDriveSyncProgress] = useState<string>("");

  // Church Direct Access Links state
  const [editingLinkId, setEditingLinkId] = useState<string | null>(null);
  const [linkLabel, setLinkLabel] = useState<string>("");
  const [linkChurch, setLinkChurch] = useState<string>("UJ");
  const [linkBranchId, setLinkBranchId] = useState<string>(activeBranchId || "ALL");
  const [linkTargetView, setLinkTargetView] = useState<ShareableComponentLink["targetView"]>("ATTENDANCE");
  const [linkAllowedSubfeatures, setLinkAllowedSubfeatures] = useState<string[]>([]);
  const [linkSlug, setLinkSlug] = useState<string>("");
  const [linkAllowedRoles, setLinkAllowedRoles] = useState<string[]>([
    "TEACHER",
    "VOLUNTEER",
    "BRANCH_COORDINATOR",
    "ZONAL_HEAD",
    "ADMIN",
    "DIRECTORATE_HEAD",
    "SUPER_ADMIN",
  ]);
  const [linkAutoFocusSunday, setLinkAutoFocusSunday] = useState<boolean>(true);
  const [linkStrictComponentOnly, setLinkStrictComponentOnly] = useState<boolean>(true);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);
  const [logoFitMode, setLogoFitMode] = useState<"FIT" | "FILL">("FIT");
  const [logoUploadFeedback, setLogoUploadFeedback] = useState<string | null>(null);
  const appLogoInputRef = useRef<HTMLInputElement | null>(null);

  const [activeComponentSection, setActiveComponentSection] = useState<
    | "ATTENDANCE"
    | "STATUS_RULES"
    | "HUMAN_INTEL"
    | "CERT_STUDIO"
    | "DIRECT_LINKS"
    | "DRIVE_ARCHIVE"
    | "NOTIFICATIONS"
    | "ROLE_CATEGORIES"
    | "ALL"
  >(() => {
    try {
      const saved = sessionStorage.getItem("cm_settings_component_section");
      if (
        saved === "ATTENDANCE" ||
        saved === "STATUS_RULES" ||
        saved === "HUMAN_INTEL" ||
        saved === "CERT_STUDIO" ||
        saved === "DIRECT_LINKS" ||
        saved === "DRIVE_ARCHIVE" ||
        saved === "NOTIFICATIONS" ||
        saved === "ROLE_CATEGORIES" ||
        saved === "ALL"
      ) {
        return saved;
      }
    } catch {}
    return "ATTENDANCE";
  });

  const handleSelectComponentSection = (
    sec:
      | "ATTENDANCE"
      | "STATUS_RULES"
      | "HUMAN_INTEL"
      | "CERT_STUDIO"
      | "DIRECT_LINKS"
      | "DRIVE_ARCHIVE"
      | "NOTIFICATIONS"
      | "ROLE_CATEGORIES"
      | "ALL",
  ) => {
    setActiveComponentSection(sec);
    try {
      sessionStorage.setItem("cm_settings_component_section", sec);
    } catch {}
  };

  useEffect(() => {
    getDriveArchiveStatus().then((st) => {
      if (st) setDriveStatus(st);
    });
  }, []);

  const handleInspectCloud = async () => {
    try {
                  const docRef = doc(db, "appData", "main");
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        const cloudD = docSnap.data();
        setCloudLastUpdated(cloudD.lastUpdated || null);
        const memberCount = Array.isArray(cloudD.members) ? cloudD.members.length : 0;
        const attCount = Array.isArray(cloudD.attendance) ? cloudD.attendance.length : 0;
        setStatusMsg({
          type: "success",
          text: `Cloud document verified (${memberCount} profiles, ${attCount} attendance records). Raw PII is redacted from console logs.`,
        });
      } else {
        console.log("=== RAW FIRESTORE DOCUMENT: NOT FOUND ===");
        setStatusMsg({
          type: "error",
          text: "Document appData/main not found.",
        });
      }
    } catch (e: any) {
      console.error(e);
      setStatusMsg({
        type: "error",
        text: "Failed to fetch raw document: " + e.message,
      });
    }
  };

  const saveConfig = async () => {
    setIsSavingPerms(true);
    try {
      lastExternalSettingsJsonRef.current = JSON.stringify(localSettings || {});
      await updateSettings(localSettings, true);
      const syncState = getLastSyncStatus();
      if (syncState.state === "OFFLINE_QUEUED") {
        setStatusMsg({
          type: "success",
          text: "Saved locally and queued - will sync automatically when back online",
        });
      } else if (syncState.state === "ERROR") {
        setStatusMsg({
          type: "error",
          text: `Saved locally, retrying cloud sync: ${syncState.errorMessage || "Connection issue"}`,
        });
      } else {
        setStatusMsg({ type: "success", text: "Settings saved and synced to database" });
      }
      setPermsSaveSuccess(true);
      setTimeout(() => setPermsSaveSuccess(false), 3000);
      setTimeout(() => setStatusMsg(null), 3500);
      onUpdate();
    } catch (e: any) {
      console.error("Save settings error:", e);
      setStatusMsg({ type: "error", text: "Failed to save: " + (e.message || String(e)) });
    } finally {
      setIsSavingPerms(false);
    }
  };

  const handleAddChurch = () => {
    if (newChurch && !localSettings.churches.includes(newChurch)) {
      setLocalSettings({
        ...localSettings,
        churches: [...localSettings.churches, newChurch],
      });
      setNewChurch("");
    }
  };

  const handleRemoveChurch = (church: string) => {
    if (
      window.confirm(
        `Remove ${church} from active list? Historic data will remain.`,
      )
    ) {
      setLocalSettings({
        ...localSettings,
        churches: localSettings.churches.filter((c) => c !== church),
      });
    }
  };

  const handleManualSync = async () => {
    if (
      !window.confirm(
        "Flush pending changes and pull latest data from the cloud database now?",
      )
    )
      return;
    setIsSyncing(true);
    try {
      await flushPendingWrites();
      await loadData(true);
      onUpdate();
      setStatusMsg({ type: "success", text: "Cloud database sync completed" });
    } catch (err: any) {
      setStatusMsg({ type: "error", text: "Sync failed: " + (err?.message || "Network error") });
    } finally {
      setIsSyncing(false);
    }
  };

  
  

  const handleForcePush = async () => {
    setIsSyncing(true);
    try {
      await (true);
      setStatusMsg({ type: "success", text: "Cloud push successful" });
    } catch (err: any) {
      setStatusMsg({ type: "error", text: err.message || "Push failed" });
    }
    setIsSyncing(false);
  };

  const ROLES_LIST = [
    { id: "SUPER_ADMIN", label: "Super Admin", color: "purple", desc: "Full platform access" },
    { id: "ADMIN", label: "Administrator", color: "indigo", desc: "Full administrative access" },
    { id: "DIRECTORATE_HEAD", label: "Directorate Head", color: "blue", desc: "Directorate oversight and reports" },
    { id: "ZONAL_HEAD", label: "Zonal Head", color: "emerald", desc: "Zonal oversight and branch coordination" },
    { id: "BRANCH_COORDINATOR", label: "Branch Coordinator", color: "teal", desc: "Branch operations and reporting" },
    { id: "TEACHER", label: "Shepherd", color: "amber", desc: "Attendance, outreach, and prayer logs" },
    { id: "VOLUNTEER", label: "Volunteer / Helper", color: "slate", desc: "Attendance check-in support" },
  ];

  const getFeatureIconComponent = (iconName: string) => {
    switch (iconName) {
      case "LayoutDashboard": return LayoutDashboard;
      case "Users": return Users;
      case "CalendarCheck": return CalendarCheck;
      case "HeartHandshake": return HeartHandshake;
      case "PieChart": return PieChart;
      case "Database": return Database;
      case "Share2": return Share2;
      case "Settings": return SettingsIcon;
      default: return ShieldCheck;
    }
  };

  const getRolePermissions = (role: string): string[] => {
    if (localSettings.permissions && role in localSettings.permissions) {
      return localSettings.permissions[role] || [];
    }
    return (DEFAULT_SETTINGS.permissions as Record<string, string[]>)?.[role] || [];
  };

  const isRoleFullAdmin = (role: string): boolean => {
    const perms = getRolePermissions(role);
    return perms.includes("ALL") || role === "SUPER_ADMIN";
  };

  const hasRoleFeature = (role: string, featureId: string): boolean => {
    if (role === "SUPER_ADMIN") return true;
    const perms = getRolePermissions(role);
    if (perms.includes("ALL")) return true;
    if (perms.includes(featureId)) return true;
    const feature = APP_FEATURES_REGISTRY.find((f) => f.id === featureId);
    if (feature && feature.subfeatures.some((sf) => perms.includes(`${featureId}.${sf.id}`))) {
      return true;
    }
    return false;
  };

  const hasRoleSubfeature = (role: string, featureId: string, subId: string): boolean => {
    if (role === "SUPER_ADMIN") return true;
    const perms = getRolePermissions(role);
    if (perms.includes("ALL")) return true;
    const subKey = `${featureId}.${subId}`;
    if (perms.includes(subKey)) return true;
    const hasAnySubKey = perms.some((p) => p.startsWith(`${featureId}.`));
    if (perms.includes(featureId) && !hasAnySubKey) {
      return true;
    }
    return false;
  };

  const savePermissionsToDb = async (newPerms: Record<string, string[]>, successText?: string) => {
    setIsSavingPerms(true);
    setPermsSaveSuccess(false);

    // Merge with DEFAULT_SETTINGS to ensure all roles exist in the database document
    const fullPermissions: Record<string, string[]> = {
      ...DEFAULT_SETTINGS.permissions,
      ...(localSettings.permissions || {}),
      ...newPerms,
    };

    const updated = {
      ...localSettings,
      permissions: fullPermissions,
    };

    setLocalSettings(updated);

    try {
      await updateSettings(updated);
      onUpdate();
      setPermsSaveSuccess(true);
      if (successText) {
        setStatusMsg({ type: "success", text: successText });
        setTimeout(() => setStatusMsg(null), 3000);
      }
      setTimeout(() => setPermsSaveSuccess(false), 3500);
    } catch (err: any) {
      console.error("Failed to save permissions to database:", err);
      setStatusMsg({ type: "error", text: "Failed to save permissions to database: " + (err.message || String(err)) });
      setTimeout(() => setStatusMsg(null), 5000);
    } finally {
      setIsSavingPerms(false);
    }
  };

  const toggleFeatureForRole = async (role: string, featureId: string) => {
    const currentPerms = getRolePermissions(role);
    let rolePerms = [...currentPerms];
    const feature = APP_FEATURES_REGISTRY.find((f) => f.id === featureId);
    if (!feature) return;

    const subKeys = feature.subfeatures.map((sf) => `${featureId}.${sf.id}`);
    const isCurrentlyActive = hasRoleFeature(role, featureId);

    if (rolePerms.includes("ALL")) {
      const allOtherPerms: string[] = [];
      APP_FEATURES_REGISTRY.forEach((f) => {
        if (f.id !== featureId) {
          allOtherPerms.push(f.id);
          f.subfeatures.forEach((sf) => allOtherPerms.push(`${f.id}.${sf.id}`));
        }
      });
      rolePerms = allOtherPerms;
    } else if (isCurrentlyActive) {
      rolePerms = rolePerms.filter((p) => p !== featureId && !subKeys.includes(p));
    } else {
      rolePerms.push(featureId);
      subKeys.forEach((k) => {
        if (!rolePerms.includes(k)) rolePerms.push(k);
      });
    }

    await savePermissionsToDb({ [role]: rolePerms });
  };

  const toggleSubfeatureForRole = async (role: string, featureId: string, subId: string) => {
    const currentPerms = getRolePermissions(role);
    let rolePerms = [...currentPerms];
    const feature = APP_FEATURES_REGISTRY.find((f) => f.id === featureId);
    if (!feature) return;

    const subKey = `${featureId}.${subId}`;
    const isAll = rolePerms.includes("ALL");

    if (isAll) {
      const allPerms: string[] = [];
      APP_FEATURES_REGISTRY.forEach((f) => {
        f.subfeatures.forEach((sf) => {
          const k = `${f.id}.${sf.id}`;
          if (k !== subKey) allPerms.push(k);
        });
        if (f.id !== featureId || f.subfeatures.length > 1) {
          allPerms.push(f.id);
        }
      });
      rolePerms = allPerms;
    } else {
      const hasAnySubKey = rolePerms.some((p) => p.startsWith(`${featureId}.`));
      if (rolePerms.includes(featureId) && !hasAnySubKey) {
        feature.subfeatures.forEach((sf) => {
          const k = `${featureId}.${sf.id}`;
          if (!rolePerms.includes(k)) rolePerms.push(k);
        });
      }

      if (rolePerms.includes(subKey)) {
        rolePerms = rolePerms.filter((p) => p !== subKey);
        const remainingSubs = feature.subfeatures.filter((sf) => rolePerms.includes(`${featureId}.${sf.id}`));
        if (remainingSubs.length === 0) {
          rolePerms = rolePerms.filter((p) => p !== featureId);
        }
      } else {
        rolePerms.push(subKey);
        if (!rolePerms.includes(featureId)) {
          rolePerms.push(featureId);
        }
      }
    }

    await savePermissionsToDb({ [role]: rolePerms });
  };

  const grantAllForRole = async (role: string) => {
    const allPerms = ["ALL"];
    APP_FEATURES_REGISTRY.forEach((f) => {
      allPerms.push(f.id);
      f.subfeatures.forEach((sf) => allPerms.push(`${f.id}.${sf.id}`));
    });

    await savePermissionsToDb({ [role]: allPerms }, `Granted all permissions to ${role}`);
  };

  const revokeAllForRole = async (role: string) => {
    await savePermissionsToDb({ [role]: [] }, `Revoked all permissions from ${role}`);
  };

  const resetRoleToDefaults = async (role: string) => {
    const defaultPerms = (DEFAULT_SETTINGS.permissions as any)?.[role] || [];
    await savePermissionsToDb({ [role]: defaultPerms }, `Reset ${role} permissions to defaults`);
  };

  const handleToggleCombineFnf = async (shouldCombine: boolean) => {
    setIsRegrouping(true);
    try {
      const res = await regroupFnfAndFirstTimers(shouldCombine, {
        ...localSettings,
        combineFnfAndFirstTimers: shouldCombine,
      });
      setLocalSettings((prev) => ({
        ...prev,
        combineFnfAndFirstTimers: shouldCombine,
      }));
      if (shouldCombine) {
        setStatusMsg({
          type: "success",
          text: `Merged ${res.fnfCount} records into FNFs.`,
        });
      } else {
        setStatusMsg({
          type: "success",
          text: `Separated: ${res.firstTimersCount} First Timers, ${res.fnfCount} FNFs.`,
        });
      }
      setTimeout(() => setStatusMsg(null), 5000);
      onUpdate();
    } catch (e: any) {
      console.error("Regroup FNF error:", e);
      setStatusMsg({
        type: "error",
        text: "Failed to regroup records.",
      });
    } finally {
      setIsRegrouping(false);
    }
  };

  const applyComponentSetting = async (updates: Partial<AppSettings>) => {
    if (updates.combineFnfAndFirstTimers !== undefined) {
      await handleToggleCombineFnf(updates.combineFnfAndFirstTimers);
      return;
    }
    const updated: AppSettings = {
      ...localSettings,
      ...updates,
    };
    setLocalSettings(updated);
    setStatusMsg({
      type: "success",
      text: "Saved instantly.",
    });
    setTimeout(() => setStatusMsg(null), 2200);
    try {
      await updateSettings(updated);
      onUpdate();
    } catch (e: any) {
      console.error("Save component settings error:", e);
      setStatusMsg({
        type: "error",
        text: "Failed to save settings.",
      });
    }
  };

  const renderComponentConfigSection = () => {
    const isCombined = localSettings.combineFnfAndFirstTimers !== false;
    const currentMode = localSettings.attendanceCountMode || "SUNDAY_ONLY";
    const selectedDays = localSettings.attendanceDays || ["SUNDAY"];
    const showSundayCount = localSettings.showSundayAttendanceCountOnChildRecord !== false;

    const availableWeekDays = [
      { id: "SUNDAY", label: "Sunday", desc: "Sunday service" },
      { id: "WEDNESDAY", label: "Wednesday", desc: "Midweek service" },
      { id: "FRIDAY", label: "Friday", desc: "Friday prayer" },
      { id: "SATURDAY", label: "Saturday", desc: "Saturday outreach" },
    ];

    const toggleDay = (dayId: string) => {
      let nextDays: string[];
      if (selectedDays.includes(dayId)) {
        if (selectedDays.length <= 1) {
          return;
        }
        nextDays = selectedDays.filter((d) => d !== dayId);
      } else {
        nextDays = [...selectedDays, dayId];
      }
      applyComponentSetting({ attendanceDays: nextDays });
    };

    const showCompSec = (
      sec:
        | "ATTENDANCE"
        | "STATUS_RULES"
        | "HUMAN_INTEL"
        | "CERT_STUDIO"
        | "DIRECT_LINKS"
        | "DRIVE_ARCHIVE"
        | "NOTIFICATIONS"
        | "ROLE_CATEGORIES",
    ) => activeComponentSection === "ALL" || activeComponentSection === sec;

    const componentSections: Array<{
      id:
        | "ATTENDANCE"
        | "STATUS_RULES"
        | "HUMAN_INTEL"
        | "CERT_STUDIO"
        | "DIRECT_LINKS"
        | "DRIVE_ARCHIVE"
        | "NOTIFICATIONS"
        | "ROLE_CATEGORIES"
        | "ALL";
      label: string;
      icon: React.ElementType;
    }> = [
      { id: "ATTENDANCE", label: "Attendance Rules", icon: CalendarCheck },
      { id: "STATUS_RULES", label: "Status Automation", icon: Activity },
      { id: "HUMAN_INTEL", label: "Human Intelligence", icon: Heart },
      { id: "CERT_STUDIO", label: "Certificate Studio", icon: Award },
      { id: "DIRECT_LINKS", label: "Direct Links", icon: Link2 },
      { id: "DRIVE_ARCHIVE", label: "Drive Archive", icon: Cloud },
      { id: "NOTIFICATIONS", label: "Notifications", icon: Bell },
      { id: "ROLE_CATEGORIES", label: "Role Categories", icon: Users },
      { id: "ALL", label: "View All", icon: Layers },
    ];

    return (
      <div className="space-y-5 min-w-0 max-w-full">
        <div className="border-b border-slate-100 pb-4 space-y-3 min-w-0">
          <div>
            <h3 className="font-extrabold text-base sm:text-lg text-slate-800 flex items-center gap-2">
              <Layers className="text-indigo-600 shrink-0" size={20} />
              <span>Components and Attendance</span>
            </h3>
            <p className="text-xs text-slate-500 font-medium mt-1">
              Jump directly to any policy, link, archive, or notification module.
            </p>
          </div>

          {/* Mobile: Clean wrapping 2-column grid (zero horizontal overflow) */}
          <div className="grid grid-cols-2 gap-1.5 sm:hidden">
            {componentSections.map((sec) => {
              const IconComp = sec.icon;
              const isAct = activeComponentSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => handleSelectComponentSection(sec.id)}
                  className={`flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-[11px] font-bold transition-all border min-w-0 ${
                    isAct
                      ? "bg-indigo-600 text-white border-indigo-600 shadow-sm"
                      : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-indigo-50 hover:text-indigo-700"
                  }`}
                >
                  <IconComp size={13} className="shrink-0" />
                  <span className="truncate">{sec.label}</span>
                </button>
              );
            })}
          </div>

          {/* Tablet and Desktop: Smooth Horizontal Menu */}
          <div className="hidden sm:block min-w-0">
            <SmoothHorizontalMenu
              storageKey="settings_components_subnav"
              activeId={activeComponentSection}
              className="flex items-center gap-1.5 pb-1"
            >
              {componentSections.map((sec) => {
                const IconComp = sec.icon;
                const isAct = activeComponentSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    data-menu-id={sec.id}
                    onClick={() => handleSelectComponentSection(sec.id)}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all border shrink-0 ${
                      isAct
                        ? "bg-indigo-600 text-white border-indigo-600 shadow-sm"
                        : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200"
                    }`}
                  >
                    <IconComp size={14} />
                    <span>{sec.label}</span>
                  </button>
                );
              })}
            </SmoothHorizontalMenu>
          </div>
        </div>

        {/* 1. First Timers and FNFs Policy */}
        {showCompSec("ATTENDANCE") && (
        <div className="bg-slate-50/70 p-5 rounded-2xl border border-slate-200/70 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="font-bold text-base text-slate-800 flex items-center gap-2">
                <Users size={18} className="text-indigo-600" />
                First Timers and FNFs
              </h4>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                Combine First Timers and FNFs, or keep them separate.
              </p>
            </div>
            <div className="shrink-0 flex items-center gap-2">
              <span className={`text-xs font-bold ${isCombined ? "text-indigo-600" : "text-slate-400"}`}>
                {isCombined ? "Combined (FNF)" : "Separated"}
              </span>
              <button
                type="button"
                disabled={isRegrouping}
                onClick={() => handleToggleCombineFnf(!isCombined)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  isCombined ? "bg-indigo-600" : "bg-slate-300"
                } ${isRegrouping ? "opacity-60 cursor-not-allowed" : ""}`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                    isCombined ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
            <div
              onClick={() => !isRegrouping && handleToggleCombineFnf(true)}
              className={`p-4 rounded-xl border cursor-pointer transition-all ${
                isCombined
                  ? "bg-white border-indigo-500 shadow-sm ring-1 ring-indigo-500"
                  : "bg-white/60 border-slate-200 hover:border-slate-300"
              } ${isRegrouping ? "pointer-events-none opacity-60" : ""}`}
            >
              <div className="flex items-start justify-between">
                <div>
                  <div className="font-bold text-sm text-slate-800 flex items-center gap-2">
                    <Users size={16} className={isCombined ? "text-indigo-600" : "text-slate-400"} />
                    Combine as FNF
                  </div>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    Group First Timers and FNFs together as <strong>FNF</strong> across all views.
                  </p>
                </div>
                {isCombined && <CheckCircle size={18} className="text-indigo-600 shrink-0 mt-0.5" />}
              </div>
            </div>

            <div
              onClick={() => !isRegrouping && handleToggleCombineFnf(false)}
              className={`p-4 rounded-xl border cursor-pointer transition-all ${
                !isCombined
                  ? "bg-white border-indigo-500 shadow-sm ring-1 ring-indigo-500"
                  : "bg-white/60 border-slate-200 hover:border-slate-300"
              } ${isRegrouping ? "pointer-events-none opacity-60" : ""}`}
            >
              <div className="flex items-start justify-between">
                <div>
                  <div className="font-bold text-sm text-slate-800 flex items-center gap-2">
                    <UserCheck size={16} className={!isCombined ? "text-indigo-600" : "text-slate-400"} />
                    Separate First Timers and FNFs
                  </div>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    1 session = <strong>First Timer</strong>; 2+ sessions = <strong>FNF</strong>.
                  </p>
                </div>
                {!isCombined && <CheckCircle size={18} className="text-indigo-600 shrink-0 mt-0.5" />}
              </div>
            </div>
          </div>

          {/* Intelligent Regrouping Info & Re-Analyze Action */}
          {!isCombined && (
            <div className="bg-amber-50/70 border border-amber-200/80 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
              <div className="flex items-start gap-2">
                <Info size={16} className="text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-amber-950">Auto-Regrouping Active</div>
                  <div className="text-amber-800 mt-0.5">
                    First Timers automatically move to FNF on their second attendance.
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={isRegrouping}
                onClick={() => handleToggleCombineFnf(false)}
                className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg transition-colors shadow-sm text-xs self-start sm:self-auto disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw size={13} className={isRegrouping ? "animate-spin" : ""} />
                {isRegrouping ? "Regrouping..." : "Re-Group Now"}
              </button>
            </div>
          )}

          <div className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5 pt-1">
            <Info size={13} className="text-indigo-500 shrink-0" />
            Updates apply immediately across the app.
          </div>
        </div>
        )}

        {/* Role Categories Manager */}
        {showCompSec("ROLE_CATEGORIES") && (() => {
          const roleCategories = getEffectiveRoleCategories(localSettings);
          const saveRoleCategories = (next: RoleCategoryConfig[]) => {
            applyComponentSetting({ roleCategories: next });
          };
          const handleAddRoleCat = () => {
            const label = newRoleLabel.trim();
            if (!label) return;
            if (roleCategories.some((c) => c.label.toLowerCase() === label.toLowerCase() || c.name.toLowerCase() === label.toLowerCase())) {
              setStatusMsg({ type: "error", text: `Role category "${label}" already exists.` });
              setTimeout(() => setStatusMsg(null), 3000);
              return;
            }
            const nextCat: RoleCategoryConfig = {
              id: `role-${Date.now()}`,
              name: label,
              label,
              group: newRoleGroup,
              titlePrefix: newRolePrefix.trim() || undefined,
              enabled: true,
              isBuiltIn: false,
            };
            saveRoleCategories([...roleCategories, nextCat]);
            setNewRoleLabel("");
            setNewRolePrefix("");
          };
          const handleToggleRoleCat = (id: string) => {
            saveRoleCategories(
              roleCategories.map((c) => (c.id === id ? { ...c, enabled: c.enabled === false ? true : false } : c))
            );
          };
          const handleDeleteRoleCat = (cat: RoleCategoryConfig) => {
            if (!window.confirm(`Delete role category "${cat.label}"?`)) return;
            saveRoleCategories(roleCategories.filter((c) => c.id !== cat.id));
          };
          const handleSaveRoleCatEdit = (id: string) => {
            const label = editingRoleCatLabel.trim();
            if (!label) {
              setEditingRoleCatId(null);
              return;
            }
            saveRoleCategories(
              roleCategories.map((c) =>
                c.id === id
                  ? {
                      ...c,
                      label,
                      name: c.isBuiltIn ? c.name : label,
                      titlePrefix: editingRoleCatPrefix.trim() || undefined,
                    }
                  : c
              )
            );
            setEditingRoleCatId(null);
          };

          return (
            <div className="bg-slate-50/70 p-5 rounded-2xl border border-slate-200/70 space-y-4">
              <div>
                <h4 className="font-bold text-base text-slate-800 flex items-center gap-2">
                  <Tag size={18} className="text-purple-600" />
                  Role Categories
                </h4>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  Add, edit, enable, disable, or delete shepherd and member role categories and report title prefixes.
                </p>
              </div>

              {/* Add New Role Category */}
              <div className="bg-white p-3.5 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  value={newRoleLabel}
                  onChange={(e) => setNewRoleLabel(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleAddRoleCat()}
                  placeholder="Role name (e.g. Deacon, Elder)"
                  className="sm:col-span-4 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <select
                  value={newRoleGroup}
                  onChange={(e) => setNewRoleGroup(e.target.value as "SHEPHERD" | "MEMBER")}
                  className="sm:col-span-3 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="SHEPHERD">Shepherd Tab</option>
                  <option value="MEMBER">Children / Member Tab</option>
                </select>
                <input
                  type="text"
                  value={newRolePrefix}
                  onChange={(e) => setNewRolePrefix(e.target.value)}
                  placeholder="Name prefix (optional)"
                  className="sm:col-span-3 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  type="button"
                  onClick={handleAddRoleCat}
                  disabled={!newRoleLabel.trim()}
                  className="sm:col-span-2 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1"
                >
                  <Plus size={14} /> Add
                </button>
              </div>

              {/* Existing Role Categories List */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {roleCategories.map((cat) => {
                  const isEditing = editingRoleCatId === cat.id;
                  const isEnabled = cat.enabled !== false;
                  return (
                    <div
                      key={cat.id}
                      className={`p-3 rounded-xl border bg-white flex items-center justify-between gap-2 transition-all ${
                        isEnabled ? "border-slate-200" : "border-slate-200/60 opacity-60 bg-slate-50"
                      }`}
                    >
                      {isEditing ? (
                        <div className="flex-1 flex flex-col gap-1.5">
                          <div className="flex gap-1.5">
                            <input
                              type="text"
                              value={editingRoleCatLabel}
                              onChange={(e) => setEditingRoleCatLabel(e.target.value)}
                              className="flex-1 px-2.5 py-1 text-xs font-bold border border-indigo-400 rounded-lg focus:outline-none"
                              placeholder="Label"
                              autoFocus
                            />
                            <input
                              type="text"
                              value={editingRoleCatPrefix}
                              onChange={(e) => setEditingRoleCatPrefix(e.target.value)}
                              className="w-24 px-2 py-1 text-xs font-medium border border-slate-300 rounded-lg focus:outline-none"
                              placeholder="Prefix"
                            />
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleSaveRoleCatEdit(cat.id)}
                              className="px-2.5 py-1 bg-emerald-600 text-white text-[11px] font-bold rounded-lg flex items-center gap-1"
                            >
                              <Check size={12} /> Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingRoleCatId(null)}
                              className="px-2.5 py-1 bg-slate-100 text-slate-600 text-[11px] font-bold rounded-lg"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-xs text-slate-800">{cat.label}</span>
                              <span className={`text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded ${cat.group === "SHEPHERD" ? "bg-purple-50 text-purple-700" : "bg-indigo-50 text-indigo-700"}`}>
                                {cat.group === "SHEPHERD" ? "Shepherd" : "Member"}
                              </span>
                              {cat.titlePrefix && (
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200/70">
                                  Prefix: {cat.titlePrefix}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleToggleRoleCat(cat.id)}
                              className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-colors ${
                                isEnabled
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                                  : "bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200"
                              }`}
                              title={isEnabled ? "Disable category" : "Enable category"}
                            >
                              {isEnabled ? "Active" : "Disabled"}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingRoleCatId(cat.id);
                                setEditingRoleCatLabel(cat.label);
                                setEditingRoleCatPrefix(cat.titlePrefix || "");
                              }}
                              className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                              title="Edit category"
                            >
                              <Edit2 size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteRoleCat(cat)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                              title="Delete category"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* Attendance Days */}
        {showCompSec("ATTENDANCE") && (
        <>
        <div className="bg-slate-50/70 p-5 rounded-2xl border border-slate-200/70 space-y-4">
          <div>
            <h4 className="font-bold text-base text-slate-800 flex items-center gap-2">
              <CalendarCheck size={18} className="text-emerald-600" />
              Attendance Days
            </h4>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Select which service days count toward yearly attendance.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {[
              {
                id: "SUNDAY_ONLY",
                title: "Sundays Only",
                desc: "Count only Sunday services.",
              },
              {
                id: "SUNDAY_AND_WEDNESDAY",
                title: "Sundays and Wednesdays",
                desc: "Count Sunday and Wednesday services.",
              },
              {
                id: "ALL_DAYS",
                title: "All Sessions",
                desc: "Count every logged session.",
              },
            ].map((opt) => {
              const isSel = currentMode === opt.id;
              return (
                <div
                  key={opt.id}
                  onClick={() =>
                    applyComponentSetting({
                      attendanceCountMode: opt.id as any,
                      attendanceDays: opt.id === "SUNDAY_ONLY" ? ["SUNDAY"] : opt.id === "SUNDAY_AND_WEDNESDAY" ? ["SUNDAY", "WEDNESDAY"] : ["SUNDAY", "WEDNESDAY", "FRIDAY", "SATURDAY"],
                    })
                  }
                  className={`p-4 rounded-xl border cursor-pointer transition-all flex flex-col justify-between ${
                    isSel
                      ? "bg-white border-emerald-500 shadow-sm ring-1 ring-emerald-500"
                      : "bg-white/60 border-slate-200 hover:border-slate-300"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-sm text-slate-800">{opt.title}</span>
                      {isSel && <CheckCircle size={16} className="text-emerald-600" />}
                    </div>
                    <p className="text-xs text-slate-500 mt-1 leading-relaxed">{opt.desc}</p>
                  </div>
                  <div className="mt-3">
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                        isSel ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {isSel ? "Active" : "Select"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Granular Days Checkboxes */}
          <div className="pt-2 border-t border-slate-200/60 mt-3">
            <span className="text-xs font-bold text-slate-700 block mb-2">
              Included Days:
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {availableWeekDays.map((d) => {
                const checked = selectedDays.includes(d.id);
                return (
                  <label
                    key={d.id}
                    onClick={() => toggleDay(d.id)}
                    className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer select-none transition-all ${
                      checked
                        ? "bg-white border-emerald-400 text-emerald-800 shadow-sm"
                        : "bg-white/50 border-slate-200 text-slate-600 hover:bg-white"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {}}
                      className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500 cursor-pointer"
                    />
                    <div className="text-xs font-bold leading-tight">
                      {d.label}
                      <span className="text-[10px] font-normal text-slate-400 block">{d.desc}</span>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        </div>

        {/* Child Record and Sunday Attendance Count */}
        <div className="bg-slate-50/70 p-5 rounded-2xl border border-slate-200/70 space-y-4">
          <div>
            <h4 className="font-bold text-base text-slate-800 flex items-center gap-2">
              <Calendar size={18} className="text-blue-600" />
              Child Record Badge
            </h4>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Choose what appears on child attendance badges.
            </p>
          </div>

          <label className="flex items-center justify-between p-4 bg-white rounded-xl border border-slate-200 cursor-pointer hover:border-slate-300 transition-all">
            <div className="space-y-0.5 pr-4">
              <span className="font-bold text-sm text-slate-800 block">
                Show Sunday Count on Badge
              </span>
              <p className="text-xs text-slate-500 font-medium">
                Displays Sunday attendance (e.g. <code>12/15</code>) beside the percentage.
              </p>
            </div>
            <input
              type="checkbox"
              checked={showSundayCount}
              onChange={(e) =>
                applyComponentSetting({
                  showSundayAttendanceCountOnChildRecord: e.target.checked,
                })
              }
              className="w-5 h-5 text-blue-600 rounded focus:ring-blue-500 cursor-pointer shrink-0"
            />
          </label>

          {/* New Child Attendance Grace Period Info */}
          <div className="p-4 rounded-xl bg-blue-50/60 border border-blue-200/70 text-blue-900 flex items-start gap-3">
            <ShieldCheck className="text-blue-600 shrink-0 mt-0.5" size={18} />
            <div className="space-y-1">
              <span className="font-bold text-xs uppercase tracking-wider text-blue-800 block">
                First-Record Attendance Protection
              </span>
              <p className="text-xs leading-relaxed text-blue-800/90 font-medium">
                Yearly counts start from each child's first attended session of the year.
              </p>
            </div>
          </div>
        </div>

        {/* 4. Sunday Attendance Auto-Prefill */}
        {(() => {
          const prefillCfg = localSettings.sundayPrefillConfig || {
            enabled: false,
            periodUnit: "WEEKS" as const,
            periodCount: 4,
            minAppearances: 1,
          };
          const updatePrefillCfg = (patch: Partial<typeof prefillCfg>) => {
            applyComponentSetting({
              sundayPrefillConfig: {
                ...prefillCfg,
                ...patch,
              },
            });
          };

          const unitOptions: { id: "WEEKS" | "MONTHS" | "QUARTER" | "YEARLY"; label: string; counts: number[]; unitSingular: string; unitPlural: string }[] = [
            { id: "WEEKS", label: "Weeks", counts: [1, 2, 3, 4, 6, 8, 12], unitSingular: "week", unitPlural: "weeks" },
            { id: "MONTHS", label: "Months", counts: [1, 2, 3, 6, 9, 12], unitSingular: "month", unitPlural: "months" },
            { id: "QUARTER", label: "Quarter", counts: [1, 2, 3, 4], unitSingular: "quarter", unitPlural: "quarters" },
            { id: "YEARLY", label: "Yearly", counts: [1, 2], unitSingular: "year", unitPlural: "years" },
          ];
          const activeUnit = unitOptions.find((u) => u.id === prefillCfg.periodUnit) || unitOptions[0];
          const safeCount = activeUnit.counts.includes(prefillCfg.periodCount)
            ? prefillCfg.periodCount
            : activeUnit.counts[0];
          const minApp = prefillCfg.minAppearances || 1;
          const periodSummary = `${safeCount} ${safeCount === 1 ? activeUnit.unitSingular : activeUnit.unitPlural}`;

          return (
            <div className="bg-slate-50/70 p-5 rounded-2xl border border-slate-200/70 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div>
                  <h4 className="font-bold text-base text-slate-800 flex items-center gap-2">
                    <CalendarCheck size={18} className="text-indigo-600" />
                    Sunday Attendance Prefill
                  </h4>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    Auto-populate Sunday rosters from past attendance by period.
                  </p>
                </div>

                <label className="inline-flex items-center gap-2.5 px-3.5 py-2 bg-white rounded-xl border border-slate-200 cursor-pointer hover:border-indigo-300 transition-all shrink-0 self-start">
                  <span className="text-xs font-bold text-slate-700">
                    {prefillCfg.enabled ? "Enabled" : "Disabled"}
                  </span>
                  <input
                    type="checkbox"
                    checked={prefillCfg.enabled}
                    onChange={(e) => updatePrefillCfg({ enabled: e.target.checked })}
                    className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500 cursor-pointer"
                  />
                </label>
              </div>

              <div className={`space-y-4 transition-opacity ${prefillCfg.enabled ? "opacity-100" : "opacity-55 pointer-events-none"}`}>
                {/* Time Period Unit Selector */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                    Lookback Period
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {unitOptions.map((opt) => {
                      const isSelected = prefillCfg.periodUnit === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            updatePrefillCfg({
                              periodUnit: opt.id,
                              periodCount: opt.counts.includes(prefillCfg.periodCount)
                                ? prefillCfg.periodCount
                                : opt.id === "WEEKS"
                                  ? 4
                                  : 1,
                            })
                          }
                          className={`px-3 py-2.5 rounded-xl text-xs font-bold border transition-all text-center ${
                            isSelected
                              ? "bg-indigo-600 text-white border-indigo-600 shadow-sm"
                              : "bg-white text-slate-700 border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Window Length & Minimum Appearances */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                      Duration ({activeUnit.label})
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {activeUnit.counts.map((cnt) => (
                        <button
                          key={cnt}
                          type="button"
                          onClick={() => updatePrefillCfg({ periodCount: cnt })}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                            safeCount === cnt
                              ? "bg-indigo-50 text-indigo-700 border-indigo-300"
                              : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                          }`}
                        >
                          {cnt} {cnt === 1 ? activeUnit.unitSingular : activeUnit.unitPlural}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                      Minimum Attendance
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {[1, 2, 3, 4].map((minVal) => (
                        <button
                          key={minVal}
                          type="button"
                          onClick={() => updatePrefillCfg({ minAppearances: minVal })}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                            minApp === minVal
                              ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                              : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                          }`}
                        >
                          {minVal}+ {minVal === 1 ? "Sunday" : "Sundays"}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Live Rule Summary */}
                <div className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200/70 text-indigo-900 flex items-center gap-2.5">
                  <Info size={16} className="text-indigo-600 shrink-0" />
                  <p className="text-xs font-medium leading-relaxed">
                    Unmarked Sundays will prefill attendees with at least{" "}
                    <strong className="font-extrabold">{minApp}</strong>{" "}
                    {minApp === 1 ? "Sunday" : "Sundays"} recorded in the past{" "}
                    <strong className="font-extrabold">{periodSummary}</strong>. Saved records are never overwritten.
                  </p>
                </div>
              </div>
            </div>
          );
        })()}
        </>
        )}

        {/* Attendance Status and Role Progression Automation */}
        {showCompSec("STATUS_RULES") && (() => {
          const autoCfg = getEffectiveStatusAutomationConfig(localSettings);
          const updateAutoCfg = (patch: Partial<StatusAutomationConfig>) => {
            applyComponentSetting({
              statusAutomation: {
                ...autoCfg,
                ...patch,
              },
            });
          };

          const handleRunStatusAutomation = async () => {
            setIsApplyingStatusRules(true);
            try {
              const res = await applyStatusAutomationRulesNow();
              onUpdate();
              setStatusMsg({
                type: "success",
                text:
                  res.changedCount > 0
                    ? `Status rules applied: ${res.changedCount} child profile(s) updated.`
                    : "All child profiles already match the configured status rules.",
              });
              setTimeout(() => setStatusMsg(null), 4000);
            } catch (err) {
              console.error("Failed to apply status automation rules:", err);
              setStatusMsg({ type: "error", text: "Failed to apply status rules." });
            } finally {
              setIsApplyingStatusRules(false);
            }
          };

          return (
            <div className="bg-slate-50/70 p-5 rounded-2xl border border-slate-200/70 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div>
                  <h4 className="font-bold text-base text-slate-800 flex items-center gap-2">
                    <Activity size={18} className="text-emerald-600" />
                    Status and Role Progression Rules
                  </h4>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    Automate First Timer, FNF, and Member status transitions from Sunday attendance and vacation periods.
                  </p>
                </div>

                <label className="inline-flex items-center gap-2.5 px-3.5 py-2 bg-white rounded-xl border border-slate-200 cursor-pointer hover:border-emerald-300 transition-all shrink-0 self-start">
                  <span className="text-xs font-bold text-slate-700">
                    {autoCfg.enabled ? "Enabled" : "Disabled"}
                  </span>
                  <input
                    type="checkbox"
                    checked={autoCfg.enabled}
                    onChange={(e) => updateAutoCfg({ enabled: e.target.checked })}
                    className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500 cursor-pointer"
                  />
                </label>
              </div>

              <div className={`space-y-3 transition-opacity ${autoCfg.enabled ? "opacity-100" : "opacity-55 pointer-events-none"}`}>
                {/* First Timer Rules */}
                <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-orange-600 block">
                    First Timers
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">Initial Status</label>
                      <select
                        value={autoCfg.firstTimerInitialStatus}
                        onChange={(e) =>
                          updateAutoCfg({ firstTimerInitialStatus: e.target.value as "Not Active" | "Active" })
                        }
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="Not Active">Not Active</option>
                        <option value="Active">Active</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">
                        Attendances to FNF (Active)
                      </label>
                      <SmoothNumberInput
                        min={1}
                        max={20}
                        fallback={2}
                        value={autoCfg.firstTimerToFnfCount}
                        onChange={(val) => updateAutoCfg({ firstTimerToFnfCount: val })}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">
                        Missed Sundays → Inconsistent
                      </label>
                      <SmoothNumberInput
                        min={1}
                        max={30}
                        fallback={5}
                        value={autoCfg.firstTimerMissedInconsistent}
                        onChange={(val) => updateAutoCfg({ firstTimerMissedInconsistent: val })}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                </div>

                {/* FNF Rules */}
                <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-600 block">
                    FNFs (Friends and Family)
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">
                        Sunday Attendances → Active
                      </label>
                      <SmoothNumberInput
                        min={1}
                        max={30}
                        fallback={5}
                        value={autoCfg.fnfActiveCount}
                        onChange={(val) => updateAutoCfg({ fnfActiveCount: val })}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">
                        Total Attendances → Member (Active)
                      </label>
                      <SmoothNumberInput
                        min={2}
                        max={52}
                        fallback={10}
                        value={autoCfg.fnfToMemberCount}
                        onChange={(val) => updateAutoCfg({ fnfToMemberCount: val })}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Member & FNF Absence Thresholds */}
                <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-600 block">
                    Members and FNFs Absence Thresholds (Vacation Periods Excluded)
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">
                        Missed Sundays → Inconsistent
                      </label>
                      <SmoothNumberInput
                        min={1}
                        max={52}
                        fallback={8}
                        value={autoCfg.memberMissedInconsistent}
                        onChange={(val) => updateAutoCfg({ memberMissedInconsistent: val })}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">
                        Missed Sundays → Not Active
                      </label>
                      <SmoothNumberInput
                        min={2}
                        max={52}
                        fallback={15}
                        value={autoCfg.memberMissedNotActive}
                        onChange={(val) => updateAutoCfg({ memberMissedNotActive: val })}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Apply Now Footer */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/70">
                  <p className="text-xs font-medium text-emerald-900">
                    Rules run automatically on attendance saves. Excused vacation periods pause absence counts.
                  </p>
                  <button
                    type="button"
                    onClick={handleRunStatusAutomation}
                    disabled={isApplyingStatusRules}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-all shrink-0 self-start sm:self-center flex items-center gap-1.5"
                  >
                    <RefreshCw size={13} className={isApplyingStatusRules ? "animate-spin" : ""} />
                    <span>{isApplyingStatusRules ? "Applying..." : "Apply Rules Now"}</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Human Intelligence 2027 Context Configurator */}
        {showCompSec("HUMAN_INTEL") && (() => {
          const hiCfg = getEffectiveHumanIntelligenceConfig(localSettings);
          const churchUnits = getEffectiveChurchConfigs(localSettings);
          const updateHi = (patch: Partial<typeof hiCfg>) => {
            applyComponentSetting({
              humanIntelligence: {
                ...hiCfg,
                ...patch,
              },
            });
          };

          const togglePickupChurch = (code: string) => {
            const cur = hiCfg.sundayOps.pickupPassChurches || [];
            const next = cur.includes(code)
              ? cur.filter((c) => c !== code)
              : [...cur, code];
            updateHi({
              sundayOps: { ...hiCfg.sundayOps, pickupPassChurches: next },
            });
          };

          return (
            <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden">
              <div className="p-4 sm:p-6 border-b border-slate-100 bg-slate-50/70 flex items-start gap-3">
                <div className="p-2.5 rounded-2xl bg-indigo-100 text-indigo-700 shrink-0">
                  <Heart size={18} />
                </div>
                <div>
                  <h4 className="font-extrabold text-sm sm:text-base text-slate-900">
                    Human-Intelligent Ministry Suite (2027)
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tailor pastoral care briefs, shepherd well-being thresholds, child safety pickup passes, family snapshots, and leadership foresight to your church context.
                  </p>
                </div>
              </div>

              <div className="p-4 sm:p-6 space-y-5">
                {/* 1. Empathetic Pastoral Care */}
                <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-3.5">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-indigo-700">
                    1. Empathetic Pastoral Care
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hiCfg.pastoralCare.enableSundayBrief}
                        onChange={(e) =>
                          updateHi({
                            pastoralCare: { ...hiCfg.pastoralCare, enableSundayBrief: e.target.checked },
                          })
                        }
                        className="mt-0.5 rounded text-indigo-600"
                      />
                      <div className="text-xs">
                        <div className="font-bold text-slate-900">Sunday Morning Shepherd Brief</div>
                        <div className="text-slate-500">Shows birthdays, vacation returns, First Timers, and missed check-ins.</div>
                      </div>
                    </label>

                    <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hiCfg.pastoralCare.enableJourneyTimeline}
                        onChange={(e) =>
                          updateHi({
                            pastoralCare: { ...hiCfg.pastoralCare, enableJourneyTimeline: e.target.checked },
                          })
                        }
                        className="mt-0.5 rounded text-indigo-600"
                      />
                      <div className="text-xs">
                        <div className="font-bold text-slate-900">Whole-Child Spiritual Journey Timeline</div>
                        <div className="text-slate-500">Unified story of visits, promotions, prayers, vacations, and awards.</div>
                      </div>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Shepherd Brief Heading
                      </label>
                      <SmoothTextInput
                        value={hiCfg.pastoralCare.briefGreetingTitle}
                        onChange={(val) =>
                          updateHi({
                            pastoralCare: { ...hiCfg.pastoralCare, briefGreetingTitle: val },
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Max Children / Shepherd
                      </label>
                      <SmoothNumberInput
                        min={3}
                        max={40}
                        fallback={12}
                        value={hiCfg.pastoralCare.maxChildrenPerShepherd}
                        onChange={(val) =>
                          updateHi({
                            pastoralCare: {
                              ...hiCfg.pastoralCare,
                              maxChildrenPerShepherd: val,
                            },
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Shepherd Care Check-In (Missed)
                      </label>
                      <SmoothNumberInput
                        min={1}
                        max={12}
                        fallback={3}
                        value={hiCfg.pastoralCare.shepherdMissedAlertCount}
                        onChange={(val) =>
                          updateHi({
                            pastoralCare: {
                              ...hiCfg.pastoralCare,
                              shepherdMissedAlertCount: val,
                            },
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800"
                      />
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hiCfg.pastoralCare.enableBurnoutGuard}
                      onChange={(e) =>
                        updateHi({
                          pastoralCare: { ...hiCfg.pastoralCare, enableBurnoutGuard: e.target.checked },
                        })
                      }
                      className="rounded text-indigo-600"
                    />
                    <span>Enable Shepherd Well-Being and Supportive Load Guard for Coordinators</span>
                  </label>
                </div>

                {/* 2. Zero-Friction Sunday Operations */}
                <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-3.5">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-emerald-700">
                    2. Zero-Friction Sunday Operations and Child Safety
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hiCfg.sundayOps.enablePickupPass}
                        onChange={(e) =>
                          updateHi({
                            sundayOps: { ...hiCfg.sundayOps, enablePickupPass: e.target.checked },
                          })
                        }
                        className="mt-0.5 rounded text-emerald-600"
                      />
                      <div className="text-xs">
                        <div className="font-bold text-slate-900">Secure Parent Pick-Up Pass Code</div>
                        <div className="text-slate-500">Generates a daily Sunday security code for authorized child pickup.</div>
                      </div>
                    </label>

                    <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hiCfg.sundayOps.enableVoiceCheckIn}
                        onChange={(e) =>
                          updateHi({
                            sundayOps: { ...hiCfg.sundayOps, enableVoiceCheckIn: e.target.checked },
                          })
                        }
                        className="mt-0.5 rounded text-emerald-600"
                      />
                      <div className="text-xs">
                        <div className="font-bold text-slate-900">Voice Dictation in Quick Paste Check-In</div>
                        <div className="text-slate-500">Allows shepherds to speak attendance names hands-free on mobile.</div>
                      </div>
                    </label>
                  </div>

                  {hiCfg.sundayOps.enablePickupPass && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="text-[11px] font-bold text-slate-600">
                        Churches Using Pick-Up Pass:
                      </span>
                      {churchUnits.map((u) => {
                        const active = hiCfg.sundayOps.pickupPassChurches.includes(u.code);
                        return (
                          <button
                            key={u.code}
                            type="button"
                            onClick={() => togglePickupChurch(u.code)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                              active
                                ? "bg-emerald-600 text-white border-emerald-600"
                                : "bg-white text-slate-600 border-slate-200 hover:border-emerald-300"
                            }`}
                          >
                            {u.name} ({u.code})
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* 3. Family Connection and Warm Transitions */}
                <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-3.5">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-purple-700">
                    3. Family Connection, Photo Consent, and Warm Transitions
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    <label className="flex items-start gap-2 p-3 rounded-xl bg-white border border-slate-200 cursor-pointer text-xs">
                      <input
                        type="checkbox"
                        checked={hiCfg.familyAndTransitions.enableParentSnapshot}
                        onChange={(e) =>
                          updateHi({
                            familyAndTransitions: {
                              ...hiCfg.familyAndTransitions,
                              enableParentSnapshot: e.target.checked,
                            },
                          })
                        }
                        className="mt-0.5 rounded text-purple-600"
                      />
                      <div>
                        <div className="font-bold text-slate-900">Weekly Parent Snapshot</div>
                        <div className="text-slate-500">One-tap WhatsApp summary for parents.</div>
                      </div>
                    </label>

                    <label className="flex items-start gap-2 p-3 rounded-xl bg-white border border-slate-200 cursor-pointer text-xs">
                      <input
                        type="checkbox"
                        checked={hiCfg.familyAndTransitions.enableTransitionHandoff}
                        onChange={(e) =>
                          updateHi({
                            familyAndTransitions: {
                              ...hiCfg.familyAndTransitions,
                              enableTransitionHandoff: e.target.checked,
                            },
                          })
                        }
                        className="mt-0.5 rounded text-purple-600"
                      />
                      <div>
                        <div className="font-bold text-slate-900">Warm Transition Handoff</div>
                        <div className="text-slate-500">Structured card for UJ → Teens graduates.</div>
                      </div>
                    </label>

                    <label className="flex items-start gap-2 p-3 rounded-xl bg-white border border-slate-200 cursor-pointer text-xs">
                      <input
                        type="checkbox"
                        checked={hiCfg.familyAndTransitions.requirePhotoConsent}
                        onChange={(e) =>
                          updateHi({
                            familyAndTransitions: {
                              ...hiCfg.familyAndTransitions,
                              requirePhotoConsent: e.target.checked,
                            },
                          })
                        }
                        className="mt-0.5 rounded text-purple-600"
                      />
                      <div>
                        <div className="font-bold text-slate-900">Parent Photo Consent Notice</div>
                        <div className="text-slate-500">Highlight consent status before photo capture.</div>
                      </div>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        This Week's Lesson Theme (Parent Snapshot)
                      </label>
                      <SmoothTextInput
                        value={hiCfg.familyAndTransitions.weeklyLessonTheme}
                        onChange={(val) =>
                          updateHi({
                            familyAndTransitions: {
                              ...hiCfg.familyAndTransitions,
                              weeklyLessonTheme: val,
                            },
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Weekly Memory Verse
                      </label>
                      <SmoothTextInput
                        value={hiCfg.familyAndTransitions.weeklyMemoryVerse}
                        onChange={(val) =>
                          updateHi({
                            familyAndTransitions: {
                              ...hiCfg.familyAndTransitions,
                              weeklyMemoryVerse: val,
                            },
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800"
                      />
                    </div>
                  </div>
                </div>

                {/* 4. Leadership Foresight */}
                <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-3">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-amber-700">
                    4. Leadership Foresight (Ask CMD and Year-Over-Year Funnel)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-center">
                    <label className="flex items-start gap-2 p-3 rounded-xl bg-white border border-slate-200 cursor-pointer text-xs">
                      <input
                        type="checkbox"
                        checked={hiCfg.leadershipForesight.enableAskCmd}
                        onChange={(e) =>
                          updateHi({
                            leadershipForesight: {
                              ...hiCfg.leadershipForesight,
                              enableAskCmd: e.target.checked,
                            },
                          })
                        }
                        className="mt-0.5 rounded text-amber-600"
                      />
                      <div>
                        <div className="font-bold text-slate-900">Ask CMD Search</div>
                        <div className="text-slate-500">Zero-PII natural-language answers.</div>
                      </div>
                    </label>

                    <label className="flex items-start gap-2 p-3 rounded-xl bg-white border border-slate-200 cursor-pointer text-xs">
                      <input
                        type="checkbox"
                        checked={hiCfg.leadershipForesight.enableYoyFunnel}
                        onChange={(e) =>
                          updateHi({
                            leadershipForesight: {
                              ...hiCfg.leadershipForesight,
                              enableYoyFunnel: e.target.checked,
                            },
                          })
                        }
                        className="mt-0.5 rounded text-amber-600"
                      />
                      <div>
                        <div className="font-bold text-slate-900">YoY Discipleship Funnel</div>
                        <div className="text-slate-500">Multi-year growth benchmarking.</div>
                      </div>
                    </label>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Base Year</label>
                      <SmoothNumberInput
                        min={2020}
                        max={2035}
                        fallback={new Date().getFullYear() - 1}
                        value={hiCfg.leadershipForesight.compareBaseYear}
                        onChange={(val) =>
                          updateHi({
                            leadershipForesight: {
                              ...hiCfg.leadershipForesight,
                              compareBaseYear: val,
                            },
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Target Year</label>
                      <SmoothNumberInput
                        min={2020}
                        max={2035}
                        fallback={new Date().getFullYear()}
                        value={hiCfg.leadershipForesight.compareTargetYear}
                        onChange={(val) =>
                          updateHi({
                            leadershipForesight: {
                              ...hiCfg.leadershipForesight,
                              compareTargetYear: val,
                            },
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Dynamic Certificate Designer Studio */}
        {showCompSec("CERT_STUDIO") && (
          <React.Suspense
            fallback={
              <div className="p-8 text-center text-xs font-bold text-slate-400">
                Loading Certificate Studio...
              </div>
            }
          >
            <CertificateDesignerPanel
              settings={localSettings}
              sampleBranchName={
                localSettings.organization?.zones?.[0]?.branches?.[0]?.name || "Your Branch Name"
              }
              onSaveDesign={(nextDesign) => {
                applyComponentSetting({ certificateDesign: nextDesign });
              }}
            />
          </React.Suspense>
        )}

        {/* Church Direct Access Links (Constant Shareable Component URLs) */}
        {showCompSec("DIRECT_LINKS") && (() => {
          const shareLinks = localSettings.shareLinks || [];
          const churchUnits = getEffectiveChurchConfigs(localSettings);
          const origin = typeof window !== "undefined" ? window.location.origin : "";

          const componentOptions: Array<{
            value: ShareableComponentLink["targetView"];
            label: string;
            registryId: string;
          }> = [
            { value: "ATTENDANCE", label: "Attendance", registryId: "Attendance" },
            { value: "MEMBERS", label: "People Hub", registryId: "People Hub" },
            { value: "OUTREACH", label: "Outreach", registryId: "Outreach" },
            { value: "DASHBOARD", label: "Dashboard", registryId: "Dashboard" },
            { value: "ANALYTICS", label: "Analytics", registryId: "Analytics" },
            { value: "FINANCES", label: "Finances", registryId: "Finances" },
            { value: "EXPORT", label: "Reports", registryId: "Reports" },
          ];

          const selectedCompObj = componentOptions.find((c) => c.value === linkTargetView);
          const availableSubfeatures =
            APP_FEATURES_REGISTRY.find((f) => f.id === selectedCompObj?.registryId)?.subfeatures || [];

          // Build branch/zone scope options respecting the current admin's own user access rights
          const orgZones = localSettings.organization?.zones || [];
          const userRole = currentUser?.role || "";
          const normUserName = (currentUser?.name || "").trim().toLowerCase();
          const canAccessAllBranches =
            userRole === "SUPER_ADMIN" ||
            userRole === "ADMIN" ||
            userRole === "DIRECTORATE_HEAD" ||
            normUserName === "emmanuel gyan" ||
            normUserName === "admin" ||
            normUserName === "main admin";

          const branchScopeOptions: Array<{ value: string; label: string }> = [];
          if (canAccessAllBranches) {
            branchScopeOptions.push({ value: "ALL", label: "All Branches" });
            orgZones.forEach((z) => {
              branchScopeOptions.push({ value: `ZONE:${z.id}`, label: `Zone: ${z.name} (All Branches)` });
              (z.branches || []).forEach((b) => {
                branchScopeOptions.push({
                  value: b.id || b.name,
                  label: `${b.name} (${z.name})`,
                });
              });
            });
          } else if (userRole === "ZONAL_HEAD") {
            const myZone = orgZones.find(
              (z) =>
                z.id === currentUser?.zoneId ||
                z.name.toLowerCase() === (currentUser?.zoneId || "").toLowerCase() ||
                (z.branches || []).some((b) => b.id === currentUser?.branchId || b.name === currentUser?.branchId),
            );
            if (myZone) {
              branchScopeOptions.push({
                value: `ZONE:${myZone.id}`,
                label: `Zone: ${myZone.name} (All Branches)`,
              });
              (myZone.branches || []).forEach((b) => {
                branchScopeOptions.push({
                  value: b.id || b.name,
                  label: b.name,
                });
              });
            }
          } else {
            const myBranch = orgZones
              .flatMap((z) => z.branches || [])
              .find((b) => b.id === currentUser?.branchId || b.name === currentUser?.branchId);
            if (myBranch) {
              branchScopeOptions.push({
                value: myBranch.id || myBranch.name,
                label: myBranch.name,
              });
            } else if (activeBranchId) {
              branchScopeOptions.push({
                value: activeBranchId,
                label: activeBranchId === "ALL" ? "All Branches" : activeBranchId,
              });
            }
          }
          if (branchScopeOptions.length === 0) {
            branchScopeOptions.push({ value: "ALL", label: "All Branches" });
          }

          const resolveBranchLabel = (bVal?: string) => {
            if (!bVal || bVal === "ALL") return "All Branches";
            if (bVal.startsWith("ZONE:")) {
              const zid = bVal.replace(/^ZONE:/i, "");
              const z = orgZones.find((zn) => zn.id === zid || zn.name === zid);
              return z ? `Zone: ${z.name}` : `Zone: ${zid}`;
            }
            const br = orgZones
              .flatMap((z) => z.branches || [])
              .find((b) => b.id === bVal || b.name === bVal);
            return br ? br.name : bVal;
          };

          const roleOptions: Array<{ id: string; label: string }> = [
            { id: "TEACHER", label: "Shepherd" },
            { id: "VOLUNTEER", label: "Volunteer" },
            { id: "BRANCH_COORDINATOR", label: "Branch Coord." },
            { id: "ZONAL_HEAD", label: "Zonal Head" },
            { id: "ADMIN", label: "Admin" },
            { id: "DIRECTORATE_HEAD", label: "Directorate" },
            { id: "SUPER_ADMIN", label: "Super Admin" },
          ];

          const sanitizeSlug = (raw: string) =>
            raw
              .toLowerCase()
              .replace(/[^a-z0-9-]+/g, "-")
              .replace(/-+/g, "-")
              .replace(/^-|-$/g, "")
              .slice(0, 60);

          const resetLinkForm = () => {
            setEditingLinkId(null);
            setLinkLabel("");
            setLinkChurch(churchUnits[0]?.code || "UJ");
            setLinkBranchId(branchScopeOptions[0]?.value || activeBranchId || "ALL");
            setLinkTargetView("ATTENDANCE");
            setLinkAllowedSubfeatures([]);
            setLinkSlug("");
            setLinkAllowedRoles([
              "TEACHER",
              "VOLUNTEER",
              "BRANCH_COORDINATOR",
              "ZONAL_HEAD",
              "ADMIN",
              "DIRECTORATE_HEAD",
              "SUPER_ADMIN",
            ]);
            setLinkAutoFocusSunday(true);
            setLinkStrictComponentOnly(true);
          };

          const handleSaveShareLink = () => {
            const viewLabel =
              componentOptions.find((c) => c.value === linkTargetView)?.label || linkTargetView;
            const effectiveBranch =
              branchScopeOptions.some((o) => o.value === linkBranchId)
                ? linkBranchId
                : branchScopeOptions[0]?.value || "ALL";
            const branchShort = resolveBranchLabel(effectiveBranch);
            const finalLabel =
              linkLabel.trim() ||
              `${linkChurch === "CM" ? `All Churches (${branchShort})` : `${linkChurch} Church`} ${viewLabel}`;
            const rawSlug =
              linkSlug.trim() || `${linkChurch.toLowerCase()}-${linkTargetView.toLowerCase()}`;
            const cleanSlug = sanitizeSlug(rawSlug) || `link-${Date.now().toString().slice(-5)}`;

            const duplicate = shareLinks.find(
              (l) => l.slug.toLowerCase() === cleanSlug.toLowerCase() && l.id !== editingLinkId,
            );
            if (duplicate) {
              setStatusMsg({
                type: "error",
                text: `The link slug "${cleanSlug}" is already in use. Choose a unique slug.`,
              });
              return;
            }

            const nowIso = new Date().toISOString();
            let updated: ShareableComponentLink[];

            if (editingLinkId) {
              updated = shareLinks.map((l) =>
                l.id === editingLinkId
                  ? {
                      ...l,
                      label: finalLabel,
                      slug: cleanSlug,
                      church: linkChurch,
                      branchId: effectiveBranch,
                      targetView: linkTargetView,
                      allowedSubfeatures: linkAllowedSubfeatures,
                      strictComponentOnly: linkStrictComponentOnly,
                      allowedRoles: linkAllowedRoles,
                      autoFocusSunday: linkTargetView === "ATTENDANCE" ? linkAutoFocusSunday : false,
                      updatedAt: nowIso,
                    }
                  : l,
              );
            } else {
              const newItem: ShareableComponentLink = {
                id: `lnk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                slug: cleanSlug,
                label: finalLabel,
                church: linkChurch,
                branchId: effectiveBranch,
                targetView: linkTargetView,
                allowedSubfeatures: linkAllowedSubfeatures,
                strictComponentOnly: linkStrictComponentOnly,
                allowedRoles: linkAllowedRoles,
                autoFocusSunday: linkTargetView === "ATTENDANCE" ? linkAutoFocusSunday : false,
                isActive: true,
                createdAt: nowIso,
              };
              updated = [...shareLinks, newItem];
            }

            applyComponentSetting({ shareLinks: updated });
            resetLinkForm();
            setStatusMsg({
              type: "success",
              text: editingLinkId ? "Share link updated." : "Constant share link created.",
            });
          };

          const handleQuickGenerateSundayLinks = () => {
            const nowIso = new Date().toISOString();
            const existingSlugs = new Set(shareLinks.map((l) => l.slug.toLowerCase()));
            const additions: ShareableComponentLink[] = [];

            churchUnits.forEach((u) => {
              const slug = sanitizeSlug(`${u.code}-sunday-attendance`);
              if (!existingSlugs.has(slug)) {
                additions.push({
                  id: `lnk_${Date.now()}_${u.code.toLowerCase()}`,
                  slug,
                  label: `${u.name} Sunday Attendance`,
                  church: u.code,
                  targetView: "ATTENDANCE",
                  allowedRoles: [
                    "TEACHER",
                    "VOLUNTEER",
                    "BRANCH_COORDINATOR",
                    "ZONAL_HEAD",
                    "ADMIN",
                    "DIRECTORATE_HEAD",
                    "SUPER_ADMIN",
                  ],
                  autoFocusSunday: true,
                  isActive: true,
                  createdAt: nowIso,
                });
                existingSlugs.add(slug);
              }
            });

            if (additions.length === 0) {
              setStatusMsg({
                type: "success",
                text: "All churches already have constant Sunday Attendance links.",
              });
              return;
            }

            applyComponentSetting({ shareLinks: [...shareLinks, ...additions] });
            setStatusMsg({
              type: "success",
              text: `Generated ${additions.length} constant Sunday Attendance links.`,
            });
          };

          const handleCopyLink = async (link: ShareableComponentLink) => {
            const fullUrl = `${origin}/?link=${encodeURIComponent(link.slug)}`;
            try {
              await navigator.clipboard.writeText(fullUrl);
              setCopiedLinkId(link.id);
              setTimeout(() => setCopiedLinkId(null), 2500);
            } catch {
              setStatusMsg({ type: "error", text: "Could not copy link automatically." });
            }
          };

          const handleToggleRole = (roleId: string) => {
            setLinkAllowedRoles((prev) =>
              prev.includes(roleId) ? prev.filter((r) => r !== roleId) : [...prev, roleId],
            );
          };

          return (
            <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden">
              <div className="p-4 sm:p-6 border-b border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="p-2.5 rounded-2xl bg-indigo-100 text-indigo-700 shrink-0">
                    <Link2 size={18} />
                  </div>
                  <div>
                    <h4 className="font-extrabold text-sm sm:text-base text-slate-900">
                      Church Direct Access Links
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Share constant per-church links that open only the allowed component without login credentials. Pause or delete anytime.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleQuickGenerateSundayLinks}
                  className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold rounded-xl transition-all shrink-0 self-start sm:self-center flex items-center gap-1.5"
                >
                  <CalendarCheck size={14} />
                  <span>Generate Sunday Attendance Links</span>
                </button>
              </div>

              <div className="p-4 sm:p-6 space-y-5">
                {/* Create / Edit Link Form */}
                <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-700 uppercase tracking-wider">
                      {editingLinkId ? "Modify Share Link" : "New Constant Link"}
                    </span>
                    {editingLinkId && (
                      <button
                        type="button"
                        onClick={resetLinkForm}
                        className="text-xs font-bold text-slate-500 hover:text-slate-800"
                      >
                        Cancel Edit
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Church</label>
                      <select
                        value={linkChurch}
                        onChange={(e) => setLinkChurch(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        {churchUnits.map((u) => (
                          <option key={u.code} value={u.code}>
                            {u.name} ({u.code})
                          </option>
                        ))}
                        <option value="CM">All Churches (CM)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        {linkChurch === "CM" ? "Branch Scope (Required for All Churches)" : "Branch Scope"}
                      </label>
                      <select
                        value={linkBranchId}
                        onChange={(e) => setLinkBranchId(e.target.value)}
                        className={`w-full px-3 py-2 bg-white border rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                          linkChurch === "CM" ? "border-indigo-300 bg-indigo-50/40" : "border-slate-200"
                        }`}
                      >
                        {branchScopeOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Component</label>
                      <select
                        value={linkTargetView}
                        onChange={(e) => {
                          setLinkTargetView(e.target.value as ShareableComponentLink["targetView"]);
                          setLinkAllowedSubfeatures([]);
                        }}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        {componentOptions.map((c) => (
                          <option key={c.value} value={c.value}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Display Label</label>
                      <input
                        type="text"
                        value={linkLabel}
                        onChange={(e) => setLinkLabel(e.target.value)}
                        placeholder={`${linkChurch} Sunday Attendance`}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-[11px] font-bold text-slate-600">Constant Slug</label>
                        <button
                          type="button"
                          onClick={() => {
                            const rand = Math.random().toString(36).slice(2, 8);
                            setLinkSlug(
                              sanitizeSlug(`${linkChurch}-${linkTargetView.slice(0, 3)}-${rand}`),
                            );
                          }}
                          className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800"
                        >
                          Randomize
                        </button>
                      </div>
                      <input
                        type="text"
                        value={linkSlug}
                        onChange={(e) => setLinkSlug(e.target.value)}
                        placeholder={`${linkChurch.toLowerCase()}-${linkTargetView.toLowerCase()}`}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>

                  {/* Allowed Subcomponents for the Selected Component */}
                  {availableSubfeatures.length > 0 && (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[11px] font-bold text-slate-600">
                          Allowed Subcomponents ({linkAllowedSubfeatures.length === 0 ? "All" : `${linkAllowedSubfeatures.length} selected`})
                        </span>
                        <button
                          type="button"
                          onClick={() => setLinkAllowedSubfeatures([])}
                          className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800"
                        >
                          Reset to All
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {availableSubfeatures.map((sf) => {
                          const isSelected = linkAllowedSubfeatures.includes(sf.id);
                          return (
                            <button
                              key={sf.id}
                              type="button"
                              onClick={() =>
                                setLinkAllowedSubfeatures((prev) =>
                                  prev.includes(sf.id)
                                    ? prev.filter((id) => id !== sf.id)
                                    : [...prev, sf.id],
                                )
                              }
                              title={sf.description}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                                isSelected
                                  ? "bg-emerald-600 text-white border-emerald-600"
                                  : "bg-white text-slate-600 border-slate-200 hover:border-emerald-300"
                              }`}
                            >
                              {sf.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Strict Component and Subcomponent-Only Mode Toggle */}
                  <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2.5">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={linkStrictComponentOnly}
                        onChange={(e) => setLinkStrictComponentOnly(e.target.checked)}
                        className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500"
                      />
                      <div className="text-xs">
                        <div className="font-bold text-slate-800">
                          Show only selected component and subcomponents regardless of user rights
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {linkStrictComponentOnly
                            ? "Link grants exact access to the selected component and subcomponents only, independent of role permission tables."
                            : "Link applies the selected role's permission profile inside this component."}
                        </div>
                      </div>
                    </label>

                    {!linkStrictComponentOnly && (
                      <div className="pt-2 border-t border-slate-100">
                        <div className="text-[11px] font-bold text-slate-600 mb-1.5">
                          Role Permission Profile
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {roleOptions.map((r) => {
                            const active = linkAllowedRoles.includes(r.id);
                            return (
                              <button
                                key={r.id}
                                type="button"
                                onClick={() => handleToggleRole(r.id)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                                  active
                                    ? "bg-indigo-600 text-white border-indigo-600"
                                    : "bg-white text-slate-500 border-slate-200 hover:border-indigo-300"
                                }`}
                              >
                                {r.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                    {linkTargetView === "ATTENDANCE" ? (
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={linkAutoFocusSunday}
                          onChange={(e) => setLinkAutoFocusSunday(e.target.checked)}
                          className="rounded text-indigo-600 focus:ring-indigo-500"
                        />
                        <span>Open directly on the current Sunday session</span>
                      </label>
                    ) : (
                      <span className="text-[11px] text-slate-500">
                        Opens {componentOptions.find((c) => c.value === linkTargetView)?.label} scoped to {linkChurch}.
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={handleSaveShareLink}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 self-start sm:self-center"
                    >
                      <Plus size={14} />
                      <span>{editingLinkId ? "Update Link" : "Create Link"}</span>
                    </button>
                  </div>
                </div>

                {/* Configured Links List */}
                {shareLinks.length === 0 ? (
                  <div className="p-6 rounded-2xl border border-dashed border-slate-200 text-center text-xs text-slate-400">
                    No direct access links configured yet. Use "Generate Sunday Attendance Links" or create a custom link above.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {shareLinks.map((lnk) => {
                      const fullUrl = `${origin}/?link=${encodeURIComponent(lnk.slug)}`;
                      const compLabel =
                        componentOptions.find((c) => c.value === lnk.targetView)?.label || lnk.targetView;

                      return (
                        <div
                          key={lnk.id}
                          className={`p-3.5 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                            lnk.isActive
                              ? "bg-white border-slate-200 hover:border-indigo-200"
                              : "bg-slate-50/70 border-slate-200/70 opacity-75"
                          }`}
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-extrabold text-xs sm:text-sm text-slate-900">
                                {lnk.label}
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[10px] font-extrabold uppercase">
                                {lnk.church === "CM" ? "All Churches" : lnk.church}
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold">
                                {resolveBranchLabel(lnk.branchId)}
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold">
                                {compLabel}
                                {lnk.allowedSubfeatures && lnk.allowedSubfeatures.length > 0
                                  ? ` · ${lnk.allowedSubfeatures.length} sub`
                                  : ""}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  lnk.isActive
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "bg-amber-50 text-amber-700"
                                }`}
                              >
                                {lnk.isActive ? "Active" : "Paused"}
                              </span>
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 break-all">
                              {fullUrl}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                            <button
                              type="button"
                              onClick={() => handleCopyLink(lnk)}
                              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 ${
                                copiedLinkId === lnk.id
                                  ? "bg-emerald-600 text-white border-emerald-600"
                                  : "bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200"
                              }`}
                            >
                              {copiedLinkId === lnk.id ? <Check size={13} /> : <Copy size={13} />}
                              <span>{copiedLinkId === lnk.id ? "Copied" : "Copy"}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                const updated = shareLinks.map((item) =>
                                  item.id === lnk.id ? { ...item, isActive: !item.isActive } : item,
                                );
                                applyComponentSetting({ shareLinks: updated });
                              }}
                              className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                            >
                              {lnk.isActive ? "Pause" : "Enable"}
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setEditingLinkId(lnk.id);
                                setLinkLabel(lnk.label);
                                setLinkChurch(lnk.church);
                                setLinkBranchId(lnk.branchId || "ALL");
                                setLinkTargetView(lnk.targetView);
                                setLinkAllowedSubfeatures(lnk.allowedSubfeatures || []);
                                setLinkStrictComponentOnly(lnk.strictComponentOnly !== false);
                                setLinkSlug(lnk.slug);
                                setLinkAllowedRoles(lnk.allowedRoles || []);
                                setLinkAutoFocusSunday(lnk.autoFocusSunday !== false);
                              }}
                              className="p-1.5 rounded-xl text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 transition-colors"
                              title="Edit link"
                            >
                              <Edit2 size={14} />
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                const updated = shareLinks.filter((item) => item.id !== lnk.id);
                                applyComponentSetting({ shareLinks: updated });
                              }}
                              className="p-1.5 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                              title="Delete link"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* Google Drive Photo Archive (Original Captures + Non-Destructive DB Sync) */}
        {showCompSec("DRIVE_ARCHIVE") && (() => {
          const driveCfg = localSettings.drivePhotoArchive || {
            enabled: true,
            autoSyncOnCapture: true,
            pseudonymizeFilenames: false,
          };
          const updateDriveCfg = (patch: Partial<typeof driveCfg>) => {
            applyComponentSetting({
              drivePhotoArchive: {
                ...driveCfg,
                ...patch,
              },
            });
          };

          const membersWithPhotos = (data.members || []).filter(
            (m) => Boolean(m.originalPhotoUrl || m.photoUrl),
          );
          const alreadySyncedCount = membersWithPhotos.filter(
            (m) => Boolean(m.drivePhotoFileId),
          ).length;

          const handleSyncDbPhotosToDrive = async () => {
            if (isSyncingDrivePhotos) return;
            setIsSyncingDrivePhotos(true);
            setDriveSyncProgress("Preparing photos...");
            try {
              const summary = await syncExistingDbPhotosToDrive(
                data.members || [],
                { pseudonymizeFilename: driveCfg.pseudonymizeFilenames },
                (current, total, name) => {
                  setDriveSyncProgress(`Syncing ${current}/${total}: ${name}`);
                },
              );

              for (const rec of summary.syncedRecords) {
                await updateMember(rec.memberId, {
                  drivePhotoFileId: rec.fileId,
                  drivePhotoSyncedAt: rec.syncedAt,
                }).catch(() => {});
              }
              await onUpdate();

              setStatusMsg({
                type: summary.failed > 0 && summary.uploaded === 0 && summary.skippedExisting === 0 ? "error" : "success",
                text: `Drive sync complete: ${summary.uploaded} uploaded, ${summary.skippedExisting} existing preserved, ${summary.failed} failed.`,
              });
            } catch (err: any) {
              setStatusMsg({
                type: "error",
                text: err?.message || "Failed to sync photos to Google Drive.",
              });
            } finally {
              setIsSyncingDrivePhotos(false);
              setDriveSyncProgress("");
            }
          };

          return (
            <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden">
              <div className="p-4 sm:p-6 border-b border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="p-2.5 rounded-2xl bg-indigo-100 text-indigo-700 shrink-0">
                    <Cloud size={18} />
                  </div>
                  <div>
                    <h4 className="font-extrabold text-sm sm:text-base text-slate-900">
                      Google Drive Photo Archive
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Dual-store EXIF-stripped original photos in DB and Drive without overwriting existing files.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 self-start sm:self-center">
                  <span
                    className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider border ${
                      driveStatus?.configured
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : "bg-amber-50 text-amber-700 border-amber-200"
                    }`}
                  >
                    {driveStatus?.configured ? "Drive Connected" : "Server Key Needed"}
                  </span>
                </div>
              </div>

              <div className="p-4 sm:p-6 space-y-4">
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs space-y-1.5">
                  <div className="font-bold text-slate-700">Target Folder Layout</div>
                  <div className="font-mono text-[11px] text-slate-600 break-all">
                    Drive\church-related\Church Attendance App Pictures\
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1 text-[11px] text-slate-600">
                    <span className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 font-semibold">
                      Shepherds\
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 font-semibold">
                      Children\I\
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 font-semibold">
                      Children\K\
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 font-semibold">
                      Children\LJ\
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 font-semibold">
                      Children\UJ\
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-white cursor-pointer hover:border-indigo-300 transition-colors">
                    <input
                      type="checkbox"
                      checked={driveCfg.enabled}
                      onChange={(e) => updateDriveCfg({ enabled: e.target.checked })}
                      className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500"
                    />
                    <div className="text-xs">
                      <div className="font-bold text-slate-800">Enable Drive Archive</div>
                      <div className="text-slate-500">Keep originals in both DB and Drive.</div>
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-white cursor-pointer hover:border-indigo-300 transition-colors">
                    <input
                      type="checkbox"
                      checked={driveCfg.autoSyncOnCapture}
                      disabled={!driveCfg.enabled}
                      onChange={(e) => updateDriveCfg({ autoSyncOnCapture: e.target.checked })}
                      className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500"
                    />
                    <div className="text-xs">
                      <div className="font-bold text-slate-800">Auto-Archive Captures</div>
                      <div className="text-slate-500">Write new Photo Studio originals immediately.</div>
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-white cursor-pointer hover:border-indigo-300 transition-colors">
                    <input
                      type="checkbox"
                      checked={driveCfg.pseudonymizeFilenames}
                      onChange={(e) => updateDriveCfg({ pseudonymizeFilenames: e.target.checked })}
                      className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500"
                    />
                    <div className="text-xs">
                      <div className="font-bold text-slate-800">PII-Minimized Filenames</div>
                      <div className="text-slate-500">Use hashed IDs instead of full names.</div>
                    </div>
                  </label>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200/70">
                  <div className="text-xs text-indigo-950 space-y-0.5">
                    <div className="font-bold">
                      DB Photos Available: {membersWithPhotos.length} ({alreadySyncedCount} synced to Drive)
                    </div>
                    <div className="text-indigo-800/90">
                      {driveSyncProgress ||
                        "EXIF and GPS metadata are stripped before upload. Existing Drive files are never overwritten or deleted."}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleSyncDbPhotosToDrive}
                    disabled={isSyncingDrivePhotos || !driveCfg.enabled || membersWithPhotos.length === 0}
                    className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-all shrink-0 self-start sm:self-center flex items-center gap-1.5"
                  >
                    <RefreshCw size={13} className={isSyncingDrivePhotos ? "animate-spin" : ""} />
                    <span>{isSyncingDrivePhotos ? "Syncing..." : "Sync DB Photos to Drive"}</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* 5. Mobile PWA & Notification Accountability Parameters */}
        {showCompSec("NOTIFICATIONS") && (() => {
          const notifCfg = localSettings.notificationConfig || DEFAULT_SETTINGS.notificationConfig!;
          const updateNotifCfg = (patch: Partial<typeof notifCfg>) => {
            applyComponentSetting({
              notificationConfig: {
                ...notifCfg,
                ...patch,
              },
            });
          };

          const handleRequestDevicePermission = async () => {
            if (!("Notification" in window)) {
              setStatusMsg({ type: "error", text: "Notifications are not supported on this device." });
              return;
            }
            const perm = await Notification.requestPermission();
            if (perm === "granted") {
              setStatusMsg({ type: "success", text: "Phone alerts enabled." });
              if ("serviceWorker" in navigator) {
                const reg = await navigator.serviceWorker.ready;
                reg.showNotification("CM Ministry Alerts Enabled", {
                  body: "Prayer, outreach, and reporting reminders are active.",
                  icon: "/icon-192.svg",
                  badge: "/icon-192.svg",
                });
              }
            } else {
              setStatusMsg({ type: "error", text: "Enable notifications in your browser settings." });
            }
            setTimeout(() => setStatusMsg(null), 4000);
          };

          const handleSendTestAlert = async () => {
            if ("Notification" in window && Notification.permission === "granted") {
              if ("serviceWorker" in navigator) {
                const reg = await navigator.serviceWorker.ready;
                await reg.showNotification("CM Ministry Test Alert", {
                  body: `Prayer (${notifCfg.prayerAlertTime}), Outreach (${notifCfg.outreachAlertDay} ${notifCfg.outreachAlertTime}), Reporting (${notifCfg.reportingAlertTime}).`,
                  icon: "/icon-192.svg",
                  badge: "/icon-192.svg",
                });
              } else {
                new Notification("CM Ministry Test Alert", {
                  body: "Alerts are active on this device.",
                });
              }
              setStatusMsg({ type: "success", text: "Test alert sent." });
            } else {
              await handleRequestDevicePermission();
            }
            setTimeout(() => setStatusMsg(null), 3500);
          };

          return (
            <div className="bg-slate-50/70 p-5 rounded-2xl border border-slate-200/70 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h4 className="font-bold text-base text-slate-800 flex items-center gap-2">
                    <Bell size={18} className="text-purple-600" />
                    Notification Alerts
                  </h4>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    Set reminder times for prayer, outreach, reporting, and transitions.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleRequestDevicePermission}
                    className="px-3 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all"
                  >
                    <Smartphone size={14} /> Enable Alerts
                  </button>
                  <button
                    type="button"
                    onClick={handleSendTestAlert}
                    className="px-3 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all"
                  >
                    <Bell size={14} /> Test Alert
                  </button>
                </div>
              </div>

              {/* Master Enable Toggle */}
              <label className="flex items-center justify-between p-3.5 bg-white rounded-xl border border-slate-200 cursor-pointer">
                <div>
                  <span className="font-bold text-sm text-slate-800 block">
                    Enable Notification Alerts
                  </span>
                  <span className="text-xs text-slate-500">
                    Turn all scheduled reminders on or off.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={notifCfg.enabled}
                  onChange={(e) => updateNotifCfg({ enabled: e.target.checked })}
                  className="w-5 h-5 text-purple-600 rounded focus:ring-purple-500"
                />
              </label>

              {/* Alert Parameters Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {/* 1. Daily Prayer Alert */}
                <div className="p-4 bg-white rounded-xl border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs uppercase text-indigo-900">
                      1. Prayer Alert (Mon–Fri)
                    </span>
                    <input
                      type="checkbox"
                      checked={notifCfg.prayerAlertEnabled}
                      onChange={(e) => updateNotifCfg({ prayerAlertEnabled: e.target.checked })}
                      className="w-4 h-4 text-indigo-600 rounded"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Daily reminder to complete prayer slots.
                  </p>
                  <div className="flex items-center justify-between pt-1">
                    <label className="text-xs font-bold text-slate-600">Time:</label>
                    <input
                      type="time"
                      value={notifCfg.prayerAlertTime || "18:00"}
                      onChange={(e) => updateNotifCfg({ prayerAlertTime: e.target.value })}
                      className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                    />
                  </div>
                </div>

                {/* 2. Weekly Outreach & Follow-Up Alert */}
                <div className="p-4 bg-white rounded-xl border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs uppercase text-emerald-900">
                      2. Outreach Alert
                    </span>
                    <input
                      type="checkbox"
                      checked={notifCfg.outreachAlertEnabled}
                      onChange={(e) => updateNotifCfg({ outreachAlertEnabled: e.target.checked })}
                      className="w-4 h-4 text-emerald-600 rounded"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Weekly reminder for visits and calls.
                  </p>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase mb-0.5">Day</label>
                      <select
                        value={notifCfg.outreachAlertDay || "SATURDAY"}
                        onChange={(e) => updateNotifCfg({ outreachAlertDay: e.target.value })}
                        className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                      >
                        <option value="THURSDAY">Thursday</option>
                        <option value="FRIDAY">Friday</option>
                        <option value="SATURDAY">Saturday</option>
                        <option value="SUNDAY">Sunday</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase mb-0.5">Time</label>
                      <input
                        type="time"
                        value={notifCfg.outreachAlertTime || "09:00"}
                        onChange={(e) => updateNotifCfg({ outreachAlertTime: e.target.value })}
                        className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                      />
                    </div>
                  </div>
                </div>

                {/* 3. Sunday Attendance & Reporting Accountability Alert */}
                <div className="p-4 bg-white rounded-xl border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs uppercase text-amber-900">
                      3. Sunday Reporting Alert
                    </span>
                    <input
                      type="checkbox"
                      checked={notifCfg.reportingAlertEnabled}
                      onChange={(e) => updateNotifCfg({ reportingAlertEnabled: e.target.checked })}
                      className="w-4 h-4 text-amber-600 rounded"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Sunday reminder if attendance is not yet logged.
                  </p>
                  <div className="flex items-center justify-between pt-1">
                    <label className="text-xs font-bold text-slate-600">Cutoff:</label>
                    <input
                      type="time"
                      value={notifCfg.reportingAlertTime || "13:00"}
                      onChange={(e) => updateNotifCfg({ reportingAlertTime: e.target.value })}
                      className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800"
                    />
                  </div>
                </div>

                {/* 4. Due Soon Church Transition Alert */}
                <div className="p-4 bg-white rounded-xl border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs uppercase text-purple-900">
                      4. Age Transition Alert (&lt; 3 Mos)
                    </span>
                    <input
                      type="checkbox"
                      checked={notifCfg.promotionsAlertEnabled}
                      onChange={(e) => updateNotifCfg({ promotionsAlertEnabled: e.target.checked })}
                      className="w-4 h-4 text-purple-600 rounded"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Alerts when children are within 3 months of church promotion.
                  </p>
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    );
  };

  const isSuperAdmin = currentUser.role === "SUPER_ADMIN" || currentUser.name?.toLowerCase().trim() === "emmanuel gyan";

  const canAccessSettingsTab = (tabId: string) => {
    if (isSuperAdmin || currentUser.role === "ADMIN") return true;
    if (tabId === "MAINTENANCE") return false;
    if (tabId === "COMPONENTS") return canAccessSettingsTab("GENERAL");
    return hasRoleSubfeature(currentUser.role || "", "Settings", tabId);
  };

  const visibleSettingsTabs = useMemo(() => {
    const tabs: { id: "GENERAL" | "COMPONENTS" | "ALLOCATIONS" | "CHURCHES" | "ORGANIZATION" | "THEME" | "PERMISSIONS" | "CLOUD" | "MAINTENANCE"; label: string; icon: any }[] = [
      { id: "GENERAL", label: "General", icon: SettingsIcon },
      { id: "COMPONENTS", label: "Components and Attendance", icon: Layers },
      { id: "ALLOCATIONS", label: "Shepherd Allocations", icon: Users },
      { id: "CHURCHES", label: "Church Branches", icon: Database },
      { id: "ORGANIZATION", label: "Organization Structure", icon: List },
      { id: "THEME", label: "Theme Colors", icon: Palette },
      { id: "PERMISSIONS", label: "Role Permissions", icon: CheckCircle },
      { id: "CLOUD", label: "Cloud Sync", icon: Cloud },
      { id: "MAINTENANCE", label: "Maintenance", icon: Wrench },
    ];
    return tabs.filter((t) => canAccessSettingsTab(t.id));
  }, [currentUser.role, isSuperAdmin, localSettings.permissions]);

  useEffect(() => {
    if (visibleSettingsTabs.length > 0 && !visibleSettingsTabs.some((t) => t.id === activeTab)) {
      setActiveTab(visibleSettingsTabs[0].id);
    }
  }, [visibleSettingsTabs, activeTab]);

  return (
    <div className="pb-20 space-y-5 animate-in fade-in slide-in-from-bottom-4 w-full max-w-full overflow-x-hidden">
      {/* Header */}
      <div className="bg-white p-4 sm:p-6 rounded-3xl shadow-sm border border-slate-100 flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-slate-800 flex items-center gap-2">
            <SettingsIcon size={24} className="text-slate-400" /> Settings and
            Config
          </h2>
          <p className="text-xs text-slate-500 font-medium">
            Manage application preferences.
          </p>
        </div>
        {statusMsg && (
          <div
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 ${statusMsg.type === "success" ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}
          >
            {statusMsg.type === "success" ? (
              <CheckCircle size={14} />
            ) : (
              <AlertCircle size={14} />
            )}
            {statusMsg.text}
          </div>
        )}
      </div>

      {/* Mobile Static/Sticky Collapsible Navigation Selector */}
      <div className="md:hidden sticky top-2 z-30 bg-white/95 backdrop-blur-md p-3.5 rounded-2xl border border-slate-200/80 shadow-md space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            {(() => {
              const activeObj = visibleSettingsTabs.find((t) => t.id === activeTab);
              const ActiveIcon = activeObj?.icon || SettingsIcon;
              return (
                <>
                  <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
                    <ActiveIcon size={16} />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Setting Category</span>
                    <span className="text-sm font-black text-slate-800">{activeObj?.label}</span>
                  </div>
                </>
              );
            })()}
          </div>
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-50 hover:bg-indigo-50 text-slate-600 hover:text-indigo-600 rounded-xl text-xs font-bold transition-all border border-slate-200"
          >
            <span>{isMobileMenuOpen ? "Close Menu" : "Sections"}</span>
            <ChevronDown size={14} className={`transition-transform duration-200 ${isMobileMenuOpen ? "rotate-180" : ""}`} />
          </button>
        </div>

        {/* Quick Horizontal Scroll Pills */}
        <SmoothHorizontalMenu
          storageKey="settings_mobile_tabs"
          activeId={activeTab}
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1"
        >
          {visibleSettingsTabs.map((tab) => {
            const Icon = tab.icon;
            const isSel = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                data-menu-id={tab.id}
                onClick={() => {
                  setActiveTab(tab.id);
                  setIsMobileMenuOpen(false);
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all ${
                  isSel
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "bg-slate-50 text-slate-600 hover:bg-slate-100"
                }`}
              >
                <Icon size={13} /> {tab.label}
              </button>
            );
          })}
        </SmoothHorizontalMenu>

        {/* Mobile Accordion Dropdown */}
        {isMobileMenuOpen && (
          <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-1.5 animate-in slide-in-from-top-2 duration-200">
            {visibleSettingsTabs.map((tab) => {
              const Icon = tab.icon;
              const isSel = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    setActiveTab(tab.id);
                    setIsMobileMenuOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between transition-all ${
                    isSel
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "bg-slate-50 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Icon size={15} />
                    <span>{tab.label}</span>
                  </div>
                  {isSel && <Check size={14} />}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
        {/* Desktop Sidebar (Static/Sticky as user scrolls down page) */}
        <div className={`hidden md:block sticky top-4 self-start max-h-[calc(100vh-2rem)] overflow-y-auto no-scrollbar z-20 transition-all duration-300 ${isSettingsMenuCollapsed ? "md:col-span-1" : "md:col-span-3"} space-y-2`}>
          {/* Header with Collapse / Expand Toggle */}
          <div className="flex items-center justify-between px-2 mb-2">
            {!isSettingsMenuCollapsed && (
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                Settings Menu
              </span>
            )}
            <button
              type="button"
              onClick={() => setIsSettingsMenuCollapsed(!isSettingsMenuCollapsed)}
              title={isSettingsMenuCollapsed ? "Expand Settings Menu" : "Collapse Settings Menu"}
              className={`p-2 rounded-xl text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-all ${isSettingsMenuCollapsed ? "mx-auto w-full flex justify-center" : ""}`}
            >
              {isSettingsMenuCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            </button>
          </div>

          {visibleSettingsTabs.map((tab) => {
            const Icon = tab.icon;
            const isSel = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                title={tab.label}
                className={`w-full text-left rounded-xl text-sm font-bold transition-all flex items-center ${
                  isSettingsMenuCollapsed
                    ? "justify-center p-3"
                    : "px-4 py-3 gap-3"
                } ${
                  isSel
                    ? "bg-indigo-600 text-white shadow-md scale-[1.02]"
                    : "bg-white text-slate-500 hover:bg-slate-50 hover:scale-[1.01]"
                }`}
              >
                <Icon size={18} className="shrink-0" />
                {!isSettingsMenuCollapsed && <span className="truncate">{tab.label}</span>}
              </button>
            );
          })}

          {/* System Version & Release Notes Card */}
          {!isSettingsMenuCollapsed ? (
            <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm space-y-2.5 mt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <Tag size={13} className="text-indigo-600" /> Platform Version
                </span>
                <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-black">
                  v{APP_VERSION}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 font-medium leading-tight">
                {APP_RELEASE_NAME}
              </p>
              <button
                type="button"
                onClick={() => setIsChangelogOpen(true)}
                className="w-full py-2 px-3 bg-slate-50 hover:bg-indigo-50 text-slate-600 hover:text-indigo-600 rounded-xl text-xs font-bold transition-all border border-slate-200/60 flex items-center justify-center gap-1.5 active:scale-95"
              >
                <Tag size={12} className="text-indigo-500" />
                View Release Notes
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setIsChangelogOpen(true)}
              title={`v${APP_VERSION} - View Release Notes`}
              className="w-full p-3 bg-white text-slate-500 hover:text-indigo-600 rounded-xl flex items-center justify-center border border-slate-100 hover:bg-indigo-50 transition-all shadow-sm"
            >
              <Tag size={16} />
            </button>
          )}
        </div>

        {/* Content Area */}
        <div className={`col-span-1 min-w-0 w-full max-w-full overflow-x-hidden ${isSettingsMenuCollapsed ? "md:col-span-11" : "md:col-span-9"} bg-white p-3.5 sm:p-6 rounded-3xl shadow-sm border border-slate-100 min-h-[400px] transition-all duration-300`}>
          {/* GENERAL TAB */}
          {activeTab === "GENERAL"&& (
            <div className="space-y-6 min-w-0">
              <h3 className="font-bold text-lg text-slate-800">
                Feature Toggles
              </h3>
              
              {isAdmin && (
                <div className="flex flex-col gap-2 mb-4">
                  <label className="text-sm font-bold text-slate-700">
                    Select Church / Branch to Configure
                  </label>
                  <select
                    value={selectedConfigChurch}
                    onChange={(e) => setSelectedConfigChurch(e.target.value)}
                    className="p-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 font-medium"
                  >
                    {(localSettings.churches || ["UJ", "LJ", "K", "I", "N"]).map((church) => (
                      <option key={church} value={church}>
                        {church}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-4">
                {selectedConfigChurch === "UJ" && (
                  <label className="flex items-center justify-between p-4 bg-slate-50 rounded-xl cursor-pointer gap-3">
                    <span className="font-medium text-sm text-slate-700">
                      Enable Punctuality Tracking (UJ Church Only)
                    </span>
                    <input
                      type="checkbox"
                      checked={localSettings.features?.[selectedConfigChurch]?.punctuality ?? false}
                      onChange={(e) =>
                        applyComponentSetting({
                          features: {
                            ...localSettings.features,
                            [selectedConfigChurch]: {
                              ...(localSettings.features?.[selectedConfigChurch] || { punctuality: false, outreach: false }),
                              punctuality: e.target.checked,
                            }
                          },
                        })
                      }
                      className="w-5 h-5 text-indigo-600 rounded focus:ring-indigo-500 shrink-0"
                    />
                  </label>
                )}

                <label className="flex items-center justify-between p-4 bg-slate-50 rounded-xl cursor-pointer gap-3">
                  <span className="font-medium text-sm text-slate-700">
                    Enable Outreach Module
                  </span>
                  <input
                    type="checkbox"
                    checked={localSettings.features?.[selectedConfigChurch]?.outreach ?? false}
                    onChange={(e) =>
                      applyComponentSetting({
                        features: {
                          ...localSettings.features,
                          [selectedConfigChurch]: {
                            ...(localSettings.features?.[selectedConfigChurch] || { punctuality: false, outreach: false }),
                            outreach: e.target.checked,
                          }
                        },
                      })
                    }
                    className="w-5 h-5 text-indigo-600 rounded focus:ring-indigo-500 shrink-0"
                  />
                </label>
              </div>

              {/* Component & Attendance Config inside General tab */}
              <div className="pt-6 border-t border-slate-100">
                {renderComponentConfigSection()}
              </div>
            </div>
          )}

          {/* COMPONENTS & ATTENDANCE DEDICATED TAB */}
          {activeTab === "COMPONENTS" && (
            <div>
              {renderComponentConfigSection()}
            </div>
          )}

          {/* ALLOCATIONS TAB */}
          {activeTab === "ALLOCATIONS" && (
            <React.Suspense
              fallback={
                <div className="p-8 text-center text-xs font-bold text-slate-400">
                  Loading Shepherd Allocations...
                </div>
              }
            >
              <ShepherdAllocationManager
                data={data}
                onUpdate={onUpdate}
                currentUser={currentUser}
                activeBranchId={activeBranchId}
              />
            </React.Suspense>
          )}

          {/* CHURCHES TAB */}
          {activeTab === "CHURCHES" && (() => {
            const churchConfigs = getEffectiveChurchConfigs(localSettings);

            const persistChurchConfigs = async (nextConfigs: ChurchUnitConfig[]) => {
              const nextCodes = nextConfigs.map((c) => c.code);
              const updated = {
                ...localSettings,
                churches: nextCodes,
                churchConfigs: nextConfigs,
              };
              setLocalSettings(updated);
              try {
                await updateSettings(updated);
                onUpdate();
                setStatusMsg({ type: "success", text: "Church units and age ranges updated across the app." });
                setTimeout(() => setStatusMsg(null), 3000);
              } catch (err) {
                console.error("Failed to save church configs:", err);
                setStatusMsg({ type: "error", text: "Failed to save church unit changes." });
              }
            };

            const handleCreateChurchUnit = () => {
              const code = newChurch.trim().toUpperCase();
              if (!code) return;
              if (churchConfigs.some((c) => c.code.toUpperCase() === code)) {
                setStatusMsg({ type: "error", text: `Church "${code}" already exists.` });
                setTimeout(() => setStatusMsg(null), 3000);
                return;
              }
              const minAge = Math.max(0, parseInt(newChurchMinAge, 10) || 0);
              const maxAge = Math.max(minAge + 1, parseInt(newChurchMaxAge, 10) || minAge + 2);
              const nextItem: ChurchUnitConfig = {
                code,
                name: newChurchName.trim() || code,
                minAge,
                maxAge,
                nextChurch: newChurchNext.trim() || "Teens",
              };
              persistChurchConfigs([...churchConfigs, nextItem]);
              setNewChurch("");
              setNewChurchName("");
              setNewChurchMinAge("0");
              setNewChurchMaxAge("13");
              setNewChurchNext("Teens");
            };

            const handleSaveChurchEdit = () => {
              if (!editingChurchCode || !editingChurchDraft) return;
              const minAge = Math.max(0, Number(editingChurchDraft.minAge) || 0);
              const maxAge = Math.max(minAge + 1, Number(editingChurchDraft.maxAge) || minAge + 1);
              const updatedList = churchConfigs.map((c) =>
                c.code === editingChurchCode
                  ? {
                      ...c,
                      name: editingChurchDraft.name.trim() || c.code,
                      minAge,
                      maxAge,
                      nextChurch: editingChurchDraft.nextChurch?.trim() || "Teens",
                    }
                  : c
              );
              setEditingChurchCode(null);
              setEditingChurchDraft(null);
              persistChurchConfigs(updatedList);
            };

            const handleDeleteChurchUnit = (code: string) => {
              if (!window.confirm(`Remove church "${code}" from active list? Historic records will remain.`)) return;
              persistChurchConfigs(churchConfigs.filter((c) => c.code !== code));
            };

            return (
              <div className="space-y-6">
                <div>
                  <h3 className="font-extrabold text-xl text-slate-800 flex items-center gap-2">
                    <Building2 size={20} className="text-indigo-600" />
                    Church Units and Age Ranges
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Add or modify church units and age ranges used for promotions, Due Soon alerts, and reports.
                  </p>
                </div>

                {/* Add New Church Unit */}
                <div className="bg-slate-50/80 border border-slate-200/80 rounded-2xl p-4 space-y-3">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                    Add Church Unit
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 items-end">
                    <div className="col-span-1 sm:col-span-2">
                      <label className="text-[10px] font-bold text-slate-500 block mb-1">Code</label>
                      <input
                        type="text"
                        placeholder="e.g. N"
                        value={newChurch}
                        onChange={(e) => setNewChurch(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <div className="col-span-1 sm:col-span-3">
                      <label className="text-[10px] font-bold text-slate-500 block mb-1">Display Name</label>
                      <input
                        type="text"
                        placeholder="e.g. Nursery"
                        value={newChurchName}
                        onChange={(e) => setNewChurchName(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <div className="col-span-1 sm:col-span-2">
                      <label className="text-[10px] font-bold text-slate-500 block mb-1">Min Age</label>
                      <input
                        type="number"
                        min={0}
                        max={25}
                        value={newChurchMinAge}
                        onChange={(e) => setNewChurchMinAge(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <div className="col-span-1 sm:col-span-2">
                      <label className="text-[10px] font-bold text-slate-500 block mb-1">Max Age</label>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        value={newChurchMaxAge}
                        onChange={(e) => setNewChurchMaxAge(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <div className="col-span-1 sm:col-span-2">
                      <label className="text-[10px] font-bold text-slate-500 block mb-1">Next Church</label>
                      <input
                        type="text"
                        placeholder="e.g. Teens"
                        value={newChurchNext}
                        onChange={(e) => setNewChurchNext(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <div className="col-span-1 sm:col-span-1">
                      <button
                        type="button"
                        onClick={handleCreateChurchUnit}
                        disabled={!newChurch.trim()}
                        className="w-full py-2 px-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1 transition-all"
                      >
                        <Plus size={14} /> Add
                      </button>
                    </div>
                  </div>
                </div>

                {/* Existing Church Units List */}
                <div className="space-y-2.5">
                  {churchConfigs.map((cfg, idx) => {
                    const isEditing = editingChurchCode === cfg.code && editingChurchDraft;
                    return (
                      <div
                        key={cfg.code}
                        className="p-3.5 bg-white border border-slate-200/80 rounded-2xl hover:border-indigo-200 transition-all"
                      >
                        {isEditing ? (
                          <div className="space-y-3">
                            <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5">
                              <div className="col-span-2 sm:col-span-4">
                                <label className="text-[10px] font-bold text-slate-500 block mb-1">
                                  Name ({cfg.code})
                                </label>
                                <input
                                  type="text"
                                  value={editingChurchDraft.name}
                                  onChange={(e) =>
                                    setEditingChurchDraft({ ...editingChurchDraft, name: e.target.value })
                                  }
                                  className="w-full px-3 py-2 bg-slate-50 border border-indigo-400 rounded-xl text-xs font-bold text-slate-800 outline-none"
                                />
                              </div>
                              <div className="col-span-1 sm:col-span-2">
                                <label className="text-[10px] font-bold text-slate-500 block mb-1">Min Age</label>
                                <SmoothNumberInput
                                  min={0}
                                  max={25}
                                  fallback={0}
                                  value={editingChurchDraft.minAge}
                                  onChange={(val) =>
                                    setEditingChurchDraft({
                                      ...editingChurchDraft,
                                      minAge: val,
                                    })
                                  }
                                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none"
                                />
                              </div>
                              <div className="col-span-1 sm:col-span-2">
                                <label className="text-[10px] font-bold text-slate-500 block mb-1">Max Age</label>
                                <SmoothNumberInput
                                  min={1}
                                  max={30}
                                  fallback={1}
                                  value={editingChurchDraft.maxAge}
                                  onChange={(val) =>
                                    setEditingChurchDraft({
                                      ...editingChurchDraft,
                                      maxAge: val,
                                    })
                                  }
                                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none"
                                />
                              </div>
                              <div className="col-span-2 sm:col-span-4">
                                <label className="text-[10px] font-bold text-slate-500 block mb-1">Moves To</label>
                                <input
                                  type="text"
                                  value={editingChurchDraft.nextChurch || ""}
                                  onChange={(e) =>
                                    setEditingChurchDraft({
                                      ...editingChurchDraft,
                                      nextChurch: e.target.value,
                                    })
                                  }
                                  placeholder="e.g. K, LJ, UJ, Teens"
                                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none"
                                />
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={handleSaveChurchEdit}
                                className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1"
                              >
                                <Check size={13} /> Save
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingChurchCode(null);
                                  setEditingChurchDraft(null);
                                }}
                                className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-bold"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200/70 flex items-center justify-center text-xs font-black shrink-0">
                                {cfg.code}
                              </div>
                              <div className="min-w-0">
                                <div className="font-extrabold text-sm text-slate-800 flex items-center gap-2 flex-wrap">
                                  <span>{cfg.name}</span>
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                                    #{idx + 1}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 mt-1 flex-wrap text-[11px] font-semibold">
                                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/70">
                                    Ages {cfg.minAge} – {cfg.maxAge} yrs
                                  </span>
                                  {cfg.nextChurch && (
                                    <span className="px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200/70">
                                      Transitions to {cfg.nextChurch} at age {cfg.maxAge}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingChurchCode(cfg.code);
                                  setEditingChurchDraft({ ...cfg });
                                }}
                                className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/80 rounded-xl text-xs font-bold flex items-center gap-1 transition-colors"
                              >
                                <Edit2 size={12} /> Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteChurchUnit(cfg.code)}
                                className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors"
                                title="Remove church unit"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* ORGANIZATION TAB */}
          {activeTab === "ORGANIZATION" && (
            <div className="space-y-6">
              {(() => {
                const org = localSettings.organization || {
                  directorate: "Central Children's Ministry Directorate",
                  zones: [],
                };

                const updateOrg = async (newOrg: any) => {
                  const updatedSettings = {
                    ...localSettings,
                    organization: newOrg,
                  };
                  setLocalSettings(updatedSettings);
                  await updateSettings(updatedSettings);
                  onUpdate();
                };

                const totalBranches = (org.zones || []).reduce(
                  (acc: number, z: any) => acc + (z.branches?.length || 0),
                  0,
                );

                const handleCreateZone = () => {
                  if (!newZoneName.trim()) return;
                  const newZone = {
                    id: crypto.randomUUID(),
                    name: newZoneName.trim(),
                    branches: [
                      {
                        id: crypto.randomUUID(),
                        name: `${newZoneName.trim()} Campus`,
                        churches: ["I", "K", "LJ", "UJ"],
                      },
                    ],
                  };
                  updateOrg({
                    ...org,
                    zones: [...(org.zones || []), newZone],
                  });
                  setNewZoneName("");
                  setIsAddingZone(false);
                  setStatusMsg({ type: "success", text: `Zone "${newZone.name}" created successfully` });
                  setTimeout(() => setStatusMsg(null), 3000);
                };

                const handleRemoveZone = async (zoneId: string, zoneName: string) => {
                  if (!window.confirm(`Are you sure you want to remove zone "${zoneName}" and all its branches?`)) return;
                  const targetZone = (org.zones || []).find((z: any) => z.id === zoneId);
                  const removedBranchKeys = new Set(
                    (targetZone?.branches || []).flatMap((b: any) => [b.id, b.name].filter(Boolean))
                  );
                  const active = sessionStorage.getItem("activeBranchId");
                  if (active === `ZONE:${zoneId}` || (active && removedBranchKeys.has(active))) {
                    sessionStorage.removeItem("activeBranchId");
                  }
                  const updatedZones = (org.zones || []).filter((z: any) => z.id !== zoneId);
                  await updateOrg({ ...org, zones: updatedZones });
                  setStatusMsg({ type: "success", text: `Zone "${zoneName}" removed` });
                  setTimeout(() => setStatusMsg(null), 3000);
                };

                const handleAddBranchToZone = (zoneIndex: number) => {
                  const zone = org.zones[zoneIndex];
                  const branchName = (branchInputByZone[zone.id] || "").trim();
                  if (!branchName) return;

                  const newBranch = {
                    id: crypto.randomUUID(),
                    name: branchName,
                    churches: ["I", "K", "LJ", "UJ"],
                  };

                  const updatedZones = [...org.zones];
                  updatedZones[zoneIndex] = {
                    ...zone,
                    branches: [...(zone.branches || []), newBranch],
                  };

                  updateOrg({ ...org, zones: updatedZones });
                  setBranchInputByZone((prev) => ({ ...prev, [zone.id]: "" }));
                  setStatusMsg({ type: "success", text: `Branch "${branchName}" added to ${zone.name}` });
                  setTimeout(() => setStatusMsg(null), 3000);
                };

                const handleRemoveBranch = async (zoneIndex: number, branchIndex: number, branchName: string) => {
                  if (!window.confirm(`Remove branch "${branchName}"?`)) return;
                  const updatedZones = [...org.zones];
                  const currentBranches = updatedZones[zoneIndex].branches || [];
                  const targetBranch = currentBranches[branchIndex];
                  const active = sessionStorage.getItem("activeBranchId");
                  if (active && (active === targetBranch?.id || active === branchName)) {
                    sessionStorage.removeItem("activeBranchId");
                  }
                  updatedZones[zoneIndex] = {
                    ...updatedZones[zoneIndex],
                    branches: currentBranches.filter((_: any, idx: number) => idx !== branchIndex),
                  };
                  await updateOrg({ ...org, zones: updatedZones });
                };

                const handleRenameZone = async (zoneIndex: number, zone: any) => {
                  const newName = editingZoneName.trim();
                  const oldName = zone.name;
                  if (!newName || newName === oldName) {
                    setEditingZoneId(null);
                    return;
                  }
                  const updatedZones = [...org.zones];
                  updatedZones[zoneIndex] = { ...updatedZones[zoneIndex], name: newName };
                  const updatedSettings = {
                    ...localSettings,
                    organization: { ...org, zones: updatedZones },
                  };
                  setLocalSettings(updatedSettings);
                  setEditingZoneId(null);
                  try {
                    await renameZoneCascade(zone.id || `zone-${zoneIndex}`, oldName, newName, updatedSettings, currentUser.name);
                    setStatusMsg({ type: "success", text: `Zone "${oldName}" renamed to "${newName}" across the app.` });
                    setTimeout(() => setStatusMsg(null), 3500);
                    onUpdate();
                  } catch (err) {
                    console.error("Error cascading zone rename:", err);
                    setStatusMsg({ type: "error", text: "Failed to rename zone across records." });
                    setTimeout(() => setStatusMsg(null), 3500);
                  }
                };

                const handleToggleBranchChurch = async (zoneIndex: number, branchIndex: number, churchCode: string) => {
                  const updatedZones = [...org.zones];
                  const branch = updatedZones[zoneIndex].branches[branchIndex];
                  const currentChurches: string[] = branch.churches && branch.churches.length > 0
                    ? [...branch.churches]
                    : [...(localSettings.churches || ["I", "K", "LJ", "UJ"])];
                  const exists = currentChurches.includes(churchCode);
                  const nextChurches = exists
                    ? currentChurches.length > 1
                      ? currentChurches.filter((c) => c !== churchCode)
                      : currentChurches
                    : [...currentChurches, churchCode];
                  updatedZones[zoneIndex] = {
                    ...updatedZones[zoneIndex],
                    branches: updatedZones[zoneIndex].branches.map((b: any, idx: number) =>
                      idx === branchIndex ? { ...b, churches: nextChurches } : b
                    ),
                  };
                  await updateOrg({ ...org, zones: updatedZones });
                };

                const handleRenameBranch = async (zoneIndex: number, branchIndex: number, branch: any) => {
                  const newName = editingBranchName.trim();
                  const oldName = (branch.name || "").trim();
                  if (!newName || newName === oldName) {
                    setEditingBranchId(null);
                    return;
                  }

                  const branchId = branch.id || `branch-${zoneIndex}-${branchIndex}`;
                  // Strictly immutable update so React & Firestore detect the change cleanly
                  const updatedZones = (org.zones || []).map((z: any, zi: number) =>
                    zi === zoneIndex
                      ? {
                          ...z,
                          branches: (z.branches || []).map((b: any, bi: number) =>
                            bi === branchIndex ? { ...b, id: newName, name: newName } : b,
                          ),
                        }
                      : z,
                  );
                  const updatedOrg = { ...org, zones: updatedZones };
                  const updatedSettings: AppSettings = {
                    ...localSettings,
                    organization: updatedOrg,
                  };

                  setLocalSettings(updatedSettings);
                  setEditingBranchId(null);

                  try {
                    await renameBranchCascade(branchId, oldName, newName, updatedSettings, currentUser.name);
                    setStatusMsg({
                      type: "success",
                      text: `Branch "${oldName}" renamed to "${newName}" and updated across all records.`,
                    });
                    setTimeout(() => setStatusMsg(null), 4000);
                    onUpdate();
                  } catch (err) {
                    console.error("Error cascading branch rename:", err);
                    setStatusMsg({
                      type: "error",
                      text: "Failed to update branch name across application.",
                    });
                    setTimeout(() => setStatusMsg(null), 4000);
                  }
                };

                return (
                  <div className="space-y-6">
                    {/* TOP SUMMARY & ACTION BAR */}
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                      <div>
                        <h3 className="font-extrabold text-xl text-slate-800 flex items-center gap-2">
                          <Layers size={22} className="text-indigo-600" /> Organization Structure
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Directorates, zones, branches, and church units with live propagation.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setIsAddingZone(true)}
                          className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl transition-all shadow-md shadow-indigo-100 flex items-center gap-2"
                        >
                          <Plus size={16} /> Add Zone
                        </button>
                        <button
                          onClick={saveConfig}
                          className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition-all flex items-center gap-2"
                        >
                          <Save size={16} /> Save All
                        </button>
                      </div>
                    </div>

                    {/* KPI CARDS BAR */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      {/* Directorate Card */}
                      <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-1">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                          <Building2 size={13} className="text-indigo-500" /> Directorate Name
                        </span>
                        <input
                          type="text"
                          value={org.directorate || ""}
                          onChange={(e) => updateOrg({ ...org, directorate: e.target.value })}
                          className="w-full font-bold text-sm text-slate-800 bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                          placeholder="Directorate Title"
                        />
                      </div>

                      {/* Total Zones */}
                      <div className="bg-indigo-50/50 border border-indigo-100 rounded-2xl p-4 flex items-center justify-between">
                        <div>
                          <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-500">
                            Total Zones
                          </span>
                          <h4 className="text-2xl font-black text-indigo-900 mt-1">
                            {org.zones?.length || 0}
                          </h4>
                        </div>
                        <span className="p-3 bg-indigo-100 text-indigo-600 rounded-2xl">
                          <MapPin size={20} />
                        </span>
                      </div>

                      {/* Total Branches */}
                      <div className="bg-teal-50/50 border border-teal-100 rounded-2xl p-4 flex items-center justify-between">
                        <div>
                          <span className="text-[11px] font-bold uppercase tracking-wider text-teal-600">
                            Active Branches
                          </span>
                          <h4 className="text-2xl font-black text-teal-900 mt-1">
                            {totalBranches}
                          </h4>
                        </div>
                        <span className="p-3 bg-teal-100 text-teal-600 rounded-2xl">
                          <Building2 size={20} />
                        </span>
                      </div>
                    </div>

                    {/* ADD ZONE MODAL / INLINE CARD */}
                    {isAddingZone && (
                      <div className="p-4 bg-indigo-50/70 border-2 border-indigo-200 rounded-2xl space-y-3 animate-in fade-in zoom-in-95">
                        <div className="flex items-center justify-between">
                          <h4 className="font-bold text-indigo-900 text-sm flex items-center gap-2">
                            <Plus size={16} /> Create New Zone
                          </h4>
                          <button
                            onClick={() => setIsAddingZone(false)}
                            className="text-slate-400 hover:text-slate-600 p-1"
                          >
                            &times;
                          </button>
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={newZoneName}
                            onChange={(e) => setNewZoneName(e.target.value)}
                            onKeyDown={(e) => e.key === "Enter" && handleCreateZone()}
                            placeholder="Enter Zone Name (e.g. Northern Zone, Tema Zone)"
                            className="flex-1 px-3.5 py-2.5 bg-white border border-indigo-200 rounded-xl text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            autoFocus
                          />
                          <button
                            onClick={handleCreateZone}
                            disabled={!newZoneName.trim()}
                            className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-md transition-all"
                          >
                            Create Zone
                          </button>
                          <button
                            onClick={() => setIsAddingZone(false)}
                            className="px-4 py-2.5 bg-white hover:bg-slate-100 text-slate-600 font-bold text-xs rounded-xl border border-slate-200 transition-all"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {/* ZONES LIST */}
                    <div className="space-y-4">
                      {(org.zones || []).map((zone: any, zIndex: number) => {
                        const branches = zone.branches || [];
                        const currentInput = branchInputByZone[zone.id] || "";

                        return (
                          <div
                            key={zone.id || zIndex}
                            className="bg-white border border-slate-200/90 rounded-3xl p-5 shadow-sm space-y-4 hover:border-indigo-200 transition-all"
                          >
                            {/* ZONE HEADER */}
                            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-slate-100">
                              <div className="flex items-center gap-3 flex-1 min-w-0">
                                <span className="p-2.5 bg-indigo-50 text-indigo-600 rounded-2xl shrink-0">
                                  <MapPin size={20} />
                                </span>
                                <div className="flex-1 min-w-0">
                                  {editingZoneId === (zone.id || `zone-${zIndex}`) ? (
                                    <div className="flex items-center gap-1.5 w-full max-w-sm">
                                      <input
                                        type="text"
                                        value={editingZoneName}
                                        onChange={(e) => setEditingZoneName(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter") {
                                            handleRenameZone(zIndex, zone);
                                          } else if (e.key === "Escape") {
                                            setEditingZoneId(null);
                                          }
                                        }}
                                        autoFocus
                                        className="font-extrabold text-sm sm:text-base text-slate-800 bg-white px-2.5 py-1 rounded-lg border-2 border-indigo-500 focus:outline-none w-full shadow-sm"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => handleRenameZone(zIndex, zone)}
                                        className="p-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg transition-colors shrink-0"
                                        title="Save Zone Name"
                                      >
                                        <Check size={15} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingZoneId(null)}
                                        className="p-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg transition-colors shrink-0"
                                        title="Cancel"
                                      >
                                        <X size={15} />
                                      </button>
                                    </div>
                                  ) : (
                                    <div
                                      onClick={() => {
                                        setEditingZoneId(zone.id || `zone-${zIndex}`);
                                        setEditingZoneName(zone.name);
                                      }}
                                      className="flex items-center gap-2 group cursor-pointer"
                                      title="Click to rename zone"
                                    >
                                      <span className="font-extrabold text-base text-slate-800 group-hover:text-indigo-600 transition-colors break-words whitespace-normal leading-snug">
                                        {zone.name}
                                      </span>
                                      <Edit2 size={13} className="text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                                    </div>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-2 self-end sm:self-auto">
                                <span className="px-3 py-1 bg-slate-100 text-slate-600 rounded-xl text-xs font-bold">
                                  {branches.length} {branches.length === 1 ? "Branch" : "Branches"}
                                </span>
                                <button
                                  onClick={() => handleRemoveZone(zone.id, zone.name)}
                                  className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-colors"
                                  title="Delete Zone"
                                >
                                  <Trash2 size={16} />
                                </button>
                              </div>
                            </div>

                            {/* BRANCHES CONTAINER */}
                            <div className="space-y-3 pl-2 sm:pl-4">
                              <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase tracking-wider">
                                <span>Branches in this Zone</span>
                              </div>

                              {/* BRANCH CARDS GRID */}
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                {branches.map((branch: any, bIndex: number) => (
                                  <div
                                    key={branch.id || bIndex}
                                    className="bg-slate-50/80 border border-slate-200/80 rounded-2xl p-3.5 space-y-2.5 hover:shadow-sm hover:bg-white transition-all group"
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="flex items-start gap-2 flex-1 min-w-0">
                                        <Building2 size={16} className="text-slate-400 shrink-0 mt-0.5" />
                                        {editingBranchId === (branch.id || `branch-${zIndex}-${bIndex}`) ? (
                                          <div className="flex items-center gap-1 w-full">
                                            <input
                                              type="text"
                                              value={editingBranchName}
                                              onChange={(e) => setEditingBranchName(e.target.value)}
                                              onKeyDown={(e) => {
                                                if (e.key === "Enter") {
                                                  handleRenameBranch(zIndex, bIndex, branch);
                                                } else if (e.key === "Escape") {
                                                  setEditingBranchId(null);
                                                }
                                              }}
                                              autoFocus
                                              className="text-xs font-bold text-slate-800 bg-white px-2 py-1 rounded border-2 border-indigo-500 focus:outline-none w-full shadow-sm"
                                            />
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                handleRenameBranch(zIndex, bIndex, branch);
                                              }}
                                              className="p-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded transition-colors shrink-0"
                                              title="Save Branch Name"
                                            >
                                              <Check size={13} />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                setEditingBranchId(null);
                                              }}
                                              className="p-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded transition-colors shrink-0"
                                              title="Cancel"
                                            >
                                              <X size={13} />
                                            </button>
                                          </div>
                                        ) : (
                                          <div
                                            onClick={() => {
                                              setEditingBranchId(branch.id || `branch-${zIndex}-${bIndex}`);
                                              setEditingBranchName(branch.name);
                                            }}
                                            className="flex items-start gap-1.5 flex-1 min-w-0 group cursor-pointer"
                                            title="Click to rename branch"
                                          >
                                            <span className="text-xs font-bold text-slate-800 break-words whitespace-normal leading-snug group-hover:text-indigo-600 transition-colors">
                                              {branch.name}
                                            </span>
                                            <Edit2 size={12} className="text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 mt-0.5" />
                                          </div>
                                        )}
                                      </div>
                                      <button
                                        onClick={() => handleRemoveBranch(zIndex, bIndex, branch.name)}
                                        className="opacity-40 group-hover:opacity-100 text-slate-400 hover:text-red-600 p-1 hover:bg-red-50 rounded-lg transition-all shrink-0 mt-0.5"
                                        title="Remove Branch"
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                    </div>

                                    {/* Children Ministries Badges (toggleable per branch) */}
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      {(localSettings.churches || ["I", "K", "LJ", "UJ"]).map((c: string) => {
                                        const branchChurches: string[] = branch.churches && branch.churches.length > 0
                                          ? branch.churches
                                          : (localSettings.churches || ["I", "K", "LJ", "UJ"]);
                                        const active = branchChurches.includes(c);
                                        return (
                                          <button
                                            key={c}
                                            type="button"
                                            onClick={() => handleToggleBranchChurch(zIndex, bIndex, c)}
                                            title={active ? `Active in ${branch.name} (click to toggle)` : `Inactive in ${branch.name} (click to enable)`}
                                            className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold transition-all ${
                                              active
                                                ? "bg-indigo-100 text-indigo-700 border border-indigo-200"
                                                : "bg-slate-100 text-slate-400 border border-slate-200 line-through opacity-60 hover:opacity-100"
                                            }`}
                                          >
                                            {c}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                ))}
                              </div>

                              {/* INLINE ADD BRANCH ROW */}
                              <div className="flex items-center gap-2 pt-2">
                                <input
                                  type="text"
                                  value={currentInput}
                                  onChange={(e) =>
                                    setBranchInputByZone((prev) => ({
                                      ...prev,
                                      [zone.id]: e.target.value,
                                    }))
                                  }
                                  onKeyDown={(e) => e.key === "Enter" && handleAddBranchToZone(zIndex)}
                                  placeholder={`+ Add branch to ${zone.name}...`}
                                  className="flex-1 max-w-md px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-indigo-400 focus:outline-none"
                                />
                                <button
                                  onClick={() => handleAddBranchToZone(zIndex)}
                                  disabled={!currentInput.trim()}
                                  className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-40 text-indigo-700 font-bold text-xs rounded-xl transition-colors flex items-center gap-1.5"
                                >
                                  <Plus size={14} /> Add
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}

                      {(!org.zones || org.zones.length === 0) && (
                        <div className="p-12 border-2 border-dashed border-slate-200 rounded-3xl text-center space-y-3 bg-slate-50/50">
                          <span className="p-4 bg-indigo-50 text-indigo-600 rounded-3xl inline-block">
                            <Layers size={32} />
                          </span>
                          <h4 className="font-bold text-slate-700 text-base">No Zones Configured</h4>
                          <p className="text-xs text-slate-400 max-w-sm mx-auto">
                            Zones group your campus branches together under the central directorate.
                          </p>
                          <button
                            onClick={() => setIsAddingZone(true)}
                            className="mt-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-md transition-all inline-flex items-center gap-2"
                          >
                            <Plus size={16} /> Create First Zone
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* THEME TAB */}
          {activeTab === "THEME"&& (
            <div className="space-y-6">
              {/* BRAND IDENTITY AND GUIDED APP LOGO REPLACER */}
              {(() => {
                const handleReplaceAppLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (file.size > 4 * 1024 * 1024) {
                    setLogoUploadFeedback("File is larger than 4 MB. Please pick a smaller PNG, SVG, or WebP logo.");
                    return;
                  }
                  const reader = new FileReader();
                  reader.onload = (evt) => {
                    const raw = evt.target?.result as string;
                    if (!raw) return;
                    const img = new Image();
                    img.onload = () => {
                      const nw = img.naturalWidth || 512;
                      const nh = img.naturalHeight || 512;
                      const minSide = Math.min(nw, nh);
                      const ratio = nw / Math.max(1, nh);
                      const notes: string[] = [`Detected ${nw} × ${nh} px.`];
                      if (minSide < 192) {
                        notes.push("Tip: Use at least 192 × 192 px (512 × 512 px ideal) for sharpest icons.");
                      }
                      if (ratio > 1.35 || ratio < 0.74) {
                        notes.push("Auto-centered cleanly inside a 512 × 512 square frame.");
                      }

                      // Optimize to crisp 512x512 square PNG with transparent background
                      const target = 512;
                      const canvas = document.createElement("canvas");
                      canvas.width = target;
                      canvas.height = target;
                      const ctx = canvas.getContext("2d");
                      if (!ctx) return;
                      ctx.clearRect(0, 0, target, target);

                      if (logoFitMode === "FILL") {
                        const scale = Math.max(target / nw, target / nh);
                        const dw = nw * scale;
                        const dh = nh * scale;
                        ctx.drawImage(img, (target - dw) / 2, (target - dh) / 2, dw, dh);
                      } else {
                        const pad = 24;
                        const avail = target - pad * 2;
                        const scale = Math.min(avail / nw, avail / nh);
                        const dw = nw * scale;
                        const dh = nh * scale;
                        ctx.drawImage(img, (target - dw) / 2, (target - dh) / 2, dw, dh);
                      }

                      const finalDataUrl = canvas.toDataURL("image/png");
                      try {
                        localStorage.setItem("cm_app_custom_logo", finalDataUrl);
                        window.dispatchEvent(new Event("appLogoUpdated"));
                      } catch {}
                      applyComponentSetting({ customAppLogoUrl: finalDataUrl });
                      setLogoUploadFeedback(`App logo updated (${notes.join(" ")})`);
                    };
                    img.src = raw;
                  };
                  reader.readAsDataURL(file);
                  e.target.value = "";
                };

                const handleSetPresetLogo = (url: string | undefined, msg: string) => {
                  try {
                    if (url) {
                      localStorage.setItem("cm_app_custom_logo", url);
                    } else {
                      localStorage.removeItem("cm_app_custom_logo");
                    }
                    window.dispatchEvent(new Event("appLogoUpdated"));
                  } catch {}
                  applyComponentSetting({ customAppLogoUrl: url || "" });
                  setLogoUploadFeedback(msg);
                };

                return (
                  <div className="p-5 rounded-3xl bg-slate-50/80 border border-slate-200/80 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h3 className="font-extrabold text-base text-slate-900 flex items-center gap-2">
                          <Upload size={18} className="text-indigo-600" />
                          Brand Identity and App Logo
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Replace the application logo across Login, Sidebar, Mobile Header, and Direct Links.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => appLogoInputRef.current?.click()}
                          className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs"
                        >
                          <Upload size={13} />
                          <span>Upload Logo</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleSetPresetLogo("/love-economy-logo.png", "Applied Love Economy Church logo.")
                          }
                          className="px-3 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold"
                        >
                          Love Economy
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleSetPresetLogo(undefined, "Restored default minimalist CMD emblem.")
                          }
                          className="px-3 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 text-xs font-bold"
                        >
                          Reset Default
                        </button>
                        <input
                          ref={appLogoInputRef}
                          type="file"
                          accept="image/png,image/svg+xml,image/webp,image/jpeg"
                          onChange={handleReplaceAppLogo}
                          className="hidden"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                      {/* Multi-Size Live Preview */}
                      <div className="md:col-span-5 flex items-center justify-around gap-3 p-4 rounded-2xl bg-white border border-slate-200">
                        <div className="text-center space-y-1">
                          <div className="mx-auto flex justify-center">
                            <AppLogoSlot size={60} logoUrl={localSettings.customAppLogoUrl || undefined} />
                          </div>
                          <div className="text-[10px] font-bold text-slate-500">Login (64px)</div>
                        </div>
                        <div className="text-center space-y-1">
                          <div className="mx-auto flex justify-center">
                            <AppLogoSlot size={40} logoUrl={localSettings.customAppLogoUrl || undefined} />
                          </div>
                          <div className="text-[10px] font-bold text-slate-500">Sidebar (40px)</div>
                        </div>
                        <div className="text-center space-y-1">
                          <div className="mx-auto flex justify-center">
                            <AppLogoSlot size={24} logoUrl={localSettings.customAppLogoUrl || undefined} />
                          </div>
                          <div className="text-[10px] font-bold text-slate-500">Compact (24px)</div>
                        </div>
                      </div>

                      {/* Guided Size & Fit Instructions */}
                      <div className="md:col-span-7 p-4 rounded-2xl bg-indigo-50/60 border border-indigo-200/70 space-y-2.5 text-xs">
                        <div className="font-extrabold text-indigo-950">
                          Recommended Logo Sizing Guide
                        </div>
                        <ul className="space-y-1 text-indigo-900/90 text-[11px] leading-snug">
                          <li>• <strong>Ideal Dimensions:</strong> 512 × 512 px square (minimum 192 × 192 px).</li>
                          <li>• <strong>Format:</strong> Transparent PNG, SVG, or WebP (under 500 KB).</li>
                          <li>• <strong>Auto-Optimization:</strong> Uploaded logos are automatically resized to 512 × 512 px for crisp display on Retina screens.</li>
                        </ul>
                        <div className="flex items-center gap-2 pt-1">
                          <span className="text-[11px] font-bold text-indigo-900">Framing:</span>
                          <button
                            type="button"
                            onClick={() => setLogoFitMode("FIT")}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                              logoFitMode === "FIT"
                                ? "bg-indigo-600 text-white border-indigo-600"
                                : "bg-white text-indigo-800 border-indigo-200"
                            }`}
                          >
                            Fit Full Logo
                          </button>
                          <button
                            type="button"
                            onClick={() => setLogoFitMode("FILL")}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                              logoFitMode === "FILL"
                                ? "bg-indigo-600 text-white border-indigo-600"
                                : "bg-white text-indigo-800 border-indigo-200"
                            }`}
                          >
                            Fill Square
                          </button>
                        </div>
                        {logoUploadFeedback && (
                          <div className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 rounded-xl">
                            {logoUploadFeedback}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="flex justify-between items-center">
                <h3 className="font-bold text-lg text-slate-800 flex items-center gap-2">
                  <Palette size={20} className="text-indigo-600" /> Theme Colors
                </h3>
              </div>
              <div className="p-4 bg-indigo-50 border border-indigo-100 rounded-xl text-indigo-800 text-sm">
                <p>Select an accent color for the selected church.</p>
              </div>
              {isAdmin && (
                <div className="flex flex-col gap-2">
                  <label className="text-sm font-bold text-slate-700">
                    Select Church / Branch
                  </label>
                  <select
                    value={selectedConfigChurch}
                    onChange={(e) => setSelectedConfigChurch(e.target.value)}
                    className="p-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 font-medium"
                  >
                    {(localSettings.churches || ["UJ", "LJ", "K", "I", "N"]).map((church) => (
                      <option key={church} value={church}>
                        {church}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                {Object.entries(themeColorPalettes).map(
                  ([colorName, palette]) => {
                    const currentThemeColors = localSettings.themeColors || {};
                    const isSelected =
                      (currentThemeColors[selectedConfigChurch] || "indigo") ===
                      colorName;
                    return (
                      <button
                        key={colorName}
                        onClick={() => {
                          const newThemeColors = {
                            ...currentThemeColors,
                            [selectedConfigChurch]: colorName,
                          };
                          setLocalSettings({
                            ...localSettings,
                            themeColors: newThemeColors,
                          });
                        }}
                        className={`flex flex-col items-center justify-center p-4 rounded-2xl border-2 transition-all ${isSelected ? "border-indigo-600 bg-indigo-50 shadow-md scale-105" : "border-slate-100 hover:border-slate-300 bg-white hover:bg-slate-50"}`}
                      >
                        <div
                          className="w-10 h-10 rounded-full mb-3 shadow-sm"
                          style={{ backgroundColor: palette["500"] }}
                        />
                        <span className="text-sm font-bold text-slate-700 capitalize">
                          {colorName}
                        </span>
                      </button>
                    );
                  },
                )}
              </div>

              {/* CHRISTIAN FESTIVE SEASONS MANAGER */}
              {(() => {
                const effFestive = getEffectiveFestiveConfig(localSettings.festiveTheme);
                const livePreviewTheme = resolveActiveFestiveTheme(effFestive);
                const monthNames = [
                  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
                  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
                ];

                const saveFestive = (next: FestiveSeasonConfig) => {
                  applyComponentSetting({ festiveTheme: next });
                  applyFestiveCssVariables(resolveActiveFestiveTheme(next));
                };

                const seasonKeys: Array<Exclude<FestiveSeasonId, "NONE">> = [
                  "CHRISTMAS",
                  "NEW_YEAR",
                  "EASTER",
                  "PENTECOST",
                  "HARVEST",
                ];

                return (
                  <div className="pt-6 border-t border-slate-200/80 space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h4 className="font-extrabold text-base text-slate-900">
                          Christian Festive Seasons
                        </h4>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Automatically style Login, headers, and seasonal accents for Christmas, New Year, Easter, Pentecost, and Harvest.
                        </p>
                      </div>
                      <div className="flex items-center gap-2 self-start sm:self-center">
                        <span
                          className={`px-3 py-1 rounded-full text-[11px] font-extrabold border ${livePreviewTheme.pillClass}`}
                        >
                          Active Now: {livePreviewTheme.name}
                        </span>
                      </div>
                    </div>

                    {/* Master Controls */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <label className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={effFestive.enabled}
                          onChange={(e) =>
                            saveFestive({ ...effFestive, enabled: e.target.checked })
                          }
                          className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500"
                        />
                        <div className="text-xs">
                          <div className="font-bold text-slate-900">Enable Festive Themes</div>
                          <div className="text-slate-500">Applies across Login and app surfaces.</div>
                        </div>
                      </label>

                      <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                        <label className="block text-[11px] font-bold text-slate-600">
                          Activation Mode
                        </label>
                        <div className="inline-flex bg-white border border-slate-200 p-0.5 rounded-xl w-full">
                          <button
                            type="button"
                            onClick={() => saveFestive({ ...effFestive, mode: "AUTO" })}
                            className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${
                              effFestive.mode === "AUTO"
                                ? "bg-indigo-600 text-white shadow-xs"
                                : "text-slate-600 hover:text-slate-900"
                            }`}
                          >
                            Auto by Date
                          </button>
                          <button
                            type="button"
                            onClick={() => saveFestive({ ...effFestive, mode: "MANUAL" })}
                            className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${
                              effFestive.mode === "MANUAL"
                                ? "bg-indigo-600 text-white shadow-xs"
                                : "text-slate-600 hover:text-slate-900"
                            }`}
                          >
                            Manual Select
                          </button>
                        </div>
                      </div>

                      <label className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={effFestive.showSubtleParticles}
                          onChange={(e) =>
                            saveFestive({ ...effFestive, showSubtleParticles: e.target.checked })
                          }
                          className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500"
                        />
                        <div className="text-xs">
                          <div className="font-bold text-slate-900">Subtle Ambient Motion</div>
                          <div className="text-slate-500">Gentle snowfall or warm light particles.</div>
                        </div>
                      </label>
                    </div>

                    {/* Manual Season Override Picker */}
                    {effFestive.enabled && effFestive.mode === "MANUAL" && (
                      <div className="p-4 rounded-2xl bg-indigo-50/50 border border-indigo-200/80 space-y-2.5">
                        <div className="text-xs font-extrabold text-indigo-950">
                          Choose Active Season Manually
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {(["NONE", ...seasonKeys] as FestiveSeasonId[]).map((sid) => {
                            const meta = FESTIVE_THEME_META[sid];
                            const isSel = effFestive.manualSeason === sid;
                            return (
                              <button
                                key={sid}
                                type="button"
                                onClick={() => saveFestive({ ...effFestive, manualSeason: sid })}
                                className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 ${
                                  isSel
                                    ? "bg-slate-900 text-white border-slate-900 shadow-sm"
                                    : "bg-white text-slate-700 border-slate-200 hover:border-indigo-300"
                                }`}
                              >
                                <span
                                  className="w-2.5 h-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: meta.primaryHex }}
                                />
                                <span>{meta.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Editable Calendar Schedules & Greetings */}
                    <div className="space-y-2.5">
                      <div className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                        Annual Christian Season Schedules and Greetings
                      </div>
                      <div className="space-y-2.5">
                        {seasonKeys.map((sid) => {
                          const meta = FESTIVE_THEME_META[sid];
                          const sched = effFestive.schedules[sid];
                          const updateSched = (patch: Partial<typeof sched>) => {
                            saveFestive({
                              ...effFestive,
                              schedules: {
                                ...effFestive.schedules,
                                [sid]: { ...sched, ...patch },
                              },
                            });
                          };

                          return (
                            <div
                              key={sid}
                              className={`p-3.5 rounded-2xl border transition-all grid grid-cols-1 lg:grid-cols-12 gap-3 items-center ${
                                sched.enabled
                                  ? "bg-white border-slate-200/90"
                                  : "bg-slate-50/70 border-slate-200/60 opacity-65"
                              }`}
                            >
                              <div className="lg:col-span-3 flex items-center gap-2.5 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={sched.enabled}
                                  onChange={(e) => updateSched({ enabled: e.target.checked })}
                                  className="rounded text-indigo-600 focus:ring-indigo-500 shrink-0"
                                />
                                <span
                                  className="w-3 h-3 rounded-full shrink-0"
                                  style={{ backgroundColor: meta.primaryHex }}
                                />
                                <div className="min-w-0">
                                  <div className="text-xs font-extrabold text-slate-900 truncate">
                                    {meta.name}
                                  </div>
                                  <div className="text-[10px] text-slate-500 truncate">
                                    {monthNames[sched.startMonth - 1]} {sched.startDay} – {monthNames[sched.endMonth - 1]} {sched.endDay}
                                  </div>
                                </div>
                              </div>

                              <div className="lg:col-span-5 flex flex-wrap items-center gap-1.5 text-xs">
                                <span className="text-[11px] font-bold text-slate-500">From:</span>
                                <select
                                  value={sched.startMonth}
                                  onChange={(e) => updateSched({ startMonth: Number(e.target.value) })}
                                  className="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800"
                                >
                                  {monthNames.map((mn, idx) => (
                                    <option key={mn} value={idx + 1}>{mn}</option>
                                  ))}
                                </select>
                                <SmoothNumberInput
                                  min={1}
                                  max={31}
                                  fallback={1}
                                  value={sched.startDay}
                                  onChange={(val) => updateSched({ startDay: val })}
                                  className="w-12 px-1.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-center text-slate-800"
                                />
                                <span className="text-[11px] font-bold text-slate-500 ml-1">To:</span>
                                <select
                                  value={sched.endMonth}
                                  onChange={(e) => updateSched({ endMonth: Number(e.target.value) })}
                                  className="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800"
                                >
                                  {monthNames.map((mn, idx) => (
                                    <option key={mn} value={idx + 1}>{mn}</option>
                                  ))}
                                </select>
                                <SmoothNumberInput
                                  min={1}
                                  max={31}
                                  fallback={1}
                                  value={sched.endDay}
                                  onChange={(val) => updateSched({ endDay: val })}
                                  className="w-12 px-1.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-center text-slate-800"
                                />
                              </div>

                              <div className="lg:col-span-4">
                                <SmoothTextInput
                                  value={sched.customGreeting || ""}
                                  onChange={(val) => updateSched({ customGreeting: val })}
                                  placeholder={meta.defaultGreeting}
                                  className="w-full px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          
          {/* MAINTENANCE TAB */}
          {activeTab === "MAINTENANCE" && isAdmin && (
            <div className="space-y-6">
              <div className="flex justify-between items-center">
                <h3 className="font-bold text-lg text-slate-800 flex items-center gap-2">
                  <Wrench size={20} className="text-indigo-600" /> System Maintenance
                </h3>
              </div>

              <div className="bg-red-50 border border-red-200 rounded-2xl p-6">
                <h4 className="font-bold text-red-800 mb-2">Duplicate Attendance</h4>
                <p className="text-sm text-red-700 mb-4">
                  Scan and remove duplicate attendance records.
                </p>
                
                <button
                  onClick={scanForDuplicates}
                  className="px-4 py-2 bg-red-600 text-white rounded-xl text-sm font-bold hover:bg-red-700 transition-colors"
                >
                  Scan for Duplicates
                </button>
                
                {duplicateRecords.length > 0 && (
                  <div className="mt-6 space-y-4">
                    {duplicateRecords.map((group, i) => (
                      <div key={i} className="bg-white p-4 rounded-xl border border-red-100 shadow-sm">
                        <div className="font-bold text-slate-800 mb-3 border-b pb-2">
                          {group.churchId} Church - {group.date} ({group.records.length} records)
                        </div>
                        <div className="space-y-3">
                          {group.records.map((record, j) => (
                            <div key={j} className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 p-3 bg-slate-50 rounded-lg">
                              <div>
                                <div className="text-xs font-bold text-slate-500">Event: {record.eventName || "N/A"}</div>
                                <div className="text-xs text-slate-600">Present: {record.presentMemberIds?.length || 0}</div>
                              </div>
                              <button
                                onClick={() => deleteDuplicateRecord(record)}
                                className="px-3 py-1.5 bg-red-100 text-red-600 hover:bg-red-200 rounded-lg text-xs font-bold flex items-center justify-center gap-1 transition-colors"
                              >
                                <Trash2 size={14} /> Delete
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* PERMISSIONS TAB */}
          {activeTab === "PERMISSIONS" && (
            <div className="space-y-6">
              {/* HEADER */}
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-100 pb-5">
                <div>
                  <h3 className="font-extrabold text-xl text-slate-800 flex items-center gap-2">
                    <ShieldCheck size={22} className="text-indigo-600" /> Role Permissions
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Manage feature access for each role.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {isSavingPerms ? (
                    <span className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 text-amber-700 text-xs font-bold rounded-xl border border-amber-200 animate-pulse">
                      <RefreshCw size={13} className="animate-spin" /> Saving to database...
                    </span>
                  ) : permsSaveSuccess ? (
                    <span className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 text-emerald-700 text-xs font-bold rounded-xl border border-emerald-200">
                      <CheckCircle size={13} className="text-emerald-600" /> Saved in database
                    </span>
                  ) : null}

                  <button
                    onClick={() => savePermissionsToDb({}, "Permissions successfully saved to database")}
                    disabled={isSavingPerms}
                    className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-300 text-white font-bold text-xs rounded-xl transition-all shadow-md shadow-indigo-100 flex items-center gap-2"
                  >
                    <Save size={16} /> {isSavingPerms ? "Saving..." : "Save Permissions"}
                  </button>
                </div>
              </div>

              {/* VIEW MODE TOGGLE */}
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <div className="flex bg-slate-100 p-1 rounded-2xl">
                  <button
                    onClick={() => setPermTab("INDIVIDUAL")}
                    className={`px-4 py-2 font-bold text-xs rounded-xl transition-all flex items-center gap-2 ${
                      permTab === "INDIVIDUAL"
                        ? "bg-white text-indigo-700 shadow-sm"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <Users size={15} /> Role Feature Manager
                  </button>
                  <button
                    onClick={() => setPermTab("MATRIX")}
                    className={`px-4 py-2 font-bold text-xs rounded-xl transition-all flex items-center gap-2 ${
                      permTab === "MATRIX"
                        ? "bg-white text-indigo-700 shadow-sm"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <Layers size={15} /> Full Matrix Overview
                  </button>
                </div>

                {/* SEARCH BAR */}
                <div className="relative w-full sm:w-72">
                  <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={permSearchQuery}
                    onChange={(e) => setPermSearchQuery(e.target.value)}
                    placeholder="Search features or actions..."
                    className="w-full pl-9 pr-4 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-indigo-400 focus:outline-none"
                  />
                  {permSearchQuery && (
                    <button
                      onClick={() => setPermSearchQuery("")}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-600 font-bold"
                    >
                      &times;
                    </button>
                  )}
                </div>
              </div>

              {/* TAB 1: ROLE FEATURE MANAGER */}
              {permTab === "INDIVIDUAL" && (
                <div className="space-y-6">
                  {/* ROLE SELECTOR CAROUSEL / TABS */}
                  <SmoothHorizontalMenu
                    storageKey="settings_role_tabs"
                    activeId={selectedRoleForPerms}
                    className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none"
                  >
                    {ROLES_LIST.map((r) => {
                      const isSelected = selectedRoleForPerms === r.id;
                      const rolePerms = getRolePermissions(r.id);
                      const isFull = rolePerms.includes("ALL");

                      return (
                        <button
                          key={r.id}
                          data-menu-id={r.id}
                          onClick={() => setSelectedRoleForPerms(r.id)}
                          className={`px-4 py-3 rounded-2xl text-left border transition-all shrink-0 min-w-[140px] flex flex-col gap-1 ${
                            isSelected
                              ? "bg-indigo-600 text-white border-indigo-600 shadow-md shadow-indigo-100 scale-[1.02]"
                              : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:border-slate-300"
                          }`}
                        >
                          <span className={`text-xs font-extrabold ${isSelected ? "text-white" : "text-slate-800"}`}>
                            {r.label}
                          </span>
                          <span className={`text-[10px] font-semibold ${isSelected ? "text-indigo-100" : "text-slate-400"}`}>
                            {isFull ? "Full Access" : `${rolePerms.filter((p) => !p.includes(".")).length} Features`}
                          </span>
                        </button>
                      );
                    })}
                  </SmoothHorizontalMenu>

                  {/* ACTIVE ROLE BANNER & QUICK ACTIONS */}
                  {(() => {
                    const currentRoleMeta = ROLES_LIST.find((r) => r.id === selectedRoleForPerms) || ROLES_LIST[0];

                    return (
                      <div className="bg-slate-50 border border-slate-200/90 rounded-2xl p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-extrabold text-slate-800 text-sm">
                              Managing Access for: <span className="text-indigo-600">{currentRoleMeta.label}</span>
                            </span>
                            {isRoleFullAdmin(currentRoleMeta.id) && (
                              <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-purple-100 text-purple-700">
                                Full Administrator
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">{currentRoleMeta.desc}</p>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            onClick={() => grantAllForRole(currentRoleMeta.id)}
                            className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-xs rounded-xl border border-emerald-200 transition-colors flex items-center gap-1"
                          >
                            <Unlock size={13} /> Grant All
                          </button>
                          <button
                            onClick={() => revokeAllForRole(currentRoleMeta.id)}
                            className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 font-bold text-xs rounded-xl border border-red-200 transition-colors flex items-center gap-1"
                          >
                            <Lock size={13} /> Revoke All
                          </button>
                          <button
                            onClick={() => resetRoleToDefaults(currentRoleMeta.id)}
                            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-xs rounded-xl border border-slate-200 transition-colors flex items-center gap-1"
                          >
                            <RotateCcw size={13} /> Reset Defaults
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  {/* FEATURES & SUBFEATURES LIST */}
                  <div className="space-y-4">
                    {APP_FEATURES_REGISTRY.filter((f) => {
                      if (!permSearchQuery.trim()) return true;
                      const q = permSearchQuery.toLowerCase();
                      return (
                        f.name.toLowerCase().includes(q) ||
                        f.description.toLowerCase().includes(q) ||
                        f.subfeatures.some((sf) => sf.name.toLowerCase().includes(q) || sf.description.toLowerCase().includes(q))
                      );
                    }).map((feature) => {
                      const IconComponent = getFeatureIconComponent(feature.iconName);
                      const isExpanded = expandedFeatures.has(feature.id) || !!permSearchQuery.trim();
                      const featureActive = hasRoleFeature(selectedRoleForPerms, feature.id);

                      const enabledSubCount = feature.subfeatures.filter((sf) =>
                        hasRoleSubfeature(selectedRoleForPerms, feature.id, sf.id),
                      ).length;

                      const isFullFeature = enabledSubCount === feature.subfeatures.length;

                      const toggleExpand = () => {
                        setExpandedFeatures((prev) => {
                          const n = new Set(prev);
                          if (n.has(feature.id)) n.delete(feature.id);
                          else n.add(feature.id);
                          return n;
                        });
                      };

                      return (
                        <div
                          key={feature.id}
                          className={`bg-white border rounded-3xl transition-all shadow-sm ${
                            featureActive ? "border-indigo-200" : "border-slate-200 opacity-90"
                          }`}
                        >
                          {/* FEATURE CARD HEADER */}
                          <div className="p-5 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                            <div
                              onClick={toggleExpand}
                              className="flex items-center gap-3.5 flex-1 cursor-pointer select-none"
                            >
                              <span
                                className={`p-3 rounded-2xl transition-colors ${
                                  featureActive ? "bg-indigo-600 text-white shadow-md shadow-indigo-100" : "bg-slate-100 text-slate-400"
                                }`}
                              >
                                <IconComponent size={22} />
                              </span>
                              <div>
                                <div className="flex items-center gap-2.5">
                                  <h4 className="font-extrabold text-base text-slate-800">{feature.name}</h4>
                                  <span
                                    className={`px-2.5 py-0.5 rounded-lg text-[10px] font-extrabold ${
                                      isFullFeature
                                        ? "bg-emerald-100 text-emerald-700"
                                        : enabledSubCount > 0
                                        ? "bg-amber-100 text-amber-800"
                                        : "bg-slate-100 text-slate-500"
                                    }`}
                                  >
                                    {enabledSubCount} / {feature.subfeatures.length} enabled
                                  </span>
                                </div>
                                <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">{feature.description}</p>
                              </div>
                            </div>

                            {/* MASTER TOGGLE & EXPAND CHEVRON */}
                            <div className="flex items-center gap-4 self-end sm:self-auto">
                              <label className="flex items-center gap-2 cursor-pointer select-none text-xs font-bold text-slate-700">
                                <span>{featureActive ? "Enabled" : "Disabled"}</span>
                                <input
                                  type="checkbox"
                                  checked={featureActive}
                                  onChange={() => toggleFeatureForRole(selectedRoleForPerms, feature.id)}
                                  className="w-5 h-5 text-indigo-600 rounded-md focus:ring-indigo-500 cursor-pointer"
                                />
                              </label>

                              <button
                                onClick={toggleExpand}
                                className="p-2 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100 transition-colors"
                              >
                                {isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                              </button>
                            </div>
                          </div>

                          {/* SUBFEATURES EXPANDABLE SECTION */}
                          {isExpanded && (
                            <div className="px-5 pb-5 pt-2 border-t border-slate-100 bg-slate-50/50 rounded-b-3xl space-y-3">
                              <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400 mb-2">
                                Subfeatures and Detailed Actions
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                {feature.subfeatures
                                  .filter((sf) => {
                                    if (!permSearchQuery.trim()) return true;
                                    const q = permSearchQuery.toLowerCase();
                                    return sf.name.toLowerCase().includes(q) || sf.description.toLowerCase().includes(q);
                                  })
                                  .map((sf) => {
                                    const isSubActive = hasRoleSubfeature(selectedRoleForPerms, feature.id, sf.id);

                                    return (
                                      <label
                                        key={sf.id}
                                        className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-start justify-between gap-3 ${
                                          isSubActive
                                            ? "bg-white border-indigo-200/90 shadow-sm"
                                            : "bg-slate-100/60 border-slate-200/70 hover:bg-white"
                                        }`}
                                      >
                                        <div className="space-y-0.5 pr-2">
                                          <div className="font-bold text-xs text-slate-800 flex items-center gap-1.5">
                                            {sf.name}
                                          </div>
                                          <p className="text-[11px] text-slate-500 leading-relaxed">{sf.description}</p>
                                        </div>

                                        <input
                                          type="checkbox"
                                          checked={isSubActive}
                                          onChange={() =>
                                            toggleSubfeatureForRole(selectedRoleForPerms, feature.id, sf.id)
                                          }
                                          className="mt-0.5 w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500 cursor-pointer shrink-0"
                                        />
                                      </label>
                                    );
                                  })}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* TAB 2: FULL MATRIX OVERVIEW */}
              {permTab === "MATRIX" && (
                <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h4 className="font-extrabold text-sm text-slate-800">Role Permissions Comparison Matrix</h4>
                      <p className="text-xs text-slate-500">Cross-table view of all roles vs. application features.</p>
                    </div>
                  </div>

                  {/* DESKTOP TABLE VIEW */}
                  <div className="hidden md:block overflow-x-auto border border-slate-100 rounded-2xl">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-slate-50 text-slate-600 text-xs font-extrabold uppercase tracking-wide border-b border-slate-200">
                        <tr>
                          <th className="sticky left-0 bg-slate-50 z-20 px-4 py-3 min-w-[240px] border-r border-slate-200 shadow-sm">
                            Feature / Action
                          </th>
                          {ROLES_LIST.map((r) => (
                            <th key={r.id} className="px-3 py-3 text-center min-w-[120px]">
                              <div>{r.label}</div>
                              <button
                                onClick={() =>
                                  getRolePermissions(r.id).length > 0 ? revokeAllForRole(r.id) : grantAllForRole(r.id)
                                }
                                className="text-[9px] font-bold text-indigo-600 hover:text-indigo-800 lowercase tracking-normal"
                              >
                                {getRolePermissions(r.id).length > 0 ? "clear" : "all"}
                              </button>
                            </th>
                          ))}
                        </tr>
                      </thead>

                      <tbody className="divide-y divide-slate-100 text-xs">
                        {APP_FEATURES_REGISTRY.filter((f) => {
                          if (!permSearchQuery.trim()) return true;
                          const q = permSearchQuery.toLowerCase();
                          return (
                            f.name.toLowerCase().includes(q) ||
                            f.subfeatures.some((sf) => sf.name.toLowerCase().includes(q))
                          );
                        }).map((feature) => (
                          <React.Fragment key={feature.id}>
                            {/* TOP-LEVEL FEATURE ROW */}
                            <tr className="bg-indigo-50/40 font-extrabold text-slate-800 hover:bg-indigo-50/70">
                              <td className="sticky left-0 bg-indigo-50/95 z-10 px-4 py-3 min-w-[240px] border-r border-slate-200 shadow-sm flex items-center gap-2">
                                <span className="p-1.5 bg-indigo-100 text-indigo-700 rounded-lg shrink-0">
                                  {React.createElement(getFeatureIconComponent(feature.iconName), { size: 14 })}
                                </span>
                                <span className="break-words whitespace-normal leading-snug">{feature.name}</span>
                              </td>
                              {ROLES_LIST.map((r) => {
                                const active = hasRoleFeature(r.id, feature.id);

                                return (
                                  <td key={r.id} className="px-3 py-3 text-center">
                                    <input
                                      type="checkbox"
                                      checked={active}
                                      onChange={() => toggleFeatureForRole(r.id, feature.id)}
                                      className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500 cursor-pointer"
                                    />
                                  </td>
                                );
                              })}
                            </tr>

                            {/* SUBFEATURE ROWS */}
                            {feature.subfeatures
                              .filter((sf) => {
                                if (!permSearchQuery.trim()) return true;
                                const q = permSearchQuery.toLowerCase();
                                return sf.name.toLowerCase().includes(q) || feature.name.toLowerCase().includes(q);
                              })
                              .map((sf) => (
                                <tr key={sf.id} className="hover:bg-slate-50 transition-colors">
                                  <td className="sticky left-0 bg-white z-10 px-4 py-2.5 pl-9 min-w-[240px] border-r border-slate-200 shadow-sm text-slate-600 font-medium break-words whitespace-normal leading-snug">
                                    <span className="text-slate-400 mr-1.5">&bull;</span>
                                    {sf.name}
                                  </td>
                                  {ROLES_LIST.map((r) => {
                                    const active = hasRoleSubfeature(r.id, feature.id, sf.id);

                                    return (
                                      <td key={r.id} className="px-3 py-2.5 text-center">
                                        <input
                                          type="checkbox"
                                          checked={active}
                                          onChange={() => toggleSubfeatureForRole(r.id, feature.id, sf.id)}
                                          className="w-3.5 h-3.5 text-indigo-600 rounded focus:ring-indigo-500 cursor-pointer"
                                        />
                                      </td>
                                    );
                                  })}
                                </tr>
                              ))}
                          </React.Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* MOBILE CARD VIEW */}
                  <div className="block md:hidden space-y-4">
                    {APP_FEATURES_REGISTRY.filter((f) => {
                      if (!permSearchQuery.trim()) return true;
                      const q = permSearchQuery.toLowerCase();
                      return (
                        f.name.toLowerCase().includes(q) ||
                        f.subfeatures.some((sf) => sf.name.toLowerCase().includes(q))
                      );
                    }).map((feature) => (
                      <div key={feature.id} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
                        <div className="flex items-center gap-2 mb-3">
                          <span className="p-1.5 bg-indigo-100 text-indigo-700 rounded-lg">
                            {React.createElement(getFeatureIconComponent(feature.iconName), { size: 16 })}
                          </span>
                          <h5 className="font-extrabold text-sm text-slate-800">{feature.name}</h5>
                        </div>
                        <div className="flex flex-wrap gap-2 mb-4">
                          {ROLES_LIST.map((r) => {
                            const active = hasRoleFeature(r.id, feature.id);
                            return (
                              <button
                                key={r.id}
                                onClick={() => toggleFeatureForRole(r.id, feature.id)}
                                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors border ${
                                  active
                                    ? "bg-indigo-600 text-white border-indigo-600"
                                    : "bg-slate-50 text-slate-500 border-slate-200"
                                }`}
                              >
                                {r.label}
                              </button>
                            );
                          })}
                        </div>

                        {feature.subfeatures.filter((sf) => {
                          if (!permSearchQuery.trim()) return true;
                          const q = permSearchQuery.toLowerCase();
                          return sf.name.toLowerCase().includes(q) || feature.name.toLowerCase().includes(q);
                        }).length > 0 && (
                          <div className="space-y-4 pt-4 border-t border-slate-100">
                            {feature.subfeatures
                              .filter((sf) => {
                                if (!permSearchQuery.trim()) return true;
                                const q = permSearchQuery.toLowerCase();
                                return sf.name.toLowerCase().includes(q) || feature.name.toLowerCase().includes(q);
                              })
                              .map((sf) => (
                                <div key={sf.id} className="space-y-2">
                                  <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                                    <span className="text-slate-400">&bull;</span> {sf.name}
                                  </div>
                                  <div className="flex flex-wrap gap-2 pl-2">
                                    {ROLES_LIST.map((r) => {
                                      const active = hasRoleSubfeature(r.id, feature.id, sf.id);
                                      return (
                                        <button
                                          key={r.id}
                                          onClick={() => toggleSubfeatureForRole(r.id, feature.id, sf.id)}
                                          className={`px-2 py-1.5 rounded-md border text-[10px] font-bold transition-colors ${
                                            active
                                              ? "bg-indigo-100 text-indigo-700 border-indigo-200"
                                              : "bg-slate-50 text-slate-400 border-slate-200"
                                          }`}
                                        >
                                          {r.label}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* SAVE ACTION BAR */}
              <div className="pt-4 flex justify-end">
                <button
                  onClick={saveConfig}
                  className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-md transition-all flex items-center gap-2"
                >
                  <Save size={16} /> Save Permissions
                </button>
              </div>
            </div>
          )}

          {/* CLOUD TAB */}
          {activeTab === "CLOUD"&& (
            <div className="space-y-6">
              <h3 className="font-bold text-lg text-slate-800 flex items-center gap-2">
                <Cloud size={20} className="text-indigo-600" /> Cloud Sync
              </h3>

              <div className="p-4 bg-blue-50 border border-blue-100 rounded-xl text-blue-800 text-sm">
                <p>Sign in with Google to manage manual Firebase sync.</p>
              </div>

              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-3 pt-4">
                  <button
                    onClick={async () => {
                      try {
                        /* loginWithGoogle statically imported */
                        await loginWithGoogle();
                        setStatusMsg({
                          type: "success",
                          text: "Firebase signed in successfully!",
                        });
                      } catch (e: any) {
                        setStatusMsg({
                          type: "error",
                          text: "Firebase Sign in failed",
                        });
                      }
                    }}
                    className="px-6 py-3 bg-red-500 text-white font-bold rounded-xl shadow-lg hover:bg-red-600"
                  >
                    Sign In with Google
                  </button>
                  <button
                    onClick={handleForcePush}
                    disabled={isSyncing}
                    className="px-6 py-3 bg-green-100 text-green-700 font-bold rounded-xl hover:bg-green-200 flex items-center gap-2"
                  >
                    <Cloud
                      size={18}
                      className={isSyncing ? "animate-pulse" : ""}
                    />{" "}
                    Force Push
                  </button>
                  <button
                    onClick={handleManualSync}
                    disabled={isSyncing}
                    className="px-6 py-3 bg-slate-100 text-slate-600 font-bold rounded-xl hover:bg-slate-200 flex items-center gap-2"
                  >
                    <RefreshCw
                      size={18}
                      className={isSyncing ? "animate-spin" : ""}
                    />{" "}
                    Force Pull
                  </button>
                </div>
              </div>

              
              {/* Phase 2: Partitioned Firestore Shard Architecture Health */}
              {(() => {
                const shardHealth = computeStorageArchitectureHealth(data);
                const formatKb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;
                const isSharded = shardHealth.mode === "SHARDED_V2";

                const handleMigrateShards = async () => {
                  setIsMigratingShards(true);
                  try {
                    const res = await migrateToPartitionedShardsNow();
                    if (res.ok) {
                      setStatusMsg({
                        type: "success",
                        text: `Partitioned storage synced cleanly across ${res.shardCount} shards.`,
                      });
                      onUpdate();
                    } else {
                      setStatusMsg({
                        type: "error",
                        text: res.error || "Could not migrate shards. Check Firestore rules.",
                      });
                    }
                  } finally {
                    setIsMigratingShards(false);
                    setTimeout(() => setStatusMsg(null), 4500);
                  }
                };

                return (
                  <div className="p-4 sm:p-5 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-extrabold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                            <Layers size={17} className="text-indigo-600" />
                            Partitioned Cloud Storage (Scalability v2)
                          </h4>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                              isSharded
                                ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                                : "bg-amber-100 text-amber-800 border border-amber-200"
                            }`}
                          >
                            {isSharded
                              ? "Active: Partitioned Shards"
                              : shardHealth.mode === "LEGACY_FALLBACK"
                                ? "Legacy Fallback"
                                : "Ready to Partition"}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                          Splits members (200 per bucket), attendance (per year), finances (per year), outreach, and settings into separate Firestore documents so multi-branch growth never hits the 1 MB document ceiling.
                        </p>
                      </div>

                      {(isAdmin || isSuperAdmin || currentUser.role === "DIRECTORATE_HEAD") && (
                        <button
                          type="button"
                          onClick={handleMigrateShards}
                          disabled={isMigratingShards}
                          className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm flex items-center gap-1.5 shrink-0 self-start sm:self-center"
                        >
                          <RefreshCw size={13} className={isMigratingShards ? "animate-spin" : ""} />
                          <span>
                            {isMigratingShards
                              ? "Partitioning..."
                              : isSharded
                                ? "Re-Balance Shards"
                                : "Migrate to Shards Now"}
                          </span>
                        </button>
                      )}
                    </div>

                    {shardHealth.fallbackReason && (
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900 flex items-start gap-2">
                        <AlertCircle size={15} className="text-amber-600 shrink-0 mt-0.5" />
                        <span>{shardHealth.fallbackReason}</span>
                      </div>
                    )}

                    {/* Capacity Summary Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="p-3 rounded-xl bg-white border border-slate-200/80">
                        <div className="text-[10px] font-bold uppercase text-slate-400">
                          Largest Single Shard
                        </div>
                        <div className="text-lg font-extrabold text-emerald-700 mt-0.5">
                          {formatKb(shardHealth.largestShardBytes)}
                        </div>
                        <div className="text-[11px] font-semibold text-slate-500">
                          {shardHealth.largestShardPercent}% of 1 MB Firestore cap
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-white border border-slate-200/80">
                        <div className="text-[10px] font-bold uppercase text-slate-400">
                          Legacy Single-Doc Equivalent
                        </div>
                        <div className="text-lg font-extrabold text-slate-800 mt-0.5">
                          {formatKb(shardHealth.totalEstimatedBytes)}
                        </div>
                        <div className="text-[11px] font-semibold text-slate-500">
                          {shardHealth.legacySingleDocPercent}% of 1 MB cap if unsplit
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-white border border-slate-200/80">
                        <div className="text-[10px] font-bold uppercase text-slate-400">
                          Active Shard Documents
                        </div>
                        <div className="text-lg font-extrabold text-indigo-700 mt-0.5">
                          {shardHealth.shardCount} Docs
                        </div>
                        <div className="text-[11px] font-semibold text-slate-500">
                          Dirty-only delta writes enabled
                        </div>
                      </div>
                    </div>

                    {/* Per-Shard Breakdown */}
                    <div className="space-y-1.5">
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                        Shard Breakdown
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {shardHealth.shards.map((shard) => (
                          <div
                            key={shard.id}
                            className="p-2.5 rounded-xl bg-white border border-slate-200/70 space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-bold text-slate-800 truncate">{shard.label}</span>
                              <span className="font-mono text-[11px] font-bold text-slate-600 shrink-0">
                                {formatKb(shard.bytes)} ({shard.itemCount})
                              </span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  shard.percentOfLimit > 70
                                    ? "bg-rose-500"
                                    : shard.percentOfLimit > 40
                                      ? "bg-amber-500"
                                      : "bg-emerald-500"
                                }`}
                                style={{ width: `${Math.max(2, Math.min(100, shard.percentOfLimit))}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Phase 3: Python FastAPI Compute Sidecar Status */}
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-extrabold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                        <Activity size={17} className="text-cyan-600" />
                        Python Compute Sidecar (Phase 3)
                      </h4>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                          pythonSidecarStatus?.online
                            ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                            : pythonSidecarStatus?.configured
                              ? "bg-amber-100 text-amber-800 border border-amber-200"
                              : "bg-slate-200/80 text-slate-700 border border-slate-300"
                        }`}
                      >
                        {pythonSidecarStatus?.online
                          ? `Online${pythonSidecarStatus.pythonVersion ? ` (Py ${pythonSidecarStatus.pythonVersion})` : ""}`
                          : pythonSidecarStatus?.configured
                            ? "Configured · Waking / Offline"
                            : "Not Configured (Local Fallback)"}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Optional FastAPI microservice (`python-service/`) for seasonal Holt-Winters forecasting, styled multi-sheet Excel (`.xlsx`), PDF certificates, and fast server-side portrait cutout.
                    </p>
                    {!pythonSidecarStatus?.online && pythonSidecarStatus?.hint && (
                      <p className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200/80 rounded-xl px-3 py-2 mt-2">
                        {pythonSidecarStatus.hint}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isCheckingPython}
                    onClick={async () => {
                      setIsCheckingPython(true);
                      try {
                        const fresh = await getPythonComputeStatus(true, true);
                        setPythonSidecarStatus(fresh);
                      } finally {
                        setIsCheckingPython(false);
                      }
                    }}
                    className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 flex items-center gap-1.5 shrink-0 self-start sm:self-center"
                  >
                    <RefreshCw size={13} className={isCheckingPython ? "animate-spin" : ""} />
                    <span>{isCheckingPython ? "Waking Sidecar..." : "Wake and Check"}</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { key: "forecasting", label: "Seasonal Forecast" },
                    { key: "excel_export", label: "Excel (.xlsx)" },
                    { key: "pdf_certificates", label: "PDF Certificates" },
                    { key: "portrait_cutout", label: "Fast Portrait Cutout" },
                  ].map((cap) => {
                    const active = Boolean(
                      pythonSidecarStatus?.online &&
                        (pythonSidecarStatus.capabilities as any)?.[cap.key],
                    );
                    return (
                      <div
                        key={cap.key}
                        className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-1.5 ${
                          active
                            ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                            : "bg-white border-slate-200 text-slate-500"
                        }`}
                      >
                        <span className="truncate">{cap.label}</span>
                        <span className="text-[10px] uppercase font-extrabold shrink-0">
                          {active ? "ON" : "Local"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {isAdmin && (
                <div className="mt-8 pt-6 border-t border-slate-100">
                  <h4 className="font-bold text-slate-800 flex items-center gap-2 mb-4">
                    <Database size={18} className="text-slate-500" /> Demo Data Setup
                  </h4>
                  <p className="text-sm text-slate-600 mb-4">
                    If your database is empty, you can generate 50 mock members and 12 months of historical attendance data to explore the features and analytics charts.
                  </p>
                  
                </div>
              )}

              {isAdmin && (
                <div className="mt-8 pt-6 border-t border-slate-100">
                  <h4 className="font-bold text-slate-800 flex items-center gap-2 mb-4">
                    <Terminal size={18} className="text-slate-500" /> Sync Debug
                  </h4>
                  <div className="space-y-3 text-sm text-slate-600 bg-slate-50 p-4 rounded-xl border border-slate-200">
                    <div className="flex justify-between">
                      <span className="font-medium">Local `lastUpdated`:</span>
                      <span className="font-mono">
                        {data.lastUpdated
                          ? new Date(data.lastUpdated).toISOString()
                          : "Never"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-medium">Cloud `lastUpdated`:</span>
                      <span className="font-mono">
                        {cloudLastUpdated
                          ? new Date(cloudLastUpdated).toISOString()
                          : "Not Fetched Yet"}
                      </span>
                    </div>
                    <button
                      onClick={handleInspectCloud}
                      className="w-full mt-2 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-lg transition-colors flex justify-center items-center gap-2"
                    >
                      <Database size={16} /> Force Fetch Raw Cloud Document
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Global Save Button (cleanly positioned for mobile and desktop) */}
      {activeTab !== "GENERAL" && activeTab !== "ALLOCATIONS" && (
        <div className="sticky bottom-3 md:fixed md:bottom-8 md:right-8 z-30 flex justify-end pt-3 md:pt-0 pointer-events-none">
          <button
            type="button"
            onClick={saveConfig}
            disabled={isSavingPerms}
            className="pointer-events-auto bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 md:px-5 md:py-3 rounded-2xl md:rounded-full shadow-lg shadow-emerald-200/80 font-bold text-xs md:text-sm transition-all active:scale-95 flex items-center gap-2 disabled:opacity-60"
          >
            <Save size={16} />
            <span>{isSavingPerms ? "Saving..." : "Save Changes"}</span>
          </button>
        </div>
      )}

      {/* Changelog Modal */}
      {isChangelogOpen && (
        <React.Suspense fallback={null}>
          <ChangelogModal
            isOpen={isChangelogOpen}
            onClose={() => setIsChangelogOpen(false)}
          />
        </React.Suspense>
      )}
    </div>
  );
};

export default React.memo(Settings);
