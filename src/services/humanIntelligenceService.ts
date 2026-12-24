import {
  AppData,
  AppSettings,
  HumanIntelligenceConfig,
  Member,
  MemberStatus,
  MemberType,
  isFnfMember,
  isVisitorMember,
} from "../types";
import {
  computeChildYearlyAttendance,
  getMemberVacationPeriods,
  isDateInMemberVacation,
} from "./storageService";
import { computeRetentionRadarAlerts } from "./retentionRadarService";
import {
  matchesScope,
  isStaffOrTeacher,
  formatMemberDisplayName,
  getChurchAgeRule,
  getBranchDisplayName,
  isAdminAccount,
} from "../lib/teacherDivision";
import {
  formatLocalDate,
  isBirthdayThisWeek,
  isSundayAttendance,
  extractBirthMonthDay,
} from "../lib/dateUtils";

export const getEffectiveHumanIntelligenceConfig = (
  settings?: AppSettings,
): HumanIntelligenceConfig => {
  const curYear = new Date().getFullYear();
  const hi = settings?.humanIntelligence;
  return {
    pastoralCare: {
      enableSundayBrief: hi?.pastoralCare?.enableSundayBrief !== false,
      briefGreetingTitle:
        hi?.pastoralCare?.briefGreetingTitle || "Sunday Morning Shepherd Brief",
      showBirthdaysInBrief: hi?.pastoralCare?.showBirthdaysInBrief !== false,
      showReturningFromVacation: hi?.pastoralCare?.showReturningFromVacation !== false,
      showFirstTimersExpected: hi?.pastoralCare?.showFirstTimersExpected !== false,
      showMissedCheckIns: hi?.pastoralCare?.showMissedCheckIns !== false,
      enableJourneyTimeline: hi?.pastoralCare?.enableJourneyTimeline !== false,
      enableBurnoutGuard: hi?.pastoralCare?.enableBurnoutGuard !== false,
      maxChildrenPerShepherd: hi?.pastoralCare?.maxChildrenPerShepherd ?? 12,
      maxHighRiskPerShepherd: hi?.pastoralCare?.maxHighRiskPerShepherd ?? 4,
      shepherdMissedAlertCount: hi?.pastoralCare?.shepherdMissedAlertCount ?? 3,
    },
    sundayOps: {
      enablePickupPass: hi?.sundayOps?.enablePickupPass !== false,
      pickupPassChurches:
        hi?.sundayOps?.pickupPassChurches && hi.sundayOps.pickupPassChurches.length > 0
          ? hi.sundayOps.pickupPassChurches
          : ["I", "K"],
      pickupCodePrefix: hi?.sundayOps?.pickupCodePrefix || "",
      enableVoiceCheckIn: hi?.sundayOps?.enableVoiceCheckIn !== false,
    },
    familyAndTransitions: {
      enableParentSnapshot: hi?.familyAndTransitions?.enableParentSnapshot !== false,
      weeklyLessonTheme:
        hi?.familyAndTransitions?.weeklyLessonTheme || "Walking in God's Love and Faithfulness",
      weeklyMemoryVerse:
        hi?.familyAndTransitions?.weeklyMemoryVerse ||
        "Proverbs 22:6 — Train up a child in the way he should go.",
      weeklyParentNote:
        hi?.familyAndTransitions?.weeklyParentNote ||
        "Thank you for partnering with us in nurturing your child's faith. We look forward to seeing you this Sunday!",
      enableTransitionHandoff: hi?.familyAndTransitions?.enableTransitionHandoff !== false,
      requirePhotoConsent: hi?.familyAndTransitions?.requirePhotoConsent === true,
    },
    leadershipForesight: {
      enableAskCmd: hi?.leadershipForesight?.enableAskCmd !== false,
      enableYoyFunnel: hi?.leadershipForesight?.enableYoyFunnel !== false,
      compareBaseYear: hi?.leadershipForesight?.compareBaseYear ?? curYear - 1,
      compareTargetYear: hi?.leadershipForesight?.compareTargetYear ?? curYear,
    },
  };
};

