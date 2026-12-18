import {
  AppData,
  Member,
  MemberStatus,
  MemberType,
  isFnfMember,
  isVisitorMember,
} from "../types";
import {
  getEffectiveStatusAutomationConfig,
  getMemberVacationPeriods,
  isDateInMemberVacation,
} from "./storageService";
import {
  matchesScope,
  isStaffOrTeacher,
  formatMemberDisplayName,
} from "../lib/teacherDivision";
import {
  formatLocalDate,
  isSundayAttendance,
  isBirthdayThisWeek,
} from "../lib/dateUtils";
import { isDemoMode } from "./demoData";

export type RetentionRiskPriority = "HIGH" | "MEDIUM" | "WATCH";

export type RetentionSignalType =
  | "STREAK_BREAK"
  | "POST_VACATION_DRIFT"
  | "SIBLING_CO_ABSENCE"
  | "FIRST_TIMER_AT_RISK"
  | "APPROACHING_THRESHOLD";

export type PastoralScenario =
  | "MISSED_STREAK"
  | "FIRST_TIMER_WELCOME"
  | "POST_VACATION"
  | "SIBLING_CHECKIN"
  | "BIRTHDAY_GREETING";

export type PastoralTone = "WARM" | "CONCISE" | "PRAYERFUL";

export interface RetentionRiskAlert {
  member: Member;
  riskScore: number; // 0..100
  priority: RetentionRiskPriority;
  consecutiveMissedSundays: number;
  lastPresentDate: string | null;
  signals: Array<{ type: RetentionSignalType; label: string }>;
  recommendedAction: string;
  defaultScenario: PastoralScenario;
  assignedShepherdName: string;
  siblingNames: string[];
  isBirthdayWeek: boolean;
}

const getRecentPastSundays = (count: number, refDate: Date = new Date()): string[] => {
  const result: string[] = [];
  const d = new Date(refDate);
  d.setHours(0, 0, 0, 0);
  // Move back to the most recent Sunday (including today if Sunday)
  d.setDate(d.getDate() - d.getDay());
  for (let i = 0; i < count; i++) {
    result.push(formatLocalDate(d));
    d.setDate(d.getDate() - 7);
  }
  return result; // Most recent Sunday first
};

/**
 * Deterministic, offline-capable Early-Warning Retention Radar.
 * Identifies children showing early drop-off signals BEFORE they hit
 * the 8-Sunday Inconsistent or 15-Sunday Not Active automation thresholds.
 */
