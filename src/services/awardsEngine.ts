import {
  AppData,
  AppSettings,
  AttendanceRecord,
  AwardAssignment,
  AwardCategoryConfig,
  AwardTier,
  Member,
  MemberStatus,
  MemberType,
  YearlyChurchAwardsPlan,
  isFnfMember,
  isVisitorMember,
} from "../types";
import { computeChildYearlyAttendance, isDateInMemberVacation } from "./storageService";
import {
  matchesScope,
  isStaffOrTeacher,
  formatMemberDisplayName,
  getChurchAgeRule,
} from "../lib/teacherDivision";
import { extractBirthMonthDay, isSundayAttendance } from "../lib/dateUtils";

export const DEFAULT_AWARD_CATEGORIES: AwardCategoryConfig[] = [
  // 1. Faithfulness and Consistency (Data-Driven from CMD)
  {
    id: "faithfulness_champion",
    name: "Faithfulness Champion",
    description: "Highest vacation-adjusted Sunday attendance rate across the year.",
    group: "FAITHFULNESS",
    kind: "DATA_DRIVEN",
    metricKey: "ATTENDANCE_RATE",
    enabled: true,
    allowMultiple: true,
  },
  {
    id: "early_bird_punctuality",
    name: "Early Bird Punctuality Award",
    description: "Highest punctual Sunday check-in count and consistency.",
    group: "FAITHFULNESS",
    kind: "DATA_DRIVEN",
    metricKey: "PUNCTUALITY",
    enabled: true,
    allowMultiple: true,
  },
  {
    id: "most_improved_breakthrough",
    name: "Most Improved Breakthrough Award",
    description: "Biggest positive attendance turnaround from H1 to H2 or recovery to Active.",
    group: "FAITHFULNESS",
    kind: "DATA_DRIVEN",
    metricKey: "MOST_IMPROVED",
    enabled: true,
    allowMultiple: true,
  },
  {
    id: "newcomer_of_the_year",
    name: "Newcomer of the Year",
    description: "First Timer or FNF who joined this year and grew faithfully in attendance.",
    group: "FAITHFULNESS",
    kind: "DATA_DRIVEN",
    metricKey: "NEWCOMER_MILESTONE",
    enabled: true,
    allowMultiple: true,
  },
  {
    id: "faithful_household",
    name: "Faithful Household Award",
    description: "Linked siblings in the same household with the strongest combined attendance.",
    group: "FAITHFULNESS",
    kind: "DATA_DRIVEN",
    metricKey: "FAITHFUL_HOUSEHOLD",
    enabled: true,
    allowMultiple: true,
  },
  {
    id: "church_transition_honor",
    name: "Graduating Transition Honor",
    description: "Special recognition for children graduating to the next church tier this year.",
    group: "FAITHFULNESS",
    kind: "DATA_DRIVEN",
    metricKey: "GRADUATING_TRANSITION",
    enabled: true,
    allowMultiple: true,
  },

  // 2. Spiritual Growth and Discipleship (Shepherd-Nominated)
  {
    id: "scripture_memory_champion",
    name: "Scripture Memory Champion",
    description: "Excellence in memorizing Bible verses and participating in scripture drills.",
    group: "SPIRITUAL",
    kind: "SHEPHERD_NOMINATED",
    metricKey: "CUSTOM",
    enabled: true,
    allowMultiple: true,
  },
  {
    id: "young_prayer_warrior",
    name: "Young Prayer Warrior",
    description: "Consistently eager to pray for peers, teachers, and church needs.",
    group: "SPIRITUAL",
    kind: "SHEPHERD_NOMINATED",
    metricKey: "CUSTOM",
    enabled: true,
    allowMultiple: true,
  },
  {
    id: "bible_explorer",
    name: "Bible Explorer Award",
    description: "Attentive learner who brings a Bible, takes notes, and asks thoughtful questions.",
    group: "SPIRITUAL",
    kind: "SHEPHERD_NOMINATED",
    metricKey: "CUSTOM",
    enabled: true,
    allowMultiple: true,
  },

  // 3. Character and Christian Leadership (Shepherd-Nominated)
  {
    id: "christlike_character",
    name: "Christlike Character Award",
    description: "Exemplifies kindness, honesty, self-control, and respect toward peers and shepherds.",
    group: "CHARACTER",
    kind: "SHEPHERD_NOMINATED",
    metricKey: "CUSTOM",
    enabled: true,
    allowMultiple: true,
  },
  {
    id: "servant_leader_helper",
    name: "Servant Leader of the Year",
    description: "Proactively assists shepherds with setup, order, and caring for younger children.",
    group: "CHARACTER",
    kind: "SHEPHERD_NOMINATED",
    metricKey: "CUSTOM",
    enabled: true,
    allowMultiple: true,
  },
  {
    id: "ambassador_inviter",
    name: "Ambassador and Inviter Award",
    description: "Regularly invites friends and warmly welcomes First Timers into fellowship.",
    group: "CHARACTER",
    kind: "SHEPHERD_NOMINATED",
    metricKey: "CUSTOM",
    enabled: true,
    allowMultiple: true,
  },
  {
    id: "encourager_peacemaker",
    name: "Encourager and Peacemaker Award",
    description: "Uplifts classmates, includes quieter peers, and resolves disagreements gently.",
    group: "CHARACTER",
    kind: "SHEPHERD_NOMINATED",
    metricKey: "CUSTOM",
    enabled: true,
    allowMultiple: true,
  },

  // 4. Worship, Talent, and Service (Shepherd-Nominated)
  {
    id: "heart_of_worship",
    name: "Heart of Worship Award",
    description: "Wholehearted participation in praise, worship, choir, or choreography.",
    group: "SERVICE",
    kind: "SHEPHERD_NOMINATED",
    metricKey: "CUSTOM",
    enabled: true,
    allowMultiple: true,
  },
  {
    id: "creative_excellence",
    name: "Creative Excellence Award",
    description: "Standout contributions in drama, recitals, Bible quizzes, art, or Christmas presentations.",
    group: "SERVICE",
    kind: "SHEPHERD_NOMINATED",
    metricKey: "CUSTOM",
    enabled: true,
    allowMultiple: true,
  },
  {
    id: "team_spirit",
    name: "Team Spirit Award",
    description: "Outstanding cooperation and sportsmanship during group activities and competitions.",
    group: "SERVICE",
    kind: "SHEPHERD_NOMINATED",
    metricKey: "CUSTOM",
    enabled: true,
    allowMultiple: true,
  },
  {
    id: "sanctuary_steward",
    name: "Sanctuary Steward Award",
    description: "Faithfully cares for God's house by helping clean, arrange, and set down our worship space after service.",
    group: "SERVICE",
    kind: "SHEPHERD_NOMINATED",
    metricKey: "CUSTOM",
    enabled: true,
    allowMultiple: true,
  },
];

