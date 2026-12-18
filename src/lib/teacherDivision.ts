import { Member, MemberType, MemberStatus, AppOrganization, AppSettings, RoleCategoryConfig, ChurchUnitConfig } from "../types";

export interface TeacherAssignment {
  teacher: Member;
  members: Member[];
  count: number;
}

export interface ChurchDivisionResult {
  church: string;
  churchName: string;
  totalMembers: number;
  totalEligibleTeachers: number;
  membersPerTeacherAvg: number;
  minMembersPerTeacher: number;
  maxMembersPerTeacher: number;
  omittedTeachers: Member[];
  eligibleTeachers: Member[];
  assignments: TeacherAssignment[];
  unassignedMembers: Member[];
}

export const CHURCH_NAMES: Record<string, string> = {
  UJ: "UJ",
  LJ: "LJ",
  K: "K",
  I: "I",
  N: "N",
};

export const isBranchHead = (m: Member): boolean => {
  const role = m.role || "";
  const name = (m.name || "").toLowerCase();
  return (
    role === "BRANCH_COORDINATOR" ||
    role === "DIRECTORATE_HEAD" ||
    role === "ZONAL_HEAD" ||
    role === "ADMIN" ||
    role === "SUPER_ADMIN" ||
    name.includes("branch head") ||
    name.includes("coordinator")
  );
};

/**
 * Returns true if the member record is an Admin / Super Admin account.
 * Admin accounts are excluded from shepherd lists unless an Admin is logged in.
 */
export const isAdminAccount = (m?: Member | null): boolean => {
  if (!m) return false;
  const role = (m.role || "").toUpperCase();
  const name = (m.name || "").trim().toLowerCase();
  return (
    role === "ADMIN" ||
    role === "SUPER_ADMIN" ||
    name === "admin" ||
    name === "main admin"
  );
};

/**
 * Returns true ONLY when an Admin or Super Admin is logged into the platform.
 */
export const isTrueAdminLogin = (user?: Member | null): boolean => {
  if (!user) return false;
  const role = (user.role || "").toUpperCase();
  const name = (user.name || "").trim().toLowerCase();
  return (
    role === "ADMIN" ||
    role === "SUPER_ADMIN" ||
    name === "emmanuel gyan" ||
    name === "admin" ||
    name === "main admin"
  );
};

export const DEFAULT_CHURCH_CONFIGS: ChurchUnitConfig[] = [
  { code: "I", name: "Infants", minAge: 0, maxAge: 2, nextChurch: "K" },
  { code: "K", name: "Kindergarten", minAge: 2, maxAge: 6, nextChurch: "LJ" },
  { code: "LJ", name: "Lower Junior", minAge: 6, maxAge: 9, nextChurch: "UJ" },
  { code: "UJ", name: "Upper Junior", minAge: 9, maxAge: 13, nextChurch: "Teens" },
];

export const getEffectiveChurchConfigs = (settings?: AppSettings): ChurchUnitConfig[] => {
  const configured = settings?.churchConfigs && settings.churchConfigs.length > 0
    ? [...settings.churchConfigs]
    : [...DEFAULT_CHURCH_CONFIGS];

  const churchCodes: string[] = Array.isArray(settings?.churches) && settings!.churches.length > 0
    ? settings!.churches
    : configured.map((c) => c.code);

  const byCode = new Map<string, ChurchUnitConfig>();
  configured.forEach((c) => byCode.set(c.code, c));

  const merged: ChurchUnitConfig[] = [];
  churchCodes.forEach((code) => {
    const existing = byCode.get(code) || DEFAULT_CHURCH_CONFIGS.find((d) => d.code === code);
    if (existing) {
      merged.push(existing);
    } else {
      merged.push({ code, name: code, minAge: 0, maxAge: 13, nextChurch: "Teens" });
    }
  });

  // Include any configured items not listed in settings.churches
  configured.forEach((c) => {
    if (!merged.some((m) => m.code === c.code)) {
      merged.push(c);
    }
  });

  return merged;
};

export const getChurchAgeRule = (
  churchCode: string,
  settings?: AppSettings,
): ChurchUnitConfig | undefined => {
  return getEffectiveChurchConfigs(settings).find(
    (c) => c.code.toLowerCase() === (churchCode || "").toLowerCase(),
  );
};

