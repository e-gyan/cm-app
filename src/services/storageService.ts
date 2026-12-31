import { db, auth, deleteMemberPhoto } from "./firebase";
import {
  doc,
  getDoc,
  setDoc,
  onSnapshot,
} from "firebase/firestore";
import {
  AppData,
  ArchivedMemberSnapshot,
  Member,
  AttendanceRecord,
  Transaction,
  Notification,
  OutreachSession,
  PrayerSlot,
  AppSettings,
  MemberStatus,
  MemberType,
  VacationPeriod,
  StatusAutomationConfig,
  isFnfCombined,
} from "../types";
import { DEFAULT_SETTINGS } from "../constants";
import { verifyPasscode as verifyHash, hashPasscode as createHash } from "./securityService";
import { isSundayAttendance, isCellAttendance } from "../lib/dateUtils";
import { isDemoMode, createDemoDataset } from "./demoData";
import {
  getEligibleShepherdsForChurch,
  areMembersInSameHousehold,
  isStaffOrTeacher,
  isFnfOrVisitor,
  setHookedTeacherId,
} from "../lib/teacherDivision";
import { emitCoherence } from "./coherenceEngine";
import {
  loadPartitionedCloudData,
  writeDirtyShards,
  migrateFullDataToShards,
  subscribeToShardManifest,
  getCloudStorageMode,
  computeStorageArchitectureHealth,
} from "./firestoreShards";
export { computeStorageArchitectureHealth, getCloudStorageMode } from "./firestoreShards";

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: any;
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
}

const getAppDataRef = () => doc(db, "appData", "main");

// Local in-memory cache and subscriber registry for high performance
let memoryCache: AppData | null = null;
let inFlightLoadPromise: Promise<AppData> | null = null;
const activeSubscribers = new Set<(data: AppData) => void>();

const CACHE_STORAGE_KEY = "cmd_app_cache_v2";

const isThesaurusHQ = (name?: string): boolean => {
  if (!name) return false;
  return /^thesaurus\s*hq$/i.test(name.trim());
};

/**
 * Automatically promotes any First Timer (MemberType.VISITOR) to FNF (MemberType.FNF)
 * once they have been recorded present in 2 or more attendance sessions.
 */
export const autoPromoteSecondTimeVisitors = (
  members: Member[],
  attendance: AttendanceRecord[]
): { members: Member[]; promotedCount: number; promotedNames: string[] } => {
  const attendedDatesByMember = new Map<string, Set<string>>();
  (attendance || []).forEach((rec) => {
    const dateKey = rec.date || rec.id;
    (rec.presentMemberIds || []).forEach((id) => {
      if (!id) return;
      if (!attendedDatesByMember.has(id)) {
        attendedDatesByMember.set(id, new Set());
      }
      attendedDatesByMember.get(id)!.add(dateKey);
    });
  });

  let promotedCount = 0;
  const promotedNames: string[] = [];

  const updated = (members || []).map((m) => {
    const isVisitor =
      m.type === MemberType.VISITOR || (m.type as string) === "Visitor";
    if (!isVisitor) return m;

    const attendedCount = attendedDatesByMember.get(m.id)?.size || 0;
    if (attendedCount >= 2) {
      promotedCount++;
      promotedNames.push(m.name);
      return {
        ...m,
        type: MemberType.FNF,
        previousType: m.previousType || MemberType.VISITOR,
      };
    }
    return m;
  });

  return { members: updated, promotedCount, promotedNames };
};

/**
 * Ensures all active/inconsistent/not-active children whose role is Member (MemberType.MEMBER)
 * are continuously included in shepherd allocations — either keeping their existing valid shepherd,
 * inheriting their household sibling's shepherd, or automatically balancing onto the least-loaded
 * eligible shepherd in their church.
 */
export const ensureContinuousMemberAllocations = (
  members: Member[]
): { members: Member[]; allocatedCount: number } => {
  let allocatedCount = 0;
  const churches = ["UJ", "LJ", "K", "I", "N"];
  const workingMembers = [...(members || [])];

  for (const church of churches) {
    const eligibleShepherds = getEligibleShepherdsForChurch(church, workingMembers);
    if (eligibleShepherds.length === 0) continue;

    const shepherdIds = new Set(eligibleShepherds.map((s) => s.id));
    const loadMap = new Map<string, number>();
    eligibleShepherds.forEach((s) => loadMap.set(s.id, 0));

    // Count existing valid allocations in this church
    workingMembers.forEach((m) => {
      if (
        m.assignedChurch === church &&
        m.status !== MemberStatus.ARCHIVED &&
        m.status !== MemberStatus.TRANSFERRED &&
        !isStaffOrTeacher(m) &&
        !isFnfOrVisitor(m) &&
        m.assignedTeacherId &&
        shepherdIds.has(m.assignedTeacherId)
      ) {
        loadMap.set(m.assignedTeacherId, (loadMap.get(m.assignedTeacherId) || 0) + 1);
      }
    });

    // Allocate any Member child who has no valid shepherd
    for (let i = 0; i < workingMembers.length; i++) {
      const m = workingMembers[i];
      if (
        m.assignedChurch !== church ||
        m.status === MemberStatus.ARCHIVED ||
        m.status === MemberStatus.TRANSFERRED ||
        isStaffOrTeacher(m) ||
        isFnfOrVisitor(m) ||
        (m.type !== MemberType.MEMBER && (m.type as string) !== "Member")
      ) {
        continue;
      }

      if (m.assignedTeacherId && shepherdIds.has(m.assignedTeacherId)) {
        continue;
      }

      // Check if a household sibling in the same church already has a valid shepherd
      const householdMatch = workingMembers.find(
        (other) =>
          other.id !== m.id &&
          other.assignedChurch === church &&
          other.assignedTeacherId &&
          shepherdIds.has(other.assignedTeacherId) &&
          areMembersInSameHousehold(m, other)
      );

      let chosenShepherdId: string;
      if (householdMatch && householdMatch.assignedTeacherId) {
        chosenShepherdId = householdMatch.assignedTeacherId;
      } else {
        // Pick eligible shepherd with lowest load
        const sorted = [...eligibleShepherds].sort(
          (a, b) =>
            (loadMap.get(a.id) || 0) - (loadMap.get(b.id) || 0) ||
            a.name.localeCompare(b.name)
        );
        chosenShepherdId = sorted[0].id;
      }

      loadMap.set(chosenShepherdId, (loadMap.get(chosenShepherdId) || 0) + 1);
      const updatedChild = { ...m, assignedTeacherId: chosenShepherdId };
      setHookedTeacherId(updatedChild, chosenShepherdId);
      workingMembers[i] = updatedChild;
      allocatedCount++;
    }
  }

  return { members: workingMembers, allocatedCount };
};

export interface ChildYearlyAttendanceSummary {
  year: number;
  firstRecordDate: string | null;
  records: AttendanceRecord[];
  allRecordsSinceFirst: AttendanceRecord[];
  attendedSessions: number;
  effectiveTotalSessions: number;
  rawTotalSessions: number;
  excusedSessions: number;
  sundayAttended: number;
  effectiveTotalSundays: number;
  rawTotalSundays: number;
  excusedSundays: number;
  hasVacationConfigured: boolean;
  hasExcusedBreak: boolean;
  vacationStartDate?: string;
  vacationEndDate?: string;
  attendanceRate: number;
  churchYearTotalSessions: number;
}

/**
 * Robust backend computation of a child's yearly attendance strictly from their first attendance record of the year,
 * accounting for excused/vacation breaks (pausing excused absences while reporting both active
 * and raw totals as well as whether an excused break occurred).
 */
export const DEFAULT_STATUS_AUTOMATION_CONFIG: StatusAutomationConfig = {
  enabled: true,
  firstTimerInitialStatus: "Not Active",
  firstTimerToFnfCount: 2,
  firstTimerMissedInconsistent: 5,
  fnfActiveCount: 5,
  fnfToMemberCount: 10,
  memberMissedInconsistent: 8,
  memberMissedNotActive: 15,
};

export const getEffectiveStatusAutomationConfig = (
  settings?: AppSettings,
): StatusAutomationConfig => ({
  ...DEFAULT_STATUS_AUTOMATION_CONFIG,
  ...(settings?.statusAutomation || {}),
});

/**
 * Returns all normalized vacation periods for a member, seamlessly merging
 * multi-period `vacationPeriods` with legacy `vacationStartDate`/`vacationEndDate`.
 */
export const getMemberVacationPeriods = (member: Member): VacationPeriod[] => {
  const periods: VacationPeriod[] = Array.isArray(member.vacationPeriods)
    ? member.vacationPeriods.filter((p) => p && p.startDate && p.endDate)
    : [];

  if (member.vacationStartDate && member.vacationEndDate) {
    const alreadyPresent = periods.some(
      (p) => p.startDate === member.vacationStartDate && p.endDate === member.vacationEndDate,
    );
    if (!alreadyPresent) {
      periods.push({
        id: `legacy-${member.vacationStartDate}-${member.vacationEndDate}`,
        startDate: member.vacationStartDate,
        endDate: member.vacationEndDate,
      });
    }
  }

  return periods.sort((a, b) => b.startDate.localeCompare(a.startDate));
};

export const isDateInMemberVacation = (member: Member, dateStr: string): boolean => {
  if (!dateStr) return false;
  const periods = getMemberVacationPeriods(member);
  return periods.some((p) => dateStr >= p.startDate && dateStr <= p.endDate);
};

const listCalendarSundaysBetween = (startStr: string, endStr: string): string[] => {
  if (!startStr || !endStr || startStr > endStr) return [];
  const [sy, sm, sd] = startStr.split("-").map(Number);
  const [ey, em, ed] = endStr.split("-").map(Number);
  const start = new Date(sy, (sm || 1) - 1, sd || 1);
  const end = new Date(ey, (em || 1) - 1, ed || 1);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return [];

  const cur = new Date(start);
  const dayOffset = cur.getDay() === 0 ? 0 : 7 - cur.getDay();
  cur.setDate(cur.getDate() + dayOffset);

  const sundays: string[] = [];
  while (cur <= end) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, "0");
    const d = String(cur.getDate()).padStart(2, "0");
    sundays.push(`${y}-${m}-${d}`);
    cur.setDate(cur.getDate() + 7);
  }
  return sundays;
};

/**
 * Evaluates automated role & status progression rules for all active children:
 * - First Timer: starts Not Active -> 2nd attendance moves to FNF (Active); 5 missed Sundays -> Inconsistent.
 * - FNF: 5 Sunday attendances -> Active; 10 attendances -> Member (Active); follows Member missed-Sunday rules.
 * - Member: 8 missed Sundays -> Inconsistent; 15 missed Sundays -> Not Active (excluding vacation periods).
 */
export const evaluateChildStatusAutomation = (
  members: Member[],
  attendance: AttendanceRecord[],
  settings?: AppSettings,
): { members: Member[]; changedCount: number } => {
  const cfg = getEffectiveStatusAutomationConfig(settings);
  if (!cfg.enabled) return { members, changedCount: 0 };

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  // Pre-index attended dates per member across all records
  const attendedDatesByMember = new Map<string, Set<string>>();
  const attendedSundayDatesByMember = new Map<string, Set<string>>();
  (attendance || []).forEach((rec) => {
    if (!rec.date || !Array.isArray(rec.presentMemberIds)) return;
    const isSun = isSundayAttendance(rec);
    rec.presentMemberIds.forEach((id) => {
      if (!attendedDatesByMember.has(id)) attendedDatesByMember.set(id, new Set());
      attendedDatesByMember.get(id)!.add(rec.date);
      if (isSun) {
        if (!attendedSundayDatesByMember.has(id)) attendedSundayDatesByMember.set(id, new Set());
        attendedSundayDatesByMember.get(id)!.add(rec.date);
      }
    });
  });

  let changedCount = 0;

  const updatedMembers = members.map((m) => {
    if (isStaffOrTeacher(m)) return m;
    if (m.status === MemberStatus.ARCHIVED || m.status === MemberStatus.TRANSFERRED) return m;

    const attendedAll = Array.from(attendedDatesByMember.get(m.id) || []).sort();
    const attendedSundays = Array.from(attendedSundayDatesByMember.get(m.id) || []).sort();
    const totalAttendedCount = attendedAll.length;
    const totalSundayCount = attendedSundays.length;
    const lastAttendedDate = attendedAll.length > 0 ? attendedAll[attendedAll.length - 1] : null;
    const isCurrentlyOnVacation = isDateInMemberVacation(m, todayStr);

    // Count unexcused missed Sundays strictly after lastAttendedDate (or joinedDate) up to today
    let unexcusedMissedSundays = 0;
    const anchorDate = lastAttendedDate || (m.joinedDate ? m.joinedDate.split("T")[0] : "");
    if (anchorDate && anchorDate < todayStr) {
      const [ay, am, ad] = anchorDate.split("-").map(Number);
      const nextDay = new Date(ay, (am || 1) - 1, (ad || 1) + 1);
      const nextDayStr = `${nextDay.getFullYear()}-${String(nextDay.getMonth() + 1).padStart(2, "0")}-${String(nextDay.getDate()).padStart(2, "0")}`;
      const sundaysSince = listCalendarSundaysBetween(nextDayStr, todayStr);
      unexcusedMissedSundays = sundaysSince.filter((sunStr) => !isDateInMemberVacation(m, sunStr)).length;
    }

    let nextType = m.type;
    let nextStatus = m.status;
    let nextActivation = m.lastActivationDate;

    // 1. First Timer progression
    const isVisitor = m.type === MemberType.VISITOR || (m.type as string) === "Visitor";
    if (isVisitor) {
      if (totalAttendedCount >= cfg.firstTimerToFnfCount) {
        nextType = MemberType.FNF;
        nextStatus = MemberStatus.ACTIVE;
      } else if (totalAttendedCount >= 1) {
        if (!isCurrentlyOnVacation && unexcusedMissedSundays >= cfg.firstTimerMissedInconsistent) {
          nextStatus = MemberStatus.INCONSISTENT;
        }
      } else if (cfg.firstTimerInitialStatus === "Not Active") {
        nextStatus = MemberStatus.NOT_ACTIVE;
      }
    }

    // 2. FNF progression (including newly promoted from First Timer if threshold met)
    const isFnf = nextType === MemberType.FNF || (nextType as string) === "FNF";
    if (isFnf) {
      if (totalAttendedCount >= cfg.fnfToMemberCount) {
        nextType = MemberType.MEMBER;
        nextStatus = MemberStatus.ACTIVE;
        nextActivation = new Date().toISOString();
      } else if (!isCurrentlyOnVacation) {
        if (unexcusedMissedSundays >= cfg.memberMissedNotActive) {
          nextStatus = MemberStatus.NOT_ACTIVE;
        } else if (unexcusedMissedSundays >= cfg.memberMissedInconsistent) {
          nextStatus = MemberStatus.INCONSISTENT;
        } else if (totalSundayCount >= cfg.fnfActiveCount) {
          nextStatus = MemberStatus.ACTIVE;
        }
      }
    }

    // 3. Member progression
    const isRegularMember = nextType === MemberType.MEMBER || (nextType as string) === "Member";
    if (isRegularMember && !isCurrentlyOnVacation) {
      if (unexcusedMissedSundays >= cfg.memberMissedNotActive) {
        nextStatus = MemberStatus.NOT_ACTIVE;
      } else if (unexcusedMissedSundays >= cfg.memberMissedInconsistent) {
        nextStatus = MemberStatus.INCONSISTENT;
      } else if (totalAttendedCount > 0 && unexcusedMissedSundays === 0 && nextStatus !== MemberStatus.ACTIVE) {
        nextStatus = MemberStatus.ACTIVE;
        nextActivation = new Date().toISOString();
      }
    }

    if (nextType !== m.type || nextStatus !== m.status) {
      changedCount++;
      return {
        ...m,
        previousType: nextType !== m.type ? m.type : m.previousType,
        type: nextType,
        status: nextStatus,
        lastActivationDate: nextActivation,
      };
    }
    return m;
  });

  return { members: updatedMembers, changedCount };
};