// =========================================================================
// 1. EMPATHETIC PASTORAL INTELLIGENCE: SUNDAY BRIEF, JOURNEY, BURNOUT GUARD
// =========================================================================

export interface SundayMorningBrief {
  birthdaysThisWeek: Member[];
  returningFromVacation: Array<{ member: Member; endedOn: string }>;
  expectedFirstTimers: Member[];
  missedCheckIns: Array<{ member: Member; missedCount: number; reason: string }>;
  totalHighlights: number;
}

export const computeSundayMorningBrief = (params: {
  data: AppData;
  activeChurch: string;
  activeBranchId?: string;
  currentUser?: Member | null;
}): SundayMorningBrief => {
  const { data, activeChurch, activeBranchId = "ALL", currentUser } = params;
  const cfg = getEffectiveHumanIntelligenceConfig(data.settings).pastoralCare;
  const members = data.members || [];
  const today = new Date();
  const todayStr = formatLocalDate(today);
  const fourteenDaysAgo = new Date(today);
  fourteenDaysAgo.setDate(today.getDate() - 14);
  const fourteenDaysAgoStr = formatLocalDate(fourteenDaysAgo);

  const isRegularShepherd =
    currentUser?.role === "TEACHER" || currentUser?.role === "VOLUNTEER";
  const hasAssignedChildren =
    isRegularShepherd &&
    currentUser?.id &&
    members.some((m) => m.assignedTeacherId === currentUser.id);

  const scopedChildren = members.filter((m) => {
    if (isStaffOrTeacher(m)) return false;
    if (m.status === MemberStatus.ARCHIVED || m.status === MemberStatus.TRANSFERRED) return false;
    if (!matchesScope(m, activeBranchId, data.settings?.organization, members)) return false;
    if (activeChurch && activeChurch !== "CM" && activeChurch !== "All") {
      if (m.assignedChurch !== activeChurch) return false;
    }
    if (hasAssignedChildren && m.assignedTeacherId !== currentUser?.id) return false;
    return true;
  });

  const birthdaysThisWeek = cfg.showBirthdaysInBrief
    ? scopedChildren.filter((m) => isBirthdayThisWeek(m.birthDate, today))
    : [];

  const returningFromVacation: Array<{ member: Member; endedOn: string }> = [];
  if (cfg.showReturningFromVacation) {
    scopedChildren.forEach((m) => {
      if (isDateInMemberVacation(m, todayStr)) return;
      const endedRecent = getMemberVacationPeriods(m)
        .filter((v) => v.endDate && v.endDate >= fourteenDaysAgoStr && v.endDate < todayStr)
        .sort((a, b) => b.endDate.localeCompare(a.endDate))[0];
      if (endedRecent) {
        returningFromVacation.push({ member: m, endedOn: endedRecent.endDate });
      }
    });
  }

  const expectedFirstTimers = cfg.showFirstTimersExpected
    ? scopedChildren.filter((m) => {
        const isVis = isVisitorMember(m, data.settings) || m.type === MemberType.VISITOR;
        if (!isVis) return false;
        const joined = (m.joinedDate || "").split("T")[0];
        return !joined || joined >= fourteenDaysAgoStr;
      })
    : [];

  const radarAlerts = cfg.showMissedCheckIns
    ? computeRetentionRadarAlerts({
        data,
        activeChurch,
        activeBranchId,
        currentUser,
      })
    : [];

  const missedCheckIns = radarAlerts.slice(0, 6).map((a) => ({
    member: a.member,
    missedCount: a.consecutiveMissedSundays,
    reason: a.signals[0]?.label || `Missed ${a.consecutiveMissedSundays} Sundays`,
  }));

  return {
    birthdaysThisWeek,
    returningFromVacation,
    expectedFirstTimers,
    missedCheckIns,
    totalHighlights:
      birthdaysThisWeek.length +
      returningFromVacation.length +
      expectedFirstTimers.length +
      missedCheckIns.length,
  };
};

