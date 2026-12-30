import {
  AppData,
  AppSettings,
  Member,
  MemberStatus,
  MemberType,
} from "../types";
import { hasRoleFeature, hasRoleSubfeature } from "../lib/permissions";
import {
  getEffectiveChurchConfigs,
  getEffectiveRoleCategories,
  getEligibleShepherdsForChurch,
  isStaffOrTeacher,
} from "../lib/teacherDivision";

export type CoherenceEventDomain =
  | "ALL"
  | "SETTINGS"
  | "RIGHTS"
  | "MEMBERS"
  | "ATTENDANCE"
  | "OUTREACH"
  | "FINANCES"
  | "ORGANIZATION";

export interface CoherenceEvent {
  domain: CoherenceEventDomain;
  reason?: string;
  timestamp: number;
  data?: AppData;
}

type CoherenceListener = (event: CoherenceEvent) => void;

const listeners = new Set<CoherenceListener>();

export const subscribeCoherence = (listener: CoherenceListener): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const emitCoherence = (
  domain: CoherenceEventDomain,
  reason?: string,
  data?: AppData,
): void => {
  const event: CoherenceEvent = {
    domain,
    reason,
    timestamp: Date.now(),
    data,
  };
  listeners.forEach((fn) => {
    try {
      fn(event);
    } catch (err) {
      console.error("Coherence listener error:", err);
    }
  });
  if (typeof window !== "undefined") {
    try {
      window.dispatchEvent(new CustomEvent("cmCoherenceUpdate", { detail: event }));
    } catch {}
  }
};

export interface UserCapabilities {
  isAdmin: boolean;
  isLeadership: boolean;
  canViewDashboard: boolean;
  canViewHumanIntelligence: boolean;
  canViewShepherdBurnoutGuard: boolean;
  canUseAskCmd: boolean;
  canViewYoyFunnel: boolean;
  canShareParentSnapshot: boolean;
  canViewJourneyTimeline: boolean;
  canEditJourneyNotes: boolean;
  canManageCertificates: boolean;
  canManageSettings: boolean;
  canManageLcVenues: boolean;
  canRestoreMembers: boolean;
}

/**
 * Examines a user's role and active settings.permissions to apportion
 * coherent, rights-aware capabilities across existing and new features.
 */
export const resolveUserCapabilities = (
  user: Member | null | undefined,
  settings?: AppSettings,
): UserCapabilities => {
  const role = user?.role || "NONE";
  const normName = (user?.name || "").trim().toLowerCase();
  const isAdmin =
    role === "SUPER_ADMIN" ||
    role === "ADMIN" ||
    normName === "emmanuel gyan" ||
    normName === "admin" ||
    normName === "main admin";
  const isLeadership =
    isAdmin ||
    role === "DIRECTORATE_HEAD" ||
    role === "ZONAL_HEAD" ||
    role === "BRANCH_COORDINATOR";

  const canViewDashboard = isAdmin || hasRoleFeature(settings, role, "Dashboard");
  const canViewMembers = isAdmin || hasRoleFeature(settings, role, "People Hub");
  const canViewAttendance = isAdmin || hasRoleFeature(settings, role, "Attendance");
  const canViewOutreach = isAdmin || hasRoleFeature(settings, role, "Outreach");
  const canViewAnalytics = isAdmin || hasRoleFeature(settings, role, "Analytics");
  const canViewReports = isAdmin || hasRoleFeature(settings, role, "Reports");
  const canManageSettings = isAdmin || hasRoleFeature(settings, role, "Settings");

  const canViewHumanIntelligence =
    canViewDashboard &&
    (isAdmin || hasRoleSubfeature(settings, role, "Dashboard", "human_intelligence"));

  const canViewShepherdBurnoutGuard =
    canViewHumanIntelligence &&
    (isLeadership ||
      hasRoleSubfeature(settings, role, "Settings", "ALLOCATIONS") ||
      hasRoleSubfeature(settings, role, "Reports", "DIVISION"));

  const canUseAskCmd =
    canViewHumanIntelligence &&
    (isLeadership || canViewAnalytics || canViewReports || canViewDashboard);

  const canViewYoyFunnel =
    canViewHumanIntelligence && (isLeadership || canViewAnalytics || canViewReports);

  const canShareParentSnapshot =
    canViewHumanIntelligence && (isLeadership || canViewOutreach || canViewAttendance);

  const canViewJourneyTimeline = canViewMembers;
  const canEditJourneyNotes =
    canViewMembers &&
    (isLeadership ||
      hasRoleSubfeature(settings, role, "People Hub", "edit_member"));

  const canManageCertificates =
    isAdmin ||
    hasRoleSubfeature(settings, role, "Reports", "AWARDS") ||
    hasRoleSubfeature(settings, role, "Settings", "certificate_studio");

  const canManageLcVenues =
    canViewAttendance &&
    (isLeadership ||
      hasRoleSubfeature(settings, role, "Attendance", "STAFF") ||
      hasRoleSubfeature(settings, role, "Attendance", "lc_venues"));

  const canRestoreMembers =
    canViewMembers &&
    (isLeadership ||
      hasRoleSubfeature(settings, role, "People Hub", "archive_restore"));

  return {
    isAdmin,
    isLeadership,
    canViewDashboard,
    canViewHumanIntelligence,
    canViewShepherdBurnoutGuard,
    canUseAskCmd,
    canViewYoyFunnel,
    canShareParentSnapshot,
    canViewJourneyTimeline,
    canEditJourneyNotes,
    canManageCertificates,
    canManageSettings,
    canManageLcVenues,
    canRestoreMembers,
  };
};