export const applyStatusAutomationRulesNow = async (): Promise<{ changedCount: number }> => {
  const current = memoryCache || (await loadData());
  const { members, changedCount } = evaluateChildStatusAutomation(
    current.members,
    current.attendance,
    current.settings,
  );
  if (changedCount > 0) {
    memoryCache = { ...current, members };
    saveLocalCache(memoryCache);
    notifySubscribers(memoryCache);
    pendingUpdates = { ...pendingUpdates, members };
    await flushPendingWrites();
  }
  return { changedCount };
};

export const computeChildYearlyAttendance = (
  member: Member,
  attendance: AttendanceRecord[],
  settings?: AppSettings,
  year: number = new Date().getFullYear()
): ChildYearlyAttendanceSummary => {
  const yearStartStr = `${year}-01-01`;
  const yearEndStr = `${year}-12-31`;

  const isIncludedSession = (r: AttendanceRecord) => {
    const mode = settings?.attendanceCountMode || "SUNDAY_ONLY";
    if (mode === "ALL_DAYS") return true;
    if (mode === "SUNDAY_AND_WEDNESDAY") return isSundayAttendance(r) || isCellAttendance(r);
    return isSundayAttendance(r);
  };

  const getMemberChurchOnDate = (dateStr: string): string | undefined => {
    if (member.promotionHistory && member.promotionHistory.length > 0) {
      const sortedPromos = [...member.promotionHistory].sort((a, b) =>
        b.date.localeCompare(a.date)
      );
      const activePromo = sortedPromos.find((p) => dateStr >= p.date);
      if (activePromo) return activePromo.toChurch;
      return sortedPromos[sortedPromos.length - 1].fromChurch || member.assignedChurch;
    }
    return member.assignedChurch;
  };

  // All included sessions in the target year for this child's church (or where the child was marked present)
  const yearMatching = (attendance || []).filter((r) => {
    if (!r.date || r.date < yearStartStr || r.date > yearEndStr) return false;
    if (!isIncludedSession(r)) return false;
    const isPresent = (r.presentMemberIds || []).includes(member.id);
    if (isPresent) return true;
    const expectedChurch = getMemberChurchOnDate(r.date);
    if (r.churchId !== expectedChurch) return false;
    if (
      member.branchId &&
      r.branchId &&
      r.branchId !== "ALL" &&
      r.branchId.trim().toLowerCase() !== member.branchId.trim().toLowerCase()
    ) {
      return false;
    }
    return true;
  });

  // Deduplicate by date (always preferring the record where the child was marked present)
  const byDate = new Map<string, AttendanceRecord>();
  for (const r of yearMatching) {
    const existing = byDate.get(r.date);
    if (!existing) {
      byDate.set(r.date, r);
    } else if (
      (r.presentMemberIds || []).includes(member.id) &&
      !(existing.presentMemberIds || []).includes(member.id)
    ) {
      byDate.set(r.date, r);
    }
  }

  const allYearChurchRecords = Array.from(byDate.values()).sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  // Find all sessions in the year where this child was actually marked present
  const attendedInYear = allYearChurchRecords.filter((r) =>
    (r.presentMemberIds || []).includes(member.id)
  );

  const vacationPeriods = getMemberVacationPeriods(member);
  const hasVacationConfigured = vacationPeriods.length > 0;

  // If the child has not yet been recorded present in any session this year,
  // they have no first attendance record for the year yet.
  if (attendedInYear.length === 0) {
    return {
      year,
      firstRecordDate: null,
      records: [],
      allRecordsSinceFirst: [],
      attendedSessions: 0,
      effectiveTotalSessions: 0,
      rawTotalSessions: 0,
      excusedSessions: 0,
      sundayAttended: 0,
      effectiveTotalSundays: 0,
      rawTotalSundays: 0,
      excusedSundays: 0,
      hasVacationConfigured,
      hasExcusedBreak: false,
      vacationStartDate: member.vacationStartDate,
      vacationEndDate: member.vacationEndDate,
      attendanceRate: 0,
      churchYearTotalSessions: allYearChurchRecords.length,
    };
  }

  // Anchor strictly at the child's first attendance record of the year
  const firstRecordDateStr = attendedInYear[0].date;
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const rangeEndStr = year === now.getFullYear() ? (todayStr < yearEndStr ? todayStr : yearEndStr) : yearEndStr;

  // Build complete timeline of EVERY calendar Sunday from firstRecordDateStr through rangeEndStr
  // so months with 4 or 5 Sundays always show exact Present/Absent/Vacation counts (e.g. 0/5)
  const timelineByDate = new Map<string, AttendanceRecord>();
  allYearChurchRecords
    .filter((r) => r.date >= firstRecordDateStr && r.date <= rangeEndStr)
    .forEach((r) => timelineByDate.set(r.date, r));

  const allCalendarSundays = listCalendarSundaysBetween(firstRecordDateStr, rangeEndStr);
  allCalendarSundays.forEach((sunStr) => {
    if (!timelineByDate.has(sunStr)) {
      timelineByDate.set(sunStr, {
        id: `calendar_${sunStr}_${getMemberChurchOnDate(sunStr) || member.assignedChurch || "CM"}`,
        date: sunStr,
        churchId: getMemberChurchOnDate(sunStr) || member.assignedChurch || "CM",
        branchId: member.branchId,
        presentMemberIds: [],
        attendanceType: "SUNDAY",
      });
    }
  });

  const allRecordsSinceFirst = Array.from(timelineByDate.values()).sort((a, b) =>
    a.date.localeCompare(b.date),
  );

  const isExcusedSession = (r: AttendanceRecord): boolean => {
    if (!hasVacationConfigured) return false;
    if ((r.presentMemberIds || []).includes(member.id)) return false;
    return isDateInMemberVacation(member, r.date);
  };

  const excusedRecords = allRecordsSinceFirst.filter(isExcusedSession);
  const activeRecords = allRecordsSinceFirst.filter((r) => !isExcusedSession(r));

  const rawTotalSessions = allRecordsSinceFirst.length;
  const excusedSessions = excusedRecords.length;
  const effectiveTotalSessions = activeRecords.length;
  const attendedSessions = activeRecords.filter((r) =>
    (r.presentMemberIds || []).includes(member.id)
  ).length;

  const allSundayRecords = allRecordsSinceFirst.filter((r) =>
    isSundayAttendance(r)
  );
  const rawTotalSundays = allSundayRecords.length;
  const excusedSundays = allSundayRecords.filter(isExcusedSession).length;
  const effectiveTotalSundays = rawTotalSundays - excusedSundays;
  const sundayAttended = allSundayRecords.filter((r) =>
    (r.presentMemberIds || []).includes(member.id)
  ).length;

  const attendanceRate =
    effectiveTotalSessions > 0
      ? Math.round((attendedSessions / effectiveTotalSessions) * 100)
      : 100;

  return {
    year,
    firstRecordDate: firstRecordDateStr,
    records: activeRecords,
    allRecordsSinceFirst,
    attendedSessions,
    effectiveTotalSessions,
    rawTotalSessions,
    excusedSessions,
    sundayAttended,
    effectiveTotalSundays,
    rawTotalSundays,
    excusedSundays,
    hasVacationConfigured,
    hasExcusedBreak: excusedSessions > 0,
    vacationStartDate: member.vacationStartDate,
    vacationEndDate: member.vacationEndDate,
    attendanceRate,
    churchYearTotalSessions: allYearChurchRecords.length,
  };
};

const parseAppDataDoc = (docData: any): AppData => {
  const data: AppData = {
    members: Array.isArray(docData?.members) ? docData.members : [],
    attendance: Array.isArray(docData?.attendance) ? docData.attendance : [],
    transactions: Array.isArray(docData?.transactions) ? docData.transactions : [],
    notifications: Array.isArray(docData?.notifications) ? docData.notifications : [],
    outreachSessions: Array.isArray(docData?.outreachSessions) ? docData.outreachSessions : [],
    prayerSchedule: Array.isArray(docData?.prayerSchedule) ? docData.prayerSchedule : [],
    settings: {
      ...DEFAULT_SETTINGS,
      ...(docData?.settings || {}),
      permissions: {
        ...DEFAULT_SETTINGS.permissions,
        ...(docData?.settings?.permissions || {}),
      },
    },
    targets: docData?.targets || { UJ: 0, I: 0, K: 0, LJ: 0 },
  };

  // Filter out any mock/demo records if they still exist
  data.members = data.members.filter(
    (m) => !m.name.includes("Demo") && (m.type as any) !== "DEMO"
  );
  data.attendance = data.attendance.filter((a) => !(a as any).isMock);

  // Legacy Thesaurus HQ migration disabled so admins can freely rename any branch to any name
  const hasThesaurusMigrations = false;

  let hasVisitorMigrations = false;

  data.members = data.members.map((m) => {
    let changed = false;
    let bId = m.branchId;
    let ch = m.assignedChurch;
    let mType = m.type;
    // Automatically merge legacy "Visitor" records into FNF only when FNF & First Timers combining is enabled
    if (isFnfCombined(data.settings) && ((mType as string) === "Visitor" || (mType as any) === MemberType.VISITOR)) {
      if (!m.previousType) {
        m.previousType = MemberType.VISITOR;
      }
      mType = MemberType.FNF;
      changed = true;
      hasVisitorMigrations = true;
    }

    if (changed) {
      return { ...m, branchId: bId, assignedChurch: ch, type: mType };
    }
    return m;
  });

  let hasPrayerDurationMigrations = false;
  data.prayerSchedule = (data.prayerSchedule || []).map((p) => {
    let updated = p;
    if (updated.isCompleted && (!updated.durationMins || updated.durationMins <= 0)) {
      hasPrayerDurationMigrations = true;
      updated = { ...updated, durationMins: 30 };
    }
    return updated;
  });

  // Automatic promotion of First Timers (Visitors) with 2+ attendances to FNF
  const promoRes = autoPromoteSecondTimeVisitors(data.members, data.attendance);
  if (promoRes.promotedCount > 0) {
    data.members = promoRes.members;
    hasVisitorMigrations = true;
  }

  // Ensure all Member children are continuously included in shepherd allocations
  const allocRes = ensureContinuousMemberAllocations(data.members);
  if (allocRes.allocatedCount > 0) {
    data.members = allocRes.members;
    hasVisitorMigrations = true;
  }

  // If any records were migrated from Thesaurus HQ, Visitor to FNF, or prayer durations sanitized, queue persistence so cloud data is updated permanently
  if (hasThesaurusMigrations || hasVisitorMigrations || hasPrayerDurationMigrations) {
    setTimeout(() => {
      updateMainDoc({
        settings: data.settings,
        members: JSON.parse(JSON.stringify(data.members)),
        attendance: JSON.parse(JSON.stringify(data.attendance)),
        transactions: data.transactions,
        outreachSessions: JSON.parse(JSON.stringify(data.outreachSessions || [])),
        prayerSchedule: JSON.parse(JSON.stringify(data.prayerSchedule || [])),
        notifications: data.notifications,
      }).catch(console.error);
    }, 150);

    try {
      const active = sessionStorage.getItem("activeBranchId");
      if (isThesaurusHQ(active)) {
        sessionStorage.setItem("activeBranchId", "Thesaurus");
      }
      const savedUserRaw = sessionStorage.getItem("currentUser") || localStorage.getItem("cmd_current_user");
      if (savedUserRaw) {
        const u = JSON.parse(savedUserRaw);
        if (isThesaurusHQ(u.branchId)) {
          u.branchId = "Thesaurus";
          sessionStorage.setItem("currentUser", JSON.stringify(u));
          localStorage.setItem("cmd_current_user", JSON.stringify(u));
        }
      }
    } catch {}
  }

  return data;
};

// Read local cache from localStorage for instant 0ms app boot
export const loadLocalCache = (): AppData | null => {
  try {
    const raw = localStorage.getItem(CACHE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.members)) {
        return parseAppDataDoc(parsed);
      }
    }
  } catch (e) {
    // localStorage might be unavailable or empty
  }
  return null;
};

// Returns synchronous cache immediately in 0ms so components render without waiting
export const getInstantData = (): AppData => {
  if (isDemoMode()) {
    if (!memoryCache) {
      memoryCache = createDemoDataset();
    }
    return memoryCache;
  }
  if (memoryCache) return memoryCache;
  const local = loadLocalCache();
  if (local) {
    memoryCache = local;
    return local;
  }
  return parseAppDataDoc({});
};