export interface ShepherdWellbeingAlert {
  shepherd: Member;
  assignedChildrenCount: number;
  highRiskFollowUpCount: number;
  recentMissedSundays: number;
  supportReasons: string[];
  careSuggestion: string;
}

export const computeShepherdWellbeingInsights = (params: {
  data: AppData;
  activeChurch: string;
  activeBranchId?: string;
}): ShepherdWellbeingAlert[] => {
  const { data, activeChurch, activeBranchId = "ALL" } = params;
  const cfg = getEffectiveHumanIntelligenceConfig(data.settings).pastoralCare;
  if (!cfg.enableBurnoutGuard) return [];

  const members = data.members || [];
  const attendance = data.attendance || [];

  const scopedShepherds = members.filter((m) => {
    if (!isStaffOrTeacher(m) || isAdminAccount(m)) return false;
    if (m.status === MemberStatus.ARCHIVED || m.status === MemberStatus.TRANSFERRED) return false;
    if (!matchesScope(m, activeBranchId, data.settings?.organization, members)) return false;
    if (activeChurch && activeChurch !== "CM" && activeChurch !== "All") {
      if (m.assignedChurch !== activeChurch) return false;
    }
    return true;
  });

  const radarAlerts = computeRetentionRadarAlerts({
    data,
    activeChurch,
    activeBranchId,
  });

  // Recent 5 Sunday dates
  const recentSundays: string[] = [];
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - d.getDay());
  for (let i = 0; i < 5; i++) {
    recentSundays.push(formatLocalDate(d));
    d.setDate(d.getDate() - 7);
  }

  const results: ShepherdWellbeingAlert[] = [];

  scopedShepherds.forEach((shepherd) => {
    const assignedKids = members.filter(
      (c) =>
        !isStaffOrTeacher(c) &&
        c.status !== MemberStatus.ARCHIVED &&
        c.status !== MemberStatus.TRANSFERRED &&
        c.assignedTeacherId === shepherd.id,
    );
    const highRiskCount = radarAlerts.filter(
      (a) => a.member.assignedTeacherId === shepherd.id && a.priority === "HIGH",
    ).length;

    let recentMissed = 0;
    for (const sun of recentSundays) {
      const sunRecs = attendance.filter(
        (r) => r.date?.split("T")[0] === sun && isSundayAttendance(r),
      );
      if (sunRecs.length === 0) continue;
      const present = sunRecs.some((r) => (r.presentMemberIds || []).includes(shepherd.id));
      if (present) break;
      recentMissed++;
    }

    const reasons: string[] = [];
    if (assignedKids.length > cfg.maxChildrenPerShepherd) {
      reasons.push(
        `Caring for ${assignedKids.length} children (above comfort target of ${cfg.maxChildrenPerShepherd})`,
      );
    }
    if (highRiskCount >= cfg.maxHighRiskPerShepherd) {
      reasons.push(`${highRiskCount} high-priority follow-ups in one group`);
    }
    if (recentMissed >= cfg.shepherdMissedAlertCount) {
      reasons.push(`Away for ${recentMissed} recent Sundays`);
    }

    if (reasons.length === 0) return;

    const careSuggestion =
      recentMissed >= cfg.shepherdMissedAlertCount
        ? "Send a warm personal check-in to encourage and support this shepherd."
        : "Consider pairing a helper or balancing child assignments to prevent fatigue.";

    results.push({
      shepherd,
      assignedChildrenCount: assignedKids.length,
      highRiskFollowUpCount: highRiskCount,
      recentMissedSundays: recentMissed,
      supportReasons: reasons,
      careSuggestion,
    });
  });

  return results.sort((a, b) => b.supportReasons.length - a.supportReasons.length);
};