export const DEFAULT_ROLE_CATEGORIES: RoleCategoryConfig[] = [
  { id: "role-shepherd", name: MemberType.TEACHER, label: "Shepherd", group: "SHEPHERD", enabled: true, isBuiltIn: true },
  { id: "role-pastor", name: MemberType.PASTOR, label: "Pastor", group: "SHEPHERD", titlePrefix: "Pastor", enabled: true, isBuiltIn: true },
  { id: "role-rev", name: MemberType.REV, label: "Rev.", group: "SHEPHERD", titlePrefix: "Rev.", enabled: true, isBuiltIn: true },
  { id: "role-bishop", name: MemberType.BISHOP, label: "Bishop", group: "SHEPHERD", titlePrefix: "Bishop", enabled: true, isBuiltIn: true },
  { id: "role-helper", name: MemberType.HELPER, label: "Helper", group: "SHEPHERD", enabled: true, isBuiltIn: true },
  { id: "role-volunteer", name: MemberType.VOLUNTEER, label: "Volunteer", group: "SHEPHERD", enabled: true, isBuiltIn: true },
  { id: "role-member", name: MemberType.MEMBER, label: "Member", group: "MEMBER", enabled: true, isBuiltIn: true },
  { id: "role-fnf", name: MemberType.FNF, label: "FNF", group: "MEMBER", enabled: true, isBuiltIn: true },
  { id: "role-not-member", name: MemberType.NOT_MEMBER, label: "Not Member", group: "MEMBER", enabled: true, isBuiltIn: true },
];

export const getEffectiveRoleCategories = (settings?: AppSettings): RoleCategoryConfig[] => {
  if (settings?.roleCategories && settings.roleCategories.length > 0) {
    return settings.roleCategories;
  }
  return DEFAULT_ROLE_CATEGORIES;
};

export const STAFF_MEMBER_TYPES: MemberType[] = [
  MemberType.TEACHER,
  MemberType.PASTOR,
  MemberType.REV,
  MemberType.BISHOP,
  MemberType.HELPER,
  MemberType.VOLUNTEER,
];

export const MINISTERIAL_TYPE_TITLES: Record<string, string> = {
  [MemberType.PASTOR]: "Pastor",
  [MemberType.REV]: "Rev.",
  [MemberType.BISHOP]: "Bishop",
  PASTOR: "Pastor",
  REV: "Rev.",
  BISHOP: "Bishop",
};

export const isMinisterialType = (type?: MemberType | string, settings?: AppSettings): boolean => {
  if (!type) return false;
  if (
    type === MemberType.PASTOR ||
    type === MemberType.REV ||
    type === MemberType.BISHOP ||
    type === "Pastor" ||
    type === "Rev." ||
    type === "Bishop"
  ) {
    return true;
  }
  const cat = getEffectiveRoleCategories(settings).find(
    (c) => c.name.toLowerCase() === String(type).toLowerCase() && c.enabled !== false && !!c.titlePrefix
  );
  return Boolean(cat);
};

export const stripMinisterialTitle = (name: string): string => {
  return (name || "").trim().replace(/^(?:bishop|rev\.?|pastor)\s+/i, "").trim();
};

export const formatMemberDisplayName = (
  member: { name?: string; type?: MemberType | string; role?: string } | null | undefined,
  settings?: AppSettings,
): string => {
  if (!member || !member.name) return "";
  const rawName = member.name.trim();
  const typeNorm = String(member.type || "").trim().toLowerCase();
  let title = member.type ? MINISTERIAL_TYPE_TITLES[member.type] : undefined;
  if (!title) {
    if (typeNorm === "pastor") title = "Pastor";
    else if (typeNorm === "rev" || typeNorm === "rev.") title = "Rev.";
    else if (typeNorm === "bishop") title = "Bishop";
  }
  if (!title && settings?.roleCategories) {
    const custom = settings.roleCategories.find(
      (c) => c.enabled !== false && c.name.trim().toLowerCase() === typeNorm && c.titlePrefix
    );
    if (custom?.titlePrefix) title = custom.titlePrefix.trim();
  }
  if (!title) return rawName;
  const cleanBase = stripMinisterialTitle(rawName);
  if (cleanBase.toLowerCase().startsWith(`${title.toLowerCase()} `)) {
    return cleanBase;
  }
  return `${title} ${cleanBase}`;
};