export const resetDemoData = (): AppData => {
  const fresh = createDemoDataset();
  memoryCache = fresh;
  notifySubscribers(fresh);
  return fresh;
};

/**
 * Purges all locally cached PII from memory, localStorage, and sessionStorage.
 * Called automatically on logout and inactivity auto-lock to protect shared devices.
 */
export const clearAllCachedPii = (): void => {
  memoryCache = null;
  pendingUpdates = {};
  if (writeTimeout) {
    clearTimeout(writeTimeout);
    writeTimeout = null;
  }
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(CACHE_STORAGE_KEY);
    localStorage.removeItem(OFFLINE_QUEUE_KEY);
    localStorage.removeItem("cmd_current_user");
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith("cm_hooked_teacher_") || k.startsWith("cm_alert_"))) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
    sessionStorage.clear();
  } catch {
    // ignore storage errors
  }
};

const saveLocalCache = (data: AppData) => {
  if (isDemoMode()) return;
  try {
    localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(data));
  } catch (e) {
    // ignore quota exceeded errors
  }
};

const notifySubscribers = (data: AppData, source: "local" | "remote" = "local") => {
  activeSubscribers.forEach((cb) => {
    try {
      cb(data);
    } catch (e) {
      console.error("Subscriber callback error:", e);
    }
  });
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("dataUpdated", { detail: { source } }));
  }
  emitCoherence("ALL", "data_updated", data);
};

export type CloudSyncState = "IDLE" | "SAVING" | "SYNCED" | "OFFLINE_QUEUED" | "ERROR";

export interface CloudSyncStatusInfo {
  state: CloudSyncState;
  lastSyncedAt?: number;
  errorMessage?: string;
}

const syncStatusListeners = new Set<(info: CloudSyncStatusInfo) => void>();
let currentSyncStatusInfo: CloudSyncStatusInfo = { state: "IDLE" };

export const getLastSyncStatus = (): CloudSyncStatusInfo => currentSyncStatusInfo;

const emitSyncStatus = (info: CloudSyncStatusInfo) => {
  currentSyncStatusInfo = info;
  syncStatusListeners.forEach((cb) => {
    try {
      cb(info);
    } catch {}
  });
};

export const subscribeSyncStatus = (cb: (info: CloudSyncStatusInfo) => void): (() => void) => {
  syncStatusListeners.add(cb);
  cb(currentSyncStatusInfo);
  return () => {
    syncStatusListeners.delete(cb);
  };
};

const getProtectedLocalOverlay = (): Partial<AppData> => {
  return {
    ...getOfflineQueue(),
    ...inFlightUpdates,
    ...pendingUpdates,
  };
};

const hasLocalUnsyncedWrites = (): boolean => {
  return (
    Object.keys(pendingUpdates).length > 0 ||
    Object.keys(inFlightUpdates).length > 0 ||
    Object.keys(getOfflineQueue()).length > 0
  );
};

const fetchFromCloud = async (): Promise<AppData> => {
  try {
    // Phase 2: Try Partitioned Shards (v2) first for fast, unlimited-scale reads
    const shardResult = await loadPartitionedCloudData();
    if (shardResult.status === "LOADED") {
      const overlay = getProtectedLocalOverlay();
      const mergedRaw =
        Object.keys(overlay).length > 0
          ? { ...shardResult.data, ...overlay }
          : shardResult.data;
      const data = parseAppDataDoc(mergedRaw);
      memoryCache = data;
      saveLocalCache(data);
      notifySubscribers(data, "remote");
      if (hasLocalUnsyncedWrites()) {
        flushPendingWrites().catch(console.warn);
      } else {
        emitSyncStatus({ state: "SYNCED", lastSyncedAt: Date.now() });
      }
      return data;
    }

    // If a transient network error occurred reading shards, DO NOT regress to stale appData/main
    if (shardResult.status === "ERROR") {
      if (memoryCache) return memoryCache;
      const local = loadLocalCache();
      if (local) {
        memoryCache = local;
        return local;
      }
    }

    // Fallback or first-time load from legacy single doc `appData/main`
    const docSnap = await getDoc(getAppDataRef());
    if (docSnap.exists()) {
      const overlay = getProtectedLocalOverlay();
      const mergedRaw =
        Object.keys(overlay).length > 0
          ? { ...docSnap.data(), ...overlay }
          : docSnap.data();
      const data = parseAppDataDoc(mergedRaw);
      memoryCache = data;
      saveLocalCache(data);
      notifySubscribers(data, "remote");
      if (hasLocalUnsyncedWrites()) {
        flushPendingWrites().catch(console.warn);
      } else {
        emitSyncStatus({ state: "SYNCED", lastSyncedAt: Date.now() });
      }
      // Seamless background migration to Partitioned Shards (keeps appData/main intact as backup)
      if (shardResult.status === "NOT_MIGRATED" && getCloudStorageMode() === "LEGACY_SINGLE_DOC") {
        migrateFullDataToShards(data).catch(() => {});
      }
      return data;
    } else {
      const emptyData = parseAppDataDoc({});
      memoryCache = emptyData;
      return emptyData;
    }
  } catch (error) {
    console.warn("Could not fetch appData from cloud, falling back to cache:", error);
    if (memoryCache) return memoryCache;
    const local = loadLocalCache();
    if (local) {
      memoryCache = local;
      return local;
    }
    return parseAppDataDoc({});
  }
};

export const loadData = async (forceCloudRefresh: boolean = false): Promise<AppData> => {
  if (isDemoMode()) {
    return getInstantData();
  }
  // If memory cache exists and no forced cloud refresh, return immediately
  if (memoryCache && !forceCloudRefresh) {
    return memoryCache;
  }

  // If offline, return local cache immediately without waiting for network timeout
  if (typeof window !== "undefined" && navigator.onLine === false) {
    if (memoryCache) return memoryCache;
    const local = loadLocalCache();
    if (local) {
      memoryCache = local;
      return local;
    }
  }

  // If memory cache is null, populate from localStorage first for instant initial render
  if (!memoryCache) {
    const local = loadLocalCache();
    if (local) {
      memoryCache = local;
      // In background, refresh from cloud without blocking caller
      fetchFromCloud().catch(console.warn);
      return memoryCache;
    }
  }

  // If a cloud fetch is already in flight, reuse the promise
  if (inFlightLoadPromise) {
    return inFlightLoadPromise;
  }

  inFlightLoadPromise = fetchFromCloud();
  try {
    const res = await inFlightLoadPromise;
    return res;
  } finally {
    inFlightLoadPromise = null;
  }
};

export const subscribeToData = (callback: (data: AppData) => void) => {
  activeSubscribers.add(callback);

  if (isDemoMode()) {
    callback(getInstantData());
    return () => {
      activeSubscribers.delete(callback);
    };
  }

  // If memory cache exists, deliver it immediately
  if (memoryCache) {
    callback(memoryCache);
  } else {
    loadData().then(callback).catch(console.error);
  }

  // Phase 2: Realtime Delta Listener on `appShards/manifest` (fetches ONLY changed shards)
  const unsubShards = subscribeToShardManifest(
    () => memoryCache,
    (delta) => {
      const base = memoryCache || loadLocalCache() || parseAppDataDoc({});
      const overlay = getProtectedLocalOverlay();
      const mergedRaw = {
        ...base,
        ...delta,
        ...(Object.keys(overlay).length > 0 ? overlay : {}),
      };
      const freshData = parseAppDataDoc(mergedRaw);
      memoryCache = freshData;
      saveLocalCache(freshData);
      notifySubscribers(freshData, "remote");
    },
  );

  // Legacy Realtime Firestore snapshot listener (active only while in LEGACY mode)
  const unsubLegacy = onSnapshot(
    getAppDataRef(),
    (docSnap) => {
      if (getCloudStorageMode() === "SHARDED_V2") return;
      if (docSnap.exists()) {
        const overlay = getProtectedLocalOverlay();
        const mergedRaw =
          Object.keys(overlay).length > 0
            ? { ...docSnap.data(), ...overlay }
            : docSnap.data();
        const freshData = parseAppDataDoc(mergedRaw);
        memoryCache = freshData;
        saveLocalCache(freshData);
        notifySubscribers(freshData, "remote");
      }
    },
    (error) => {
      console.warn("Firestore onSnapshot error:", error);
    }
  );

  return () => {
    activeSubscribers.delete(callback);
    unsubShards();
    unsubLegacy();
  };
};

// Strictly Serialized, Lock-Protected Firestore Writer with In-Flight Overlay & Auto-Retry
let pendingUpdates: Partial<AppData> = {};
let inFlightUpdates: Partial<AppData> = {};
let writeTimeout: any = null;
let retryTimeout: any = null;
let activeFlushPromise: Promise<void> | null = null;

/**
 * Atomically updates in-memory state + local cache + durable write queue at 0ms,
 * notifies all UI subscribers immediately, and either flushes right away or coalesces.
 */
const commitLocalAndSync = async (
  nextData: AppData,
  updates: Partial<AppData>,
  options: { immediate?: boolean; delayMs?: number } = {},
): Promise<void> => {
  const stampedTs = Date.now();
  const stampedData: AppData = { ...nextData, lastUpdated: stampedTs };
  const stampedUpdates: Partial<AppData> = { ...updates, lastUpdated: stampedTs };

  // 1. Protect write in pendingUpdates + offline queue BEFORE notifying subscribers
  //    so no concurrent onSnapshot or fetchFromCloud can ever clobber it
  pendingUpdates = { ...pendingUpdates, ...stampedUpdates };
  memoryCache = stampedData;
  saveLocalCache(stampedData);

  if (!isDemoMode()) {
    saveOfflineQueue(getProtectedLocalOverlay());
    if (typeof window !== "undefined" && navigator.onLine === false) {
      emitSyncStatus({ state: "OFFLINE_QUEUED" });
    } else {
      emitSyncStatus({ state: "SAVING" });
    }
  }

  // 2. Instant 0ms UI update
  notifySubscribers(stampedData, "local");

  // 3. Flush to Firestore immediately or coalesced
  if (options.immediate) {
    await flushPendingWrites();
  } else {
    if (writeTimeout) {
      clearTimeout(writeTimeout);
    }
    writeTimeout = setTimeout(() => {
      writeTimeout = null;
      flushPendingWrites().catch(console.error);
    }, options.delayMs ?? 80);
  }
};

/**
 * Persists pending updates immediately into memory + durable offline queue and
 * schedules a non-blocking coalesced Firestore flush so component saves are 0ms instant
 * and guaranteed never to race or get overwritten by stale snapshots.
 */
const scheduleInstantSync = (updates: Partial<AppData>, delayMs: number = 100) => {
  const stamped: Partial<AppData> = {
    ...updates,
    lastUpdated: Date.now(),
  };
  pendingUpdates = { ...pendingUpdates, ...stamped };

  if (memoryCache) {
    memoryCache = { ...memoryCache, lastUpdated: stamped.lastUpdated };
    saveLocalCache(memoryCache);
  }

  if (!isDemoMode()) {
    saveOfflineQueue(getProtectedLocalOverlay());
    if (typeof window !== "undefined" && navigator.onLine === false) {
      emitSyncStatus({ state: "OFFLINE_QUEUED" });
    } else {
      emitSyncStatus({ state: "SAVING" });
    }
  }

  if (writeTimeout) {
    clearTimeout(writeTimeout);
  }
  writeTimeout = setTimeout(() => {
    writeTimeout = null;
    flushPendingWrites().catch(console.error);
  }, delayMs);
};

export const flushPendingWrites = async (): Promise<void> => {
  if (isDemoMode()) {
    if (writeTimeout) {
      clearTimeout(writeTimeout);
      writeTimeout = null;
    }
    pendingUpdates = {};
    inFlightUpdates = {};
    return;
  }

  if (writeTimeout) {
    clearTimeout(writeTimeout);
    writeTimeout = null;
  }
  if (retryTimeout) {
    clearTimeout(retryTimeout);
    retryTimeout = null;
  }

  // Strict serialization: if a flush is already running, wait for it and then loop for new edits
  if (activeFlushPromise) {
    await activeFlushPromise;
    if (Object.keys(pendingUpdates).length > 0) {
      return flushPendingWrites();
    }
    return;
  }

  const runFlushLoop = async () => {
    while (true) {
      const offlineQueue = getOfflineQueue();
      const payload: Partial<AppData> = { ...offlineQueue, ...pendingUpdates };
      pendingUpdates = {};

      if (Object.keys(payload).length === 0) {
        break;
      }

      // Hold payload in `inFlightUpdates` so incoming onSnapshot events NEVER clobber it
      inFlightUpdates = payload;
      saveOfflineQueue({ ...inFlightUpdates, ...pendingUpdates });

      if (typeof window !== "undefined" && navigator.onLine === false) {
        pendingUpdates = { ...inFlightUpdates, ...pendingUpdates };
        inFlightUpdates = {};
        emitSyncStatus({ state: "OFFLINE_QUEUED" });
        break;
      }

      emitSyncStatus({ state: "SAVING" });

      try {
        const cleanPayload: Partial<AppData> = JSON.parse(JSON.stringify(payload));
        const fullSnapshot = memoryCache || loadLocalCache();
        const wroteShards = fullSnapshot
          ? await writeDirtyShards(cleanPayload, fullSnapshot)
          : false;
        if (!wroteShards) {
          await setDoc(getAppDataRef(), cleanPayload, { merge: true });
        }

        // Write succeeded! Clear inFlightUpdates and preserve ONLY any newer edits made mid-flight
        inFlightUpdates = {};
        if (Object.keys(pendingUpdates).length === 0) {
          saveOfflineQueue({});
          emitSyncStatus({ state: "SYNCED", lastSyncedAt: Date.now() });
          break;
        } else {
          // Newer edits arrived while this write was in flight — keep them queued and loop!
          saveOfflineQueue(pendingUpdates);
        }
      } catch (error: any) {
        // Restore failed payload behind any newer edits so NOTHING is lost
        pendingUpdates = { ...inFlightUpdates, ...pendingUpdates };
        inFlightUpdates = {};
        saveOfflineQueue(pendingUpdates);
        const errMsg = error?.message || "Database write failed — retrying automatically";
        emitSyncStatus({ state: "ERROR", errorMessage: errMsg });
        console.warn("[Cloud Sync] Write failed, queued safely for automatic retry:", error);

        // Schedule automatic retry in 4 seconds
        retryTimeout = setTimeout(() => {
          retryTimeout = null;
          flushPendingWrites().catch(console.error);
        }, 4000);
        break;
      }
    }
  };

  activeFlushPromise = runFlushLoop().finally(() => {
    activeFlushPromise = null;
  });

  await activeFlushPromise;
};