/**
 * Intelligently classifies a new award category into the best-matching theme
 * based on its title and description.
 */
export const suggestAwardThemeGroup = (
  name: string,
  description: string,
): AwardCategoryConfig["group"] => {
  const text = `${name || ""} ${description || ""}`.toLowerCase();
  if (!text.trim()) return "CUSTOM";

  const rules: Array<{ group: AwardCategoryConfig["group"]; keywords: string[] }> = [
    {
      group: "SERVICE",
      keywords: [
        "clean", "cleaning", "set down", "setdown", "setup", "set up", "tidy",
        "pack", "chair", "sanctuary", "steward", "housekeeping", "usher", "choir",
        "worship", "praise", "sing", "music", "instrument", "drum", "media", "drama",
        "choreography", "recital", "talent", "art", "creative", "team", "sport",
        "serve", "service", "helping hands", "arrange",
      ],
    },
    {
      group: "SPIRITUAL",
      keywords: [
        "bible", "scripture", "verse", "memory", "prayer", "pray", "intercede",
        "devotion", "disciple", "spiritual", "faith", "word of god", "quiz",
        "fasting", "evangelism", "soul", "gospel", "testimony",
      ],
    },
    {
      group: "CHARACTER",
      keywords: [
        "character", "kind", "kindness", "honest", "respect", "humble", "humility",
        "leader", "leadership", "peacemaker", "encourage", "encourager", "love",
        "friendly", "welcome", "invite", "ambassador", "discipline", "obedient",
        "polite", "caring", "gentle", "self-control", "behavior", "attitude",
      ],
    },
    {
      group: "FAITHFULNESS",
      keywords: [
        "attendance", "sunday", "punctual", "early", "consistent", "faithful",
        "household", "sibling", "family", "improved", "breakthrough", "newcomer",
        "first timer", "fnf", "graduat", "transition", "streak", "present",
      ],
    },
  ];

  let bestGroup: AwardCategoryConfig["group"] = "CUSTOM";
  let bestScore = 0;

  rules.forEach((rule) => {
    let score = 0;
    rule.keywords.forEach((kw) => {
      if (text.includes(kw)) {
        score += kw.includes(" ") ? 2 : 1;
      }
    });
    if (score > bestScore) {
      bestScore = score;
      bestGroup = rule.group;
    }
  });

  return bestGroup;
};