export interface ArchivedMemberAudit {
  hasMismatches: boolean;
  issues: string[];
  suggestedPatch: {
    assignedChurch: string;
    branchId: string;
    zoneId: string;
    type: MemberType;
    status: MemberStatus;
    assignedTeacherId: string;
    birthDate: string;
    parentPhone: string;
    gender: string;
  };
  validChurches: string[];
  validBranches: Array<{ id: string; name: string; zoneId: string; zoneName: string }>;
  validRoleOptions: MemberType[];
  eligibleShepherds: Member[];
}

/**
 * Inspects an archived member against current active settings, churches, branches,
 * role categories, and shepherds to detect incompatibilities before restoring.
 */
export const auditArchivedMemberForRestore = (
  member: Member,
  allMembers: Member[],
  settings: AppSettings | undefined,
  activeChurch: string,
  activeBranchId?: string,
): ArchivedMemberAudit => {
  const issues: string[] = [];
  const isStaff = isStaffOrTeacher(member);

  const churchConfigs = getEffectiveChurchConfigs(settings);
  const validChurches = churchConfigs.map((c) => c.code);
  const zones = settings?.organization?.zones || [];
  const validBranches: Array<{ id: string; name: string; zoneId: string; zoneName: string }> = [];
  zones.forEach((z) => {
    (z.branches || []).forEach((b) => {
      validBranches.push({
        id: b.id || b.name,
        name: b.name,
        zoneId: z.id,
        zoneName: z.name,
      });
    });
  });

  // 1. Validate Church
  let suggestedChurch = member.assignedChurch || "";
  if (!suggestedChurch || !validChurches.includes(suggestedChurch)) {
    issues.push(
      suggestedChurch
        ? `Church "${suggestedChurch}" is not an active ministry unit (for example, graduated or renamed).`
        : "No active church unit assigned.",
    );
    if (activeChurch && activeChurch !== "CM" && activeChurch !== "All" && validChurches.includes(activeChurch)) {
      suggestedChurch = activeChurch;
    } else {
      suggestedChurch = validChurches[0] || "UJ";
    }
  }

  // 2. Validate Branch & Zone
  let matchedBranch = validBranches.find(
    (b) =>
      (member.branchId &&
        (b.id === member.branchId ||
          b.name.trim().toLowerCase() === member.branchId.trim().toLowerCase())) ||
      false,
  );
  if (!matchedBranch) {
    issues.push(
      member.branchId
        ? `Branch "${member.branchId}" does not match an active branch in Organization Settings.`
        : "Branch is unassigned.",
    );
    if (activeBranchId && activeBranchId !== "ALL" && !activeBranchId.startsWith("ZONE:")) {
      matchedBranch = validBranches.find(
        (b) =>
          b.id === activeBranchId ||
          b.name.trim().toLowerCase() === activeBranchId.trim().toLowerCase(),
      );
    }
    if (!matchedBranch) {
      matchedBranch = validBranches[0];
    }
  }
  const suggestedBranchId = matchedBranch?.id || member.branchId || "";
  const suggestedZoneId = matchedBranch?.zoneId || member.zoneId || "";

  // 3. Validate Role Category (and avoid trapping children in "Not Member")
  const activeRoleCats = getEffectiveRoleCategories(settings).filter((c) => c.enabled !== false);
  const validRoleOptions = activeRoleCats
    .filter((c) => (isStaff ? c.group === "SHEPHERD" : c.group === "MEMBER"))
    .map((c) => c.name as MemberType);

  let suggestedType: MemberType = member.type;
  if (!isStaff && (member.type === MemberType.NOT_MEMBER || (member.type as string) === "Not Member")) {
    issues.push(
      `Role category is currently "Not Member", which can hide the child from standard Member/FNF lists. Choose Member, FNF, or First Timer.`,
    );
    suggestedType = MemberType.MEMBER;
  } else if (validRoleOptions.length > 0 && !validRoleOptions.includes(member.type)) {
    issues.push(
      `Role category "${member.type}" is currently disabled or no longer matches active Role Categories.`,
    );
    suggestedType = validRoleOptions[0] || (isStaff ? MemberType.TEACHER : MemberType.MEMBER);
  }

  // Ensure Member / FNF / First Timer are selectable even if customized
  if (!isStaff && !validRoleOptions.includes(MemberType.MEMBER)) {
    validRoleOptions.unshift(MemberType.MEMBER);
  }

  // 4. Validate Assigned Shepherd (for children)
  const eligibleShepherds = getEligibleShepherdsForChurch(suggestedChurch, allMembers);
  let suggestedTeacherId = member.assignedTeacherId || "";
  if (!isStaff && suggestedTeacherId) {
    const shepherdStillValid = eligibleShepherds.some((s) => s.id === suggestedTeacherId);
    if (!shepherdStillValid) {
      issues.push("Previously assigned shepherd is archived, moved, or no longer in this church.");
      suggestedTeacherId = "";
    }
  }

  // 5. Key profile completeness hints for children
  if (!isStaff) {
    if (!member.birthDate) {
      issues.push("Date of Birth is empty (needed for birthdays and age promotions).");
    }
    if (!member.parentPhone && !member.phone) {
      issues.push("Parent contact number is empty.");
    }
    if (!member.gender) {
      issues.push("Gender is not set.");
    }
  }

  return {
    hasMismatches: issues.length > 0,
    issues,
    suggestedPatch: {
      assignedChurch: suggestedChurch,
      branchId: suggestedBranchId,
      zoneId: suggestedZoneId,
      type: suggestedType,
      status: MemberStatus.ACTIVE,
      assignedTeacherId: suggestedTeacherId,
      birthDate: member.birthDate || "",
      parentPhone: member.parentPhone || member.phone || "",
      gender: member.gender || "",
    },
    validChurches,
    validBranches,
    validRoleOptions,
    eligibleShepherds,
  };
};

/**
 * Collects all known LC Venues from persisted settings and historical Wednesday attendance records.
 */
export const getAvailableLcVenues = (
  settings: AppSettings | undefined,
  attendance: Array<{ lcVenue?: string; lcVenueByMemberId?: Record<string, string> }> = [],
): string[] => {
  const seen = new Map<string, string>();
  const addVenue = (raw?: string) => {
    const trimmed = (raw || "").trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, trimmed);
    }
  };

  (settings?.lcVenues || []).forEach(addVenue);
  (attendance || []).forEach((rec) => {
    addVenue(rec.lcVenue);
    if (rec.lcVenueByMemberId) {
      Object.values(rec.lcVenueByMemberId).forEach(addVenue);
    }
  });

  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
};