export interface JourneyMilestone {
  id: string;
  date: string;
  category: "JOINED" | "PROMOTION" | "VACATION" | "OUTREACH" | "PRAYER" | "AWARD" | "ATTENDANCE";
  title: string;
  detail: string;
}

export const computeWholeChildJourney = (
  member: Member,
  data: AppData,
): {
  milestones: JourneyMilestone[];
  yearlySummary: ReturnType<typeof computeChildYearlyAttendance>;
  assignedShepherdName: string;
  awardsWonCount: number;
} => {
  const milestones: JourneyMilestone[] = [];
  const members = data.members || [];
  const shepherd = member.assignedTeacherId
    ? members.find((m) => m.id === member.assignedTeacherId)
    : undefined;
  const assignedShepherdName = shepherd ? formatMemberDisplayName(shepherd) : "Unassigned";

  // 1. Joined / First Recorded Visit
  if (member.joinedDate) {
    milestones.push({
      id: `join-${member.id}`,
      date: member.joinedDate.split("T")[0],
      category: "JOINED",
      title: "Joined Children's Ministry",
      detail: `Registered in ${member.assignedChurch || "CM"} Church${member.previousType ? ` (started as ${member.previousType})` : ""}.`,
    });
  }

  // 2. Church Promotions
  (member.promotionHistory || []).forEach((p, idx) => {
    milestones.push({
      id: `promo-${idx}-${p.date}`,
      date: p.date.split("T")[0],
      category: "PROMOTION",
      title: `Transitioned ${p.fromChurch} → ${p.toChurch}`,
      detail: `Graduated from ${p.fromChurch} Church into ${p.toChurch} Church.`,
    });
  });

  // 3. Vacation Periods
  getMemberVacationPeriods(member).forEach((v) => {
    milestones.push({
      id: `vac-${v.id}`,
      date: v.startDate,
      category: "VACATION",
      title: "Excused Family Break",
      detail: `${v.startDate} to ${v.endDate}${v.note ? ` · ${v.note}` : ""}`,
    });
  });

  // 4. Outreach Visits & Calls
  (data.outreachSessions || []).forEach((s) => {
    const involved =
      (s.visitedMemberIds || []).includes(member.id) ||
      (s.assignedMemberIds || []).includes(member.id);
    if (!involved || !s.date) return;
    const isCompleted = s.status === "COMPLETED";
    const sShep = s.teacherId ? members.find((m) => m.id === s.teacherId) : undefined;
    milestones.push({
      id: `out-${s.id}`,
      date: s.date.split("T")[0],
      category: "OUTREACH",
      title: `${s.sessionType === "CALL" ? "Pastoral Call" : "Home Visit"}${isCompleted ? " Completed" : " Scheduled"}`,
      detail: `${sShep ? `By ${formatMemberDisplayName(sShep)}` : "Shepherd follow-up"}${s.notes ? ` · ${s.notes}` : ""}`,
    });
  });

  // 5. Prayers Interceded
  (data.prayerSchedule || []).forEach((p) => {
    if (!p.date || !(p.assignedMemberIds || []).includes(member.id)) return;
    if (!p.isCompleted) return;
    const pShep = p.teacherId ? members.find((m) => m.id === p.teacherId) : undefined;
    milestones.push({
      id: `pray-${p.id}`,
      date: p.date.split("T")[0],
      category: "PRAYER",
      title: "Lifted in Prayer Wall",
      detail: pShep
        ? `Interceded for by ${formatMemberDisplayName(pShep)}.`
        : "Included in shepherd intercession.",
    });
  });

  // 6. Year-End Awards Won
  let awardsWonCount = 0;
  Object.values(data.settings?.yearEndAwards || {}).forEach((plan) => {
    const catMap = new Map(plan.categories.map((c) => [c.id, c.name]));
    (plan.assignments || []).forEach((asg) => {
      if (asg.memberId !== member.id) return;
      awardsWonCount++;
      milestones.push({
        id: `awd-${asg.id}`,
        date: `${plan.year}-12-25`,
        category: "AWARD",
        title: `${plan.year} Award: ${catMap.get(asg.categoryId) || "Recognition"}`,
        detail: asg.citation || asg.metricSnapshot || `Honored in ${plan.church} Church.`,
      });
    });
  });

  const yearlySummary = computeChildYearlyAttendance(member, data.attendance || [], data.settings);
  if (yearlySummary.firstRecordDate) {
    milestones.push({
      id: `att-first-${yearlySummary.year}`,
      date: yearlySummary.firstRecordDate,
      category: "ATTENDANCE",
      title: `First ${yearlySummary.year} Sunday Attended`,
      detail: `${yearlySummary.attendedSessions}/${yearlySummary.effectiveTotalSessions} sessions (${yearlySummary.attendanceRate}%) this year.`,
    });
  }

  milestones.sort((a, b) => b.date.localeCompare(a.date));

  return {
    milestones,
    yearlySummary,
    assignedShepherdName,
    awardsWonCount,
  };
};