/**
 * Returns the globally shared award category catalog from settings.
 * Falls back cleanly to defaults merged with any categories previously customized in yearly plans.
 */
export const getEffectiveAwardCategories = (
  settings: AppSettings | undefined,
): AwardCategoryConfig[] => {
  if (settings?.awardCategoryCatalog && settings.awardCategoryCatalog.length > 0) {
    return settings.awardCategoryCatalog.map((c) => ({ ...c }));
  }

  const map = new Map<string, AwardCategoryConfig>();
  DEFAULT_AWARD_CATEGORIES.forEach((c) => map.set(c.id, { ...c }));

  // Preserve any custom or previously edited categories from existing yearly plans
  Object.values(settings?.yearEndAwards || {}).forEach((plan) => {
    (plan.categories || []).forEach((c) => {
      if (c && c.id) {
        map.set(c.id, { ...c });
      }
    });
  });

  return Array.from(map.values());
};

export const buildAwardsPlanKey = (
  year: number,
  church: string,
  branchId = "ALL",
): string => `${year}__${church || "ALL"}__${branchId || "ALL"}`;

export const getOrCreateAwardsPlan = (
  settings: AppSettings | undefined,
  year: number,
  church: string,
  branchId = "ALL",
): YearlyChurchAwardsPlan => {
  const key = buildAwardsPlanKey(year, church, branchId);
  const existing = settings?.yearEndAwards?.[key];
  const globalCatalog = getEffectiveAwardCategories(settings);

  if (existing) {
    return {
      ...existing,
      categories: globalCatalog,
      assignments: existing.assignments || [],
      minSundaysThreshold:
        typeof existing.minSundaysThreshold === "number" ? existing.minSundaysThreshold : 8,
    };
  }
  return {
    key,
    year,
    church,
    branchId,
    minSundaysThreshold: 8,
    categories: globalCatalog,
    assignments: [],
    updatedAt: new Date().toISOString(),
  };
};

export interface ChildAwardMetrics {
  member: Member;
  attended: number;
  effectiveTotal: number;
  excused: number;
  ratePct: number;
  longestStreak: number;
  punctualCount: number;
  punctualRatePct: number;
  h1Attended: number;
  h1Total: number;
  h2Attended: number;
  h2Total: number;
  improvementDelta: number;
  isNewcomerInYear: boolean;
  progressedToMember: boolean;
  ageInYear: number | null;
  isGraduating: boolean;
  nextChurchLabel: string;
  assignedShepherdName: string;
  firstRecordDate: string | null;
}

export interface AwardCandidate {
  member: Member;
  householdId?: string;
  householdLabel?: string;
  householdMembers?: Member[];
  score: number;
  eligible: boolean;
  proofSummary: string;
  secondaryDetail: string;
  assignedShepherdName: string;
  existingAwardCount: number;
  metrics: ChildAwardMetrics;
}