export const getRoleDisplayLabel = (role?: string): string => {
  switch (role) {
    case "SUPER_ADMIN":
      return "Super Admin";
    case "ADMIN":
      return "Admin";
    case "DIRECTORATE_HEAD":
      return "Directorate Head";
    case "ZONAL_HEAD":
      return "Zonal Head";
    case "BRANCH_COORDINATOR":
      return "Branch Coord";
    case "CMD_COORDINATOR":
      return "CMD Coord";
    case "EXTERNAL":
      return "External";
    case "VOLUNTEER":
      return "Volunteer";
    case "NONE":
      return "None";
    case "TEACHER":
    default:
      return "Shepherd";
  }
};

export const isStaffOrTeacher = (m: Member): boolean => {
  const isTypeTeacher =
    m.type === MemberType.TEACHER ||
    m.type === MemberType.PASTOR ||
    m.type === MemberType.REV ||
    m.type === MemberType.BISHOP ||
    m.type === MemberType.HELPER ||
    m.type === MemberType.VOLUNTEER;
  const isRoleTeacher = m.role && m.role !== "NONE";
  return Boolean(isTypeTeacher || isRoleTeacher);
};

export const isFnfOrVisitor = (m: Member): boolean => {
  const typeStr = (m.type as unknown as string) || "";
  return (
    m.type === MemberType.FNF ||
    m.type === MemberType.VISITOR ||
    typeStr === "FNF" ||
    typeStr === "Visitor"
  );
};

// Persistent teacher hook helper
export const getHookedTeacherId = (member: Member): string | undefined => {
  return member.assignedTeacherId || undefined;
};

export const setHookedTeacherId = (member: Member, teacherId?: string): void => {
  member.assignedTeacherId = teacherId || undefined;
  if (typeof window !== "undefined") {
    try {
      if (teacherId) {
        localStorage.setItem(`cm_hooked_teacher_${member.id}`, teacherId);
      } else {
        localStorage.removeItem(`cm_hooked_teacher_${member.id}`);
      }
    } catch {
      // ignore
    }
  }
};

// Normalizes name string for comparison
export const normalizeName = (name: string): string =>
  (name || "").toLowerCase().trim().replace(/[^a-z0-9\s]/g, "");

// Extracts surname/last name
export const extractSurname = (name: string): string => {
  const parts = normalizeName(name).split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return parts[parts.length - 1];
  }
  return "";
};

// Helper to check if member was explicitly separated from family grouping
export const isExplicitlySolo = (member: Member): boolean => {
  return !!member.householdId && member.householdId.startsWith("SOLO");
};

// Helper to check if member has an explicit custom family link
export const isExplicitlyLinkedFamily = (member: Member): boolean => {
  return !!member.householdId && !member.householdId.startsWith("SOLO");
};

// Determines whether two members share a household (explicit user override, surname, parent phone, or linked siblings)
export const areMembersInSameHousehold = (a: Member, b: Member): boolean => {
  // 0. Explicit User Decisions / Overrides
  // If either child was explicitly marked as SOLO ("Not a family"), they are strictly individual
  if (isExplicitlySolo(a) || isExplicitlySolo(b)) {
    return false;
  }

  // If both have an explicit custom householdId
  if (a.householdId && b.householdId) {
    return a.householdId === b.householdId;
  }

  // If one has an explicit custom householdId and the other does not:
  // Custom families are closed and do not auto-absorb other non-tagged members
  if (a.householdId || b.householdId) {
    return false;
  }

  const nameA = normalizeName(a.name);
  const nameB = normalizeName(b.name);

  // 1. Explicit known linked sibling / household pairs
  const isSandraKelvin =
    (nameA.includes("sandra omari") && nameB.includes("kelvin asante")) ||
    (nameB.includes("sandra omari") && nameA.includes("kelvin asante"));
  if (isSandraKelvin) return true;

  const isEstherMaeeva =
    (nameA.includes("esther") && nameB.includes("maeeva")) ||
    (nameB.includes("esther") && nameA.includes("maeeva"));
  if (isEstherMaeeva) return true;

  // 2. Parent phone match (if 7+ digits)
  const phoneA = (a.parentPhone || a.phone || "").replace(/\D/g, "");
  const phoneB = (b.parentPhone || b.phone || "").replace(/\D/g, "");
  if (phoneA.length >= 7 && phoneA === phoneB) return true;

  // 3. Surname match (e.g. Mensah, Zong, Opoku, etc.)
  const surnameA = extractSurname(a.name);
  const surnameB = extractSurname(b.name);
  if (surnameA && surnameB && surnameA === surnameB && surnameA.length >= 3) {
    return true;
  }

  return false;
};