export const computeRetentionRadarAlerts = (params: {
  data: AppData;
  activeChurch: string;
  activeBranchId?: string;
  currentUser?: Member | null;
}): RetentionRiskAlert[] => {
  const { data, activeChurch, activeBranchId = "ALL", currentUser } = params;
  const members = data.members || [];
  const attendance = data.attendance || [];
  const autoCfg = getEffectiveStatusAutomationConfig(data.settings);
  const todayStr = formatLocalDate(new Date());

  // Build lookup of shepherds by id
  const shepherdById = new Map<string, Member>();
  members.forEach((m) => {
    if (isStaffOrTeacher(m)) shepherdById.set(m.id, m);
  });

  // Determine whether current user is a shepherd scoped to their assigned children or church
  const isRegularShepherd =
    currentUser?.role === "TEACHER" || currentUser?.role === "VOLUNTEER";

  // Gather scoped non-archived children
  const scopedChildren = members.filter((m) => {
    if (isStaffOrTeacher(m)) return false;
    if (m.status === MemberStatus.ARCHIVED || m.status === MemberStatus.TRANSFERRED) {
      return false;
    }
    if (!matchesScope(m, activeBranchId, data.settings?.organization, members)) {
      return false;
    }
    if (activeChurch && activeChurch !== "CM" && activeChurch !== "All") {
      if (m.assignedChurch !== activeChurch) return false;
    }
    if (isRegularShepherd && currentUser?.id) {
      const assignedIds = members.some(
        (child) => child.assignedTeacherId === currentUser.id,
      );
      if (assignedIds && m.assignedTeacherId !== currentUser.id) {
        return false;
      }
    }
    return true;
  });

  if (scopedChildren.length === 0) return [];

  // Map memberId -> sorted set of Sunday attendance dates (ascending)
  const presentDatesByMember = new Map<string, Set<string>>();
  attendance.forEach((rec) => {
    if (!rec.date || !isSundayAttendance(rec)) return;
    const dt = rec.date.split("T")[0];
    (rec.presentMemberIds || []).forEach((mid) => {
      if (!presentDatesByMember.has(mid)) presentDatesByMember.set(mid, new Set());
      presentDatesByMember.get(mid)!.add(dt);
    });
  });

  const recent16Sundays = getRecentPastSundays(16);
  const recent8Sundays = recent16Sundays.slice(0, 8);

  // Compute consecutive non-vacation missed Sundays for each scoped child
  const consecutiveMissedMap = new Map<string, number>();
  const lastPresentMap = new Map<string, string | null>();
  const totalPresentCountMap = new Map<string, number>();

  scopedChildren.forEach((child) => {
    const presentSet = presentDatesByMember.get(child.id) || new Set<string>();
    const sortedDates = Array.from(presentSet).sort();
    const lastPresent = sortedDates.length > 0 ? sortedDates[sortedDates.length - 1] : null;
    lastPresentMap.set(child.id, lastPresent);
    totalPresentCountMap.set(child.id, sortedDates.length);

    let missed = 0;
    for (const sun of recent16Sundays) {
      if (lastPresent && sun <= lastPresent) break;
      if (!lastPresent) {
        const joinedClean = (child.joinedDate || "").split("T")[0];
        if (joinedClean && sun < joinedClean) break;
      }
      if (isDateInMemberVacation(child, sun)) continue;
      if (presentSet.has(sun)) break;
      missed++;
    }
    consecutiveMissedMap.set(child.id, missed);
  });

  // Group siblings by householdId to detect household co-absences
  const householdGroups = new Map<string, Member[]>();
  scopedChildren.forEach((c) => {
    if (c.householdId) {
      if (!householdGroups.has(c.householdId)) householdGroups.set(c.householdId, []);
      householdGroups.get(c.householdId)!.push(c);
    }
  });

  const alerts: RetentionRiskAlert[] = [];

  scopedChildren.forEach((child) => {
    // Skip children who are currently on an active excused vacation today
    if (isDateInMemberVacation(child, todayStr)) return;

    const presentSet = presentDatesByMember.get(child.id) || new Set<string>();
    const consecutiveMissed = consecutiveMissedMap.get(child.id) || 0;
    const lastPresent = lastPresentMap.get(child.id) || null;
    const totalPresent = totalPresentCountMap.get(child.id) || 0;
    const isVisitor = isVisitorMember(child, data.settings) || child.type === MemberType.VISITOR;
    const isFnf = isFnfMember(child, data.settings);

    const signals: Array<{ type: RetentionSignalType; label: string }> = [];
    let score = 0;

    // 1. First Timer Drop-Off Risk (caught before hitting 5-Sunday Inconsistent rule)
    if (isVisitor && totalPresent <= 1 && consecutiveMissed >= 2) {
      signals.push({
        type: "FIRST_TIMER_AT_RISK",
        label: `First Timer missed ${consecutiveMissed} Sundays since visit`,
      });
      score += consecutiveMissed >= 4 ? 52 : 38;
    }

    // 2. Sudden Streak Break (regular attendee in last 8 Sundays who missed 2+ in a row)
    const attendedInLast8 = recent8Sundays.filter((d) => presentSet.has(d)).length;
    if (!isVisitor && attendedInLast8 >= 3 && consecutiveMissed >= 2 && consecutiveMissed < autoCfg.memberMissedInconsistent) {
      signals.push({
        type: "STREAK_BREAK",
        label: `Regular attendee missed ${consecutiveMissed} straight Sundays`,
      });
      score += consecutiveMissed >= 4 ? 44 : 30;
    }

    // 3. Post-Vacation Non-Return
    const vacations = getMemberVacationPeriods(child);
    const endedRecently = vacations
      .filter((v) => v.endDate && v.endDate < todayStr)
      .sort((a, b) => b.endDate.localeCompare(a.endDate))[0];

    if (endedRecently && consecutiveMissed >= 2) {
      const hasReturnedSinceVac = lastPresent && lastPresent > endedRecently.endDate;
      if (!hasReturnedSinceVac) {
        signals.push({
          type: "POST_VACATION_DRIFT",
          label: `Has not returned since vacation ended (${endedRecently.endDate})`,
        });
        score += 36;
      }
    }

    // 4. Sibling / Household Co-Absence
    const siblings = child.householdId
      ? (householdGroups.get(child.householdId) || []).filter((s) => s.id !== child.id)
      : [];
    if (siblings.length > 0 && consecutiveMissed >= 2) {
      const allSiblingsAlsoMissed = siblings.every(
        (s) => (consecutiveMissedMap.get(s.id) || 0) >= 2,
      );
      if (allSiblingsAlsoMissed) {
        signals.push({
          type: "SIBLING_CO_ABSENCE",
          label: `Entire household (${siblings.length + 1} children) absent ${consecutiveMissed}+ Sundays`,
        });
        score += 32;
      }
    }

    // 5. Approaching Inconsistent or Not Active Threshold
    const inconsistentLimit = isVisitor
      ? autoCfg.firstTimerMissedInconsistent
      : autoCfg.memberMissedInconsistent;
    const inactiveLimit = autoCfg.memberMissedNotActive;

    if (
      consecutiveMissed >= Math.max(3, inconsistentLimit - 2) &&
      consecutiveMissed < inactiveLimit
    ) {
      const nearInactive = consecutiveMissed >= inactiveLimit - 3;
      signals.push({
        type: "APPROACHING_THRESHOLD",
        label: nearInactive
          ? `${consecutiveMissed}/${inactiveLimit} missed — nearing Not Active`
          : `${consecutiveMissed}/${inconsistentLimit} missed — nearing Inconsistent`,
      });
      score += nearInactive ? 45 : 28;
    } else if (
      consecutiveMissed >= 3 &&
      signals.length === 0 &&
      (isFnf || child.status === MemberStatus.INCONSISTENT)
    ) {
      signals.push({
        type: "STREAK_BREAK",
        label: `Missed ${consecutiveMissed} consecutive Sundays`,
      });
      score += 24;
    }

    if (signals.length === 0) return;

    const finalScore = Math.min(100, score);
    const priority: RetentionRiskPriority =
      finalScore >= 60 || consecutiveMissed >= inconsistentLimit
        ? "HIGH"
        : finalScore >= 35
          ? "MEDIUM"
          : "WATCH";

    const defaultScenario: PastoralScenario = signals.some((s) => s.type === "FIRST_TIMER_AT_RISK")
      ? "FIRST_TIMER_WELCOME"
      : signals.some((s) => s.type === "POST_VACATION_DRIFT")
        ? "POST_VACATION"
        : signals.some((s) => s.type === "SIBLING_CO_ABSENCE")
          ? "SIBLING_CHECKIN"
          : "MISSED_STREAK";

    const recommendedAction =
      defaultScenario === "FIRST_TIMER_WELCOME"
        ? "Send a warm First Timer follow-up and invite back this Sunday."
        : defaultScenario === "POST_VACATION"
          ? "Welcome the family back from break and confirm return date."
          : defaultScenario === "SIBLING_CHECKIN"
            ? "Reach out to the parent once for the whole household."
            : priority === "HIGH"
              ? "Prioritize a parent call or home visit before Sunday."
              : "Send a brief encouraging WhatsApp check-in.";

    const assignedShepherd = child.assignedTeacherId
      ? shepherdById.get(child.assignedTeacherId)
      : undefined;

    alerts.push({
      member: child,
      riskScore: finalScore,
      priority,
      consecutiveMissedSundays: consecutiveMissed,
      lastPresentDate: lastPresent,
      signals,
      recommendedAction,
      defaultScenario,
      assignedShepherdName: assignedShepherd
        ? formatMemberDisplayName(assignedShepherd)
        : "Unassigned",
      siblingNames: siblings.map((s) => s.name),
      isBirthdayWeek: isBirthdayThisWeek(child.birthDate),
    });
  });

  // Highest risk first, then most missed Sundays, then alphabetical
  return alerts.sort((a, b) => {
    if (b.riskScore !== a.riskScore) return b.riskScore - a.riskScore;
    if (b.consecutiveMissedSundays !== a.consecutiveMissedSundays) {
      return b.consecutiveMissedSundays - a.consecutiveMissedSundays;
    }
    return a.member.name.localeCompare(b.member.name);
  });
};

