import React, { useState, useEffect, useMemo } from "react";
import {
  AppData,
  AttendanceRecord,
  Member,
  MemberType,
  MemberStatus,
  Church,
  ServiceType,
  isFnfMember,
  isVisitorMember,
  isFnfCombined,
} from "../types";
import { getSundaysInYear } from "../constants";
import {
  Search,
  Save,
  Check,
  Trophy,
  X,
  Calendar,
  UserPlus,
  Crown,
  CheckCircle2,
  Sun,
  Zap,
  Filter,
  Info,
  Users,
  UserCheck,
  UserX,
  Loader2,
  Undo2,
  AlertCircle,
  Plus,
  ClipboardPaste,
  Phone,
  MapPin,
  ClipboardCheck,
  Mic,
  ShieldCheck,
} from "lucide-react";
import { motion } from "motion/react";
import {
  addMember,
  addMembers,
  saveAttendance,
  loadData,
  updateMember,
  updateSettings,
  flushPendingWrites,
} from "../services/storageService";
import { getAvailableLcVenues } from "../services/coherenceEngine";
import { sanitizeInput, determineGenderByName } from "../services/securityService";
import { matchesScope, getScopeDisplayLabel, isStaffOrTeacher, formatMemberDisplayName, isAdminAccount, isTrueAdminLogin } from "../lib/teacherDivision";
import { hasRoleSubfeature, isSuperAdminUser } from "../lib/permissions";
import {
  getEffectiveHumanIntelligenceConfig,
  generateDailyPickupCode,
} from "../services/humanIntelligenceService";
import { MemberAvatar } from "./MemberAvatar";
import { ModalPortal } from "./ModalPortal";
import { SmoothHorizontalMenu } from "./SmoothHorizontalMenu";
import {
  isSunday,
  isWednesday,
  getNextSunday,
  getActiveSunday,
  getActiveWednesday,
  isBirthdayThisWeek,
} from "../lib/dateUtils";

interface AttendanceTakerProps {
  data: AppData;
  onUpdate: () => void;
  activeChurch: Church;
  currentUser: Member;
  activeBranchId?: string;
}

const formatDateDDMMYYYY = (dateStr: string) => {
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-GB"); // DD/MM/YYYY
};

const CHURCH_DISPLAY_NAMES: Record<string, string> = {
  UJ: "UJ",
  LJ: "LJ",
  K: "K",
  I: "I",

  CM: "Children Ministry",
  All: "All Churches",
};