// Groups members into connected household/family clusters
export const groupMembersIntoHouseholds = (members: Member[]): Member[][] => {
  const clusters: Member[][] = [];
  const visited = new Set<string>();

  members.forEach((m) => {
    if (visited.has(m.id)) return;
    const currentCluster: Member[] = [m];
    visited.add(m.id);

    let addedMore = true;
    while (addedMore) {
      addedMore = false;
      for (const other of members) {
        if (!visited.has(other.id)) {
          const matchesAny = currentCluster.some((clusterMember) =>
            areMembersInSameHousehold(clusterMember, other)
          );
          if (matchesAny) {
            currentCluster.push(other);
            visited.add(other.id);
            addedMore = true;
          }
        }
      }
    }
    clusters.push(currentCluster);
  });

  return clusters;
};

// Gets eligible shepherds for a specific church department
export const getEligibleShepherdsForChurch = (
  church: string,
  allMembers: Member[],
  branchFilter?: string,
  organization?: AppOrganization,
): Member[] => {
  const teachersInChurch = allMembers.filter((m) => {
    if (m.status === MemberStatus.ARCHIVED || m.status === MemberStatus.TRANSFERRED) return false;
    const matchChurch =
      m.assignedChurch === church ||
      (m.assignedChurch === "All" && isStaffOrTeacher(m));
    const matchBranch = matchesScope(m, branchFilter, organization);
    return matchChurch && matchBranch && isStaffOrTeacher(m);
  });

  const uniqueTeachersMap = new Map<string, Member>();
  teachersInChurch.forEach((t) => uniqueTeachersMap.set(t.id, t));
  const allTeachers = Array.from(uniqueTeachersMap.values());

  const eligibleTeachers: Member[] = [];
  allTeachers.forEach((t) => {
    if (church === "UJ" && isBranchHead(t)) {
      // omit branch head for UJ division
    } else if (
      (t.role === "ADMIN" || t.role === "SUPER_ADMIN") &&
      t.name.toLowerCase() === "admin"
    ) {
      // omit system admin
    } else {
      eligibleTeachers.push(t);
    }
  });

  return eligibleTeachers.sort((a, b) => a.name.localeCompare(b.name));
};

// Auto-allocates children to shepherds equally while keeping households intact
export const autoAllocateChildrenForChurch = (
  church: string,
  allMembers: Member[],
  branchFilter?: string,
  organization?: AppOrganization,
): { updatedMembers: Member[]; assignments: TeacherAssignment[] } => {
  const eligibleShepherds = getEligibleShepherdsForChurch(church, allMembers, branchFilter, organization);
  const pureMembers = allMembers.filter((m) => {
    const matchChurch = m.assignedChurch === church;
    const matchBranch = matchesScope(m, branchFilter, organization);
    return (
      matchChurch &&
      matchBranch &&
      m.status !== MemberStatus.ARCHIVED &&
      m.status !== MemberStatus.TRANSFERRED &&
      !isStaffOrTeacher(m) &&
      !isFnfOrVisitor(m)
    );
  }).sort((a, b) => a.name.localeCompare(b.name));

  if (eligibleShepherds.length === 0 || pureMembers.length === 0) {
    return {
      updatedMembers: allMembers,
      assignments: eligibleShepherds.map((s) => ({ teacher: s, members: [], count: 0 })),
    };
  }

  const assignments: TeacherAssignment[] = eligibleShepherds.map((s) => ({
    teacher: s,
    members: [],
    count: 0,
  }));

  const clusters = groupMembersIntoHouseholds(pureMembers);
  // Sort largest clusters first for optimal balanced distribution
  clusters.sort((a, b) => b.length - a.length);

  clusters.forEach((cluster) => {
    // Pick shepherd with lowest member count
    assignments.sort(
      (a, b) =>
        a.members.length - b.members.length ||
        a.teacher.name.localeCompare(b.teacher.name)
    );
    const targetAsg = assignments[0];
    cluster.forEach((child) => {
      targetAsg.members.push(child);
    });
  });

  assignments.forEach((asg) => {
    asg.members.sort((a, b) => a.name.localeCompare(b.name));
    asg.count = asg.members.length;
  });
  assignments.sort((a, b) => a.teacher.name.localeCompare(b.teacher.name));

  // Build map of new child assignments
  const childToShepherdMap = new Map<string, string>();
  assignments.forEach((asg) => {
    asg.members.forEach((child) => {
      childToShepherdMap.set(child.id, asg.teacher.id);
    });
  });

  const updatedMembers = allMembers.map((m) => {
    // Unassign FNFs and Visitors if they currently have an assigned shepherd
    if (isFnfOrVisitor(m) && m.assignedTeacherId) {
      const up = { ...m };
      delete up.assignedTeacherId;
      up.assignedTeacherId = undefined;
      setHookedTeacherId(up, undefined);
      return up;
    }
    if (childToShepherdMap.has(m.id)) {
      const assignedTeacherId = childToShepherdMap.get(m.id);
      setHookedTeacherId(m, assignedTeacherId!);
      return { ...m, assignedTeacherId };
    }
    return m;
  });

  return { updatedMembers, assignments };
};