/**
 * Local Offline-Ready Pastoral Message Templates using safe placeholders.
 * Placeholders are hydrated strictly in the browser so minors' PII never leaves the device.
 */
export const getLocalPastoralTemplate = (
  scenario: PastoralScenario,
  tone: PastoralTone,
  missedCount = 2,
): string => {
  const templates: Record<PastoralScenario, Record<PastoralTone, string>> = {
    MISSED_STREAK: {
      WARM: `Hello [Parent], warm greetings from [Church] Children's Ministry! We have missed seeing [Child] over the past ${missedCount} Sundays and just wanted to check in to make sure your family is doing well. We look forward to welcoming [Child] back this Sunday! — [Shepherd]`,
      CONCISE: `Hi [Parent], greetings from [Church]! We noticed [Child] has been away for ${missedCount} Sundays and wanted to check that all is well. Hope to see [Child] this Sunday! — [Shepherd]`,
      PRAYERFUL: `Dear [Parent], grace and peace from [Church] Children's Ministry. We have missed [Child] over the last ${missedCount} Sundays and are lifting your family up in prayer. Please let us know if there is any way we can pray with or support you. Looking forward to seeing [Child] soon! — [Shepherd]`,
    },
    FIRST_TIMER_WELCOME: {
      WARM: `Hello [Parent], thank you so much for bringing [Child] to [Church] Children's Ministry! It was a joy having [Child] with us. We would love to welcome [Child] back this Sunday for another uplifting time of fellowship and learning. — [Shepherd]`,
      CONCISE: `Hi [Parent], it was wonderful hosting [Child] at [Church]! We would love to see [Child] again this Sunday. Feel free to reach out if you have any questions. — [Shepherd]`,
      PRAYERFUL: `Dear [Parent], we thank God for bringing [Child] to [Church] Children's Ministry! We are praying blessings over [Child] and your household, and we warmly invite [Child] to join us again this Sunday. — [Shepherd]`,
    },
    POST_VACATION: {
      WARM: `Hello [Parent], we hope your family had a refreshing break! Now that your vacation period has wrapped up, we wanted to warmly welcome [Child] back to [Church] Children's Ministry this Sunday. We have missed [Child]! — [Shepherd]`,
      CONCISE: `Hi [Parent], hope you had a restful break! We look forward to welcoming [Child] back to [Church] this Sunday. — [Shepherd]`,
      PRAYERFUL: `Dear [Parent], praying your family returned safely and refreshed from your time away. We have been keeping [Child] in our prayers and would be delighted to welcome [Child] back to [Church] this Sunday! — [Shepherd]`,
    },
    SIBLING_CHECKIN: {
      WARM: `Hello [Parent], warm greetings from [Church] Children's Ministry! We have missed seeing [Child] and the children over the past ${missedCount} Sundays and wanted to check in on the whole family. We hope everyone is doing great and look forward to seeing you all this Sunday! — [Shepherd]`,
      CONCISE: `Hi [Parent], greetings from [Church]! We missed [Child] and the children for the last ${missedCount} Sundays and wanted to check that the family is well. Hope to see them this Sunday! — [Shepherd]`,
      PRAYERFUL: `Dear [Parent], grace and peace to your household from [Church] Children's Ministry. We have missed [Child] and the children over the last ${missedCount} Sundays and are praying God's strength and blessing over your entire home. Let us know how we can support you! — [Shepherd]`,
    },
    BIRTHDAY_GREETING: {
      WARM: `Happy Birthday to [Child]! Warmest wishes from all of us at [Church] Children's Ministry. We are so grateful for the joy [Child] brings every Sunday and wish [Child] a wonderful year ahead! — [Shepherd]`,
      CONCISE: `Happy Birthday [Child]! Wishing [Child] a joyful new year from everyone at [Church] Children's Ministry! — [Shepherd]`,
      PRAYERFUL: `Happy Birthday [Child]! From all of us at [Church] Children's Ministry, we pray God's wisdom, grace, protection, and joy over [Child] in this new year of life. May [Child] continue to grow strong in faith! — [Shepherd]`,
    },
  };

  return templates[scenario]?.[tone] || templates.MISSED_STREAK.WARM;
};