if (typeof window !== "undefined") {
  window.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      flushPendingWrites().catch(console.error);
    }
  });
  window.addEventListener("beforeunload", () => {
    flushPendingWrites().catch(console.error);
  });
  window.addEventListener("online", () => {
    console.log("[Offline Sync] Connection restored. Flushing queued writes...");
    flushPendingWrites()
      .then(() => loadData(true))
      .catch(console.error);
  });
}

const OFFLINE_QUEUE_KEY = "cm_offline_pending_writes";

const getOfflineQueue = (): Partial<AppData> => {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

const saveOfflineQueue = (queue: Partial<AppData>) => {
  if (typeof window === "undefined") return;
  try {
    if (Object.keys(queue).length === 0) {
      localStorage.removeItem(OFFLINE_QUEUE_KEY);
    } else {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
    }
  } catch {
    // Even if localStorage hits quota, inFlightUpdates + pendingUpdates remain protected in memory
  }
};

// Unified writer: routes through the exact same lock-protected serialized queue
const updateMainDoc = async (updates: Partial<AppData>): Promise<void> => {
  scheduleInstantSync(updates, 80);
};

// Actor helper for audit notifications
export const migrateToPartitionedShardsNow = async (): Promise<{
  ok: boolean;
  shardCount: number;
  error?: string;
}> => {
  if (isDemoMode()) {
    return { ok: true, shardCount: 0 };
  }
  const current = memoryCache || (await loadData());
  const res = await migrateFullDataToShards(current);
  if (res.ok) {
    saveOfflineQueue({});
    emitCoherence("ALL", "shards_migrated", current);
  }
  return res;
};

const getLoggedInActorName = (): string => {
  try {
    const raw = sessionStorage.getItem("currentUser") || localStorage.getItem("cmd_current_user");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.name) return parsed.name;
    }
  } catch {}
  return auth.currentUser?.displayName || auth.currentUser?.email || "User";
};

// Centralized activity notification recorder
export const recordActivityNotification = async (payload: {
  message: string;
  type: string;
  branchId?: string;
  zoneId?: string;
  targetChurch?: string;
  relatedMemberId?: string;
  actorName?: string;
}) => {
  const current = memoryCache || (await loadData());
  const actor = payload.actorName || getLoggedInActorName();
  const newNotif: Notification = {
    id: crypto.randomUUID ? crypto.randomUUID() : `notif-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    message: payload.message,
    type: payload.type,
    branchId: payload.branchId || "ALL",
    zoneId: payload.zoneId,
    targetChurch: payload.targetChurch || "ALL",
    relatedMemberId: payload.relatedMemberId,
    actorName: actor,
    createdAt: new Date().toISOString(),
    isRead: false,
    read: false,
  };

  const notifications = [newNotif, ...(current.notifications || [])].slice(0, 150);
  memoryCache = { ...current, notifications };
  saveLocalCache(memoryCache);
  notifySubscribers(memoryCache);
  updateMainDoc({ notifications }).catch(console.error);
  return newNotif;
};

/**
 * When a marked child's church is changed from oldChurch to newChurch,
 * transfers their attendance for that day (today and/or the latest active attendance date)
 * from oldChurch to newChurch and rectifies oldChurch's attendance record.
 */
const reconcileAttendanceOnChurchTransfer = (
  memberId: string,
  oldChurch: string | undefined,
  newChurch: string | undefined,
  branchId: string | undefined,
  attendance: AttendanceRecord[]
): { attendance: AttendanceRecord[]; changed: boolean } => {
  if (
    !oldChurch ||
    !newChurch ||
    oldChurch === newChurch ||
    newChurch === "Archive" ||
    newChurch === "All" ||
    newChurch === "CM"
  ) {
    return { attendance, changed: false };
  }

  const todayStr = new Date().toISOString().split("T")[0];
  // Find all attendance dates to rectify: today's date, plus the latest session date if the child was marked present in oldChurch
  const allDatesSorted = Array.from(
    new Set((attendance || []).map((r) => r.date).filter(Boolean))
  ).sort((a, b) => b.localeCompare(a));
  const latestSystemDate = allDatesSorted[0] || todayStr;

  const targetDates = new Set<string>([todayStr, latestSystemDate]);
  let workingAttendance = [...(attendance || [])];
  let changed = false;

  targetDates.forEach((targetDate) => {
    const oldIdx = workingAttendance.findIndex(
      (r) =>
        r.date === targetDate &&
        r.churchId === oldChurch &&
        (r.presentMemberIds || []).includes(memberId)
    );
    if (oldIdx < 0) return;

    changed = true;
    const oldRecord = workingAttendance[oldIdx];
    const preservedService = oldRecord.serviceMap?.[memberId] || "JOY";
    const wasPunctual = (oldRecord.punctualMemberIds || []).includes(memberId);

    const updatedOldServiceMap = { ...(oldRecord.serviceMap || {}) };
    delete updatedOldServiceMap[memberId];

    workingAttendance[oldIdx] = {
      ...oldRecord,
      presentMemberIds: (oldRecord.presentMemberIds || []).filter((id) => id !== memberId),
      punctualMemberIds: (oldRecord.punctualMemberIds || []).filter((id) => id !== memberId),
      serviceMap: updatedOldServiceMap,
      lastUpdated: Date.now(),
    };

    // Add to newChurch attendance record for that same date & branch
    const targetBranch = branchId || oldRecord.branchId || "ALL";
    const newIdx = workingAttendance.findIndex(
      (r) =>
        r.date === targetDate &&
        r.churchId === newChurch &&
        (!r.branchId || !targetBranch || r.branchId === targetBranch)
    );

    if (newIdx >= 0) {
      const existingNew = workingAttendance[newIdx];
      const nextPresent = Array.from(
        new Set([...(existingNew.presentMemberIds || []), memberId])
      );
      const nextPunctual = wasPunctual
        ? Array.from(new Set([...(existingNew.punctualMemberIds || []), memberId]))
        : existingNew.punctualMemberIds || [];
      workingAttendance[newIdx] = {
        ...existingNew,
        presentMemberIds: nextPresent,
        punctualMemberIds: nextPunctual,
        serviceMap: {
          ...(existingNew.serviceMap || {}),
          [memberId]: preservedService,
        },
        lastUpdated: Date.now(),
      };
    } else {
      workingAttendance.push({
        id: crypto.randomUUID ? crypto.randomUUID() : `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        date: targetDate,
        churchId: newChurch,
        branchId: targetBranch,
        eventName: oldRecord.eventName,
        attendanceType: oldRecord.attendanceType,
        presentMemberIds: [memberId],
        punctualMemberIds: wasPunctual ? [memberId] : [],
        serviceMap: { [memberId]: preservedService },
        lastUpdated: Date.now(),
      });
    }
  });

  return { attendance: workingAttendance, changed };
};

/**
 * Captures a complete, lossless snapshot of a member's details right before archiving
 * so that every field (status, church, branch, shepherd, household, contact, address,
 * GPS, photo, vacation periods, care notes, promotion history) stays 100% intact for restore.
 */
export const buildArchiveSnapshot = (
  member: Member,
  reason: string = "ARCHIVED",
): ArchivedMemberSnapshot => {
  const prevStatus =
    member.status && member.status !== MemberStatus.ARCHIVED
      ? member.status
      : member.archivedSnapshot?.previousStatus || MemberStatus.ACTIVE;

  return {
    archivedAt: new Date().toISOString(),
    reason,
    previousStatus: prevStatus,
    assignedChurch: member.assignedChurch,
    branchId: member.branchId,
    zoneId: member.zoneId,
    type: member.type,
    previousType: member.previousType,
    assignedTeacherId: member.assignedTeacherId,
    householdId: member.householdId,
    householdName: member.householdName,
    gender: member.gender,
    birthDate: member.birthDate,
    parentPhone: member.parentPhone,
    phone: member.phone,
    address: member.address,
    gpsCoordinates: member.gpsCoordinates,
    joinedDate: member.joinedDate,
    lastActivationDate: member.lastActivationDate,
    vacationStartDate: member.vacationStartDate,
    vacationEndDate: member.vacationEndDate,
    vacationPeriods: member.vacationPeriods
      ? JSON.parse(JSON.stringify(member.vacationPeriods))
      : undefined,
    promotionHistory: member.promotionHistory
      ? JSON.parse(JSON.stringify(member.promotionHistory))
      : undefined,
    photoUrl: member.photoUrl,
    originalPhotoUrl: member.originalPhotoUrl,
    drivePhotoFileId: member.drivePhotoFileId,
    drivePhotoSyncedAt: member.drivePhotoSyncedAt,
    photoConsent: member.photoConsent,
    safetyCareNote: member.safetyCareNote,
    pastoralCareNote: member.pastoralCareNote,
    role: member.role,
    isAccessActive: member.isAccessActive,
  };
};

/**
 * Reconstructs a member cleanly from their live fields + preserved archivedSnapshot
 * and applies any explicit user edits from the Pre-Restore modal without dropping details.
 */
export const mergeRestoredMemberFromSnapshot = (
  member: Member,
  overrides: Partial<Member>,
): Member => {
  const snap = member.archivedSnapshot;
  const restored: Member = {
    ...member,
    // Restore preserved fields from snapshot if missing on the archived record
    assignedChurch: member.assignedChurch || snap?.assignedChurch,
    branchId: member.branchId || snap?.branchId,
    zoneId: member.zoneId || snap?.zoneId,
    type: member.type || snap?.type || MemberType.MEMBER,
    previousType: member.previousType ?? snap?.previousType,
    assignedTeacherId: member.assignedTeacherId || snap?.assignedTeacherId,
    householdId: member.householdId || snap?.householdId,
    householdName: member.householdName || snap?.householdName,
    gender: member.gender || snap?.gender,
    birthDate: member.birthDate || snap?.birthDate,
    parentPhone: member.parentPhone || snap?.parentPhone,
    phone: member.phone || snap?.phone,
    address: member.address || snap?.address,
    gpsCoordinates: member.gpsCoordinates || snap?.gpsCoordinates,
    joinedDate: member.joinedDate || snap?.joinedDate,
    lastActivationDate: member.lastActivationDate || snap?.lastActivationDate,
    vacationStartDate: member.vacationStartDate || snap?.vacationStartDate,
    vacationEndDate: member.vacationEndDate || snap?.vacationEndDate,
    vacationPeriods:
      member.vacationPeriods && member.vacationPeriods.length > 0
        ? member.vacationPeriods
        : snap?.vacationPeriods
          ? JSON.parse(JSON.stringify(snap.vacationPeriods))
          : undefined,
    promotionHistory:
      member.promotionHistory && member.promotionHistory.length > 0
        ? member.promotionHistory
        : snap?.promotionHistory
          ? JSON.parse(JSON.stringify(snap.promotionHistory))
          : undefined,
    photoUrl: member.photoUrl || snap?.photoUrl,
    originalPhotoUrl: member.originalPhotoUrl || snap?.originalPhotoUrl,
    drivePhotoFileId: member.drivePhotoFileId || snap?.drivePhotoFileId,
    drivePhotoSyncedAt: member.drivePhotoSyncedAt || snap?.drivePhotoSyncedAt,
    photoConsent: member.photoConsent ?? snap?.photoConsent,
    safetyCareNote: member.safetyCareNote || snap?.safetyCareNote,
    pastoralCareNote: member.pastoralCareNote || snap?.pastoralCareNote,
    role: member.role ?? snap?.role,
    isAccessActive: member.isAccessActive ?? snap?.isAccessActive,
    status: snap?.previousStatus || MemberStatus.ACTIVE,
    ...overrides,
  };
  delete restored.archivedSnapshot;
  return restored;
};

// Optimistic Member Operations
export const saveMembers = async (members: Member[]) => {
  const current = memoryCache || (await loadData());
  const newMembers = [...current.members];
  let currentAttendance = [...(current.attendance || [])];
  let attendanceChanged = false;

  members.forEach((m) => {
    const idx = newMembers.findIndex((x) => x.id === m.id);
    const prev = idx >= 0 ? newMembers[idx] : undefined;
    const isBeingArchived =
      m.status === MemberStatus.ARCHIVED && prev && prev.status !== MemberStatus.ARCHIVED;
    const isBeingRestored =
      m.status !== MemberStatus.ARCHIVED && prev && prev.status === MemberStatus.ARCHIVED;

    const updated: Member = { ...m };
    if (isBeingArchived && prev) {
      updated.archivedSnapshot =
        updated.archivedSnapshot || buildArchiveSnapshot(prev, "ARCHIVED");
      // Keep assignedTeacherId intact on archived record so restore remembers it
      if (!updated.assignedTeacherId && prev.assignedTeacherId) {
        updated.assignedTeacherId = prev.assignedTeacherId;
      }
    } else if (isBeingRestored) {
      delete updated.archivedSnapshot;
    }

    if (
      !isBeingArchived &&
      updated.status !== MemberStatus.ARCHIVED &&
      (!updated.assignedTeacherId || updated.assignedTeacherId === "UNASSIGNED")
    ) {
      delete updated.assignedTeacherId;
      if (typeof window !== "undefined") {
        try {
          localStorage.removeItem(`cm_hooked_teacher_${m.id}`);
        } catch {}
      }
    }

    if (idx >= 0 && prev) {
      if (updated.assignedChurch && prev.assignedChurch && updated.assignedChurch !== prev.assignedChurch) {
        const rec = reconcileAttendanceOnChurchTransfer(
          m.id,
          prev.assignedChurch,
          updated.assignedChurch,
          updated.branchId || prev.branchId,
          currentAttendance
        );
        if (rec.changed) {
          currentAttendance = rec.attendance;
          attendanceChanged = true;
        }
      }
      newMembers[idx] = updated;
    } else {
      newMembers.push(updated);
    }
  });

  // Strip undefined properties for safe Firestore array serialization
  const sanitizedMembers: Member[] = JSON.parse(JSON.stringify(newMembers));
  const sanitizedAttendance: AttendanceRecord[] = attendanceChanged
    ? JSON.parse(JSON.stringify(currentAttendance))
    : current.attendance;
  await commitLocalAndSync(
    { ...current, members: sanitizedMembers, attendance: sanitizedAttendance },
    attendanceChanged
      ? { members: sanitizedMembers, attendance: sanitizedAttendance }
      : { members: sanitizedMembers },
    { immediate: true },
  );
};