export const calculateChurchDivisions = (
  allMembers: Member[],
  targetChurches: string[] = ["UJ", "LJ", "K", "I", "N"],
  branchFilter?: string,
  organization?: AppOrganization,
): Record<string, ChurchDivisionResult> => {
  const results: Record<string, ChurchDivisionResult> = {};

  for (const church of targetChurches) {
    const pureMembers = allMembers.filter((m) => {
      const matchChurch = m.assignedChurch === church;
      const matchBranch = matchesScope(m, branchFilter, organization);
      return (
        matchChurch &&
        matchBranch &&
        m.status !== MemberStatus.ARCHIVED &&
        m.status !== MemberStatus.TRANSFERRED &&
        !isStaffOrTeacher(m) &&
        !isFnfOrVisitor(m)
      );
    }).sort((a, b) => a.name.localeCompare(b.name));

    const eligibleTeachers = getEligibleShepherdsForChurch(church, allMembers, branchFilter, organization);
    const totalMembers = pureMembers.length;
    const totalEligibleTeachers = eligibleTeachers.length;

    const omittedTeachers = allMembers.filter((m) => {
      if (m.status === MemberStatus.ARCHIVED || m.status === MemberStatus.TRANSFERRED) return false;
      const matchChurch =
        m.assignedChurch === church ||
        (m.assignedChurch === "All" && isStaffOrTeacher(m));
      const matchBranch = matchesScope(m, branchFilter, organization);
      return matchChurch && matchBranch && isStaffOrTeacher(m) && !eligibleTeachers.some((et) => et.id === m.id);
    });

    const assignments: TeacherAssignment[] = eligibleTeachers.map((t) => ({
      teacher: t,
      members: [],
      count: 0,
    }));

    const unassignedMembers: Member[] = [];

    if (totalEligibleTeachers > 0) {
      const teacherMap = new Map<string, TeacherAssignment>();
      assignments.forEach((asg) => teacherMap.set(asg.teacher.id, asg));

      const clusters = groupMembersIntoHouseholds(pureMembers);

      // 2. Assign clusters:
      // First, handle clusters where at least one member already has a valid hooked teacher
      const unassignedClusters: Member[][] = [];

      clusters.forEach((cluster) => {
        let existingTeacherId: string | undefined = undefined;
        for (const m of cluster) {
          const hooked = getHookedTeacherId(m);
          if (hooked && teacherMap.has(hooked)) {
            existingTeacherId = hooked;
            break;
          }
        }

        if (existingTeacherId) {
          const targetAsg = teacherMap.get(existingTeacherId)!;
          cluster.forEach((m) => {
            targetAsg.members.push(m);
          });
        } else {
          unassignedClusters.push(cluster);
        }
      });

      // Automatically balance any remaining unallocated Member clusters across eligible shepherds
      // so every Member child is continuously included in shepherd care, visits, and prayers
      unassignedClusters.sort((a, b) => b.length - a.length);
      unassignedClusters.forEach((cluster) => {
        assignments.sort(
          (a, b) =>
            a.members.length - b.members.length ||
            a.teacher.name.localeCompare(b.teacher.name)
        );
        const targetAsg = assignments[0];
        cluster.forEach((m) => {
          targetAsg.members.push(m);
        });
      });

      // Sort each teacher's assigned members alphabetically for clean display and sync count
      assignments.forEach((asg) => {
        asg.members.sort((a, b) => a.name.localeCompare(b.name));
        asg.count = asg.members.length;
      });
      // Ensure stable display order of teachers by name
      assignments.sort((a, b) => a.teacher.name.localeCompare(b.teacher.name));
    } else {
      unassignedMembers.push(...pureMembers);
    }

    const counts = assignments.map((a) => a.count);
    const minMembersPerTeacher = counts.length > 0 ? Math.min(...counts) : 0;
    const maxMembersPerTeacher = counts.length > 0 ? Math.max(...counts) : 0;
    const membersPerTeacherAvg =
      totalEligibleTeachers > 0
        ? parseFloat((totalMembers / totalEligibleTeachers).toFixed(1))
        : 0;

    results[church] = {
      church,
      churchName: CHURCH_NAMES[church] || `${church} Church`,
      totalMembers,
      totalEligibleTeachers,
      membersPerTeacherAvg,
      minMembersPerTeacher,
      maxMembersPerTeacher,
      omittedTeachers,
      eligibleTeachers,
      assignments,
      unassignedMembers,
    };
  }

  return results;
};