// =========================================================================
// 2. ZERO-FRICTION SUNDAY OPERATIONS: SECURE PICKUP PASS
// =========================================================================

export const generateDailyPickupCode = (
  memberId: string,
  dateStr: string,
  churchCode?: string,
  customPrefix?: string,
): string => {
  const cleanDate = (dateStr || formatLocalDate(new Date())).split("T")[0];
  const seed = `${memberId}::${cleanDate}::cmd-safe-pickup-2027`;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const fourDigit = String((Math.abs(hash) % 9000) + 1000);
  const prefix = (customPrefix || churchCode || "CM").trim().toUpperCase();
  return `${prefix}-${fourDigit}`;
};

// =========================================================================
// 3. FAMILY CONNECTION AND WARM TRANSITIONS
// =========================================================================

export const buildParentWeeklySnapshotText = (params: {
  settings?: AppSettings;
  churchLabel: string;
  branchName: string;
}): string => {
  const cfg = getEffectiveHumanIntelligenceConfig(params.settings).familyAndTransitions;
  return [
    `*${params.branchName} — ${params.churchLabel} Family Snapshot*`,
    "",
    `*This Week's Theme:* ${cfg.weeklyLessonTheme}`,
    `*Memory Verse:* ${cfg.weeklyMemoryVerse}`,
    "",
    cfg.weeklyParentNote,
    "",
    "_Planning a family trip or break? Please reply with your dates so we can mark an excused vacation period for your child._",
  ].join("\n");
};

export const buildTransitionHandoffSummary = (
  member: Member,
  data: AppData,
): string => {
  const journey = computeWholeChildJourney(member, data);
  const ageRule = getChurchAgeRule(member.assignedChurch || "UJ", data.settings);
  const branchName = getBranchDisplayName(member.branchId, data.settings?.organization) || "Home Branch";
  const nextChurch = ageRule?.nextChurch || "Teens";
  const md = extractBirthMonthDay(member.birthDate);
  const ageStr = md?.year ? `${new Date().getFullYear() - md.year} yrs` : "N/A";

  const awardLines = journey.milestones
    .filter((m) => m.category === "AWARD")
    .map((m) => `• ${m.title}`)
    .slice(0, 5);

  return [
    `*WARM TRANSITION HANDOFF — ${(member.assignedChurch || "UJ").toUpperCase()} → ${nextChurch.toUpperCase()}*`,
    `Branch: ${branchName}`,
    "",
    `• Child: *${member.name}* (${ageStr} · ${member.gender || "N/A"})`,
    `• Current Shepherd: ${journey.assignedShepherdName}`,
    `• ${journey.yearlySummary.year} Faithfulness: ${journey.yearlySummary.attendedSessions}/${journey.yearlySummary.effectiveTotalSessions} Sundays (${journey.yearlySummary.attendanceRate}%)`,
    member.pastoralCareNote ? `• Pastoral Strength / Care Note: ${member.pastoralCareNote}` : "",
    awardLines.length > 0 ? `\n*Honors and Milestones:*\n${awardLines.join("\n")}` : "",
    "",
    `_Prepared with care to help ${member.name.split(" ")[0]} feel warmly welcomed in ${nextChurch}._`,
  ]
    .filter(Boolean)
    .join("\n");
};