export const addMember = async (member: Member) => {
  const current = memoryCache || (await loadData());
  const shouldCombine = isFnfCombined(current.settings);
  const isVisitor = (member.type as string) === "Visitor" || (member.type as any) === MemberType.VISITOR;
  const statusAutoCfg = getEffectiveStatusAutomationConfig(current.settings);
  const initialStatus =
    isVisitor && statusAutoCfg.enabled && statusAutoCfg.firstTimerInitialStatus === "Not Active"
      ? MemberStatus.NOT_ACTIVE
      : member.status;
  const normalizedMember: Member = {
    ...member,
    status: initialStatus,
    joinedDate: member.joinedDate || new Date().toISOString(),
    addedAt: member.addedAt || Date.now(),
    type: shouldCombine && isVisitor ? MemberType.FNF : member.type,
    previousType: member.previousType || (shouldCombine && isVisitor ? MemberType.VISITOR : undefined),
  };
  const rawMembers = [...current.members, normalizedMember];
  const { members: allocatedMembers } = ensureContinuousMemberAllocations(rawMembers);
  const members: Member[] = JSON.parse(JSON.stringify(allocatedMembers));
  await commitLocalAndSync(
    { ...current, members },
    { members },
    { immediate: true },
  );

  recordActivityNotification({
    message: `New member registered: ${normalizedMember.name} (${normalizedMember.assignedChurch || "General"})`,
    type: "MEMBER_ADDED",
    branchId: normalizedMember.branchId || "ALL",
    zoneId: normalizedMember.zoneId,
    targetChurch: normalizedMember.assignedChurch || "ALL",
    relatedMemberId: normalizedMember.id,
  }).catch(console.error);
};

export const addMembers = async (newMembersList: Member[]) => {
  if (!newMembersList || newMembersList.length === 0) return;
  const current = memoryCache || (await loadData());
  const shouldCombine = isFnfCombined(current.settings);
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const normalizedList: Member[] = newMembersList.map((m) => {
    const isVisitor = (m.type as string) === "Visitor" || (m.type as any) === MemberType.VISITOR;
    return {
      ...m,
      joinedDate: m.joinedDate || nowIso,
      addedAt: m.addedAt || nowMs,
      type: shouldCombine && isVisitor ? MemberType.FNF : m.type,
      previousType: m.previousType || (shouldCombine && isVisitor ? MemberType.VISITOR : undefined),
    };
  });
  const rawMembers = [...current.members, ...normalizedList];
  const { members: allocatedMembers } = ensureContinuousMemberAllocations(rawMembers);
  const members: Member[] = JSON.parse(JSON.stringify(allocatedMembers));
  await commitLocalAndSync(
    { ...current, members },
    { members },
    { immediate: true },
  );

  recordActivityNotification({
    message: `${normalizedList.length} new members imported/registered`,
    type: "MEMBER_ADDED",
    branchId: normalizedList[0]?.branchId || "ALL",
    targetChurch: normalizedList[0]?.assignedChurch || "ALL",
  }).catch(console.error);
};

export const updateMember = async (id: string, updates: Partial<Member>) => {
  const current = memoryCache || (await loadData());
  const targetMember = current.members.find((m) => m.id === id);
  const isArchivingTarget =
    updates.status === MemberStatus.ARCHIVED &&
    targetMember &&
    targetMember.status !== MemberStatus.ARCHIVED;
  const isRestoringTarget =
    targetMember?.status === MemberStatus.ARCHIVED &&
    updates.status !== undefined &&
    updates.status !== MemberStatus.ARCHIVED;
  const explicitUnassign =
    !isArchivingTarget &&
    (updates.assignedTeacherId === "UNASSIGNED" ||
      ("assignedTeacherId" in updates && !updates.assignedTeacherId));
  let members = current.members.map((m) => {
    if (m.id === id) {
      let up: Member = { ...m, ...updates };
      if (isArchivingTarget) {
        // Freeze full pre-archive snapshot AND keep all live profile details intact
        const reason = updates.archivedSnapshot?.reason || "ARCHIVED";
        const snapshot = m.archivedSnapshot || buildArchiveSnapshot(m, reason);
        up = {
          ...m,
          ...updates,
          status: MemberStatus.ARCHIVED,
          // Never wipe assignedTeacherId, householdId, householdName, photoUrl, or care details on archive
          assignedTeacherId: updates.assignedTeacherId || m.assignedTeacherId,
          householdId: updates.householdId ?? m.householdId,
          householdName: updates.householdName ?? m.householdName,
          archivedSnapshot: snapshot,
        };
      } else if (isRestoringTarget) {
        up = mergeRestoredMemberFromSnapshot(m, updates);
        if (up.assignedTeacherId && typeof window !== "undefined") {
          try {
            localStorage.setItem(`cm_hooked_teacher_${id}`, up.assignedTeacherId);
          } catch {}
        }
      }
      const isVisitor = (up.type as string) === "Visitor" || (up.type as any) === MemberType.VISITOR;
      if (isFnfCombined(current.settings) && isVisitor) {
        if (!up.previousType) up.previousType = MemberType.VISITOR;
        up.type = MemberType.FNF;
      }
      if (
        !isArchivingTarget &&
        up.status !== MemberStatus.ARCHIVED &&
        (!up.assignedTeacherId || up.assignedTeacherId === "UNASSIGNED")
      ) {
        delete up.assignedTeacherId;
        if (typeof window !== "undefined") {
          try {
            localStorage.removeItem(`cm_hooked_teacher_${id}`);
          } catch {}
        }
      }
      return up;
    }
    return m;
  });
  const wasShepherd = targetMember ? isStaffOrTeacher(targetMember) : false;
  const updatedTargetAfterMap = members.find((m) => m.id === id);
  const stillActiveShepherd = updatedTargetAfterMap
    ? isStaffOrTeacher(updatedTargetAfterMap) &&
      updatedTargetAfterMap.status !== MemberStatus.ARCHIVED &&
      updatedTargetAfterMap.status !== MemberStatus.TRANSFERRED
    : false;

  // Coherence rule: if an active shepherd is archived or changed out of shepherd role,
  // unhook their ACTIVE children so they rebalance automatically to active shepherds
  // (keep archived children's records & archivedSnapshot completely untouched).
  if (wasShepherd && !stillActiveShepherd) {
    members = members.map((m) => {
      if (
        m.assignedTeacherId === id &&
        m.status !== MemberStatus.ARCHIVED &&
        m.status !== MemberStatus.TRANSFERRED
      ) {
        const clone = { ...m };
        delete clone.assignedTeacherId;
        if (typeof window !== "undefined") {
          try {
            localStorage.removeItem(`cm_hooked_teacher_${m.id}`);
          } catch {}
        }
        return clone;
      }
      return m;
    });
  }

  if (!explicitUnassign) {
    members = ensureContinuousMemberAllocations(members).members;
  }

  let nextAttendance = current.attendance;
  let attendanceChanged = false;
  if (
    targetMember &&
    updates.assignedChurch &&
    targetMember.assignedChurch &&
    updates.assignedChurch !== targetMember.assignedChurch
  ) {
    const rec = reconcileAttendanceOnChurchTransfer(
      id,
      targetMember.assignedChurch,
      updates.assignedChurch,
      updates.branchId || targetMember.branchId,
      current.attendance || []
    );
    if (rec.changed) {
      nextAttendance = JSON.parse(JSON.stringify(rec.attendance));
      attendanceChanged = true;
    }
  }

  const sanitizedMembers: Member[] = JSON.parse(JSON.stringify(members));
  const nextData: AppData = { ...current, members: sanitizedMembers, attendance: nextAttendance };
  await commitLocalAndSync(
    nextData,
    {
      members: sanitizedMembers,
      ...(attendanceChanged ? { attendance: nextAttendance } : {}),
    },
    { immediate: true },
  );
  emitCoherence("MEMBERS", "member_updated", memoryCache || nextData);
  if (attendanceChanged) {
    emitCoherence("ATTENDANCE", "attendance_reconciled_on_transfer", memoryCache || nextData);
  }

  if (targetMember && updates.status && updates.status !== targetMember.status) {
    recordActivityNotification({
      message: `Status of ${targetMember.name} changed to ${updates.status}`,
      type: "STATUS_CHANGE",
      branchId: updates.branchId || targetMember.branchId || "ALL",
      targetChurch: updates.assignedChurch || targetMember.assignedChurch || "ALL",
      relatedMemberId: id,
    }).catch(console.error);
  } else if (targetMember && updates.assignedChurch && updates.assignedChurch !== targetMember.assignedChurch) {
    recordActivityNotification({
      message: `${targetMember.name} transferred/promoted to ${updates.assignedChurch} Church`,
      type: "PROMOTION",
      branchId: updates.branchId || targetMember.branchId || "ALL",
      targetChurch: updates.assignedChurch,
      relatedMemberId: id,
    }).catch(console.error);
  }

  return { success: true, message: "" };
};

export interface HouseholdSyncOptions {
  previousHouseholdId?: string;
  explicitHouseholdName?: string;
  householdNameChanged?: boolean;
  sharedFamilyFields?: {
    parentPhone?: string;
    address?: string;
    gpsCoordinates?: string;
  };
  changedSharedKeys?: Array<"parentPhone" | "address" | "gpsCoordinates">;
  syncSharedFields?: boolean;
}

/**
 * Atomically synchronizes bidirectional household/sibling links AND shared family details
 * across all connected children so ANY sibling can add/remove children or update shared
 * family fields (household name, parent contact, address, GPS) and have it reflect
 * immediately on every linked sibling.
 */