export const computeAllChildAwardMetrics = (params: {
  data: AppData;
  church: string;
  branchId?: string;
  year: number;
}): ChildAwardMetrics[] => {
  const { data, church, branchId = "ALL", year } = params;
  const members = data.members || [];
  const attendance = data.attendance || [];
  const settings = data.settings;

  const shepherdById = new Map<string, Member>();
  members.forEach((m) => {
    if (isStaffOrTeacher(m)) shepherdById.set(m.id, m);
  });

  const scopedChildren = members.filter((m) => {
    if (isStaffOrTeacher(m)) return false;
    if (m.status === MemberStatus.ARCHIVED || m.status === MemberStatus.TRANSFERRED) {
      return false;
    }
    if (!matchesScope(m, branchId, settings?.organization, members)) return false;
    if (church && church !== "CM" && church !== "All") {
      if (m.assignedChurch !== church) return false;
    }
    return true;
  });

  // Pre-collect punctual Sunday counts per member in the target year
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const midYear = `${year}-07-01`;
  const punctualCounts = new Map<string, number>();

  attendance.forEach((rec: AttendanceRecord) => {
    if (!rec.date || rec.date < yearStart || rec.date > yearEnd) return;
    if (!isSundayAttendance(rec)) return;
    (rec.punctualMemberIds || []).forEach((mid) => {
      punctualCounts.set(mid, (punctualCounts.get(mid) || 0) + 1);
    });
  });

  return scopedChildren.map((member) => {
    const summary = computeChildYearlyAttendance(member, attendance, settings, year);
    const attended = summary.attendedSessions;
    const effectiveTotal = summary.effectiveTotalSessions;
    const excused = summary.excusedSessions;
    const ratePct = summary.attendanceRate;

    // Longest streak & H1/H2 improvement from allRecordsSinceFirst
    let longestStreak = 0;
    let currentStreak = 0;
    let h1Attended = 0;
    let h1Total = 0;
    let h2Attended = 0;
    let h2Total = 0;

    summary.allRecordsSinceFirst.forEach((rec) => {
      if (isDateInMemberVacation(member, rec.date)) return;
      const wasPresent = (rec.presentMemberIds || []).includes(member.id);
      if (wasPresent) {
        currentStreak++;
        if (currentStreak > longestStreak) longestStreak = currentStreak;
      } else {
        currentStreak = 0;
      }

      if (rec.date < midYear) {
        h1Total++;
        if (wasPresent) h1Attended++;
      } else {
        h2Total++;
        if (wasPresent) h2Attended++;
      }
    });

    const h1Rate = h1Total > 0 ? Math.round((h1Attended / h1Total) * 100) : 0;
    const h2Rate = h2Total > 0 ? Math.round((h2Attended / h2Total) * 100) : 0;
    const improvementDelta = h1Total >= 2 && h2Total >= 2 ? h2Rate - h1Rate : 0;

    const punctualCount = punctualCounts.get(member.id) || 0;
    const punctualRatePct = attended > 0 ? Math.min(100, Math.round((punctualCount / attended) * 100)) : 0;

    const joinedYear = member.joinedDate ? parseInt(member.joinedDate.slice(0, 4), 10) : NaN;
    const firstYear = summary.firstRecordDate ? parseInt(summary.firstRecordDate.slice(0, 4), 10) : NaN;
    const wasVisitorOrFnf =
      member.previousType === MemberType.VISITOR ||
      member.previousType === MemberType.FNF ||
      isVisitorMember(member, settings) ||
      isFnfMember(member, settings);
    const isNewcomerInYear =
      joinedYear === year || (wasVisitorOrFnf && firstYear === year);
    const progressedToMember =
      member.type === MemberType.MEMBER &&
      (member.previousType === MemberType.VISITOR || member.previousType === MemberType.FNF || joinedYear === year);

    const md = extractBirthMonthDay(member.birthDate);
    const ageInYear = md?.year ? year - md.year : null;
    const ageRule = getChurchAgeRule(member.assignedChurch || church, settings);
    const isGraduating =
      ageInYear !== null && ageRule ? ageInYear >= ageRule.maxAge : false;
    const nextChurchLabel = ageRule?.nextChurch || "Next Church";

    const shepherd = member.assignedTeacherId ? shepherdById.get(member.assignedTeacherId) : undefined;
    const assignedShepherdName = shepherd ? formatMemberDisplayName(shepherd) : "Unassigned";

    return {
      member,
      attended,
      effectiveTotal,
      excused,
      ratePct,
      longestStreak,
      punctualCount,
      punctualRatePct,
      h1Attended,
      h1Total,
      h2Attended,
      h2Total,
      improvementDelta,
      isNewcomerInYear,
      progressedToMember,
      ageInYear,
      isGraduating,
      nextChurchLabel,
      assignedShepherdName,
      firstRecordDate: summary.firstRecordDate,
    };
  });
};