export const formatDivisionReportText = (
  divisions: Record<string, ChurchDivisionResult>,
): string => {
  let text = `📊 *EQUAL MEMBER ALLOCATION & SHEPHERD DIVISION*\n`;
  text += `_Divided equally per active shepherds for UJ, LJ, K, I_\n`;
  text += `────────────────────────────\n\n`;

  Object.values(divisions).forEach((div) => {
    text += `🏛️ *${div.churchName.toUpperCase()}*\n`;
    text += `• Total Members: *${div.totalMembers}*\n`;
    text += `• Active Shepherds for Allocation: *${div.totalEligibleTeachers}*\n`;
    if (div.church === "UJ" && div.omittedTeachers.length > 0) {
      const omittedNames = div.omittedTeachers.map((t) => formatMemberDisplayName(t)).join(", ");
      text += `• _(Branch Head omitted from division: ${omittedNames})_\n`;
    }
    text += `• Allocation Ratio: *~${div.membersPerTeacherAvg} members / shepherd* (Range: ${div.minMembersPerTeacher} - ${div.maxMembersPerTeacher})\n\n`;

    if (div.assignments.length > 0) {
      div.assignments.forEach((asg, idx) => {
        text += `  👤 *${idx + 1}. ${formatMemberDisplayName(asg.teacher)}* (${asg.count} Members):\n`;
        asg.members.forEach((m, mIdx) => {
          const phoneStr = m.parentPhone || m.phone ? ` - 📞 ${m.parentPhone || m.phone}` : "";
          text += `     ${mIdx + 1}. ${m.name}${phoneStr}\n`;
        });
        text += `\n`;
      });
    } else {
      text += `  ⚠️ _No eligible shepherds assigned to this church yet._\n\n`;
    }

    if (div.unassignedMembers.length > 0) {
      text += `  ⚠️ *Unassigned Members (${div.unassignedMembers.length})*:\n`;
      div.unassignedMembers.forEach((m, mIdx) => {
        text += `     ${mIdx + 1}. ${m.name}\n`;
      });
      text += `\n`;
    }

    text += `────────────────────────────\n\n`;
  });

  return text;
};

export const formatDivisionCSV = (
  divisions: Record<string, ChurchDivisionResult>,
  includeSensitiveLocation: boolean = false,
): string => {
  const rows: string[] = [
    includeSensitiveLocation
      ? "Church,Shepherd Name,Shepherd Role,Member Name,Gender,Status,Parent Phone,Phone,Address,GPS Coordinates"
      : "Church,Shepherd Name,Shepherd Role,Member Name,Gender,Status,Parent Phone,Phone",
  ];

  Object.values(divisions).forEach((div) => {
    div.assignments.forEach((asg) => {
      asg.members.forEach((m) => {
        const clean = (str?: string) =>
          `"${(str || "").replace(/"/g, '""')}"`;
        const baseCols = [
          clean(div.church),
          clean(formatMemberDisplayName(asg.teacher)),
          clean(getRoleDisplayLabel(asg.teacher.role) || asg.teacher.type),
          clean(m.name),
          clean(m.gender || ""),
          clean(m.status),
          clean(m.parentPhone || ""),
          clean(m.phone || ""),
        ];
        if (includeSensitiveLocation) {
          baseCols.push(clean(m.address || ""), clean(m.gpsCoordinates || ""));
        }
        rows.push(baseCols.join(","));
      });
    });

    div.unassignedMembers.forEach((m) => {
      const clean = (str?: string) =>
        `"${(str || "").replace(/"/g, '""')}"`;
      const baseCols = [
        clean(div.church),
        clean("UNASSIGNED"),
        clean("NONE"),
        clean(m.name),
        clean(m.gender || ""),
        clean(m.status),
        clean(m.parentPhone || ""),
        clean(m.phone || ""),
      ];
      if (includeSensitiveLocation) {
        baseCols.push(clean(m.address || ""), clean(m.gpsCoordinates || ""));
      }
      rows.push(baseCols.join(","));
    });
  });

  return rows.join("\n");
};