export const syncHouseholdLinks = async (
  primaryMemberId: string,
  desiredLinkedIds: string[],
  nameOrOptions?: string | HouseholdSyncOptions,
): Promise<{ success: boolean; syncedSiblingCount: number }> => {
  const current = memoryCache || (await loadData());
  const allMembers = [...(current.members || [])];
  const primary = allMembers.find((m) => m.id === primaryMemberId);
  if (!primary) return { success: false, syncedSiblingCount: 0 };

  const opts: HouseholdSyncOptions =
    typeof nameOrOptions === "string"
      ? { explicitHouseholdName: nameOrOptions }
      : nameOrOptions || {};

  const cleanDesired = Array.from(
    new Set((desiredLinkedIds || []).filter((id) => id && id !== primaryMemberId)),
  );
  const rawPrevHousehold = opts.previousHouseholdId ?? primary.householdId;
  const prevHouseholdId =
    rawPrevHousehold && !rawPrevHousehold.startsWith("SOLO")
      ? rawPrevHousehold
      : undefined;
  const trimmedName = (opts.explicitHouseholdName || "").trim() || undefined;
  const syncShared = opts.syncSharedFields !== false;
  const changedSharedKeys = new Set(opts.changedSharedKeys || []);

  let nextMembers: Member[];
  let syncedSiblingCount = 0;

  if (cleanDesired.length > 0) {
    // Collect any existing non-SOLO household IDs belonging to the linked children
    // so including another child (or merging two sibling groups) keeps everyone connected
    const linkedHouseholdIds = new Set<string>();
    cleanDesired.forEach((lid) => {
      const sib = allMembers.find((m) => m.id === lid);
      if (sib?.householdId && !sib.householdId.startsWith("SOLO")) {
        linkedHouseholdIds.add(sib.householdId);
      }
    });

    // Determine who was explicitly removed from primary's previous household
    // IMPORTANT: Never strip householdId from ARCHIVED or TRANSFERRED siblings so their family link stays intact for restore
    const explicitlyRemovedIds = new Set<string>();
    if (prevHouseholdId) {
      allMembers.forEach((m) => {
        if (
          m.id !== primaryMemberId &&
          m.householdId === prevHouseholdId &&
          m.status !== MemberStatus.ARCHIVED &&
          m.status !== MemberStatus.TRANSFERRED &&
          !cleanDesired.includes(m.id)
        ) {
          explicitlyRemovedIds.add(m.id);
        }
      });
    }

    // Full transitive cluster = primary + desired linked children + any active siblings already sharing linked children's households
    const clusterIds = new Set<string>([primaryMemberId, ...cleanDesired]);
    allMembers.forEach((m) => {
      if (
        !explicitlyRemovedIds.has(m.id) &&
        m.householdId &&
        linkedHouseholdIds.has(m.householdId) &&
        m.status !== MemberStatus.ARCHIVED &&
        m.status !== MemberStatus.TRANSFERRED
      ) {
        clusterIds.add(m.id);
      }
    });

    syncedSiblingCount = Math.max(0, clusterIds.size - 1);

    // Pick ONE canonical householdId across the entire cluster
    const existingClusterHouseholdId =
      prevHouseholdId || Array.from(linkedHouseholdIds)[0];
    const sharedHouseholdId = existingClusterHouseholdId || `FAM-${Date.now()}`;

    // Respect explicit rename or clear on householdName; otherwise keep existing family name
    const existingClusterName = opts.householdNameChanged
      ? trimmedName
      : trimmedName ||
        primary.householdName?.trim() ||
        allMembers
          .find((m) => clusterIds.has(m.id) && m.householdName?.trim())
          ?.householdName?.trim() ||
        undefined;

    // Resolve shared family contact/location values across the household
    const familyParentPhone =
      (opts.sharedFamilyFields?.parentPhone ?? primary.parentPhone ?? "").trim() ||
      allMembers
        .find((m) => clusterIds.has(m.id) && (m.parentPhone || "").trim())
        ?.parentPhone?.trim() ||
      undefined;
    const familyAddress =
      (opts.sharedFamilyFields?.address ?? primary.address ?? "").trim() ||
      allMembers
        .find((m) => clusterIds.has(m.id) && (m.address || "").trim())
        ?.address?.trim() ||
      undefined;
    const familyGps =
      (opts.sharedFamilyFields?.gpsCoordinates ?? primary.gpsCoordinates ?? "").trim() ||
      allMembers
        .find((m) => clusterIds.has(m.id) && (m.gpsCoordinates || "").trim())
        ?.gpsCoordinates?.trim() ||
      undefined;

    nextMembers = allMembers.map((m) => {
      if (clusterIds.has(m.id)) {
        const updated: Member = {
          ...m,
          householdId: sharedHouseholdId,
        };
        if (existingClusterName) {
          updated.householdName = existingClusterName;
        } else {
          delete updated.householdName;
        }

        // Propagate shared family fields across all linked siblings when enabled
        if (syncShared && m.id !== primaryMemberId) {
          if (changedSharedKeys.has("parentPhone")) {
            const val = (opts.sharedFamilyFields?.parentPhone || "").trim();
            if (val) updated.parentPhone = val;
            else delete updated.parentPhone;
          } else if (!updated.parentPhone?.trim() && familyParentPhone) {
            updated.parentPhone = familyParentPhone;
          }

          if (changedSharedKeys.has("address")) {
            const val = (opts.sharedFamilyFields?.address || "").trim();
            if (val) updated.address = val;
            else delete updated.address;
          } else if (!updated.address?.trim() && familyAddress) {
            updated.address = familyAddress;
          }

          if (changedSharedKeys.has("gpsCoordinates")) {
            const val = (opts.sharedFamilyFields?.gpsCoordinates || "").trim();
            if (val) updated.gpsCoordinates = val;
            else delete updated.gpsCoordinates;
          } else if (!updated.gpsCoordinates?.trim() && familyGps) {
            updated.gpsCoordinates = familyGps;
          }
        }
        return updated;
      }
      if (explicitlyRemovedIds.has(m.id)) {
        const clone = { ...m };
        delete clone.householdId;
        delete clone.householdName;
        return clone;
      }
      return m;
    });
  } else {
    // Primary has no linked children selected: remove primary from old household
    // Preserve householdId on ARCHIVED/TRANSFERRED siblings so their link stays intact on restore
    const remainingActiveOldSiblings = prevHouseholdId
      ? allMembers.filter(
          (m) =>
            m.id !== primaryMemberId &&
            m.householdId === prevHouseholdId &&
            m.status !== MemberStatus.ARCHIVED &&
            m.status !== MemberStatus.TRANSFERRED,
        )
      : [];
    const hasArchivedOldSiblings = prevHouseholdId
      ? allMembers.some(
          (m) =>
            m.id !== primaryMemberId &&
            m.householdId === prevHouseholdId &&
            (m.status === MemberStatus.ARCHIVED || m.status === MemberStatus.TRANSFERRED),
        )
      : false;
    const dissolveOldHousehold = remainingActiveOldSiblings.length <= 1 && !hasArchivedOldSiblings;

    nextMembers = allMembers.map((m) => {
      if (m.id === primaryMemberId) {
        const clone = { ...m };
        delete clone.householdId;
        if (trimmedName) clone.householdName = trimmedName;
        else delete clone.householdName;
        return clone;
      }
      if (
        dissolveOldHousehold &&
        prevHouseholdId &&
        m.householdId === prevHouseholdId &&
        m.status !== MemberStatus.ARCHIVED &&
        m.status !== MemberStatus.TRANSFERRED
      ) {
        const clone = { ...m };
        delete clone.householdId;
        delete clone.householdName;
        return clone;
      }
      return m;
    });
  }

  // Re-run continuous shepherd allocations so linked household siblings can share shepherds cleanly
  const rebalanced = ensureContinuousMemberAllocations(nextMembers).members;
  const sanitizedMembers: Member[] = JSON.parse(JSON.stringify(rebalanced));

  const nextData: AppData = { ...current, members: sanitizedMembers };
  await commitLocalAndSync(nextData, { members: sanitizedMembers }, { immediate: true });
  emitCoherence("MEMBERS", "household_links_synced", memoryCache || nextData);

  return { success: true, syncedSiblingCount };
};

export const deleteMember = async (id: string) => {
  const current = memoryCache || (await loadData());
  const members = current.members.filter((m) => m.id !== id);
  await commitLocalAndSync(
    { ...current, members },
    { members },
    { immediate: true },
  );
  if (!isDemoMode()) {
    deleteMemberPhoto(id).catch(() => {});
  }
  return { success: true, message: "" };
};

export const bulkArchiveMembers = async (ids: string[]) => {
  const current = memoryCache || (await loadData());
  const idSet = new Set(ids);
  let members = current.members.map((m) => {
    if (idSet.has(m.id)) {
      const snapshot =
        m.status === MemberStatus.ARCHIVED && m.archivedSnapshot
          ? m.archivedSnapshot
          : buildArchiveSnapshot(m, "BULK_ARCHIVE");
      return {
        ...m,
        status: MemberStatus.ARCHIVED,
        archivedSnapshot: snapshot,
      };
    }
    if (
      m.assignedTeacherId &&
      idSet.has(m.assignedTeacherId) &&
      m.status !== MemberStatus.ARCHIVED &&
      m.status !== MemberStatus.TRANSFERRED
    ) {
      const clone = { ...m };
      delete clone.assignedTeacherId;
      return clone;
    }
    return m;
  });
  members = ensureContinuousMemberAllocations(members).members;
  const nextData: AppData = { ...current, members };
  await commitLocalAndSync(nextData, { members }, { immediate: true });
  emitCoherence("MEMBERS", "bulk_archived", memoryCache || nextData);
  return { success: true, message: "" };
};

export const bulkRestoreMembers = async (ids: string[]) => {
  const current = memoryCache || (await loadData());
  const idSet = new Set(ids);
  let members = current.members.map((m) => {
    if (!idSet.has(m.id)) return m;
    const snap = m.archivedSnapshot;
    const restoredStatus =
      snap?.previousStatus && snap.previousStatus !== MemberStatus.ARCHIVED
        ? snap.previousStatus
        : MemberStatus.ACTIVE;
    const restored = mergeRestoredMemberFromSnapshot(m, {
      status: restoredStatus,
    });
    if (restored.assignedTeacherId && typeof window !== "undefined") {
      try {
        localStorage.setItem(`cm_hooked_teacher_${m.id}`, restored.assignedTeacherId);
      } catch {}
    }
    return restored;
  });
  members = ensureContinuousMemberAllocations(members).members;
  const sanitizedMembers: Member[] = JSON.parse(JSON.stringify(members));
  const nextData: AppData = { ...current, members: sanitizedMembers };
  await commitLocalAndSync(nextData, { members: sanitizedMembers }, { immediate: true });
  emitCoherence("MEMBERS", "bulk_restored", memoryCache || nextData);
  return { success: true, message: "" };
};

export const bulkDeleteMembers = async (ids: string[]) => {
  const current = memoryCache || (await loadData());
  const members = current.members.filter((m) => !ids.includes(m.id));
  await commitLocalAndSync(
    { ...current, members },
    { members },
    { immediate: true },
  );
  if (!isDemoMode()) {
    ids.forEach((id) => deleteMemberPhoto(id).catch(() => {}));
  }
  return { success: true, message: "" };
};

// Optimistic Attendance Operations with immediate 0ms UI update and guaranteed Firestore synchronization
export const saveAttendance = async (id: string, records: AttendanceRecord[]) => {
  const current = memoryCache || (await loadData());
  let att = [...current.attendance];
  const normalizeBranchKey = (b?: string) => (b || "").trim().toLowerCase();
  records.forEach((r) => {
    // Match by id OR by (date, churchId, branchId) so different branches never overwrite each other
    const idx = att.findIndex(
      (x) =>
        x.id === r.id ||
        (x.date === r.date &&
          x.churchId === r.churchId &&
          normalizeBranchKey(x.branchId) === normalizeBranchKey(r.branchId))
    );
    const normalizedRecord: AttendanceRecord = {
      ...r,
      id: idx >= 0 ? att[idx].id : r.id || `${r.date}_${r.churchId}`,
      presentMemberIds: Array.from(new Set(r.presentMemberIds || [])),
      punctualMemberIds: Array.from(new Set(r.punctualMemberIds || [])),
      lastUpdated: Date.now(),
    };
    if (idx >= 0) att[idx] = normalizedRecord;
    else att.push(normalizedRecord);
  });

  const sanitizedAtt: AttendanceRecord[] = JSON.parse(JSON.stringify(att));

  // Automatically promote any First Timer (Visitor) recorded for their 2nd+ attendance to FNF
  const promoRes = autoPromoteSecondTimeVisitors(current.members, sanitizedAtt);
  // Enforce full Status & Role Automation rules (First Timer, FNF, Member, Vacation protection)
  const autoStatusRes = evaluateChildStatusAutomation(
    promoRes.members,
    sanitizedAtt,
    current.settings,
  );
  const membersChanged = promoRes.promotedCount > 0 || autoStatusRes.changedCount > 0;
  const sanitizedMembers: Member[] = JSON.parse(JSON.stringify(autoStatusRes.members));

  await commitLocalAndSync(
    {
      ...current,
      attendance: sanitizedAtt,
      members: sanitizedMembers,
    },
    {
      attendance: sanitizedAtt,
      ...(membersChanged ? { members: sanitizedMembers } : {}),
    },
    { immediate: true },
  );

  if (promoRes.promotedCount > 0) {
    recordActivityNotification({
      message: `Auto-promoted ${promoRes.promotedCount} First Timer(s) to FNF on 2nd attendance: ${promoRes.promotedNames.join(", ")}`,
      type: "PROMOTION",
      branchId: records[0]?.branchId || "ALL",
      targetChurch: records[0]?.churchId || "ALL",
    }).catch(console.error);
  }

  if (records.length > 0) {
    const first = records[0];
    const presentCount = records.reduce((acc, r) => acc + (r.presentMemberIds?.length || 0), 0);
    const eventName = first.eventName || (first.churchId ? `${first.churchId} Church` : "Sunday Service");
    recordActivityNotification({
      message: `Attendance recorded for ${eventName} (${presentCount} present)`,
      type: "ATTENDANCE",
      branchId: first.branchId || "ALL",
      targetChurch: first.churchId || "ALL",
    }).catch(console.error);
  }
};

export const deleteAttendanceRecord = async (id: string) => {
  const current = memoryCache || (await loadData());
  const attendance = current.attendance.filter((a) => a.id !== id);
  await commitLocalAndSync(
    { ...current, attendance },
    { attendance },
    { immediate: true },
  );
};

export interface RegroupResult {
  combined: boolean;
  firstTimersCount: number;
  fnfCount: number;
  totalAffected: number;
}

/**
 * Intelligently regroups and reassigns children/members between "First Timers" (Visitor) and "FNF" (Friends & Family).
 * - When separating (combine = false):
 *   Uses empirical attendance count and historical previous records:
 *   - Attendance count === 1 session: Assigned to "First Timers" (MemberType.VISITOR).
 *   - Attendance count >= 2 sessions: Assigned to "FNF" (MemberType.FNF) as returning guests/visitors.
 *   - Attendance count === 0 sessions: Falls back to previous record (if previousType is FNF -> FNF; else Visitor).
 * - When combining (combine = true):
 *   Preserves current category in previousType and merges all into MemberType.FNF.
 */
export const regroupFnfAndFirstTimers = async (
  combine: boolean,
  customSettings?: AppSettings
): Promise<RegroupResult> => {
  const current = memoryCache || (await loadData());
  const attendanceList = current.attendance || [];

  // Index attendance count for every member
  const attendanceCounts = new Map<string, number>();
  attendanceList.forEach((rec) => {
    if (Array.isArray(rec.presentMemberIds)) {
      rec.presentMemberIds.forEach((id) => {
        if (id) {
          attendanceCounts.set(id, (attendanceCounts.get(id) || 0) + 1);
        }
      });
    }
  });

  let firstTimersCount = 0;
  let fnfCount = 0;
  let totalAffected = 0;

  const updatedMembers: Member[] = current.members.map((m) => {
    const isCurrentlyVisitor =
      m.type === MemberType.VISITOR || (m.type as string) === "Visitor";
    const isCurrentlyFnf =
      m.type === MemberType.FNF || (m.type as string) === "FNF";
    const hadVisitorHistory =
      m.previousType === MemberType.VISITOR || (m.previousType as string) === "Visitor";
    const hadFnfHistory =
      m.previousType === MemberType.FNF || (m.previousType as string) === "FNF";

    // Strictly process children/members belonging to the visitor/guest/FNF categories
    if (!isCurrentlyVisitor && !isCurrentlyFnf && !hadVisitorHistory && !hadFnfHistory) {
      return m;
    }

    const count = attendanceCounts.get(m.id) || 0;
    let newType = m.type;
    let newPrevType = m.previousType;

    if (combine) {
      // Combining into unified FNF
      if (isCurrentlyVisitor) {
        newPrevType = MemberType.VISITOR;
      } else if (!newPrevType) {
        newPrevType = count <= 1 ? MemberType.VISITOR : MemberType.FNF;
      }
      newType = MemberType.FNF;
      fnfCount++;
      if (m.type !== MemberType.FNF || m.previousType !== newPrevType) {
        totalAffected++;
      }
    } else {
      // Separating into First Timers (Visitor) and FNFs
      // Intelligent rule:
      // 1. If 0 sessions attended: check previous record. If previousType was FNF and not visitor, keep FNF; otherwise First Timer.
      // 2. If 1 session attended: First Timer (attended once).
      // 3. If 2 or more sessions attended: FNF (returning guest / regular visitor).
      if (count === 0 && hadFnfHistory && !hadVisitorHistory) {
        newType = MemberType.FNF;
        fnfCount++;
      } else if (count <= 1) {
        newType = MemberType.VISITOR;
        firstTimersCount++;
      } else {
        newType = MemberType.FNF;
        fnfCount++;
      }

      if (!newPrevType) {
        newPrevType = m.type;
      }

      if (m.type !== newType || m.previousType !== newPrevType) {
        totalAffected++;
      }
    }

    return {
      ...m,
      type: newType,
      previousType: newPrevType,
    };
  });

  const sanitizedMembers: Member[] = JSON.parse(JSON.stringify(updatedMembers));
  const updatedSettings: AppSettings = {
    ...current.settings,
    ...(customSettings || {}),
    combineFnfAndFirstTimers: combine,
  };

  await commitLocalAndSync(
    {
      ...current,
      members: sanitizedMembers,
      settings: updatedSettings,
    },
    {
      members: sanitizedMembers,
      settings: updatedSettings,
    },
    { immediate: true },
  );

  return {
    combined: combine,
    firstTimersCount,
    fnfCount,
    totalAffected,
  };
};