// =========================================================================
// 4. LEADERSHIP FORESIGHT: YOY DISCIPLESHIP FUNNEL & "ASK CMD"
// =========================================================================

export interface YoyFunnelYearStats {
  year: number;
  totalCheckIns: number;
  uniqueChildren: number;
  firstTimersJoined: number;
  fnfCount: number;
  activeMembers: number;
  transitionsRecorded: number;
}

export const computeYoyDiscipleshipFunnel = (params: {
  data: AppData;
  activeChurch: string;
  activeBranchId?: string;
  baseYear: number;
  targetYear: number;
}): { base: YoyFunnelYearStats; target: YoyFunnelYearStats } => {
  const { data, activeChurch, activeBranchId = "ALL", baseYear, targetYear } = params;
  const members = data.members || [];
  const attendance = data.attendance || [];

  const scopedChildren = members.filter((m) => {
    if (isStaffOrTeacher(m)) return false;
    if (!matchesScope(m, activeBranchId, data.settings?.organization, members)) return false;
    if (activeChurch && activeChurch !== "CM" && activeChurch !== "All") {
      if (m.assignedChurch !== activeChurch) return false;
    }
    return true;
  });
  const scopedIds = new Set(scopedChildren.map((m) => m.id));

  const computeForYear = (yr: number): YoyFunnelYearStats => {
    const start = `${yr}-01-01`;
    const end = `${yr}-12-31`;
    const yearAtt = attendance.filter((r) => {
      if (!r.date || r.date < start || r.date > end) return false;
      if (!matchesScope(r, activeBranchId, data.settings?.organization, members)) return false;
      if (activeChurch && activeChurch !== "CM" && activeChurch !== "All") {
        if (r.churchId !== activeChurch) return false;
      }
      return true;
    });

    const uniquePresent = new Set<string>();
    let totalCheckIns = 0;
    yearAtt.forEach((r) => {
      (r.presentMemberIds || []).forEach((id) => {
        if (scopedIds.has(id)) {
          uniquePresent.add(id);
          totalCheckIns++;
        }
      });
    });

    const firstTimersJoined = scopedChildren.filter((m) => {
      const jy = m.joinedDate ? parseInt(m.joinedDate.slice(0, 4), 10) : NaN;
      return jy === yr;
    }).length;

    const fnfCount = scopedChildren.filter(
      (m) => uniquePresent.has(m.id) && (isFnfMember(m, data.settings) || m.previousType === MemberType.FNF),
    ).length;

    const activeMembers = scopedChildren.filter(
      (m) => uniquePresent.has(m.id) && m.type === MemberType.MEMBER,
    ).length;

    const transitionsRecorded = scopedChildren.reduce((sum, m) => {
      const count = (m.promotionHistory || []).filter(
        (p) => p.date && p.date >= start && p.date <= end,
      ).length;
      return sum + count;
    }, 0);

    return {
      year: yr,
      totalCheckIns,
      uniqueChildren: uniquePresent.size,
      firstTimersJoined,
      fnfCount,
      activeMembers,
      transitionsRecorded,
    };
  };

  return {
    base: computeForYear(baseYear),
    target: computeForYear(targetYear),
  };
};

export interface AskCmdAnswer {
  headline: string;
  details: string[];
  suggestedFollowUps: string[];
}

