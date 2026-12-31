import React, { useState, useMemo, useEffect } from "react";
import { AppData, Member, MemberStatus, Church, Role } from "../types";
import { saveMembers } from "../services/storageService";
import {
  getEligibleShepherdsForChurch,
  autoAllocateChildrenForChurch,
  groupMembersIntoHouseholds,
  areMembersInSameHousehold,
  extractSurname,
  setHookedTeacherId,
  CHURCH_NAMES,
  isStaffOrTeacher,
  isFnfOrVisitor,
  isExplicitlySolo,
  isExplicitlyLinkedFamily,
  matchesScope,
  getScopeDisplayLabel,
  getBranchDisplayName,
  formatMemberDisplayName,
} from "../lib/teacherDivision";
import { SmoothHorizontalMenu } from "./SmoothHorizontalMenu";
import {
  Users,
  UserCheck,
  ArrowRightLeft,
  Save,
  RotateCcw,
  Search,
  CheckCircle2,
  AlertCircle,
  Home,
  Check,
  ChevronDown,
  UserX,
  Phone,
  Layers,
  ArrowRight,
  ArrowLeft,
  Columns,
  Grid,
  Undo2,
  X,
  HeartHandshake,
  Link2,
  RefreshCw,
  ShieldCheck,
  MapPin,
  Plus,
} from "lucide-react";
import { MemberAvatar } from "./MemberAvatar";
import { ModalPortal } from "./ModalPortal";

interface ShepherdAllocationManagerProps {
  data: AppData;
  onUpdate: () => void;
  currentUser: Member;
  activeBranchId?: string;
}

interface RecentMove {
  childId: string;
  childName: string;
  fromShepherdId: string | null;
  fromShepherdName: string;
  toShepherdId: string | null;
  toShepherdName: string;
  clusterIds: string[];
  count: number;
}