// Settings Operations with instant 0ms local update and guaranteed cloud synchronization
export const updateSettings = async (settings: AppSettings, immediateFlush: boolean = false) => {
  const current = memoryCache || (await loadData());

  const oldCombine = current.settings?.combineFnfAndFirstTimers !== false;
  const newCombine = settings.combineFnfAndFirstTimers !== false;

  if (oldCombine !== newCombine) {
    await regroupFnfAndFirstTimers(newCombine, settings);
    return;
  }

  const rightsOrOrgChanged =
    JSON.stringify(current.settings?.permissions || {}) !== JSON.stringify(settings.permissions || {}) ||
    JSON.stringify(current.settings?.organization || {}) !== JSON.stringify(settings.organization || {});

  const nextData: AppData = { ...current, settings };
  await commitLocalAndSync(
    nextData,
    { settings },
    immediateFlush ? { immediate: true } : { immediate: false, delayMs: 90 },
  );
  emitCoherence("SETTINGS", "settings_updated", memoryCache || nextData);
  if (rightsOrOrgChanged) {
    emitCoherence("RIGHTS", "permissions_or_org_updated", memoryCache || nextData);
  }
};

export const saveRolePermissions = async (permissions: Record<string, string[]>) => {
  const current = memoryCache || (await loadData());
  const updatedSettings: AppSettings = {
    ...current.settings,
    permissions: {
      ...DEFAULT_SETTINGS.permissions,
      ...(current.settings?.permissions || {}),
      ...permissions,
    },
  };
  await updateSettings(updatedSettings);
  return updatedSettings;
};

// Cascade Branch Renaming throughout the entire application and dependencies
export const renameBranchCascade = async (
  oldBranchId: string,
  oldBranchName: string,
  newBranchName: string,
  updatedSettings: AppSettings,
  actorName?: string
) => {
  const current = memoryCache || (await loadData());
  const trimmedNewName = newBranchName.trim();
  const trimmedOldName = oldBranchName.trim();

  // If names match, just persist settings
  if (trimmedNewName === trimmedOldName && oldBranchId) {
    await updateSettings(updatedSettings);
    return;
  }

  const isTargetBranch = (val?: string): boolean => {
    if (!val) return false;
    const v = val.trim();
    if (v.toLowerCase() === trimmedOldName.toLowerCase()) return true;
    if (oldBranchId && v === oldBranchId) return true;
    return false;
  };

  // Ensure the organization settings tree cleanly reflects the renamed branch (immutable clone)
  const finalSettings: AppSettings = {
    ...updatedSettings,
    organization: updatedSettings.organization
      ? {
          ...updatedSettings.organization,
          zones: (updatedSettings.organization.zones || []).map((z) => ({
            ...z,
            branches: (z.branches || []).map((b) => {
              if (
                (oldBranchId && b.id === oldBranchId) ||
                b.name.trim().toLowerCase() === trimmedOldName.toLowerCase()
              ) {
                return { ...b, id: trimmedNewName, name: trimmedNewName };
              }
              return b;
            }),
          })),
        }
      : updatedSettings.organization,
    shareLinks: (updatedSettings.shareLinks || []).map((lnk) =>
      isTargetBranch(lnk.branchId) ? { ...lnk, branchId: trimmedNewName } : lnk,
    ),
  };

  // 1. Cascade to members
  const members = current.members.map((m) => {
    let changed = false;
    let newBranchId = m.branchId;
    let newAssignedChurch = m.assignedChurch;

    if (isTargetBranch(m.branchId)) {
      newBranchId = trimmedNewName;
      changed = true;
    }

    if (isTargetBranch(m.assignedChurch)) {
      newAssignedChurch = trimmedNewName;
      changed = true;
    }

    return changed ? { ...m, branchId: newBranchId, assignedChurch: newAssignedChurch } : m;
  });

  // 2. Cascade to attendance
  const attendance = current.attendance.map((a) => {
    if (isTargetBranch(a.branchId)) {
      return { ...a, branchId: trimmedNewName };
    }
    return a;
  });

  // 3. Cascade to transactions
  const transactions = (current.transactions || []).map((t) => {
    if (isTargetBranch(t.branchId)) {
      return { ...t, branchId: trimmedNewName };
    }
    return t;
  });

  // 4. Cascade to outreach sessions
  const outreachSessions = (current.outreachSessions || []).map((s) => {
    if (isTargetBranch(s.branchId)) {
      return { ...s, branchId: trimmedNewName };
    }
    return s;
  });

  // 5. Cascade to prayer schedule
  const prayerSchedule = (current.prayerSchedule || []).map((p) => {
    if (isTargetBranch(p.branchId)) {
      return { ...p, branchId: trimmedNewName };
    }
    return p;
  });

  // 6. Cascade to existing notifications
  const updatedExistingNotifs = (current.notifications || []).map((n) => {
    if (isTargetBranch(n.branchId)) {
      return { ...n, branchId: trimmedNewName };
    }
    return n;
  });

  // 7. Create notification for branch renaming
  const actor = actorName || getLoggedInActorName();
  const renameNotif: Notification = {
    id: crypto.randomUUID ? crypto.randomUUID() : `notif-${Date.now()}`,
    message: `Branch "${trimmedOldName}" was renamed to "${trimmedNewName}" across the organization`,
    type: "ORGANIZATION",
    branchId: trimmedNewName,
    targetChurch: "ALL",
    actorName: actor,
    createdAt: new Date().toISOString(),
    isRead: false,
    read: false,
  };
  const notifications = [renameNotif, ...updatedExistingNotifs].slice(0, 150);

  // 8. Update browser active branch session/local storage
  try {
    const active = sessionStorage.getItem("activeBranchId");
    if (isTargetBranch(active || undefined)) {
      sessionStorage.setItem("activeBranchId", trimmedNewName);
    }
    const savedUserRaw = sessionStorage.getItem("currentUser") || localStorage.getItem("cmd_current_user");
    if (savedUserRaw) {
      const u = JSON.parse(savedUserRaw);
      if (isTargetBranch(u.branchId)) {
        u.branchId = trimmedNewName;
        sessionStorage.setItem("currentUser", JSON.stringify(u));
        localStorage.setItem("cmd_current_user", JSON.stringify(u));
      }
    }
  } catch (e) {
    console.warn("Could not update session branch info:", e);
  }

  // 9. Atomic commit to memoryCache, local storage, and Firestore
  const updatedData: AppData = {
    ...current,
    settings: finalSettings,
    members,
    attendance,
    transactions,
    outreachSessions,
    prayerSchedule,
    notifications,
  };

  // Notify live React state (App.tsx activeBranchId & currentUser) immediately
  if (typeof window !== "undefined") {
    try {
      window.dispatchEvent(
        new CustomEvent("branchRenamed", {
          detail: {
            oldBranchId,
            oldName: trimmedOldName,
            newName: trimmedNewName,
          },
        }),
      );
    } catch {
      // Ignore event dispatch errors
    }
  }

  await commitLocalAndSync(
    updatedData,
    {
      settings: finalSettings,
      members,
      attendance,
      transactions,
      outreachSessions,
      prayerSchedule,
      notifications,
    },
    { immediate: true },
  );
};

// Cascade Zone Renaming throughout the entire application and dependencies
export const renameZoneCascade = async (
  zoneId: string,
  oldZoneName: string,
  newZoneName: string,
  updatedSettings: AppSettings,
  actorName?: string
) => {
  const current = memoryCache || (await loadData());
  const trimmedNewName = newZoneName.trim();
  const trimmedOldName = oldZoneName.trim();

  if (!trimmedNewName || trimmedNewName === trimmedOldName) {
    await updateSettings(updatedSettings);
    return;
  }

  const isTargetZoneName = (val?: string): boolean => {
    if (!val) return false;
    return val.trim().toLowerCase() === trimmedOldName.toLowerCase();
  };

  const members = current.members.map((m) =>
    isTargetZoneName(m.zoneId) ? { ...m, zoneId: zoneId || trimmedNewName } : m
  );

  const updatedExistingNotifs = (current.notifications || []).map((n) =>
    isTargetZoneName(n.zoneId) ? { ...n, zoneId: zoneId || trimmedNewName } : n
  );

  const actor = actorName || getLoggedInActorName();
  const renameNotif: Notification = {
    id: crypto.randomUUID ? crypto.randomUUID() : `notif-${Date.now()}`,
    message: `Zone "${trimmedOldName}" was renamed to "${trimmedNewName}" across the organization`,
    type: "ORGANIZATION",
    zoneId: zoneId || trimmedNewName,
    branchId: "ALL",
    targetChurch: "ALL",
    actorName: actor,
    createdAt: new Date().toISOString(),
    isRead: false,
    read: false,
  };
  const notifications = [renameNotif, ...updatedExistingNotifs].slice(0, 150);

  const updatedData: AppData = {
    ...current,
    settings: updatedSettings,
    members,
    notifications,
  };

  await commitLocalAndSync(
    updatedData,
    {
      settings: updatedSettings,
      members,
      notifications,
    },
    { immediate: true },
  );
};

// Optimistic Notifications Operations
export const addNotification = async (notification: Notification) => {
  const current = memoryCache || (await loadData());
  const notifications = [notification, ...(current.notifications || [])].slice(0, 150);
  memoryCache = { ...current, notifications };
  saveLocalCache(memoryCache);
  notifySubscribers(memoryCache);
  await updateMainDoc({ notifications });
};

export const markNotificationRead = async (id: string) => {
  const current = memoryCache || (await loadData());
  const notifications = (current.notifications || []).map((n) =>
    n.id === id ? { ...n, isRead: true } : n
  );
  memoryCache = { ...current, notifications };
  saveLocalCache(memoryCache);
  notifySubscribers(memoryCache);
  await updateMainDoc({ notifications });
};

export const clearNotifications = async () => {
  const current = memoryCache || (await loadData());
  memoryCache = { ...current, notifications: [] };
  saveLocalCache(memoryCache);
  notifySubscribers(memoryCache);
  await updateMainDoc({ notifications: [] });
};

export const deleteNotification = async (id: string) => {
  const current = memoryCache || (await loadData());
  const notifications = (current.notifications || []).filter((n) => n.id !== id);
  memoryCache = { ...current, notifications };
  saveLocalCache(memoryCache);
  notifySubscribers(memoryCache);
  await updateMainDoc({ notifications });
};

// Optimistic Transactions Operations
export const saveTransactions = async (transactions: Transaction[]) => {
  const current = memoryCache || (await loadData());
  let trans = [...(current.transactions || [])];
  transactions.forEach((t) => {
    const idx = trans.findIndex((x) => x.id === t.id);
    if (idx >= 0) trans[idx] = t;
    else trans.push(t);
  });
  await commitLocalAndSync(
    { ...current, transactions: trans },
    { transactions: trans },
    { immediate: true },
  );
};

export const addTransaction = async (t: any) => {
  const current = memoryCache || (await loadData());
  const transactions = [...(current.transactions || []), t];
  await commitLocalAndSync(
    { ...current, transactions },
    { transactions },
    { immediate: true },
  );

  recordActivityNotification({
    message: `${t.type === "INCOME" ? "Income" : "Expense"} of GHS ${t.amount} recorded for "${t.description}"`,
    type: "TRANSACTION",
    branchId: t.branchId || "ALL",
    targetChurch: t.churchId || "ALL",
  }).catch(console.error);

  return { success: true, message: "" };
};

export const deleteTransaction = async (id: string) => {
  const current = memoryCache || (await loadData());
  const transactions = (current.transactions || []).filter((t) => t.id !== id);
  await commitLocalAndSync(
    { ...current, transactions },
    { transactions },
    { immediate: true },
  );
};

// Optimistic Outreach Operations
export const saveOutreachSession = async (session: OutreachSession) => {
  const current = memoryCache || (await loadData());
  const outreachSessions = [...(current.outreachSessions || [])];
  const idx = outreachSessions.findIndex((x) => x.id === session.id);
  const isNew = idx < 0;
  if (idx >= 0) outreachSessions[idx] = session;
  else outreachSessions.push(session);

  const sanitized: OutreachSession[] = JSON.parse(JSON.stringify(outreachSessions));
  const nextData: AppData = { ...current, outreachSessions: sanitized };
  await commitLocalAndSync(nextData, { outreachSessions: sanitized }, { immediate: true });
  emitCoherence("OUTREACH", "outreach_session_saved", memoryCache || nextData);

  recordActivityNotification({
    message: isNew
      ? `New outreach session scheduled (${session.sessionType || "Outreach"})`
      : `Outreach session updated: ${session.outcome || session.status || "Completed"}`,
    type: "OUTREACH",
    branchId: session.branchId || "ALL",
  }).catch(console.error);
};

export const saveOutreachSessions = async (sessions: OutreachSession[]) => {
  if (!sessions || sessions.length === 0) return;
  const current = memoryCache || (await loadData());
  const outreachSessions = [...(current.outreachSessions || [])];

  sessions.forEach((session) => {
    const idx = outreachSessions.findIndex((x) => x.id === session.id);
    if (idx >= 0) outreachSessions[idx] = session;
    else outreachSessions.push(session);
  });

  const sanitized: OutreachSession[] = JSON.parse(JSON.stringify(outreachSessions));
  const nextData: AppData = { ...current, outreachSessions: sanitized };
  await commitLocalAndSync(nextData, { outreachSessions: sanitized }, { immediate: true });
  emitCoherence("OUTREACH", "outreach_session_saved", memoryCache || nextData);
};

