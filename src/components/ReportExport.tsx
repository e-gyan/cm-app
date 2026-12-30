import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  AppData,
  MemberType,
  Church,
  Member,
  MemberStatus,
  ServiceType,
  isFnfMember,
  isVisitorMember,
  isFnfCombined,
} from "../types";
import { getPrecedingWednesday, isBirthdayThisWeek, isBirthdayInDateRange, extractBirthMonthDay } from "../lib/dateUtils";
import { SmoothNumberInput } from "./SmoothInputs";

const YearEndAwardsStudio = React.lazy(() =>
  import("./YearEndAwardsStudio").then((m) => ({ default: m.YearEndAwardsStudio })),
);
import {
  Copy,
  FileText,
  CheckCircle,
  Database,
  Download,
  Upload,
  AlertCircle,
  RefreshCw,
  Cloud,
  Lock,
  Code,
  MessageCircle,
  BookOpen,
  Compass,
  GitBranch,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Calendar,
  Target,
  TrendingUp,
  Save,
  Briefcase,
  FileSpreadsheet,
  Award,
  Edit3,
  Users,
  Share2,
  Phone,
  MapPin,
  Clock,
  DollarSign,
  Flame,
  GraduationCap,
  Sliders,
} from "lucide-react";
import { getSundaysInYear } from "../constants";
import {
  importData,
  updateMember,
  computeChildYearlyAttendance,
} from "../services/storageService";
import {
  calculateChurchDivisions,
  formatDivisionReportText,
  formatDivisionCSV,
  CHURCH_NAMES,
  matchesScope,
  getScopeDisplayLabel,
  formatMemberDisplayName,
  getEffectiveChurchConfigs,
} from "../lib/teacherDivision";
import { hasRoleSubfeature, isSuperAdminUser } from "../lib/permissions";
import { SmoothHorizontalMenu } from "./SmoothHorizontalMenu";

interface ReportExportProps {
  data: AppData;
  onUpdate: () => void;
  activeChurch: Church;
  currentUser: Member;
  activeBranchId?: string;
}

