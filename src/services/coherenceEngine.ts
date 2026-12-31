import {
  AppData,
  AppSettings,
  AttendanceRecord,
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
  preservedSummary: {
    archivedAt?: string;
    reason?: string;
    previousStatus: MemberStatus;
    hasPhoto: boolean;
    householdLabel?: string;
    siblingNames: string[];
    vacationCount: number;
    hasAddressOrGps: boolean;
    hasCareNotes: boolean;
    promotionCount: number;
    attendanceCount: number;
  };
  validChurches: string[];
  validBranches: Array<{ id: string; name: string; zoneId: string; zoneName: string }>;
  validRoleOptions: MemberType[];
  eligibleShepherds: Member[];
}

/**
 * Inspects an archived member (using their preserved archivedSnapshot when available)
 * against current active settings, churches, branches, role categories, and shepherds
 * so every preserved detail stays intact on restore.
 */
export const auditArchivedMemberForRestore = (
  member: Member,
  allMembers: Member[],
  settings: AppSettings | undefined,
  activeChurch: string,
  activeBranchId?: string,
  allAttendance?: AttendanceRecord[],
): ArchivedMemberAudit => {
  const issues: string[] = [];
  const snap = member.archivedSnapshot;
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

  // 1. Validate Church (prefer preserved snapshot if live field is missing)
  let suggestedChurch = member.assignedChurch || snap?.assignedChurch || "";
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
  const effectiveBranchId = member.branchId || snap?.branchId || "";
  const effectiveZoneId = member.zoneId || snap?.zoneId || "";
  let matchedBranch = validBranches.find(
    (b) =>
      (effectiveBranchId &&
        (b.id === effectiveBranchId ||
          b.name.trim().toLowerCase() === effectiveBranchId.trim().toLowerCase())) ||
      false,
  );
  if (!matchedBranch) {
    issues.push(
      effectiveBranchId
        ? `Branch "${effectiveBranchId}" does not match an active branch in Organization Settings.`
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
  const suggestedBranchId = matchedBranch?.id || effectiveBranchId;
  const suggestedZoneId = matchedBranch?.zoneId || effectiveZoneId;

  // 3. Validate Role Category (and avoid trapping children in "Not Member")
  const activeRoleCats = getEffectiveRoleCategories(settings).filter((c) => c.enabled !== false);
  const validRoleOptions = activeRoleCats
    .filter((c) => (isStaff ? c.group === "SHEPHERD" : c.group === "MEMBER"))
    .map((c) => c.name as MemberType);

  let suggestedType: MemberType = member.type || snap?.type || MemberType.MEMBER;
  if (!isStaff && (suggestedType === MemberType.NOT_MEMBER || (suggestedType as string) === "Not Member")) {
    issues.push(
      `Role category is currently "Not Member", which can hide the child from standard Member/FNF lists. Choose Member, FNF, or First Timer.`,
    );
    suggestedType = MemberType.MEMBER;
  } else if (validRoleOptions.length > 0 && !validRoleOptions.includes(suggestedType)) {
    issues.push(
      `Role category "${suggestedType}" is currently disabled or no longer matches active Role Categories.`,
    );
    suggestedType = validRoleOptions[0] || (isStaff ? MemberType.TEACHER : MemberType.MEMBER);
  }

  // Ensure Member / FNF / First Timer are selectable even if customized
  if (!isStaff && !validRoleOptions.includes(MemberType.MEMBER)) {
    validRoleOptions.unshift(MemberType.MEMBER);
  }

  // 4. Validate Assigned Shepherd (for children) — check both live field and snapshot
  const eligibleShepherds = getEligibleShepherdsForChurch(suggestedChurch, allMembers);
  let suggestedTeacherId = member.assignedTeacherId || snap?.assignedTeacherId || "";
  if (!isStaff && suggestedTeacherId) {
    const shepherdStillValid = eligibleShepherds.some((s) => s.id === suggestedTeacherId);
    if (!shepherdStillValid) {
      issues.push("Previously assigned shepherd is archived, moved, or no longer in this church.");
      suggestedTeacherId = "";
    }
  }

  const effectiveBirthDate = member.birthDate || snap?.birthDate || "";
  const effectiveParentPhone = member.parentPhone || snap?.parentPhone || member.phone || snap?.phone || "";
  const effectiveGender = member.gender || snap?.gender || "";
  const effectiveStatus =
    snap?.previousStatus &&
    snap.previousStatus !== MemberStatus.ARCHIVED &&
    snap.previousStatus !== MemberStatus.TRANSFERRED
      ? snap.previousStatus
      : MemberStatus.ACTIVE;

  // 5. Key profile completeness hints for children
  if (!isStaff) {
    if (!effectiveBirthDate) {
      issues.push("Date of Birth is empty (needed for birthdays and age promotions).");
    }
    if (!effectiveParentPhone) {
      issues.push("Parent contact number is empty.");
    }
    if (!effectiveGender) {
      issues.push("Gender is not set.");
    }
  }

  // 6. Preserved details summary for visual confirmation in the Pre-Restore modal
  const effectiveHouseholdId = member.householdId || snap?.householdId;
  const effectiveHouseholdName = member.householdName || snap?.householdName;
  const siblingNames =
    effectiveHouseholdId && !effectiveHouseholdId.startsWith("SOLO")
      ? allMembers
          .filter((m) => m.id !== member.id && m.householdId === effectiveHouseholdId)
          .map((m) => m.name)
      : [];
  const vacationPeriods =
    member.vacationPeriods && member.vacationPeriods.length > 0
      ? member.vacationPeriods
      : snap?.vacationPeriods || [];
  const vacationCount =
    vacationPeriods.length > 0
      ? vacationPeriods.length
      : member.vacationStartDate || snap?.vacationStartDate
        ? 1
        : 0;
  const promotionCount = (
    member.promotionHistory && member.promotionHistory.length > 0
      ? member.promotionHistory
      : snap?.promotionHistory || []
  ).length;
  const attendanceCount = (allAttendance || []).filter((r) =>
    (r.presentMemberIds || []).includes(member.id),
  ).length;

  return {
    hasMismatches: issues.length > 0,
    issues,
    suggestedPatch: {
      assignedChurch: suggestedChurch,
      branchId: suggestedBranchId,
      zoneId: suggestedZoneId,
      type: suggestedType,
      status: effectiveStatus,
      assignedTeacherId: suggestedTeacherId,
      birthDate: effectiveBirthDate,
      parentPhone: effectiveParentPhone,
      gender: effectiveGender,
    },
    preservedSummary: {
      archivedAt: snap?.archivedAt,
      reason: snap?.reason,
      previousStatus: effectiveStatus,
      hasPhoto: Boolean(member.photoUrl || snap?.photoUrl || member.originalPhotoUrl || snap?.originalPhotoUrl),
      householdLabel: effectiveHouseholdName || (siblingNames.length > 0 ? "Linked Household" : undefined),
      siblingNames,
      vacationCount,
      hasAddressOrGps: Boolean(
        member.address || snap?.address || member.gpsCoordinates || snap?.gpsCoordinates,
      ),
      hasCareNotes: Boolean(
        member.safetyCareNote ||
          snap?.safetyCareNote ||
          member.pastoralCareNote ||
          snap?.pastoralCareNote,
      ),
      promotionCount,
      attendanceCount,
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