const AttendanceTaker: React.FC<AttendanceTakerProps> = ({
  data,
  onUpdate,
  activeChurch,
  currentUser,
  activeBranchId,
}) => {
  const isLeadership = [
    "ADMIN",
    "SUPER_ADMIN",
    "ZONAL_HEAD",
    "BRANCH_COORDINATOR",
    "DIRECTORATE_HEAD",
  ].includes(currentUser.role || "");
  const isAdmin = isLeadership;
  const availableChurches = Array.isArray(data.settings?.churches) ? data.settings?.churches : ["UJ", "LJ", "K", "I", "N"];

  // State
  const [selectedDate, setSelectedDate] = useState<string>(
    () => sessionStorage.getItem("attendance_selectedDate") || "",
  );
  const [presentIds, setPresentIds] = useState<Set<string>>(new Set());
  const [punctualIds, setPunctualIds] = useState<Set<string>>(new Set());
  const [isSaving, setIsSaving] = useState(false);

  // New State for Service Logic
  const [serviceMap, setServiceMap] = useState<any>({});
  const [currentService, setCurrentService] = useState<ServiceType>(
    () => (sessionStorage.getItem("attendance_service") as any) || "JOY",
  );
  const [specialEventName, setSpecialEventName] = useState("");
  const [showEventModal, setShowEventModal] = useState(false);

  // Wednesday LC Live Venue State
  const availableLcVenues = useMemo(
    () => getAvailableLcVenues(data.settings, data.attendance),
    [data.settings, data.attendance],
  );
  const [selectedLcVenue, setSelectedLcVenue] = useState<string>("");
  const [newLcVenueInput, setNewLcVenueInput] = useState<string>("");
  const [isAddingLcVenue, setIsAddingLcVenue] = useState<boolean>(false);
  const [lcVenueMap, setLcVenueMap] = useState<Record<string, string>>({});
  const [lcVenueModalMemberId, setLcVenueModalMemberId] = useState<string | null>(null);

  const persistLcVenueOption = (venueName: string) => {
    const trimmed = venueName.trim();
    if (!trimmed) return "";
    const existing = data.settings?.lcVenues || [];
    const alreadyExists = existing.some(
      (v) => v.trim().toLowerCase() === trimmed.toLowerCase(),
    );
    if (!alreadyExists) {
      const nextVenues = [...existing, trimmed].sort((a, b) => a.localeCompare(b));
      updateSettings({
        ...data.settings,
        lcVenues: nextVenues,
      }).catch(console.error);
      onUpdate();
    }
    return trimmed;
  };

  const openLcVenuePromptForShepherd = (memberId: string) => {
    const existingForMember = lcVenueMap[memberId] || "";
    const defaultVenue = existingForMember || selectedLcVenue || availableLcVenues[0] || "";
    setSelectedLcVenue(defaultVenue);
    setNewLcVenueInput("");
    setIsAddingLcVenue(availableLcVenues.length === 0);
    setLcVenueModalMemberId(memberId);
  };

  const handleConfirmLcVenueForShepherd = () => {
    if (!lcVenueModalMemberId) return;
    const usingNewInput = isAddingLcVenue || availableLcVenues.length === 0;
    const rawVenue = usingNewInput ? newLcVenueInput : selectedLcVenue;
    const savedVenue = persistLcVenueOption(rawVenue);
    if (!savedVenue) return;

    const newPresent = new Set(presentIds);
    const newServiceMap = { ...serviceMap };
    const newLcVenueMap = { ...lcVenueMap };

    newPresent.add(lcVenueModalMemberId);
    newServiceMap[lcVenueModalMemberId] = "CELL";
    newLcVenueMap[lcVenueModalMemberId] = savedVenue;

    setPresentIds(newPresent);
    setServiceMap(newServiceMap);
    setLcVenueMap(newLcVenueMap);
    setSelectedLcVenue(savedVenue);
    setNewLcVenueInput("");
    setIsAddingLcVenue(false);
    setLcVenueModalMemberId(null);
    saveDraft(newPresent, punctualIds, newServiceMap);
  };

  const [searchTerm, setSearchTerm] = useState("");
  const [filterType, setFilterType] = useState<string>(
    () => (sessionStorage.getItem("attendance_filterType") as string) || "All",
  );

  // Internal Church Filter for Admins when activeChurch is 'CM'
  const [internalChurchFilter, setInternalChurchFilter] = useState<
    Church | "COMBINED"
  >(
    () =>
      (sessionStorage.getItem("attendance_churchFilter") as any) || "COMBINED",
  );

  const [newMemberNames, setNewMemberNames] = useState<string[]>([""]);
  const [firstTimerEntries, setFirstTimerEntries] = useState<
    {
      name: string;
      gender: "MALE" | "FEMALE";
      parentPhone: string;
      address: string;
      roleType: MemberType.VISITOR | MemberType.FNF;
    }[]
  >([
    {
      name: "",
      gender: "MALE",
      parentPhone: "",
      address: "",
      roleType: MemberType.VISITOR,
    },
  ]);
  const [isSubmittingVisitor, setIsSubmittingVisitor] = useState(false);
  const [isAddingFNF, setIsAddingFNF] = useState(false);

  // Smart Paste Attendance Pop Feature State
  const [isSmartPasteOpen, setIsSmartPasteOpen] = useState(false);
  const [smartPasteRawText, setSmartPasteRawText] = useState("");
  const [isVoiceListening, setIsVoiceListening] = useState(false);
  const [copiedPickupId, setCopiedPickupId] = useState<string | null>(null);

  const hiSundayOps = useMemo(
    () => getEffectiveHumanIntelligenceConfig(data.settings).sundayOps,
    [data.settings],
  );

  const handleVoiceDictatePaste = () => {
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      alert("Voice dictation is not supported in this browser. You can still type or paste names directly.");
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = "en-US";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      setIsVoiceListening(true);
      rec.onresult = (event: any) => {
        const transcript: string = event?.results?.[0]?.[0]?.transcript || "";
        if (transcript.trim()) {
          const lines = transcript
            .split(/,|\band\b/i)
            .map((s: string) => s.trim())
            .filter(Boolean)
            .join("\n");
          setSmartPasteRawText((prev) => (prev.trim() ? `${prev.trim()}\n${lines}` : lines));
        }
      };
      rec.onerror = () => setIsVoiceListening(false);
      rec.onend = () => setIsVoiceListening(false);
      rec.start();
    } catch {
      setIsVoiceListening(false);
    }
  };
  const [smartPasteStep, setSmartPasteStep] = useState<"INPUT" | "REVIEW">("INPUT");
  const [smartPasteItems, setSmartPasteItems] = useState<
    {
      id: string;
      rawLine: string;
      status: "EXACT" | "CONFUSION" | "FIRST_TIMER" | "ALREADY_MARKED" | "SKIP";
      detectedChurch: Church;
      detectedRole: MemberType;
      selectedMemberId?: string;
      candidates: Member[];
      firstTimerName: string;
      firstTimerGender: "MALE" | "FEMALE";
      firstTimerPhone: string;
      firstTimerLocation: string;
    }[]
  >([]);
  const [isRecordingSmartPaste, setIsRecordingSmartPaste] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [leaderboardTimeframe, setLeaderboardTimeframe] = useState<
    "2_WEEKS" | "MONTH" | "QUARTER" | "ALL_TIME" | "CM"
  >("MONTH");
  const [successMsg, setSuccessMsg] = useState("");

  // Bulk Check-in State
  const [isBulkMode, setIsBulkMode] = useState(false);
  const [bulkSelectedIds, setBulkSelectedIds] = useState<Set<string>>(new Set());
  const gridScrollRef = React.useRef<HTMLDivElement>(null);

  // Restore exact Attendance grid scroll position on mount / return
  useEffect(() => {
    const el = gridScrollRef.current;
    if (!el) return;
    const saved = Number(sessionStorage.getItem("attendance_grid_scroll") || "0");
    if (saved > 0) {
      requestAnimationFrame(() => {
        el.scrollTop = saved;
      });
    }
  }, []);

  const [attendanceMode, setAttendanceMode] = useState<"MEMBERS" | "STAFF">(
    () => (sessionStorage.getItem("attendance_mode") as any) || "MEMBERS",
  );
  const canAccessChildrenAttendance =
    isSuperAdminUser(currentUser) ||
    hasRoleSubfeature(data, currentUser.role || "", "Attendance", "MEMBERS");
  const canAccessStaffAttendance =
    isSuperAdminUser(currentUser) ||
    hasRoleSubfeature(data, currentUser.role || "", "Attendance", "STAFF");

  useEffect(() => {
    if (attendanceMode === "MEMBERS" && !canAccessChildrenAttendance && canAccessStaffAttendance) {
      setAttendanceMode("STAFF");
    } else if (attendanceMode === "STAFF" && !canAccessStaffAttendance && canAccessChildrenAttendance) {
      setAttendanceMode("MEMBERS");
    }
  }, [attendanceMode, canAccessChildrenAttendance, canAccessStaffAttendance]);
  const [selectedShepherdFilter, setSelectedShepherdFilter] = useState<string>("ALL");
  const [prefillNotice, setPrefillNotice] = useState<{ count: number; periodLabel: string } | null>(null);

  // Persist State
  useEffect(() => {
    if (selectedDate) {
      sessionStorage.setItem("attendance_selectedDate", selectedDate);
    }
  }, [selectedDate]);
  useEffect(() => {
    sessionStorage.setItem("attendance_filterType", filterType);
  }, [filterType]);
  useEffect(() => {
    sessionStorage.setItem("attendance_mode", attendanceMode);
  }, [attendanceMode]);
  useEffect(() => {
    sessionStorage.setItem("attendance_churchFilter", internalChurchFilter);
  }, [internalChurchFilter]);
  useEffect(() => {
    sessionStorage.setItem("attendance_service", currentService);
  }, [currentService]);

  // Determine the effective church context
  const canFilterChurch =
    activeChurch === "CM" ||
    activeChurch === "All" ||
    isLeadership ||
    currentUser.role === "BRANCH_COORDINATOR";

  const effectiveChurch = canFilterChurch ? internalChurchFilter : activeChurch;
  const isCombinedView = effectiveChurch === "COMBINED";

  const [fnfTargetChurch, setFnfTargetChurch] = useState<Church>(() => {
    if (effectiveChurch && availableChurches.includes(effectiveChurch as Church)) {
      return effectiveChurch as Church;
    }
    if (currentUser?.assignedChurch && availableChurches.includes(currentUser.assignedChurch as Church)) {
      return currentUser.assignedChurch as Church;
    }
    return "UJ";
  });

  useEffect(() => {
    if (effectiveChurch && availableChurches.includes(effectiveChurch as Church)) {
      setFnfTargetChurch(effectiveChurch as Church);
    }
  }, [effectiveChurch, availableChurches]);

  const getDayNumber = (dateStr: string): number => {
    if (!dateStr) return -1;
    const parts = dateStr.split("-").map(Number);
    if (parts.length < 3) return -1;
    return new Date(parts[0], parts[1] - 1, parts[2]).getDay();
  };

  const dayOfWeek = useMemo(() => getDayNumber(selectedDate), [selectedDate]);
  const isWednesdayDate = dayOfWeek === 3;
  const isSundayDate = dayOfWeek === 0;
  const isDynamicSpecialDate = Boolean(selectedDate && !isWednesdayDate && !isSundayDate);

  const isPunctualityEnabledForChurch =
    effectiveChurch === "UJ"
      ? data.settings.features?.[effectiveChurch]?.punctuality ?? false
      : false;

  const enablePunctuality =
    effectiveChurch === "UJ" && (
      (attendanceMode === "MEMBERS" && isPunctualityEnabledForChurch) ||
      attendanceMode === "STAFF"
    );
  const currentYear = new Date().getFullYear();
  const sundaysCurrentYear = useMemo(
    () => getSundaysInYear(currentYear),
    [currentYear],
  );

  const isWednesdayCell = isWednesdayDate;

  const targetSundayForCell = useMemo(
    () => (selectedDate && isWednesdayDate ? getNextSunday(selectedDate) : ""),
    [selectedDate, isWednesdayDate],
  );

  // Helper to determine which branches are relevant based on mode and filter
  const getRelevantBranches = (
    churchFilter: Church | "COMBINED",
    mode: "MEMBERS" | "STAFF",
  ): Church[] => {
    if (churchFilter !== "COMBINED") {
      if (mode === "STAFF") {
        return Array.from(new Set([churchFilter, "CM", "All"] as Church[]));
      }
      return [churchFilter];
    }
    return [...availableChurches, "CM", "All"];
  };

  useEffect(() => {
    setPresentIds(new Set());
    setPunctualIds(new Set());
    setServiceMap({});

    if (sundaysCurrentYear.length > 0) {
      if (!selectedDate) {
        const savedDate = sessionStorage.getItem("attendance_selectedDate");
        if (savedDate) {
          setSelectedDate(savedDate);
        } else {
          const today = new Date();
          const isTodayWed = today.getDay() === 3;
          if (isTodayWed) {
            setSelectedDate(getActiveWednesday(today));
            setCurrentService("CELL");
            setAttendanceMode("STAFF");
          } else {
            const currentSundayStr = getActiveSunday(today);
            const exists = sundaysCurrentYear.some(
              (d) => d.toISOString().split("T")[0] === currentSundayStr,
            );

            if (exists) setSelectedDate(currentSundayStr);
            else setSelectedDate(sundaysCurrentYear[0].toISOString().split("T")[0]);
            setCurrentService("JOY");
          }
        }
      }
    }
  }, [sundaysCurrentYear]);

  // Synchronize service selection and mode when date changes
  useEffect(() => {
    if (!selectedDate) return;
    const day = getDayNumber(selectedDate);
    if (day === 3) {
      // Wednesdays are for LC live only and is mainly for shepherds
      if (currentService !== "CELL") setCurrentService("CELL");
      setAttendanceMode("STAFF");
    } else if (day === 0) {
      // Sundays are for our 3 services: Joy, enlargement or special type
      if (currentService === "CELL") setCurrentService("JOY");
    } else {
      // Dynamic and flexible special service for all other days
      if (currentService !== "SPECIAL") setCurrentService("SPECIAL");
    }
  }, [selectedDate]);

  const getDraftKey = () =>
    `attendance_draft_${activeBranchId || "ALL"}_${effectiveChurch}_${attendanceMode}_${selectedDate}`;

  const saveDraft = (
    present: Set<string>,
    punctual: Set<string>,
    sMap: Record<string, ServiceType>,
  ) => {
    if (!selectedDate) return;
    sessionStorage.setItem(
      getDraftKey(),
      JSON.stringify({
        presentIds: Array.from(present),
        punctualIds: Array.from(punctual),
        serviceMap: sMap,
        timestamp: Date.now(),
      }),
    );
  };

  const clearDraft = () => {
    if (!selectedDate) return;
    sessionStorage.removeItem(getDraftKey());
  };

  // Load attendance data when context changes
  useEffect(() => {
    if (selectedDate) {
      const branchesToLoad = getRelevantBranches(
        effectiveChurch,
        attendanceMode,
      );

      const combinedPresent = new Set<string>();
      const combinedPunctual = new Set<string>();
      const combinedServices: Record<string, ServiceType> = {};
      const combinedLcVenues: Record<string, string> = {};
      let loadedEventName = "";
      let loadedLcVenue = "";

      const globalEventRecord = data.attendance.find(
        (r) =>
          r.date === selectedDate &&
          !!r.eventName &&
          matchesScope(r, activeBranchId, data.settings?.organization, data.members),
      );
      if (globalEventRecord) {
        loadedEventName = globalEventRecord.eventName!;
      }

      branchesToLoad.forEach((churchId) => {
        const record = data.attendance.find(
          (r) =>
            r.date === selectedDate &&
            r.churchId === churchId &&
            matchesScope(r, activeBranchId, data.settings?.organization, data.members),
        );
        if (record) {
          if (record.eventName) loadedEventName = record.eventName;

          const targetIds = record.presentMemberIds.filter((id) => {
            const m = data.members.find((mem) => mem.id === id);
            if (!m) return false;
            if (!matchesScope(m, activeBranchId, data.settings?.organization)) return false;
            const isStaff = isStaffOrTeacher(m);
            return attendanceMode === "STAFF" ? isStaff : !isStaff;
          });

          const targetPunctual = (record.punctualMemberIds || []).filter(
            (id) => {
              const m = data.members.find((mem) => mem.id === id);
              if (!m) return false;
              if (!matchesScope(m, activeBranchId, data.settings?.organization)) return false;
              const isStaff = isStaffOrTeacher(m);
              return attendanceMode === "STAFF" ? isStaff : !isStaff;
            },
          );

          targetIds.forEach((id) => {
            combinedPresent.add(id);
            // Load existing service assignment if available
            if (record.serviceMap && record.serviceMap[id]) {
              combinedServices[id] = record.serviceMap[id];
            }
            if (record.lcVenueByMemberId && record.lcVenueByMemberId[id]) {
              combinedLcVenues[id] = record.lcVenueByMemberId[id];
              if (!loadedLcVenue) loadedLcVenue = record.lcVenueByMemberId[id];
            } else if (record.lcVenue) {
              combinedLcVenues[id] = record.lcVenue;
              if (!loadedLcVenue) loadedLcVenue = record.lcVenue;
            }
          });
          if (!loadedLcVenue && record.lcVenue) {
            loadedLcVenue = record.lcVenue;
          }
          targetPunctual.forEach((id) => combinedPunctual.add(id));
        }
      });

      let loadedFromDraft = false;
      let serviceMapToScan: Record<string, ServiceType> = {};

      try {
        const key = getDraftKey();
        const draftData = sessionStorage.getItem(key);
        if (draftData) {
          const parsed = JSON.parse(draftData);
          setPresentIds(new Set(parsed.presentIds));
          setPunctualIds(new Set(parsed.punctualIds));
          setServiceMap(parsed.serviceMap);
          setSpecialEventName(loadedEventName);
          loadedFromDraft = true;
          serviceMapToScan = parsed.serviceMap || {};
          setPrefillNotice(null);
        }
      } catch (e) {
        console.error("Failed to parse attendance draft", e);
      }

      if (!loadedFromDraft) {
        const prefillCfg = data.settings?.sundayPrefillConfig;
        const canAutoPrefill =
          isSundayDate &&
          combinedPresent.size === 0 &&
          Boolean(prefillCfg?.enabled);

        if (canAutoPrefill && prefillCfg) {
          const count = Math.max(1, prefillCfg.periodCount || 1);
          const minApp = Math.max(1, prefillCfg.minAppearances || 1);
          const [y, m, d] = selectedDate.split("-").map(Number);
          const cutoff = new Date(y, (m || 1) - 1, d || 1);
          let periodLabel = "";

          if (prefillCfg.periodUnit === "WEEKS") {
            cutoff.setDate(cutoff.getDate() - count * 7);
            periodLabel = `${count} ${count === 1 ? "week" : "weeks"}`;
          } else if (prefillCfg.periodUnit === "MONTHS") {
            cutoff.setMonth(cutoff.getMonth() - count);
            periodLabel = `${count} ${count === 1 ? "month" : "months"}`;
          } else if (prefillCfg.periodUnit === "QUARTER") {
            cutoff.setMonth(cutoff.getMonth() - count * 3);
            periodLabel = `${count} ${count === 1 ? "quarter" : "quarters"}`;
          } else {
            cutoff.setFullYear(cutoff.getFullYear() - count);
            periodLabel = `${count} ${count === 1 ? "year" : "years"}`;
          }

          const cutoffStr = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, "0")}-${String(cutoff.getDate()).padStart(2, "0")}`;

          const historicalRecords = data.attendance
            .filter(
              (r) =>
                r.date < selectedDate &&
                r.date >= cutoffStr &&
                getDayNumber(r.date) === 0 &&
                r.attendanceType !== "CELL" &&
                branchesToLoad.includes(r.churchId as Church) &&
                matchesScope(r, activeBranchId, data.settings?.organization, data.members),
            )
            .sort((a, b) => b.date.localeCompare(a.date));

          const appearanceDatesByMember = new Map<string, Set<string>>();
          const lastServiceByMember: Record<string, ServiceType> = {};

          historicalRecords.forEach((rec) => {
            (rec.presentMemberIds || []).forEach((id) => {
              if (!appearanceDatesByMember.has(id)) {
                appearanceDatesByMember.set(id, new Set());
              }
              appearanceDatesByMember.get(id)!.add(rec.date);
              if (!lastServiceByMember[id] && rec.serviceMap && rec.serviceMap[id]) {
                lastServiceByMember[id] = rec.serviceMap[id];
              }
            });
          });

          const prefilledPresent = new Set<string>();
          const prefilledServices: Record<string, ServiceType> = {};

          appearanceDatesByMember.forEach((datesSet, id) => {
            if (datesSet.size < minApp) return;
            const mem = data.members.find((mm) => mm.id === id);
            if (!mem) return;
            if (mem.status === MemberStatus.ARCHIVED || mem.status === MemberStatus.TRANSFERRED) return;
            if (!matchesScope(mem, activeBranchId, data.settings?.organization)) return;
            const isStaff = isStaffOrTeacher(mem);
            if (attendanceMode === "STAFF" ? !isStaff : isStaff) return;
            prefilledPresent.add(id);
            prefilledServices[id] = lastServiceByMember[id] || "JOY";
          });

          if (prefilledPresent.size > 0) {
            setPresentIds(prefilledPresent);
            setPunctualIds(new Set());
            setServiceMap(prefilledServices);
            setSpecialEventName(loadedEventName);
            serviceMapToScan = prefilledServices;
            setPrefillNotice({ count: prefilledPresent.size, periodLabel });
          } else {
            setPresentIds(combinedPresent);
            setPunctualIds(combinedPunctual);
            setServiceMap(combinedServices);
            setSpecialEventName(loadedEventName);
            serviceMapToScan = combinedServices;
            setPrefillNotice(null);
          }
        } else {
          setPresentIds(combinedPresent);
          setPunctualIds(combinedPunctual);
          setServiceMap(combinedServices);
          setLcVenueMap(combinedLcVenues);
          setSpecialEventName(loadedEventName);
          if (loadedLcVenue) {
            setSelectedLcVenue(loadedLcVenue);
          } else if (!selectedLcVenue && availableLcVenues.length > 0) {
            setSelectedLcVenue(availableLcVenues[0]);
          }
          serviceMapToScan = combinedServices;
          setPrefillNotice(null);
        }
      }

      let joyCount = 0;
      let engCount = 0;
      let specialCount = 0;
      Object.values(serviceMapToScan).forEach((s) => {
        if (s === "JOY") joyCount++;
        else if (s === "ENLARGEMENT") engCount++;
        else if (s === "SPECIAL") specialCount++;
      });

      let autoService = null;
      if (engCount > 0 && joyCount === 0) autoService = "ENLARGEMENT";
      else if (specialCount > 0 && joyCount === 0 && engCount === 0) autoService = "SPECIAL";
      else if (joyCount > 0) autoService = "JOY";

      if (autoService) {
        setCurrentService(autoService);
      }
    }
  }, [
    selectedDate,
    data.attendance,
    effectiveChurch,
    attendanceMode,
    data.members,
    activeBranchId,
    data.settings?.organization,
    data.settings?.sundayPrefillConfig,
    isSundayDate,
  ]);

  // Auto-refresh listener triggered by real-time sync
  useEffect(() => {
    const handleDataUpdated = async () => {
      // Re-fetch latest data explicitly
      await Promise.resolve();
      onUpdate();

      // We do not want stale drafts to override incoming cloud data updates.
      // So if a remote update happens, we clear the draft.
      // This will allow the main attendance loader useEffect to re-run and
      // pull in the genuine fresh remote state without seeing a local draft.
      if (selectedDate) {
        sessionStorage.removeItem(
          `attendance_draft_${effectiveChurch}_${attendanceMode}_${selectedDate}`,
        );
      }
    };

    window.addEventListener("dataUpdated", handleDataUpdated);
    return () => {
      window.removeEventListener("dataUpdated", handleDataUpdated);
    };
  }, [selectedDate, effectiveChurch, attendanceMode, onUpdate]);

  // --- TOGGLE LOGIC ---
  const handleToggle = (id: string) => {
    if (isBulkMode) {
      const newBulk = new Set(bulkSelectedIds);
      if (newBulk.has(id)) {
        newBulk.delete(id);
      } else {
        newBulk.add(id);
      }
      setBulkSelectedIds(newBulk);
      return;
    }

    // On Wednesdays (LC Live), tapping an unmarked shepherd opens the LC Venue pop-up
    if (isWednesdayDate && !presentIds.has(id)) {
      openLcVenuePromptForShepherd(id);
      return;
    }

    const newPresent = new Set(presentIds);
    const newServiceMap = { ...serviceMap };
    const newLcVenueMap = { ...lcVenueMap };
    const activeVenueName = (selectedLcVenue || newLcVenueInput).trim();
    let nextPunctual = punctualIds;

    // If not currently present, mark present with CURRENT selected service
    if (!newPresent.has(id)) {
      newPresent.add(id);
      newServiceMap[id] = currentService;
      if (isWednesdayDate && activeVenueName) {
        newLcVenueMap[id] = activeVenueName;
      }
    } else {
      // If already present...
      const assignedService = newServiceMap[id];

      // If assigned service matches current selection, toggle OFF (absent)
      if (assignedService === currentService) {
        newPresent.delete(id);
        delete newServiceMap[id];
        delete newLcVenueMap[id];

        // Remove from punctual if they become absent
        if (punctualIds.has(id)) {
          const newPunctual = new Set(punctualIds);
          newPunctual.delete(id);
          setPunctualIds(newPunctual);
          nextPunctual = newPunctual;
        }
      } else {
        // If assigned service DIFFERENT from current selection, SWITCH service
        // e.g. Was 'JOY', now clicking while 'ENLARGEMENT' is active -> Switch to 'ENLARGEMENT'
        newServiceMap[id] = currentService;
        if (isWednesdayDate && activeVenueName) {
          newLcVenueMap[id] = activeVenueName;
        }
      }
    }

    setPresentIds(newPresent);
    setServiceMap(newServiceMap);
    setLcVenueMap(newLcVenueMap);
    saveDraft(newPresent, nextPunctual, newServiceMap);
  };

  const handlePunctualToggle = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (!enablePunctuality) return;
    const newPunctual = new Set(punctualIds);
    let nextPresent = presentIds;
    let nextServiceMap = serviceMap;

    // Determine the service of the target member (or default to current selected service)
    const targetService = serviceMap[id] || currentService;

    if (newPunctual.has(id)) {
      newPunctual.delete(id);
    } else {
      if (!isCombinedView) {
        // Count existing punctual stars for THIS specific service
        let currentServiceCount = 0;
        newPunctual.forEach((pid) => {
          const s = serviceMap[pid] || "JOY"; // Fallback to joy if legacy
          if (s === targetService) currentServiceCount++;
        });

        if (currentServiceCount >= 3) {
          // alert(`Maximum 3 punctual stars allowed for ${targetService} Service.`);
          return; // Silently block or use UI feedback
        }
      }

      newPunctual.add(id);

      // If they weren't present, add them to attendance under current service
      if (!presentIds.has(id)) {
        const newPresent = new Set(presentIds);
        newPresent.add(id);
        setPresentIds(newPresent);
        nextPresent = newPresent;

        const newServices = { ...serviceMap, [id]: currentService };
        setServiceMap(newServices);
        nextServiceMap = newServices;
      }
    }
    setPunctualIds(newPunctual);
    saveDraft(nextPresent, newPunctual, nextServiceMap);
  };

  const handleBulkCheckIn = () => {
    if (bulkSelectedIds.size === 0) return;
    const newPresent = new Set(presentIds);
    const newServiceMap = { ...serviceMap };

    bulkSelectedIds.forEach(id => {
      newPresent.add(id);
      newServiceMap[id] = currentService;
    });

    setPresentIds(newPresent);
    setServiceMap(newServiceMap);
    saveDraft(newPresent, punctualIds, newServiceMap);

    setBulkSelectedIds(new Set());
    setIsBulkMode(false);
  };

  const handleSave = async () => {
    if (!selectedDate || isSaving) return;

    const day = getDayNumber(selectedDate);
    const isOtherDay = day !== 0 && day !== 3;
    const hasSpecialMembers = Object.values(serviceMap).includes("SPECIAL");
    const isSpecialType = currentService === "SPECIAL" || hasSpecialMembers || isOtherDay;

    if (isSpecialType) {
      // Check if an existing event name was already provided for this date by any user
      const existingWithName = data.attendance.find(
        (r) => r.date === selectedDate && !!r.eventName?.trim()
      );
      const existingName =
        existingWithName?.eventName?.trim() || specialEventName?.trim();

      if (existingName) {
        if (!specialEventName) {
          setSpecialEventName(existingName);
        }
        await confirmSave();
        return;
      }

      // If no name has been provided yet by any user, prompt user:
      setShowEventModal(true);
      return;
    }

    await confirmSave();
  };

  const confirmSave = async (
    overridePresentIds?: Set<string>,
    overrideServiceMap?: Record<string, ServiceType>,
    additionalMembers?: Member[],
  ) => {
    if (isSaving) return;
    setIsSaving(true);

    try {
      const activePresentIds = overridePresentIds || presentIds;
      const activeServiceMap = overrideServiceMap || serviceMap;

      const branchesToSave = getRelevantBranches(effectiveChurch, attendanceMode);
      let hasActualChanges = false;
      const allMembers = additionalMembers && additionalMembers.length > 0
        ? [...data.members, ...additionalMembers]
        : data.members;
      const recordsToSave: any[] = [];

      branchesToSave.forEach((churchId) => {
        const existingRecord = data.attendance.find(
          (r) =>
            r.date === selectedDate &&
            r.churchId === churchId &&
            matchesScope(r, activeBranchId, data.settings?.organization, data.members),
        );

        const currentBranchPresentIds: string[] = [...activePresentIds].filter((id) => {
          const m = allMembers.find((mem) => mem.id === id);
          if (!m) return false;
          if (isCombinedView) {
            if (m.assignedChurch === churchId) return true;
            if ((!m.assignedChurch || !availableChurches.includes(m.assignedChurch as Church)) && (churchId === "CM" || churchId === "All")) return true;
            return false;
          }
          return churchId === effectiveChurch;
        });

        const currentBranchPunctualIds: string[] = [...punctualIds].filter(
          (id) => {
            const m = allMembers.find((mem) => mem.id === id);
            if (!m) return false;
            if (isCombinedView) {
              if (m.assignedChurch === churchId) return true;
              if ((!m.assignedChurch || !availableChurches.includes(m.assignedChurch as Church)) && (churchId === "CM" || churchId === "All")) return true;
              return false;
            }
            return churchId === effectiveChurch;
          },
        );

        let finalPresent: string[] = [];
        let finalPunctual: string[] = [];
        // Ensure initial map is strictly typed
        let finalServiceMap: Record<string, ServiceType> =
          existingRecord?.serviceMap ? { ...existingRecord.serviceMap } : {};

        if (existingRecord) {
          if (attendanceMode === "STAFF") {
            const existingMembers = existingRecord.presentMemberIds.filter(
              (id) => {
                const m = allMembers.find((mem) => mem.id === id);
                return m && !isStaffOrTeacher(m);
              },
            );
            const existingMembersPunctual = (
              existingRecord.punctualMemberIds || []
            ).filter((id: string) => {
              const m = allMembers.find((mem) => mem.id === id);
              return m && !isStaffOrTeacher(m);
            });
            finalPresent = [...existingMembers, ...currentBranchPresentIds];
            finalPunctual = [
              ...existingMembersPunctual,
              ...currentBranchPunctualIds,
            ];
          } else {
            const existingStaff = existingRecord.presentMemberIds.filter((id) => {
              const m = allMembers.find((mem) => mem.id === id);
              return m && isStaffOrTeacher(m);
            });
            const existingStaffPunctual = (
              existingRecord.punctualMemberIds || []
            ).filter((id: string) => {
              const m = allMembers.find((mem) => mem.id === id);
              return m && isStaffOrTeacher(m);
            });
            finalPresent = [...existingStaff, ...currentBranchPresentIds];
            finalPunctual = [
              ...existingStaffPunctual,
              ...currentBranchPunctualIds,
            ];
          }
        } else {
          finalPresent = currentBranchPresentIds;
          finalPunctual = currentBranchPunctualIds;
        }

        // Update Service Map Logic:
        finalPresent.forEach((id: string) => {
          if (activeServiceMap[id]) {
            finalServiceMap[id] = activeServiceMap[id];
          }
        });

        // Clean up map entries for people who are NOT in the final present list at all
        const cleanServiceMap: Record<string, ServiceType> = {};
        const keys = Object.keys(finalServiceMap);
        keys.forEach((key) => {
          if (finalPresent.includes(key)) {
            cleanServiceMap[key] = finalServiceMap[key];
          }
        });
        finalServiceMap = cleanServiceMap;

        const isLCLive =
          isWednesday(selectedDate) &&
          (currentService === "CELL" || Object.values(finalServiceMap).includes("CELL"));
        const activeVenueName = isLCLive
          ? persistLcVenueOption(selectedLcVenue || newLcVenueInput)
          : "";
        if (isLCLive && activeVenueName && !selectedLcVenue) {
          setSelectedLcVenue(activeVenueName);
          setNewLcVenueInput("");
          setIsAddingLcVenue(false);
        }

        const mergedLcVenueMap: Record<string, string> = {
          ...(existingRecord?.lcVenueByMemberId || {}),
          ...lcVenueMap,
        };
        const cleanLcVenueMap: Record<string, string> = {};
        if (isLCLive) {
          finalPresent.forEach((id: string) => {
            const v = (mergedLcVenueMap[id] || activeVenueName || existingRecord?.lcVenue || "").trim();
            if (v) cleanLcVenueMap[id] = v;
          });
        }

        // Determine changes
        const oldPresent = existingRecord
          ? existingRecord.presentMemberIds.sort().join(",")
          : "";
        const newPresent = finalPresent.sort().join(",");
        const oldPunctual = existingRecord
          ? (existingRecord.punctualMemberIds || []).sort().join(",")
          : "";
        const newPunctual = finalPunctual.sort().join(",");
        const oldMapStr = JSON.stringify(existingRecord?.serviceMap || {});
        const newMapStr = JSON.stringify(finalServiceMap);
        const oldEventName = existingRecord?.eventName || "";
        const oldLcVenue = existingRecord?.lcVenue || "";
        const newLcVenue = isLCLive ? (activeVenueName || oldLcVenue) : oldLcVenue;
        const oldLcVenueMapStr = JSON.stringify(existingRecord?.lcVenueByMemberId || {});
        const newLcVenueMapStr = JSON.stringify(cleanLcVenueMap);
        const hasSpecialInFinal =
          Object.values(finalServiceMap).includes("SPECIAL");
        const newEventName =
          hasSpecialInFinal && specialEventName ? specialEventName : oldEventName;

        if (
          oldPresent !== newPresent ||
          oldPunctual !== newPunctual ||
          oldMapStr !== newMapStr ||
          oldEventName !== newEventName ||
          oldLcVenue !== newLcVenue ||
          oldLcVenueMapStr !== newLcVenueMapStr
        ) {
          hasActualChanges = true;
          const scopedBranchId =
            activeBranchId && activeBranchId !== "ALL" && !activeBranchId.startsWith("ZONE:")
              ? activeBranchId
              : undefined;
          const effectiveBranchId = existingRecord?.branchId || scopedBranchId || currentUser.branchId || undefined;
          const allOrgBranches = data.settings?.organization?.zones?.flatMap((z) => z.branches || []) || [];
          const primaryBranch = allOrgBranches[0];
          const isPrimary =
            !effectiveBranchId ||
            !primaryBranch ||
            effectiveBranchId === primaryBranch.id ||
            effectiveBranchId === primaryBranch.name;
          const id = existingRecord?.id
            ? existingRecord.id
            : isPrimary
              ? `${selectedDate}_${churchId}`
              : `${selectedDate}_${churchId}_${effectiveBranchId.replace(/[^a-zA-Z0-9]/g, "")}`;
          setPrefillNotice(null);
          const recordEventName = isLCLive
            ? (specialEventName || existingRecord?.eventName || "Wednesday LC Live")
            : newEventName;
          recordsToSave.push({
            id,
            date: selectedDate,
            churchId,
            branchId: effectiveBranchId,
            presentMemberIds: finalPresent,
            punctualMemberIds: finalPunctual,
            serviceMap: finalServiceMap,
            eventName: recordEventName,
            attendanceType: isLCLive ? "CELL" : "SUNDAY",
            ...(isLCLive && newLcVenue ? { lcVenue: newLcVenue } : {}),
            ...(isLCLive && Object.keys(cleanLcVenueMap).length > 0
              ? { lcVenueByMemberId: cleanLcVenueMap }
              : {}),
            lastUpdated: Date.now()
          });
        }
      });

      // Instant optimistic feedback in 0ms
      setSuccessMsg(hasActualChanges ? `Changes saved` : `No changes saved`);
      setShowEventModal(false);
      clearDraft();
      setIsSaving(false);
      setTimeout(() => setSuccessMsg(""), 2000);

      if (recordsToSave.length > 0) {
        saveAttendance(recordsToSave[0].id, recordsToSave)
          .then(() => {
            onUpdate();
          })
          .catch((err) => {
            console.error("Failed to save attendance in background:", err);
            setSuccessMsg("Error saving attendance");
          });
      } else {
        onUpdate();
      }
    } catch (err) {
      console.error("Failed to save attendance:", err);
      setSuccessMsg("Error saving attendance");
      setIsSaving(false);
    }
  };

  const validFirstTimerEntries = useMemo(() => {
    return firstTimerEntries
      .map((entry) => ({
        ...entry,
        name: sanitizeInput(entry.name).trim(),
        parentPhone: sanitizeInput(entry.parentPhone).trim(),
        address: sanitizeInput(entry.address).trim(),
      }))
      .filter((entry) => entry.name.length > 0);
  }, [firstTimerEntries]);

  const handleAddFNF = async () => {
    if (validFirstTimerEntries.length === 0 || isSubmittingVisitor) return;
    setIsSubmittingVisitor(true);
    try {
      const targetChurch: Church = (fnfTargetChurch && availableChurches.includes(fnfTargetChurch))
        ? fnfTargetChurch
        : ((effectiveChurch && availableChurches.includes(effectiveChurch as Church))
          ? (effectiveChurch as Church)
          : ((currentUser?.assignedChurch && availableChurches.includes(currentUser.assignedChurch as Church))
            ? (currentUser.assignedChurch as Church)
            : "UJ"));
      const targetBranchId = (activeBranchId && activeBranchId !== "ALL")
        ? activeBranchId
        : (currentUser?.branchId || "");
      const targetZoneId = currentUser?.zoneId || "";

      const shouldCombine = isFnfCombined(data.settings);
      const joinDateIso = selectedDate
        ? `${selectedDate}T${new Date().toISOString().split("T")[1] || "09:00:00.000Z"}`
        : new Date().toISOString();

      const newMembers: Member[] = validFirstTimerEntries.map((entry) => ({
        id: crypto.randomUUID(),
        name: entry.name,
        type:
          entry.roleType === MemberType.FNF
            ? MemberType.FNF
            : shouldCombine
            ? MemberType.FNF
            : MemberType.VISITOR,
        previousType: entry.roleType,
        assignedChurch: targetChurch,
        passcode: "",
        status: MemberStatus.ACTIVE,
        gender: entry.gender || determineGenderByName(entry.name),
        parentPhone: entry.parentPhone || undefined,
        phone: entry.parentPhone || undefined,
        address: entry.address || undefined,
        branchId: targetBranchId,
        zoneId: targetZoneId,
        assignedTeacherId: undefined,
        joinedDate: joinDateIso,
        addedAt: Date.now(),
      }));

      // 1. Instant 0ms optimistic update
      const newSet = new Set(presentIds);
      const newSMap = { ...serviceMap };
      newMembers.forEach((m) => {
        newSet.add(m.id);
        newSMap[m.id] = currentService;
      });

      setPresentIds(newSet);
      setServiceMap(newSMap);
      saveDraft(newSet, punctualIds, newSMap);

      setFirstTimerEntries([
        {
          name: "",
          gender: "MALE",
          parentPhone: "",
          address: "",
          roleType: MemberType.VISITOR,
        },
      ]);
      setIsAddingFNF(false);
      setIsSubmittingVisitor(false);
      setSuccessMsg(
        newMembers.length > 1
          ? `${newMembers.length} First Timers / FNFs added and saved`
          : "First Timer / FNF added and saved"
      );
      setTimeout(() => setSuccessMsg(""), 2500);

      // 2. Background database persistence
      (async () => {
        try {
          await addMembers(newMembers);
          await confirmSave(newSet, newSMap, newMembers);
        } catch (err) {
          console.error("Failed to save First Timers in background:", err);
          setSuccessMsg("Error saving First Timers");
        }
      })();
    } catch (err) {
      console.error("Failed to add First Timers:", err);
      setIsSubmittingVisitor(false);
      setIsAddingFNF(false);
    }
  };

  // --- SMART PASTE ATTENDANCE MATCHING & RECORDING ---
  const parseSmartPasteLine = (rawLine: string) => {
    // Strip leading numbering or bullets e.g. "1. ", "2) ", "- ", "• "
    let cleanedLine = rawLine.replace(/^\s*(?:\d+[\.\)\-:]|[\u2022\-\*])\s*/, "").trim();

    // Also support parenthesized details after name: "Name (Gender | Phone | Location)"
    let parenDetails = "";
    const parenMatch = cleanedLine.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
    if (parenMatch && (parenMatch[2].includes("|") || /\d{7,}/.test(parenMatch[2]) || /male|female|boy|girl/i.test(parenMatch[2]))) {
      cleanedLine = parenMatch[1].trim();
      parenDetails = parenMatch[2].trim();
    }

    const combinedForParts = parenDetails ? `${cleanedLine} | ${parenDetails}` : cleanedLine;
    // Support optional pipe, dash, or comma separated details: Name | Gender | Phone | Location
    const parts = combinedForParts
      .split(/\s*\|\s*|\s+-\s+|\s*,\s*/)
      .map((p) => p.trim())
      .filter(Boolean);

    let name = parts[0] || "";
    let gender: "MALE" | "FEMALE" | undefined = undefined;
    let phone = "";
    let location = "";

    for (let i = 1; i < parts.length; i++) {
      const p = parts[i].replace(/^(?:gender|parent\s*contact|contact|phone|location|address)\s*:\s*/i, "").trim();
      const upper = p.toUpperCase();
      if (upper === "M" || upper === "MALE" || upper === "BOY") {
        gender = "MALE";
      } else if (upper === "F" || upper === "FEMALE" || upper === "GIRL") {
        gender = "FEMALE";
      } else if (/\d{7,}/.test(p.replace(/\s+/g, ""))) {
        phone = p;
      } else if (upper !== "N/A" && upper !== "NONE") {
        if (!location) {
          location = p;
        } else {
          location += `, ${p}`;
        }
      }
    }

    const cleanName = sanitizeInput(name).trim();
    const resolvedGender: "MALE" | "FEMALE" =
      gender || (determineGenderByName(cleanName) === "FEMALE" ? "FEMALE" : "MALE");

    return {
      name: cleanName,
      gender: resolvedGender,
      phone: sanitizeInput(phone).trim(),
      location: sanitizeInput(location).trim(),
    };
  };

  // Detect if a pasted line is a Church Heading, Role Heading, Combined Heading, or Metadata/Divider line
  const classifySmartPasteHeading = (
    rawLine: string
  ):
    | { kind: "HEADING"; church?: Church; role?: MemberType }
    | { kind: "IGNORE" }
    | null => {
    const stripped = rawLine
      .replace(/^\s*(?:\d+[\.\)\-:]|[\u2022\-\*])\s*/, "")
      .replace(/[\*\_~`=#\-]+/g, " ")
      .replace(/\(\s*\d+\s*\)/g, " ")
      .replace(/\[\s*\d+\s*\]/g, " ")
      .replace(/(?:\s+-\s+|\s*:\s*)\d+\s*$/, "")
      .replace(/:\s*$/, "")
      .replace(/\s+/g, " ")
      .trim()
      .toUpperCase();

    if (!stripped) return { kind: "IGNORE" };

    // Ignore dividers, totals, multi-church banners, service headers, and report metadata lines
    if (
      /^[-=_*•\s]+$/.test(rawLine) ||
      /^TOTAL\s+(?:PRESENT|ATTENDANCE|BRANCH)/i.test(stripped) ||
      /^CONSOLIDATED\s+ATTENDANCE/i.test(stripped) ||
      /^CHILDREN\s*:\s*\d+/i.test(stripped) ||
      /^\(?(?:I|K|LJ|UJ)\s*:\s*\d+/i.test(stripped) ||
      /^(?:NONE|_NONE_|NIL|N\/A)$/i.test(stripped) ||
      /^(?:MONDAY|TUESDAY|WEDNESDAY|THURSDAY|FRIDAY|SATURDAY|SUNDAY)\b/i.test(stripped) ||
      /^(?:JOY|ENLARGEMENT|SPECIAL|CELL|LC\s+LIVE)\s+SERVICE$/i.test(stripped) ||
      /^I\s*,?\s*K\s*,?\s*(?:UJ|LJ)\s+(?:AND|&)\s+(?:LJ|UJ)\b/i.test(stripped) ||
      /^DATE\s*:/i.test(stripped)
    ) {
      return { kind: "IGNORE" };
    }

    const resolveChurchToken = (token: string): Church | undefined => {
      const t = token.trim().toUpperCase();
      if (t === "I" || t.startsWith("INFANT")) return "I";
      if (t === "K" || t.startsWith("KINDER")) return "K";
      if (t === "LJ" || t.startsWith("LOWER")) return "LJ";
      if (t === "UJ" || t.startsWith("UPPER")) return "UJ";
      return undefined;
    };

    const resolveRoleToken = (token: string): MemberType | undefined => {
      const t = token.trim().toUpperCase();
      if (/^(?:MEMBERS?|REGULAR\s+MEMBERS?|CHILDREN)$/i.test(t)) {
        return MemberType.MEMBER;
      }
      if (/^(?:FNFS?|F\s*&\s*F|F\s+AND\s+F|FRIENDS?\s+(?:AND|&)\s+FAMILY)$/i.test(t)) {
        return MemberType.FNF;
      }
      if (/^(?:FIRST\s*TIMERS?(?:\s+DETAILS)?|FIRST\s*TIME\s*VISITORS?|NEW\s*TIMERS?|VISITORS?)$/i.test(t)) {
        return MemberType.VISITOR;
      }
      if (/^(?:TEACHERS?|SHEPHERDS?|STAFF|VOLUNTEERS?|HELPERS?)$/i.test(t)) {
        return MemberType.TEACHER;
      }
      return undefined;
    };

    // 1. Pure Role / Category Headings: Members, Fnfs, First timers, Teachers / Shepherds
    const pureRole = resolveRoleToken(stripped.replace(/\s+(?:LIST|ATTENDANCE|REPORT|SECTION)$/i, "").trim());
    if (pureRole) {
      return { kind: "HEADING", role: pureRole };
    }

    // 2. Church Headings (with optional trailing Role/Category, e.g. "K Church", "K Church Attendance", "UJ First Timers")
    const churchHeadingMatch = stripped.match(
      /^(?:(?:CHURCH\s*:\s*)?(I|K|LJ|UJ|INFANTS?|KINDERGARTEN|LOWER\s+JUNIOR|UPPER\s+JUNIOR)(?:\s+CHURCH)?(?:\s+ATTENDANCE)?(?:\s+REPORT|\s+LIST)?(?:\s+(MEMBERS?|REGULAR\s+MEMBERS?|CHILDREN|FNFS?|F\s*(?:&|AND)\s*F|FIRST\s*TIMERS?(?:\s+DETAILS)?|VISITORS?|TEACHERS?|SHEPHERDS?|STAFF))?)$/i
    );
    if (churchHeadingMatch) {
      const resolvedChurch = resolveChurchToken(churchHeadingMatch[1] || "");
      const optionalRole = churchHeadingMatch[2] ? resolveRoleToken(churchHeadingMatch[2]) : undefined;
      if (resolvedChurch) {
        return { kind: "HEADING", church: resolvedChurch, role: optionalRole };
      }
    }

    return null;
  };

  // Live preview of detected churches, categories, and name counts while typing in Smart Paste
  const smartPasteLivePreview = useMemo(() => {
    const rawLines = smartPasteRawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    const defaultChurch: Church =
      fnfTargetChurch && availableChurches.includes(fnfTargetChurch)
        ? fnfTargetChurch
        : effectiveChurch && availableChurches.includes(effectiveChurch as Church)
        ? (effectiveChurch as Church)
        : "UJ";

    let activeCh: Church = defaultChurch;
    let activeRole: MemberType =
      attendanceMode === "STAFF" ? MemberType.TEACHER : MemberType.MEMBER;

    const churchesFound = new Set<Church>();
    const countsByRole: Record<string, number> = {
      [MemberType.MEMBER]: 0,
      [MemberType.FNF]: 0,
      [MemberType.VISITOR]: 0,
      [MemberType.TEACHER]: 0,
    };
    let totalNames = 0;
    let headingsSkipped = 0;

    rawLines.forEach((line) => {
      const heading = classifySmartPasteHeading(line);
      if (heading) {
        headingsSkipped++;
        if (heading.kind === "HEADING") {
          if (heading.church) {
            activeCh = heading.church;
            churchesFound.add(heading.church);
          }
          if (heading.role) {
            activeRole = heading.role;
          }
        }
        return;
      }

      const extracted = parseSmartPasteLine(line);
      if (!extracted.name) return;

      const innerHeading = classifySmartPasteHeading(extracted.name);
      if (innerHeading) {
        headingsSkipped++;
        if (innerHeading.kind === "HEADING") {
          if (innerHeading.church) {
            activeCh = innerHeading.church;
            churchesFound.add(innerHeading.church);
          }
          if (innerHeading.role) {
            activeRole = innerHeading.role;
          }
        }
        return;
      }

      churchesFound.add(activeCh);
      countsByRole[activeRole] = (countsByRole[activeRole] || 0) + 1;
      totalNames++;
    });

    return {
      totalNames,
      headingsSkipped,
      churches: Array.from(churchesFound),
      countsByRole,
    };
  }, [smartPasteRawText, fnfTargetChurch, effectiveChurch, availableChurches, attendanceMode]);

  const handleAnalyzeSmartPaste = () => {
    const rawLines = smartPasteRawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (rawLines.length === 0) return;

    const defaultChurch: Church =
      fnfTargetChurch && availableChurches.includes(fnfTargetChurch)
        ? fnfTargetChurch
        : effectiveChurch && availableChurches.includes(effectiveChurch as Church)
        ? (effectiveChurch as Church)
        : currentUser?.assignedChurch &&
          availableChurches.includes(currentUser.assignedChurch as Church)
        ? (currentUser.assignedChurch as Church)
        : "UJ";

    // Full branch roster (active/inconsistent/not-active members and shepherds in branch scope)
    const allBranchRoster = (data.members || []).filter(
      (m) =>
        matchesScope(m, activeBranchId, data.settings?.organization) &&
        m.status !== MemberStatus.ARCHIVED &&
        m.status !== MemberStatus.TRANSFERRED
    );

    // Build set of member IDs already marked present on selectedDate (across local state + saved records)
    const alreadyMarkedTodayIds = new Set<string>(presentIds);
    (data.attendance || []).forEach((r) => {
      if (
        r.date === selectedDate &&
        matchesScope(r, activeBranchId, data.settings?.organization, data.members)
      ) {
        (r.presentMemberIds || []).forEach((id) => alreadyMarkedTodayIds.add(id));
      }
    });

    const norm = (s: string) =>
      (s || "").toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();

    let currentDetectedChurch: Church = defaultChurch;
    let currentDetectedRole: MemberType =
      attendanceMode === "STAFF" ? MemberType.TEACHER : MemberType.MEMBER;

    const parsedItems: typeof smartPasteItems = [];
    const seenMemberIdsInPaste = new Set<string>();

    rawLines.forEach((line, idx) => {
      const heading = classifySmartPasteHeading(line);
      if (heading) {
        if (heading.kind === "HEADING") {
          if (heading.church) {
            currentDetectedChurch = heading.church;
            setFnfTargetChurch(heading.church);
          }
          if (heading.role) {
            currentDetectedRole = heading.role;
          }
        }
        return;
      }

      const extracted = parseSmartPasteLine(line);
      if (!extracted.name) return;

      // Double check if extracted name itself is a heading after stripping numbering
      const innerHeading = classifySmartPasteHeading(extracted.name);
      if (innerHeading) {
        if (innerHeading.kind === "HEADING") {
          if (innerHeading.church) {
            currentDetectedChurch = innerHeading.church;
            setFnfTargetChurch(innerHeading.church);
          }
          if (innerHeading.role) {
            currentDetectedRole = innerHeading.role;
          }
        }
        return;
      }

      const qNorm = norm(extracted.name);
      if (!qNorm) return;
      const qTokens = qNorm.split(" ").filter((t) => t.length >= 2);

      const isExpectingTeacher = currentDetectedRole === MemberType.TEACHER;
      // Strictly scope suggestions and matching to the detected church (never suggest names outside that church)
      const candidatePool = allBranchRoster.filter((m) => {
        const roleMatch = isExpectingTeacher ? isStaffOrTeacher(m) : !isStaffOrTeacher(m);
        if (!roleMatch) return false;
        if (isExpectingTeacher) {
          return (
            m.assignedChurch === currentDetectedChurch ||
            m.assignedChurch === "All" ||
            m.assignedChurch === "CM"
          );
        }
        return m.assignedChurch === currentDetectedChurch;
      });

      // 1. Exact full name match within the detected church
      const exactMatches = candidatePool.filter((m) => norm(m.name) === qNorm);

      if (exactMatches.length === 1) {
        const matched = exactMatches[0];
        const isAlreadyMarked =
          alreadyMarkedTodayIds.has(matched.id) || seenMemberIdsInPaste.has(matched.id);
        seenMemberIdsInPaste.add(matched.id);
        parsedItems.push({
          id: `paste-${idx}-${Date.now()}`,
          rawLine: extracted.name,
          status: isAlreadyMarked ? "ALREADY_MARKED" : "EXACT",
          detectedChurch: currentDetectedChurch,
          detectedRole: currentDetectedRole,
          selectedMemberId: matched.id,
          candidates: exactMatches,
          firstTimerName: extracted.name,
          firstTimerGender: extracted.gender,
          firstTimerPhone: extracted.phone,
          firstTimerLocation: extracted.location,
        });
        return;
      }

      if (exactMatches.length > 1) {
        parsedItems.push({
          id: `paste-${idx}-${Date.now()}`,
          rawLine: extracted.name,
          status: "CONFUSION",
          detectedChurch: currentDetectedChurch,
          detectedRole: currentDetectedRole,
          selectedMemberId: exactMatches[0].id,
          candidates: exactMatches,
          firstTimerName: extracted.name,
          firstTimerGender: extracted.gender,
          firstTimerPhone: extracted.phone,
          firstTimerLocation: extracted.location,
        });
        return;
      }

      // 2. Token / partial match strictly within the detected church
      const scoredCandidates: { member: Member; score: number }[] = [];
      for (const m of candidatePool) {
        const mNorm = norm(m.name);
        const mTokens = mNorm.split(" ").filter(Boolean);
        const roleBonus =
          (currentDetectedRole === MemberType.FNF && isFnfMember(m, data.settings)) ||
          (currentDetectedRole === MemberType.MEMBER && m.type === MemberType.MEMBER)
            ? 0.25
            : 0;

        if (mNorm.includes(qNorm) || qNorm.includes(mNorm)) {
          scoredCandidates.push({ member: m, score: 3 + roleBonus });
          continue;
        }
        let matchedTokens = 0;
        for (const qt of qTokens) {
          if (mTokens.some((mt) => mt === qt || (qt.length >= 4 && mt.startsWith(qt)))) {
            matchedTokens++;
          }
        }
        if (matchedTokens > 0) {
          const baseScore = matchedTokens / Math.max(qTokens.length, 1);
          if (baseScore >= 0.5 || matchedTokens >= 2) {
            scoredCandidates.push({ member: m, score: baseScore + roleBonus });
          }
        }
      }

      scoredCandidates.sort((a, b) => b.score - a.score);
      const candidates = scoredCandidates.slice(0, 5).map((c) => c.member);

      // Single unambiguous high-confidence token match in that church
      if (
        scoredCandidates.length === 1 &&
        scoredCandidates[0].score >= 1 &&
        qTokens.length >= 2 &&
        currentDetectedRole !== MemberType.VISITOR
      ) {
        const matched = scoredCandidates[0].member;
        const isAlreadyMarked =
          alreadyMarkedTodayIds.has(matched.id) || seenMemberIdsInPaste.has(matched.id);
        seenMemberIdsInPaste.add(matched.id);
        parsedItems.push({
          id: `paste-${idx}-${Date.now()}`,
          rawLine: extracted.name,
          status: isAlreadyMarked ? "ALREADY_MARKED" : "EXACT",
          detectedChurch: currentDetectedChurch,
          detectedRole: currentDetectedRole,
          selectedMemberId: matched.id,
          candidates,
          firstTimerName: extracted.name,
          firstTimerGender: extracted.gender,
          firstTimerPhone: extracted.phone,
          firstTimerLocation: extracted.location,
        });
        return;
      }

      if (candidates.length > 0 && currentDetectedRole !== MemberType.VISITOR) {
        parsedItems.push({
          id: `paste-${idx}-${Date.now()}`,
          rawLine: extracted.name,
          status: "CONFUSION",
          detectedChurch: currentDetectedChurch,
          detectedRole: currentDetectedRole,
          selectedMemberId: candidates[0].id,
          candidates,
          firstTimerName: extracted.name,
          firstTimerGender: extracted.gender,
          firstTimerPhone: extracted.phone,
          firstTimerLocation: extracted.location,
        });
        return;
      }

      parsedItems.push({
        id: `paste-${idx}-${Date.now()}`,
        rawLine: extracted.name,
        status: "FIRST_TIMER",
        detectedChurch: currentDetectedChurch,
        detectedRole:
          currentDetectedRole === MemberType.MEMBER
            ? MemberType.VISITOR
            : currentDetectedRole,
        selectedMemberId: undefined,
        candidates: [],
        firstTimerName: extracted.name,
        firstTimerGender: extracted.gender,
        firstTimerPhone: extracted.phone,
        firstTimerLocation: extracted.location,
      });
    });

    setSmartPasteItems(parsedItems);
    setSmartPasteStep("REVIEW");
  };

  const handleConfirmSmartPaste = async () => {
    if (isRecordingSmartPaste) return;
    setIsRecordingSmartPaste(true);
    try {
      const fallbackChurch: Church =
        fnfTargetChurch && availableChurches.includes(fnfTargetChurch)
          ? fnfTargetChurch
          : effectiveChurch && availableChurches.includes(effectiveChurch as Church)
          ? (effectiveChurch as Church)
          : currentUser?.assignedChurch &&
            availableChurches.includes(currentUser.assignedChurch as Church)
          ? (currentUser.assignedChurch as Church)
          : "UJ";
      const targetBranchId =
        activeBranchId && activeBranchId !== "ALL"
          ? activeBranchId
          : currentUser?.branchId || "";
      const targetZoneId = currentUser?.zoneId || "";
      const shouldCombine = isFnfCombined(data.settings);
      const joinDateIso = selectedDate
        ? `${selectedDate}T${new Date().toISOString().split("T")[1] || "09:00:00.000Z"}`
        : new Date().toISOString();

      const nextPresent = new Set(presentIds);
      const nextServiceMap = { ...serviceMap };
      const createdNewMembers: Member[] = [];
      const newlyMarkedByChurch = new Map<Church, Set<string>>();

      const addMarkedForChurch = (ch: Church, memberId: string) => {
        if (!newlyMarkedByChurch.has(ch)) newlyMarkedByChurch.set(ch, new Set());
        newlyMarkedByChurch.get(ch)!.add(memberId);
      };

      smartPasteItems.forEach((item) => {
        if (item.status === "SKIP" || item.status === "ALREADY_MARKED") return;
        const itemChurch: Church =
          item.detectedChurch && availableChurches.includes(item.detectedChurch)
            ? item.detectedChurch
            : fallbackChurch;

        if (
          (item.status === "EXACT" || item.status === "CONFUSION") &&
          item.selectedMemberId
        ) {
          const memberObj = data.members.find((m) => m.id === item.selectedMemberId);
          const resolvedChurch: Church =
            (memberObj?.assignedChurch as Church) &&
            availableChurches.includes(memberObj?.assignedChurch as Church)
              ? (memberObj!.assignedChurch as Church)
              : itemChurch;
          nextPresent.add(item.selectedMemberId);
          nextServiceMap[item.selectedMemberId] = currentService;
          addMarkedForChurch(resolvedChurch, item.selectedMemberId);
        } else if (item.status === "FIRST_TIMER" && item.firstTimerName.trim()) {
          const cleanName = sanitizeInput(item.firstTimerName).trim();
          const roleToAssign =
            item.detectedRole === MemberType.TEACHER
              ? MemberType.TEACHER
              : item.detectedRole === MemberType.FNF
              ? MemberType.FNF
              : shouldCombine
              ? MemberType.FNF
              : MemberType.VISITOR;

          const newMem: Member = {
            id: crypto.randomUUID(),
            name: cleanName,
            type: roleToAssign,
            previousType:
              item.detectedRole === MemberType.VISITOR ? MemberType.VISITOR : undefined,
            role: roleToAssign === MemberType.TEACHER ? "TEACHER" : "NONE",
            assignedChurch: itemChurch,
            passcode: "",
            status: MemberStatus.ACTIVE,
            gender: item.firstTimerGender || determineGenderByName(cleanName),
            parentPhone: sanitizeInput(item.firstTimerPhone).trim() || undefined,
            phone: sanitizeInput(item.firstTimerPhone).trim() || undefined,
            address: sanitizeInput(item.firstTimerLocation).trim() || undefined,
            branchId: targetBranchId,
            zoneId: targetZoneId,
            assignedTeacherId: undefined,
            joinedDate: joinDateIso,
            addedAt: Date.now(),
          };
          createdNewMembers.push(newMem);
          nextPresent.add(newMem.id);
          nextServiceMap[newMem.id] = currentService;
          addMarkedForChurch(itemChurch, newMem.id);
        }
      });

      setPresentIds(nextPresent);
      setServiceMap(nextServiceMap);
      saveDraft(nextPresent, punctualIds, nextServiceMap);

      setIsSmartPasteOpen(false);
      setSmartPasteRawText("");
      setSmartPasteItems([]);
      setSmartPasteStep("INPUT");
      setIsRecordingSmartPaste(false);

      if (createdNewMembers.length > 0) {
        await addMembers(createdNewMembers);
      }

      // Save directly for every church affected by the pasted list (including both Members and Shepherds)
      const recordsToSave: AttendanceRecord[] = [];
      newlyMarkedByChurch.forEach((memberIdsSet, churchId) => {
        if (memberIdsSet.size === 0) return;
        const existingRecord = (data.attendance || []).find(
          (r) =>
            r.date === selectedDate &&
            r.churchId === churchId &&
            matchesScope(r, activeBranchId, data.settings?.organization, data.members)
        );
        const mergedPresent = Array.from(
          new Set([...(existingRecord?.presentMemberIds || []), ...Array.from(memberIdsSet)])
        );
        const mergedServiceMap: Record<string, ServiceType> = {
          ...(existingRecord?.serviceMap || {}),
        };
        memberIdsSet.forEach((id) => {
          mergedServiceMap[id] = nextServiceMap[id] || currentService;
        });

        recordsToSave.push({
          id: existingRecord?.id || `${selectedDate}_${churchId}`,
          date: selectedDate,
          churchId,
          branchId:
            existingRecord?.branchId ||
            (activeBranchId && activeBranchId !== "ALL" ? activeBranchId : currentUser.branchId) ||
            undefined,
          presentMemberIds: mergedPresent,
          punctualMemberIds: existingRecord?.punctualMemberIds || [],
          serviceMap: mergedServiceMap,
          eventName: existingRecord?.eventName || specialEventName || undefined,
          attendanceType: isWednesday(selectedDate) ? "CELL" : "SUNDAY",
          lastUpdated: Date.now(),
        });
      });

      if (recordsToSave.length > 0) {
        await saveAttendance(recordsToSave[0].id, recordsToSave);
        onUpdate();
      } else {
        await confirmSave(nextPresent, nextServiceMap, createdNewMembers);
      }
    } catch (err) {
      console.error("Smart paste attendance error:", err);
      setIsRecordingSmartPaste(false);
    }
  };

  // --- LIST GENERATION ---
  let membersToList: Member[] = [];
  const targetChurches = getRelevantBranches(effectiveChurch, attendanceMode);

  const canSeeAdminShepherds = isTrueAdminLogin(currentUser);

  if (attendanceMode === "STAFF") {
    membersToList = (data.members || []).filter(
      (m) =>
        matchesScope(m, activeBranchId, data.settings?.organization) &&
        [MemberStatus.ACTIVE, MemberStatus.INCONSISTENT, MemberStatus.NOT_ACTIVE].includes(m.status) &&
        (targetChurches.includes(m.assignedChurch as Church) || m.assignedChurch === "All" || m.assignedChurch === "CM" || !m.assignedChurch) &&
        isStaffOrTeacher(m) &&
        (canSeeAdminShepherds || !isAdminAccount(m)),
    );
  } else {
    membersToList = (data.members || []).filter(
      (m) =>
        matchesScope(m, activeBranchId, data.settings?.organization) &&
        [MemberStatus.ACTIVE, MemberStatus.NOT_ACTIVE, MemberStatus.INCONSISTENT].includes(m.status) &&
        targetChurches.includes(m.assignedChurch as Church) &&
        !isStaffOrTeacher(m),
    );
  }

  const availableShepherdsForAttendance = useMemo(() => {
    return (data.members || []).filter(
      (m) =>
        matchesScope(m, activeBranchId, data.settings?.organization) &&
        isStaffOrTeacher(m) &&
        (canSeeAdminShepherds || !isAdminAccount(m)) &&
        m.status !== MemberStatus.ARCHIVED &&
        m.status !== MemberStatus.TRANSFERRED &&
        (targetChurches.includes(m.assignedChurch as Church) ||
          m.assignedChurch === effectiveChurch ||
          effectiveChurch === "All" ||
          effectiveChurch === "CM")
    );
  }, [data.members, activeBranchId, data.settings?.organization, targetChurches, effectiveChurch, canSeeAdminShepherds]);

  useEffect(() => {
    if (
      selectedShepherdFilter !== "ALL" &&
      selectedShepherdFilter !== "UNASSIGNED" &&
      !availableShepherdsForAttendance.some((s) => s.id === selectedShepherdFilter)
    ) {
      setSelectedShepherdFilter("ALL");
    }
  }, [availableShepherdsForAttendance, selectedShepherdFilter]);

  const filteredMembers = membersToList.filter((m) => {
    const matchesSearch = m.name
      .toLowerCase()
      .includes(searchTerm.toLowerCase());
    const matchesType =
      filterType === "All" ||
      (filterType === MemberType.FNF
        ? isFnfMember(m, data.settings)
        : filterType === MemberType.VISITOR
        ? isVisitorMember(m, data.settings)
        : m.type === filterType);

    const matchesShepherd =
      attendanceMode !== "MEMBERS" ||
      selectedShepherdFilter === "ALL" ||
      (selectedShepherdFilter === "UNASSIGNED"
        ? !m.assignedTeacherId
        : m.assignedTeacherId === selectedShepherdFilter);

    // --- SPECIAL LOGIC: HIDE JOY ATTENDEES IN ENLARGEMENT VIEW ---
    if (attendanceMode === "MEMBERS" && currentService === "ENLARGEMENT") {
      // If the member is already marked as 'JOY' in the current map, hide them.
      if (serviceMap[m.id] === "JOY") {
        return false;
      }
    }

    return matchesSearch && matchesType && matchesShepherd;
  });

  const sortedMembers = [...filteredMembers].sort((a, b) => {
    if (isCombinedView && a.assignedChurch !== b.assignedChurch) {
      return a.assignedChurch.localeCompare(b.assignedChurch);
    }
    if (a.transferPendingDate && !b.transferPendingDate) return -1;
    if (!a.transferPendingDate && b.transferPendingDate) return 1;

    // We no longer sort by present/punctual status dynamically to prevent the
    // UI from jumping around and losing scroll position while taking attendance.
    return a.name.localeCompare(b.name);
  });

  // Calculate hidden count to show user
  const hiddenJoyCount =
    attendanceMode === "MEMBERS" && currentService === "ENLARGEMENT"
      ? membersToList.filter((m) => serviceMap[m.id] === "JOY").length
      : 0;

  // Helper to check if a member matches a specific status/type tab
  const matchesStatusFilter = (m: Member, targetFilter: MemberType | string) => {
    if (targetFilter === "All") return true;
    if (targetFilter === MemberType.FNF) return isFnfMember(m, data.settings);
    if (targetFilter === MemberType.VISITOR) return isVisitorMember(m, data.settings);
    return m.type === targetFilter;
  };

  // Exact count recorded for the active status filter (or total attendance when 'All' is selected)
  const totalSavedInState = useMemo(() => {
    const presentInCurrentScope = membersToList.filter((m) => presentIds.has(m.id));
    if (filterType === "All") {
      return presentInCurrentScope.length;
    }
    return presentInCurrentScope.filter((m) => matchesStatusFilter(m, filterType)).length;
  }, [membersToList, presentIds, filterType, data.settings]);

  // Total punctual for current service
  const punctualForCurrentService = [...punctualIds].filter(
    (pid) => (serviceMap[pid] || "JOY") === currentService,
  ).length;

  // Leaderboard Calc
  const leaderboardData = useMemo(() => {
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    let relevantRecords = data.attendance.filter((r) => {
      const rDate = new Date(r.date);

      let isTimeMatch = false;
      if (
        leaderboardTimeframe === "ALL_TIME" ||
        leaderboardTimeframe === "CM"
      ) {
        isTimeMatch = true;
      } else if (leaderboardTimeframe === "2_WEEKS") {
        const twoWeeksAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
        isTimeMatch =
          rDate.getTime() >= twoWeeksAgo.getTime() &&
          rDate.getTime() <= now.getTime();
      } else if (leaderboardTimeframe === "MONTH") {
        isTimeMatch =
          rDate.getMonth() === currentMonth &&
          rDate.getFullYear() === currentYear;
      } else if (leaderboardTimeframe === "QUARTER") {
        const currentQuarter = Math.floor(currentMonth / 3);
        const rQuarter = Math.floor(rDate.getMonth() / 3);
        isTimeMatch =
          rQuarter === currentQuarter && rDate.getFullYear() === currentYear;
      }

      const isChurchMatch = isCombinedView
        ? true
        : r.churchId === effectiveChurch;
      return isChurchMatch && isTimeMatch;
    });

    const scores: Record<string, number> = {};
    relevantRecords.forEach((r) => {
      r.punctualMemberIds?.forEach((id) => {
        const m = data.members.find((mem) => mem.id === id);
        if (m) {
          const isStaff = isStaffOrTeacher(m);
          if (
            (attendanceMode === "STAFF" && isStaff) ||
            (attendanceMode === "MEMBERS" && !isStaff)
          ) {
            scores[id] = (scores[id] || 0) + 1;
          }
        }
      });
    });

    return Object.entries(scores)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 10)
      .map(([id, score], index) => ({
        rank: index + 1,
        id,
        name: data.members.find((mem) => mem.id === id)?.name || "Unknown",
        count: score,
      }));
  }, [
    data.attendance,
    effectiveChurch,
    attendanceMode,
    leaderboardTimeframe,
    data.members,
    isCombinedView,
  ]);

  const churchOptions = useMemo(() => {
    const base = [...availableChurches];
    if (attendanceMode === "STAFF") return ["All", "CM", ...base];
    return base;
  }, [attendanceMode, availableChurches]);

  return (
    <div className="flex flex-col h-[calc(100dvh-130px)] md:h-[calc(100vh-140px)] relative overflow-hidden pb-2 md:pb-0">
      {/* 1. TOP BAR (Static & Sticky) */}
      <div className="shrink-0 space-y-2 z-20 pb-2 bg-slate-50/95 backdrop-blur-xs sticky top-0">
        {prefillNotice && isSundayDate && (
          <div className="flex items-center justify-between gap-2 px-3.5 py-2 bg-indigo-50 border border-indigo-200 rounded-xl text-xs text-indigo-900 animate-in fade-in">
            <div className="flex items-center gap-2 min-w-0">
              <ClipboardCheck size={14} className="text-indigo-600 shrink-0" />
              <span className="font-semibold truncate">
                Prefilled <strong className="font-extrabold">{prefillNotice.count}</strong> from the past {prefillNotice.periodLabel}. Review and save.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setPresentIds(new Set());
                setPunctualIds(new Set());
                setServiceMap({});
                setPrefillNotice(null);
              }}
              className="px-2.5 py-1 bg-white hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg font-bold text-[11px] shrink-0 transition-colors"
            >
              Clear
            </button>
          </div>
        )}
        {/* Day-Aware Service Display */}
        {isSundayDate && attendanceMode === "MEMBERS" && (effectiveChurch !== "CM" || isCombinedView) && (
          <div className="flex bg-white rounded-2xl p-1.5 shadow-sm border border-slate-100 mb-1 overflow-x-auto hide-scrollbar gap-1">
            <button
              onClick={() => setCurrentService("JOY")}
              className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-2 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${currentService === "JOY" ? "bg-amber-100 text-amber-700 shadow-sm" : "text-slate-400 hover:bg-slate-50"}`}
            >
              <Sun
                size={16}
                fill={currentService === "JOY" ? "currentColor" : "none"}
              />{" "}
              Joy Service
            </button>
            <button
              onClick={() => setCurrentService("ENLARGEMENT")}
              className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-2 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${currentService === "ENLARGEMENT" ? "bg-sky-100 text-sky-700 shadow-sm" : "text-slate-400 hover:bg-slate-50"}`}
            >
              <Zap
                size={16}
                fill={
                  currentService === "ENLARGEMENT" ? "currentColor" : "none"
                }
              />{" "}
              Enlargement
            </button>
            <button
              onClick={() => setCurrentService("SPECIAL")}
              className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-2 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${currentService === "SPECIAL" ? "bg-purple-100 text-purple-700 shadow-sm" : "text-slate-400 hover:bg-slate-50"}`}
            >
              <Crown
                size={16}
                fill={currentService === "SPECIAL" ? "currentColor" : "none"}
              />{" "}
              Special
            </button>
          </div>
        )}

        {isWednesdayDate && (() => {
          const activeVenuesToday = Array.from(
            new Set(
              Object.entries(lcVenueMap)
                .filter(([id, v]) => presentIds.has(id) && v.trim())
                .map(([, v]) => v.trim()),
            ),
          );

          return (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-3.5 py-2.5 rounded-2xl text-xs font-bold mb-1 shadow-2xs flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 min-w-0">
                <MapPin size={15} className="text-emerald-600 shrink-0" />
                <div className="min-w-0">
                  <div className="truncate">LC Live: Wednesday Shepherds Meeting</div>
                  <div className="text-[11px] font-medium text-emerald-700/90">
                    Tap a shepherd's name to record attendance and select or enter their LC venue.
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {activeVenuesToday.length > 0 && (
                  <span className="text-[10px] bg-white text-emerald-800 border border-emerald-200 px-2.5 py-0.5 rounded-full font-extrabold">
                    {activeVenuesToday.length} {activeVenuesToday.length === 1 ? "Venue" : "Venues"} Recorded
                  </span>
                )}
                <span className="text-[10px] bg-emerald-600 text-white px-2.5 py-0.5 rounded-full font-black uppercase tracking-wider">
                  Shepherds Only
                </span>
              </div>
            </div>
          );
        })()}

        {isDynamicSpecialDate && (
          <div className="flex items-center justify-between bg-purple-50 border border-purple-200 text-purple-900 px-3.5 py-2 rounded-2xl text-xs font-bold mb-1 shadow-2xs">
            <div className="flex items-center gap-2 truncate">
              <Crown size={16} className="text-purple-600 shrink-0" />
              <span className="truncate">
                Special Program: <strong className="text-purple-950 font-black">{specialEventName || "(Name asked on save)"}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowEventModal(true)}
              className="text-[11px] bg-purple-600 hover:bg-purple-700 text-white px-2.5 py-1 rounded-xl font-bold transition-all shadow-xs shrink-0"
            >
              {specialEventName ? "Edit Event" : "Set Name"}
            </button>
          </div>
        )}

        {/* Row 1: Main Controls */}
        <div className="bg-white rounded-3xl p-2.5 sm:p-3 md:p-4 shadow-sm border border-slate-100 flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-2.5">
          <div className="flex flex-wrap justify-between items-center gap-2">
            {/* Members vs Shepherds Mode Toggle (Accessible on all screen sizes) */}
            <div className="flex bg-slate-100 p-1 rounded-2xl shrink-0 border border-slate-200/60 shadow-2xs">
              {canAccessChildrenAttendance && (
              <button
                type="button"
                onClick={() => {
                  setAttendanceMode("MEMBERS");
                  setFilterType("All");
                }}
                className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${attendanceMode === "MEMBERS" ? "bg-white shadow-xs text-indigo-700" : "text-slate-500 hover:text-slate-700"}`}
              >
                <Users size={13} className={attendanceMode === "MEMBERS" ? "text-indigo-600" : "text-slate-400"} />
                <span>Members</span>
              </button>
              )}
              {canAccessStaffAttendance && (
              <button
                type="button"
                onClick={() => {
                  setAttendanceMode("STAFF");
                  setFilterType("All");
                }}
                className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${attendanceMode === "STAFF" ? "bg-purple-600 text-white shadow-xs" : "text-slate-500 hover:text-slate-700"}`}
              >
                <UserCheck size={13} className={attendanceMode === "STAFF" ? "text-white" : "text-slate-400"} />
                <span>Shepherds</span>
              </button>
              )}
            </div>

            {/* Quick Action Buttons on mobile (resized cleanly to fit all mobile screens) */}
            <div className="flex lg:hidden flex-wrap items-center justify-end gap-1.5 ml-auto">
              {enablePunctuality && (
                <button
                  type="button"
                  onClick={() => setShowLeaderboard(true)}
                  className="p-2 text-amber-600 bg-amber-50 rounded-xl hover:bg-amber-100 transition-colors border border-amber-200 shrink-0"
                  title="Leaderboard"
                >
                  <Trophy size={15} />
                </button>
              )}

              {attendanceMode === "MEMBERS" && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setSmartPasteStep("INPUT");
                      setIsSmartPasteOpen(true);
                    }}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-purple-700 bg-purple-50 rounded-xl hover:bg-purple-100 transition-colors border border-purple-200 shrink-0"
                    title="Paste Attendance List"
                  >
                    <ClipboardPaste size={14} />
                    <span>Paste</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAddingFNF(!isAddingFNF)}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-indigo-700 bg-indigo-50 rounded-xl hover:bg-indigo-100 transition-colors border border-indigo-200 shrink-0"
                    title="Add First Timer or FNF"
                  >
                    <UserPlus size={14} />
                    <span>+ New</span>
                  </button>
                </>
              )}

              <button
                onClick={handleSave}
                disabled={isSaving}
                className={`flex items-center justify-center gap-1 px-2.5 sm:px-3 py-1.5 text-xs font-bold text-white rounded-xl transition-all active:scale-95 shrink-0 ${successMsg && !successMsg.includes("Error")
                  ? "bg-emerald-600 shadow-md shadow-emerald-200"
                  : "bg-indigo-600 hover:bg-indigo-700 shadow-md shadow-indigo-200 disabled:opacity-70"
                  }`}
              >
                {successMsg && !successMsg.includes("Error") ? (
                  <Check size={13} />
                ) : (
                  <Save size={13} />
                )}
                <span>{isSaving ? "Saving..." : successMsg && !successMsg.includes("Error") ? "Saved!" : "Save"}</span>
                <span className="bg-white/20 px-1 py-0.5 rounded text-[10px] font-mono">
                  {totalSavedInState}
                </span>
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="flex items-center gap-2 flex-1">
              {canFilterChurch && (
                <div className="relative flex-1 sm:w-44 shrink-0">
                  <div className="absolute inset-y-0 left-0 flex items-center pl-2.5 pointer-events-none text-indigo-600">
                    <Crown size={15} />
                  </div>
                  <select
                    value={internalChurchFilter}
                    onChange={(e) =>
                      setInternalChurchFilter(
                        e.target.value as Church | "COMBINED",
                      )
                    }
                    aria-label="Filter Church"
                    className="w-full bg-indigo-50 border border-indigo-200 text-indigo-950 text-xs sm:text-sm font-bold rounded-xl focus:ring-2 focus:ring-indigo-500 focus:outline-none block pl-8 pr-3 py-2.5 appearance-none cursor-pointer"
                  >
                    <option value="COMBINED">All Churches</option>
                    {availableChurches.map((church) => (
                      <option key={church} value={church}>
                        {CHURCH_DISPLAY_NAMES[church] || church}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="relative flex-1 min-w-[120px]">
                <div className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none text-slate-400">
                  <Calendar size={15} />
                </div>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="bg-slate-50 border border-slate-200 text-slate-800 text-xs sm:text-sm font-semibold rounded-xl focus:ring-2 focus:ring-indigo-500 focus:outline-none block w-full pl-8 pr-2 py-2.5 appearance-none cursor-pointer"
                />
              </div>
            </div>

            {/* Desktop Actions */}
            <div className="hidden lg:flex items-center gap-2">
              {enablePunctuality && (
                <div
                  className="flex items-center gap-1 px-2.5 py-2.5 bg-amber-50 text-amber-700 rounded-xl border border-amber-200 shrink-0 font-bold text-xs sm:text-sm"
                  title="Punctual for current service"
                >
                  <Trophy size={15} className="text-amber-500" />
                  <span>{punctualForCurrentService}</span>
                  <span className="text-[11px] font-medium text-amber-600">
                    Punctual
                  </span>
                </div>
              )}

              {enablePunctuality && (
                <button
                  type="button"
                  onClick={() => setShowLeaderboard(true)}
                  className="p-2.5 text-amber-600 bg-amber-50 rounded-xl hover:bg-amber-100 transition-colors border border-amber-200 shrink-0"
                  title="Leaderboard"
                >
                  <Trophy size={18} />
                </button>
              )}

              {attendanceMode === "MEMBERS" && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setSmartPasteStep("INPUT");
                      setIsSmartPasteOpen(true);
                    }}
                    className="flex items-center gap-1.5 px-3 py-2.5 text-xs font-bold text-purple-700 bg-purple-50 rounded-xl hover:bg-purple-100 transition-colors border border-purple-200 shrink-0"
                    title="Paste a list of children to match and record attendance"
                  >
                    <ClipboardPaste size={16} />
                    <span>Paste List</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAddingFNF(!isAddingFNF)}
                    className="flex items-center gap-1.5 px-3 py-2.5 text-xs font-bold text-indigo-700 bg-indigo-50 rounded-xl hover:bg-indigo-100 transition-colors border border-indigo-200 shrink-0"
                    title="Add First Timer or FNF with contact, location & gender"
                  >
                    <UserPlus size={16} />
                    <span>+ First Timer</span>
                  </button>
                </>
              )}

              <button
                onClick={handleSave}
                disabled={isSaving}
                className={`flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-white rounded-xl transition-all active:scale-95 shrink-0 ${successMsg && !successMsg.includes("Error")
                  ? "bg-emerald-600 shadow-md shadow-emerald-200"
                  : "bg-indigo-600 hover:bg-indigo-700 shadow-md shadow-indigo-200 disabled:opacity-70"
                  }`}
              >
                {successMsg && !successMsg.includes("Error") ? (
                  <Check size={16} />
                ) : (
                  <Save size={16} />
                )}
                <span>
                  {isSaving ? "Saving..." : successMsg && !successMsg.includes("Error") ? "Saved!" : "Save"}
                </span>
                <span className="bg-white/20 px-1.5 py-0.5 rounded text-[11px] font-mono">
                  {totalSavedInState}
                </span>
              </button>
            </div>
          </div>
        </div>



        {/* Row 2: Search & Filters */}
        <div className="bg-white/80 backdrop-blur-md rounded-2xl md:rounded-3xl p-2 shadow-sm border border-slate-100">
          <div className="flex flex-col gap-2">
            <div className="relative">
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                size={16}
              />
              <input
                type="text"
                className="w-full pl-9 pr-24 py-2 bg-transparent border-none text-sm focus:ring-0 placeholder:text-slate-400"
                placeholder={`Search ${filteredMembers.length} names...`}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
              <button
                onClick={() => {
                  setIsBulkMode(!isBulkMode);
                  if (isBulkMode) setBulkSelectedIds(new Set());
                }}
                className={`absolute right-2 top-1/2 -translate-y-1/2 px-2 py-1 rounded text-[10px] font-bold ${isBulkMode ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-500 hover:bg-slate-200"}`}
              >
                {isBulkMode ? "Cancel Bulk" : "Bulk Check-In"}
              </button>
            </div>

            <SmoothHorizontalMenu
              storageKey="attendance_filter_bar"
              activeId={filterType}
              className="flex gap-2 overflow-x-auto pb-1 px-1 hide-scrollbar items-center"
            >
              {canFilterChurch && (
                <div className="flex items-center gap-1 pr-2 border-r border-slate-200 mr-1 shrink-0">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mr-1 hidden sm:inline">
                    Church:
                  </span>
                  <button
                    type="button"
                    onClick={() => setInternalChurchFilter("COMBINED")}
                    className={`px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap transition-all ${internalChurchFilter === "COMBINED"
                      ? "bg-indigo-600 text-white shadow-xs"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                  >
                    All
                  </button>
                  {availableChurches.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setInternalChurchFilter(c as Church)}
                      className={`px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap transition-all border ${internalChurchFilter === c
                        ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                        : "bg-white border-slate-200 text-slate-600 hover:border-slate-300"
                        }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              )}

              <button
                data-menu-id="All"
                onClick={() => setFilterType("All")}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-colors ${filterType === "All" ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
              >
                All Status ({membersToList.filter((m) => presentIds.has(m.id)).length})
              </button>
              {(attendanceMode === "STAFF"
                ? [
                    MemberType.TEACHER,
                    MemberType.PASTOR,
                    MemberType.REV,
                    MemberType.BISHOP,
                    MemberType.HELPER,
                    MemberType.VOLUNTEER,
                  ]
                : isFnfCombined(data.settings)
                ? [
                    MemberType.MEMBER,
                    MemberType.FNF,
                  ]
                : [
                    MemberType.MEMBER,
                    MemberType.FNF,
                    MemberType.VISITOR,
                  ]
              )
                .filter((type) => membersToList.some((m) => matchesStatusFilter(m, type)))
                .map((type) => {
                const statusPresentCount = membersToList.filter(
                  (m) => presentIds.has(m.id) && matchesStatusFilter(m, type)
                ).length;
                const statusTotalCount = membersToList.filter(
                  (m) => matchesStatusFilter(m, type)
                ).length;
                const label =
                  type === MemberType.FNF
                    ? "FNF"
                    : type === MemberType.VISITOR
                    ? "First Timers"
                    : type === MemberType.TEACHER
                    ? "Shepherd"
                    : type;
                return (
                  <button
                    key={type}
                    data-menu-id={type}
                    onClick={() => setFilterType(type)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-colors border ${filterType === type ? "bg-indigo-600 text-white border-indigo-600" : "bg-white border-slate-200 text-slate-500 hover:border-slate-300"}`}
                  >
                    {label} ({statusPresentCount}/{statusTotalCount})
                  </button>
                );
              })}

              {attendanceMode === "MEMBERS" && (
                <div className="flex items-center gap-1.5 bg-purple-50 border border-purple-200 px-3 py-1 rounded-full text-xs font-bold text-purple-900 shadow-2xs">
                  <UserCheck size={13} className="text-purple-600 shrink-0" />
                  <span className="text-[11px] text-purple-600 font-semibold">Shepherd:</span>
                  <select
                    value={selectedShepherdFilter}
                    onChange={(e) => setSelectedShepherdFilter(e.target.value)}
                    className="bg-transparent text-purple-900 font-bold focus:outline-none cursor-pointer pr-1 text-xs"
                  >
                    <option value="ALL">
                      All Shepherds {effectiveChurch && effectiveChurch !== "All" && effectiveChurch !== "CM" ? `(${effectiveChurch})` : ""}
                    </option>
                    <option value="UNASSIGNED">Unassigned Only</option>
                    {availableShepherdsForAttendance.map((shepherd) => {
                      const count = membersToList.filter((m) => m.assignedTeacherId === shepherd.id).length;
                      return (
                        <option key={shepherd.id} value={shepherd.id}>
                          {formatMemberDisplayName(shepherd)} ({count})
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}
            </SmoothHorizontalMenu>
          </div>
        </div>
      </div>

      {hiddenJoyCount > 0 && (
        <div className="mx-2 mb-2 px-4 py-2 bg-amber-50 border border-amber-100 rounded-xl flex items-center justify-between animate-in fade-in slide-in-from-top-1">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-700">
            <Filter size={14} />
            <span>Hiding {hiddenJoyCount} members present for Joy Service</span>
          </div>
          <button
            onClick={() => setCurrentService("JOY")}
            className="text-[10px] font-bold bg-white px-2 py-1 rounded border border-amber-200 text-amber-600 hover:bg-amber-100"
          >
            View Joy List
          </button>
        </div>
      )}

      {isAddingFNF && (
        <ModalPortal onClose={() => setIsAddingFNF(false)}>
          <div className="bg-white w-full max-w-lg max-h-[88dvh] overflow-y-auto rounded-3xl shadow-2xl p-4 sm:p-6 animate-in zoom-in-95 relative border border-slate-100">
            <button
              onClick={() => setIsAddingFNF(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 transition-colors p-1 rounded-full hover:bg-slate-100"
              title="Close"
            >
              <X size={18} />
            </button>

            <h3 className="text-lg font-bold text-slate-800 mb-1 flex items-center gap-2">
              <UserPlus className="text-indigo-600" size={22} />
              Add First Timer / FNF
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Register First Timers (with Gender, Parent Contact Number and Location for reporting) and mark them present for {formatDateDDMMYYYY(selectedDate)}.
            </p>

            <div className="space-y-3 mb-4">
              {firstTimerEntries.map((entry, index) => (
                <div
                  key={index}
                  className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-2.5 relative"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600">
                      Child #{index + 1}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const updated = [...firstTimerEntries];
                          updated[index] = {
                            ...updated[index],
                            roleType:
                              updated[index].roleType === MemberType.VISITOR
                                ? MemberType.FNF
                                : MemberType.VISITOR,
                          };
                          setFirstTimerEntries(updated);
                        }}
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md border transition-colors ${
                          entry.roleType === MemberType.VISITOR
                            ? "bg-orange-50 text-orange-700 border-orange-200"
                            : "bg-teal-50 text-teal-700 border-teal-200"
                        }`}
                      >
                        {entry.roleType === MemberType.VISITOR ? "First Timer" : "FNF"}
                      </button>
                      {firstTimerEntries.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            setFirstTimerEntries(
                              firstTimerEntries.filter((_, i) => i !== index)
                            );
                          }}
                          className="p-1 text-rose-500 hover:bg-rose-50 rounded-lg transition-colors"
                          title="Remove entry"
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Name & Gender Row */}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Full Name *"
                      value={entry.name}
                      onChange={(e) => {
                        const val = e.target.value;
                        const updated = [...firstTimerEntries];
                        const inferred = determineGenderByName(val);
                        updated[index] = {
                          ...updated[index],
                          name: val,
                          gender:
                            inferred === "FEMALE" || inferred === "MALE"
                              ? inferred
                              : updated[index].gender,
                        };
                        setFirstTimerEntries(updated);
                      }}
                      className="flex-1 p-2.5 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:outline-none font-semibold text-slate-800 bg-white placeholder:text-slate-400 text-xs"
                      autoFocus={index === firstTimerEntries.length - 1}
                    />
                    <div className="flex bg-white border border-slate-200 rounded-xl p-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          const updated = [...firstTimerEntries];
                          updated[index] = { ...updated[index], gender: "MALE" };
                          setFirstTimerEntries(updated);
                        }}
                        className={`px-2.5 py-1.5 rounded-lg text-[10px] font-extrabold transition-all ${
                          entry.gender === "MALE"
                            ? "bg-blue-600 text-white shadow-2xs"
                            : "text-slate-500 hover:text-slate-700"
                        }`}
                      >
                        Male
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const updated = [...firstTimerEntries];
                          updated[index] = { ...updated[index], gender: "FEMALE" };
                          setFirstTimerEntries(updated);
                        }}
                        className={`px-2.5 py-1.5 rounded-lg text-[10px] font-extrabold transition-all ${
                          entry.gender === "FEMALE"
                            ? "bg-pink-600 text-white shadow-2xs"
                            : "text-slate-500 hover:text-slate-700"
                        }`}
                      >
                        Female
                      </button>
                    </div>
                  </div>

                  {/* Parent Contact & Location Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="relative">
                      <Phone
                        size={13}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                      />
                      <input
                        type="tel"
                        placeholder="Parent Contact Number"
                        value={entry.parentPhone}
                        onChange={(e) => {
                          const updated = [...firstTimerEntries];
                          updated[index] = {
                            ...updated[index],
                            parentPhone: e.target.value,
                          };
                          setFirstTimerEntries(updated);
                        }}
                        className="w-full pl-8 pr-2.5 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs font-medium text-slate-700 bg-white placeholder:text-slate-400"
                      />
                    </div>
                    <div className="relative">
                      <MapPin
                        size={13}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                      />
                      <input
                        type="text"
                        placeholder="Location / Residence"
                        value={entry.address}
                        onChange={(e) => {
                          const updated = [...firstTimerEntries];
                          updated[index] = {
                            ...updated[index],
                            address: e.target.value,
                          };
                          setFirstTimerEntries(updated);
                        }}
                        className="w-full pl-8 pr-2.5 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs font-medium text-slate-700 bg-white placeholder:text-slate-400"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() =>
                setFirstTimerEntries([
                  ...firstTimerEntries,
                  {
                    name: "",
                    gender: "MALE",
                    parentPhone: "",
                    address: "",
                    roleType: MemberType.VISITOR,
                  },
                ])
              }
              className="w-full py-2.5 mb-4 text-xs font-bold text-indigo-600 border border-indigo-200 border-dashed hover:bg-indigo-50 rounded-xl transition-colors flex items-center justify-center gap-1.5"
            >
              <Plus size={15} />
              Add Another First Timer
            </button>

            {/* Auto-assigned Profile Details */}
            <div className="bg-indigo-50/70 border border-indigo-100/80 rounded-2xl p-3 mb-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium">Assigned Church:</span>
                <select
                  value={fnfTargetChurch}
                  onChange={(e) => setFnfTargetChurch(e.target.value as Church)}
                  className="font-extrabold text-indigo-700 bg-white px-2.5 py-1 rounded-lg border border-indigo-200 text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none cursor-pointer"
                >
                  {availableChurches.map((c) => (
                    <option key={c} value={c}>
                      {CHURCH_DISPLAY_NAMES[c] || c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium">Service Marked:</span>
                <span className="font-bold text-indigo-700">{currentService}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium">Auto-Promotion Rule:</span>
                <span className="font-semibold text-emerald-700 text-[11px]">
                  2nd attendance → Auto-changes to FNF
                </span>
              </div>
            </div>

            <div className="flex gap-2">
              <button
                onClick={() => setIsAddingFNF(false)}
                className="flex-1 py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-sm font-bold transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleAddFNF}
                disabled={validFirstTimerEntries.length === 0 || isSubmittingVisitor}
                className="flex-1 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-sm font-bold transition-colors shadow-lg shadow-indigo-100 flex items-center justify-center gap-1.5"
              >
                {isSubmittingVisitor ? (
                  "Adding and Marking..."
                ) : validFirstTimerEntries.length > 1 ? (
                  `Add and Mark ${validFirstTimerEntries.length} Present`
                ) : (
                  "Add and Mark Present"
                )}
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* SMART PASTE ATTENDANCE POP MODAL (For App Heads and Users) */}
      {isSmartPasteOpen && (
        <ModalPortal onClose={() => setIsSmartPasteOpen(false)}>
          <div className="bg-white w-full max-w-2xl max-h-[88dvh] flex flex-col rounded-3xl shadow-2xl overflow-hidden animate-in zoom-in-95 border border-slate-100">
            {/* Header */}
            <div className="px-4 py-3.5 sm:px-6 sm:py-4 bg-gradient-to-r from-purple-600 to-indigo-600 text-white flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 bg-white/15 rounded-xl shrink-0">
                  <ClipboardPaste size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-extrabold text-sm sm:text-base leading-tight truncate">
                    Smart Paste Attendance
                  </h3>
                  <p className="text-[11px] text-purple-100 font-medium truncate">
                    {formatDateDDMMYYYY(selectedDate)} ({currentService}) • Headings set church and category automatically
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsSmartPasteOpen(false)}
                className="p-1.5 text-white/80 hover:text-white hover:bg-white/10 rounded-full transition-colors shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div className="p-3.5 sm:p-5 overflow-y-auto flex-1 space-y-3.5">
              {smartPasteStep === "INPUT" ? (
                <>
                  <div className="grid grid-cols-2 gap-2.5 bg-slate-50 p-3 rounded-2xl border border-slate-200/70">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1 truncate">
                        Default Church
                      </label>
                      <select
                        value={fnfTargetChurch}
                        onChange={(e) => setFnfTargetChurch(e.target.value as Church)}
                        className="w-full p-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                      >
                        {availableChurches.map((c) => (
                          <option key={c} value={c}>
                            {CHURCH_DISPLAY_NAMES[c] || c} Church
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1 truncate">
                        Service Session
                      </label>
                      <select
                        value={currentService}
                        onChange={(e) => setCurrentService(e.target.value as ServiceType)}
                        className="w-full p-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                      >
                        <option value="JOY">Joy Service</option>
                        <option value="ENLARGEMENT">Enlargement Service</option>
                        <option value="SPECIAL">Special Service</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-2">
                        <label className="block text-xs font-bold text-slate-700">
                          Paste Structured Attendance List
                        </label>
                        {hiSundayOps.enableVoiceCheckIn && (
                          <button
                            type="button"
                            onClick={handleVoiceDictatePaste}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all inline-flex items-center gap-1 ${
                              isVoiceListening
                                ? "bg-rose-600 text-white border-rose-600 animate-pulse"
                                : "bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100"
                            }`}
                            title="Speak names aloud to fill the attendance list"
                          >
                            <Mic size={12} />
                            <span>{isVoiceListening ? "Listening..." : "Dictate"}</span>
                          </button>
                        )}
                      </div>
                      {/* Fun 1-Tap Quick Heading Tags */}
                      <div className="flex flex-wrap items-center gap-1">
                        {[
                          { label: `+ ${fnfTargetChurch} Church`, text: `${fnfTargetChurch} Church Attendance\n` },
                          { label: "+ Members", text: "Members\n" },
                          { label: "+ FNFs", text: "Fnfs\n" },
                          { label: "+ First Timers", text: "First timers\n" },
                          { label: "+ Teachers", text: "Teachers\n" },
                        ].map((tag) => (
                          <button
                            key={tag.label}
                            type="button"
                            onClick={() =>
                              setSmartPasteRawText((prev) =>
                                prev ? `${prev.replace(/\s*$/, "\n\n")}${tag.text}` : tag.text
                              )
                            }
                            className="px-2 py-0.5 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-[10px] font-bold transition-colors"
                          >
                            {tag.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-500 mb-2 leading-relaxed">
                      Headings like <strong>I, K, LJ, UJ Church Attendance</strong> and <strong>Members, FNFs, First Timers, Teachers</strong> set the church and category automatically and are excluded from confirmation.
                    </p>

                    <textarea
                      rows={8}
                      value={smartPasteRawText}
                      onChange={(e) => setSmartPasteRawText(e.target.value)}
                      placeholder={"K Church Attendance\nMembers\n1. Beatrice Yeboah Adomako\n\nFnfs\n1. Jedidiah Oti-Boateng\n\nFirst timers\n1. Kwame Boateng (Male | 0244112233 | Adenta)\n\nTeachers\n1. Grace Owusu"}
                      className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl focus:bg-white focus:ring-2 focus:ring-purple-500 focus:outline-none text-xs font-medium text-slate-800 resize-none"
                      autoFocus
                    />

                    {/* Live Structure Detector Bar */}
                    {smartPasteRawText.trim().length > 0 && (
                      <div className="mt-2 p-2.5 bg-purple-50/70 border border-purple-100 rounded-xl flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="font-extrabold text-purple-800 flex items-center gap-1 mr-1">
                          <ClipboardCheck size={12} className="text-purple-600" />
                          {smartPasteLivePreview.totalNames} {smartPasteLivePreview.totalNames === 1 ? "Name" : "Names"} Detected
                        </span>
                        {smartPasteLivePreview.churches.map((ch) => (
                          <span
                            key={ch}
                            className="px-2 py-0.5 rounded-full bg-indigo-600 text-white font-bold text-[10px]"
                          >
                            {ch} Church
                          </span>
                        ))}
                        {smartPasteLivePreview.countsByRole[MemberType.MEMBER] > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-white border border-purple-200 text-slate-700 font-bold text-[10px]">
                            Members: {smartPasteLivePreview.countsByRole[MemberType.MEMBER]}
                          </span>
                        )}
                        {smartPasteLivePreview.countsByRole[MemberType.FNF] > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-white border border-purple-200 text-slate-700 font-bold text-[10px]">
                            FNFs: {smartPasteLivePreview.countsByRole[MemberType.FNF]}
                          </span>
                        )}
                        {smartPasteLivePreview.countsByRole[MemberType.VISITOR] > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-white border border-purple-200 text-slate-700 font-bold text-[10px]">
                            First Timers: {smartPasteLivePreview.countsByRole[MemberType.VISITOR]}
                          </span>
                        )}
                        {smartPasteLivePreview.countsByRole[MemberType.TEACHER] > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-white border border-purple-200 text-slate-700 font-bold text-[10px]">
                            Teachers: {smartPasteLivePreview.countsByRole[MemberType.TEACHER]}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <>
                  {/* Summary Pills */}
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-2.5 sm:p-3 rounded-2xl border border-slate-200/80 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[11px]">
                        {smartPasteItems.filter((i) => i.status === "EXACT").length} Matched
                      </span>
                      {smartPasteItems.some((i) => i.status === "CONFUSION") && (
                        <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 font-bold text-[11px]">
                          {smartPasteItems.filter((i) => i.status === "CONFUSION").length} Tap to Confirm
                        </span>
                      )}
                      {smartPasteItems.some((i) => i.status === "FIRST_TIMER") && (
                        <span className="px-2.5 py-1 rounded-full bg-indigo-100 text-indigo-800 font-bold text-[11px]">
                          {smartPasteItems.filter((i) => i.status === "FIRST_TIMER").length} New Record
                        </span>
                      )}
                      {smartPasteItems.some((i) => i.status === "ALREADY_MARKED") && (
                        <span className="px-2.5 py-1 rounded-full bg-slate-200 text-slate-700 font-bold text-[11px]">
                          {smartPasteItems.filter((i) => i.status === "ALREADY_MARKED").length} Already Marked
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setSmartPasteStep("INPUT")}
                      className="text-xs font-bold text-purple-600 hover:underline shrink-0"
                    >
                      &larr; Edit List
                    </button>
                  </div>

                  {/* Items List */}
                  <div className="space-y-2.5">
                    {smartPasteItems.map((item, idx) => {
                      const roleBadgeLabel =
                        item.detectedRole === MemberType.TEACHER
                          ? "Shepherd"
                          : item.detectedRole === MemberType.FNF
                          ? "FNF"
                          : item.detectedRole === MemberType.VISITOR
                          ? "First Timer"
                          : "Member";

                      // Strictly scope roster dropdown options to the detected church of this item
                      const isItemTeacher = item.detectedRole === MemberType.TEACHER;
                      const churchScopedRoster = (data.members || [])
                        .filter(
                          (m) =>
                            matchesScope(m, activeBranchId, data.settings?.organization) &&
                            m.status !== MemberStatus.ARCHIVED &&
                            m.status !== MemberStatus.TRANSFERRED &&
                            (isItemTeacher ? isStaffOrTeacher(m) : !isStaffOrTeacher(m)) &&
                            (isItemTeacher
                              ? m.assignedChurch === item.detectedChurch ||
                                m.assignedChurch === "All" ||
                                m.assignedChurch === "CM"
                              : m.assignedChurch === item.detectedChurch)
                        )
                        .sort((a, b) => a.name.localeCompare(b.name));

                      const showSectionBanner =
                        idx === 0 ||
                        smartPasteItems[idx - 1].detectedChurch !== item.detectedChurch ||
                        smartPasteItems[idx - 1].detectedRole !== item.detectedRole;

                      return (
                        <React.Fragment key={item.id}>
                          {showSectionBanner && (
                            <div className="pt-1 flex items-center gap-2">
                              <span className="px-2.5 py-1 rounded-xl bg-indigo-600 text-white text-[11px] font-extrabold shadow-2xs">
                                {item.detectedChurch} Church • {roleBadgeLabel}s
                              </span>
                              <div className="h-px flex-1 bg-slate-200" />
                            </div>
                          )}

                          <div
                            className={`p-3 sm:p-3.5 rounded-2xl border transition-all ${
                              item.status === "EXACT"
                                ? "bg-emerald-50/40 border-emerald-200"
                                : item.status === "CONFUSION"
                                ? "bg-amber-50/60 border-amber-300"
                                : item.status === "FIRST_TIMER"
                                ? "bg-indigo-50/40 border-indigo-200"
                                : item.status === "ALREADY_MARKED"
                                ? "bg-slate-100/80 border-slate-200"
                                : "bg-slate-50 border-slate-200 opacity-60"
                            }`}
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                              <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                <span className="text-[10px] font-black px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600 shrink-0">
                                  #{idx + 1}
                                </span>
                                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 shrink-0">
                                  {item.detectedChurch}
                                </span>
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200/80 text-slate-700 shrink-0">
                                  {roleBadgeLabel}
                                </span>
                                <span className="text-xs font-extrabold text-slate-800 break-words">
                                  {item.firstTimerName}
                                </span>
                              </div>

                              {item.status === "ALREADY_MARKED" ? (
                                <span className="self-start sm:self-auto px-2.5 py-1 rounded-lg bg-slate-700 text-white text-[10px] font-extrabold shrink-0">
                                  Already Marked Today
                                </span>
                              ) : (
                                /* Mode Switcher */
                                <div className="flex items-center gap-1 self-start sm:self-auto shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const next = [...smartPasteItems];
                                      next[idx] = {
                                        ...item,
                                        status: item.candidates.length > 1 ? "CONFUSION" : "EXACT",
                                        selectedMemberId:
                                          item.selectedMemberId ||
                                          item.candidates[0]?.id ||
                                          churchScopedRoster[0]?.id,
                                      };
                                      setSmartPasteItems(next);
                                    }}
                                    className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-colors ${
                                      item.status === "EXACT" || item.status === "CONFUSION"
                                        ? "bg-emerald-600 text-white"
                                        : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                                    }`}
                                  >
                                    Existing
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const next = [...smartPasteItems];
                                      next[idx] = {
                                        ...item,
                                        status: "FIRST_TIMER",
                                      };
                                      setSmartPasteItems(next);
                                    }}
                                    className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-colors ${
                                      item.status === "FIRST_TIMER"
                                        ? "bg-indigo-600 text-white"
                                        : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                                    }`}
                                  >
                                    New Record
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const next = [...smartPasteItems];
                                      next[idx] = {
                                        ...item,
                                        status: item.status === "SKIP" ? "EXACT" : "SKIP",
                                      };
                                      setSmartPasteItems(next);
                                    }}
                                    className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-colors ${
                                      item.status === "SKIP"
                                        ? "bg-rose-600 text-white"
                                        : "bg-white border border-slate-200 text-slate-400 hover:text-rose-600"
                                    }`}
                                  >
                                    Skip
                                  </button>
                                </div>
                              )}
                            </div>

                            {item.status === "ALREADY_MARKED" && (
                              <div className="text-[11px] font-semibold text-slate-500">
                                Already marked present for <strong>{item.detectedChurch} Church</strong> today.
                              </div>
                            )}

                            {/* EXACT OR CONFUSION RESOLUTION */}
                            {(item.status === "EXACT" || item.status === "CONFUSION") && (
                              <div className="space-y-2">
                                {item.status === "CONFUSION" && (
                                  <div className="text-[11px] font-bold text-amber-800 flex items-center gap-1.5">
                                    <AlertCircle size={13} className="text-amber-600 shrink-0" />
                                    <span>
                                      Tap the right match from {item.detectedChurch} Church:
                                    </span>
                                  </div>
                                )}

                                {item.candidates.length > 0 && (
                                  <div className="flex flex-wrap gap-1.5">
                                    {item.candidates.map((cand) => {
                                      const isChosen = item.selectedMemberId === cand.id;
                                      return (
                                        <button
                                          key={cand.id}
                                          type="button"
                                          onClick={() => {
                                            const next = [...smartPasteItems];
                                            next[idx] = {
                                              ...item,
                                              status: "EXACT",
                                              selectedMemberId: cand.id,
                                            };
                                            setSmartPasteItems(next);
                                          }}
                                          className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 ${
                                            isChosen
                                              ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                                              : "bg-white text-slate-700 border-slate-200 hover:border-emerald-400"
                                          }`}
                                        >
                                          <Check size={12} className={isChosen ? "opacity-100" : "opacity-0"} />
                                          <span className="truncate max-w-[180px] sm:max-w-none">{cand.name}</span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}

                                {/* Church-Scoped Roster Dropdown */}
                                <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 pt-1">
                                  <span className="text-[10px] font-bold text-slate-400 uppercase shrink-0">
                                    {item.detectedChurch} Church Roster:
                                  </span>
                                  <select
                                    value={item.selectedMemberId || ""}
                                    onChange={(e) => {
                                      const next = [...smartPasteItems];
                                      next[idx] = {
                                        ...item,
                                        status: "EXACT",
                                        selectedMemberId: e.target.value,
                                      };
                                      setSmartPasteItems(next);
                                    }}
                                    className="w-full min-w-0 p-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 truncate"
                                  >
                                    <option value="">-- Choose from {item.detectedChurch} Church ({churchScopedRoster.length}) --</option>
                                    {churchScopedRoster.map((m) => (
                                      <option key={m.id} value={m.id}>
                                        {formatMemberDisplayName(m)} ({isVisitorMember(m, data.settings) ? "First Timer" : isFnfMember(m, data.settings) ? "FNF" : m.type})
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              </div>
                            )}

                            {/* NEW FIRST TIMER INLINE REQUIREMENTS (Name, Gender, Parent Contact, Location) */}
                            {item.status === "FIRST_TIMER" && (
                              <div className="space-y-2 pt-1">
                                <div className="text-[11px] font-bold text-indigo-700 flex items-center gap-1.5">
                                  <Check size={13} className="text-indigo-600 shrink-0" />
                                  <span>
                                    New {roleBadgeLabel} in {item.detectedChurch} Church: verify details:
                                  </span>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                                  <input
                                    type="text"
                                    placeholder="Full Name *"
                                    value={item.firstTimerName}
                                    onChange={(e) => {
                                      const next = [...smartPasteItems];
                                      next[idx] = {
                                        ...item,
                                        firstTimerName: e.target.value,
                                      };
                                      setSmartPasteItems(next);
                                    }}
                                    className="sm:col-span-4 p-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                                  />
                                  <select
                                    value={item.firstTimerGender}
                                    onChange={(e) => {
                                      const next = [...smartPasteItems];
                                      next[idx] = {
                                        ...item,
                                        firstTimerGender: e.target.value as "MALE" | "FEMALE",
                                      };
                                      setSmartPasteItems(next);
                                    }}
                                    className="sm:col-span-2 p-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                                  >
                                    <option value="MALE">Male</option>
                                    <option value="FEMALE">Female</option>
                                  </select>
                                  <input
                                    type="tel"
                                    placeholder="Parent Phone"
                                    value={item.firstTimerPhone}
                                    onChange={(e) => {
                                      const next = [...smartPasteItems];
                                      next[idx] = {
                                        ...item,
                                        firstTimerPhone: e.target.value,
                                      };
                                      setSmartPasteItems(next);
                                    }}
                                    className="sm:col-span-3 p-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-800"
                                  />
                                  <input
                                    type="text"
                                    placeholder="Location / Address"
                                    value={item.firstTimerLocation}
                                    onChange={(e) => {
                                      const next = [...smartPasteItems];
                                      next[idx] = {
                                        ...item,
                                        firstTimerLocation: e.target.value,
                                      };
                                      setSmartPasteItems(next);
                                    }}
                                    className="sm:col-span-3 p-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-800"
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        </React.Fragment>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            {/* Footer */}
            <div className="px-4 py-3 sm:px-6 sm:py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsSmartPasteOpen(false)}
                className="px-3.5 py-2.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-xl text-xs font-bold transition-colors"
              >
                Cancel
              </button>
              {smartPasteStep === "INPUT" ? (
                <button
                  type="button"
                  disabled={!smartPasteRawText.trim()}
                  onClick={handleAnalyzeSmartPaste}
                  className="px-4 sm:px-5 py-2.5 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-md shadow-purple-200 transition-all flex items-center gap-1.5"
                >
                  <CheckCircle2 size={15} />
                  <span>Match and Review ({smartPasteLivePreview.totalNames})</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={
                    isRecordingSmartPaste ||
                    smartPasteItems.every((i) => i.status === "SKIP" || i.status === "ALREADY_MARKED")
                  }
                  onClick={handleConfirmSmartPaste}
                  className="px-4 sm:px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-md shadow-emerald-200 transition-all flex items-center gap-1.5"
                >
                  <Save size={15} />
                  <span>
                    {isRecordingSmartPaste
                      ? "Recording..."
                      : `Confirm and Record (${smartPasteItems.filter((i) => i.status !== "SKIP" && i.status !== "ALREADY_MARKED").length})`}
                  </span>
                </button>
              )}
            </div>
          </div>
        </ModalPortal>
      )}

      {/* 2. MAIN GRID (Scrolls smoothly underneath static controls) */}
      <div
        ref={gridScrollRef}
        onScroll={(e) => {
          sessionStorage.setItem("attendance_grid_scroll", String(e.currentTarget.scrollTop));
        }}
        className="flex-1 overflow-y-auto overscroll-contain pr-1 pb-28 md:pb-20"
      >
        {isCombinedView && filteredMembers.length > 0 && (
          <div className="mb-2 text-center text-xs font-bold text-slate-400 uppercase tracking-widest">
            Viewing All Churches ({filteredMembers.length})
          </div>
        )}

        {filteredMembers.length === 0 && (
          <div className="p-8 sm:p-12 text-center bg-white rounded-3xl border border-dashed border-slate-200 my-4 animate-in fade-in duration-300">
            <div className="w-14 h-14 bg-slate-50 text-slate-400 rounded-2xl flex items-center justify-center mx-auto mb-3">
              {searchTerm.trim() ? (
                <Search size={28} className="text-indigo-500" />
              ) : (
                <UserPlus size={28} className="text-slate-400" />
              )}
            </div>
            <h3 className="text-base font-bold text-slate-800">
              {searchTerm.trim()
                ? `No Names Match "${searchTerm}"`
                : selectedShepherdFilter !== "ALL"
                ? `No Children Found for Shepherd`
                : filterType !== "All"
                ? `No ${filterType === MemberType.FNF ? "FNFs" : filterType === MemberType.VISITOR ? "First Timers" : filterType} in Roster`
                : `No ${attendanceMode === "STAFF" ? "Shepherds" : "Members"} Found for ${effectiveChurch}`}
            </h3>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto font-medium">
              {searchTerm.trim() ? (
                <>No member names match your search term in {effectiveChurch}. Try clearing your search.</>
              ) : selectedShepherdFilter !== "ALL" ? (
                <>
                  {(() => {
                    const sh = availableShepherdsForAttendance.find(
                      (s) => s.id === selectedShepherdFilter
                    );
                    return sh
                      ? `No children are currently allocated to Shepherd ${sh.name} for ${effectiveChurch}.`
                      : `No children match this shepherd filter in ${effectiveChurch}.`;
                  })()}
                </>
              ) : filterType !== "All" ? (
                <>No profiles match the filter type "{filterType === MemberType.FNF ? "FNF" : filterType === MemberType.VISITOR ? "First Timer" : filterType}".</>
              ) : (
                <>No active profiles match this church and branch scope. Switch scope or click "+ First Timer" / "+ FNF" to record a new attendee.</>
              )}
            </p>

            {/* Filter Pills */}
            <div className="flex flex-wrap items-center justify-center gap-2 mt-4 max-w-md mx-auto">
              {searchTerm.trim() && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-100">
                  <span>Search: "{searchTerm}"</span>
                  <button onClick={() => setSearchTerm("")} className="hover:text-indigo-900 rounded-full p-0.5">
                    <X size={12} />
                  </button>
                </span>
              )}
              {selectedShepherdFilter !== "ALL" && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-purple-50 text-purple-700 border border-purple-100">
                  <span>
                    Shepherd:{" "}
                    {selectedShepherdFilter === "UNASSIGNED"
                      ? "Unassigned"
                      : availableShepherdsForAttendance.find((s) => s.id === selectedShepherdFilter)?.name || "Selected"}
                  </span>
                  <button onClick={() => setSelectedShepherdFilter("ALL")} className="hover:text-purple-900 rounded-full p-0.5">
                    <X size={12} />
                  </button>
                </span>
              )}
              {filterType !== "All" && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-100">
                  <span>Type: {filterType === MemberType.FNF ? "FNF" : filterType === MemberType.VISITOR ? "First Timer" : filterType}</span>
                  <button onClick={() => setFilterType("All")} className="hover:text-amber-900 rounded-full p-0.5">
                    <X size={12} />
                  </button>
                </span>
              )}
            </div>

            {/* Action buttons */}
            <div className="flex flex-wrap items-center justify-center gap-2 mt-5">
              {(searchTerm.trim() || selectedShepherdFilter !== "ALL" || filterType !== "All") && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm("");
                    setSelectedShepherdFilter("ALL");
                    setFilterType("All");
                  }}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors flex items-center gap-1.5"
                >
                  <Undo2 size={13} />
                  Reset Roster Filters
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsAddingFNF(true)}
                className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-colors flex items-center gap-1.5"
              >
                <UserPlus size={13} />
                + Add FNF / First Timer
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 md:gap-3">
          {sortedMembers.map((member) => {
            const isPresent = presentIds.has(member.id);
            const isPunctual = punctualIds.has(member.id);
            const assignedService = serviceMap[member.id];
            const isGraduating = !!member.transferPendingDate;

            // Card Styling based on Service Type
            let cardStyle =
              "bg-white border-slate-100 hover:border-indigo-200 hover:shadow-md";
            let textStyle = "text-slate-800";
            let iconStyle = "bg-slate-100 text-slate-300";

            if (isPresent) {
              if (assignedService === "CELL") {
                cardStyle =
                  "bg-emerald-50 border-emerald-300 shadow-md shadow-emerald-100 transform scale-[1.01]";
                textStyle = "text-emerald-950";
                iconStyle = "bg-white text-emerald-600 border border-emerald-200";
              } else if (assignedService === "JOY") {
                cardStyle =
                  "bg-amber-50 border-amber-300 shadow-md shadow-amber-100 transform scale-[1.01]";
                textStyle = "text-amber-900";
                iconStyle = "bg-white text-amber-500 border border-amber-200";
              } else if (assignedService === "ENLARGEMENT") {
                cardStyle =
                  "bg-sky-50 border-sky-300 shadow-md shadow-sky-100 transform scale-[1.01]";
                textStyle = "text-sky-900";
                iconStyle = "bg-white text-sky-500 border border-sky-200";
              } else if (assignedService === "SPECIAL") {
                cardStyle =
                  "bg-purple-50 border-purple-300 shadow-md shadow-purple-100 transform scale-[1.01]";
                textStyle = "text-purple-900";
                iconStyle = "bg-white text-purple-600 border border-purple-200";
              } else {
                // Fallback for generic present or staff
                cardStyle =
                  "bg-indigo-600 border-indigo-600 shadow-lg shadow-indigo-200 transform scale-[1.01]";
                textStyle = "text-white";
                iconStyle = "bg-white text-indigo-600";
              }
            }

            return (
              <div
                key={member.id}
                onClick={() => handleToggle(member.id)}
                className={`
                                relative p-4 rounded-2xl cursor-pointer transition-all duration-200 select-none group border
                                ${cardStyle}
                                ${isBulkMode && bulkSelectedIds.has(member.id) ? "ring-2 ring-indigo-500" : ""}
                            `}
              >
                <div className="flex justify-between items-start">
                  <div className="flex items-center gap-3 flex-1 min-w-0 pr-2">
                    <MemberAvatar member={member} size="sm" showBorder={!isPresent} />
                    <div className="flex-1 min-w-0">
                      <h4
                        className={`font-bold text-lg leading-tight break-words ${textStyle}`}
                      >
                        {formatMemberDisplayName(member)}
                      </h4>
                      <div className="flex flex-wrap items-center gap-1 mt-1">
                        <p
                          className={`text-xs font-medium uppercase tracking-wider ${isPresent ? "opacity-80" : "text-slate-400"}`}
                        >
                          {isVisitorMember(member, data.settings)
                            ? "First Timer"
                            : isFnfMember(member, data.settings)
                            ? "FNF"
                            : (member.type as any) === "Teacher" || (member.type as any) === MemberType.TEACHER || attendanceMode === "STAFF"
                              ? "Shepherd"
                              : member.type}
                        </p>
                        {(isCombinedView || effectiveChurch === "CM") && (
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${isPresent ? "bg-white/30" : "bg-slate-100 text-slate-500"}`}
                          >
                            {member.assignedChurch}
                          </span>
                        )}
                        {isBirthdayThisWeek(member.birthDate) && (
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded font-bold inline-flex items-center gap-1 ${
                              isPresent
                                ? "bg-pink-500/30 text-current border border-pink-300"
                                : "bg-pink-50 text-pink-600 border border-pink-200"
                            }`}
                          >
                            🎂 Birthday Week
                          </span>
                        )}
                        {/* Assigned Shepherd Badge */}
                        {attendanceMode === "MEMBERS" && (
                          (() => {
                            if (!member.assignedTeacherId) {
                              return (
                                <span
                                  className={`text-[10px] px-1.5 py-0.5 rounded font-medium inline-flex items-center gap-1 ${isPresent
                                      ? "bg-white/15 text-current opacity-75"
                                      : "bg-slate-50 text-slate-400 border border-slate-200"
                                    }`}
                                >
                                  <UserX size={9} className="shrink-0" />
                                  <span>Unassigned</span>
                                </span>
                              );
                            }

                            const shepherd = data.members.find((m) => m.id === member.assignedTeacherId);
                            if (shepherd) {
                              const isInactive = shepherd.status === MemberStatus.ARCHIVED || shepherd.status === MemberStatus.TRANSFERRED;
                              if (isInactive) {
                                return (
                                  <span
                                    className={`text-[10px] px-1.5 py-0.5 rounded font-bold inline-flex items-center gap-1 ${isPresent
                                        ? "bg-amber-400/30 text-current border border-amber-300"
                                        : "bg-amber-50 text-amber-700 border border-amber-200"
                                      }`}
                                    title={`Assigned shepherd ${formatMemberDisplayName(shepherd)} is currently ${shepherd.status.toLowerCase()}.`}
                                  >
                                    <AlertCircle size={9} className="shrink-0" />
                                    <span>Inactive Shepherd</span>
                                  </span>
                                );
                              }

                              return (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedShepherdFilter(shepherd.id);
                                  }}
                                  className={`text-[10px] px-1.5 py-0.5 rounded font-bold inline-flex items-center gap-1 transition-transform active:scale-95 cursor-pointer ${isPresent
                                      ? "bg-white/25 text-current border border-white/30 hover:bg-white/35"
                                      : "bg-purple-50 text-purple-700 border border-purple-200 hover:bg-purple-100"
                                    }`}
                                  title={`Assigned Shepherd: ${formatMemberDisplayName(shepherd)}. Click to view cohort.`}
                                >
                                  <UserCheck size={9} className="shrink-0" />
                                  <span>Shepherd: {formatMemberDisplayName(shepherd)}</span>
                                </button>
                              );
                            }

                            return (
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded font-bold inline-flex items-center gap-1 ${isPresent
                                    ? "bg-amber-400/30 text-current border border-amber-300"
                                    : "bg-amber-50 text-amber-700 border border-amber-200"
                                  }`}
                                title="Assigned shepherd was removed or not found."
                              >
                                <AlertCircle size={9} className="shrink-0" />
                                <span>Unlinked Shepherd</span>
                              </span>
                            );
                          })()
                        )}
                      </div>

                      {/* Service Badge if Present */}
                      {isPresent && assignedService && (
                        <div
                          onClick={
                            assignedService === "CELL" && isWednesdayDate
                              ? (e) => {
                                  e.stopPropagation();
                                  openLcVenuePromptForShepherd(member.id);
                                }
                              : undefined
                          }
                          title={
                            assignedService === "CELL" && isWednesdayDate
                              ? "Tap to change LC Venue"
                              : undefined
                          }
                          className={`mt-1 inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded uppercase border ${assignedService === "CELL"
                            ? "bg-emerald-100 text-emerald-800 border-emerald-200 hover:bg-emerald-200 cursor-pointer"
                            : assignedService === "JOY"
                              ? "bg-amber-100 text-amber-700 border-amber-200"
                              : assignedService === "ENLARGEMENT"
                                ? "bg-sky-100 text-sky-700 border-sky-200"
                                : "bg-purple-100 text-purple-700 border-purple-200"
                            }`}
                        >
                          {assignedService === "CELL" ? (
                            <>
                              <MapPin size={10} />
                              <span>
                                LC Live{lcVenueMap[member.id] ? ` · ${lcVenueMap[member.id]}` : ""}
                              </span>
                            </>
                          ) : assignedService === "JOY" ? (
                            <>
                              <Sun size={10} />
                              <span>JOY</span>
                            </>
                          ) : assignedService === "ENLARGEMENT" ? (
                            <>
                              <Zap size={10} />
                              <span>Enlargement</span>
                            </>
                          ) : (
                            <>
                              <Crown size={10} />
                              <span>Special</span>
                            </>
                          )}
                        </div>
                      )}
                      {/* Secure Parent Pick-Up Pass Code for configured churches (e.g. I, K) */}
                      {isPresent &&
                        attendanceMode === "MEMBERS" &&
                        hiSundayOps.enablePickupPass &&
                        hiSundayOps.pickupPassChurches.includes(member.assignedChurch || "") && (() => {
                          const code = generateDailyPickupCode(
                            member.id,
                            selectedDate,
                            member.assignedChurch,
                            hiSundayOps.pickupCodePrefix,
                          );
                          const isCopied = copiedPickupId === member.id;
                          return (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                navigator.clipboard
                                  ?.writeText(
                                    `Child Pick-Up Pass (${selectedDate}) - ${member.name}: ${code}`,
                                  )
                                  .catch(() => {});
                                setCopiedPickupId(member.id);
                                setTimeout(() => setCopiedPickupId(null), 2000);
                              }}
                              title="Tap to copy Sunday Pick-Up Security Code for parent"
                              className={`mt-1 ml-1 inline-flex items-center gap-1 text-[10px] font-extrabold px-1.5 py-0.5 rounded border transition-colors ${
                                isCopied
                                  ? "bg-emerald-600 text-white border-emerald-600"
                                  : "bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100"
                              }`}
                            >
                              <ShieldCheck size={10} />
                              <span>{isCopied ? "Copied Pass" : `Pass: ${code}`}</span>
                            </button>
                          );
                        })()}
                    </div>
                  </div>
                  <div
                    className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors ${iconStyle}`}
                  >
                    <Check size={14} strokeWidth={4} />
                  </div>
                </div>

                {/* Actions / Badges */}
                <div className="mt-4 flex items-center gap-2">
                  {enablePunctuality && (
                    <button
                      onClick={(e) => handlePunctualToggle(e, member.id)}
                      disabled={
                        !isPunctual &&
                        !isCombinedView &&
                        // Calculate current count for this service
                        [...punctualIds].filter(
                          (pid) =>
                            (serviceMap[pid] || "JOY") ===
                            (assignedService || currentService),
                        ).length >= 3
                      }
                      className={`p-1.5 rounded-lg transition-all ${isPunctual
                        ? "bg-amber-400 text-white shadow-sm"
                        : isPresent
                          ? "bg-black/10 hover:bg-black/20 text-current disabled:opacity-30 disabled:cursor-not-allowed"
                          : "bg-slate-100 text-slate-400 hover:bg-amber-50 hover:text-amber-500 disabled:opacity-30 disabled:cursor-not-allowed"
                        }`}
                    >
                      <motion.div
                        animate={
                          isPunctual ? { scale: [1, 1.4, 1] } : { scale: 1 }
                        }
                        transition={{ duration: 0.3, ease: "easeInOut" }}
                      >
                        <Trophy
                          size={16}
                          fill={isPunctual ? "currentColor" : "none"}
                        />
                      </motion.div>
                    </button>
                  )}
                  {isGraduating && (
                    <div
                      className={`px-2 py-1 rounded-lg text-[10px] font-bold ${isPresent ? "bg-white/20" : "bg-blue-50 text-blue-600"}`}
                    >
                      MOVING UP
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {successMsg && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-slate-800/95 backdrop-blur text-white px-6 py-3 rounded-full shadow-2xl flex items-center gap-3 animate-in fade-in slide-in-from-bottom-4 z-50">
          {successMsg === "No changes saved" ? (
            <Info size={24} className="text-blue-400" />
          ) : (
            <CheckCircle2 size={24} className="text-green-400" />
          )}
          <span className="font-bold text-sm md:text-base">{successMsg}</span>
        </div>
      )}

      {/* Event Name Modal */}
      {showEventModal && (
        <ModalPortal onClose={() => setShowEventModal(false)}>
          <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl border border-slate-100 p-6 animate-in zoom-in-95">
            <h3 className="text-xl font-bold text-slate-800 mb-4">
              Name this Special Event
            </h3>
            <input
              type="text"
              placeholder="e.g., Easter Service, Convention"
              value={specialEventName}
              onChange={(e) => setSpecialEventName(e.target.value)}
              className="w-full p-3 border border-slate-200 rounded-xl mb-4 focus:ring-2 focus:ring-indigo-500 focus:outline-none font-bold text-slate-700"
              autoFocus
            />
            <div className="flex gap-2">
              <button
                onClick={() => setShowEventModal(false)}
                className="flex-1 py-3 font-bold text-slate-500 hover:bg-slate-50 rounded-xl"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  setShowEventModal(false);
                  confirmSave();
                }}
                disabled={!specialEventName.trim()}
                className="flex-1 py-3 font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Confirm Save
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Leaderboard Modal */}
      {showLeaderboard && (
        <ModalPortal onClose={() => setShowLeaderboard(false)}>
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-100 overflow-hidden flex flex-col max-h-[82dvh] animate-in zoom-in-95">
            <div className="p-6 bg-gradient-to-br from-amber-400 to-orange-500 text-white relative overflow-hidden">
              <div className="relative z-10 flex justify-between items-center">
                <h3 className="text-2xl font-bold flex items-center gap-2">
                  <Crown size={24} /> {effectiveChurch} Leaderboard
                </h3>
                <button
                  onClick={() => setShowLeaderboard(false)}
                  className="p-2 bg-white/20 rounded-full hover:bg-white/30 transition-colors"
                >
                  <X size={20} />
                </button>
              </div>
              <p className="relative z-10 text-amber-100 text-sm mt-1">
                Celebrating our most punctual stars!
              </p>
              <div className="absolute -bottom-10 -right-10 text-white/10 rotate-12">
                <Trophy size={140} />
              </div>
            </div>

            <div className="p-2 flex gap-2 bg-slate-50 border-b border-slate-100 overflow-x-auto hide-scrollbar">
              {(() => {
                const options = isAdmin
                  ? [
                    { v: "2_WEEKS", l: "2 Weeks" },
                    { v: "MONTH", l: "This Month" },
                    { v: "QUARTER", l: "Quarter" },
                    { v: "ALL_TIME", l: "All Time" },
                  ]
                  : [
                    { v: "MONTH", l: "This Month" },
                    { v: "ALL_TIME", l: "All Time" },
                  ];

                return options.map(({ v, l }) => {
                  const isActive =
                    leaderboardTimeframe === v ||
                    (v === "ALL_TIME" && leaderboardTimeframe === "CM");
                  return (
                    <button
                      key={v}
                      onClick={() => setLeaderboardTimeframe(v as any)}
                      className={`flex-1 shrink-0 px-3 py-2 text-xs font-bold rounded-xl transition-all ${isActive ? "bg-white shadow-sm text-amber-600" : "text-slate-400 hover:bg-white border border-transparent hover:border-slate-200"}`}
                    >
                      {l}
                    </button>
                  );
                });
              })()}
            </div>

            <div className="overflow-y-auto p-4 space-y-3 flex-1">
              {leaderboardData.length === 0 ? (
                <div className="text-center py-10 text-slate-400">
                  <p>No data yet.</p>
                </div>
              ) : (
                leaderboardData.map((item, idx) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-4 p-3 bg-white border border-slate-100 rounded-2xl shadow-sm"
                  >
                    <div
                      className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm ${idx === 0 ? "bg-yellow-100 text-yellow-700" : idx === 1 ? "bg-slate-200 text-slate-700" : idx === 2 ? "bg-orange-100 text-orange-700" : "bg-slate-50 text-slate-400"}`}
                    >
                      #{item.rank}
                    </div>
                    <div className="flex-1 font-bold text-slate-800">
                      {item.name}
                    </div>
                    <div className="px-3 py-1 bg-amber-50 text-amber-700 rounded-lg font-bold text-xs">
                      {item.count}x
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Bulk Check-In FAB */}
      {isBulkMode && (
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 bg-white px-6 py-4 rounded-full shadow-2xl border border-indigo-100 flex items-center gap-4 z-40 animate-in slide-in-from-bottom-5">
          <span className="font-bold text-slate-700">{bulkSelectedIds.size} Selected</span>
          <div className="w-px h-6 bg-slate-200"></div>
          <button
            onClick={() => {
              const allVisibleIds = filteredMembers.map(m => m.id);
              const newSet = new Set(bulkSelectedIds);
              allVisibleIds.forEach(id => newSet.add(id));
              setBulkSelectedIds(newSet);
            }}
            className="text-sm font-bold text-indigo-600 hover:text-indigo-800"
          >
            Select All
          </button>
          <button
            onClick={handleBulkCheckIn}
            disabled={bulkSelectedIds.size === 0}
            className="bg-indigo-600 text-white px-5 py-2.5 rounded-full font-bold shadow-md hover:bg-indigo-700 transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            Check In <span className="bg-white/20 px-2 py-0.5 rounded-full text-xs">{currentService}</span>
          </button>
        </div>
      )}

      {/* WEDNESDAY LC VENUE SELECTION POP-UP MODAL */}
      {lcVenueModalMemberId && (() => {
        const targetShepherd = data.members.find((m) => m.id === lcVenueModalMemberId);
        const showNewInput = availableLcVenues.length === 0 || isAddingLcVenue;
        const canConfirm = showNewInput ? Boolean(newLcVenueInput.trim()) : Boolean(selectedLcVenue.trim());

        return (
          <ModalPortal
            onClose={() => {
              setLcVenueModalMemberId(null);
              setIsAddingLcVenue(false);
              setNewLcVenueInput("");
            }}
            zIndexClass="z-[10040]"
          >
            <div className="bg-white rounded-3xl shadow-2xl border border-slate-100 w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200">
              <div className="px-5 py-4 bg-emerald-50/80 border-b border-emerald-100 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 rounded-xl bg-emerald-600 text-white shrink-0">
                    <MapPin size={16} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-extrabold text-sm sm:text-base text-slate-900 truncate">
                      Wednesday LC Venue
                    </h3>
                    <p className="text-xs text-emerald-800 font-semibold truncate">
                      {targetShepherd ? formatMemberDisplayName(targetShepherd) : "Shepherd"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setLcVenueModalMemberId(null);
                    setIsAddingLcVenue(false);
                    setNewLcVenueInput("");
                  }}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-emerald-100/70"
                >
                  <X size={18} />
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleConfirmLcVenueForShepherd();
                }}
                className="p-5 space-y-4"
              >
                {showNewInput ? (
                  <div className="space-y-2">
                    <label className="block text-xs font-extrabold text-slate-700">
                      {availableLcVenues.length === 0
                        ? "Enter LC Venue Name"
                        : "Add a New LC Venue"}
                    </label>
                    <input
                      type="text"
                      autoFocus
                      value={newLcVenueInput}
                      onChange={(e) => setNewLcVenueInput(e.target.value)}
                      placeholder="e.g. Main Auditorium, East Legon Cell"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <p className="text-[11px] text-slate-500">
                      Saved automatically to the LC Venue dropdown for quick selection next time.
                    </p>
                    {availableLcVenues.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsAddingLcVenue(false);
                          setNewLcVenueInput("");
                        }}
                        className="text-xs font-bold text-emerald-700 hover:text-emerald-900"
                      >
                        Choose from saved LC venues instead
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-extrabold text-slate-700">
                        Select LC Venue
                      </label>
                      <select
                        value={selectedLcVenue}
                        onChange={(e) => setSelectedLcVenue(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      >
                        <option value="">-- Select LC Venue --</option>
                        {availableLcVenues.map((venue) => (
                          <option key={venue} value={venue}>
                            {venue}
                          </option>
                        ))}
                      </select>
                    </div>

                    {availableLcVenues.length > 0 && availableLcVenues.length <= 8 && (
                      <div className="flex flex-wrap gap-1.5">
                        {availableLcVenues.map((venue) => (
                          <button
                            key={venue}
                            type="button"
                            onClick={() => setSelectedLcVenue(venue)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-all ${
                              selectedLcVenue === venue
                                ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                                : "bg-slate-50 text-slate-700 border-slate-200 hover:border-emerald-300"
                            }`}
                          >
                            {venue}
                          </button>
                        ))}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setIsAddingLcVenue(true);
                        setNewLcVenueInput("");
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 hover:text-emerald-900 pt-1"
                    >
                      <Plus size={14} />
                      <span>Add Another LC Venue</span>
                    </button>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      setLcVenueModalMemberId(null);
                      setIsAddingLcVenue(false);
                      setNewLcVenueInput("");
                    }}
                    className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!canConfirm}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold shadow-sm flex items-center gap-1.5"
                  >
                    <Check size={14} />
                    <span>Mark Present</span>
                  </button>
                </div>
              </form>
            </div>
          </ModalPortal>
        );
      })()}

      {/* Floating Quick Save Pill so users never have to scroll up to save */}
      {!isSmartPasteOpen && !isAddingFNF && !showLeaderboard && !showEventModal && !lcVenueModalMemberId && (
        <div className="fixed bottom-20 md:bottom-8 right-4 md:right-8 z-40 animate-in fade-in slide-in-from-bottom-3">
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            className={`flex items-center gap-2 px-5 py-3 rounded-full font-extrabold text-xs sm:text-sm shadow-xl transition-all active:scale-95 text-white ${successMsg && !successMsg.includes("Error")
              ? "bg-emerald-600 shadow-emerald-200"
              : "bg-indigo-600 hover:bg-indigo-700 shadow-indigo-300 disabled:opacity-70"
              }`}
            title="Save Attendance without scrolling"
          >
            {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            <span>Save Attendance ({totalSavedInState})</span>
          </button>
        </div>
      )}
    </div>
  );
};

export default React.memo(AttendanceTaker);