export const deleteOutreachSession = async (id: string) => {
  const current = memoryCache || (await loadData());
  const outreachSessions = (current.outreachSessions || []).filter((s) => s.id !== id);
  const sanitized: OutreachSession[] = JSON.parse(JSON.stringify(outreachSessions));
  const nextData: AppData = { ...current, outreachSessions: sanitized };
  await commitLocalAndSync(nextData, { outreachSessions: sanitized }, { immediate: true });
  emitCoherence("OUTREACH", "outreach_session_saved", memoryCache || nextData);
};

export const savePrayerSlot = async (slot: PrayerSlot) => {
  const current = memoryCache || (await loadData());
  const prayerSchedule = [...(current.prayerSchedule || [])];
  const normalizedSlot: PrayerSlot = {
    ...slot,
    isCompleted: Boolean(slot.isCompleted),
    durationMins: slot.isCompleted
      ? Number(slot.durationMins) > 0
        ? Number(slot.durationMins)
        : 30
      : 0,
    assignedMemberIds: Array.isArray(slot.assignedMemberIds)
      ? slot.assignedMemberIds
      : [],
  };
  const idx = prayerSchedule.findIndex((x) => x.id === normalizedSlot.id);
  const isNew = idx < 0;
  if (idx >= 0) prayerSchedule[idx] = normalizedSlot;
  else prayerSchedule.push(normalizedSlot);

  const sanitized: PrayerSlot[] = JSON.parse(JSON.stringify(prayerSchedule));
  const nextData: AppData = { ...current, prayerSchedule: sanitized };
  await commitLocalAndSync(nextData, { prayerSchedule: sanitized }, { immediate: true });
  emitCoherence("OUTREACH", "prayer_slot_saved", memoryCache || nextData);

  if (isNew || normalizedSlot.isCompleted) {
    recordActivityNotification({
      message: normalizedSlot.isCompleted
        ? `Prayer slot on ${normalizedSlot.dayOfWeek || normalizedSlot.date} marked completed (${normalizedSlot.durationMins}m)`
        : `Prayer slot scheduled for ${normalizedSlot.dayOfWeek || normalizedSlot.date}`,
      type: "PRAYER",
      branchId: normalizedSlot.branchId || "ALL",
    }).catch(console.error);
  }
};

export const savePrayerSlots = async (slots: PrayerSlot[]) => {
  if (!slots || slots.length === 0) return;
  const current = memoryCache || (await loadData());
  const prayerSchedule = [...(current.prayerSchedule || [])];

  slots.forEach((slot) => {
    const normalizedSlot: PrayerSlot = {
      ...slot,
      isCompleted: Boolean(slot.isCompleted),
      durationMins: slot.isCompleted
        ? Number(slot.durationMins) > 0
          ? Number(slot.durationMins)
          : 30
        : 0,
      assignedMemberIds: Array.isArray(slot.assignedMemberIds)
        ? slot.assignedMemberIds
        : [],
    };
    const idx = prayerSchedule.findIndex((x) => x.id === normalizedSlot.id);
    if (idx >= 0) prayerSchedule[idx] = normalizedSlot;
    else prayerSchedule.push(normalizedSlot);
  });

  const sanitized: PrayerSlot[] = JSON.parse(JSON.stringify(prayerSchedule));
  const nextData: AppData = { ...current, prayerSchedule: sanitized };
  await commitLocalAndSync(nextData, { prayerSchedule: sanitized }, { immediate: true });
  emitCoherence("OUTREACH", "prayer_slot_saved", memoryCache || nextData);

  const completedCount = slots.filter((s) => s.isCompleted).length;
  if (completedCount > 0) {
    recordActivityNotification({
      message: `${completedCount} prayer ${completedCount === 1 ? "slot" : "slots"} marked completed`,
      type: "PRAYER",
      branchId: slots[0]?.branchId || "ALL",
    }).catch(console.error);
  }
};

export const deletePrayerSlot = async (id: string) => {
  const current = memoryCache || (await loadData());
  const prayerSchedule = (current.prayerSchedule || []).filter((s) => s.id !== id);
  const sanitized: PrayerSlot[] = JSON.parse(JSON.stringify(prayerSchedule));
  const nextData: AppData = { ...current, prayerSchedule: sanitized };
  await commitLocalAndSync(nextData, { prayerSchedule: sanitized }, { immediate: true });
  emitCoherence("OUTREACH", "prayer_slot_saved", memoryCache || nextData);
};

export const clearAllData = async () => {
  memoryCache = null;
  localStorage.removeItem(CACHE_STORAGE_KEY);
};

export const importData = (_jsonData: string) => {
  return { success: false, message: "Use Firebase Console" };
};

export const verifyPasscode = async (name: string, passcode: string, isFast: boolean = false) => {
  try {
    let data = memoryCache || loadLocalCache();
    if (!data || (!isFast && typeof window !== "undefined" && navigator.onLine !== false)) {
      try {
        data = await loadData(!isFast);
      } catch {
        data = memoryCache || loadLocalCache() || parseAppDataDoc({});
      }
    }
    const cleanName = name.trim().toLowerCase();
    // Ministerial titles (Pastor, Rev., Bishop) are for display/reporting only, not login
    if (/^(?:bishop|rev\.?|pastor)\s+/i.test(cleanName)) {
      return {
        success: false,
        message: "Sign in with your name only, without Pastor, Rev., or Bishop.",
        member: null as any,
      };
    }

    const stripTitle = (n: string) =>
      n.trim().replace(/^(?:bishop|rev\.?|pastor)\s+/i, "").trim().toLowerCase();

    const member = (data.members || []).find(
      (m) => m.name.trim().toLowerCase() === cleanName || stripTitle(m.name) === cleanName
    );

    if (member && member.passcode) {
      let isValid = false;
      if (member.passcode === passcode) {
        isValid = true;
      } else {
        isValid = await verifyHash(passcode, member.passcode);
      }

      if (isValid) {
        return { success: true, member, message: "" };
      }
    }
    return { success: false, message: "Invalid credentials.", member: null as any };
  } catch (e) {
    return { success: false, message: "Error verifying credentials.", member: null as any };
  }
};

export const hashPasscode = async (passcode: string) => {
  return await createHash(passcode);
};

export const updateTargets = async (targets: any) => {
  const current = memoryCache || (await loadData());
  await commitLocalAndSync(
    { ...current, targets },
    { targets },
    { immediate: true },
  );
};

export const generateOutreachSchedule = async (targetMembers: any[], dates: string[], teacherId?: string) => {
  try {
    const data = memoryCache || (await loadData());
    const existingSessions = data.outreachSessions || [];

    // Strictly filter to active, inconsistent, and not active members only (role = Member)
    const eligibleMembers = targetMembers.filter(
      (m) =>
        (m.type === MemberType.MEMBER || (m.type as string) === "Member") &&
        !isStaffOrTeacher(m) &&
        !isFnfOrVisitor(m) &&
        (m.status === MemberStatus.ACTIVE ||
          m.status === MemberStatus.INCONSISTENT ||
          m.status === MemberStatus.NOT_ACTIVE)
    );

    if (eligibleMembers.length === 0) {
      return { success: false, message: "No active, inconsistent, or not active members available to assign for visitation." };
    }

    const visitCounts = new Map<string, number>();
    eligibleMembers.forEach((m) => visitCounts.set(m.id, 0));

    // Count both completed visits and pending scheduled assignments for continuous rotation
    existingSessions.forEach((s) => {
      if (s.sessionType === "VISITATION" || s.sessionType === "VISIT" || !s.sessionType) {
        const idsToCount =
          s.status === "COMPLETED"
            ? s.visitedMemberIds || []
            : s.assignedMemberIds || [];
        idsToCount.forEach((id) => {
          if (visitCounts.has(id)) {
            visitCounts.set(id, visitCounts.get(id)! + 1);
          }
        });
      }
    });

    const usedInCycle = new Set<string>();
    const newSessions: OutreachSession[] = [];

    for (const dateStr of dates) {
      // Reset cycle if fewer than 4 unused members remain so everyone gets included before anyone repeats
      const unusedCount = eligibleMembers.filter((m) => !usedInCycle.has(m.id)).length;
      if (unusedCount === 0) {
        usedInCycle.clear();
      }

      const sortedMembers = [...eligibleMembers].sort((a, b) => {
        const aUsed = usedInCycle.has(a.id) ? 1 : 0;
        const bUsed = usedInCycle.has(b.id) ? 1 : 0;
        if (aUsed !== bUsed) return aUsed - bUsed;
        const cDiff = (visitCounts.get(a.id) || 0) - (visitCounts.get(b.id) || 0);
        if (cDiff !== 0) return cDiff;
        return a.name.localeCompare(b.name);
      });

      const batchSize = Math.min(4, eligibleMembers.length);
      const selectedMembers = sortedMembers.slice(0, batchSize);
      const selectedIds: string[] = selectedMembers.map((m) => m.id);

      selectedIds.forEach((id) => {
        usedInCycle.add(id);
        visitCounts.set(id, (visitCounts.get(id) || 0) + 1);
      });

      const sessionObj: OutreachSession = {
        id: crypto.randomUUID(),
        date: dateStr,
        status: "PENDING",
        sessionType: "VISITATION",
        assignedMemberIds: selectedIds,
        visitedMemberIds: [],
        branchId: eligibleMembers[0]?.branchId || eligibleMembers[0]?.assignedChurch || "ALL",
      };
      if (teacherId) {
        sessionObj.teacherId = teacherId;
        sessionObj.completedBy = teacherId;
      }
      newSessions.push(sessionObj);
    }

    const updatedSessions: OutreachSession[] = JSON.parse(
      JSON.stringify([...existingSessions, ...newSessions])
    );
    const updated = { ...data, outreachSessions: updatedSessions };
    await commitLocalAndSync(
      updated,
      { outreachSessions: updatedSessions },
      { immediate: true },
    );
    return {
      success: true,
      data: updatedSessions,
      message: "Generated visitation schedule successfully!",
    };
  } catch (err) {
    console.error(err);
    return { success: false, message: "Failed to generate schedule." };
  }
};

export const generatePrayerSchedule = async (prayerWeek: Date, targetMembers: Member[], teacherId?: string) => {
  try {
    const data = memoryCache || (await loadData());
    const existingSchedule = data.prayerSchedule || [];

    const newSlots: PrayerSlot[] = [];

    // Strictly filter to active, inconsistent, and not active members only (role = Member)
    const eligibleMembers = targetMembers.filter(
      (m) =>
        (m.type === MemberType.MEMBER || (m.type as string) === "Member") &&
        !isStaffOrTeacher(m) &&
        !isFnfOrVisitor(m) &&
        (m.status === MemberStatus.ACTIVE ||
          m.status === MemberStatus.INCONSISTENT ||
          m.status === MemberStatus.NOT_ACTIVE)
    );

    if (eligibleMembers.length === 0) {
      return { success: false, message: "No active, inconsistent, or not active members available to generate prayer schedule." };
    }

    const prayerCounts = new Map<string, number>();
    eligibleMembers.forEach((m) => prayerCounts.set(m.id, 0));

    // Count both completed and pending scheduled appearances so every allocated Member child is continuously rotated
    existingSchedule.forEach((s) => {
      (s.assignedMemberIds || []).forEach((id) => {
        if (prayerCounts.has(id)) {
          const weight = s.isCompleted ? 2 : 1;
          prayerCounts.set(id, (prayerCounts.get(id) || 0) + weight);
        }
      });
    });

    const usedInCycle = new Set<string>();

    for (let i = 0; i < 5; i++) {
      const slotDate = new Date(prayerWeek);
      slotDate.setDate(slotDate.getDate() + i);
      const dateStr = slotDate.toISOString().split("T")[0];
      const dayOfWeek = slotDate.toLocaleDateString("en-GB", { weekday: "long" });

      const unusedCount = eligibleMembers.filter((m) => !usedInCycle.has(m.id)).length;
      if (unusedCount === 0) {
        usedInCycle.clear();
      }

      const sortedMembers = [...eligibleMembers].sort((a, b) => {
        const aUsed = usedInCycle.has(a.id) ? 1 : 0;
        const bUsed = usedInCycle.has(b.id) ? 1 : 0;
        if (aUsed !== bUsed) return aUsed - bUsed;
        const cDiff = (prayerCounts.get(a.id) || 0) - (prayerCounts.get(b.id) || 0);
        if (cDiff !== 0) return cDiff;
        return a.name.localeCompare(b.name);
      });

      const batchSize = Math.min(4, eligibleMembers.length);
      const selectedMembers = sortedMembers.slice(0, batchSize);
      const selectedIds: string[] = selectedMembers.map((m) => m.id);

      selectedIds.forEach((id) => {
        usedInCycle.add(id);
        prayerCounts.set(id, (prayerCounts.get(id) || 0) + 1);
      });

      const slotObj: PrayerSlot = {
        id: crypto.randomUUID(),
        date: dateStr,
        dayOfWeek: dayOfWeek,
        isCompleted: false,
        assignedMemberIds: selectedIds,
        durationMins: 0,
        branchId: eligibleMembers[0]?.branchId || eligibleMembers[0]?.assignedChurch || "ALL",
      };
      if (teacherId) {
        slotObj.teacherId = teacherId;
      }
      newSlots.push(slotObj);
    }

    const updatedSchedule: PrayerSlot[] = JSON.parse(
      JSON.stringify([...existingSchedule, ...newSlots])
    );
    const updated = { ...data, prayerSchedule: updatedSchedule };
    await commitLocalAndSync(
      updated,
      { prayerSchedule: updatedSchedule },
      { immediate: true },
    );

    return {
      success: true,
      data: updatedSchedule,
      message: "Generated weekly prayer schedule successfully!",
    };
  } catch (err) {
    console.error(err);
    return { success: false, message: "Failed to generate schedule." };
  }
};

export const authenticateUser = async (_u: string, _p: string) => {
  return { success: true, member: null as any, message: "" };
};