export const computeAwardCandidatesForCategory = (params: {
  category: AwardCategoryConfig;
  allMetrics: ChildAwardMetrics[];
  assignments: AwardAssignment[];
  minSundaysThreshold: number;
}): AwardCandidate[] => {
  const { category, allMetrics, assignments, minSundaysThreshold } = params;

  // Fairness counter: how many awards each child already holds across ALL categories
  const awardsCountByMember = new Map<string, number>();
  assignments.forEach((a) => {
    awardsCountByMember.set(a.memberId, (awardsCountByMember.get(a.memberId) || 0) + 1);
  });

  if (category.kind === "SHEPHERD_NOMINATED" || category.metricKey === "CUSTOM") {
    return allMetrics
      .map((m) => {
        const existingAwardCount = awardsCountByMember.get(m.member.id) || 0;
        const activeBoost = m.member.status === MemberStatus.ACTIVE ? 20 : 0;
        return {
          member: m.member,
          score: activeBoost + m.ratePct * 0.5 + Math.min(30, m.attended),
          eligible: true,
          proofSummary: `${m.attended}/${m.effectiveTotal} Sundays (${m.ratePct}%) · ${m.member.status}`,
          secondaryDetail: `Shepherd: ${m.assignedShepherdName}${m.excused > 0 ? ` · ${m.excused} excused` : ""}`,
          assignedShepherdName: m.assignedShepherdName,
          existingAwardCount,
          metrics: m,
        };
      })
      .sort((a, b) => {
        if (a.existingAwardCount !== b.existingAwardCount) {
          return a.existingAwardCount - b.existingAwardCount;
        }
        return b.score - a.score;
      });
  }

  switch (category.metricKey) {
    case "ATTENDANCE_RATE": {
      return allMetrics
        .map((m) => {
          const meetsFloor = m.effectiveTotal >= minSundaysThreshold && m.attended > 0;
          const score = meetsFloor
            ? m.ratePct * 10 + m.attended * 0.5 + m.longestStreak * 0.4
            : m.attended * 0.5;
          return {
            member: m.member,
            score,
            eligible: meetsFloor,
            proofSummary: `${m.attended}/${m.effectiveTotal} Sundays (${m.ratePct}%)${m.excused > 0 ? ` · ${m.excused} excused` : ""}`,
            secondaryDetail: `${m.longestStreak}-week best streak · Shepherd: ${m.assignedShepherdName}`,
            assignedShepherdName: m.assignedShepherdName,
            existingAwardCount: awardsCountByMember.get(m.member.id) || 0,
            metrics: m,
          };
        })
        .sort((a, b) => {
          if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
          if (b.score !== a.score) return b.score - a.score;
          return b.metrics.attended - a.metrics.attended;
        });
    }

    case "PUNCTUALITY": {
      return allMetrics
        .map((m) => {
          const meetsFloor = m.punctualCount > 0 && m.effectiveTotal >= Math.min(minSundaysThreshold, 4);
          const score = meetsFloor ? m.punctualCount * 10 + m.punctualRatePct * 0.4 : m.punctualCount;
          return {
            member: m.member,
            score,
            eligible: meetsFloor,
            proofSummary: `${m.punctualCount} punctual Sundays (${m.punctualRatePct}% of attended)`,
            secondaryDetail: `${m.attended}/${m.effectiveTotal} total Sundays · Shepherd: ${m.assignedShepherdName}`,
            assignedShepherdName: m.assignedShepherdName,
            existingAwardCount: awardsCountByMember.get(m.member.id) || 0,
            metrics: m,
          };
        })
        .sort((a, b) => {
          if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
          if (b.metrics.punctualCount !== a.metrics.punctualCount) {
            return b.metrics.punctualCount - a.metrics.punctualCount;
          }
          return b.metrics.punctualRatePct - a.metrics.punctualRatePct;
        });
    }

    case "MOST_IMPROVED": {
      return allMetrics
        .map((m) => {
          const h1Pct = m.h1Total > 0 ? Math.round((m.h1Attended / m.h1Total) * 100) : 0;
          const h2Pct = m.h2Total > 0 ? Math.round((m.h2Attended / m.h2Total) * 100) : 0;
          const eligible = m.h1Total >= 2 && m.h2Total >= 2 && m.improvementDelta > 0;
          const score = eligible ? m.improvementDelta * 2 + h2Pct * 0.3 : m.improvementDelta;
          return {
            member: m.member,
            score,
            eligible,
            proofSummary:
              m.h1Total >= 2 && m.h2Total >= 2
                ? `H1 ${h1Pct}% → H2 ${h2Pct}% (${m.improvementDelta >= 0 ? "+" : ""}${m.improvementDelta}%)`
                : `Attended ${m.attended}/${m.effectiveTotal} Sundays (${m.ratePct}%)`,
            secondaryDetail: `Status: ${m.member.status} · Shepherd: ${m.assignedShepherdName}`,
            assignedShepherdName: m.assignedShepherdName,
            existingAwardCount: awardsCountByMember.get(m.member.id) || 0,
            metrics: m,
          };
        })
        .sort((a, b) => {
          if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
          return b.score - a.score;
        });
    }

    case "NEWCOMER_MILESTONE": {
      return allMetrics
        .map((m) => {
          const eligible = m.isNewcomerInYear && m.attended >= 2;
          const score =
            (eligible ? 100 : 0) +
            (m.progressedToMember ? 40 : 0) +
            m.attended * 4 +
            m.ratePct * 0.3;
          return {
            member: m.member,
            score,
            eligible,
            proofSummary: `${m.attended} Sundays attended (${m.ratePct}%)${m.progressedToMember ? " · Promoted to Member" : ` · ${m.member.type}`}`,
            secondaryDetail: `${m.firstRecordDate ? `First recorded ${m.firstRecordDate}` : "Joined this year"} · Shepherd: ${m.assignedShepherdName}`,
            assignedShepherdName: m.assignedShepherdName,
            existingAwardCount: awardsCountByMember.get(m.member.id) || 0,
            metrics: m,
          };
        })
        .sort((a, b) => {
          if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
          return b.score - a.score;
        });
    }

    case "FAITHFUL_HOUSEHOLD": {
      const byHousehold = new Map<string, ChildAwardMetrics[]>();
      allMetrics.forEach((m) => {
        if (!m.member.householdId) return;
        if (!byHousehold.has(m.member.householdId)) byHousehold.set(m.member.householdId, []);
        byHousehold.get(m.member.householdId)!.push(m);
      });

      const results: AwardCandidate[] = [];
      byHousehold.forEach((group, householdId) => {
        if (group.length < 2) return;
        const totalAtt = group.reduce((sum, x) => sum + x.attended, 0);
        const totalEff = group.reduce((sum, x) => sum + x.effectiveTotal, 0);
        const combinedRate = totalEff > 0 ? Math.round((totalAtt / totalEff) * 100) : 0;
        const primary = [...group].sort((a, b) => b.attended - a.attended)[0];
        const formattedSiblings = formatHouseholdAwardRecipientName(
          group.map((g) => g.member),
        );
        const householdName =
          group.length >= 3
            ? formattedSiblings
            : primary.member.householdName || formattedSiblings;

        results.push({
          member: primary.member,
          householdId,
          householdLabel: `${householdName} (${group.length} siblings)`,
          householdMembers: group.map((g) => g.member),
          score: combinedRate * 10 + totalAtt,
          eligible: totalAtt >= minSundaysThreshold,
          proofSummary: `${totalAtt}/${totalEff} combined Sundays (${combinedRate}%) across ${group.length} siblings`,
          secondaryDetail: `Children: ${formattedSiblings}`,
          assignedShepherdName: primary.assignedShepherdName,
          existingAwardCount: awardsCountByMember.get(primary.member.id) || 0,
          metrics: primary,
        });
      });

      return results.sort((a, b) => {
        if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
        return b.score - a.score;
      });
    }

    case "GRADUATING_TRANSITION": {
      return allMetrics
        .map((m) => {
          const score = (m.isGraduating ? 500 : 0) + (m.ageInYear || 0) * 10 + m.attended;
          return {
            member: m.member,
            score,
            eligible: m.isGraduating,
            proofSummary:
              m.ageInYear !== null
                ? `Age ${m.ageInYear} · Transitioning to ${m.nextChurchLabel}`
                : "DOB missing: verify graduation age",
            secondaryDetail: `${m.attended}/${m.effectiveTotal} Sundays (${m.ratePct}%) · Shepherd: ${m.assignedShepherdName}`,
            assignedShepherdName: m.assignedShepherdName,
            existingAwardCount: awardsCountByMember.get(m.member.id) || 0,
            metrics: m,
          };
        })
        .sort((a, b) => {
          if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
          return b.score - a.score;
        });
    }

    default:
      return [];
  }
};