/**
 * Locally hydrates safe placeholders inside the browser.
 * Real names never touch external APIs.
 */
export const hydratePastoralTemplate = (
  template: string,
  context: {
    childName: string;
    siblingNames?: string[];
    churchLabel: string;
    shepherdName: string;
  },
): string => {
  const firstChild = (context.childName || "your child").trim().split(/\s+/)[0];
  const childPhrase =
    context.siblingNames && context.siblingNames.length > 0
      ? [
          firstChild,
          ...context.siblingNames.map((n) => n.trim().split(/\s+/)[0]),
        ].join(" and ")
      : firstChild;

  return template
    .replace(/\[Parent\]/gi, "Parent/Guardian")
    .replace(/\[Child\]/gi, childPhrase)
    .replace(/\[Church\]/gi, context.churchLabel || "Children's Ministry")
    .replace(/\[Shepherd\]/gi, context.shepherdName || "Children's Ministry Team");
};

/**
 * Calls the server-side Zero-PII Gemini pastoral message drafter.
 * Sends ONLY abstract scenario, tone, church code, and missed count — ZERO names or phone numbers.
 * Automatically falls back to local templates if offline or in Demo Mode.
 */
export const requestZeroPiiAiPastoralTemplate = async (params: {
  scenario: PastoralScenario;
  tone: PastoralTone;
  churchCode: string;
  missedCount: number;
  isSiblingGroup: boolean;
}): Promise<{ template: string; source: "ai" | "local" }> => {
  const fallback = getLocalPastoralTemplate(params.scenario, params.tone, params.missedCount);

  if (isDemoMode() || (typeof navigator !== "undefined" && navigator.onLine === false)) {
    return { template: fallback, source: "local" };
  }

  try {
    const res = await fetch("/api/draft-pastoral-message", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scenario: params.scenario,
        tone: params.tone,
        churchCode: params.churchCode,
        missedCount: Math.max(0, Math.min(52, Math.round(params.missedCount))),
        isSiblingGroup: Boolean(params.isSiblingGroup),
      }),
    });

    if (!res.ok) {
      return { template: fallback, source: "local" };
    }
    const payload = await res.json();
    if (typeof payload?.template === "string" && payload.template.trim().length > 20) {
      return { template: payload.template.trim(), source: "ai" };
    }
    return { template: fallback, source: "local" };
  } catch {
    return { template: fallback, source: "local" };
  }
};

/**
 * Formats a phone number cleanly into WhatsApp click-to-chat URL.
 */
export const buildWhatsAppShareUrl = (phone: string | undefined, message: string): string | null => {
  const digits = (phone || "").replace(/[^\d]/g, "");
  if (!digits || digits.length < 7) return null;
  // Convert local 10-digit Ghana numbers starting with 0 (e.g. 024...) to 233... if applicable
  const normalized = digits.length === 10 && digits.startsWith("0") ? `233${digits.slice(1)}` : digits;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
};