export const ShepherdAllocationManager: React.FC<ShepherdAllocationManagerProps> = ({
  data,
  onUpdate,
  currentUser,
  activeBranchId,
}) => {
  const isSuperAdmin =
    currentUser.role === Role.SUPER_ADMIN ||
    currentUser.role === "SUPER_ADMIN" ||
    currentUser.name?.toLowerCase().trim() === "emmanuel gyan";
  const isAdmin = isSuperAdmin || currentUser.role === Role.ADMIN || currentUser.role === "ADMIN";
  const isBranchCoordinator =
    currentUser.role === Role.BRANCH_COORDINATOR || currentUser.role === "BRANCH_COORDINATOR";
  const isLeadership =
    isAdmin ||
    isBranchCoordinator ||
    currentUser.role === Role.DIRECTORATE_HEAD ||
    currentUser.role === "DIRECTORATE_HEAD" ||
    currentUser.role === Role.ZONAL_HEAD ||
    currentUser.role === "ZONAL_HEAD";

  // Check the church the shepherd belongs to
  const userMember = data.members.find((m) => m.id === currentUser.id) || currentUser;
  const shepherdChurch =
    userMember.assignedChurch &&
    userMember.assignedChurch !== "All" &&
    userMember.assignedChurch !== "CM"
      ? userMember.assignedChurch
      : undefined;

  // Shepherds/teachers who are not full leadership are strictly locked to their assigned church
  const isShepherdScoped = !isLeadership && !!shepherdChurch;

  const allSystemChurches = useMemo(() => {
    return data.settings?.churches || ["UJ", "LJ", "K", "I"];
  }, [data.settings?.churches]);

  const availableChurches = useMemo(() => {
    if (isShepherdScoped && shepherdChurch) {
      return [shepherdChurch];
    }
    return allSystemChurches;
  }, [isShepherdScoped, shepherdChurch, allSystemChurches]);

  const [selectedChurch, setSelectedChurch] = useState<string>(() => {
    if (isShepherdScoped && shepherdChurch) {
      return shepherdChurch;
    }
    return availableChurches[0] || "UJ";
  });

  // Keep selectedChurch strictly locked to shepherd's church
  useEffect(() => {
    if (isShepherdScoped && shepherdChurch && selectedChurch !== shepherdChurch) {
      setSelectedChurch(shepherdChurch);
    }
  }, [isShepherdScoped, shepherdChurch, selectedChurch]);

  const [viewMode, setViewMode] = useState<"GRID" | "SIDE_BY_SIDE">("GRID");
  const [branchFilter, setBranchFilter] = useState<string>(() => {
    if (isShepherdScoped && userMember.branchId) {
      return userMember.branchId;
    }
    return activeBranchId || "ALL";
  });

  useEffect(() => {
    if (isShepherdScoped && userMember.branchId) {
      if (branchFilter !== userMember.branchId) setBranchFilter(userMember.branchId);
    } else {
      const next = activeBranchId || "ALL";
      if (branchFilter !== next) setBranchFilter(next);
    }
  }, [isShepherdScoped, userMember.branchId, activeBranchId, branchFilter]);
  const [searchQuery, setSearchQuery] = useState("");
  const [loadFilter, setLoadFilter] = useState<"ALL" | "OVER" | "UNDER" | "BALANCED">("ALL");
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isSavingToDb, setIsSavingToDb] = useState(false);
  const [lastSavedTime, setLastSavedTime] = useState<string>("");

  // Local working copy of all members
  const [workingMembers, setWorkingMembers] = useState<Member[]>(data.members);

  // Move history for visual transparency & undo
  const [recentMove, setRecentMove] = useState<RecentMove | null>(null);
  const [justMovedChildIds, setJustMovedChildIds] = useState<Set<string>>(new Set());

  // Modal state for moving a child
  const [movingChild, setMovingChild] = useState<Member | null>(null);
  const [moveWithHousehold, setMoveWithHousehold] = useState<boolean>(true);

  // Modal state for deciding family / household relationships
  const [familyManagingChild, setFamilyManagingChild] = useState<Member | null>(null);
  const [linkTargetMemberId, setLinkTargetMemberId] = useState<string>("");
  const [customFamilyNameInput, setCustomFamilyNameInput] = useState<string>("");

  // Side-by-Side Mode Shepherds
  const [leftShepherdId, setLeftShepherdId] = useState<string>("");
  const [rightShepherdId, setRightShepherdId] = useState<string>("");

  useEffect(() => {
    setWorkingMembers(data.members);
  }, [data.members]);

  // Eligible shepherds in the selected church
  const eligibleShepherds = useMemo(() => {
    return getEligibleShepherdsForChurch(
      selectedChurch,
      workingMembers,
      branchFilter,
      data.settings?.organization
    );
  }, [selectedChurch, workingMembers, branchFilter, data.settings?.organization]);

  // Default side-by-side shepherds when eligibleShepherds load
  useEffect(() => {
    if (eligibleShepherds.length >= 2) {
      if (!leftShepherdId || !eligibleShepherds.some((s) => s.id === leftShepherdId)) {
        setLeftShepherdId(eligibleShepherds[0].id);
      }
      if (!rightShepherdId || !eligibleShepherds.some((s) => s.id === rightShepherdId)) {
        setRightShepherdId(eligibleShepherds[1].id);
      }
    } else if (eligibleShepherds.length === 1) {
      setLeftShepherdId(eligibleShepherds[0].id);
      setRightShepherdId("");
    }
  }, [eligibleShepherds, leftShepherdId, rightShepherdId]);

  // Pure children in the selected church (Regular members only - excluding Staff, FNFs and First Timers)
  const churchChildren = useMemo(() => {
    return workingMembers.filter((m) => {
      const matchChurch = m.assignedChurch === selectedChurch;
      const matchBranch = matchesScope(m, branchFilter, data.settings?.organization);
      return (
        matchChurch &&
        matchBranch &&
        m.status !== MemberStatus.ARCHIVED &&
        m.status !== MemberStatus.TRANSFERRED &&
        !isStaffOrTeacher(m) &&
        !isFnfOrVisitor(m)
      );
    }).sort((a, b) => a.name.localeCompare(b.name));
  }, [selectedChurch, workingMembers, branchFilter, data.settings?.organization]);

  // Map of shepherdId -> list of assigned children
  const allocationsMap = useMemo(() => {
    const map = new Map<string, Member[]>();
    eligibleShepherds.forEach((s) => map.set(s.id, []));

    churchChildren.forEach((child) => {
      const shepherdId = child.assignedTeacherId;
      if (shepherdId && map.has(shepherdId)) {
        map.get(shepherdId)!.push(child);
      }
    });

    return map;
  }, [eligibleShepherds, churchChildren]);

  // Unassigned children in the selected church
  const unassignedChildren = useMemo(() => {
    const eligibleIds = new Set(eligibleShepherds.map((s) => s.id));
    return churchChildren.filter(
      (c) => !c.assignedTeacherId || !eligibleIds.has(c.assignedTeacherId)
    );
  }, [churchChildren, eligibleShepherds]);

  // Stats
  const totalChildren = churchChildren.length;
  const totalShepherds = eligibleShepherds.length;
  const targetPerShepherd = totalShepherds > 0 ? Math.ceil(totalChildren / totalShepherds) : 0;

  // Household clusters
  const allHouseholdClusters = useMemo(() => {
    return groupMembersIntoHouseholds(churchChildren);
  }, [churchChildren]);

  const getHouseholdSiblings = (child: Member): Member[] => {
    const cluster = allHouseholdClusters.find((cl) => cl.some((m) => m.id === child.id));
    return cluster ? cluster.filter((m) => m.id !== child.id) : [];
  };

  // Centralized DB Auto-Save & Synchronous React Propagation
  const persistChanges = async (newMembers: Member[]) => {
    setWorkingMembers(newMembers);
    setIsSavingToDb(true);
    try {
      await saveMembers(newMembers);
      onUpdate();
      setLastSavedTime(
        new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
      );
      setHasUnsavedChanges(false);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      console.error("Failed to auto-save shepherd allocation changes to database:", err);
    } finally {
      setIsSavingToDb(false);
    }
  };

  // Explicitly assigned FNFs and First Timers remain assigned to their shepherd for Outreach care

  // Record movement & update working copy with instant DB persistence
  const executeMove = async (
    child: Member,
    newShepherdId: string | null,
    includeHousehold: boolean
  ) => {
    const cluster = includeHousehold
      ? allHouseholdClusters.find((cl) => cl.some((m) => m.id === child.id)) || [child]
      : [child];
    const clusterIds = new Set(cluster.map((m) => m.id));

    const fromShepherdId = child.assignedTeacherId || null;
    const fromShepherd = eligibleShepherds.find((s) => s.id === fromShepherdId);
    const toShepherd = eligibleShepherds.find((s) => s.id === newShepherdId);

    const updated = workingMembers.map((m) => {
      if (clusterIds.has(m.id)) {
        const up = { ...m };
        if (newShepherdId) {
          up.assignedTeacherId = newShepherdId;
          setHookedTeacherId(up, newShepherdId);
        } else {
          delete up.assignedTeacherId;
          up.assignedTeacherId = undefined;
          setHookedTeacherId(up, undefined);
        }
        return up;
      }
      return m;
    });

    // Save recent move for user visibility & undo
    setRecentMove({
      childId: child.id,
      childName: child.name,
      fromShepherdId,
      fromShepherdName: fromShepherd ? fromShepherd.name : "Unassigned Tray",
      toShepherdId: newShepherdId,
      toShepherdName: toShepherd ? toShepherd.name : "Unassigned Tray",
      clusterIds: Array.from(clusterIds),
      count: cluster.length,
    });

    setJustMovedChildIds(clusterIds);
    setMovingChild(null);
    await persistChanges(updated);
  };

  // Undo the most recent move
  const handleUndoRecentMove = async () => {
    if (!recentMove) return;

    const { fromShepherdId, clusterIds } = recentMove;
    const idsSet = new Set(clusterIds);

    const updated = workingMembers.map((m) => {
      if (idsSet.has(m.id)) {
        const up = { ...m };
        if (fromShepherdId) {
          up.assignedTeacherId = fromShepherdId;
          setHookedTeacherId(up, fromShepherdId);
        } else {
          delete up.assignedTeacherId;
          up.assignedTeacherId = undefined;
          setHookedTeacherId(up, undefined);
        }
        return up;
      }
      return m;
    });

    setRecentMove(null);
    setJustMovedChildIds(new Set());
    await persistChanges(updated);
  };

  // Move all children from one shepherd to another
  const moveAllChildrenFromShepherd = async (sourceShepherdId: string, targetShepherdId: string | null) => {
    const fromShepherd = eligibleShepherds.find((s) => s.id === sourceShepherdId);
    const toShepherd = eligibleShepherds.find((s) => s.id === targetShepherdId);

    const childrenToMove = (allocationsMap.get(sourceShepherdId) || []);
    const movedIds = new Set(childrenToMove.map((c) => c.id));

    const updated = workingMembers.map((m) => {
      if (m.assignedTeacherId === sourceShepherdId && m.assignedChurch === selectedChurch) {
        const up = { ...m };
        if (targetShepherdId) {
          up.assignedTeacherId = targetShepherdId;
          setHookedTeacherId(up, targetShepherdId);
        } else {
          delete up.assignedTeacherId;
          up.assignedTeacherId = undefined;
          setHookedTeacherId(up, undefined);
        }
        return up;
      }
      return m;
    });

    setRecentMove({
      childId: "",
      childName: `All ${childrenToMove.length} children`,
      fromShepherdId: sourceShepherdId,
      fromShepherdName: fromShepherd ? fromShepherd.name : "Shepherd",
      toShepherdId: targetShepherdId,
      toShepherdName: toShepherd ? toShepherd.name : "Unassigned Tray",
      clusterIds: Array.from(movedIds),
      count: childrenToMove.length,
    });

    setJustMovedChildIds(movedIds);
    await persistChanges(updated);
  };

  // User Family Decision: Explicitly separate child from household ("Not a family")
  const handleSeparateFromFamily = async (child: Member) => {
    const soloId = `SOLO-${child.id}`;
    const updated = workingMembers.map((m) =>
      m.id === child.id ? { ...m, householdId: soloId, householdName: undefined } : m
    );
    if (familyManagingChild?.id === child.id) {
      setFamilyManagingChild({ ...child, householdId: soloId, householdName: undefined });
    }
    await persistChanges(updated);
  };

  // User Family Decision: Link child with another child as a family / siblings (merges BOTH existing sibling groups transitively)
  const handleLinkAsFamily = async (childA: Member, targetChildId: string, customName?: string) => {
    if (!targetChildId || childA.id === targetChildId) return;
    const target = workingMembers.find((m) => m.id === targetChildId);
    if (!target) return;

    const childAExistingId =
      childA.householdId && !childA.householdId.startsWith("SOLO")
        ? childA.householdId
        : undefined;
    const targetExistingId =
      target.householdId && !target.householdId.startsWith("SOLO")
        ? target.householdId
        : undefined;

    const sharedId = childAExistingId || targetExistingId || `FAM-${Date.now()}`;
    const familyName =
      customName?.trim() || childA.householdName || target.householdName || undefined;

    const updated = workingMembers.map((m) => {
      const inCluster =
        m.id === childA.id ||
        m.id === targetChildId ||
        (childAExistingId && m.householdId === childAExistingId) ||
        (targetExistingId && m.householdId === targetExistingId);
      if (inCluster) {
        return { ...m, householdId: sharedId, householdName: familyName };
      }
      return m;
    });
    setLinkTargetMemberId("");
    setCustomFamilyNameInput("");
    if (familyManagingChild?.id === childA.id) {
      setFamilyManagingChild({ ...childA, householdId: sharedId, householdName: familyName });
    }
    await persistChanges(updated);
  };

  // User Family Decision: Reset child back to automatic heuristic detection
  const handleResetFamilyAuto = async (child: Member) => {
    const updated = workingMembers.map((m) =>
      m.id === child.id ? { ...m, householdId: undefined, householdName: undefined } : m
    );
    if (familyManagingChild?.id === child.id) {
      setFamilyManagingChild({ ...child, householdId: undefined, householdName: undefined });
    }
    await persistChanges(updated);
  };

  // Auto-allocate all children evenly while preserving households
  const handleAutoAllocate = async () => {
    if (eligibleShepherds.length === 0 || totalChildren === 0) return;

    const { updatedMembers } = autoAllocateChildrenForChurch(
      selectedChurch,
      workingMembers,
      branchFilter,
      data.settings?.organization
    );

    setRecentMove({
      childId: "",
      childName: `All ${totalChildren} children`,
      fromShepherdId: null,
      fromShepherdName: "Previous Allocation",
      toShepherdId: null,
      toShepherdName: `Equally Distributed (~${targetPerShepherd} each)`,
      clusterIds: [],
      count: totalChildren,
    });
    await persistChanges(updatedMembers);
  };

  // Distribute unassigned children
  const handleDistributeUnassigned = async () => {
    if (unassignedChildren.length === 0 || eligibleShepherds.length === 0) return;

    const currentMap = new Map<string, number>();
    eligibleShepherds.forEach((s) => {
      currentMap.set(s.id, allocationsMap.get(s.id)?.length || 0);
    });

    const unassignedClusters = groupMembersIntoHouseholds(unassignedChildren);
    unassignedClusters.sort((a, b) => b.length - a.length);

    const childToShepherd = new Map<string, string>();

    unassignedClusters.forEach((cluster) => {
      let minShepherdId = eligibleShepherds[0].id;
      let minCount = currentMap.get(minShepherdId) || 0;

      eligibleShepherds.forEach((s) => {
        const count = currentMap.get(s.id) || 0;
        if (count < minCount) {
          minCount = count;
          minShepherdId = s.id;
        }
      });

      cluster.forEach((child) => {
        childToShepherd.set(child.id, minShepherdId);
      });
      currentMap.set(minShepherdId, minCount + cluster.length);
    });

    const movedIds = new Set(unassignedChildren.map((c) => c.id));
    const updated = workingMembers.map((m) => {
      if (childToShepherd.has(m.id)) {
        const sId = childToShepherd.get(m.id)!;
        setHookedTeacherId(m, sId);
        return { ...m, assignedTeacherId: sId };
      }
      return m;
    });

    setRecentMove({
      childId: "",
      childName: `${unassignedChildren.length} unassigned children`,
      fromShepherdId: null,
      fromShepherdName: "Unassigned Tray",
      toShepherdId: null,
      toShepherdName: "Balanced Shepherds",
      clusterIds: Array.from(movedIds),
      count: unassignedChildren.length,
    });
    setJustMovedChildIds(movedIds);
    await persistChanges(updated);
  };

  const handleClearAllInChurch = async () => {
    if (!window.confirm(`Are you sure you want to unassign all children in ${selectedChurch} Church?`)) {
      return;
    }
    const updated = workingMembers.map((m) => {
      if (m.assignedChurch === selectedChurch && !isStaffOrTeacher(m)) {
        const up = { ...m };
        delete up.assignedTeacherId;
        up.assignedTeacherId = undefined;
        setHookedTeacherId(up, undefined);
        return up;
      }
      return m;
    });
    await persistChanges(updated);
  };

  const matchesSearch = (member: Member) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      member.name.toLowerCase().includes(q) ||
      (member.phone && member.phone.includes(q)) ||
      (member.parentPhone && member.parentPhone.includes(q))
    );
  };

  const leftShepherd = eligibleShepherds.find((s) => s.id === leftShepherdId);
  const rightShepherd = eligibleShepherds.find((s) => s.id === rightShepherdId);

  const leftChildren = leftShepherd
    ? (allocationsMap.get(leftShepherd.id) || []).filter(matchesSearch)
    : [];
  const rightChildren = rightShepherd
    ? (allocationsMap.get(rightShepherd.id) || []).filter(matchesSearch)
    : [];

  const assignedCount = totalChildren - unassignedChildren.length;
  const coveragePct = totalChildren > 0 ? Math.round((assignedCount / totalChildren) * 100) : 100;
  const scopeLabel = getScopeDisplayLabel(branchFilter, data.settings?.organization);

  const filteredShepherds = useMemo(() => {
    return eligibleShepherds.filter((shepherd) => {
      const count = allocationsMap.get(shepherd.id)?.length || 0;
      const isOver = count > targetPerShepherd + 1;
      const isUnder = count < Math.max(1, targetPerShepherd - 1);
      if (loadFilter === "OVER" && !isOver) return false;
      if (loadFilter === "UNDER" && !isUnder) return false;
      if (loadFilter === "BALANCED" && (isOver || isUnder)) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesShepherd = shepherd.name.toLowerCase().includes(q);
        const matchesAnyChild = (allocationsMap.get(shepherd.id) || []).some(matchesSearch);
        return matchesShepherd || matchesAnyChild;
      }
      return true;
    });
  }, [eligibleShepherds, allocationsMap, targetPerShepherd, loadFilter, searchQuery]);

  return (
    <div className="space-y-5">
      {/* Top Header and Actions */}
      <div className="bg-white rounded-3xl border border-slate-200/80 p-5 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <Users size={20} />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">
                    Shepherd Allocation
                  </h3>
                  <span className="text-[11px] font-bold text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-full border border-slate-200/80">
                    {scopeLabel}
                  </span>
                  {isShepherdScoped && (
                    <span className="text-[11px] font-bold text-purple-700 bg-purple-50 px-2.5 py-0.5 rounded-full border border-purple-200">
                      {CHURCH_NAMES[selectedChurch] || selectedChurch} Church
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  Balance children and households across shepherds with instant cloud sync.
                </p>
              </div>
            </div>
          </div>

          {/* Live Status and Primary Actions */}
          <div className="flex items-center gap-2 flex-wrap">
            {isSavingToDb ? (
              <div className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 border border-amber-200 text-amber-700 rounded-xl text-xs font-bold animate-pulse">
                <RefreshCw size={13} className="animate-spin text-amber-600" />
                <span>Saving...</span>
              </div>
            ) : lastSavedTime || saveSuccess ? (
              <div className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl text-xs font-bold">
                <CheckCircle2 size={14} className="text-emerald-600" />
                <span>Saved {lastSavedTime ? lastSavedTime : ""}</span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-50 border border-slate-200 text-slate-500 rounded-xl text-xs font-semibold">
                <CheckCircle2 size={13} className="text-emerald-500" />
                <span>Synced</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleAutoAllocate}
              disabled={isSavingToDb || eligibleShepherds.length === 0 || totalChildren === 0}
              className="px-3.5 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-all flex items-center gap-1.5 shadow-sm shadow-indigo-200 active:scale-95 disabled:opacity-40"
              title="Automatically distribute all children equally while keeping siblings together"
            >
              <ArrowRightLeft size={14} /> Auto-Balance
            </button>

            <button
              type="button"
              onClick={() => persistChanges(workingMembers)}
              disabled={isSavingToDb}
              className="px-3 py-2 text-xs font-bold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl transition-all flex items-center gap-1.5 active:scale-95 disabled:opacity-50"
              title="Force sync allocations with cloud database"
            >
              <RefreshCw size={13} className={isSavingToDb ? "animate-spin text-indigo-600" : "text-slate-500"} />
              <span className="hidden sm:inline">Sync</span>
            </button>
          </div>
        </div>

        {/* KPI Overview + Coverage Progress Bar */}
        <div className="space-y-3 pt-1">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="bg-slate-50/90 border border-slate-200/70 rounded-2xl p-3.5">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Children</span>
              <div className="text-2xl font-black text-slate-900 mt-0.5">{totalChildren}</div>
              <span className="text-[11px] text-slate-500 font-medium">{CHURCH_NAMES[selectedChurch] || selectedChurch} Church</span>
            </div>

            <div className="bg-indigo-50/50 border border-indigo-100 rounded-2xl p-3.5">
              <span className="text-[10px] font-bold text-indigo-500 uppercase tracking-wider">Shepherds</span>
              <div className="text-2xl font-black text-indigo-800 mt-0.5">{totalShepherds}</div>
              <span className="text-[11px] text-indigo-600/80 font-medium">Active care team</span>
            </div>

            <div className="bg-purple-50/50 border border-purple-100 rounded-2xl p-3.5">
              <span className="text-[10px] font-bold text-purple-500 uppercase tracking-wider">Target Ratio</span>
              <div className="text-2xl font-black text-purple-800 mt-0.5">
                ~{targetPerShepherd}
                <span className="text-xs font-semibold text-purple-500 ml-1">/ shepherd</span>
              </div>
              <span className="text-[11px] text-purple-600/80 font-medium">Balanced quota</span>
            </div>

            <div className={`rounded-2xl p-3.5 border ${unassignedChildren.length > 0 ? "bg-amber-50/70 border-amber-200" : "bg-emerald-50/60 border-emerald-100"}`}>
              <span className={`text-[10px] font-bold uppercase tracking-wider ${unassignedChildren.length > 0 ? "text-amber-600" : "text-emerald-600"}`}>
                Unassigned
              </span>
              <div className={`text-2xl font-black mt-0.5 ${unassignedChildren.length > 0 ? "text-amber-700" : "text-emerald-700"}`}>
                {unassignedChildren.length}
              </div>
              <span className={`text-[11px] font-medium ${unassignedChildren.length > 0 ? "text-amber-700/80" : "text-emerald-700/80"}`}>
                {unassignedChildren.length === 0 ? "Full coverage" : "Awaiting placement"}
              </span>
            </div>
          </div>

          {/* Coverage Bar */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
              <span>Allocation Coverage</span>
              <span className={coveragePct === 100 ? "text-emerald-600" : "text-indigo-600"}>
                {assignedCount} of {totalChildren} assigned ({coveragePct}%)
              </span>
            </div>
            <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  coveragePct === 100 ? "bg-emerald-500" : "bg-indigo-500"
                }`}
                style={{ width: `${coveragePct}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Controls Bar: Church Selector, View Switcher, Capacity Filter, Search */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          {/* Smooth Church Selector */}
          <SmoothHorizontalMenu
            storageKey="shepherd_alloc_church_tabs"
            activeId={selectedChurch}
            className="flex items-center gap-1.5 bg-white border border-slate-200/80 p-1.5 rounded-2xl shadow-2xs"
          >
            {availableChurches.map((church) => {
              const count = workingMembers.filter(
                (m) =>
                  m.assignedChurch === church &&
                  matchesScope(m, branchFilter, data.settings?.organization) &&
                  m.status !== MemberStatus.ARCHIVED &&
                  m.status !== MemberStatus.TRANSFERRED &&
                  !isStaffOrTeacher(m) &&
                  !isFnfOrVisitor(m)
              ).length;
              const isSelected = selectedChurch === church;

              return (
                <button
                  key={church}
                  data-menu-id={church}
                  type="button"
                  onClick={() => {
                    if (isShepherdScoped) return;
                    setSelectedChurch(church);
                    setSearchQuery("");
                    setLoadFilter("ALL");
                  }}
                  disabled={isShepherdScoped}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap flex items-center gap-2 shrink-0 ${
                    isSelected
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                  } ${isShepherdScoped ? "cursor-default" : ""}`}
                >
                  <span>{CHURCH_NAMES[church] || church}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${
                      isSelected ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </SmoothHorizontalMenu>

          {/* View Mode, Load Filter, Search */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center bg-white p-1 rounded-xl border border-slate-200/80 shadow-2xs">
              <button
                type="button"
                onClick={() => setViewMode("GRID")}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  viewMode === "GRID"
                    ? "bg-indigo-50 text-indigo-700"
                    : "text-slate-500 hover:text-slate-700"
                }`}
              >
                <Grid size={13} />
                <span>Roster Grid</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("SIDE_BY_SIDE")}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  viewMode === "SIDE_BY_SIDE"
                    ? "bg-indigo-600 text-white shadow-2xs"
                    : "text-slate-500 hover:text-slate-700"
                }`}
              >
                <Columns size={13} />
                <span>Transfer</span>
              </button>
            </div>

            {viewMode === "GRID" && (
              <div className="flex items-center bg-white p-1 rounded-xl border border-slate-200/80 shadow-2xs gap-0.5">
                {([
                  { id: "ALL", label: "All" },
                  { id: "OVER", label: "High" },
                  { id: "BALANCED", label: "Balanced" },
                  { id: "UNDER", label: "Open" },
                ] as const).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setLoadFilter(f.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                      loadFilter === f.id
                        ? "bg-slate-900 text-white"
                        : "text-slate-500 hover:bg-slate-100"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            )}

            <div className="relative min-w-[190px] flex-1 sm:flex-initial">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search child or shepherd..."
                className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-indigo-500 focus:outline-none placeholder:text-slate-400 shadow-2xs"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Live Recent Movement Banner */}
      {recentMove && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5 shadow-2xs flex items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <CheckCircle2 size={18} />
            </div>
            <div className="text-xs text-emerald-950 font-medium truncate">
              <span className="font-extrabold text-emerald-800">{recentMove.childName}</span>
              {" "}moved from{" "}
              <span className="font-bold underline decoration-emerald-300">{recentMove.fromShepherdName}</span>
              {" "}→{" "}
              <span className="font-bold text-emerald-700 underline decoration-emerald-400">{recentMove.toShepherdName}</span>
              {recentMove.count > 1 && (
                <span className="ml-2 font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full text-[10px]">
                  {recentMove.count} family members
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleUndoRecentMove}
            className="px-3 py-1.5 bg-white hover:bg-emerald-100/70 text-emerald-700 border border-emerald-300 rounded-xl text-xs font-bold transition-all shadow-2xs flex items-center gap-1 shrink-0 active:scale-95"
            title="Revert this move"
          >
            <Undo2 size={12} /> Undo
          </button>
        </div>
      )}

      {/* Unassigned Children Section (if any exist) */}
      {unassignedChildren.length > 0 && (
        <div className="bg-amber-50/70 border border-amber-200/80 rounded-2xl p-4 shadow-xs space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center font-bold">
                <AlertCircle size={18} />
              </div>
              <div>
                <h4 className="text-sm font-extrabold text-amber-900">
                  Unassigned Children ({unassignedChildren.length})
                </h4>
                <p className="text-xs text-amber-700">
                  These children have not yet been placed with a shepherd in {selectedChurch}.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleDistributeUnassigned}
              className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl transition-all shadow-xs flex items-center gap-1.5 self-start sm:self-center active:scale-95"
            >
              <Users size={14} /> Distribute Unassigned Evenly
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2 pt-1 max-h-56 overflow-y-auto pr-1">
            {unassignedChildren.filter(matchesSearch).map((child) => {
              const siblings = getHouseholdSiblings(child);
              const surname = extractSurname(child.name);

              return (
                <div
                  key={child.id}
                  className="bg-white p-2.5 rounded-xl border border-amber-200/60 shadow-2xs flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-800 break-normal whitespace-normal leading-snug">
                      {child.name}
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] text-slate-500 mt-1 flex-wrap">
                      {isExplicitlySolo(child) ? (
                        <button
                          type="button"
                          onClick={() => setFamilyManagingChild(child)}
                          className="inline-flex items-center gap-0.5 font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 px-1 py-0.2 rounded transition-colors"
                          title="User decided: Not a family / Solo. Click to edit."
                        >
                          <UserX size={9} />
                          <span>Solo</span>
                        </button>
                      ) : isExplicitlyLinkedFamily(child) ? (
                        <button
                          type="button"
                          onClick={() => setFamilyManagingChild(child)}
                          className="inline-flex items-center gap-0.5 font-bold text-purple-700 bg-purple-50 border border-purple-200 hover:bg-purple-100 px-1 py-0.2 rounded transition-colors"
                          title="Custom family link. Click to edit."
                        >
                          <Home size={9} />
                          <span>{child.householdName || "Family"} ({siblings.length + 1})</span>
                        </button>
                      ) : siblings.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => setFamilyManagingChild(child)}
                          className="inline-flex items-center gap-0.5 font-bold text-indigo-700 bg-indigo-50 border border-indigo-200/60 hover:bg-indigo-100 px-1 py-0.2 rounded transition-colors cursor-pointer"
                          title="Auto-detected family. Click to decide if family or unlink."
                        >
                          <Home size={9} />
                          <span>{surname || "Household"} ({siblings.length + 1})</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setFamilyManagingChild(child)}
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/80 px-2 py-0.5 rounded-md transition-colors"
                          title="Click to link siblings or manage family"
                        >
                          <Link2 size={10} />
                          <span>Link Family</span>
                        </button>
                      )}
                      {child.parentPhone && (
                        <span className="truncate flex items-center gap-0.5">
                          <Phone size={9} /> {child.parentPhone}
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setMovingChild(child);
                      setMoveWithHousehold(true);
                    }}
                    className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-bold transition-colors flex items-center gap-1 shrink-0"
                  >
                    <span>Assign</span>
                    <ArrowRight size={11} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* MODE 1: SIDE-BY-SIDE DIRECT TRANSFER MODE */}
      {viewMode === "SIDE_BY_SIDE" && eligibleShepherds.length >= 2 && (
        <div className="bg-slate-50/70 border border-slate-200 rounded-3xl p-4 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div>
              <h4 className="text-base font-extrabold text-slate-800 flex items-center gap-2">
                <ArrowRightLeft className="text-indigo-600" size={18} />
                Direct Transfer Mode
              </h4>
              <p className="text-xs text-slate-500">
                Pick a source shepherd and a target shepherd. Click the transfer arrow on any child or family.
              </p>
            </div>

            <div className="text-xs font-bold text-indigo-600 bg-indigo-50 px-3 py-1.5 rounded-xl border border-indigo-200 flex items-center gap-1.5">
              <span>Target Quota: ~{targetPerShepherd} each</span>
            </div>
          </div>

          {/* Two Columns Grid with Transfer Arrows */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* LEFT SHEPHERD COLUMN */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 flex flex-col min-h-[400px]">
              {/* Shepherd Selector Header */}
              <div className="pb-3 border-b border-slate-100 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Shepherd A (Left)</span>
                  <span
                    className={`text-xs font-extrabold px-2.5 py-0.5 rounded-full ${(leftChildren.length || 0) > targetPerShepherd + 1
                      ? "bg-amber-100 text-amber-800"
                      : (leftChildren.length || 0) < Math.max(1, targetPerShepherd - 1)
                        ? "bg-blue-100 text-blue-800"
                        : "bg-emerald-100 text-emerald-800"
                      }`}
                  >
                    {leftChildren.length} children
                  </span>
                </div>

                <select
                  value={leftShepherdId}
                  onChange={(e) => setLeftShepherdId(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-extrabold text-slate-800 focus:ring-2 focus:ring-indigo-500"
                >
                  {eligibleShepherds.map((s) => (
                    <option key={s.id} value={s.id} disabled={s.id === rightShepherdId}>
                      {formatMemberDisplayName(s)} ({allocationsMap.get(s.id)?.length || 0} children)
                    </option>
                  ))}
                </select>
              </div>

              {/* Children List */}
              <div className="flex-1 py-3 space-y-2 max-h-[460px] overflow-y-auto pr-1">
                {leftChildren.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-400 font-medium">
                    No children assigned to this shepherd
                  </div>
                ) : (
                  leftChildren.map((child) => {
                    const siblings = getHouseholdSiblings(child);
                    const isJustMoved = justMovedChildIds.has(child.id);

                    return (
                      <div
                        key={child.id}
                        className={`p-2.5 rounded-xl border transition-all flex items-center justify-between gap-2 ${isJustMoved
                          ? "bg-emerald-50 border-emerald-300 ring-2 ring-emerald-200"
                          : "bg-slate-50/80 hover:bg-slate-100 border-slate-200/80"
                          }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5 flex-wrap">
                            <span className="break-normal whitespace-normal leading-snug">{child.name}</span>
                            {child.gender && (
                              <span
                                className={`text-[9px] font-bold px-1 rounded ${child.gender === "MALE"
                                  ? "bg-blue-100 text-blue-700"
                                  : "bg-pink-100 text-pink-700"
                                  }`}
                              >
                                {child.gender.charAt(0)}
                              </span>
                            )}
                            {isJustMoved && (
                              <span className="text-[9px] font-black uppercase text-emerald-700 bg-emerald-100 px-1.5 py-0.2 rounded-full">
                                Just Moved
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                            {isExplicitlySolo(child) ? (
                              <button
                                type="button"
                                onClick={() => setFamilyManagingChild(child)}
                                className="text-[10px] text-slate-500 font-bold inline-flex items-center gap-1 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 px-1.5 py-0.5 rounded transition-colors"
                                title="Explicitly marked as single / not in a family. Click to change."
                              >
                                <UserX size={10} className="text-slate-400" />
                                <span>Solo (Not Family)</span>
                              </button>
                            ) : isExplicitlyLinkedFamily(child) ? (
                              <button
                                type="button"
                                onClick={() => setFamilyManagingChild(child)}
                                className="text-[10px] text-purple-700 font-bold inline-flex items-center gap-1 hover:text-purple-900 bg-purple-50 hover:bg-purple-100 px-1.5 py-0.5 rounded border border-purple-200 transition-colors"
                                title="Custom linked family. Click to edit."
                              >
                                <Home size={10} />
                                <span>{child.householdName || "Custom Family"} ({siblings.length + 1})</span>
                              </button>
                            ) : siblings.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => setFamilyManagingChild(child)}
                                className="text-[10px] text-indigo-600 font-bold inline-flex items-center gap-1 hover:text-indigo-800 hover:underline cursor-pointer"
                                title="Auto-grouped. Click to decide if they are actually a family or separate them."
                              >
                                <Home size={10} />
                                <span>Household ({siblings.length + 1})</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setFamilyManagingChild(child)}
                                className="text-[10px] text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/80 font-bold inline-flex items-center gap-1 px-2 py-0.5 rounded-md transition-colors"
                                title="Click to link siblings or manage family"
                              >
                                <Link2 size={10} />
                                <span>Link Family</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Move & Unassign Buttons */}
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => executeMove(child, null, false)}
                            className="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-700 hover:text-amber-900 border border-amber-200/90 hover:border-amber-300 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-all shadow-2xs active:scale-95"
                            title={`Unassign ${child.name} and return to Unassigned Tray`}
                          >
                            <UserX size={11} className="text-amber-600" />
                            <span>Unassign</span>
                          </button>

                          {siblings.length > 0 && (
                            <button
                              type="button"
                              onClick={() => executeMove(child, rightShepherdId, true)}
                              disabled={!rightShepherdId}
                              className="px-2 py-1 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-colors disabled:opacity-50"
                              title={`Move whole household (${siblings.length + 1} children) to ${rightShepherd?.name}`}
                            >
                              <span>Family</span>
                              <ArrowRight size={11} />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => executeMove(child, rightShepherdId, false)}
                            disabled={!rightShepherdId}
                            className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold flex items-center gap-1 transition-all shadow-xs active:scale-95 disabled:opacity-50"
                            title={`Move to ${rightShepherd?.name}`}
                          >
                            <span>Move</span>
                            <ArrowRight size={12} />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* RIGHT SHEPHERD COLUMN */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 flex flex-col min-h-[400px]">
              {/* Shepherd Selector Header */}
              <div className="pb-3 border-b border-slate-100 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase text-slate-400">Shepherd B (Right)</span>
                  <span
                    className={`text-xs font-extrabold px-2.5 py-0.5 rounded-full ${(rightChildren.length || 0) > targetPerShepherd + 1
                      ? "bg-amber-100 text-amber-800"
                      : (rightChildren.length || 0) < Math.max(1, targetPerShepherd - 1)
                        ? "bg-blue-100 text-blue-800"
                        : "bg-emerald-100 text-emerald-800"
                      }`}
                  >
                    {rightChildren.length} children
                  </span>
                </div>

                <select
                  value={rightShepherdId}
                  onChange={(e) => setRightShepherdId(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-extrabold text-slate-800 focus:ring-2 focus:ring-indigo-500"
                >
                  {eligibleShepherds.map((s) => (
                    <option key={s.id} value={s.id} disabled={s.id === leftShepherdId}>
                      {formatMemberDisplayName(s)} ({allocationsMap.get(s.id)?.length || 0} children)
                    </option>
                  ))}
                </select>
              </div>

              {/* Children List */}
              <div className="flex-1 py-3 space-y-2 max-h-[460px] overflow-y-auto pr-1">
                {rightChildren.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-400 font-medium">
                    No children assigned to this shepherd
                  </div>
                ) : (
                  rightChildren.map((child) => {
                    const siblings = getHouseholdSiblings(child);
                    const isJustMoved = justMovedChildIds.has(child.id);

                    return (
                      <div
                        key={child.id}
                        className={`p-2.5 rounded-xl border transition-all flex items-center justify-between gap-2 ${isJustMoved
                          ? "bg-emerald-50 border-emerald-300 ring-2 ring-emerald-200"
                          : "bg-slate-50/80 hover:bg-slate-100 border-slate-200/80"
                          }`}
                      >
                        {/* Move Back to Left & Unassign Buttons */}
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => executeMove(child, leftShepherdId, false)}
                            disabled={!leftShepherdId}
                            className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold flex items-center gap-1 transition-all shadow-xs active:scale-95 disabled:opacity-50"
                            title={`Move to ${leftShepherd?.name}`}
                          >
                            <ArrowLeft size={12} />
                            <span>Move</span>
                          </button>

                          {siblings.length > 0 && (
                            <button
                              type="button"
                              onClick={() => executeMove(child, leftShepherdId, true)}
                              disabled={!leftShepherdId}
                              className="px-2 py-1 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-colors disabled:opacity-50"
                              title={`Move whole household (${siblings.length + 1} children) to ${leftShepherd?.name}`}
                            >
                              <ArrowLeft size={11} />
                              <span>Family</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => executeMove(child, null, false)}
                            className="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-700 hover:text-amber-900 border border-amber-200/90 hover:border-amber-300 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-all shadow-2xs active:scale-95"
                            title={`Unassign ${child.name} and return to Unassigned Tray`}
                          >
                            <UserX size={11} className="text-amber-600" />
                            <span>Unassign</span>
                          </button>
                        </div>

                        <div className="min-w-0 flex-1 text-right">
                          <div className="text-xs font-bold text-slate-800 flex items-center justify-end gap-1.5 flex-wrap">
                            {isJustMoved && (
                              <span className="text-[9px] font-black uppercase text-emerald-700 bg-emerald-100 px-1.5 py-0.2 rounded-full">
                                Just Moved
                              </span>
                            )}
                            <span className="break-normal whitespace-normal leading-snug">{child.name}</span>
                            {child.gender && (
                              <span
                                className={`text-[9px] font-bold px-1 rounded ${child.gender === "MALE"
                                  ? "bg-blue-100 text-blue-700"
                                  : "bg-pink-100 text-pink-700"
                                  }`}
                              >
                                {child.gender.charAt(0)}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center justify-end gap-1.5 flex-wrap mt-0.5">
                            {isExplicitlySolo(child) ? (
                              <button
                                type="button"
                                onClick={() => setFamilyManagingChild(child)}
                                className="text-[10px] text-slate-500 font-bold inline-flex items-center gap-1 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 px-1.5 py-0.5 rounded transition-colors"
                                title="Explicitly marked as single / not in a family. Click to change."
                              >
                                <span>Solo (Not Family)</span>
                                <UserX size={10} className="text-slate-400" />
                              </button>
                            ) : isExplicitlyLinkedFamily(child) ? (
                              <button
                                type="button"
                                onClick={() => setFamilyManagingChild(child)}
                                className="text-[10px] text-purple-700 font-bold inline-flex items-center gap-1 hover:text-purple-900 bg-purple-50 px-1.5 py-0.5 rounded border border-purple-200 transition-colors"
                                title="Custom linked family. Click to edit."
                              >
                                <span>{child.householdName || "Custom Family"} ({siblings.length + 1})</span>
                                <Home size={10} />
                              </button>
                            ) : siblings.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => setFamilyManagingChild(child)}
                                className="text-[10px] text-indigo-600 font-bold inline-flex items-center gap-1 hover:text-indigo-800 hover:underline cursor-pointer"
                                title="Auto-grouped. Click to decide if they are actually a family or separate them."
                              >
                                <span>Household ({siblings.length + 1})</span>
                                <Home size={10} />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setFamilyManagingChild(child)}
                                className="text-[10px] text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/80 font-bold inline-flex items-center gap-1 px-2 py-0.5 rounded-md transition-colors"
                                title="Click to link siblings or manage family"
                              >
                                <Link2 size={10} />
                                <span>Link Family</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODE 2: GRID OVERVIEW OF ALL SHEPHERDS */}
      {viewMode === "GRID" && (
        <>
          {eligibleShepherds.length === 0 ? (
            <div className="p-12 text-center bg-white rounded-3xl border border-dashed border-slate-200">
              <UserX size={36} className="text-slate-300 mx-auto mb-3" />
              <h4 className="text-base font-bold text-slate-700">No Shepherds Available</h4>
              <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                There are no active eligible shepherds assigned to {selectedChurch}. Add or assign shepherds in People Hub.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredShepherds.map((shepherd) => {
                const assignedChildren = (allocationsMap.get(shepherd.id) || []).filter(
                  matchesSearch
                );
                const totalCount = allocationsMap.get(shepherd.id)?.length || 0;

                const isOver = totalCount > targetPerShepherd + 1;
                const isUnder = totalCount < Math.max(1, targetPerShepherd - 1);
                const isBalanced = !isOver && !isUnder;

                const accentBar = isBalanced
                  ? "bg-emerald-500"
                  : isOver
                    ? "bg-amber-500"
                    : "bg-sky-500";
                const loadLabel = isBalanced ? "Balanced" : isOver ? "Above Target" : "Open Slots";
                const badgeBg = isBalanced
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : isOver
                    ? "bg-amber-50 text-amber-700 border-amber-200"
                    : "bg-sky-50 text-sky-700 border-sky-200";
                const capacityRatio = targetPerShepherd > 0 ? Math.min(100, Math.round((totalCount / targetPerShepherd) * 100)) : 0;

                return (
                  <div
                    key={shepherd.id}
                    className="bg-white rounded-3xl border border-slate-200/80 shadow-xs hover:shadow-md hover:border-indigo-200/80 transition-all flex flex-col overflow-hidden"
                  >
                    {/* Top Capacity Accent Stripe */}
                    <div className={`h-1.5 w-full ${accentBar}`} />

                    {/* Shepherd Header */}
                    <div className="p-4 bg-white border-b border-slate-100 space-y-3">
                      {/* Identity Row (full width for name and badges) */}
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="relative shrink-0">
                          <MemberAvatar member={shepherd} size="md" className="ring-2 ring-indigo-100" />
                          <div className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-indigo-600 border-2 border-white flex items-center justify-center text-white shadow-2xs">
                            <ShieldCheck size={9} />
                          </div>
                        </div>

                        <div className="min-w-0 flex-1">
                          <h4 className="font-extrabold text-sm text-slate-900 leading-snug break-normal whitespace-normal">
                            {formatMemberDisplayName(shepherd, data.settings)}
                          </h4>
                          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${badgeBg}`}>
                              {loadLabel}
                            </span>
                            {shepherd.branchId && (
                              <span className="text-[10px] text-slate-500 font-semibold bg-slate-100 px-2 py-0.5 rounded-full flex items-center gap-1">
                                <MapPin size={9} className="text-slate-400" />
                                <span>
                                  {getBranchDisplayName(shepherd.branchId, data.settings?.organization)}
                                </span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Responsive Action Controls Row (clean on mobile, tablet, and desktop) */}
                      <div className={`grid gap-2 ${eligibleShepherds.length >= 2 ? "grid-cols-2" : "grid-cols-1"}`}>
                        {eligibleShepherds.length >= 2 && (
                          <button
                            type="button"
                            onClick={() => {
                              setLeftShepherdId(shepherd.id);
                              const other = eligibleShepherds.find((s) => s.id !== shepherd.id);
                              if (other) setRightShepherdId(other.id);
                              setViewMode("SIDE_BY_SIDE");
                            }}
                            className="w-full py-2 px-3 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/80 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-95"
                            title="Open in Side-by-Side Transfer Mode"
                          >
                            <ArrowRightLeft size={13} />
                            <span>Transfer</span>
                          </button>
                        )}

                        <div className="relative w-full">
                          <select
                            value=""
                            onChange={(e) => {
                              const val = e.target.value;
                              if (!val) return;
                              if (val === "UNASSIGN_ALL") {
                                moveAllChildrenFromShepherd(shepherd.id, null);
                              } else if (val.startsWith("MOVE_ALL_TO:")) {
                                const targetId = val.replace("MOVE_ALL_TO:", "");
                                moveAllChildrenFromShepherd(shepherd.id, targetId);
                              }
                            }}
                            className="w-full appearance-none text-xs bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold rounded-xl pl-3 pr-7 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-200 cursor-pointer transition-all"
                            title="Bulk Shepherd Actions"
                          >
                            <option value="">Bulk Actions</option>
                            {eligibleShepherds
                              .filter((s) => s.id !== shepherd.id)
                              .map((other) => (
                                <option key={other.id} value={`MOVE_ALL_TO:${other.id}`}>
                                  Move all to {formatMemberDisplayName(other, data.settings)}
                                </option>
                              ))}
                            <option value="UNASSIGN_ALL">Unassign all</option>
                          </select>
                          <ChevronDown size={13} className="text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                        </div>
                      </div>

                      {/* Inline Capacity Meter */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-bold">
                          <span className="text-slate-500">Assigned Roster</span>
                          <span className="text-slate-800">
                            {totalCount} <span className="text-slate-400 font-semibold">/ ~{targetPerShepherd} target</span>
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${accentBar}`}
                            style={{ width: `${capacityRatio}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Children List */}
                    <div className="p-3 flex-1 flex flex-col justify-between space-y-2 max-h-80 overflow-y-auto">
                      {assignedChildren.length === 0 ? (
                        <div className="py-6 px-3 text-center bg-slate-50/60 rounded-2xl border border-dashed border-slate-200/80 my-auto flex flex-col items-center justify-center gap-2">
                          <Users size={22} className="text-slate-300" />
                          <p className="text-xs text-slate-500 font-medium">No children assigned to this shepherd</p>
                          {unassignedChildren.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setMovingChild(unassignedChildren[0]);
                                setMoveWithHousehold(true);
                              }}
                              className="px-2.5 py-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg transition-colors flex items-center gap-1 shadow-2xs active:scale-95"
                              title="Assign an unassigned child to this shepherd"
                            >
                              <Plus size={12} />
                              <span>Assign from unassigned ({unassignedChildren.length})</span>
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {assignedChildren.map((child) => {
                            const siblings = getHouseholdSiblings(child);
                            const surname = extractSurname(child.name);
                            const siblingsWithSameShepherd = siblings.filter(
                              (sib) => sib.assignedTeacherId === shepherd.id
                            );
                            const isJustMoved = justMovedChildIds.has(child.id);

                            return (
                              <div
                                key={child.id}
                                className={`p-2 rounded-xl border transition-colors flex items-center justify-between gap-2 ${isJustMoved
                                  ? "bg-emerald-50 border-emerald-300 ring-2 ring-emerald-200"
                                  : "bg-slate-50/90 hover:bg-slate-100 border-slate-200/60"
                                  }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5 flex-wrap">
                                    <span className="break-normal whitespace-normal leading-snug">{child.name}</span>
                                    {child.gender && (
                                      <span
                                        className={`text-[9px] font-bold px-1 rounded ${child.gender === "MALE"
                                          ? "bg-blue-100 text-blue-700"
                                          : "bg-pink-100 text-pink-700"
                                          }`}
                                      >
                                        {child.gender.charAt(0)}
                                      </span>
                                    )}
                                    {isJustMoved && (
                                      <span className="text-[9px] font-black uppercase text-emerald-700 bg-emerald-100 px-1 py-0.2 rounded">
                                        Moved
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-1.5 text-[10px] text-slate-500 mt-1 flex-wrap">
                                    {isExplicitlySolo(child) ? (
                                      <button
                                        type="button"
                                        onClick={() => setFamilyManagingChild(child)}
                                        className="inline-flex items-center gap-0.5 font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 px-1 py-0.2 rounded transition-colors"
                                        title="User decided: Not a family / Solo. Click to edit."
                                      >
                                        <UserX size={9} />
                                        <span>Solo</span>
                                      </button>
                                    ) : isExplicitlyLinkedFamily(child) ? (
                                      <button
                                        type="button"
                                        onClick={() => setFamilyManagingChild(child)}
                                        className="inline-flex items-center gap-0.5 font-bold text-purple-700 bg-purple-50 border border-purple-200 hover:bg-purple-100 px-1 py-0.2 rounded transition-colors"
                                        title="Custom family link. Click to edit."
                                      >
                                        <Home size={9} />
                                        <span>{child.householdName || "Family"} ({siblings.length + 1})</span>
                                      </button>
                                    ) : siblingsWithSameShepherd.length > 0 ? (
                                      <button
                                        type="button"
                                        onClick={() => setFamilyManagingChild(child)}
                                        className="inline-flex items-center gap-0.5 font-bold text-indigo-700 bg-indigo-50 border border-indigo-200/60 hover:bg-indigo-100 px-1 py-0.2 rounded transition-colors cursor-pointer"
                                        title="Auto-detected family. Click to decide if family or unlink."
                                      >
                                        <Home size={9} />
                                        <span>
                                          {surname || "Household"} ({siblingsWithSameShepherd.length + 1})
                                        </span>
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setFamilyManagingChild(child)}
                                        className="text-[9px] text-slate-400 hover:text-indigo-600 font-medium opacity-60 hover:opacity-100"
                                        title="Click to link siblings or manage family"
                                      >
                                        + Link Family
                                      </button>
                                    )}
                                    {child.parentPhone && (
                                      <span className="truncate text-slate-400 flex items-center gap-0.5">
                                        <Phone size={9} /> {child.parentPhone}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                {/* Reassign & Unassign Buttons */}
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => executeMove(child, null, false)}
                                    className="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-700 hover:text-amber-900 border border-amber-200/90 hover:border-amber-300 rounded-lg text-[11px] font-bold transition-all shadow-2xs flex items-center gap-1 active:scale-95"
                                    title={`Unassign ${child.name} and move to Unassigned Tray`}
                                  >
                                    <UserX size={12} className="text-amber-600" />
                                    <span>Unassign</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setMovingChild(child);
                                      setMoveWithHousehold(true);
                                    }}
                                    className="px-2.5 py-1 bg-white hover:bg-indigo-50 text-indigo-700 border border-slate-200 hover:border-indigo-300 rounded-lg text-[11px] font-bold transition-all shadow-2xs flex items-center gap-1 active:scale-95"
                                    title="Transfer to another shepherd"
                                  >
                                    <span>Transfer</span>
                                    <ArrowRightLeft size={11} />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Shepherd Footer */}
                    <div className="px-4 py-2 bg-slate-50 border-t border-slate-100 text-[10px] text-slate-400 font-medium flex items-center justify-between">
                      <span>Count: {totalCount} / ~{targetPerShepherd}</span>
                      <span
                        className={`font-bold ${isBalanced
                          ? "text-emerald-600"
                          : isOver
                            ? "text-amber-600"
                            : "text-blue-600"
                          }`}
                      >
                        {isBalanced ? "Balanced" : isOver ? "Over Quota" : "Under Quota"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* DEDICATED MOVE / REASSIGN DIALOG (MAKES TRANSFER CRYSTAL CLEAR) */}
      {movingChild && (
        <ModalPortal onClose={() => setMovingChild(null)}>
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg max-h-[90dvh] overflow-y-auto p-6 animate-in zoom-in-95 border border-slate-100 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
                  <ArrowRightLeft size={20} />
                </div>
                <div>
                  <h4 className="text-base font-extrabold text-slate-900">
                    Transfer Child to Shepherd
                  </h4>
                  <p className="text-xs text-slate-500">
                    Choose a new shepherd for <span className="font-bold text-slate-800">{movingChild.name}</span>.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setMovingChild(null)}
                className="p-1 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>

            {/* Current Allocation & Household info */}
            {(() => {
              const currentShepherd = eligibleShepherds.find((s) => s.id === movingChild.assignedTeacherId);
              const siblings = getHouseholdSiblings(movingChild);
              const surname = extractSurname(movingChild.name);

              return (
                <div className="space-y-3">
                  <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-2xl flex items-center justify-between text-xs">
                    <div>
                      <span className="text-slate-400 font-bold block text-[10px] uppercase">Currently With</span>
                      <span className="font-extrabold text-slate-800">
                        {currentShepherd ? currentShepherd.name : "Unassigned Tray"}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-slate-400 font-bold block text-[10px] uppercase">Church Department</span>
                      <span className="font-extrabold text-indigo-700">{selectedChurch}</span>
                    </div>
                  </div>

                  {siblings.length > 0 && (
                    <div className="p-3 bg-purple-50/80 border border-purple-200 rounded-2xl space-y-2">
                      <label className="flex items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={moveWithHousehold}
                          onChange={(e) => setMoveWithHousehold(e.target.checked)}
                          className="w-4 h-4 text-purple-600 rounded focus:ring-purple-500"
                        />
                        <div className="text-xs">
                          <span className="font-extrabold text-purple-900 block">
                            Keep Household Together ({siblings.length + 1} children)
                          </span>
                          <span className="text-purple-700 text-[11px]">
                            Move {movingChild.name} and {siblings.map((s) => s.name).join(", ")} together to the selected shepherd.
                          </span>
                        </div>
                      </label>

                      <div className="pt-2 border-t border-purple-200/60 flex items-center justify-between text-xs">
                        <span className="text-[11px] text-purple-700 font-medium">Not actually in this family?</span>
                        <button
                          type="button"
                          onClick={() => {
                            handleSeparateFromFamily(movingChild);
                            setMoveWithHousehold(false);
                          }}
                          className="text-[11px] font-extrabold text-red-600 hover:text-red-700 bg-white border border-red-200 hover:border-red-300 px-2 py-0.5 rounded-lg shadow-2xs transition-colors"
                        >
                          Separate {movingChild.name} (Not Family)
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Primary Action: Always-Visible Move to Unassigned Card */}
            <button
              type="button"
              onClick={() => executeMove(movingChild, null, moveWithHousehold)}
              className="w-full p-3.5 bg-gradient-to-r from-amber-50 to-orange-50/70 hover:from-amber-100/90 hover:to-orange-100/90 border-2 border-amber-300 hover:border-amber-400 rounded-2xl text-left transition-all flex items-center justify-between gap-3 group shadow-xs active:scale-[0.99]"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                  <UserX size={20} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-extrabold text-amber-950 group-hover:text-amber-900">
                      Move to Unassigned Tray
                    </span>
                    <span className="text-[10px] font-black uppercase tracking-wider text-amber-700 bg-amber-200/80 px-2 py-0.5 rounded-full border border-amber-300">
                      Unassign
                    </span>
                  </div>
                  <p className="text-xs text-amber-800/80 mt-0.5 truncate">
                    {moveWithHousehold && getHouseholdSiblings(movingChild).length > 0
                      ? `Unassign ${movingChild.name} & family (${getHouseholdSiblings(movingChild).length + 1} children)`
                      : `Remove shepherd assignment for ${movingChild.name}`}
                  </p>
                </div>
              </div>
              <span className="text-xs font-bold text-amber-800 bg-white/90 px-3 py-1.5 rounded-xl border border-amber-300 shadow-2xs group-hover:bg-amber-600 group-hover:text-white transition-colors shrink-0">
                Unassign Now &rarr;
              </span>
            </button>

            {/* Destination Shepherds List */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider">
                Or Select Destination Shepherd:
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-1">
                {eligibleShepherds
                  .filter((s) => s.id !== movingChild.assignedTeacherId)
                  .map((shepherd) => {
                    const currentCount = allocationsMap.get(shepherd.id)?.length || 0;
                    const increment = moveWithHousehold ? getHouseholdSiblings(movingChild).length + 1 : 1;
                    const newCount = currentCount + increment;

                    return (
                      <button
                        key={shepherd.id}
                        type="button"
                        onClick={() => executeMove(movingChild, shepherd.id, moveWithHousehold)}
                        className="p-3 bg-slate-50 hover:bg-indigo-50/60 border border-slate-200 hover:border-indigo-300 rounded-2xl text-left transition-all flex items-center justify-between gap-2 group active:scale-98"
                      >
                        <div className="min-w-0 flex items-center gap-2.5">
                          <MemberAvatar member={shepherd} size="sm" className="shrink-0" />
                          <div className="min-w-0">
                            <span className="text-xs font-extrabold text-slate-800 group-hover:text-indigo-900 truncate block">
                              {shepherd.name}
                            </span>
                            <span className="text-[10px] text-slate-400 font-medium">
                              Current: {currentCount} children
                            </span>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <span className="text-[11px] font-black text-indigo-700 bg-white px-2 py-0.5 rounded-lg border border-slate-200 shadow-2xs">
                            {newCount} (+{increment})
                          </span>
                        </div>
                      </button>
                    );
                  })}
              </div>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => executeMove(movingChild, null, moveWithHousehold)}
                className="px-3.5 py-2 text-xs font-extrabold text-amber-800 bg-amber-100/90 hover:bg-amber-200 border border-amber-300 rounded-xl transition-all flex items-center gap-1.5 shadow-2xs active:scale-95"
                title="Unassign and return child to Unassigned Tray"
              >
                <UserX size={14} className="text-amber-700" />
                <span>Move to Unassigned</span>
              </button>

              <button
                type="button"
                onClick={() => setMovingChild(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors ml-auto"
              >
                Cancel
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* DEDICATED FAMILY AND HOUSEHOLD DECISION MODAL */}
      {familyManagingChild && (
        <ModalPortal
          onClose={() => {
            setFamilyManagingChild(null);
            setLinkTargetMemberId("");
            setCustomFamilyNameInput("");
          }}
        >
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg p-6 animate-in zoom-in-95 border border-slate-100 space-y-4 max-h-[90dvh] overflow-y-auto">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center font-bold">
                  <Home size={20} />
                </div>
                <div>
                  <h4 className="text-base font-extrabold text-slate-900">
                    Decide Family &amp; Household
                  </h4>
                  <p className="text-xs text-slate-500">
                    Control whether <span className="font-bold text-slate-800">{familyManagingChild.name}</span> belongs to a family or is independent
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setFamilyManagingChild(null);
                  setLinkTargetMemberId("");
                  setCustomFamilyNameInput("");
                }}
                className="p-1 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>

            {/* Child Information & Current Grouping */}
            {(() => {
              const currentChildInWorking = workingMembers.find((m) => m.id === familyManagingChild.id) || familyManagingChild;
              const siblings = getHouseholdSiblings(currentChildInWorking);
              const surname = extractSurname(currentChildInWorking.name);
              const isSolo = isExplicitlySolo(currentChildInWorking);
              const isLinked = isExplicitlyLinkedFamily(currentChildInWorking);

              return (
                <div className="space-y-4">
                  {/* Status Card */}
                  <div
                    className={`p-4 rounded-2xl border ${isSolo
                      ? "bg-slate-50 border-slate-200"
                      : isLinked
                        ? "bg-purple-50/70 border-purple-200"
                        : siblings.length > 0
                          ? "bg-indigo-50/70 border-indigo-200"
                          : "bg-slate-50/80 border-slate-200"
                      }`}
                  >
                    <div className="flex items-center gap-3">
                      <MemberAvatar member={currentChildInWorking} size="md" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-black text-sm text-slate-900">
                            {currentChildInWorking.name}
                          </span>
                          {currentChildInWorking.assignedChurch && (
                            <span className="text-[10px] font-bold text-indigo-700 bg-white px-2 py-0.5 rounded-full border border-indigo-100">
                              {currentChildInWorking.assignedChurch}
                            </span>
                          )}
                        </div>

                        <div className="text-xs mt-1">
                          {isSolo ? (
                            <span className="text-slate-600 font-bold flex items-center gap-1.5">
                              <UserX size={13} className="text-slate-400" />
                              Decided as: Independent (Not in any family)
                            </span>
                          ) : isLinked ? (
                            <span className="text-purple-700 font-bold flex items-center gap-1.5">
                              <Home size={13} />
                              Custom Linked Family: {currentChildInWorking.householdName || "Siblings"} ({siblings.length + 1} children)
                            </span>
                          ) : siblings.length > 0 ? (
                            <span className="text-indigo-700 font-bold flex items-center gap-1.5">
                              <Home size={13} />
                              Auto-grouped by surname &ldquo;{surname}&rdquo; ({siblings.length + 1} children)
                            </span>
                          ) : (
                            <span className="text-slate-500 font-medium">
                              Single Child (No siblings currently linked)
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Sibling members list if grouped */}
                    {siblings.length > 0 && !isSolo && (
                      <div className="mt-3 pt-3 border-t border-slate-200/60 space-y-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Grouped With ({siblings.length} sibling{siblings.length > 1 ? "s" : ""}):
                        </span>
                        <div className="space-y-1">
                          {siblings.map((sib) => {
                            const sibShepherd = eligibleShepherds.find((s) => s.id === sib.assignedTeacherId);
                            return (
                              <div
                                key={sib.id}
                                className="bg-white/90 p-2 rounded-xl border border-slate-200/80 flex items-center justify-between text-xs"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="font-bold text-slate-800 truncate">{sib.name}</span>
                                  <span className="text-[10px] text-slate-400">
                                    (Shepherd: {sibShepherd ? sibShepherd.name : "Unassigned"})
                                  </span>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => handleSeparateFromFamily(sib)}
                                  className="text-[10px] font-bold text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100 px-2 py-0.5 rounded transition-colors shrink-0"
                                  title={`Separate ${sib.name} into their own individual record`}
                                >
                                  Separate
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* ACTION 1: NOT A FAMILY (SEPARATE) */}
                  {!isSolo && siblings.length > 0 && (
                    <div className="p-3.5 bg-red-50/60 border border-red-200/80 rounded-2xl space-y-2">
                      <div className="flex items-start gap-2.5">
                        <div className="w-7 h-7 rounded-xl bg-red-100 text-red-700 flex items-center justify-center shrink-0 mt-0.5">
                          <UserX size={15} />
                        </div>
                        <div className="text-xs">
                          <span className="font-extrabold text-red-950 block">Not Actually a Family?</span>
                          <p className="text-red-700 text-[11px] mt-0.5">
                            If {currentChildInWorking.name} and the others just happen to share the surname &ldquo;{surname}&rdquo; or phone number but are not family, click below to mark as independent.
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleSeparateFromFamily(currentChildInWorking)}
                        className="w-full py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-1.5 active:scale-98"
                      >
                        <UserX size={14} />
                        <span>Separate {currentChildInWorking.name} (Not a Family)</span>
                      </button>
                    </div>
                  )}

                  {/* ACTION 2: LINK SIBLING / FAMILY (CUSTOM FAMILY) */}
                  <div className="p-3.5 bg-indigo-50/60 border border-indigo-200/80 rounded-2xl space-y-3">
                    <div className="flex items-start gap-2.5">
                      <div className="w-7 h-7 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0 mt-0.5">
                        <HeartHandshake size={15} />
                      </div>
                      <div className="text-xs">
                        <span className="font-extrabold text-indigo-950 block">Link Sibling / Family Member</span>
                        <p className="text-indigo-700 text-[11px] mt-0.5">
                          Connect {currentChildInWorking.name} with any sibling or family member in {selectedChurch} Church (even with different surnames).
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <select
                        value={linkTargetMemberId}
                        onChange={(e) => setLinkTargetMemberId(e.target.value)}
                        className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="">-- Choose child to link with {currentChildInWorking.name} --</option>
                        {churchChildren
                          .filter((c) => c.id !== currentChildInWorking.id)
                          .map((c) => {
                            const cShepherd = eligibleShepherds.find((s) => s.id === c.assignedTeacherId);
                            return (
                              <option key={c.id} value={c.id}>
                                {c.name} {cShepherd ? `(Shepherd: ${cShepherd.name})` : "(Unassigned)"}
                              </option>
                            );
                          })}
                      </select>

                      <input
                        type="text"
                        placeholder="Optional Family Name (e.g. Asante-Mensah Household)"
                        value={customFamilyNameInput}
                        onChange={(e) => setCustomFamilyNameInput(e.target.value)}
                        className="w-full p-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500"
                      />

                      <button
                        type="button"
                        onClick={() =>
                          handleLinkAsFamily(
                            currentChildInWorking,
                            linkTargetMemberId,
                            customFamilyNameInput
                          )
                        }
                        disabled={!linkTargetMemberId}
                        className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-1.5 active:scale-98 disabled:opacity-50"
                      >
                        <Home size={14} />
                        <span>Link as Family</span>
                      </button>
                    </div>
                  </div>

                  {/* ACTION 3: RESET TO AUTO-DETECT */}
                  {(isSolo || isLinked) && (
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl flex items-center justify-between">
                      <div className="text-xs">
                        <span className="font-bold text-slate-700 block">Manual Decision Active</span>
                        <span className="text-[11px] text-slate-400">
                          Revert {currentChildInWorking.name} to automatic surname and phone detection
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleResetFamilyAuto(currentChildInWorking)}
                        className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold transition-colors shadow-2xs flex items-center gap-1"
                      >
                        <RotateCcw size={12} />
                        <span>Reset to Auto</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Done Button */}
            <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
              <span className="text-[11px] text-slate-400">
                Click <strong>Save Allocations</strong> when done to keep changes permanent.
              </span>
              <button
                type="button"
                onClick={() => {
                  setFamilyManagingChild(null);
                  setLinkTargetMemberId("");
                  setCustomFamilyNameInput("");
                }}
                className="px-5 py-2 text-xs font-extrabold text-white bg-slate-800 hover:bg-slate-900 rounded-xl transition-all shadow-xs"
              >
                Done
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Bottom Reset & Link Information */}
      <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
        <div className="flex items-center gap-2">
          <Layers size={15} className="text-slate-400" />
          <span>
            Allocations automatically feed into <strong>Attendance</strong>, <strong>Directory</strong>, and <strong>Report Export</strong>.
          </span>
        </div>

        <button
          type="button"
          onClick={handleClearAllInChurch}
          className="text-xs font-bold text-red-600 hover:text-red-700 hover:bg-red-50 px-3 py-1.5 rounded-xl transition-colors"
        >
          Reset All in {selectedChurch}
        </button>
      </div>
    </div>
  );
};