/**
 * Formats household children's names for Year-End Awards and Certificates:
 * - 1 child: "Ama Mensah"
 * - 2 children (same surname): "Ama and Kofi Mensah"
 * - 3+ children (same surname): "Ama, Kofi, Yaa Mensah" (first names separated by ',' then surname)
 * - Mixed surnames: groups siblings sharing a surname cleanly ("Ama, Kofi Mensah, Yaa Osei")
 */
export const formatHouseholdAwardRecipientName = (householdMembers: Member[]): string => {
  const cleanList = (householdMembers || []).filter((m) => m && m.name && m.name.trim());
  if (cleanList.length === 0) return "Recipient";
  if (cleanList.length === 1) return cleanList[0].name.trim();

  const parsed = cleanList.map((m) => {
    const parts = m.name.trim().split(/\s+/);
    if (parts.length === 1) {
      return { first: parts[0], given: parts[0], surname: "", full: m.name.trim() };
    }
    return {
      first: parts[0],
      given: parts.slice(0, -1).join(" "),
      surname: parts[parts.length - 1],
      full: m.name.trim(),
    };
  });

  const groups: Array<{ surname: string; items: typeof parsed }> = [];
  const groupIdx = new Map<string, number>();

  parsed.forEach((p) => {
    const key = p.surname.toLowerCase();
    if (p.surname && groupIdx.has(key)) {
      groups[groupIdx.get(key)!].items.push(p);
    } else {
      const idx = groups.length;
      groups.push({ surname: p.surname, items: [p] });
      if (p.surname) groupIdx.set(key, idx);
    }
  });

  const formatGroupFirstNames = (items: typeof parsed): string[] => {
    const counts = new Map<string, number>();
    items.forEach((it) => {
      const k = it.first.toLowerCase();
      counts.set(k, (counts.get(k) || 0) + 1);
    });
    return items.map((it) =>
      (counts.get(it.first.toLowerCase()) || 0) > 1 ? it.given : it.first,
    );
  };

  // Helper: joins a list with Oxford comma + "and" for 3+ items ("Ama, Kofi, and Yaa")
  const joinWithAnd = (items: string[]): string => {
    if (items.length === 0) return "";
    if (items.length === 1) return items[0];
    if (items.length === 2) return `${items[0]} and ${items[1]}`;
    return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
  };

  if (cleanList.length === 2) {
    if (groups.length === 1 && groups[0].surname) {
      const fNames = formatGroupFirstNames(groups[0].items);
      return `${fNames[0]} and ${fNames[1]} ${groups[0].surname}`;
    }
    return `${parsed[0].full} and ${parsed[1].full}`;
  }

  // 3 or more children: separate first names with commas and "and" before the last, followed by surname(s)
  // e.g. "Ama, Kofi, and Yaa Osei"
  const formattedGroups = groups.map((g) => {
    if (!g.surname) {
      return joinWithAnd(g.items.map((it) => it.full));
    }
    const fNames = formatGroupFirstNames(g.items);
    return `${joinWithAnd(fNames)} ${g.surname}`;
  });

  return joinWithAnd(formattedGroups);
};