const formatDateDDMMYYYY = (dateStr: string) => {
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

export interface BCReportState {
  gcName: string;
  serviceStarted: string;
  serviceEnded: string;
  messageTitle: string;
  preacherK: string;
  messageK?: string;
  preacherLJ: string;
  messageLJ?: string;
  preacherUJ: string;
  messageUJ?: string;
  preacherI: string;
  messageI?: string;
  altarCall: number;
  cellEvangelism: number;
  outreachSouls: number;
  totalSoulsWonOverride?: number | string;
  cellMeetingsHeld: number;
  totalCellAttendance: number;
  newMembersOverride?: number | string;
  spectacularEvent: string;
  offeringOverride?: number | string;
  tithesOverride?: number | string;
  partnershipsOverride?: number | string;
  firstFruitsOverride?: number | string;
}

const ReportExport: React.FC<ReportExportProps> = ({
  data,
  onUpdate,
  activeChurch,
  currentUser,
  activeBranchId,
}) => {
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [copiedReport, setCopiedReport] = useState(false);
  const [copiedDivisionText, setCopiedDivisionText] = useState(false);
  const [copiedTeacherId, setCopiedTeacherId] = useState<string | null>(null);
  const [selectedDivisionChurch, setSelectedDivisionChurch] = useState<string>("ALL");
  const [includeDivisionsInReport, setIncludeDivisionsInReport] = useState(false);

  // Branch Coordinator Report States
  const branchObj = useMemo(() => {
    return (
      data.settings.organization?.zones
        ?.flatMap((z) => z.branches || [])
        ?.find(
          (b) =>
            b.id === activeBranchId ||
            b.name === activeBranchId ||
            b.id === currentUser.branchId ||
            b.name === currentUser.branchId
        ) || {
        id: currentUser.branchId || "branch-main",
        name: currentUser.branchId || "Branch",
      }
    );
  }, [data.settings.organization, activeBranchId, currentUser.branchId]);

  const [reportFormat, setReportFormat] = useState<"BRANCH_COORDINATOR" | "DEFAULT">(() => {
    return currentUser.role === "BRANCH_COORDINATOR" ? "BRANCH_COORDINATOR" : "DEFAULT";
  });
  const [showBcEditor, setShowBcEditor] = useState<boolean>(true);

  const [bcReportState, setBcReportState] = useState<BCReportState>(() => ({
    gcName: "",
    serviceStarted: "9:00pm",
    serviceEnded: "12:00pm",
    messageTitle: "",
    preacherK: "",
    messageK: "",
    preacherLJ: "",
    messageLJ: "",
    preacherUJ: "",
    messageUJ: "",
    preacherI: "",
    messageI: "",
    altarCall: 0,
    cellEvangelism: 0,
    outreachSouls: 0,
    totalSoulsWonOverride: "",
    cellMeetingsHeld: 0,
    totalCellAttendance: 0,
    newMembersOverride: "",
    spectacularEvent: "",
    offeringOverride: "",
    tithesOverride: "",
    partnershipsOverride: "",
    firstFruitsOverride: "",
  }));

  // Auto-aggregate Wednesday cell attendance and distinct LC Venues for the current branch and selected Sunday
  const autoWednesdayCellSummary = useMemo(() => {
    if (!selectedDate) {
      return { totalAttendance: 0, distinctVenues: [] as string[], venueCount: 0 };
    }
    const precedingWedStr = getPrecedingWednesday(selectedDate);
    const branchCellRecords = data.attendance.filter((r) => {
      const isTargetDate =
        r.date === precedingWedStr ||
        (r.attendanceType === "CELL" && r.date < selectedDate && r.date >= precedingWedStr);
      return (
        isTargetDate &&
        matchesScope(r, activeBranchId || branchObj.id, data.settings?.organization, data.members)
      );
    });

    const attendeeIds = new Set<string>();
    const venueMap = new Map<string, string>();
    const addVenue = (raw?: string) => {
      const trimmed = (raw || "").trim();
      if (!trimmed) return;
      const key = trimmed.toLowerCase();
      if (!venueMap.has(key)) venueMap.set(key, trimmed);
    };

    branchCellRecords.forEach((r) => {
      let recordHasScopedAttendee = false;
      (r.presentMemberIds || []).forEach((id) => {
        const mem = data.members.find((m) => m.id === id);
        if (mem && matchesScope(mem, activeBranchId || branchObj.id, data.settings?.organization)) {
          attendeeIds.add(id);
          recordHasScopedAttendee = true;
          if (r.lcVenueByMemberId && r.lcVenueByMemberId[id]) {
            addVenue(r.lcVenueByMemberId[id]);
          }
        }
      });
      if (recordHasScopedAttendee && r.lcVenue) {
        addVenue(r.lcVenue);
      }
    });

    const distinctVenues = Array.from(venueMap.values()).sort((a, b) => a.localeCompare(b));
    const totalAttendance = attendeeIds.size;
    const venueCount = distinctVenues.length > 0 ? distinctVenues.length : totalAttendance > 0 ? 1 : 0;

    return { totalAttendance, distinctVenues, venueCount };
  }, [data.attendance, data.members, selectedDate, activeBranchId, branchObj.id, data.settings?.organization]);

  const autoWednesdayCellAttendance = autoWednesdayCellSummary.totalAttendance;
  const autoWednesdayVenueCount = autoWednesdayCellSummary.venueCount;
  const autoWednesdayVenues = autoWednesdayCellSummary.distinctVenues;

  // Synchronize / load saved values from localStorage per branch & date
  useEffect(() => {
    if (!selectedDate) return;
    const defaultGc = (branchObj.name || "THESAURUS").toUpperCase().replace(/\s*BRANCH$/i, "");
    const storageKey = `cm_bc_report_${branchObj.id || "main"}_${selectedDate}`;
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        setBcReportState({
          gcName: parsed.gcName || defaultGc,
          serviceStarted: parsed.serviceStarted || "9:00pm",
          serviceEnded: parsed.serviceEnded || "12:00pm",
          messageTitle: parsed.messageTitle || parsed.messageK || parsed.messageLJ || parsed.messageUJ || parsed.messageI || "",
          preacherK: parsed.preacherK || "",
          messageK: parsed.messageK || "",
          preacherLJ: parsed.preacherLJ || "",
          messageLJ: parsed.messageLJ || "",
          preacherUJ: parsed.preacherUJ || "",
          messageUJ: parsed.messageUJ || "",
          preacherI: parsed.preacherI || "",
          messageI: parsed.messageI || "",
          altarCall: parsed.altarCall ?? 0,
          cellEvangelism: parsed.cellEvangelism ?? 0,
          outreachSouls: parsed.outreachSouls ?? 0,
          totalSoulsWonOverride: parsed.totalSoulsWonOverride ?? "",
          cellMeetingsHeld: (parsed.cellMeetingsHeld !== undefined && parsed.cellMeetingsHeld !== 0) ? parsed.cellMeetingsHeld : autoWednesdayVenueCount,
          totalCellAttendance: (parsed.totalCellAttendance !== undefined && parsed.totalCellAttendance !== 0) ? parsed.totalCellAttendance : autoWednesdayCellAttendance,
          newMembersOverride: parsed.newMembersOverride ?? "",
          spectacularEvent: parsed.spectacularEvent || "",
          offeringOverride: parsed.offeringOverride ?? "",
          tithesOverride: parsed.tithesOverride ?? "",
          partnershipsOverride: parsed.partnershipsOverride ?? "",
          firstFruitsOverride: parsed.firstFruitsOverride ?? "",
        });
        return;
      } catch (e) {
        console.error("Error loading bc report storage", e);
      }
    }

    setBcReportState((prev) => ({
      ...prev,
      gcName: defaultGc,
      serviceStarted: "9:00pm",
      serviceEnded: "12:00pm",
      messageTitle: "",
      preacherK: "",
      messageK: "",
      preacherLJ: "",
      messageLJ: "",
      preacherUJ: "",
      messageUJ: "",
      preacherI: "",
      messageI: "",
      altarCall: 0,
      cellEvangelism: 0,
      outreachSouls: 0,
      totalSoulsWonOverride: "",
      cellMeetingsHeld: autoWednesdayVenueCount,
      totalCellAttendance: autoWednesdayCellAttendance,
      newMembersOverride: "",
      spectacularEvent: "",
      offeringOverride: "",
      tithesOverride: "",
      partnershipsOverride: "",
      firstFruitsOverride: "",
    }));
  }, [selectedDate, branchObj.id, branchObj.name, autoWednesdayCellAttendance, autoWednesdayVenueCount]);

  const updateBcReportField = (field: keyof BCReportState, val: any) => {
    setBcReportState((prev) => {
      const updated = { ...prev, [field]: val };
      if (selectedDate) {
        const storageKey = `cm_bc_report_${branchObj.id || "main"}_${selectedDate}`;
        localStorage.setItem(storageKey, JSON.stringify(updated));
      }
      return updated;
    });
  };

  // Teachers mapped to churches for preacher selection
  const teachersByChurch = useMemo(() => {
    const isTeacher = (m: Member) =>
      ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) ||
      m.type === MemberType.TEACHER ||
      (m.role && m.role !== "NONE");

    const getFor = (cKey: string) => {
      return data.members
        .filter(
          (m) =>
            isTeacher(m) &&
            m.assignedChurch === cKey &&
            matchesScope(m, activeBranchId || branchObj.id, data.settings?.organization)
        )
        .sort((a, b) => a.name.localeCompare(b.name));
    };

    return {
      K: getFor("K"),
      LJ: getFor("LJ"),
      UJ: getFor("UJ"),
      I: getFor("I"),
    };
  }, [data.members, activeBranchId, branchObj.id, data.settings?.organization]);

  // Aggregate children made members just for that Sunday
  const autoNewMembersCount = useMemo(() => {
    if (!selectedDate) return 0;
    const isTeacher = (m: Member) =>
      ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) ||
      m.type === MemberType.TEACHER ||
      (m.role && m.role !== "NONE");

    return data.members.filter((m) => {
      if (isTeacher(m)) return false;
      if (m.type !== MemberType.MEMBER) return false;
      const joinedOn =
        m.joinedDate &&
        (m.joinedDate === selectedDate || m.joinedDate.startsWith(selectedDate));
      return (
        joinedOn &&
        matchesScope(m, activeBranchId || branchObj.id, data.settings?.organization)
      );
    }).length;
  }, [data.members, selectedDate, activeBranchId, branchObj.id, data.settings?.organization]);

  // Aggregate finances for that service/Sunday from data.transactions
  const serviceFinances = useMemo(() => {
    if (!selectedDate) {
      return { offering: 0, tithes: 0, partnerships: 0, firstFruits: 0, total: 0 };
    }
    const txns = (data.transactions || []).filter(
      (t) =>
        t.date === selectedDate &&
        t.type === "INCOME" &&
        matchesScope(t, activeBranchId || branchObj.id, data.settings?.organization)
    );

    let offering = 0;
    let tithes = 0;
    let partnerships = 0;
    let firstFruits = 0;

    txns.forEach((t) => {
      const cat = (t.category || "").toLowerCase();
      if (cat.includes("offering")) {
        offering += t.amount;
      } else if (cat.includes("tithe")) {
        tithes += t.amount;
      } else if (cat.includes("partner")) {
        partnerships += t.amount;
      } else if (cat.includes("first fruit")) {
        firstFruits += t.amount;
      } else {
        offering += t.amount;
      }
    });

    const total = offering + tithes + partnerships + firstFruits;
    return { offering, tithes, partnerships, firstFruits, total };
  }, [data.transactions, selectedDate, activeBranchId, branchObj.id, data.settings?.organization]);

  // Helper to identify whether a child is a First Timer on a given date
  // (1st attendance session or joined on that date, or explicitly MemberType.VISITOR)
  const isFirstTimerOnDate = (m: Member, dateStr: string): boolean => {
    if (isVisitorMember(m, data.settings)) return true;
    const isGuestCategory =
      isFnfMember(m, data.settings) ||
      m.previousType === MemberType.VISITOR ||
      (m.previousType as string) === "Visitor";
    if (!isGuestCategory) return false;
    if (m.joinedDate && m.joinedDate.startsWith(dateStr)) return true;
    // Count how many distinct attendance dates (up to dateStr) this child has been marked present
    const attendedDates = new Set<string>();
    data.attendance.forEach((r) => {
      if (r.date <= dateStr && (r.presentMemberIds || []).includes(m.id)) {
        attendedDates.add(r.date);
      }
    });
    return attendedDates.size <= 1 && m.previousType === MemberType.VISITOR;
  };

  const isFnfOnDate = (m: Member, dateStr: string): boolean => {
    if (isFirstTimerOnDate(m, dateStr)) return false;
    return isFnfMember(m, data.settings) || isVisitorMember(m, data.settings);
  };

  // Aggregate attendance: Pastors, Shepherds, Members per church, First Timers, FNF, Total
  const serviceAttendance = useMemo(() => {
    if (!selectedDate) {
      return {
        pastors: 0,
        shepherds: 0,
        countI: 0,
        countK: 0,
        countL: 0,
        countU: 0,
        countN: 0,
        firstTimers: 0,
        fnf: 0,
        totalAttendance: 0,
        firstTimersList: [] as Member[],
      };
    }

    const branchRecords = data.attendance.filter(
      (r) =>
        r.date === selectedDate &&
        matchesScope(r, activeBranchId || branchObj.id, data.settings?.organization, data.members)
    );

    const allPresentIds = new Set<string>();
    branchRecords.forEach((r) => {
      (r.presentMemberIds || []).forEach((id) => allPresentIds.add(id));
    });

    const presentMembersList: Member[] = [];
    allPresentIds.forEach((id) => {
      const mem = data.members.find((m) => m.id === id);
      if (mem) {
        if (!matchesScope(mem, activeBranchId || branchObj.id, data.settings?.organization)) {
          return;
        }
        presentMembersList.push(mem);
      }
    });

    // Pastors: Zonal Head, Branch Coordinator, Directorate Head, or Pastor / Rev. / Bishop category
    const isPastor = (m: Member) =>
      m.type === MemberType.PASTOR ||
      m.type === MemberType.REV ||
      m.type === MemberType.BISHOP ||
      m.role === "BRANCH_COORDINATOR" ||
      m.role === "ZONAL_HEAD" ||
      m.role === "DIRECTORATE_HEAD" ||
      m.role?.includes("COORDINATOR") ||
      m.role?.includes("PASTOR");

    // Shepherds: every other teacher within I, K, LJ, and UJ
    const isTeacher = (m: Member) =>
      ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) ||
      m.type === MemberType.TEACHER ||
      (m.role && m.role !== "NONE");

    const isShepherd = (m: Member) => !isPastor(m) && isTeacher(m);

    let pastors = 0;
    let shepherds = 0;
    presentMembersList.forEach((m) => {
      if (isPastor(m)) pastors++;
      else if (isShepherd(m)) shepherds++;
    });

    // Count regular members per church (not teachers/pastors)
    const getChurchMembersCount = (cKey: string) => {
      const recs = branchRecords.filter((r) => r.churchId === cKey);
      if (recs.length === 0) return 0;
      const seen = new Set<string>();
      recs.forEach((rec) => {
        (rec.presentMemberIds || []).forEach((id) => {
          const m = data.members.find((mem) => mem.id === id);
          if (m && matchesScope(m, activeBranchId || branchObj.id, data.settings?.organization)) {
            if (!isPastor(m) && !isShepherd(m) && m.type === MemberType.MEMBER) {
              seen.add(id);
            }
          }
        });
      });
      return seen.size;
    };

    const countI = getChurchMembersCount("I");
    const countK = getChurchMembersCount("K");
    const countL = getChurchMembersCount("LJ");
    const countU = getChurchMembersCount("UJ");
    const countN = getChurchMembersCount("N");

    let firstTimers = 0;
    let fnf = 0;
    const firstTimersList: Member[] = [];
    presentMembersList.forEach((m) => {
      if (!isPastor(m) && !isShepherd(m)) {
        if (isFirstTimerOnDate(m, selectedDate)) {
          firstTimers++;
          firstTimersList.push(m);
        } else if (isFnfOnDate(m, selectedDate)) {
          fnf++;
        }
      }
    });

    const totalAttendance = pastors + shepherds + countI + countK + countL + countU + countN + firstTimers + fnf;

    return {
      pastors,
      shepherds,
      countI,
      countK,
      countL,
      countU,
      countN,
      firstTimers,
      fnf,
      totalAttendance,
      firstTimersList,
    };
  }, [data.attendance, data.members, selectedDate, activeBranchId, branchObj.id, data.settings]);

  // Listen to real-time dataUpdated events so reports always stay in sync with attendance
  useEffect(() => {
    const handleSync = () => {
      onUpdate();
    };
    window.addEventListener("dataUpdated", handleSync);
    return () => window.removeEventListener("dataUpdated", handleSync);
  }, [onUpdate]);

  const [activeTab, setActiveTab] = useState<
    "WHATSAPP" | "DYNAMIC" | "PROMOTIONS" | "KPI" | "DIVISION" | "DATA" | "EXECUTIVE" | "ANNUAL" | "AWARDS"
  >(() => {
    return (
      (sessionStorage.getItem("reports_activeTab") as
        "WHATSAPP" | "DYNAMIC" | "PROMOTIONS" | "KPI" | "DIVISION" | "DATA" | "EXECUTIVE" | "ANNUAL" | "AWARDS") || "WHATSAPP"
    );
  });

  useEffect(() => {
    sessionStorage.setItem("reports_activeTab", activeTab);
  }, [activeTab]);
  const [importMsg, setImportMsg] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Executive Report State
  const [execTimeframe, setExecTimeframe] = useState<"1M" | "3M" | "1Y">(
    () =>
      (sessionStorage.getItem("reports_execTimeframe") as "1M" | "3M" | "1Y") ||
      "1M",
  );

  useEffect(() => {
    sessionStorage.setItem("reports_execTimeframe", execTimeframe);
  }, [execTimeframe]);
  const [execReportContent, setExecReportContent] = useState("");
  const [isGeneratingExec, setIsGeneratingExec] = useState(false);

  // KPI/Target Edit State
  const [editTargets, setEditTargets] = useState<Record<string, number>>(
    data.targets || {},
  );

  // Get active churches from settings
  const availableChurches = Array.isArray(data.settings?.churches) ? data.settings?.churches : ["UJ", "LJ", "K", "I", "N"];

  const fileInputRef = useRef<HTMLInputElement>(null);
  const currentYear = new Date().getFullYear();
  const sundaysCurrentYear = getSundaysInYear(currentYear);
  const isAdmin = ["ADMIN", "SUPER_ADMIN", "ZONAL_HEAD"].includes(
    currentUser.role || "",
  );
  const isSuperAdmin = isSuperAdminUser(currentUser);

  const visibleTabs = useMemo(() => {
    const all: { id: "WHATSAPP" | "DYNAMIC" | "PROMOTIONS" | "KPI" | "DIVISION" | "DATA" | "EXECUTIVE" | "ANNUAL" | "AWARDS"; icon: any; label: string }[] = [
      { id: "WHATSAPP", icon: MessageCircle, label: "Report" },
      { id: "DYNAMIC", icon: Sliders, label: "Dynamic Builder" },
      { id: "AWARDS", icon: Award, label: "Year-End Awards" },
      { id: "PROMOTIONS", icon: GraduationCap, label: "Due Soon" },
      { id: "KPI", icon: Target, label: "KPIs" },
      { id: "DIVISION", icon: Users, label: "Shepherd Division" },
      { id: "EXECUTIVE", icon: Briefcase, label: "Executive" },
      { id: "DATA", icon: Database, label: "Data" },
      { id: "ANNUAL", icon: Calendar, label: "Annual Record" },
    ];
    if (isSuperAdmin || currentUser.role === "ADMIN") return all;
    return all.filter(
      (tab) =>
        tab.id === "PROMOTIONS" ||
        tab.id === "DYNAMIC" ||
        hasRoleSubfeature(data, currentUser.role || "", "Reports", tab.id)
    );
  }, [data, currentUser.role, isSuperAdmin]);

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.some((t) => t.id === activeTab)) {
      setActiveTab(visibleTabs[0].id);
    }
  }, [visibleTabs, activeTab]);

  // Get all unique dates from attendance records + Sundays
  const availableDates = useMemo(() => {
    const recordedDates = data.attendance.map((r) => r.date);
    const sundayDates = sundaysCurrentYear.map(
      (d) => d.toISOString().split("T")[0],
    );
    const allDates = Array.from(new Set([...recordedDates, ...sundayDates]));
    return allDates.sort(
      (a, b) => new Date(b).getTime() - new Date(a).getTime(),
    );
  }, [data.attendance, sundaysCurrentYear]);

  useEffect(() => {
    if (!selectedDate && availableDates.length > 0) {
      const today = new Date().toISOString().split("T")[0];
      if (availableDates.includes(today)) {
        setSelectedDate(today);
      } else {
        // Find closest past date or just first available
        const pastDates = availableDates.filter((d) => d <= today);
        setSelectedDate(
          pastDates.length > 0 ? pastDates[0] : availableDates[0],
        );
      }
    }
  }, [availableDates, selectedDate]);

  // Update edit targets when data changes
  useEffect(() => {
    if (data.targets) {
      setEditTargets(data.targets);
    }
  }, [data.targets]);

  // --- KPI Calculation Logic ---
  const kpiStats = useMemo(() => {
    if (!isAdmin) return [];

    // Dynamic order based on settings
    return availableChurches.map((church) => {
      // Calculate Avg Attendance (Last 5 weeks)
      const attendance = data.attendance.filter((r) => r.churchId === church);
      const sortedAttendance = [...attendance].sort(
        (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
      );
      const last5 = sortedAttendance.slice(-5);

      // Avg Weekly
      let totalAtt = 0;
      last5.forEach((r) => {
        const kids = r.presentMemberIds.filter((id) => {
          const m = data.members.find((mem) => mem.id === id);
          return m && !["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type);
        }).length;
        totalAtt += kids;
      });
      const avg = last5.length ? Math.round(totalAtt / last5.length) : 0;

      // Current Population (Active + FNF + First Timers if separated)
      const population = data.members.filter(
        (m) =>
          m.assignedChurch === church &&
          [MemberStatus.ACTIVE, MemberStatus.INCONSISTENT, MemberStatus.NOT_ACTIVE].includes(m.status) &&
          (m.type === MemberType.MEMBER || isFnfMember(m, data.settings) || isVisitorMember(m, data.settings)),
      ).length;

      return {
        church,
        avg,
        population,
        target: editTargets[church] || 0,
      };
    });
  }, [data, editTargets, isAdmin, availableChurches]);

  const handleSaveTargets = () => {
    Promise.resolve();
    setImportMsg({ type: "success", text: "Targets updated successfully!" });
    setTimeout(() => setImportMsg(null), 3000);
    onUpdate();
  };

  // --- Executive Report Logic ---
  const generateExecutiveReport = async () => {
    if (!process.env.GEMINI_API_KEY) {
      setExecReportContent("Error: AI API Key not configured.");
      return;
    }

    setIsGeneratingExec(true);
    setExecReportContent("");

    try {
      const now = new Date();
      let startDate = new Date();

      if (execTimeframe === "1M") startDate.setMonth(now.getMonth() - 1);
      if (execTimeframe === "3M") startDate.setMonth(now.getMonth() - 3);
      if (execTimeframe === "1Y") startDate.setFullYear(now.getFullYear() - 1);

      // 1. Gather Data
      const relevantAttendance = data.attendance.filter(
        (r) =>
          new Date(r.date) >= startDate &&
          (activeChurch as string === "CM" || r.churchId === activeChurch),
      );
      const relevantOutreach = (data.outreachSessions || []).filter(
        (s) => new Date(s.date) >= startDate,
      );

      // Calculate Stats
      const totalAttendance = relevantAttendance.reduce(
        (acc, r) => acc + r.presentMemberIds.length,
        0,
      );
      const avgAttendance = relevantAttendance.length
        ? Math.round(totalAttendance / relevantAttendance.length)
        : 0;

      const newMembers = data.members.filter(
        (m) =>
          new Date(m.joinedDate) >= startDate &&
          m.status !== MemberStatus.ARCHIVED &&
          (activeChurch === "CM" || m.assignedChurch === activeChurch),
      ).length;
      const activeMembers = data.members.filter(
        (m) =>
          [MemberStatus.ACTIVE, MemberStatus.INCONSISTENT, MemberStatus.NOT_ACTIVE].includes(m.status) &&
          (activeChurch === "CM" || m.assignedChurch === activeChurch),
      ).length;

      // Outreach Stats
      const totalVisits = relevantOutreach.reduce(
        (acc, s) => acc + (s.visitedMemberIds?.length || 0),
        0,
      );
      const completedSessions = relevantOutreach.filter(
        (s) => s.status === "COMPLETED",
      ).length;

      // Prepare Prompt
      const prompt = `
            Act as a high-level executive consultant for a church organization. 
            Write a clear, simple, and professional executive summary report for the period of the last ${execTimeframe === "1M" ? "Month" : execTimeframe === "3M" ? "Quarter" : "Year"}.
            
            Context:
            - Branch: ${activeChurch === "CM" ? "All Branches (Combined Ministry)" : activeChurch + " Branch"}
            - Total Attendance Volume: ${totalAttendance}
            - Average Weekly Attendance: ${avgAttendance}
            - New Members Joined: ${newMembers}
            - Currently Active Members: ${activeMembers}
            - Outreach Sessions Completed: ${completedSessions}
            - Total Outreach Visits Made: ${totalVisits}

            Structure the report with these sections:
            1. **Executive Summary**: A brief 2-3 sentence overview of the health of the branch/ministry.
            2. **Attendance & Engagement**: Analysis of the attendance numbers. Are we growing?
            3. **People & Retention**: Insights on new members and active base.
            4. **Outreach Impact**: Evaluation of the outreach efforts (prayers, visits).
            5. **Strategic Recommendations**: 2-3 actionable bullet points for the next period.

            Tone: Professional, encouraging, data-driven, yet simple to understand. Avoid jargon.
          `;

      const res = await fetch("/api/generate-executive-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        let errorMsg = errorData.error || `HTTP error ${res.status}`;
        if (typeof errorMsg === "object") errorMsg = JSON.stringify(errorMsg);
        throw new Error(errorMsg);
      }

      const responseData = await res.json();
      setExecReportContent(responseData.text || "Failed to generate report.");
    } catch (e: any) {
      console.error("AI Report Gen Error", e);
      let cleanMsg = e.message || "Error generating report. Please try again.";
      try {
        const parsed = JSON.parse(e.message);
        if (parsed.error && parsed.error.message) {
          cleanMsg = parsed.error.message;
        }
      } catch (err) { }
      setExecReportContent(`Could not generate report: ${cleanMsg}`);
    } finally {
      setIsGeneratingExec(false);
    }
  };

  const handleCopyExecReport = () => {
    navigator.clipboard.writeText(execReportContent);
    setCopiedReport(true);
    setTimeout(() => setCopiedReport(false), 2000);
  };

  const renderExecutiveView = () => (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2">
      <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6">
          <div>
            <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
              <Briefcase size={20} /> Executive Summary
            </h3>
            <p className="text-slate-500 text-xs">
              AI-powered insights for leadership.
            </p>
          </div>
          <div className="flex bg-slate-100 p-1 rounded-xl">
            {(["1M", "3M", "1Y"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setExecTimeframe(t)}
                className={`px-4 py-1.5 text-xs font-bold rounded-lg transition-all ${execTimeframe === t ? "bg-white text-indigo-600 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
              >
                {t === "1M" ? "Month" : t === "3M" ? "Quarter" : "Year"}
              </button>
            ))}
          </div>
        </div>

        {!execReportContent && !isGeneratingExec ? (
          <div className="text-center py-10 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
            <FileSpreadsheet className="mx-auto text-indigo-300 mb-3" size={40} />
            <h4 className="font-bold text-slate-700 mb-1">Ready to Generate</h4>
            <p className="text-xs text-slate-400 mb-4">
              Create a high-level report for the last{" "}
              {execTimeframe === "1M"
                ? "month"
                : execTimeframe === "3M"
                  ? "quarter"
                  : "year"}
              .
            </p>
            <button
              onClick={generateExecutiveReport}
              className="px-6 py-2 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 transition-colors shadow-lg shadow-indigo-200"
            >
              Generate Report
            </button>
          </div>
        ) : (
          <div className="relative">
            {isGeneratingExec && (
              <div className="absolute inset-0 bg-white/80 backdrop-blur-sm z-10 flex flex-col items-center justify-center rounded-2xl">
                <RefreshCw
                  size={32}
                  className="text-indigo-600 animate-spin mb-2"
                />
                <span className="text-xs font-bold text-indigo-600">
                  Analyzing Data...
                </span>
              </div>
            )}

            <div className="relative">
              <textarea
                value={execReportContent}
                onChange={(e) => setExecReportContent(e.target.value)}
                className="w-full h-96 p-4 bg-slate-50 border border-slate-200 rounded-2xl font-sans text-sm text-slate-700 leading-relaxed focus:ring-2 focus:ring-indigo-500 focus:outline-none resize-none"
                placeholder="Report will appear here..."
              />
              <div className="absolute top-2 right-2 flex gap-1">
                <button
                  onClick={generateExecutiveReport}
                  className="p-2 bg-white text-slate-400 hover:text-indigo-600 rounded-lg shadow-sm border border-slate-100"
                  title="Regenerate"
                >
                  <RefreshCw size={14} />
                </button>
              </div>
            </div>

            <div className="flex gap-3 mt-4">
              <button
                onClick={handleCopyExecReport}
                className={`flex-1 py-3 rounded-xl font-bold transition-all flex items-center justify-center gap-2 ${copiedReport ? "bg-green-600 text-white" : "bg-indigo-50 text-indigo-600 hover:bg-indigo-100"}`}
              >
                {copiedReport ? <CheckCircle size={18} /> : <Copy size={18} />}
                {copiedReport ? "Copied" : "Copy Report"}
              </button>
              <button
                onClick={() => {
                  const url = `mailto:?subject=Executive Report - ${activeChurch}&body=${encodeURIComponent(execReportContent)}`;
                  window.open(url);
                }}
                className="flex-1 py-3 bg-slate-800 text-white rounded-xl font-bold hover:bg-slate-900 transition-colors flex items-center justify-center gap-2"
              >
                <ArrowRight size={18} /> Share via Email
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  // --- WhatsApp Report Logic ---
  const generateReport = () => {
    if (!selectedDate) return "Please select a date to generate the report.";
    const parsedDate = new Date(selectedDate);
    const formattedDate = parsedDate.toLocaleDateString("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    });

    const renderListWithServices = (members: Member[], title: string, record: any) => {
      let out = `*${title} (${members.length})*\n`;
      members.forEach((m, idx) => {
        out += `${idx + 1}. ${m.name}\n`;
      });
      return out + `\n`;
    };

    const renderFirstTimersListWithDetails = (members: Member[], title: string = "FIRST TIMERS") => {
      let out = `*${title} (${members.length})*\n`;
      members.forEach((m, idx) => {
        const gender = m.gender === "MALE" ? "Male" : m.gender === "FEMALE" ? "Female" : "N/A";
        const parentContact = (m.parentPhone || m.phone || "").trim() || "N/A";
        const location = (m.address || "").trim() || "N/A";
        out += `${idx + 1}. ${m.name} (${gender} | ${parentContact} | ${location})\n`;
      });
      return out + `\n`;
    };
    if (activeTab === "DIVISION") {
      return formatDivisionReportText(divisions);
    }

    const availableChurches = Array.isArray(data.settings?.churches)
      ? data.settings?.churches
      : ["UJ", "LJ", "K", "I"];

    // 7-day window ending on selectedDate for weekly outreach & prayer accountability
    const selectedEndTs = new Date(`${selectedDate}T23:59:59`).getTime();
    const selectedStartTs = selectedEndTs - 7 * 24 * 60 * 60 * 1000;
    const isInReportWeek = (dateStr?: string) => {
      if (!dateStr) return false;
      if (dateStr === selectedDate) return true;
      const ts = new Date(`${dateStr}T12:00:00`).getTime();
      return !isNaN(ts) && ts >= selectedStartTs && ts <= selectedEndTs;
    };

    // Helper for outreach stats in report week
    const getOutreachCounts = (filterFn: (item: any) => boolean) => {
      const sessions = (data.outreachSessions || []).filter(
        (s) => isInReportWeek(s.date) && s.status === "COMPLETED" && filterFn(s)
      );
      const visits = sessions
        .filter((s) => s.sessionType === "VISIT" || !s.sessionType)
        .reduce((sum, s) => sum + (s.visitedMemberIds?.length || 0), 0);
      const calls = sessions
        .filter((s) => s.sessionType === "CALL" && s.outcome === "REACHED")
        .reduce((sum, s) => sum + (s.visitedMemberIds?.length || 0), 0);
      return { visits, calls };
    };

    // Helper for completed prayer count in report week
    const getPrayerCount = (filterFn: (item: any) => boolean) => {
      const prayers = (data.prayerSchedule || []).filter(
        (p) => isInReportWeek(p.date) && p.isCompleted && filterFn(p)
      );
      return prayers.length;
    };

    const userRole = currentUser.role || "";

    // =========================================================================
    // TIER 4: DIRECTORATE HEAD / ADMIN (Platform-Wide Aggregation Per Zone)
    // =========================================================================
    if (
      (userRole === "DIRECTORATE_HEAD" ||
        userRole === "SUPER_ADMIN" ||
        userRole === "ADMIN") &&
      (!activeBranchId || activeBranchId === "ALL") &&
      (activeChurch === "CM" || activeChurch === "All")
    ) {
      let report = `*CHILDREN'S MINISTRY DIRECTORATE REPORT*\n`;
      report += `${formattedDate}\n`;
      report += `============================\n\n`;

      const zones = data.settings.organization?.zones || [];
      let grandAttendance = 0;
      let grandFirstTimers = 0;
      let grandFNFs = 0;
      let grandTeachers = 0;
      let grandVisits = 0;
      let grandCalls = 0;
      let grandPrayers = 0;
      let hasData = false;

      zones.forEach((zone) => {
        let zoneAttendance = 0;
        let zoneJoy = 0;
        let zoneEnlargement = 0;
        let zoneSpecial = 0;
        let zoneFirstTimers = 0;
        let zoneFNFs = 0;
        let zoneTeachers = 0;
        const branchSummaries: string[] = [];

        (zone.branches || []).forEach((branch) => {
          let branchAtt = 0;
          availableChurches.forEach((church) => {
            const rec = data.attendance.find(
              (r) =>
                r.date === selectedDate &&
                r.churchId === church &&
                matchesScope(r, branch.id, data.settings?.organization, data.members)
            );
            if (rec) {
              branchAtt += rec.presentMemberIds.length;
              rec.presentMemberIds.forEach((id) => {
                const m = data.members.find((mem) => mem.id === id);
                if (m) {
                  if (isVisitorMember(m, data.settings)) zoneFirstTimers++;
                  else if (isFnfMember(m, data.settings)) zoneFNFs++;
                  if (
                    ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) ||
                    m.type === MemberType.TEACHER ||
                    (m.role && m.role !== "NONE")
                  ) {
                    zoneTeachers++;
                  } else {
                    const s = rec.serviceMap?.[m.id] || "JOY";
                    if (s === "JOY") zoneJoy++;
                    else if (s === "ENLARGEMENT") zoneEnlargement++;
                    else if (s === "SPECIAL") zoneSpecial++;
                  }
                }
              });
            }
          });
          if (branchAtt > 0) branchSummaries.push(`${branch.name}: ${branchAtt}`);
          zoneAttendance += branchAtt;
        });

        const zoneOutreach = getOutreachCounts((s) =>
          (zone.branches || []).some((b) => b.id === s.branchId || b.name === s.branchId)
        );
        const zonePrayer = getPrayerCount((p) =>
          (p.assignedMemberIds || []).some((id) => {
            const m = data.members.find((mem) => mem.id === id);
            return m && (m.zoneId === zone.id || (zone.branches || []).some((b) => b.id === m.branchId));
          })
        );

        if (zoneAttendance > 0 || zoneOutreach.visits > 0 || zonePrayer > 0) {
          hasData = true;
          report += `*ZONE: ${zone.name.toUpperCase()}*\n`;
          report += `• Total Attendance: ${zoneAttendance}\n`;
          report += `• Services: Joy (${zoneJoy}) | Enlargement (${zoneEnlargement})` + (zoneSpecial > 0 ? ` | Special (${zoneSpecial})` : "") + `\n`;
          report += `• Branches: ${branchSummaries.join(" | ") || "No branches"}\n`;
          if (!isFnfCombined(data.settings)) {
            report += `• First Timers: ${zoneFirstTimers} | FNFs: ${zoneFNFs} | Shepherds: ${zoneTeachers}\n`;
          } else {
            report += `• FNFs: ${zoneFNFs} | Shepherds: ${zoneTeachers}\n`;
          }

        }

        grandAttendance += zoneAttendance;
        grandFirstTimers += zoneFirstTimers;
        grandFNFs += zoneFNFs;
        grandTeachers += zoneTeachers;
        grandVisits += zoneOutreach.visits;
        grandCalls += zoneOutreach.calls;
        grandPrayers += zonePrayer;
      });

      report += `============================\n`;
      report += `*DIRECTORATE GRAND TOTALS*\n`;
      report += `• Total Platform Attendance: ${grandAttendance}\n`;
      if (!isFnfCombined(data.settings)) {
        report += `• Total First Timers: ${grandFirstTimers}\n`;
        report += `• Total FNFs: ${grandFNFs}\n`;
      } else {
        report += `• Total FNFs: ${grandFNFs}\n`;
      }
      report += `• Total Active Shepherds: ${grandTeachers}\n`;


      if (!hasData) {
        report += `\n_No attendance or outreach data recorded yet for this date._`;
      }
      return report.trim();
    }

    // =========================================================================
    // TIER 3: ZONAL HEAD (All Branches Under That Zone Aggregated)
    // =========================================================================
    if (
      userRole === "ZONAL_HEAD" ||
      (activeBranchId && activeBranchId.startsWith("ZONE:"))
    ) {
      const targetZoneId = activeBranchId?.startsWith("ZONE:")
        ? activeBranchId.replace("ZONE:", "")
        : currentUser.zoneId;

      const zone =
        data.settings.organization?.zones?.find(
          (z) => z.id === targetZoneId || z.name.toLowerCase() === (targetZoneId || "").toLowerCase()
        ) || data.settings.organization?.zones?.[0];

      const zoneName = zone?.name || "Zone";
      let report = `*${zoneName.toUpperCase()} - ZONAL SUMMARY REPORT*\n`;
      report += `${formattedDate}\n`;
      report += `============================\n\n`;

      let zoneTotalAtt = 0;
      let hasData = false;

      (zone?.branches || []).forEach((branch) => {
        let branchAtt = 0;
        let branchJoy = 0;
        let branchEnlargement = 0;
        let branchSpecial = 0;
        let branchKids = 0;
        let branchTeachers = 0;
        let branchFT = 0;
        const churchBreakdown: string[] = [];

        availableChurches.forEach((church) => {
          const rec = data.attendance.find(
            (r) =>
              r.date === selectedDate &&
              r.churchId === church &&
              matchesScope(r, branch.id, data.settings?.organization, data.members)
          );
          if (rec) {
            const count = rec.presentMemberIds.length;
            branchAtt += count;
            if (count > 0) churchBreakdown.push(`${church}: ${count}`);
            rec.presentMemberIds.forEach((id) => {
              const m = data.members.find((mem) => mem.id === id);
              if (m) {
                if (isVisitorMember(m, data.settings)) branchFT++;
                else if (isFnfMember(m, data.settings)) branchFT++;
                if (
                  ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) ||
                  m.type === MemberType.TEACHER ||
                  (m.role && m.role !== "NONE")
                ) {
                  branchTeachers++;
                } else {
                  branchKids++;
                  const s = rec.serviceMap?.[m.id] || "JOY";
                  if (s === "JOY") branchJoy++;
                  else if (s === "ENLARGEMENT") branchEnlargement++;
                  else if (s === "SPECIAL") branchSpecial++;
                }
              }
            });
          }
        });

        if (branchAtt > 0) {
          hasData = true;
          report += `*BRANCH: ${branch.name}*\n`;
          if (churchBreakdown.length > 0) {
            churchBreakdown.forEach((cb) => {
              report += `• ${cb}\n`;
            });
          } else {
            report += `_No records_\n`;
          }
          report += `*Total Branch Attendance: ${branchAtt}*\n\n`;
        }

        zoneTotalAtt += branchAtt;
      });

      report += `============================\n`;
      report += `*${zoneName.toUpperCase()} TOTALS*\n`;
      report += `• Total Attendance: ${zoneTotalAtt}\n`;

      if (!hasData) {
        report += `\n_No attendance data recorded yet for this date._`;
      }
      return report.trim();
    }

    // =========================================================================
    // TIER 2: BRANCH COORDINATOR (Mega Center Service Reporting)
    // =========================================================================
    const generateBranchCoordinatorReport = () => {
      const parts = selectedDate.split("-");
      const dateFormatted = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}.` : `${selectedDate}.`;
      const gc = (bcReportState.gcName || (branchObj.name || "THESAURUS")).toUpperCase().replace(/\s*BRANCH$/i, "");

      const effectiveOffering =
        bcReportState.offeringOverride !== undefined && bcReportState.offeringOverride !== ""
          ? bcReportState.offeringOverride
          : serviceFinances.offering;

      const effectiveTithes =
        bcReportState.tithesOverride !== undefined && bcReportState.tithesOverride !== ""
          ? bcReportState.tithesOverride
          : (serviceFinances.tithes > 0 ? serviceFinances.tithes : "");

      const effectivePartnerships =
        bcReportState.partnershipsOverride !== undefined && bcReportState.partnershipsOverride !== ""
          ? bcReportState.partnershipsOverride
          : (serviceFinances.partnerships > 0 ? serviceFinances.partnerships : "");

      const effectiveFirstFruits =
        bcReportState.firstFruitsOverride !== undefined && bcReportState.firstFruitsOverride !== ""
          ? bcReportState.firstFruitsOverride
          : (serviceFinances.firstFruits > 0 ? serviceFinances.firstFruits : "");

      const calcTotalFinance =
        (Number(effectiveOffering) || 0) +
        (Number(effectiveTithes) || 0) +
        (Number(effectivePartnerships) || 0) +
        (Number(effectiveFirstFruits) || 0);
      const effectiveTotalFinance = calcTotalFinance > 0 ? calcTotalFinance : (serviceFinances.total || 0);

      const effectiveNewMembers =
        bcReportState.newMembersOverride !== undefined && bcReportState.newMembersOverride !== ""
          ? bcReportState.newMembersOverride
          : autoNewMembersCount;

      const effectiveTotalSoulsWon =
        bcReportState.totalSoulsWonOverride !== undefined && bcReportState.totalSoulsWonOverride !== ""
          ? bcReportState.totalSoulsWonOverride
          : (Number(bcReportState.altarCall || 0) +
            Number(bcReportState.cellEvangelism || 0) +
            Number(bcReportState.outreachSouls || 0));

      const sharedMessage = (bcReportState.messageTitle || bcReportState.messageK || "").trim();

      const formatPreacherMessage = (preacher?: string, message?: string) => {
        const p = (preacher || "").trim().toUpperCase();
        const m = (message || "").trim().toUpperCase();
        if (!p && !m) return " / ";
        if (p && !m) return `${p} / `;
        if (!p && m) return ` / ${m}`;
        return `${p} / ${m}`;
      };

      let r = `MEGA CENTER SERVICE\n`;
      r += `DATE: ${dateFormatted}\n\n`;
      r += `GC: ${gc}\n`;
      r += `TOTAL ATTENDANCE\n`;
      r += `PASTORS - ${serviceAttendance.pastors}\n`;
      r += `SHEPHERDS - ${serviceAttendance.shepherds}\n\n`;

      r += `MEMBERS:\n`;
      r += `I CHURCH - ${serviceAttendance.countI}\n`;
      r += `K CHURCH - ${serviceAttendance.countK}\n`;
      r += `LJ CHURCH - ${serviceAttendance.countL}\n`;
      r += `UJ CHURCH - ${serviceAttendance.countU}\n`;
      if (serviceAttendance.countN > 0) {
        r += `N CHURCH - ${serviceAttendance.countN}\n`;
      }
      if (!isFnfCombined(data.settings)) {
        r += `FIRST TIMERS - ${serviceAttendance.firstTimers}\n`;
        r += `FNFS - ${serviceAttendance.fnf}\n\n`;
      } else {
        r += `FIRST TIMERS - ${serviceAttendance.firstTimers}\n`;
        r += `FNFS - ${serviceAttendance.fnf}\n\n`;
      }

      if (serviceAttendance.firstTimersList && serviceAttendance.firstTimersList.length > 0) {
        r += renderFirstTimersListWithDetails(serviceAttendance.firstTimersList, "FIRST TIMERS DETAILS");
      }

      r += `TOTAL ATTENDANCE : ${serviceAttendance.totalAttendance}\n\n`;

      r += `FINANCE\n`;
      r += `Offering: GHC ${effectiveOffering}\n`;
      r += `Tithes: ${effectiveTithes ? `GHC ${effectiveTithes}` : ""}\n`;
      r += `Partnerships: ${effectivePartnerships ? `GHC ${effectivePartnerships}` : ""}\n`;
      r += `First Fruits: ${effectiveFirstFruits ? `GHC ${effectiveFirstFruits}` : ""}\n\n`;
      r += `Total: GHC ${effectiveTotalFinance}\n\n`;

      r += `TIME SERVICE STARTED: ${bcReportState.serviceStarted || "9:00pm"}\n`;
      r += `TIME SERVICE ENDED: ${bcReportState.serviceEnded || "12:00pm"}\n\n`;

      r += `PREACHER / MESSAGE TITLE:\n`;
      r += `K CHURCH - ${formatPreacherMessage(bcReportState.preacherK, sharedMessage)}\n`;
      r += `LJ CHURCH - ${formatPreacherMessage(bcReportState.preacherLJ, sharedMessage)}\n`;
      r += `UJ-CHURCH - ${formatPreacherMessage(bcReportState.preacherUJ, sharedMessage)}\n`;
      r += `I CHURCH - ${formatPreacherMessage(bcReportState.preacherI, sharedMessage)}\n`;
      r += `NUMBER OF NEW MEMBERS - ${effectiveNewMembers}\n\n`;

      r += `SOUL WINNING REPORT\n`;
      r += `ALTAR CALL - ${bcReportState.altarCall || 0}\n`;
      r += `CELL EVANGELISM - ${bcReportState.cellEvangelism || 0}\n`;
      r += `OUTREACH - ${bcReportState.outreachSouls || 0}\n`;
      r += `TOTAL SOULS WON WITHIN THE WEEK - ${effectiveTotalSoulsWon}\n\n`;

      const effectiveCellAttendance =
        bcReportState.totalCellAttendance !== undefined && bcReportState.totalCellAttendance !== 0
          ? bcReportState.totalCellAttendance
          : autoWednesdayCellAttendance;

      const effectiveCellMeetings =
        bcReportState.cellMeetingsHeld !== undefined && bcReportState.cellMeetingsHeld !== 0
          ? bcReportState.cellMeetingsHeld
          : autoWednesdayVenueCount;

      r += `CELL SYSTEM REPORT\n`;
      r += `NUMBER OF CELL MEETINGS HELD - ${effectiveCellMeetings}\n`;
      if (autoWednesdayVenues.length > 0) {
        r += `LC VENUES (${autoWednesdayVenues.length}) - ${autoWednesdayVenues.join(", ")}\n`;
      }
      r += `TOTAL CELL ATTENDANCE - ${effectiveCellAttendance}\n\n`;

      r += `SPECTACULAR EVENT: ${bcReportState.spectacularEvent || ""}\n`;

      return r;
    };

    const isActuallyTeacher =
      (userRole === "TEACHER" || currentUser.role === "TEACHER") &&
      currentUser.role !== "BRANCH_COORDINATOR" &&
      !isAdmin;

    const isBranchCoordinator =
      currentUser.role === "BRANCH_COORDINATOR" ||
      (isAdmin && reportFormat === "BRANCH_COORDINATOR");

    // Branch Coordinator Mega Center Template priority
    if (isBranchCoordinator && reportFormat === "BRANCH_COORDINATOR") {
      return generateBranchCoordinatorReport();
    }

    // =========================================================================
    // MULTI-CHURCH CONSOLIDATION FOR ALL / CM CHURCH (Branch-wide / Admin)
    // =========================================================================
    function renderMultiChurchBranchReport() {
      const branchRecords = data.attendance.filter(
        (r) =>
          r.date === selectedDate &&
          availableChurches.includes(r.churchId) &&
          matchesScope(r, activeBranchId, data.settings.organization, data.members)
      );

      if (branchRecords.length === 0) {
        return "";
      }

      const allPresentIds = new Set<string>();
      branchRecords.forEach((r) => {
        r.presentMemberIds.forEach((id) => allPresentIds.add(id));
      });

      const presentMembers = data.members.filter((m) => allPresentIds.has(m.id));
      presentMembers.sort((a, b) => a.name.localeCompare(b.name));

      const teachers = presentMembers.filter(
        (m) =>
          ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) ||
          m.type === MemberType.TEACHER ||
          (m.role && m.role !== "NONE"),
      );

      const allChildren = presentMembers.filter(
        (m) =>
          !["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) &&
          m.type !== MemberType.TEACHER &&
          (!m.role || m.role === "NONE"),
      );

      const globalEventName = branchRecords.find((r) => r.eventName)?.eventName;
      const totalCount = allChildren.length + teachers.length;

      const branchTitle = (branchObj?.name || "ALL CHURCH").toUpperCase().replace(/\s*BRANCH$/i, "");
      let report = `*${branchTitle} ATTENDANCE REPORT*\n${formattedDate}\n`;
      if (globalEventName) report += `*${globalEventName}*\n`;
      report += `------------------------------\n`;
      report += `*TOTAL PRESENT: ${totalCount}*\n`;

      // Church department breakdown
      const churchCounts: string[] = [];
      availableChurches.forEach((c) => {
        const cRec = branchRecords.find((r) => r.churchId === c);
        if (cRec && cRec.presentMemberIds.length > 0) {
          churchCounts.push(`${c}: ${cRec.presentMemberIds.length}`);
        }
      });
      if (churchCounts.length > 0) {
        report += `(${churchCounts.join(" | ")})\n\n`;
      } else {
        report += `\n`;
      }

      // Render breakdown for each department with attendees
      availableChurches.forEach((c) => {
        const cRec = branchRecords.find((r) => r.churchId === c);
        if (!cRec || cRec.presentMemberIds.length === 0) return;

        const cMembers = allChildren.filter((m) => cRec.presentMemberIds.includes(m.id));
        const cTeachers = teachers.filter((m) => cRec.presentMemberIds.includes(m.id));
        const cTotal = cMembers.length + cTeachers.length;

        report += `==============================\n`;
        report += `*${c} CHURCH (${cTotal})*\n`;
        report += `==============================\n`;

        const members = cMembers.filter((m) => m.type === MemberType.MEMBER);
        const firstTimers = cMembers.filter((m) => isFirstTimerOnDate(m, selectedDate));
        const fnfs = cMembers.filter((m) => isFnfOnDate(m, selectedDate));
        const notMembers = cMembers.filter((m) => m.type === MemberType.NOT_MEMBER);

        if (members.length > 0) report += renderListWithServices(members, "MEMBERS", cRec);
        else report += `*MEMBERS (0)*\n_None_\n\n`;

        if (firstTimers.length > 0) report += renderFirstTimersListWithDetails(firstTimers, "FIRST TIMERS");
        if (fnfs.length > 0) report += renderListWithServices(fnfs, "FNFS", cRec);
        if (notMembers.length > 0) report += renderListWithServices(notMembers, "NOT A MEMBER", cRec);

        if (cTeachers.length > 0) {
          report += `*SHEPHERDS (${cTeachers.length})*\n`;
          cTeachers.forEach((m, i) => (report += `${i + 1}. ${formatMemberDisplayName(m, data.settings)}\n`));
          report += `\n`;
        }
      });

      return report.trim();
    }

    // =========================================================================
    // TIER 1: TEACHER / SINGLE CHURCH (Child names included in full detail)
    // =========================================================================
    function renderSingleChurch(churchId: string, branchObj?: { id?: string, name: string }) {
      const record = data.attendance.find(
        (r) =>
          r.date === selectedDate &&
          r.churchId === churchId &&
          matchesScope(r, activeBranchId, data.settings.organization, data.members)
      );
      if (!record) return "";

      const presentMembers = data.members.filter((m) => record.presentMemberIds.includes(m.id));
      presentMembers.sort((a, b) => a.name.localeCompare(b.name));

      const teachers = presentMembers.filter(
        (m) =>
          ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) ||
          m.type === MemberType.TEACHER ||
          (m.role && m.role !== "NONE"),
      );

      const allChildren = presentMembers.filter(
        (m) =>
          !["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) &&
          m.type !== MemberType.TEACHER &&
          (!m.role || m.role === "NONE"),
      );

      const globalEventName = data.attendance.find((r) => r.date === selectedDate && r.eventName)?.eventName;
      const eventNameToUse = record.eventName || globalEventName;

      const getService = (id: string) => record?.serviceMap?.[id] || "JOY";
      const totalJoy = allChildren.filter((m) => getService(m.id) === "JOY").length;
      const totalEnlargement = allChildren.filter((m) => getService(m.id) === "ENLARGEMENT").length;
      const totalSpecial = allChildren.filter((m) => getService(m.id) === "SPECIAL").length;
      const teachersCount = teachers.length;
      const totalCount = allChildren.length + teachersCount;

      let report = `*${churchId} CHURCH ATTENDANCE REPORT*\n${formattedDate}\n`;
      if (eventNameToUse) report += `*${eventNameToUse}*\n`;
      report += `------------------------------\n`;
      report += `*TOTAL PRESENT: ${totalCount}*\n`;

      const splits = [];
      splits.push(`Children: ${allChildren.length}`);
      if (teachersCount > 0) splits.push(`Shepherds: ${teachersCount}`);

      if (splits.length > 0) {
        report += `(${splits.join(" | ")})\n\n`;
      } else {
        report += `\n`;
      }

      const members = allChildren.filter((m) => m.type === MemberType.MEMBER);
      const firstTimers = allChildren.filter((m) => isFirstTimerOnDate(m, selectedDate));
      const fnfs = allChildren.filter((m) => isFnfOnDate(m, selectedDate));
      const notMembers = allChildren.filter((m) => m.type === MemberType.NOT_MEMBER);

      if (members.length > 0) report += renderListWithServices(members, "MEMBERS", record);
      else report += `*MEMBERS (0)*\n_None_\n\n`;

      if (firstTimers.length > 0) report += renderFirstTimersListWithDetails(firstTimers, "FIRST TIMERS");
      if (fnfs.length > 0) report += renderListWithServices(fnfs, "FNFS", record);
      if (notMembers.length > 0) report += renderListWithServices(notMembers, "NOT A MEMBER", record);

      if (teachers.length > 0) {
        report += `*SHEPHERDS (${teachers.length})*\n`;
        teachers.forEach((m, i) => (report += `${i + 1}. ${formatMemberDisplayName(m, data.settings)}\n`));
        report += `\n`;
      }

      return report.trim();
    }

    const currentBranchObj = currentUser.branchId
      ? { id: currentUser.branchId, name: currentUser.branchId }
      : undefined;

    let churchReport = "";
    if (activeChurch === "All" || activeChurch === "CM") {
      churchReport = renderMultiChurchBranchReport();
    } else {
      churchReport = renderSingleChurch(activeChurch, currentBranchObj);
    }

    if (!churchReport) {
      const scopeName =
        activeChurch === "All" || activeChurch === "CM"
          ? (branchObj?.name || "the branch")
          : `${activeChurch} Church`;
      return `No attendance data recorded for ${selectedDate} in ${scopeName}.`;
    }
    let finalReport = churchReport;

    // Add Church Outreach and Prayer Summary
    const churchOutreach = getOutreachCounts((s) =>
      (s.assignedMemberIds || []).some((id) => {
        const m = data.members.find((mem) => mem.id === id);
        return m && m.assignedChurch === activeChurch;
      })
    );
    const churchPrayer = getPrayerCount((p) =>
      (p.assignedMemberIds || []).some((id) => {
        const m = data.members.find((mem) => mem.id === id);
        return m && m.assignedChurch === activeChurch;
      })
    );



    if (includeDivisionsInReport && ["UJ", "LJ", "K", "I"].includes(activeChurch)) {
      const divisionsData = calculateChurchDivisions(data.members, [activeChurch]);
      finalReport += `\n\n============================\n\n` + formatDivisionReportText(divisionsData);
    }
    return finalReport;
  };

  const divisions = useMemo(() => {
    return calculateChurchDivisions(data.members, ["UJ", "LJ", "K", "I"]);
  }, [data.members]);

  const handleCopyDivisions = () => {
    const text = formatDivisionReportText(divisions);
    navigator.clipboard.writeText(text);
    setCopiedDivisionText(true);
    setTimeout(() => setCopiedDivisionText(false), 2000);
  };

  const handleCopyTeacherAssignment = (teacherName: string, members: Member[]) => {
    let text = `*Shepherd:* ${teacherName} (${members.length} Members)\n\n`;
    members.forEach((m, idx) => {
      const phoneStr = m.parentPhone || m.phone ? ` (${m.parentPhone || m.phone})` : "";
      text += `${idx + 1}. ${m.name}${phoneStr}\n`;
    });
    navigator.clipboard.writeText(text);
    setCopiedTeacherId(teacherName);
    setTimeout(() => setCopiedTeacherId(null), 2000);
  };

  const handleDownloadDivisionCSV = () => {
    const csvContent = formatDivisionCSV(divisions);
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute(
      "download",
      `shepherd_member_divisions_${new Date().toISOString().split("T")[0]}.csv`,
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCopyReport = () => {
    const text = generateReport();
    navigator.clipboard.writeText(text);
    setCopiedReport(true);
    setTimeout(() => setCopiedReport(false), 2000);
  };

  const handleOpenWhatsApp = () => {
    const text = generateReport();
    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, "_blank");
  };

  const handleDownloadBackup = () => {
    const dataStr =
      "data:text/json;charset=utf-8," +
      encodeURIComponent(JSON.stringify(data));
    const downloadAnchorNode = document.createElement("a");
    downloadAnchorNode.setAttribute("href", dataStr);
    downloadAnchorNode.setAttribute(
      "download",
      `cm_backup_${new Date().toISOString().split("T")[0]}.json`,
    );
    document.body.appendChild(downloadAnchorNode);
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target?.result;
      if (typeof content === "string") {
        const result = importData(content);
        if (result.success) {
          setImportMsg({ type: "success", text: result.message });
          onUpdate();
        } else {
          setImportMsg({ type: "error", text: result.message });
        }
        setTimeout(() => setImportMsg(null), 3000);
      }
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // --- Render Functions ---

  const isLeadershipViewer = useMemo(() => {
    const r = currentUser.role || "";
    return (
      isAdmin ||
      r === "ADMIN" ||
      r === "SUPER_ADMIN" ||
      r === "BRANCH_COORDINATOR" ||
      r === "ZONAL_HEAD" ||
      r === "DIRECTORATE_HEAD"
    );
  }, [currentUser.role, isAdmin]);

  const shepherdOwnChurch = useMemo(() => {
    if (currentUser.assignedChurch && currentUser.assignedChurch !== "All" && currentUser.assignedChurch !== "CM") {
      return currentUser.assignedChurch;
    }
    if (activeChurch !== "All" && activeChurch !== "CM") {
      return activeChurch;
    }
    return "UJ";
  }, [currentUser.assignedChurch, activeChurch]);

  const renderDivisionView = () => {
    const displayedChurches = !isLeadershipViewer
      ? [shepherdOwnChurch]
      : selectedDivisionChurch === "ALL"
        ? ["UJ", "LJ", "K", "I"]
        : [selectedDivisionChurch];

    return (
      <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2">
        {/* Banner Card */}
        <div className="bg-gradient-to-br from-indigo-900 via-indigo-800 to-slate-900 p-6 rounded-3xl text-white shadow-xl">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="p-2 bg-indigo-500/30 rounded-xl">
                  <Users size={20} className="text-indigo-200" />
                </span>
                <h3 className="text-xl font-bold">
                  {isLeadershipViewer ? "Shepherd and Member Division" : `My Shepherd Cohort (${shepherdOwnChurch} Church)`}
                </h3>
              </div>
              <p className="text-indigo-200 text-xs md:text-sm">
                {isLeadershipViewer
                  ? "Balanced member allocation across active shepherds."
                  : `Assigned members for ${formatMemberDisplayName(currentUser)} in ${shepherdOwnChurch} Church.`}
              </p>
            </div>
            {isLeadershipViewer && (
              <div className="flex flex-wrap gap-2 w-full md:w-auto">
                <button
                  onClick={handleCopyDivisions}
                  className={`flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl font-bold text-xs transition-all shadow-md ${copiedDivisionText ? "bg-green-500 text-white" : "bg-white text-indigo-900 hover:bg-indigo-50"}`}
                >
                  {copiedDivisionText ? <CheckCircle size={15} /> : <Copy size={15} />}
                  {copiedDivisionText ? "Copied All!" : "Copy WhatsApp Report"}
                </button>
                <button
                  onClick={handleDownloadDivisionCSV}
                  className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-700/60 hover:bg-indigo-700 text-white border border-indigo-500/30 rounded-xl font-bold text-xs transition-all shadow-md"
                >
                  <Download size={15} />
                  Export CSV
                </button>
              </div>
            )}
          </div>

          {/* Quick Church Filter Tabs (Leadership Only) */}
          {isLeadershipViewer && (
            <div className="flex bg-black/20 p-1 rounded-xl gap-1 overflow-x-auto">
              {["ALL", "UJ", "LJ", "K", "I"].map((c) => {
                const div = divisions[c];
                const countStr = div ? ` (${div.totalMembers}m / ${div.totalEligibleTeachers}s)` : "";
                return (
                  <button
                    key={c}
                    onClick={() => setSelectedDivisionChurch(c)}
                    className={`flex-1 min-w-[70px] py-2 px-3 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${selectedDivisionChurch === c ? "bg-white text-indigo-950 shadow-sm" : "text-indigo-200 hover:bg-white/10"}`}
                  >
                    {c === "ALL" ? "All Churches" : CHURCH_NAMES[c] || c}
                    {c !== "ALL" && countStr}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Church Breakdown Sections */}
        <div className="space-y-6">
          {displayedChurches.map((churchKey) => {
            const div = divisions[churchKey];
            if (!div) return null;

            const visibleAssignments = isLeadershipViewer
              ? div.assignments
              : div.assignments.filter(
                (asg) =>
                  asg.teacher.id === currentUser.id ||
                  asg.teacher.name.trim().toLowerCase() === currentUser.name.trim().toLowerCase()
              );

            return (
              <div
                key={churchKey}
                className="bg-white rounded-3xl p-6 shadow-sm border border-slate-100 space-y-5"
              >
                {/* Church Header Card */}
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-4 border-b border-slate-100">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 font-extrabold flex items-center justify-center text-sm">
                        {churchKey}
                      </span>
                      <h4 className="font-extrabold text-lg text-slate-800">
                        {div.churchName}
                      </h4>
                    </div>
                    {isLeadershipViewer && churchKey === "UJ" && div.omittedTeachers.length > 0 && (
                      <p className="text-xs text-amber-600 font-medium mt-1 flex items-center gap-1">
                        <Award size={12} />
                        Branch Head omitted from division:{" "}
                        <span className="font-bold">
                          {div.omittedTeachers.map((t) => formatMemberDisplayName(t)).join(", ")}
                        </span>
                      </p>
                    )}
                  </div>

                  {/* Summary Metric Badges */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="px-3 py-1.5 bg-slate-50 border border-slate-100 rounded-xl flex items-center gap-2">
                      <span className="text-[10px] font-bold text-slate-400 uppercase">
                        Members
                      </span>
                      <span className="text-sm font-extrabold text-slate-700">
                        {isLeadershipViewer
                          ? div.totalMembers
                          : visibleAssignments.reduce((sum, a) => sum + a.count, 0)}
                      </span>
                    </div>
                    {isLeadershipViewer && (
                      <>
                        <div className="px-3 py-1.5 bg-slate-50 border border-slate-100 rounded-xl flex items-center gap-2">
                          <span className="text-[10px] font-bold text-slate-400 uppercase">
                            Shepherds
                          </span>
                          <span className="text-sm font-extrabold text-purple-600">
                            {div.totalEligibleTeachers}
                          </span>
                        </div>
                        <div className="px-3 py-1.5 bg-indigo-50 border border-indigo-100 rounded-xl flex items-center gap-2">
                          <span className="text-[10px] font-bold text-indigo-500 uppercase">
                            Allocation
                          </span>
                          <span className="text-sm font-extrabold text-indigo-700">
                            ~{div.membersPerTeacherAvg} / shepherd
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Shepherds Assignment Grid */}
                {visibleAssignments.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {visibleAssignments.map((asg, idx) => {
                      const isCopied = copiedTeacherId === asg.teacher.name;

                      return (
                        <div
                          key={asg.teacher.id}
                          className="bg-slate-50/80 rounded-2xl p-4 border border-slate-200/70 hover:border-indigo-300 transition-all flex flex-col justify-between"
                        >
                          <div>
                            {/* Shepherd Header */}
                            <div className="flex justify-between items-start mb-3 pb-2.5 border-b border-slate-200/50">
                              <div className="flex items-center gap-2.5">
                                <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white font-bold flex items-center justify-center text-sm shadow-sm">
                                  {asg.teacher.name.charAt(0)}
                                </div>
                                <div>
                                  <div className="font-extrabold text-slate-800 text-sm">
                                    {idx + 1}. {formatMemberDisplayName(asg.teacher)}
                                  </div>
                                  <div className="text-[10px] text-slate-400 font-semibold uppercase">
                                    {asg.teacher.role || asg.teacher.type}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <span className="px-2.5 py-1 bg-white border border-slate-200 text-indigo-600 rounded-lg text-xs font-black shadow-2xs">
                                  {asg.count} Members
                                </span>
                                <button
                                  onClick={() =>
                                    handleCopyTeacherAssignment(
                                      asg.teacher.name,
                                      asg.members,
                                    )
                                  }
                                  title="Copy this shepherd's list"
                                  className={`p-1.5 rounded-lg border transition-all ${isCopied ? "bg-green-500 text-white border-green-500" : "bg-white text-slate-500 hover:text-indigo-600 border-slate-200"}`}
                                >
                                  {isCopied ? <CheckCircle size={14} /> : <Copy size={14} />}
                                </button>
                              </div>
                            </div>

                            {/* Assigned Members List */}
                            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                              {asg.members.map((m, mIdx) => {
                                const phone = m.parentPhone || m.phone;
                                return (
                                  <div
                                    key={m.id}
                                    className="flex items-center justify-between p-2 bg-white rounded-xl border border-slate-100 text-xs hover:border-indigo-100 transition-colors"
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span className="text-[10px] font-bold text-slate-400 w-4 text-right">
                                        {mIdx + 1}.
                                      </span>
                                      <span className="font-bold text-slate-800 truncate">
                                        {m.name}
                                      </span>
                                      {m.gender && (
                                        <span className="text-[9px] px-1 bg-slate-100 text-slate-500 rounded font-medium">
                                          {m.gender.charAt(0)}
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-2 shrink-0">
                                      <span
                                        className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${m.status === MemberStatus.ACTIVE ? "bg-green-50 text-green-700" : "bg-amber-50 text-amber-700"}`}
                                      >
                                        {m.status}
                                      </span>
                                      {phone ? (
                                        <a
                                          href={`tel:${phone}`}
                                          className="text-slate-400 hover:text-indigo-600 p-1"
                                          title={`Call ${phone}`}
                                        >
                                          <Phone size={12} />
                                        </a>
                                      ) : null}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-6 bg-amber-50 rounded-2xl border border-amber-200 text-amber-800 text-sm flex items-center gap-3">
                    <AlertCircle size={20} className="shrink-0 text-amber-600" />
                    <p>
                      No active shepherds registered for {div.churchName}. All {div.totalMembers} members are currently unassigned.
                    </p>
                  </div>
                )}

                {/* Unassigned Warning if any */}
                {div.unassignedMembers.length > 0 && (
                  <div className="p-4 bg-red-50 rounded-2xl border border-red-100">
                    <div className="font-bold text-xs text-red-700 uppercase mb-2">
                      ⚠️ Unassigned Members ({div.unassignedMembers.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {div.unassignedMembers.map((m) => (
                        <span
                          key={m.id}
                          className="px-2 py-1 bg-white border border-red-200 rounded-lg text-xs font-semibold text-red-800"
                        >
                          {m.name}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderKPIView = () => (
    <div className="space-y-6">
      <div className="bg-gradient-to-br from-slate-900 to-slate-800 p-6 rounded-2xl text-white shadow-lg">
        <h3 className="text-xl font-bold mb-2 flex items-center gap-2">
          <Target size={24} /> Ministry Targets
        </h3>
        <p className="text-slate-300 text-sm mb-4">
          Set growth goals for each branch.
        </p>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {kpiStats.map((stat) => (
            <div
              key={stat.church}
              className="bg-white/10 rounded-xl p-4 border border-white/10"
            >
              <div className="flex justify-between items-center mb-2">
                <span className="font-bold text-lg">{stat.church}</span>
                <span
                  className={`text-xs px-2 py-0.5 rounded-full ${stat.population >= stat.target ? "bg-green-500 text-white" : "bg-white/20 text-slate-300"}`}
                >
                  {stat.target > 0
                    ? Math.round((stat.population / stat.target) * 100)
                    : 0}
                  %
                </span>
              </div>
              <div className="text-2xl font-bold">
                {stat.population}{" "}
                <span className="text-sm text-slate-400 font-normal">
                  / {stat.target}
                </span>
              </div>
              <div className="w-full bg-black/20 h-1.5 rounded-full mt-2 overflow-hidden">
                <div
                  className="bg-blue-500 h-full rounded-full"
                  style={{
                    width: `${Math.min(100, (stat.population / (stat.target || 1)) * 100)}%`,
                  }}
                ></div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {isAdmin && (
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
          <h3 className="font-bold text-slate-800 mb-4 flex items-center gap-2">
            <TrendingUp size={18} /> Edit Targets
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {availableChurches.map((c) => (
              <div key={c}>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">
                  {c} Target
                </label>
                <input
                  type="number"
                  className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800"
                  value={editTargets[c] || 0}
                  onChange={(e) =>
                    setEditTargets({
                      ...editTargets,
                      [c]: parseInt(e.target.value) || 0,
                    })
                  }
                />
              </div>
            ))}
          </div>
          <button
            onClick={handleSaveTargets}
            className="mt-4 w-full py-3 bg-indigo-600 text-white font-bold rounded-xl shadow-lg shadow-indigo-200 hover:bg-indigo-700 transition-colors flex items-center justify-center gap-2"
          >
            <Save size={18} /> Save New Targets
          </button>
        </div>
      )}
    </div>
  );

  // =========================================================================
  // DUE SOON & ATTENDANCE BEHIND VIEW (Scoped per Shepherd / Full for Leadership)
  // =========================================================================
  const [promotionChurchFilter, setPromotionChurchFilter] = useState<string>(
    !isLeadershipViewer ? shepherdOwnChurch : activeChurch !== "All" && activeChurch !== "CM" ? activeChurch : "ALL"
  );
  const [dueSoonSectionTab, setDueSoonSectionTab] = useState<"ALL" | "TRANSITIONS" | "BEHIND">("ALL");
  const [includeOverduePromotions, setIncludeOverduePromotions] = useState<boolean>(true);
  const [promotingMemberId, setPromotingMemberId] = useState<string | null>(null);
  const [copiedPromotionReport, setCopiedPromotionReport] = useState<boolean>(false);

  useEffect(() => {
    if (!isLeadershipViewer) {
      setPromotionChurchFilter(shepherdOwnChurch);
    } else if (activeChurch !== "All" && activeChurch !== "CM") {
      setPromotionChurchFilter(activeChurch);
    }
  }, [activeChurch, isLeadershipViewer, shepherdOwnChurch]);

  // Set of member IDs assigned to the logged-in shepherd (when not a leadership viewer)
  const shepherdAssignedMemberIds = useMemo(() => {
    if (isLeadershipViewer) return null;
    const ids = new Set<string>();
    (data.members || []).forEach((m) => {
      if (m.assignedTeacherId === currentUser.id) ids.add(m.id);
    });
    const chDiv = divisions[shepherdOwnChurch];
    if (chDiv) {
      chDiv.assignments.forEach((asg) => {
        if (
          asg.teacher.id === currentUser.id ||
          asg.teacher.name.trim().toLowerCase() === currentUser.name.trim().toLowerCase()
        ) {
          asg.members.forEach((m) => ids.add(m.id));
        }
      });
    }
    return ids;
  }, [isLeadershipViewer, data.members, divisions, shepherdOwnChurch, currentUser.id, currentUser.name]);

  const TRANSITION_RULES = useMemo(() => {
    const badgePalette = [
      "bg-pink-100 text-pink-700 border-pink-200",
      "bg-amber-100 text-amber-700 border-amber-200",
      "bg-blue-100 text-blue-700 border-blue-200",
      "bg-purple-100 text-purple-700 border-purple-200",
      "bg-teal-100 text-teal-700 border-teal-200",
      "bg-indigo-100 text-indigo-700 border-indigo-200",
    ];
    const rules: Record<
      string,
      { from: string; to: string; targetAge: number; label: string; badgeColor: string }
    > = {};
    getEffectiveChurchConfigs(data.settings).forEach((cfg, idx) => {
      if (cfg.maxAge > 0) {
        const to = cfg.nextChurch || "Teens";
        rules[cfg.code] = {
          from: cfg.code,
          to,
          targetAge: cfg.maxAge,
          label: `${cfg.code} → ${to} (Age ${cfg.maxAge})`,
          badgeColor: badgePalette[idx % badgePalette.length],
        };
      }
    });
    return rules;
  }, [data.settings]);

  const promotionsDueList = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const effectiveChurchScope = !isLeadershipViewer
      ? shepherdOwnChurch
      : activeChurch !== "All" && activeChurch !== "CM"
        ? activeChurch
        : promotionChurchFilter;

    const candidates: Array<{
      member: Member;
      fromChurch: string;
      toChurch: string;
      targetAge: number;
      transitionLabel: string;
      badgeColor: string;
      transitionDate: Date;
      transitionDateStr: string;
      daysRemaining: number;
      monthsRemainingText: string;
      isOverdue: boolean;
      isWithinThreeMonths: boolean;
      currentAgeText: string;
    }> = [];

    (data.members || []).forEach((m) => {
      if (
        ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) ||
        m.type === MemberType.TEACHER ||
        (m.role && m.role !== "NONE")
      ) {
        return;
      }
      if (m.status === MemberStatus.ARCHIVED || m.status === MemberStatus.TRANSFERRED) {
        return;
      }
      if (!matchesScope(m, activeBranchId, data.settings?.organization, data.members)) {
        return;
      }
      const rawDob = m.birthDate || (m as any).dob;
      if (!rawDob) return;

      const memberChurch = m.assignedChurch || (m as any).church || "";
      const rule = TRANSITION_RULES[memberChurch];
      if (!rule) return;

      if (effectiveChurchScope !== "ALL" && memberChurch !== effectiveChurchScope) {
        return;
      }

      const dobDate = new Date(rawDob);
      if (isNaN(dobDate.getTime())) return;

      const transitionDate = new Date(
        dobDate.getFullYear() + rule.targetAge,
        dobDate.getMonth(),
        dobDate.getDate()
      );
      transitionDate.setHours(0, 0, 0, 0);

      const diffMs = transitionDate.getTime() - today.getTime();
      const daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

      const isWithinThreeMonths = daysRemaining >= 0 && daysRemaining <= 92;
      const isOverdue = daysRemaining < 0;

      if (!isWithinThreeMonths && !(includeOverduePromotions && isOverdue)) {
        return;
      }

      const ageDiffMs = today.getTime() - dobDate.getTime();
      const totalMonths = Math.max(0, Math.floor(ageDiffMs / (1000 * 60 * 60 * 24 * 30.4375)));
      const yrs = Math.floor(totalMonths / 12);
      const mos = totalMonths % 12;
      const currentAgeText = yrs > 0 ? `${yrs}y ${mos}m` : `${mos}m`;

      let monthsRemainingText = "";
      if (daysRemaining === 0) {
        monthsRemainingText = `Turns ${rule.targetAge} Today`;
      } else if (daysRemaining > 0) {
        if (daysRemaining <= 30) {
          monthsRemainingText = `In ${daysRemaining}d`;
        } else {
          const approxMonths = (daysRemaining / 30.4375).toFixed(1);
          monthsRemainingText = `In ~${approxMonths}m (${daysRemaining}d)`;
        }
      } else {
        const overdueDays = Math.abs(daysRemaining);
        monthsRemainingText =
          overdueDays <= 60
            ? `Due ${overdueDays}d ago`
            : `Due ${Math.floor(overdueDays / 30.4375)}m ago`;
      }

      candidates.push({
        member: m,
        fromChurch: rule.from,
        toChurch: rule.to,
        targetAge: rule.targetAge,
        transitionLabel: rule.label,
        badgeColor: rule.badgeColor,
        transitionDate,
        transitionDateStr: transitionDate.toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        }),
        daysRemaining,
        monthsRemainingText,
        isOverdue,
        isWithinThreeMonths,
        currentAgeText,
      });
    });

    candidates.sort((a, b) => {
      if (a.isWithinThreeMonths && !b.isWithinThreeMonths) return -1;
      if (!a.isWithinThreeMonths && b.isWithinThreeMonths) return 1;
      return a.daysRemaining - b.daysRemaining;
    });

    return candidates;
  }, [
    data.members,
    activeBranchId,
    data.settings?.organization,
    activeChurch,
    promotionChurchFilter,
    includeOverduePromotions,
    isLeadershipViewer,
    shepherdOwnChurch,
    shepherdAssignedMemberIds,
  ]);

  // Members whose attendance is greatly behind per church (< 50% since first record, or 0 attendance with active church sessions)
  const membersBehindAttendanceList = useMemo(() => {
    const effectiveChurchScope = !isLeadershipViewer
      ? shepherdOwnChurch
      : activeChurch !== "All" && activeChurch !== "CM"
        ? activeChurch
        : promotionChurchFilter;

    const list: Array<{
      member: Member;
      church: string;
      attended: number;
      total: number;
      rate: number;
      firstRecordDate: string | null;
      shepherdName: string;
    }> = [];

    (data.members || []).forEach((m) => {
      if (m.type !== MemberType.MEMBER) return;
      if (
        ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) ||
        (m.role && m.role !== "NONE")
      ) {
        return;
      }
      if (m.status === MemberStatus.ARCHIVED || m.status === MemberStatus.TRANSFERRED || m.status === MemberStatus.VACATION) {
        return;
      }
      if (!matchesScope(m, activeBranchId, data.settings?.organization, data.members)) {
        return;
      }

      const memberChurch = m.assignedChurch || "";
      if (!["I", "K", "LJ", "UJ"].includes(memberChurch)) return;
      if (effectiveChurchScope !== "ALL" && memberChurch !== effectiveChurchScope) {
        return;
      }

      const summary = computeChildYearlyAttendance(m, data.attendance, data.settings);
      const isZeroWithChurchSessions =
        !summary.firstRecordDate && summary.churchYearTotalSessions >= 3;
      const isBehindSinceFirstRecord =
        Boolean(summary.firstRecordDate) &&
        summary.effectiveTotalSessions >= 3 &&
        summary.attendanceRate < 50;

      if (!isZeroWithChurchSessions && !isBehindSinceFirstRecord) return;

      const shepherdObj = m.assignedTeacherId
        ? data.members.find((s) => s.id === m.assignedTeacherId)
        : undefined;

      list.push({
        member: m,
        church: memberChurch,
        attended: summary.attendedSessions,
        total: summary.firstRecordDate ? summary.effectiveTotalSessions : summary.churchYearTotalSessions,
        rate: summary.attendanceRate,
        firstRecordDate: summary.firstRecordDate,
        shepherdName: shepherdObj?.name || "Unassigned",
      });
    });

    list.sort((a, b) => a.rate - b.rate || a.member.name.localeCompare(b.member.name));
    return list;
  }, [
    data.members,
    data.attendance,
    data.settings,
    activeBranchId,
    activeChurch,
    promotionChurchFilter,
    isLeadershipViewer,
    shepherdOwnChurch,
    shepherdAssignedMemberIds,
  ]);

  const handlePromoteChildNow = async (candidate: (typeof promotionsDueList)[0]) => {
    setPromotingMemberId(candidate.member.id);
    try {
      const m = candidate.member;
      const todayIso = new Date().toISOString().split("T")[0];
      const nextHistory = [
        ...(m.promotionHistory || []),
        {
          date: todayIso,
          fromChurch: candidate.fromChurch,
          toChurch: candidate.toChurch,
        },
      ];
      if (candidate.toChurch === "Teens") {
        await updateMember(m.id, {
          status: MemberStatus.ARCHIVED,
          promotionHistory: nextHistory,
        });
        setImportMsg({
          type: "success",
          text: `${m.name} graduated to Teens Ministry.`,
        });
      } else {
        await updateMember(m.id, {
          assignedChurch: candidate.toChurch,
          promotionHistory: nextHistory,
        });
        setImportMsg({
          type: "success",
          text: `${m.name} promoted from ${candidate.fromChurch} to ${candidate.toChurch}.`,
        });
      }
      setTimeout(() => setImportMsg(null), 4000);
    } catch {
      setImportMsg({
        type: "error",
        text: "Failed to promote child.",
      });
    } finally {
      setPromotingMemberId(null);
    }
  };

  const generatePromotionsWhatsappText = () => {
    const scopeTitle = !isLeadershipViewer
      ? `${shepherdOwnChurch} CHURCH`
      : activeChurch !== "All" && activeChurch !== "CM"
        ? `${activeChurch} CHURCH`
        : promotionChurchFilter !== "ALL"
          ? `${promotionChurchFilter} CHURCH`
          : "ALL CHURCHES";

    let text = `*DUE SOON AND ATTENDANCE WATCH (${scopeTitle})*\n`;
    text += `==============================\n\n`;

    if (promotionsDueList.length > 0 && dueSoonSectionTab !== "BEHIND") {
      text += `*CHURCH TRANSITIONS (< 3 MONTHS) (${promotionsDueList.length})*\n`;
      promotionsDueList.forEach((item, idx) => {
        const parentPhone = item.member.parentPhone || item.member.phone || "N/A";
        text += `${idx + 1}. *${item.member.name}* (${item.fromChurch} -> ${item.toChurch} | ${item.currentAgeText}) - ${item.monthsRemainingText} | Contact: ${parentPhone}\n`;
      });
      text += `\n`;
    }

    if (membersBehindAttendanceList.length > 0 && dueSoonSectionTab !== "TRANSITIONS") {
      text += `*ATTENDANCE BEHIND: MEMBERS (${membersBehindAttendanceList.length})*\n`;
      membersBehindAttendanceList.forEach((item, idx) => {
        const parentPhone = item.member.parentPhone || item.member.phone || "N/A";
        text += `${idx + 1}. *${item.member.name}* [${item.church}] - ${item.attended}/${item.total} (${item.rate}%) | Contact: ${parentPhone}\n`;
      });
    }

    if (promotionsDueList.length === 0 && membersBehindAttendanceList.length === 0) {
      text += `_No upcoming transitions or behind-attendance members in this scope._`;
    }

    return text.trim();
  };

  const renderPromotionsDueView = () => {
    const dueWithin3MosCount = promotionsDueList.filter((c) => c.isWithinThreeMonths).length;
    const overdueCount = promotionsDueList.filter((c) => c.isOverdue).length;

    return (
      <div className="space-y-5 animate-in fade-in slide-in-from-bottom-4">
        {/* Concise Enterprise Header */}
        <div className="bg-gradient-to-r from-indigo-900 to-slate-900 text-white p-5 rounded-3xl shadow-md">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-lg md:text-xl font-extrabold tracking-tight flex items-center gap-2">
                <GraduationCap size={20} className="text-indigo-300" />
                Due Soon and Attendance Watch
              </h3>
              <p className="text-indigo-200 text-xs mt-0.5">
                {!isLeadershipViewer
                  ? `${shepherdOwnChurch} Church: Transitions (< 3 months) and Attendance Watch`
                  : "Upcoming church age transitions (< 3 months) and members behind in attendance."}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => {
                  navigator.clipboard.writeText(generatePromotionsWhatsappText());
                  setCopiedPromotionReport(true);
                  setTimeout(() => setCopiedPromotionReport(false), 2500);
                }}
                className="px-3 py-2 bg-white/15 hover:bg-white/25 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all"
              >
                {copiedPromotionReport ? <CheckCircle size={14} /> : <Copy size={14} />}
                {copiedPromotionReport ? "Copied" : "Copy"}
              </button>
              <button
                onClick={() => {
                  const url = `https://wa.me/?text=${encodeURIComponent(generatePromotionsWhatsappText())}`;
                  window.open(url, "_blank");
                }}
                className="px-3 py-2 bg-[#25D366] hover:bg-[#20bd5a] text-white rounded-xl font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all"
              >
                <MessageCircle size={14} /> WhatsApp
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5 mt-4">
            <div className="bg-white/10 p-3 rounded-2xl border border-white/10">
              <div className="text-[10px] uppercase font-bold text-amber-300">Due &lt; 3 Mos</div>
              <div className="text-xl font-black mt-0.5">{dueWithin3MosCount}</div>
            </div>
            <div className="bg-white/10 p-3 rounded-2xl border border-white/10">
              <div className="text-[10px] uppercase font-bold text-pink-200">Overdue Age</div>
              <div className="text-xl font-black mt-0.5">{overdueCount}</div>
            </div>
            <div className="bg-white/10 p-3 rounded-2xl border border-white/10">
              <div className="text-[10px] uppercase font-bold text-rose-300">Attendance Behind</div>
              <div className="text-xl font-black mt-0.5">{membersBehindAttendanceList.length}</div>
            </div>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-200">
          <div className="flex flex-wrap items-center gap-1.5">
            {isLeadershipViewer && (activeChurch === "All" || activeChurch === "CM") ? (
              [
                { id: "ALL", label: "All Churches" },
                { id: "I", label: "I → K" },
                { id: "K", label: "K → LJ" },
                { id: "LJ", label: "LJ → UJ" },
                { id: "UJ", label: "UJ → Teens" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setPromotionChurchFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${promotionChurchFilter === tab.id
                    ? "bg-indigo-600 text-white shadow-2xs"
                    : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                    }`}
                >
                  {tab.label}
                </button>
              ))
            ) : (
              <span className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-extrabold">
                {!isLeadershipViewer ? `${shepherdOwnChurch} Church` : `${activeChurch} Church`}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: "ALL", label: "All" },
              { id: "TRANSITIONS", label: `Transitions (${promotionsDueList.length})` },
              { id: "BEHIND", label: `Behind Attendance (${membersBehindAttendanceList.length})` },
            ].map((sTab) => (
              <button
                key={sTab.id}
                onClick={() => setDueSoonSectionTab(sTab.id as any)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all ${dueSoonSectionTab === sTab.id
                  ? "bg-slate-800 text-white"
                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                  }`}
              >
                {sTab.label}
              </button>
            ))}

            {dueSoonSectionTab !== "BEHIND" && (
              <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 cursor-pointer select-none bg-white px-2.5 py-1.5 rounded-xl border border-slate-200">
                <input
                  type="checkbox"
                  checked={includeOverduePromotions}
                  onChange={(e) => setIncludeOverduePromotions(e.target.checked)}
                  className="rounded text-indigo-600 focus:ring-indigo-500"
                />
                <span>Include Overdue ({overdueCount})</span>
              </label>
            )}
          </div>
        </div>

        {/* 1. Church Transitions Section */}
        {dueSoonSectionTab !== "BEHIND" && (
          <div className="space-y-3">
            <h4 className="text-xs font-extrabold text-slate-600 uppercase tracking-wider px-1">
              Due Soon for Church Transition ({promotionsDueList.length})
            </h4>
            {promotionsDueList.length === 0 ? (
              <div className="bg-slate-50 border border-dashed border-slate-200 rounded-2xl p-6 text-center text-xs text-slate-500 font-medium">
                No children within 3 months of church age transition in this scope.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {promotionsDueList.map((item) => (
                  <div
                    key={item.member.id}
                    className={`p-4 rounded-2xl border flex flex-col justify-between gap-3 ${item.isWithinThreeMonths
                      ? "bg-amber-50/50 border-amber-200"
                      : "bg-white border-slate-200"
                      }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${item.badgeColor}`}>
                            {item.fromChurch} → {item.toChurch}
                          </span>
                          <span
                            className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${item.isWithinThreeMonths ? "bg-amber-500 text-white" : "bg-rose-100 text-rose-700"
                              }`}
                          >
                            {item.isWithinThreeMonths ? "< 3 Months" : "Overdue"}
                          </span>
                        </div>
                        <h4 className="font-extrabold text-slate-800 text-sm">
                          {item.member.name}
                        </h4>
                        <div className="text-xs text-slate-500 font-medium mt-0.5">
                          Age: <strong className="text-slate-700">{item.currentAgeText}</strong> • Turns {item.targetAge}:{" "}
                          <strong className="text-indigo-700">{item.transitionDateStr}</strong>
                        </div>
                        {(item.member.parentPhone || item.member.phone) && (
                          <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                            <Phone size={11} className="text-slate-400" />
                            <strong className="text-slate-700">
                              {item.member.parentPhone || item.member.phone}
                            </strong>
                          </div>
                        )}
                      </div>
                      <span className="text-xs font-extrabold text-indigo-900 bg-indigo-50 border border-indigo-100 px-2.5 py-1 rounded-xl shrink-0">
                        {item.monthsRemainingText}
                      </span>
                    </div>

                    <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500 font-medium">
                        Next: <strong>{item.toChurch === "Teens" ? "Teens" : `${item.toChurch} Church`}</strong>
                      </span>
                      <button
                        onClick={() => handlePromoteChildNow(item)}
                        disabled={promotingMemberId === item.member.id}
                        className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl font-bold text-xs flex items-center gap-1 shadow-2xs transition-all"
                      >
                        <ArrowRight size={12} />
                        {promotingMemberId === item.member.id ? "Moving..." : `Move to ${item.toChurch}`}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 2. Members Behind in Attendance Section */}
        {dueSoonSectionTab !== "TRANSITIONS" && (
          <div className="space-y-3 pt-2">
            <h4 className="text-xs font-extrabold text-rose-700 uppercase tracking-wider px-1">
              Members Behind in Attendance (&lt; 50%) ({membersBehindAttendanceList.length})
            </h4>
            {membersBehindAttendanceList.length === 0 ? (
              <div className="bg-slate-50 border border-dashed border-slate-200 rounded-2xl p-6 text-center text-xs text-slate-500 font-medium">
                No members are critically behind in attendance in this scope.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {membersBehindAttendanceList.map((item) => {
                  const phone = item.member.parentPhone || item.member.phone;
                  return (
                    <div
                      key={item.member.id}
                      className="p-3.5 rounded-2xl border border-rose-200 bg-rose-50/40 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700">
                            {item.church} Church
                          </span>
                          {isLeadershipViewer && (
                            <span className="text-[10px] font-bold text-slate-500 truncate">
                              Shepherd: {item.shepherdName}
                            </span>
                          )}
                        </div>
                        <h4 className="font-extrabold text-slate-800 text-sm truncate">
                          {item.member.name}
                        </h4>
                        <div className="text-[11px] text-slate-500 font-medium mt-0.5">
                          {item.firstRecordDate ? `First Record: ${item.firstRecordDate}` : "No attendance recorded this year"}
                          {phone ? ` • Contact: ${phone}` : ""}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-sm font-black text-rose-700">
                          {item.attended}/{item.total}
                        </div>
                        <div className="text-[10px] font-bold text-rose-600">
                          {item.rate}%
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  // =========================================================================
  // INTELLIGENT DYNAMIC REPORT BUILDER (Live System Activity Bundler)
  // =========================================================================
  const [dynamicChurchFilter, setDynamicChurchFilter] = useState<string>(
    !isLeadershipViewer ? shepherdOwnChurch : activeChurch !== "All" && activeChurch !== "CM" ? activeChurch : "ALL"
  );
  const [dynamicRangeMode, setDynamicRangeMode] = useState<
    "SINGLE" | "WEEK" | "MONTH" | "QUARTER" | "YEAR" | "CUSTOM"
  >("SINGLE");
  const [dynamicCustomStart, setDynamicCustomStart] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().split("T")[0];
  });
  const [dynamicCustomEnd, setDynamicCustomEnd] = useState<string>(() => {
    return new Date().toISOString().split("T")[0];
  });
  const [dynamicDetailLevel, setDynamicDetailLevel] = useState<"SUMMARY" | "DETAILED">("DETAILED");
  const [dynamicSelectedModules, setDynamicSelectedModules] = useState<Set<string>>(
    () =>
      new Set([
        "att_summary",
        "first_timers",
        "outreach_summary",
        "prayer_summary",
        "due_soon_transitions",
        "behind_attendance",
      ])
  );
  const [copiedDynamicReport, setCopiedDynamicReport] = useState(false);

  useEffect(() => {
    if (!isLeadershipViewer) {
      setDynamicChurchFilter(shepherdOwnChurch);
    } else if (activeChurch !== "All" && activeChurch !== "CM") {
      setDynamicChurchFilter(activeChurch);
    }
  }, [activeChurch, isLeadershipViewer, shepherdOwnChurch]);

  const toggleDynamicModule = (moduleId: string) => {
    setDynamicSelectedModules((prev) => {
      const next = new Set(prev);
      if (next.has(moduleId)) next.delete(moduleId);
      else next.add(moduleId);
      return next;
    });
  };

  const dynamicLiveSnapshot = useMemo(() => {
    const scopeChurch = !isLeadershipViewer
      ? shepherdOwnChurch
      : activeChurch !== "All" && activeChurch !== "CM"
        ? activeChurch
        : dynamicChurchFilter;

    const anchorDateStr = selectedDate || new Date().toISOString().split("T")[0];
    const anchorDate = new Date(`${anchorDateStr}T12:00:00`);
    const anchorYear = anchorDate.getFullYear();
    const anchorMonth = anchorDate.getMonth(); // 0..11

    let startStr = anchorDateStr;
    let endStr = anchorDateStr;
    let periodLabel = formatDateDDMMYYYY(anchorDateStr);

    if (dynamicRangeMode === "WEEK") {
      const wStart = new Date(anchorDate);
      wStart.setDate(wStart.getDate() - 6);
      startStr = wStart.toISOString().split("T")[0];
      endStr = anchorDateStr;
      periodLabel = `Week (${formatDateDDMMYYYY(startStr)} – ${formatDateDDMMYYYY(endStr)})`;
    } else if (dynamicRangeMode === "MONTH") {
      const mStart = `${anchorYear}-${String(anchorMonth + 1).padStart(2, "0")}-01`;
      const lastDay = new Date(anchorYear, anchorMonth + 1, 0).getDate();
      const mEnd = `${anchorYear}-${String(anchorMonth + 1).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
      startStr = mStart;
      endStr = mEnd;
      periodLabel = anchorDate.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    } else if (dynamicRangeMode === "QUARTER") {
      const qIdx = Math.floor(anchorMonth / 3);
      const qStartMonth = qIdx * 3 + 1;
      const qEndMonth = qStartMonth + 2;
      const lastDay = new Date(anchorYear, qEndMonth, 0).getDate();
      startStr = `${anchorYear}-${String(qStartMonth).padStart(2, "0")}-01`;
      endStr = `${anchorYear}-${String(qEndMonth).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
      periodLabel = `Q${qIdx + 1} ${anchorYear} (${formatDateDDMMYYYY(startStr)} – ${formatDateDDMMYYYY(endStr)})`;
    } else if (dynamicRangeMode === "YEAR") {
      startStr = `${anchorYear}-01-01`;
      endStr = `${anchorYear}-12-31`;
      periodLabel = `Year ${anchorYear}`;
    } else if (dynamicRangeMode === "CUSTOM") {
      const s = dynamicCustomStart || anchorDateStr;
      const e = dynamicCustomEnd || anchorDateStr;
      startStr = s <= e ? s : e;
      endStr = s <= e ? e : s;
      periodLabel = `${formatDateDDMMYYYY(startStr)} – ${formatDateDDMMYYYY(endStr)}`;
    }

    const isInPeriod = (dStr?: string) => {
      if (!dStr) return false;
      const clean = dStr.split("T")[0];
      return clean >= startStr && clean <= endStr;
    };

    const scopedMembers = (data.members || []).filter((m) => {
      if (m.status === MemberStatus.ARCHIVED || m.status === MemberStatus.TRANSFERRED) return false;
      if (!matchesScope(m, activeBranchId, data.settings?.organization, data.members)) return false;
      const mChurch = m.assignedChurch || "";
      if (scopeChurch !== "ALL" && mChurch !== scopeChurch) return false;
      return true;
    });

    const scopedChildren = scopedMembers.filter(
      (m) =>
        !["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) &&
        m.type !== MemberType.TEACHER &&
        (!m.role || m.role === "NONE")
    );

    const periodAttendanceRecords = (data.attendance || []).filter((r) => {
      if (!isInPeriod(r.date)) return false;
      if (!matchesScope(r, activeBranchId, data.settings?.organization, data.members)) return false;
      if (scopeChurch !== "ALL" && r.churchId !== scopeChurch) return false;
      return true;
    });

    const uniqueDates = Array.from(new Set(periodAttendanceRecords.map((r) => r.date))).sort();
    const presentCountByMember = new Map<string, number>();
    const presentIds = new Set<string>();
    const punctualIds = new Set<string>();
    const serviceBreakdown = { JOY: 0, ENLARGEMENT: 0, SPECIAL: 0 };

    // Track attendance per date for peak/average stats
    const dateTotals = new Map<string, number>();
    periodAttendanceRecords.forEach((r) => {
      const dtCount = (r.presentMemberIds || []).length;
      dateTotals.set(r.date, (dateTotals.get(r.date) || 0) + dtCount);
      (r.presentMemberIds || []).forEach((id) => {
        presentIds.add(id);
        presentCountByMember.set(id, (presentCountByMember.get(id) || 0) + 1);
        const svc = r.serviceMap?.[id] || "JOY";
        if (svc === "ENLARGEMENT") serviceBreakdown.ENLARGEMENT++;
        else if (svc === "SPECIAL") serviceBreakdown.SPECIAL++;
        else serviceBreakdown.JOY++;
      });
      (r.punctualMemberIds || []).forEach((id) => punctualIds.add(id));
    });

    const totalCheckIns = Array.from(dateTotals.values()).reduce((a, b) => a + b, 0);
    const avgPerSession =
      uniqueDates.length > 0 ? Math.round(totalCheckIns / uniqueDates.length) : 0;
    let peakSession = { date: "", count: 0 };
    dateTotals.forEach((cnt, dt) => {
      if (cnt > peakSession.count) peakSession = { date: dt, count: cnt };
    });

    const presentMembersAll = (data.members || []).filter((m) => presentIds.has(m.id));
    const presentShepherds = presentMembersAll.filter(
      (m) =>
        ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) ||
        m.type === MemberType.TEACHER ||
        (m.role && m.role !== "NONE")
    );
    const presentChildren = presentMembersAll.filter(
      (m) =>
        !["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) &&
        m.type !== MemberType.TEACHER &&
        (!m.role || m.role === "NONE")
    );

    const presentRegularMembers = presentChildren.filter((m) => m.type === MemberType.MEMBER);

    // First timers in the period: either had their 1st attendance in the period or joined in the period
    const presentFirstTimers = presentChildren.filter((m) => {
      if (dynamicRangeMode === "SINGLE") return isFirstTimerOnDate(m, anchorDateStr);
      return uniqueDates.some((dt) => isFirstTimerOnDate(m, dt));
    });

    const presentFnfs = presentChildren.filter(
      (m) =>
        !presentFirstTimers.some((ft) => ft.id === m.id) &&
        (isFnfMember(m, data.settings) || m.type === MemberType.FNF)
    );

    // Top Consistent Children in the selected period
    const topConsistentChildren = [...presentChildren]
      .map((m) => ({
        member: m,
        count: presentCountByMember.get(m.id) || 0,
      }))
      .sort((a, b) => b.count - a.count || a.member.name.localeCompare(b.member.name))
      .slice(0, 15);

    // Outreach in period (for SINGLE date, include 7-day window ending on anchorDateStr)
    const outreachEnd = endStr;
    const outreachStart =
      dynamicRangeMode === "SINGLE"
        ? new Date(anchorDate.getTime() - 6 * 24 * 60 * 60 * 1000).toISOString().split("T")[0]
        : startStr;

    const periodOutreach = (data.outreachSessions || []).filter((s) => {
      if (!s.date || s.date < outreachStart || s.date > outreachEnd) return false;
      if (!matchesScope(s as any, activeBranchId, data.settings?.organization, data.members)) return false;
      return true;
    });
    const completedOutreach = periodOutreach.filter((s) => s.status === "COMPLETED");
    const pendingOutreach = periodOutreach.filter((s) => s.status !== "COMPLETED");
    const visitedChildrenCount = completedOutreach.reduce(
      (sum, s) => sum + (s.visitedMemberIds?.length || 0),
      0
    );

    // Prayer in period
    const periodPrayers = (data.prayerSchedule || []).filter((p) => {
      if (!p.date || p.date < outreachStart || p.date > outreachEnd) return false;
      if (!matchesScope(p as any, activeBranchId, data.settings?.organization, data.members)) return false;
      return true;
    });
    const completedPrayers = periodPrayers.filter((p) => p.isCompleted);
    const pendingPrayers = periodPrayers.filter((p) => !p.isCompleted);
    const totalPrayerMins = completedPrayers.reduce(
      (sum, p) => sum + (Number(p.durationMins) > 0 ? Number(p.durationMins) : 30),
      0
    );

    const dueSoonItems = promotionsDueList.filter(
      (c) => scopeChurch === "ALL" || c.fromChurch === scopeChurch
    );
    const behindItems = membersBehindAttendanceList.filter(
      (c) => scopeChurch === "ALL" || c.church === scopeChurch
    );

    const excusedBreakItems = scopedChildren
      .map((m) => ({
        member: m,
        summary: computeChildYearlyAttendance(m, data.attendance, data.settings),
      }))
      .filter((x) => x.summary.hasVacationConfigured || x.summary.hasExcusedBreak);

    // Birthdays matching the selected period for BOTH shepherds and children (reactive to immediate DOB additions)
    const isShepherdMember = (m: Member) =>
      ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) ||
      m.type === MemberType.TEACHER ||
      Boolean(m.role && m.role !== "NONE");

    const periodBirthdays = scopedMembers
      .filter((m) => {
        if (!m.birthDate) return false;
        if (dynamicRangeMode === "SINGLE" || dynamicRangeMode === "WEEK") {
          return (
            isBirthdayInDateRange(m.birthDate, startStr, endStr) ||
            isBirthdayThisWeek(m.birthDate, anchorDate)
          );
        }
        if (dynamicRangeMode === "YEAR") return Boolean(extractBirthMonthDay(m.birthDate));
        return isBirthdayInDateRange(m.birthDate, startStr, endStr);
      })
      .sort((a, b) => {
        const mdA = extractBirthMonthDay(a.birthDate);
        const mdB = extractBirthMonthDay(b.birthDate);
        if (!mdA && !mdB) return a.name.localeCompare(b.name);
        if (!mdA) return 1;
        if (!mdB) return -1;
        if (mdA.month !== mdB.month) return mdA.month - mdB.month;
        if (mdA.day !== mdB.day) return mdA.day - mdB.day;
        return a.name.localeCompare(b.name);
      });

    const periodBirthdayChildren = periodBirthdays.filter((m) => !isShepherdMember(m));
    const periodBirthdayShepherds = periodBirthdays.filter((m) => isShepherdMember(m));

    const missingContact = scopedChildren.filter((m) => !m.parentPhone && !m.phone);
    const missingDob = scopedChildren.filter((m) => !m.birthDate);
    const missingGender = scopedChildren.filter((m) => !m.gender);

    return {
      scopeChurch,
      startStr,
      endStr,
      periodLabel,
      sessionDatesCount: uniqueDates.length,
      dateTotals,
      totalCheckIns,
      avgPerSession,
      peakSession,
      presentCountByMember,
      scopedChildren,
      presentMembersAll,
      presentShepherds,
      presentChildren,
      presentRegularMembers,
      presentFirstTimers,
      presentFnfs,
      topConsistentChildren,
      punctualCount: punctualIds.size,
      serviceBreakdown,
      completedOutreach,
      pendingOutreach,
      visitedChildrenCount,
      completedPrayers,
      pendingPrayers,
      totalPrayerMins,
      dueSoonItems,
      behindItems,
      excusedBreakItems,
      periodBirthdays,
      periodBirthdayChildren,
      periodBirthdayShepherds,
      missingContact,
      missingDob,
      missingGender,
    };
  }, [
    data.members,
    data.attendance,
    data.outreachSessions,
    data.prayerSchedule,
    data.settings,
    activeBranchId,
    activeChurch,
    dynamicChurchFilter,
    dynamicRangeMode,
    dynamicCustomStart,
    dynamicCustomEnd,
    selectedDate,
    isLeadershipViewer,
    shepherdOwnChurch,
    promotionsDueList,
    membersBehindAttendanceList,
  ]);

  const generateDynamicBundledReportText = () => {
    const snap = dynamicLiveSnapshot;
    const isDetailed = dynamicDetailLevel === "DETAILED";
    const isMultiSession = snap.sessionDatesCount > 1 || dynamicRangeMode !== "SINGLE";
    const scopeTitle = snap.scopeChurch === "ALL" ? "ALL CHURCHES" : `${snap.scopeChurch} CHURCH`;
    const modeTitle = isDetailed ? "DETAILED REPORT" : "SUMMARY REPORT";

    const summarizeByChurchAndGender = (list: Member[]) => {
      const chCounts: string[] = [];
      ["I", "K", "LJ", "UJ"].forEach((ch) => {
        const c = list.filter((m) => m.assignedChurch === ch).length;
        if (c > 0) chCounts.push(`${ch}: ${c}`);
      });
      const males = list.filter((m) => m.gender === "MALE").length;
      const females = list.filter((m) => m.gender === "FEMALE").length;
      return {
        churchLine: chCounts.length > 0 ? chCounts.join(" | ") : "None",
        genderLine: `Male: ${males} | Female: ${females}`,
      };
    };

    let out = `*DYNAMIC ${modeTitle} - ${scopeTitle}*\n`;
    out += `Period: ${snap.periodLabel}\n`;
    out += `==============================\n\n`;

    if (dynamicSelectedModules.size === 0) {
      return out + `_Select modules above to generate your report._`;
    }

    if (dynamicSelectedModules.has("att_summary")) {
      out += `*ATTENDANCE OVERVIEW*\n`;
      if (isMultiSession) {
        out += `• Sessions Logged: ${snap.sessionDatesCount} | Total Check-Ins: ${snap.totalCheckIns} | Avg/Session: ${snap.avgPerSession}\n`;
        if (snap.peakSession.date) {
          out += `• Peak Session: ${formatDateDDMMYYYY(snap.peakSession.date)} (${snap.peakSession.count})\n`;
        }
      }
      out += `• Unique Present: ${snap.presentMembersAll.length} (Children: ${snap.presentChildren.length} | Shepherds: ${snap.presentShepherds.length})\n`;
      out += `• Categories: Members (${snap.presentRegularMembers.length}) | First Timers (${snap.presentFirstTimers.length}) | FNFs (${snap.presentFnfs.length})\n`;
      out += `• Services: Joy (${snap.serviceBreakdown.JOY}) | Enlargement (${snap.serviceBreakdown.ENLARGEMENT}) | Special (${snap.serviceBreakdown.SPECIAL})\n`;
      if (isDetailed) {
        const breakdown = summarizeByChurchAndGender(snap.presentChildren);
        out += `• Children by Church: ${breakdown.churchLine}\n`;
        out += `• Children by Gender: ${breakdown.genderLine}\n`;
        if (snap.dateTotals && snap.dateTotals.size > 1) {
          const sessionParts: string[] = [];
          Array.from(snap.dateTotals.entries())
            .sort(([a], [b]) => a.localeCompare(b))
            .forEach(([dt, cnt]) => {
              sessionParts.push(`${formatDateDDMMYYYY(dt)}: ${cnt}`);
            });
          out += `• Session Trend: ${sessionParts.join(" | ")}\n`;
        }
      }
      out += `\n`;
    }

    if (dynamicSelectedModules.has("present_members")) {
      out += `*MEMBERS (${snap.presentRegularMembers.length})*\n`;
      if (snap.presentRegularMembers.length === 0) {
        out += `_None_\n\n`;
      } else if (!isDetailed) {
        const stats = summarizeByChurchAndGender(snap.presentRegularMembers);
        out += `• Total Present Members: ${snap.presentRegularMembers.length}\n`;
        out += `• By Church: ${stats.churchLine}\n`;
        out += `• By Gender: ${stats.genderLine}\n\n`;
      } else {
        snap.presentRegularMembers.forEach((m, i) => {
          const freq = snap.presentCountByMember.get(m.id) || 1;
          const freqTag = isMultiSession ? ` (${freq}/${Math.max(1, snap.sessionDatesCount)})` : "";
          out += `${i + 1}. ${m.name} [${m.assignedChurch || ""}]${freqTag}\n`;
        });
        out += `\n`;
      }
    }

    if (dynamicSelectedModules.has("first_timers")) {
      out += `*FIRST TIMERS (${snap.presentFirstTimers.length})*\n`;
      if (snap.presentFirstTimers.length === 0) {
        out += `_None_\n\n`;
      } else if (!isDetailed) {
        const stats = summarizeByChurchAndGender(snap.presentFirstTimers);
        out += `• Total First Timers: ${snap.presentFirstTimers.length}\n`;
        out += `• By Church: ${stats.churchLine}\n`;
        out += `• By Gender: ${stats.genderLine}\n\n`;
      } else {
        snap.presentFirstTimers.forEach((m, i) => {
          const g = m.gender === "MALE" ? "Male" : m.gender === "FEMALE" ? "Female" : "N/A";
          const c = (m.parentPhone || m.phone || "").trim() || "N/A";
          const loc = (m.address || "").trim() || "N/A";
          out += `${i + 1}. ${m.name} (${g} | ${c} | ${loc}) [${m.assignedChurch || ""}]\n`;
        });
        out += `\n`;
      }
    }

    if (dynamicSelectedModules.has("fnfs_roster")) {
      out += `*FNFS (${snap.presentFnfs.length})*\n`;
      if (snap.presentFnfs.length === 0) {
        out += `_None_\n\n`;
      } else if (!isDetailed) {
        const stats = summarizeByChurchAndGender(snap.presentFnfs);
        out += `• Total Attending FNFs: ${snap.presentFnfs.length}\n`;
        out += `• By Church: ${stats.churchLine}\n`;
        out += `• By Gender: ${stats.genderLine}\n\n`;
      } else {
        snap.presentFnfs.forEach((m, i) => {
          const freq = snap.presentCountByMember.get(m.id) || 1;
          const freqTag = isMultiSession ? ` (${freq}x)` : "";
          const contact = (m.parentPhone || m.phone || "").trim();
          out += `${i + 1}. ${m.name} [${m.assignedChurch || ""}]${freqTag}${contact ? ` | ${contact}` : ""}\n`;
        });
        out += `\n`;
      }
    }

    if (dynamicSelectedModules.has("top_consistent")) {
      out += `*TOP CONSISTENT (${snap.topConsistentChildren.length})*\n`;
      if (snap.topConsistentChildren.length === 0) {
        out += `_None_\n\n`;
      } else if (!isDetailed) {
        const maxSessions = Math.max(1, snap.sessionDatesCount);
        const fullConsistent = snap.topConsistentChildren.filter((x) => x.count >= maxSessions).length;
        const topItem = snap.topConsistentChildren[0];
        out += `• 100% Consistent Attendees: ${fullConsistent} (across ${maxSessions} ${maxSessions === 1 ? "session" : "sessions"})\n`;
        if (topItem) {
          out += `• Highest Attendance: ${topItem.member.name} [${topItem.member.assignedChurch || ""}] (${topItem.count}/${maxSessions})\n`;
        }
        out += `\n`;
      } else {
        const maxSessions = Math.max(1, snap.sessionDatesCount);
        snap.topConsistentChildren.forEach((item, i) => {
          const pct = Math.round((item.count / maxSessions) * 100);
          out += `${i + 1}. ${item.member.name} [${item.member.assignedChurch || ""}] - ${item.count}/${maxSessions} (${pct}%)\n`;
        });
        out += `\n`;
      }
    }

    if (dynamicSelectedModules.has("shepherds_present")) {
      out += `*SHEPHERDS AND PUNCTUALITY (${snap.presentShepherds.length})*\n`;
      const stats = summarizeByChurchAndGender(snap.presentShepherds);
      out += `• Active Shepherds Present: ${snap.presentShepherds.length} | Punctual Check-Ins: ${snap.punctualCount}\n`;
      if (!isDetailed) {
        out += `• By Church: ${stats.churchLine}\n\n`;
      } else {
        snap.presentShepherds.forEach((s, i) => {
          const freq = snap.presentCountByMember.get(s.id) || 1;
          out += `${i + 1}. ${formatMemberDisplayName(s)} [${s.assignedChurch || "CM"}]${isMultiSession ? ` (${freq}x)` : ""}\n`;
        });
        out += `\n`;
      }
    }

    if (dynamicSelectedModules.has("outreach_summary")) {
      out += `*OUTREACH AND FOLLOW-UP*\n`;
      const completedVisits = snap.completedOutreach.filter((s) => s.sessionType !== "CALL").length;
      const completedCalls = snap.completedOutreach.filter((s) => s.sessionType === "CALL").length;
      out += `• Completed: ${snap.completedOutreach.length} (Visits: ${completedVisits} | Calls: ${completedCalls} | ${snap.visitedChildrenCount} children reached)\n`;
      out += `• Pending Sessions: ${snap.pendingOutreach.length}\n`;
      if (isDetailed && (snap.completedOutreach.length > 0 || snap.pendingOutreach.length > 0)) {
        const allOutreach = [...snap.completedOutreach, ...snap.pendingOutreach];
        allOutreach.forEach((s, i) => {
          const shepherd = data.members.find((m) => m.id === s.teacherId)?.name || "Shepherd";
          const typeLabel = s.sessionType === "CALL" ? "Call" : "Visit";
          const reachedCount = s.visitedMemberIds?.length || 0;
          out += `${i + 1}. ${s.date} - ${typeLabel} by ${shepherd} (${reachedCount} children • ${s.status})\n`;
        });
      }
      out += `\n`;
    }

    if (dynamicSelectedModules.has("prayer_summary")) {
      out += `*PRAYER AND INTERCESSION*\n`;
      out += `• Completed Slots: ${snap.completedPrayers.length} (${snap.totalPrayerMins} mins logged) | Pending: ${snap.pendingPrayers.length}\n`;
      if (isDetailed && (snap.completedPrayers.length > 0 || snap.pendingPrayers.length > 0)) {
        const allPrayers = [...snap.completedPrayers, ...snap.pendingPrayers];
        allPrayers.forEach((p, i) => {
          const shepherd = data.members.find((m) => m.id === p.teacherId)?.name || "Shepherd";
          const mins = Number(p.durationMins) > 0 ? `${p.durationMins} mins` : "30 mins";
          out += `${i + 1}. ${p.date} - ${shepherd} (${p.isCompleted ? `Completed • ${mins}` : "Pending"})\n`;
        });
      }
      out += `\n`;
    }

    if (dynamicSelectedModules.has("due_soon_transitions")) {
      out += `*DUE SOON (< 3 MOS) (${snap.dueSoonItems.length})*\n`;
      if (snap.dueSoonItems.length === 0) {
        out += `_None_\n\n`;
      } else if (!isDetailed) {
        const within3 = snap.dueSoonItems.filter((x) => x.isWithinThreeMonths).length;
        const overdue = snap.dueSoonItems.filter((x) => x.isOverdue).length;
        const byPath: Record<string, number> = {};
        snap.dueSoonItems.forEach((x) => {
          const key = `${x.fromChurch}→${x.toChurch}`;
          byPath[key] = (byPath[key] || 0) + 1;
        });
        const pathSummary = Object.entries(byPath)
          .map(([k, v]) => `${k}: ${v}`)
          .join(" | ");
        out += `• Due Within 3 Months: ${within3} | Overdue: ${overdue}\n`;
        out += `• Transitions: ${pathSummary || "None"}\n\n`;
      } else {
        snap.dueSoonItems.forEach((item, i) => {
          const phone = item.member.parentPhone || item.member.phone || "N/A";
          out += `${i + 1}. ${item.member.name} (${item.fromChurch} -> ${item.toChurch} | ${item.currentAgeText}) - ${item.monthsRemainingText} | Contact: ${phone}\n`;
        });
        out += `\n`;
      }
    }

    if (dynamicSelectedModules.has("behind_attendance")) {
      out += `*ATTENDANCE BEHIND (< 50%) (${snap.behindItems.length})*\n`;
      if (snap.behindItems.length === 0) {
        out += `_None_\n\n`;
      } else if (!isDetailed) {
        const chParts: string[] = [];
        ["I", "K", "LJ", "UJ"].forEach((ch) => {
          const c = snap.behindItems.filter((x) => x.church === ch).length;
          if (c > 0) chParts.push(`${ch}: ${c}`);
        });
        const avgRate = Math.round(
          snap.behindItems.reduce((sum, x) => sum + x.rate, 0) / snap.behindItems.length
        );
        out += `• Members Behind (< 50%): ${snap.behindItems.length} (Avg Rate: ${avgRate}%)\n`;
        out += `• By Church: ${chParts.join(" | ") || "None"}\n\n`;
      } else {
        snap.behindItems.forEach((item, i) => {
          const contact = item.member.parentPhone || item.member.phone || "N/A";
          out += `${i + 1}. ${item.member.name} [${item.church}] - ${item.attended}/${item.total} (${item.rate}%) | Shepherd: ${item.shepherdName} | Contact: ${contact}\n`;
        });
        out += `\n`;
      }
    }

    if (dynamicSelectedModules.has("excused_breaks")) {
      out += `*EXCUSED BREAKS (${snap.excusedBreakItems.length})*\n`;
      if (snap.excusedBreakItems.length === 0) {
        out += `_None_\n\n`;
      } else if (!isDetailed) {
        const totalPaused = snap.excusedBreakItems.reduce(
          (sum, x) => sum + x.summary.excusedSessions,
          0
        );
        out += `• Children on Excused Break: ${snap.excusedBreakItems.length} | Total Paused Sessions: ${totalPaused}\n\n`;
      } else {
        snap.excusedBreakItems.forEach((x, i) => {
          out += `${i + 1}. ${x.member.name} [${x.member.assignedChurch || ""}] - ${x.summary.excusedSessions} paused (${x.summary.attendedSessions}/${x.summary.effectiveTotalSessions})\n`;
        });
        out += `\n`;
      }
    }

    if (dynamicSelectedModules.has("shepherd_allocations")) {
      out += `*ALLOCATIONS*\n`;
      const targetChurches = snap.scopeChurch === "ALL" ? ["I", "K", "LJ", "UJ"] : [snap.scopeChurch];
      targetChurches.forEach((ch) => {
        const div = divisions[ch];
        if (!div) return;
        out += `• ${ch}: ${div.totalMembers} members / ${div.totalEligibleTeachers} shepherds (~${div.membersPerTeacherAvg} each)\n`;
        if (isDetailed && div.assignments.length > 0) {
          div.assignments.forEach((asg, idx) => {
            out += `   ${idx + 1}. ${formatMemberDisplayName(asg.teacher)} - ${asg.count} assigned\n`;
          });
        }
      });
      out += `\n`;
    }

    if (dynamicSelectedModules.has("birthdays")) {
      const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const formatBirthDateReadable = (dob?: string): string => {
        const md = extractBirthMonthDay(dob);
        if (!md) return dob || "N/A";
        const dayStr = String(md.day).padStart(2, "0");
        const monStr = monthNames[md.month - 1] || String(md.month);
        return md.year ? `${dayStr} ${monStr} ${md.year}` : `${dayStr} ${monStr}`;
      };

      const isShepherdCelebrant = (m: Member) =>
        ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) ||
        m.type === MemberType.TEACHER ||
        Boolean(m.role && m.role !== "NONE");

      out += `*BIRTHDAYS - ${snap.periodLabel} (${snap.periodBirthdays.length})*\n`;
      if (snap.periodBirthdays.length === 0) {
        out += `_None_\n\n`;
      } else if (!isDetailed) {
        const stats = summarizeByChurchAndGender(snap.periodBirthdays);
        out += `• Total Celebrants: ${snap.periodBirthdays.length} (Children: ${snap.periodBirthdayChildren.length} | Shepherds: ${snap.periodBirthdayShepherds.length})\n`;
        out += `• By Church: ${stats.churchLine}\n\n`;
      } else {
        // Group celebrants cleanly by church (configured church units first, then any remaining/unassigned)
        const configuredOrder = (data.settings?.churchConfigs || []).map((u) => u.code);
        const defaultOrder = configuredOrder.length > 0 ? configuredOrder : ["I", "K", "LJ", "UJ"];
        const groupedByChurch = new Map<string, Member[]>();

        snap.periodBirthdays.forEach((m) => {
          const churchKey = (m.assignedChurch || "General").trim() || "General";
          if (!groupedByChurch.has(churchKey)) groupedByChurch.set(churchKey, []);
          groupedByChurch.get(churchKey)!.push(m);
        });

        const orderedKeys = [
          ...defaultOrder.filter((k) => groupedByChurch.has(k)),
          ...Array.from(groupedByChurch.keys())
            .filter((k) => !defaultOrder.includes(k))
            .sort(),
        ];

        orderedKeys.forEach((churchKey) => {
          const list = groupedByChurch.get(churchKey) || [];
          const unitObj = (data.settings?.churchConfigs || []).find((u) => u.code === churchKey);
          const churchHeader = unitObj ? `${unitObj.name} (${unitObj.code})` : churchKey === "General" ? "Ministry-Wide" : `${churchKey} Church`;
          const shepherds = list.filter(isShepherdCelebrant);
          const children = list.filter((m) => !isShepherdCelebrant(m));

          out += `\n*${churchHeader} (${list.length})*\n`;
          if (shepherds.length > 0) {
            out += `_Shepherds (${shepherds.length})_\n`;
            shepherds.forEach((s, idx) => {
              out += `${idx + 1}. ${formatMemberDisplayName(s)} - ${formatBirthDateReadable(s.birthDate)}\n`;
            });
          }
          if (children.length > 0) {
            out += `_Children (${children.length})_\n`;
            children.forEach((c, idx) => {
              out += `${idx + 1}. ${c.name} - ${formatBirthDateReadable(c.birthDate)}\n`;
            });
          }
        });
        out += `\n`;
      }
    }

    if (dynamicSelectedModules.has("data_health")) {
      out += `*DATA AUDIT*\n`;
      out += `• Missing Contact: ${snap.missingContact.length} | Missing DOB: ${snap.missingDob.length} | Missing Gender: ${snap.missingGender.length}\n`;
      if (isDetailed) {
        const auditMap = new Map<string, { member: Member; missing: string[] }>();
        snap.missingContact.forEach((m) => {
          if (!auditMap.has(m.id)) auditMap.set(m.id, { member: m, missing: [] });
          auditMap.get(m.id)!.missing.push("Contact");
        });
        snap.missingDob.forEach((m) => {
          if (!auditMap.has(m.id)) auditMap.set(m.id, { member: m, missing: [] });
          auditMap.get(m.id)!.missing.push("DOB");
        });
        snap.missingGender.forEach((m) => {
          if (!auditMap.has(m.id)) auditMap.set(m.id, { member: m, missing: [] });
          auditMap.get(m.id)!.missing.push("Gender");
        });
        Array.from(auditMap.values()).forEach((entry, i) => {
          out += `${i + 1}. ${entry.member.name} [${entry.member.assignedChurch || ""}] - Missing: ${entry.missing.join(", ")}\n`;
        });
      }
      out += `\n`;
    }

    return out.trim();
  };

  const renderDynamicBuilderView = () => {
    const snap = dynamicLiveSnapshot;
    const moduleCards = [
      {
        id: "att_summary",
        title: "Attendance Overview",
        desc: "Totals, categories, services, and peak session.",
        badge: `${snap.presentMembersAll.length} unique`,
      },
      {
        id: "first_timers",
        title: "First Timers",
        desc: "Name (Gender | Contact | Location).",
        badge: `${snap.presentFirstTimers.length}`,
      },
      {
        id: "present_members",
        title: "Members Roster",
        desc: "Attending members with session counts.",
        badge: `${snap.presentRegularMembers.length}`,
      },
      {
        id: "fnfs_roster",
        title: "FNFs Roster",
        desc: "Attending FNFs in selected period.",
        badge: `${snap.presentFnfs.length}`,
      },
      {
        id: "top_consistent",
        title: "Top Consistent",
        desc: "Highest attendance frequency in period.",
        badge: `Top ${snap.topConsistentChildren.length}`,
      },
      {
        id: "shepherds_present",
        title: "Shepherds and Punctuality",
        desc: "Attending shepherds and punctual check-ins.",
        badge: `${snap.presentShepherds.length}`,
      },
      {
        id: "outreach_summary",
        title: "Outreach",
        desc: "Completed and pending visits and calls.",
        badge: `${snap.completedOutreach.length}/${snap.completedOutreach.length + snap.pendingOutreach.length}`,
      },
      {
        id: "prayer_summary",
        title: "Prayer",
        desc: "Completed slots and total minutes.",
        badge: `${snap.totalPrayerMins}m`,
      },
      {
        id: "due_soon_transitions",
        title: "Due Soon (< 3 Mos)",
        desc: "Upcoming church age transitions.",
        badge: `${snap.dueSoonItems.length}`,
      },
      {
        id: "behind_attendance",
        title: "Behind (< 50%)",
        desc: "Members lagging in yearly attendance.",
        badge: `${snap.behindItems.length}`,
      },
      {
        id: "excused_breaks",
        title: "Excused Breaks",
        desc: "Members with paused vacation sessions.",
        badge: `${snap.excusedBreakItems.length}`,
      },
      {
        id: "shepherd_allocations",
        title: "Allocations",
        desc: "Member-to-shepherd ratios.",
        badge: `Divisions`,
      },
      {
        id: "birthdays",
        title: "Birthdays",
        desc: "Shepherds and children grouped by church.",
        badge: `${snap.periodBirthdays.length}`,
      },
      {
        id: "data_health",
        title: "Data Audit",
        desc: "Missing contact, DOB, or gender.",
        badge: `${snap.missingContact.length + snap.missingDob.length}`,
      },
    ];

    const applyPreset = (ids: string[]) => {
      setDynamicSelectedModules(new Set(ids));
    };

    const handleDownloadDynamicTxt = () => {
      const blob = new Blob([generateDynamicBundledReportText()], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `dynamic-report-${snap.startStr}-to-${snap.endStr}.txt`;
      a.click();
      URL.revokeObjectURL(url);
    };

    return (
      <div className="space-y-4 animate-in fade-in slide-in-from-bottom-3">
        {/* Header & Presets */}
        <div className="bg-gradient-to-r from-indigo-900 to-slate-900 text-white p-5 rounded-3xl shadow-md">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h3 className="text-lg md:text-xl font-extrabold flex items-center gap-2">
                <Sliders size={19} className="text-amber-300" />
                Dynamic Report Builder
              </h3>
              <p className="text-indigo-200 text-xs mt-0.5">
                Choose a period, detail level, and modules to generate your report.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  applyPreset(["att_summary", "first_timers", "outreach_summary", "prayer_summary"])
                }
                className="px-2.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold transition-all"
              >
                Service Pulse
              </button>
              <button
                type="button"
                onClick={() =>
                  applyPreset([
                    "due_soon_transitions",
                    "behind_attendance",
                    "excused_breaks",
                    "birthdays",
                  ])
                }
                className="px-2.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold transition-all"
              >
                Pastoral Care
              </button>
              <button
                type="button"
                onClick={() => applyPreset(moduleCards.map((m) => m.id))}
                className="px-2.5 py-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-xs font-bold transition-all"
              >
                All ({moduleCards.length})
              </button>
              <button
                type="button"
                onClick={() => applyPreset([])}
                className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold transition-all"
              >
                Clear
              </button>
            </div>
          </div>
        </div>

        {/* Period, Date Range, Detail Mode & Church Scope Bar */}
        <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Period Pills */}
            <div className="flex flex-wrap items-center gap-1">
              {[
                { id: "SINGLE", label: "Day" },
                { id: "WEEK", label: "Week" },
                { id: "MONTH", label: "This Month" },
                { id: "QUARTER", label: "Quarter" },
                { id: "YEAR", label: "Year" },
                { id: "CUSTOM", label: "Custom Range" },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setDynamicRangeMode(p.id as any)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${dynamicRangeMode === p.id
                    ? "bg-slate-900 text-white shadow-2xs"
                    : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                    }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Detail Level Toggle */}
            <div className="flex bg-white p-0.5 rounded-xl border border-slate-200 text-xs font-bold">
              <button
                type="button"
                onClick={() => setDynamicDetailLevel("SUMMARY")}
                className={`px-2.5 py-1 rounded-lg transition-all ${dynamicDetailLevel === "SUMMARY"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-500 hover:text-slate-800"
                  }`}
              >
                Summary (Figures)
              </button>
              <button
                type="button"
                onClick={() => setDynamicDetailLevel("DETAILED")}
                className={`px-2.5 py-1 rounded-lg transition-all ${dynamicDetailLevel === "DETAILED"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-500 hover:text-slate-800"
                  }`}
              >
                Detailed (Names and Records)
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-2 border-t border-slate-200/70">
            {/* Date Pickers */}
            {dynamicRangeMode === "CUSTOM" ? (
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-600">
                <span>From:</span>
                <input
                  type="date"
                  value={dynamicCustomStart}
                  onChange={(e) => setDynamicCustomStart(e.target.value)}
                  className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-bold text-xs text-slate-800"
                />
                <span>To:</span>
                <input
                  type="date"
                  value={dynamicCustomEnd}
                  onChange={(e) => setDynamicCustomEnd(e.target.value)}
                  className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-bold text-xs text-slate-800"
                />
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Calendar size={15} className="text-slate-400" />
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl font-bold text-xs text-slate-800"
                />
                <span className="text-xs font-bold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-lg border border-indigo-100">
                  {snap.periodLabel} ({snap.sessionDatesCount} {snap.sessionDatesCount === 1 ? "session" : "sessions"})
                </span>
              </div>
            )}

            {/* Church Filter */}
            <div className="flex flex-wrap items-center gap-1.5">
              {isLeadershipViewer && (activeChurch === "All" || activeChurch === "CM") ? (
                ["ALL", "I", "K", "LJ", "UJ"].map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setDynamicChurchFilter(ch)}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all ${dynamicChurchFilter === ch
                      ? "bg-indigo-600 text-white shadow-2xs"
                      : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                      }`}
                  >
                    {ch === "ALL" ? "All Churches" : ch}
                  </button>
                ))
              ) : (
                <span className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-extrabold">
                  {snap.scopeChurch} Church
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Toggleable Live System Modules Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {moduleCards.map((mod) => {
            const isSelected = dynamicSelectedModules.has(mod.id);
            return (
              <div
                key={mod.id}
                onClick={() => toggleDynamicModule(mod.id)}
                className={`p-3 rounded-2xl border cursor-pointer select-none transition-all flex items-start justify-between gap-2 ${isSelected
                  ? "bg-indigo-50/70 border-indigo-500 ring-1 ring-indigo-500 shadow-2xs"
                  : "bg-white border-slate-200 hover:border-slate-300"
                  }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-extrabold text-xs text-slate-800">
                      {mod.title}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${isSelected
                        ? "bg-indigo-600 text-white"
                        : "bg-slate-100 text-slate-600"
                        }`}
                    >
                      {mod.badge}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                    {mod.desc}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={() => { }}
                  className="mt-0.5 w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500 pointer-events-none shrink-0"
                />
              </div>
            );
          })}
        </div>

        {/* Bundled Output Preview */}
        <div className="bg-slate-50 rounded-2xl border border-slate-200 p-4 font-mono text-xs text-slate-700 whitespace-pre-wrap h-72 overflow-y-auto shadow-inner">
          {generateDynamicBundledReportText()}
        </div>

        {/* Export Actions */}
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(generateDynamicBundledReportText());
              setCopiedDynamicReport(true);
              setTimeout(() => setCopiedDynamicReport(false), 2500);
            }}
            className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl font-bold text-xs sm:text-sm transition-all ${copiedDynamicReport
              ? "bg-green-600 text-white shadow-md"
              : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
              }`}
          >
            {copiedDynamicReport ? <CheckCircle size={16} /> : <Copy size={16} />}
            <span>{copiedDynamicReport ? "Copied" : `Copy (${dynamicSelectedModules.size})`}</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadDynamicTxt}
            className="px-4 py-3 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-all"
          >
            <Download size={16} />
            <span>Export .txt</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const url = `https://wa.me/?text=${encodeURIComponent(generateDynamicBundledReportText())}`;
              window.open(url, "_blank");
            }}
            className="flex-1 flex items-center justify-center gap-2 py-3 bg-[#25D366] hover:bg-[#20bd5a] text-white rounded-xl font-bold text-xs sm:text-sm shadow-md transition-all"
          >
            <MessageCircle size={16} />
            <span>WhatsApp</span>
          </button>
        </div>
      </div>
    );
  };




  return (
    <div className="space-y-6 pb-20">
      {/* Header Section */}
      <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6">
          <div>
            <h2 className="text-2xl font-extrabold text-slate-800 tracking-tight">
              Reports and Insights
            </h2>
            <p className="text-slate-500 font-medium">
              Generate updates and manage system data.
            </p>
          </div>
          <SmoothHorizontalMenu
            storageKey="reports_tabs"
            activeId={activeTab}
            className="flex bg-slate-100 p-1 rounded-xl w-full md:w-auto overflow-x-auto hide-scrollbar gap-1"
          >
            {visibleTabs.map((tab) => (
              <button
                key={tab.id}
                data-menu-id={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs md:text-sm font-bold transition-all whitespace-nowrap ${activeTab === tab.id ? "bg-white text-indigo-600 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
              >
                <tab.icon size={15} />{" "}
                <span>{tab.label}</span>
              </button>
            ))}
          </SmoothHorizontalMenu>
        </div>

        {/* Notification Area */}
        {importMsg && (
          <div
            className={`mb-6 p-4 rounded-xl flex items-center gap-3 animate-in fade-in slide-in-from-top-2 ${importMsg.type === "success" ? "bg-green-50 text-green-700 border border-green-100" : "bg-red-50 text-red-700 border border-red-100"}`}
          >
            {importMsg.type === "success" ? (
              <CheckCircle size={20} />
            ) : (
              <AlertCircle size={20} />
            )}
            <span className="font-bold text-sm">{importMsg.text}</span>
          </div>
        )}

        {/* TAB CONTENT */}

        {/* 1. WHATSAPP REPORT */}
        {activeTab === "WHATSAPP" && (
          <div className="flex flex-col gap-5 animate-in fade-in slide-in-from-bottom-2">
            {/* Top Controls: Date, Format, Allocation Toggle */}
            <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <div className="relative flex-1 min-w-[140px] max-w-xs">
                  <Calendar
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                    size={16}
                  />
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl font-bold text-xs md:text-sm text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500 shadow-sm"
                  />
                </div>
                {isAdmin && currentUser.role !== "TEACHER" && (
                  <div className="flex bg-slate-200/80 p-1 rounded-xl text-xs font-bold shrink-0">
                    <button
                      onClick={() => setReportFormat("BRANCH_COORDINATOR")}
                      className={`px-2.5 sm:px-3 py-1 rounded-lg transition-all ${reportFormat === "BRANCH_COORDINATOR" ? "bg-white text-indigo-600 shadow-sm" : "text-slate-600 hover:text-slate-800"}`}
                    >
                      <span className="hidden sm:inline">Branch Coordinator (Mega Center)</span>
                      <span className="sm:hidden">Coordinator</span>
                    </button>
                    <button
                      onClick={() => setReportFormat("DEFAULT")}
                      className={`px-2.5 sm:px-3 py-1 rounded-lg transition-all ${reportFormat === "DEFAULT" ? "bg-white text-indigo-600 shadow-sm" : "text-slate-600 hover:text-slate-800"}`}
                    >
                      Summary / Detail
                    </button>
                  </div>
                )}
              </div>

              <button
                onClick={() => setIncludeDivisionsInReport(!includeDivisionsInReport)}
                className={`px-3 py-2 rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-1.5 whitespace-nowrap ${includeDivisionsInReport ? "bg-indigo-600 text-white shadow-sm" : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"}`}
              >
                <Users size={14} />
                {includeDivisionsInReport ? "Shepherd Divisions (ON)" : "Shepherd Divisions (OFF)"}
              </button>
            </div>

            {/* Branch Coordinator Service Report Configuration Panel - Strictly for Branch Coordinators */}
            {(currentUser.role === "BRANCH_COORDINATOR" || (isAdmin && currentUser.role !== "TEACHER" && reportFormat === "BRANCH_COORDINATOR")) && (
              <div className="bg-white rounded-2xl border border-indigo-100 shadow-sm overflow-hidden transition-all">
                <div
                  onClick={() => setShowBcEditor(!showBcEditor)}
                  className="p-4 bg-gradient-to-r from-indigo-50/70 to-slate-50 border-b border-indigo-100/60 flex items-center justify-between cursor-pointer select-none hover:bg-indigo-50/90 transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 bg-indigo-600 text-white rounded-xl shadow-sm">
                      <FileSpreadsheet size={16} />
                    </div>
                    <div>
                      <h4 className="font-extrabold text-sm text-slate-800 flex items-center gap-2">
                        Branch Coordinator Report Setup
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                          Mega Center Template
                        </span>
                      </h4>
                      <p className="text-[11px] text-slate-500 font-medium">
                        Configure preachers, sermon titles, soul winning, and cell stats for {selectedDate ? formatDateDDMMYYYY(selectedDate) : "selected Sunday"}.
                      </p>
                    </div>
                  </div>
                  <button className="p-1 text-slate-400 hover:text-indigo-600 transition-colors">
                    {showBcEditor ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
                  </button>
                </div>

                {showBcEditor && (
                  <div className="p-4 md:p-5 space-y-5 animate-in fade-in">
                    {/* Section 1: GC & Service Times */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-600 uppercase mb-1 flex items-center gap-1">
                          <MapPin size={13} className="text-indigo-600" /> GC / Branch Name
                        </label>
                        <input
                          type="text"
                          value={bcReportState.gcName}
                          onChange={(e) => updateBcReportField("gcName", e.target.value.toUpperCase())}
                          placeholder="e.g. THESAURUS"
                          className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-xs uppercase text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 uppercase mb-1 flex items-center gap-1">
                          <Clock size={13} className="text-indigo-600" /> Time Service Started
                        </label>
                        <input
                          type="text"
                          value={bcReportState.serviceStarted}
                          onChange={(e) => updateBcReportField("serviceStarted", e.target.value)}
                          placeholder="e.g. 9:00pm"
                          className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-xs text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-600 uppercase mb-1 flex items-center gap-1">
                          <Clock size={13} className="text-indigo-600" /> Time Service Ended
                        </label>
                        <input
                          type="text"
                          value={bcReportState.serviceEnded}
                          onChange={(e) => updateBcReportField("serviceEnded", e.target.value)}
                          placeholder="e.g. 12:00pm"
                          className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-xs text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                    </div>

                    {/* Section 2: Preachers & Message Title */}
                    <div className="space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                        <label className="text-xs font-extrabold text-slate-700 uppercase flex items-center gap-1.5">
                          <BookOpen size={14} className="text-indigo-600" /> Preachers & Message Title
                        </label>
                        <span className="text-[11px] text-slate-400">Preachers and message are capitalized in ALL CAPS on export</span>
                      </div>

                      {/* Unified Message Title Input Apportioned to All Churches */}
                      <div className="bg-gradient-to-r from-indigo-50/80 to-purple-50/50 border border-indigo-200/80 p-3.5 rounded-2xl shadow-sm">
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="text-xs font-bold text-indigo-950 uppercase flex items-center gap-1.5">
                            <BookOpen size={13} className="text-indigo-600" />
                            Message Title (Apportioned To All Churches)
                          </label>
                          <span className="text-[10px] font-bold text-indigo-600 uppercase tracking-wider bg-indigo-100/60 px-2 py-0.5 rounded-full">
                            K, LJ, UJ & I Churches
                          </span>
                        </div>
                        <input
                          type="text"
                          placeholder="e.g. THE MYSTERY OF PRAISE & PRAYER"
                          value={bcReportState.messageTitle}
                          onChange={(e) => updateBcReportField("messageTitle", e.target.value)}
                          className="w-full p-2.5 bg-white border border-indigo-200 rounded-xl font-bold text-xs uppercase text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500 shadow-sm transition-all placeholder:normal-case placeholder:font-normal"
                        />
                      </div>

                      {/* Church Preachers */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {/* K Church */}
                        {(() => {
                          const teachers = teachersByChurch.K || [];
                          const p = bcReportState.preacherK;
                          const isCustom = p !== "" && !teachers.some((t) => t.name === p);
                          return (
                            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="font-extrabold text-xs text-indigo-900">K CHURCH</span>
                                <span className="text-[10px] text-slate-400 font-semibold uppercase">Preacher</span>
                              </div>
                              <div>
                                <select
                                  value={isCustom ? "__CUSTOM__" : p}
                                  onChange={(e) => {
                                    if (e.target.value === "__CUSTOM__") {
                                      updateBcReportField("preacherK", "Guest Preacher");
                                    } else {
                                      updateBcReportField("preacherK", e.target.value);
                                    }
                                  }}
                                  className="w-full text-xs p-2 bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 font-medium text-slate-800"
                                >
                                  <option value="">-- Select Preacher / Shepherd --</option>
                                  {teachers.map((t) => (
                                    <option key={t.id} value={formatMemberDisplayName(t)}>{formatMemberDisplayName(t)}</option>
                                  ))}
                                  <option value="__CUSTOM__">Other (Type Name)...</option>
                                </select>
                                {isCustom && (
                                  <input
                                    type="text"
                                    placeholder="Type preacher name..."
                                    value={p}
                                    onChange={(e) => updateBcReportField("preacherK", e.target.value)}
                                    className="mt-1.5 w-full text-xs p-2 bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 font-semibold uppercase"
                                  />
                                )}
                              </div>
                              <div className="flex items-center justify-between text-[10px] bg-white/70 px-2.5 py-1.5 rounded-lg border border-slate-200/80 text-slate-500">
                                <span className="font-bold text-slate-400 uppercase">Message:</span>
                                <span className="font-semibold text-slate-700 uppercase truncate ml-2">
                                  {bcReportState.messageTitle?.trim() || <span className="text-slate-400 italic">Apportioned from title above</span>}
                                </span>
                              </div>
                            </div>
                          );
                        })()}

                        {/* LJ Church */}
                        {(() => {
                          const teachers = teachersByChurch.LJ || [];
                          const p = bcReportState.preacherLJ;
                          const isCustom = p !== "" && !teachers.some((t) => t.name === p);
                          return (
                            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="font-extrabold text-xs text-indigo-900">LJ CHURCH</span>
                                <span className="text-[10px] text-slate-400 font-semibold uppercase">Preacher</span>
                              </div>
                              <div>
                                <select
                                  value={isCustom ? "__CUSTOM__" : p}
                                  onChange={(e) => {
                                    if (e.target.value === "__CUSTOM__") {
                                      updateBcReportField("preacherLJ", "Guest Preacher");
                                    } else {
                                      updateBcReportField("preacherLJ", e.target.value);
                                    }
                                  }}
                                  className="w-full text-xs p-2 bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 font-medium text-slate-800"
                                >
                                  <option value="">-- Select Preacher / Shepherd --</option>
                                  {teachers.map((t) => (
                                    <option key={t.id} value={formatMemberDisplayName(t)}>{formatMemberDisplayName(t)}</option>
                                  ))}
                                  <option value="__CUSTOM__">Other (Type Name)...</option>
                                </select>
                                {isCustom && (
                                  <input
                                    type="text"
                                    placeholder="Type preacher name..."
                                    value={p}
                                    onChange={(e) => updateBcReportField("preacherLJ", e.target.value)}
                                    className="mt-1.5 w-full text-xs p-2 bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 font-semibold uppercase"
                                  />
                                )}
                              </div>
                              <div className="flex items-center justify-between text-[10px] bg-white/70 px-2.5 py-1.5 rounded-lg border border-slate-200/80 text-slate-500">
                                <span className="font-bold text-slate-400 uppercase">Message:</span>
                                <span className="font-semibold text-slate-700 uppercase truncate ml-2">
                                  {bcReportState.messageTitle?.trim() || <span className="text-slate-400 italic">Apportioned from title above</span>}
                                </span>
                              </div>
                            </div>
                          );
                        })()}

                        {/* UJ-Church */}
                        {(() => {
                          const teachers = teachersByChurch.UJ || [];
                          const p = bcReportState.preacherUJ;
                          const isCustom = p !== "" && !teachers.some((t) => t.name === p);
                          return (
                            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="font-extrabold text-xs text-indigo-900">UJ-CHURCH</span>
                                <span className="text-[10px] text-slate-400 font-semibold uppercase">Preacher</span>
                              </div>
                              <div>
                                <select
                                  value={isCustom ? "__CUSTOM__" : p}
                                  onChange={(e) => {
                                    if (e.target.value === "__CUSTOM__") {
                                      updateBcReportField("preacherUJ", "Guest Preacher");
                                    } else {
                                      updateBcReportField("preacherUJ", e.target.value);
                                    }
                                  }}
                                  className="w-full text-xs p-2 bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 font-medium text-slate-800"
                                >
                                  <option value="">-- Select Preacher / Shepherd --</option>
                                  {teachers.map((t) => (
                                    <option key={t.id} value={formatMemberDisplayName(t)}>{formatMemberDisplayName(t)}</option>
                                  ))}
                                  <option value="__CUSTOM__">Other (Type Name)...</option>
                                </select>
                                {isCustom && (
                                  <input
                                    type="text"
                                    placeholder="Type preacher name..."
                                    value={p}
                                    onChange={(e) => updateBcReportField("preacherUJ", e.target.value)}
                                    className="mt-1.5 w-full text-xs p-2 bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 font-semibold uppercase"
                                  />
                                )}
                              </div>
                              <div className="flex items-center justify-between text-[10px] bg-white/70 px-2.5 py-1.5 rounded-lg border border-slate-200/80 text-slate-500">
                                <span className="font-bold text-slate-400 uppercase">Message:</span>
                                <span className="font-semibold text-slate-700 uppercase truncate ml-2">
                                  {bcReportState.messageTitle?.trim() || <span className="text-slate-400 italic">Apportioned from title above</span>}
                                </span>
                              </div>
                            </div>
                          );
                        })()}

                        {/* I Church */}
                        {(() => {
                          const teachers = teachersByChurch.I || [];
                          const p = bcReportState.preacherI;
                          const isCustom = p !== "" && !teachers.some((t) => t.name === p);
                          return (
                            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="font-extrabold text-xs text-indigo-900">I CHURCH</span>
                                <span className="text-[10px] text-slate-400 font-semibold uppercase">Preacher</span>
                              </div>
                              <div>
                                <select
                                  value={isCustom ? "__CUSTOM__" : p}
                                  onChange={(e) => {
                                    if (e.target.value === "__CUSTOM__") {
                                      updateBcReportField("preacherI", "Guest Preacher");
                                    } else {
                                      updateBcReportField("preacherI", e.target.value);
                                    }
                                  }}
                                  className="w-full text-xs p-2 bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 font-medium text-slate-800"
                                >
                                  <option value="">-- Select Preacher / Shepherd --</option>
                                  {teachers.map((t) => (
                                    <option key={t.id} value={formatMemberDisplayName(t)}>{formatMemberDisplayName(t)}</option>
                                  ))}
                                  <option value="__CUSTOM__">Other (Type Name)...</option>
                                </select>
                                {isCustom && (
                                  <input
                                    type="text"
                                    placeholder="Type preacher name..."
                                    value={p}
                                    onChange={(e) => updateBcReportField("preacherI", e.target.value)}
                                    className="mt-1.5 w-full text-xs p-2 bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 font-semibold uppercase"
                                  />
                                )}
                              </div>
                              <div className="flex items-center justify-between text-[10px] bg-white/70 px-2.5 py-1.5 rounded-lg border border-slate-200/80 text-slate-500">
                                <span className="font-bold text-slate-400 uppercase">Message:</span>
                                <span className="font-semibold text-slate-700 uppercase truncate ml-2">
                                  {bcReportState.messageTitle?.trim() || <span className="text-slate-400 italic">Apportioned from title above</span>}
                                </span>
                              </div>
                            </div>
                          );
                        })()}
                      </div>

                      {/* Number of New Members */}
                      <div className="p-3 bg-indigo-50/50 rounded-xl border border-indigo-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                        <div>
                          <label className="text-xs font-extrabold text-indigo-950 flex items-center gap-1.5">
                            <Users size={14} className="text-indigo-600" /> Number of New Members
                          </label>
                          <p className="text-[11px] text-slate-500">
                            Auto-counted from children made members on this Sunday across all churches:{" "}
                            <span className="font-bold text-indigo-700">{autoNewMembersCount}</span>
                          </p>
                        </div>
                        <input
                          type="number"
                          value={bcReportState.newMembersOverride !== undefined && bcReportState.newMembersOverride !== "" ? bcReportState.newMembersOverride : autoNewMembersCount}
                          onChange={(e) => updateBcReportField("newMembersOverride", e.target.value)}
                          className="w-24 p-2 bg-white border border-indigo-200 rounded-lg font-extrabold text-sm text-center text-indigo-900 outline-none focus:ring-2 focus:ring-indigo-500 shadow-sm"
                        />
                      </div>
                    </div>

                    {/* Section 3: Soul Winning & Cell System */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Soul Winning Report */}
                      <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5">
                        <span className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5 uppercase">
                          <Flame size={14} className="text-amber-500" /> Soul Winning Report
                        </span>
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-400 uppercase mb-0.5">Altar Call</label>
                            <SmoothNumberInput
                              min={0}
                              fallback={0}
                              value={bcReportState.altarCall}
                              onChange={(val) => updateBcReportField("altarCall", val)}
                              className="w-full text-xs p-2 bg-white border border-slate-200 rounded-lg font-bold text-center text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-400 uppercase mb-0.5">Cell Evan.</label>
                            <SmoothNumberInput
                              min={0}
                              fallback={0}
                              value={bcReportState.cellEvangelism}
                              onChange={(val) => updateBcReportField("cellEvangelism", val)}
                              className="w-full text-xs p-2 bg-white border border-slate-200 rounded-lg font-bold text-center text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-400 uppercase mb-0.5">Outreach</label>
                            <SmoothNumberInput
                              min={0}
                              fallback={0}
                              value={bcReportState.outreachSouls}
                              onChange={(val) => updateBcReportField("outreachSouls", val)}
                              className="w-full text-xs p-2 bg-white border border-slate-200 rounded-lg font-bold text-center text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>
                        </div>
                        <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs">
                          <span className="font-bold text-slate-600">Total Souls Won (Week):</span>
                          <span className="font-extrabold text-indigo-600 text-sm">
                            {bcReportState.totalSoulsWonOverride !== undefined && bcReportState.totalSoulsWonOverride !== ""
                              ? bcReportState.totalSoulsWonOverride
                              : Number(bcReportState.altarCall || 0) + Number(bcReportState.cellEvangelism || 0) + Number(bcReportState.outreachSouls || 0)}
                          </span>
                        </div>
                      </div>

                      {/* Cell System Report */}
                      <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5">
                        <span className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5 uppercase">
                          <Users size={14} className="text-indigo-600" /> Cell System Report
                        </span>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-400 uppercase mb-0.5 flex items-center justify-between">
                              <span>LC Venues / Held</span>
                              {autoWednesdayVenueCount > 0 && (
                                <span className="text-indigo-600 font-bold lowercase text-[10px]">
                                  (auto: {autoWednesdayVenueCount})
                                </span>
                              )}
                            </label>
                            <SmoothNumberInput
                              min={0}
                              fallback={0}
                              value={bcReportState.cellMeetingsHeld}
                              onChange={(val) => updateBcReportField("cellMeetingsHeld", val)}
                              className="w-full text-xs p-2 bg-white border border-slate-200 rounded-lg font-bold text-center text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-400 uppercase mb-0.5 flex items-center justify-between">
                              <span>Cell Attendance</span>
                              {autoWednesdayCellAttendance > 0 && (
                                <span className="text-emerald-600 font-bold lowercase text-[10px]">
                                  (wednesday: {autoWednesdayCellAttendance})
                                </span>
                              )}
                            </label>
                            <SmoothNumberInput
                              min={0}
                              fallback={0}
                              value={
                                bcReportState.totalCellAttendance !== undefined && bcReportState.totalCellAttendance !== 0
                                  ? bcReportState.totalCellAttendance
                                  : (autoWednesdayCellAttendance || 0)
                              }
                              onChange={(val) => updateBcReportField("totalCellAttendance", val)}
                              className="w-full text-xs p-2 bg-white border border-slate-200 rounded-lg font-bold text-center text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-400 italic pt-1">
                          {autoWednesdayCellAttendance > 0
                            ? `Auto-aggregated from Wednesday LC Live (${autoWednesdayCellAttendance} present across ${autoWednesdayVenueCount} ${autoWednesdayVenueCount === 1 ? "venue" : "venues"}${autoWednesdayVenues.length > 0 ? `: ${autoWednesdayVenues.join(", ")}` : ""}).`
                            : "When there is none, 0 is recorded automatically."}
                        </p>
                      </div>
                    </div>

                    {/* Section 4: Spectacular Event */}
                    <div>
                      <label className="block text-xs font-extrabold text-slate-700 uppercase mb-1">
                        Spectacular Event Highlights
                      </label>
                      <textarea
                        rows={2}
                        value={bcReportState.spectacularEvent}
                        onChange={(e) => updateBcReportField("spectacularEvent", e.target.value)}
                        placeholder="Notable moments, praise reports, testimonies, special visitations..."
                        className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 outline-none focus:ring-2 focus:ring-indigo-500 resize-none font-medium"
                      />
                    </div>

                    {/* Section 5: Finances Overview & Overrides */}
                    <div className="p-3.5 bg-emerald-50/50 rounded-xl border border-emerald-100/80 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold text-emerald-900 flex items-center gap-1.5 uppercase">
                          <DollarSign size={14} className="text-emerald-600" /> Service Finance Summary (Auto-Aggregated)
                        </span>
                        <span className="text-[10px] font-bold px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded-full">
                          Live from Treasury
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                        <div className="bg-white p-2 rounded-lg border border-emerald-100 text-center">
                          <span className="block text-[10px] text-slate-400 font-bold uppercase">Offering</span>
                          <span className="font-extrabold text-slate-800">GH₵ {serviceFinances.offering}</span>
                        </div>
                        <div className="bg-white p-2 rounded-lg border border-emerald-100 text-center">
                          <span className="block text-[10px] text-slate-400 font-bold uppercase">Tithes</span>
                          <span className="font-extrabold text-slate-800">GH₵ {serviceFinances.tithes}</span>
                        </div>
                        <div className="bg-white p-2 rounded-lg border border-emerald-100 text-center">
                          <span className="block text-[10px] text-slate-400 font-bold uppercase">Partnerships</span>
                          <span className="font-extrabold text-slate-800">GH₵ {serviceFinances.partnerships}</span>
                        </div>
                        <div className="bg-white p-2 rounded-lg border border-emerald-100 text-center">
                          <span className="block text-[10px] text-slate-400 font-bold uppercase">First Fruits</span>
                          <span className="font-extrabold text-slate-800">GH₵ {serviceFinances.firstFruits}</span>
                        </div>
                        <div className="bg-emerald-600 p-2 rounded-lg text-white text-center col-span-2 sm:col-span-1 shadow-sm">
                          <span className="block text-[10px] text-emerald-100 font-bold uppercase">Total</span>
                          <span className="font-extrabold text-sm">GH₵ {serviceFinances.total}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Monospace Report Preview */}
            <div className="bg-slate-50 rounded-2xl border border-slate-200 p-4 font-mono text-xs text-slate-700 whitespace-pre-wrap h-64 sm:h-96 overflow-y-auto shadow-inner">
              {generateReport()}
            </div>

            {/* Action Buttons */}
            <div className="flex gap-3">
              <button
                onClick={handleCopyReport}
                className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl font-bold transition-all ${copiedReport ? "bg-green-600 text-white shadow-lg shadow-green-200" : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"}`}
              >
                {copiedReport ? <CheckCircle size={18} /> : <Copy size={18} />}
                <span className="text-sm">{copiedReport ? "Copied!" : "Copy"}</span>
              </button>
              <button
                onClick={handleOpenWhatsApp}
                className="flex-1 flex items-center justify-center gap-2 py-3 bg-[#25D366] text-white rounded-xl font-bold hover:bg-[#20bd5a] shadow-lg shadow-green-100 transition-all active:scale-95"
              >
                <MessageCircle size={18} /> <span className="text-sm">WhatsApp</span>
              </button>
            </div>
          </div>
        )}

        {/* 2. KPI VIEW */}
        {activeTab === "KPI" && renderKPIView()}

        {/* 2A. DYNAMIC BUILDER VIEW */}
        {activeTab === "DYNAMIC" && renderDynamicBuilderView()}

        {/* 2A-2. YEAR-END AWARDS STUDIO (lazy-loaded on tab click) */}
        {activeTab === "AWARDS" && (
          <React.Suspense
            fallback={
              <div className="p-10 text-center text-xs font-bold text-slate-400">
                Loading Year-End Awards Studio...
              </div>
            }
          >
            <YearEndAwardsStudio
              data={data}
              onUpdate={onUpdate}
              activeChurch={activeChurch}
              currentUser={currentUser}
              activeBranchId={activeBranchId}
            />
          </React.Suspense>
        )}

        {/* 2B. DUE SOON / PROMOTIONS VIEW */}
        {activeTab === "PROMOTIONS" && renderPromotionsDueView()}

        {/* 3. TEACHER DIVISION VIEW */}
        {activeTab === "DIVISION" && renderDivisionView()}

        {/* 4. EXECUTIVE VIEW */}
        {activeTab === "EXECUTIVE" && renderExecutiveView()}

        {/* 5. DATA MANAGEMENT */}
        {activeTab === "ANNUAL" && <AnnualViewTab selectedDate={selectedDate} data={data} activeChurch={activeChurch} CHURCH_NAMES={CHURCH_NAMES} />}
        {activeTab === "DATA" && (
          <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2">
            <button
              onClick={handleDownloadBackup}
              className="w-full flex items-center justify-between p-4 bg-white border border-slate-200 rounded-2xl hover:border-indigo-300 hover:shadow-md transition-all group"
            >
              <div className="flex items-center gap-4">
                <div className="p-3 bg-indigo-50 text-indigo-600 rounded-xl group-hover:scale-110 transition-transform">
                  <Download size={20} />
                </div>
                <div className="text-left">
                  <h4 className="font-bold text-slate-800">Backup Data</h4>
                  <p className="text-xs text-slate-500">Download JSON file</p>
                </div>
              </div>
              <ArrowRight
                size={18}
                className="text-slate-300 group-hover:text-indigo-600"
              />
            </button>

            <div className="relative group">
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileUpload}
                accept=".json"
                className="hidden"
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                className="w-full flex items-center justify-between p-4 bg-white border border-slate-200 rounded-2xl hover:border-indigo-300 hover:shadow-md transition-all"
              >
                <div className="flex items-center gap-4">
                  <div className="p-3 bg-indigo-50 text-indigo-600 rounded-xl group-hover:scale-110 transition-transform">
                    <Upload size={20} />
                  </div>
                  <div className="text-left">
                    <h4 className="font-bold text-slate-800">Restore Data</h4>
                    <p className="text-xs text-slate-500">Upload backup file</p>
                  </div>
                </div>
                <ArrowRight
                  size={18}
                  className="text-slate-300 group-hover:text-indigo-600"
                />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};


function AnnualViewTab({ selectedDate, data, activeChurch, CHURCH_NAMES }: any) {
  const year = new Date(selectedDate || new Date()).getFullYear();
  const [annualContent, setAnnualContent] = React.useState("");
  const [copiedAnnual, setCopiedAnnual] = React.useState(false);

  const [copiedDetailedAnnual, setCopiedDetailedAnnual] = React.useState(false);

  const handleCopyDetailedAnnual = () => {
    let result = `*${year} DETAILED ATTENDANCE RECORD*\n\n`;

    const recordsForYear = data.attendance.filter((r: any) => r.date.startsWith(String(year)));
    const uniqueDates = Array.from(new Set(recordsForYear.map((r: any) => r.date))).sort();

    if (uniqueDates.length === 0) {
      result += `No attendance records found for ${year}.`;
    } else {
      const availableChurches = ["UJ", "LJ", "K", "I", "N"];
      const churchesToCheck = activeChurch === "CM" ? availableChurches : [activeChurch];

      uniqueDates.forEach((dateStr: any) => {
        const displayDate = new Date(dateStr).toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "short", day: "numeric" });

        let dateHasRecords = false;
        let dateContent = `============================\n`;
        dateContent += `*${displayDate.toUpperCase()}*\n`;
        dateContent += `============================\n\n`;

        churchesToCheck.forEach((church: any) => {
          const churchRecords = recordsForYear.filter((r: any) => r.date === dateStr && r.churchId === church);
          const churchName = CHURCH_NAMES[church] || church;

          churchRecords.forEach((rec: any) => {
            const presentMembers = data.members.filter((m: any) => rec.presentMemberIds.includes(m.id));
            presentMembers.sort((a: any, b: any) => a.name.localeCompare(b.name));
            if (presentMembers.length > 0) {
              dateHasRecords = true;

              const teachers = presentMembers.filter(
                (m: any) =>
                  ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) ||
                  m.type === "Teacher"
              );
              const allChildren = presentMembers.filter(
                (m: any) =>
                  !["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) &&
                  m.type !== "Teacher"
              );

              const getService = (id: string) => rec.serviceMap?.[id] || "JOY";
              const totalJoy = allChildren.filter((m: any) => getService(m.id) === "JOY").length;
              const totalEnlargement = allChildren.filter((m: any) => getService(m.id) === "ENLARGEMENT").length;
              const totalSpecial = allChildren.filter((m: any) => getService(m.id) === "SPECIAL").length;

              const teachersCount = teachers.length;
              const totalCount = allChildren.length + teachersCount;

              const eventNameToUse = rec.eventName || "";

              let report = `*${churchName} CHURCH ATTENDANCE REPORT*\n`;
              if (eventNameToUse) report += `*${eventNameToUse}*\n`;
              report += `--------------------------\n`;
              report += `*TOTAL PRESENT: ${totalCount}*\n`;

              const splits = [];
              splits.push(`Children: ${allChildren.length}`);
              if (teachersCount > 0) splits.push(`Shepherds: ${teachersCount}`);

              if (splits.length > 0) {
                report += `(${splits.join(" | ")})\n\n`;
              } else {
                report += `\n`;
              }

              const renderList = (membersList: any[], title: string) => {
                let out = `*${title} (${membersList.length})*\n`;
                membersList.forEach((m: any, idx: number) => {
                  out += `${idx + 1}. ${m.name}\n`;
                });
                return out + `\n`;
              };

              const members = allChildren.filter((m: any) => m.type === "Member");
              const firstTimers = allChildren.filter((m: any) => isVisitorMember(m, data.settings));
              const fnfs = allChildren.filter((m: any) => isFnfMember(m, data.settings));
              const notMembers = allChildren.filter((m: any) => m.type === "Not Member");

              if (members.length > 0) report += renderList(members, "MEMBERS");
              else report += `*MEMBERS (0)*\n_None_\n\n`;

              if (!isFnfCombined(data.settings)) {
                if (firstTimers.length > 0) report += renderList(firstTimers, "FIRST TIMERS");
                if (fnfs.length > 0) report += renderList(fnfs, "FNFS");
              } else {
                if (fnfs.length > 0) report += renderList(fnfs, "FNFS");
              }
              if (notMembers.length > 0) report += renderList(notMembers, "NOT A MEMBER");

              if (teachers.length > 0) {
                report += `*SHEPHERDS (${teachers.length})*\n`;
                teachers.forEach((m: any, i: number) => (report += `${i + 1}. ${formatMemberDisplayName(m, data.settings)}\n`));
                report += `\n`;
              }

              dateContent += report + `\n`;
            }
          });
        });

        if (dateHasRecords) {
          result += dateContent;
        }
      });
    }

    navigator.clipboard.writeText(result.trim());
    setCopiedDetailedAnnual(true);
    setTimeout(() => setCopiedDetailedAnnual(false), 2000);
  };


  React.useEffect(() => {
    let result = `*${year} ATTENDANCE RECORD*\n\n`;

    const startDate = new Date(year, 0, 1);
    const endDate = new Date(year, 11, 31);
    const sundays = [];

    let d = new Date(startDate);
    while (d.getDay() !== 0) {
      d.setDate(d.getDate() + 1);
    }

    while (d <= endDate) {
      sundays.push(new Date(d));
      d.setDate(d.getDate() + 7);
    }

    const availableChurches = ["UJ", "LJ", "K", "I"];
    const churchesToCheck = activeChurch === "CM" ? availableChurches : [activeChurch];

    sundays.forEach((sunday: any) => {
      const y = sunday.getFullYear();
      const m = String(sunday.getMonth() + 1).padStart(2, '0');
      const dStr = String(sunday.getDate()).padStart(2, '0');
      const dateStr = `${y}-${m}-${dStr}`;

      const displayDate = sunday.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "short", day: "numeric" });

      let hasAnyRecord = false;
      let dayReport = `*${displayDate}*\n`;

      churchesToCheck.forEach((church: any) => {
        const rec = data.attendance.find((r: any) => r.date === dateStr && r.churchId === church);
        const churchName = CHURCH_NAMES[church] || church;
        if (rec) {
          dayReport += `${churchName}: ✅ Record exists (${rec.presentMemberIds.length} present)\n`;
          hasAnyRecord = true;
        } else {
          dayReport += `${churchName}: ❌ No Record\n`;
        }
      });

      if (hasAnyRecord || churchesToCheck.length === 1) {
        result += dayReport + `\n`;
      } else {
        result += `*${displayDate}*\n❌ No CM Records\n\n`;
      }
    });

    setAnnualContent(result.trim());
  }, [year, data.attendance, activeChurch, CHURCH_NAMES]);

  const handleCopyAnnual = () => {
    navigator.clipboard.writeText(annualContent);
    setCopiedAnnual(true);
    setTimeout(() => setCopiedAnnual(false), 2000);
  };

  return (
    <div className="flex flex-col gap-4 animate-in fade-in slide-in-from-bottom-2">
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm flex flex-col h-[500px]">
        <div className="bg-slate-50 border-b border-slate-200 px-4 py-3 flex items-center justify-between">
          <h3 className="font-bold text-slate-700 text-sm">{year} Annual Record Tracking</h3>
        </div>
        <div className="flex-1 p-4 bg-slate-50/50 overflow-y-auto">
          <pre className="whitespace-pre-wrap text-sm text-slate-700 font-mono">
            {annualContent}
          </pre>
        </div>

        <div className="p-4 bg-white border-t border-slate-100 flex gap-3">
          <button
            onClick={handleCopyAnnual}
            className="flex-1 py-3 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700 transition-colors flex items-center justify-center gap-2"
          >
            {copiedAnnual ? <CheckCircle size={18} /> : <Copy size={18} />}
            {copiedAnnual ? "Copied" : "Summary"}
          </button>
          <button
            onClick={handleCopyDetailedAnnual}
            className="flex-1 py-3 bg-emerald-600 text-white rounded-xl font-bold hover:bg-emerald-700 transition-colors flex items-center justify-center gap-2"
          >
            {copiedDetailedAnnual ? <CheckCircle size={18} /> : <FileText size={18} />}
            {copiedDetailedAnnual ? "Copied Detailed" : "Detailed Export"}
          </button>
        </div>

      </div>
    </div>
  );
}

export default React.memo(ReportExport);