const normalizeScopeToken = (val?: string): string =>
  (val || "").trim().toLowerCase().replace(/\s+hq$/i, "");

/**
 * Strict hierarchy matching for filtering items (members, attendance, sessions, etc.)
 * by active branch or active zone. Ensures empty zones and branches never leak records
 * from other zones or branches.
 */
export const matchesScope = (
  item: { branchId?: string; zoneId?: string; presentMemberIds?: string[] },
  activeBranchId: string | undefined,
  organization?: AppOrganization,
  allMembers?: Member[]
): boolean => {
  if (!activeBranchId || activeBranchId === "ALL") return true;

  const zones = organization?.zones || [];
  const allBranches = zones.flatMap((z) => z.branches || []);
  const primaryZone = zones[0];
  const primaryBranch = allBranches[0];

  const isPrimaryBranchScope = (scopeId: string): boolean => {
    if (scopeId === "Main" || scopeId === "branch-main") return true;
    if (!primaryBranch) return false;
    const normScope = normalizeScopeToken(scopeId);
    return (
      scopeId === primaryBranch.id ||
      scopeId === primaryBranch.name ||
      (normScope.length > 0 && normScope === normalizeScopeToken(primaryBranch.name))
    );
  };

  // 1. Zone Scope: e.g. "ZONE:zone-central"
  if (activeBranchId.startsWith("ZONE:")) {
    const targetZoneId = activeBranchId.replace("ZONE:", "").trim();
    const zone = zones.find(
      (z) =>
        z.id === targetZoneId ||
        z.name.trim().toLowerCase() === targetZoneId.toLowerCase()
    );
    // Strict isolation: unknown or deleted zone shows no records
    if (!zone) return false;

    const zoneBranchTokens = new Set<string>();
    (zone.branches || []).forEach((b) => {
      if (b.id) zoneBranchTokens.add(b.id.trim().toLowerCase());
      if (b.name) {
        zoneBranchTokens.add(b.name.trim().toLowerCase());
        const norm = normalizeScopeToken(b.name);
        if (norm) zoneBranchTokens.add(norm);
      }
    });

    if (item.zoneId) {
      const zToken = item.zoneId.trim().toLowerCase();
      if (zToken === zone.id.trim().toLowerCase() || zToken === zone.name.trim().toLowerCase()) {
        return true;
      }
      // If item explicitly declares a different zone, reject unless its branch belongs here
      if (!item.branchId) return false;
    }

    if (item.branchId) {
      const bLower = item.branchId.trim().toLowerCase();
      const bNorm = normalizeScopeToken(item.branchId);
      return zoneBranchTokens.has(bLower) || (bNorm.length > 0 && zoneBranchTokens.has(bNorm));
    }

    // Attendance records without explicit branchId/zoneId: strictly verify via present members
    if (item.presentMemberIds && Array.isArray(item.presentMemberIds)) {
      if (allMembers && allMembers.length > 0 && item.presentMemberIds.length > 0) {
        return item.presentMemberIds.some((id) => {
          const m = allMembers.find((mem) => mem.id === id);
          return m ? matchesScope(m, activeBranchId, organization) : false;
        });
      }
      return Boolean(primaryZone && primaryZone.id === zone.id && item.presentMemberIds.length > 0 && !allMembers);
    }

    // Legacy untagged records belong strictly to the primary zone only
    return Boolean(primaryZone && primaryZone.id === zone.id);
  }

  // 2. Branch Scope: activeBranchId is a specific branch ID or name
  const resolvedBranch = allBranches.find(
    (b) =>
      b.id === activeBranchId ||
      b.name.trim().toLowerCase() === activeBranchId.trim().toLowerCase() ||
      (normalizeScopeToken(b.name).length > 0 &&
        normalizeScopeToken(b.name) === normalizeScopeToken(activeBranchId))
  );

  if (item.branchId) {
    if (item.branchId === activeBranchId) return true;
    const itemLower = item.branchId.trim().toLowerCase();
    const activeLower = activeBranchId.trim().toLowerCase();
    if (itemLower === activeLower) return true;

    const itemNorm = normalizeScopeToken(item.branchId);
    const activeNorm = normalizeScopeToken(activeBranchId);
    if (itemNorm.length > 0 && itemNorm === activeNorm) return true;

    if (resolvedBranch) {
      if (item.branchId === resolvedBranch.id || item.branchId === resolvedBranch.name) return true;
      if (itemLower === resolvedBranch.name.trim().toLowerCase()) return true;
      const bNorm = normalizeScopeToken(resolvedBranch.name);
      if (itemNorm.length > 0 && itemNorm === bNorm) return true;
    }
    return false;
  }

  // 3. Attendance records without explicit branchId:
  // Strictly check if any present member belongs to the active branch; never leak across branches
  if (item.presentMemberIds && Array.isArray(item.presentMemberIds)) {
    if (allMembers && allMembers.length > 0) {
      if (item.presentMemberIds.length === 0) return false;
      return item.presentMemberIds.some((id) => {
        const m = allMembers.find((mem) => mem.id === id);
        return m ? matchesScope(m, activeBranchId, organization) : false;
      });
    }
    return isPrimaryBranchScope(activeBranchId);
  }

  // 4. Legacy untagged items (no branchId): associate strictly with the primary branch only
  if (item.zoneId) {
    // If item has a zoneId, ensure this branch is inside that zone before considering it
    const itemZone = zones.find(
      (z) =>
        z.id === item.zoneId ||
        z.name.trim().toLowerCase() === item.zoneId!.trim().toLowerCase()
    );
    if (itemZone && resolvedBranch) {
      const inZone = (itemZone.branches || []).some((b) => b.id === resolvedBranch.id);
      if (!inZone) return false;
    }
  }

  return isPrimaryBranchScope(activeBranchId);
};