/**
 * Resolves the exact award recipient display name for certificates, MC script, CSV, and UI cards.
 * For Faithful Household awards (or any assignment with a householdId), formats all linked siblings cleanly.
 */
export const resolveAwardRecipientDisplayName = (
  assignment: AwardAssignment,
  allMembers: Member[],
  category?: AwardCategoryConfig,
): string => {
  const primary = allMembers.find((m) => m.id === assignment.memberId);
  const effectiveHouseholdId =
    assignment.householdId ||
    (category?.metricKey === "FAITHFUL_HOUSEHOLD" ? primary?.householdId : undefined);

  if (effectiveHouseholdId && !effectiveHouseholdId.startsWith("SOLO")) {
    const householdKids = allMembers
      .filter(
        (m) =>
          m.householdId === effectiveHouseholdId &&
          m.status !== MemberStatus.ARCHIVED &&
          m.status !== MemberStatus.TRANSFERRED &&
          !isStaffOrTeacher(m),
      )
      .sort((a, b) => a.name.localeCompare(b.name));

    if (householdKids.length >= 2) {
      return formatHouseholdAwardRecipientName(householdKids);
    }
  }

  return primary?.name || "Recipient";
};

export const formatAwardTierLabel = (tier: AwardTier): string => {
  if (tier === "RUNNER_UP") return "Runner-Up";
  if (tier === "HONORABLE_MENTION") return "Honorable Mention";
  return "Winner";
};