/**
 * Deterministic, zero-hallucination, offline-capable natural-language insight engine.
 * Answers leadership questions strictly from local scoped AppData with zero external PII exposure.
 */
export const answerAskCmdQuery = (params: {
  query: string;
  data: AppData;
  activeChurch: string;
  activeBranchId?: string;
}): AskCmdAnswer => {
  const { query, data, activeChurch, activeBranchId = "ALL" } = params;
  const q = query.trim().toLowerCase();
  const members = data.members || [];
  const curYear = new Date().getFullYear();

  const scopedChildren = members.filter((m) => {
    if (isStaffOrTeacher(m)) return false;
    if (m.status === MemberStatus.ARCHIVED || m.status === MemberStatus.TRANSFERRED) return false;
    if (!matchesScope(m, activeBranchId, data.settings?.organization, members)) return false;
    if (activeChurch && activeChurch !== "CM" && activeChurch !== "All") {
      if (m.assignedChurch !== activeChurch) return false;
    }
    return true;
  });

  // 1. Shepherd Wellbeing / Overload / Burnout
  if (q.includes("shepherd") && (q.includes("support") || q.includes("burnout") || q.includes("load") || q.includes("over") || q.includes("need"))) {
    const alerts = computeShepherdWellbeingInsights({ data, activeChurch, activeBranchId });
    return {
      headline:
        alerts.length === 0
          ? "All shepherds in this scope are within healthy care ratios."
          : `${alerts.length} ${alerts.length === 1 ? "shepherd" : "shepherds"} flagged for supportive check-in.`,
      details:
        alerts.length === 0
          ? ["No shepherd exceeds the configured child load, high-risk follow-up, or missed-Sunday thresholds."]
          : alerts.slice(0, 6).map(
              (a) =>
                `${formatMemberDisplayName(a.shepherd)} (${a.shepherd.assignedChurch || "CM"}): ${a.supportReasons.join("; ")} — ${a.careSuggestion}`,
            ),
      suggestedFollowUps: [
        "Which children need follow-up this week?",
        "Compare this year vs last year",
      ],
    };
  }

  // 2. Birthdays this week
  if (q.includes("birthday")) {
    const bdays = scopedChildren.filter((m) => isBirthdayThisWeek(m.birthDate));
    return {
      headline: `${bdays.length} ${bdays.length === 1 ? "child has" : "children have"} a birthday this week.`,
      details:
        bdays.length === 0
          ? ["No upcoming child birthdays recorded in the next 7 days for this scope."]
          : bdays.map((m) => `${m.name} (${m.assignedChurch || "CM"}) — DOB: ${m.birthDate}`),
      suggestedFollowUps: [
        "Who is due to transition this year?",
        "Which children need follow-up this week?",
      ],
    };
  }

  // 3. Transitions / Graduations / UJ to Teens
  if (q.includes("transition") || q.includes("graduat") || q.includes("teen") || q.includes("due")) {
    const graduating = scopedChildren.filter((m) => {
      const md = extractBirthMonthDay(m.birthDate);
      if (!md?.year) return false;
      const age = curYear - md.year;
      const rule = getChurchAgeRule(m.assignedChurch || "UJ", data.settings);
      return rule ? age >= rule.maxAge : false;
    });
    return {
      headline: `${graduating.length} ${graduating.length === 1 ? "child reaches" : "children reach"} transition age in ${curYear}.`,
      details:
        graduating.length === 0
          ? ["No children are currently at or above their church's maximum age limit."]
          : graduating.slice(0, 10).map((m) => {
              const rule = getChurchAgeRule(m.assignedChurch || "UJ", data.settings);
              return `${m.name}: ${m.assignedChurch} → ${rule?.nextChurch || "Next Church"}`;
            }),
      suggestedFollowUps: [
        "Which church has the highest attendance rate?",
        "Which shepherds need support?",
      ],
    };
  }

  // 4. Risk / Follow-up / Drop-off / Retention
  if (q.includes("follow") || q.includes("risk") || q.includes("drop") || q.includes("miss") || q.includes("radar")) {
    const alerts = computeRetentionRadarAlerts({ data, activeChurch, activeBranchId });
    const high = alerts.filter((a) => a.priority === "HIGH").length;
    return {
      headline: `${alerts.length} children flagged on Early-Warning Radar (${high} high priority).`,
      details:
        alerts.length === 0
          ? ["Attendance is steady — no early-warning drop-offs detected."]
          : alerts.slice(0, 6).map(
              (a) =>
                `${a.member.name} [${a.member.assignedChurch || "CM"}] (${a.priority}) — ${a.signals[0]?.label}`,
            ),
      suggestedFollowUps: [
        "Which shepherds need support?",
        "How many First Timers and FNFs do we have?",
      ],
    };
  }

  // 5. Year-over-Year Comparison
  if (q.includes("compar") || q.includes("2026") || q.includes("2027") || q.includes("last year") || q.includes("funnel")) {
    const cfg = getEffectiveHumanIntelligenceConfig(data.settings).leadershipForesight;
    const { base, target } = computeYoyDiscipleshipFunnel({
      data,
      activeChurch,
      activeBranchId,
      baseYear: cfg.compareBaseYear,
      targetYear: cfg.compareTargetYear,
    });
    const deltaCheckIns = target.totalCheckIns - base.totalCheckIns;
    return {
      headline: `${target.year} vs ${base.year}: ${target.totalCheckIns} check-ins (${deltaCheckIns >= 0 ? "+" : ""}${deltaCheckIns}) across ${target.uniqueChildren} unique children.`,
      details: [
        `Unique Children Present: ${base.year} (${base.uniqueChildren}) → ${target.year} (${target.uniqueChildren})`,
        `New Registrations: ${base.year} (${base.firstTimersJoined}) → ${target.year} (${target.firstTimersJoined})`,
        `Active Members Attending: ${base.year} (${base.activeMembers}) → ${target.year} (${target.activeMembers})`,
        `Transitions Recorded: ${base.year} (${base.transitionsRecorded}) → ${target.year} (${target.transitionsRecorded})`,
      ],
      suggestedFollowUps: [
        "Which church has the highest attendance rate?",
        "Who is due to transition this year?",
      ],
    };
  }

  // 6. Default: Per-Church Health and First Timer / FNF Breakdown
  const churches = Array.from(new Set(scopedChildren.map((c) => c.assignedChurch || "Other"))).sort();
  const churchStats = churches.map((ch) => {
    const kids = scopedChildren.filter((c) => (c.assignedChurch || "Other") === ch);
    const avgRate =
      kids.length > 0
        ? Math.round(
            kids.reduce(
              (sum, k) =>
                sum + computeChildYearlyAttendance(k, data.attendance || [], data.settings).attendanceRate,
              0,
            ) / kids.length,
          )
        : 0;
    const fnfOrVis = kids.filter(
      (k) => isFnfMember(k, data.settings) || isVisitorMember(k, data.settings),
    ).length;
    return { ch, count: kids.length, avgRate, fnfOrVis };
  }).sort((a, b) => b.avgRate - a.avgRate);

  return {
    headline: `${scopedChildren.length} active children across ${churchStats.length} church ${churchStats.length === 1 ? "unit" : "units"}.`,
    details: churchStats.map(
      (s) => `${s.ch} Church: ${s.count} children · Avg yearly attendance ${s.avgRate}% · ${s.fnfOrVis} FNFs and First Timers`,
    ),
    suggestedFollowUps: [
      "Which children need follow-up this week?",
      "Who is due to transition this year?",
      "Which shepherds need support?",
      "Compare this year vs last year",
    ],
  };
};