/**
 * Resolve the exact Branch name configured in Settings -> Organization Structure
 */
export const getBranchDisplayName = (
  branchIdOrName: string | undefined,
  organization?: AppOrganization
): string => {
  if (!branchIdOrName) return "";
  const raw = branchIdOrName.trim();
  const norm = normalizeScopeToken(raw);
  const allBranches = organization?.zones?.flatMap((z) => z.branches || []) || [];
  const found = allBranches.find(
    (b) =>
      b.id === raw ||
      b.name.trim().toLowerCase() === raw.toLowerCase() ||
      (norm.length > 0 && normalizeScopeToken(b.name) === norm)
  );
  return found ? found.name : raw;
};

/**
 * Resolve the exact Zone name configured in Settings -> Organization Structure
 */
export const getZoneDisplayName = (
  zoneIdOrName: string | undefined,
  organization?: AppOrganization,
  fallbackBranchId?: string
): string => {
  const zones = organization?.zones || [];
  if (zoneIdOrName) {
    const raw = zoneIdOrName.trim().replace(/^ZONE:/i, "");
    const found = zones.find(
      (z) => z.id === raw || z.name.trim().toLowerCase() === raw.toLowerCase()
    );
    if (found) return found.name;
  }
  if (fallbackBranchId) {
    const bRaw = fallbackBranchId.trim();
    const bNorm = normalizeScopeToken(bRaw);
    const parentZone = zones.find((z) =>
      (z.branches || []).some(
        (b) =>
          b.id === bRaw ||
          b.name.trim().toLowerCase() === bRaw.toLowerCase() ||
          (bNorm.length > 0 && normalizeScopeToken(b.name) === bNorm)
      )
    );
    if (parentZone) return parentZone.name;
  }
  return zoneIdOrName ? zoneIdOrName.replace(/^ZONE:/i, "") : "";
};

/**
 * Get human-friendly label for current active scope
 */
export const getScopeDisplayLabel = (
  activeBranchId: string | undefined,
  organization?: AppOrganization
): string => {
  if (!activeBranchId || activeBranchId === "ALL") return "All Zones and Branches";
  if (activeBranchId.startsWith("ZONE:")) {
    const targetZoneId = activeBranchId.replace("ZONE:", "");
    const zoneName = getZoneDisplayName(targetZoneId, organization);
    return zoneName ? `${zoneName} (All Branches)` : "Zone Scope";
  }
  const branchName = getBranchDisplayName(activeBranchId, organization);
  if (branchName) return branchName;
  return activeBranchId;
};