export const generateAwardsCeremonyText = (params: {
  plan: YearlyChurchAwardsPlan;
  members: Member[];
  churchLabel: string;
}): string => {
  const { plan, members, churchLabel } = params;
  const memberById = new Map<string, Member>();
  members.forEach((m) => memberById.set(m.id, m));

  const enabledCategories = plan.categories.filter((c) => c.enabled);
  const lines: string[] = [];
  lines.push(`*${churchLabel.toUpperCase()} - ${plan.year} YEAR-END CHRISTMAS AWARDS*`);
  lines.push(`Total Awards Assigned: ${plan.assignments.length}`);
  lines.push("");

  enabledCategories.forEach((cat) => {
    const catAwards = plan.assignments.filter((a) => a.categoryId === cat.id);
    if (catAwards.length === 0) return;

    lines.push(`*${cat.name}*`);
    catAwards.forEach((asg, idx) => {
      const name = resolveAwardRecipientDisplayName(asg, members, cat);
      const tierTag = asg.tier === "WINNER" ? "" : ` (${formatAwardTierLabel(asg.tier)})`;
      lines.push(`${idx + 1}. ${name}${tierTag}`);
      if (asg.citation?.trim()) {
        lines.push(`   _"${asg.citation.trim()}"_`);
      } else if (asg.metricSnapshot) {
        lines.push(`   • ${asg.metricSnapshot}`);
      }
    });
    lines.push("");
  });

  if (plan.assignments.length === 0) {
    lines.push("_No awards have been assigned yet._");
  }

  return lines.join("\n").trim();
};

export const generateAwardsCsv = (params: {
  plan: YearlyChurchAwardsPlan;
  members: Member[];
  churchLabel: string;
}): string => {
  const { plan, members, churchLabel } = params;
  const memberById = new Map<string, Member>();
  members.forEach((m) => memberById.set(m.id, m));
  const categoryById = new Map<string, AwardCategoryConfig>();
  plan.categories.forEach((c) => categoryById.set(c.id, c));

  const escapeCsv = (val: string) => `"${(val || "").replace(/"/g, '""')}"`;
  const rows = [
    ["Year", "Church", "Category", "Tier", "Recipient Name", "Citation", "Data Proof"].join(","),
  ];

  plan.assignments.forEach((asg) => {
    const cat = categoryById.get(asg.categoryId);
    const recipientName = resolveAwardRecipientDisplayName(asg, members, cat);
    rows.push(
      [
        escapeCsv(String(plan.year)),
        escapeCsv(churchLabel),
        escapeCsv(cat?.name || asg.categoryId),
        escapeCsv(formatAwardTierLabel(asg.tier)),
        escapeCsv(recipientName),
        escapeCsv(asg.citation || ""),
        escapeCsv(asg.metricSnapshot || ""),
      ].join(","),
    );
  });

  return rows.join("\n");
};
