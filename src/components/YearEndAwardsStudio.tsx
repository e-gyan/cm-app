import React, { useState, useMemo, useEffect, useRef } from "react";
import {
  AppData,
  AwardAssignment,
  AwardCategoryConfig,
  AwardTier,
  Church,
  Member,
  MemberStatus,
  YearlyChurchAwardsPlan,
} from "../types";
import { updateSettings } from "../services/storageService";
import {
  DEFAULT_AWARD_CATEGORIES,
  buildAwardsPlanKey,
  getOrCreateAwardsPlan,
  suggestAwardThemeGroup,
  computeAllChildAwardMetrics,
  computeAwardCandidatesForCategory,
  formatAwardTierLabel,
  resolveAwardRecipientDisplayName,
  generateAwardsCeremonyText,
  generateAwardsCsv,
} from "../services/awardsEngine";
import {
  formatMemberDisplayName,
  getBranchDisplayName,
  getEffectiveChurchConfigs,
  getScopeDisplayLabel,
  isStaffOrTeacher,
  matchesScope,
} from "../lib/teacherDivision";
import {
  buildPrintableCertificatesDocument,
  CertificateRenderItem,
  resolveEffectiveCertificateTemplate,
} from "../services/certificateRenderer";
import { CertificateDesignerPanel } from "./CertificateDesignerPanel";
import {
  Award,
  Trophy,
  CheckCircle2,
  Plus,
  Trash2,
  Copy,
  Check,
  Download,
  Printer,
  Search,
  Sliders,
  Users,
  AlertCircle,
  RefreshCw,
  Edit2,
  X,
  Save,
  Upload,
  Image as ImageIcon,
  GripVertical,
} from "lucide-react";

interface YearEndAwardsStudioProps {
  data: AppData;
  onUpdate: () => void;
  activeChurch: Church;
  currentUser: Member;
  activeBranchId?: string;
}

const GROUP_LABELS: Record<AwardCategoryConfig["group"], string> = {
  FAITHFULNESS: "Faithfulness and Consistency (Data-Guided)",
  SPIRITUAL: "Spiritual Growth and Discipleship",
  CHARACTER: "Character and Christian Leadership",
  SERVICE: "Worship, Talent, and Service",
  CUSTOM: "Custom Church Categories",
};

export const YearEndAwardsStudio: React.FC<YearEndAwardsStudioProps> = ({
  data,
  onUpdate,
  activeChurch,
  currentUser,
  activeBranchId = "ALL",
}) => {
  const currentYear = new Date().getFullYear();
  const churchConfigs = useMemo(
    () => getEffectiveChurchConfigs(data.settings),
    [data.settings],
  );

  const isSingleChurchUser =
    activeChurch && activeChurch !== "CM" && activeChurch !== "All";

  const [selectedChurch, setSelectedChurch] = useState<string>(() =>
    isSingleChurchUser ? activeChurch : churchConfigs.find((c) => c.code === "UJ")?.code || churchConfigs[0]?.code || "UJ",
  );
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [step, setStep] = useState<"SETUP" | "ASSIGN" | "CEREMONY">("ASSIGN");
  const [activeCategoryId, setActiveCategoryId] = useState<string>(
    DEFAULT_AWARD_CATEGORIES[0].id,
  );
  const [assignGroupFilter, setAssignGroupFilter] = useState<
    "ALL" | AwardCategoryConfig["group"]
  >("ALL");
  const [assignStatusFilter, setAssignStatusFilter] = useState<
    "PENDING" | "AWARDED" | "ALL"
  >("PENDING");
  const [candidateSearch, setCandidateSearch] = useState<string>("");
  const [unrecognizedOnly, setUnrecognizedOnly] = useState<boolean>(false);
  const [selectedShepherdFilter, setSelectedShepherdFilter] = useState<string>("ALL");
  const [ceremonyViewMode, setCeremonyViewMode] = useState<"BY_CATEGORY" | "BY_CHILD">("BY_CATEGORY");
  const [copiedScript, setCopiedScript] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Flexible Min. Sundays text draft (allows clearing, typing freely, and immediate reactive recalculation)
  const [minSundaysInput, setMinSundaysInput] = useState<string>("8");
  const minSundaysSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Inline editing for ANY existing category (name, description, and theme group)
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState<string>("");
  const [editingCatDesc, setEditingCatDesc] = useState<string>("");
  const [editingCatGroup, setEditingCatGroup] = useState<AwardCategoryConfig["group"]>("CUSTOM");

  // Certificate logo file picker ref
  const certLogoInputRef = useRef<HTMLInputElement | null>(null);
  const [showCertDesigner, setShowCertDesigner] = useState<boolean>(false);

  // New custom category inputs (with Auto-theme apportionment or explicit theme choice)
  const [customCatName, setCustomCatName] = useState<string>("");
  const [customCatDesc, setCustomCatDesc] = useState<string>("");
  const [customCatGroupSelection, setCustomCatGroupSelection] = useState<
    "AUTO" | AwardCategoryConfig["group"]
  >("AUTO");

  // Drag-and-drop state for moving categories across themes
  const [draggingCatId, setDraggingCatId] = useState<string | null>(null);
  const [dragOverGroup, setDragOverGroup] = useState<AwardCategoryConfig["group"] | null>(null);

  const canManageCategories = useMemo(() => {
    const role = currentUser?.role || "";
    const normName = (currentUser?.name || "").trim().toLowerCase();
    return (
      ["SUPER_ADMIN", "ADMIN", "DIRECTORATE_HEAD", "ZONAL_HEAD", "BRANCH_COORDINATOR"].includes(role) ||
      normName === "emmanuel gyan" ||
      normName === "admin" ||
      normName === "main admin"
    );
  }, [currentUser]);

  const autoSuggestedGroup = useMemo<AwardCategoryConfig["group"]>(
    () => suggestAwardThemeGroup(customCatName, customCatDesc),
    [customCatName, customCatDesc],
  );

  useEffect(() => {
    if (isSingleChurchUser) {
      setSelectedChurch(activeChurch);
    }
  }, [activeChurch, isSingleChurchUser]);

  // Available years from attendance data + current year
  const availableYears = useMemo(() => {
    const years = new Set<number>([currentYear]);
    (data.attendance || []).forEach((r) => {
      if (r.date && r.date.length >= 4) {
        const y = parseInt(r.date.slice(0, 4), 10);
        if (!isNaN(y) && y >= 2020 && y <= currentYear + 1) years.add(y);
      }
    });
    return Array.from(years).sort((a, b) => b - a);
  }, [data.attendance, currentYear]);

  // Current persisted plan for (year, church, branchId)
  const plan = useMemo(
    () => getOrCreateAwardsPlan(data.settings, selectedYear, selectedChurch, activeBranchId),
    [data.settings, selectedYear, selectedChurch, activeBranchId],
  );

  const [localPlan, setLocalPlan] = useState<YearlyChurchAwardsPlan>(plan);
  const lastExternalPlanSigRef = useRef<string>(
    `${plan.key}::${plan.updatedAt}::${JSON.stringify(plan.categories)}`,
  );

  useEffect(() => {
    const sig = `${plan.key}::${plan.updatedAt}::${JSON.stringify(plan.categories)}`;
    if (sig !== lastExternalPlanSigRef.current) {
      lastExternalPlanSigRef.current = sig;
      setLocalPlan(plan);
      setMinSundaysInput(String(plan.minSundaysThreshold ?? 8));
    }
  }, [plan]);

  useEffect(() => {
    return () => {
      if (minSundaysSaveTimerRef.current) clearTimeout(minSundaysSaveTimerRef.current);
    };
  }, []);

  // Effective numeric threshold reactive to user typing (allows 0..52 smoothly)
  const effectiveMinSundays = useMemo(() => {
    const trimmed = minSundaysInput.trim();
    if (trimmed === "") return 0;
    const parsed = parseInt(trimmed, 10);
    if (isNaN(parsed)) return localPlan.minSundaysThreshold;
    return Math.max(0, Math.min(52, parsed));
  }, [minSundaysInput, localPlan.minSundaysThreshold]);

  // Scoped leaders/shepherds list for the Certificate Leadership Signatory picker
  const leadershipSignatoryOptions = useMemo(() => {
    return (data.members || [])
      .filter(
        (m) =>
          isStaffOrTeacher(m) &&
          m.status !== MemberStatus.ARCHIVED &&
          m.status !== MemberStatus.TRANSFERRED &&
          matchesScope(m, activeBranchId, data.settings?.organization, data.members),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [data.members, activeBranchId, data.settings?.organization]);

  // Resolve exact branch name for certificate header (never uses "CMD" or raw selected church code)
  const resolveCertificateBranchName = (recipient?: Member): string => {
    const org = data.settings?.organization;
    if (recipient?.branchId) {
      const resolved = getBranchDisplayName(recipient.branchId, org);
      if (resolved && resolved !== "ALL") return resolved;
    }
    if (activeBranchId && activeBranchId !== "ALL" && !activeBranchId.startsWith("ZONE:")) {
      const resolved = getBranchDisplayName(activeBranchId, org);
      if (resolved && resolved !== "ALL") return resolved;
    }
    const firstConfiguredBranch = org?.zones?.flatMap((z) => z.branches || [])[0];
    if (firstConfiguredBranch?.name) return firstConfiguredBranch.name;
    return org?.directorate || "Love Economy Church";
  };

  const activeCertificateLogo = localPlan.certificateLogoUrl || "/love-economy-logo.png";

  const handleUploadCertificateLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      const rawDataUrl = evt.target?.result as string;
      if (!rawDataUrl) return;
      const img = new Image();
      img.onload = () => {
        // Resize safely for crisp certificate printing while keeping Firestore settings lightweight
        const maxW = 560;
        const maxH = 220;
        const scale = Math.min(1, maxW / (img.naturalWidth || 400), maxH / (img.naturalHeight || 200));
        const cw = Math.max(1, Math.round((img.naturalWidth || 400) * scale));
        const ch = Math.max(1, Math.round((img.naturalHeight || 200) * scale));
        const canvas = document.createElement("canvas");
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.clearRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          const optimized = canvas.toDataURL("image/png");
          persistPlan({ ...localPlan, certificateLogoUrl: optimized }, "Certificate logo updated");
        } else {
          persistPlan({ ...localPlan, certificateLogoUrl: rawDataUrl }, "Certificate logo updated");
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const enabledCategories = useMemo(
    () => localPlan.categories.filter((c) => c.enabled),
    [localPlan.categories],
  );

  useEffect(() => {
    if (
      enabledCategories.length > 0 &&
      !enabledCategories.some((c) => c.id === activeCategoryId)
    ) {
      setActiveCategoryId(enabledCategories[0].id);
    }
  }, [enabledCategories, activeCategoryId]);

  const persistPlan = async (nextPlan: YearlyChurchAwardsPlan, notice?: string) => {
    const stamped: YearlyChurchAwardsPlan = {
      ...nextPlan,
      key: buildAwardsPlanKey(nextPlan.year, nextPlan.church, nextPlan.branchId),
      updatedAt: new Date().toISOString(),
    };
    lastExternalPlanSigRef.current = `${stamped.key}::${stamped.updatedAt}::${JSON.stringify(stamped.categories)}`;
    setLocalPlan(stamped);
    setIsSaving(true);
    try {
      const nextMap = {
        ...(data.settings?.yearEndAwards || {}),
        [stamped.key]: stamped,
      };
      await updateSettings(
        {
          ...data.settings,
          yearEndAwards: nextMap,
        },
        true,
      );
      onUpdate();
      if (notice) {
        setStatusNotice(notice);
        setTimeout(() => setStatusNotice(null), 2600);
      }
    } finally {
      setIsSaving(false);
    }
  };

  /**
   * Persists category catalog changes (add, edit, move theme, toggle, delete) globally
   * to `settings.awardCategoryCatalog` and cascades across ALL church/branch/year plans
   * so every user, church, certificate, and Certificate Studio stays 100% cohesive.
   */
  const persistGlobalCategories = async (
    nextCategories: AwardCategoryConfig[],
    notice?: string,
    removedCategoryId?: string,
  ) => {
    const nowIso = new Date().toISOString();
    const updatedLocalPlan: YearlyChurchAwardsPlan = {
      ...localPlan,
      key: buildAwardsPlanKey(localPlan.year, localPlan.church, localPlan.branchId),
      categories: nextCategories,
      assignments: removedCategoryId
        ? localPlan.assignments.filter((a) => a.categoryId !== removedCategoryId)
        : localPlan.assignments,
      updatedAt: nowIso,
    };
    setLocalPlan(updatedLocalPlan);
    setIsSaving(true);
    try {
      const existingPlans = data.settings?.yearEndAwards || {};
      const cascadedPlans: Record<string, YearlyChurchAwardsPlan> = {};
      Object.entries(existingPlans).forEach(([k, p]) => {
        cascadedPlans[k] = {
          ...p,
          categories: nextCategories.map((c) => ({ ...c })),
          assignments: removedCategoryId
            ? (p.assignments || []).filter((a) => a.categoryId !== removedCategoryId)
            : p.assignments || [],
          updatedAt: nowIso,
        };
      });
      cascadedPlans[updatedLocalPlan.key] = updatedLocalPlan;

      lastExternalPlanSigRef.current = `${updatedLocalPlan.key}::${updatedLocalPlan.updatedAt}::${JSON.stringify(updatedLocalPlan.categories)}`;
      await updateSettings(
        {
          ...data.settings,
          awardCategoryCatalog: nextCategories.map((c) => ({ ...c })),
          yearEndAwards: cascadedPlans,
        },
        true,
      );
      onUpdate();
      if (notice) {
        setStatusNotice(notice);
        setTimeout(() => setStatusNotice(null), 2800);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleMoveCategoryToTheme = (
    catId: string,
    targetGroup: AwardCategoryConfig["group"],
  ) => {
    if (!canManageCategories) return;
    const targetCat = localPlan.categories.find((c) => c.id === catId);
    if (!targetCat || targetCat.group === targetGroup) return;
    const nextCats = localPlan.categories.map((c) =>
      c.id === catId ? { ...c, group: targetGroup } : c,
    );
    persistGlobalCategories(
      nextCats,
      `Moved "${targetCat.name}" to ${GROUP_LABELS[targetGroup]} (synced across all churches)`,
    );
  };

  // Compute deterministic yearly metrics for all children in scope
  const allChildMetrics = useMemo(
    () =>
      computeAllChildAwardMetrics({
        data,
        church: selectedChurch,
        branchId: activeBranchId,
        year: selectedYear,
      }),
    [data, selectedChurch, activeBranchId, selectedYear],
  );

  const activeCategory = useMemo(
    () => enabledCategories.find((c) => c.id === activeCategoryId) || enabledCategories[0],
    [enabledCategories, activeCategoryId],
  );

  const rankedCandidates = useMemo(() => {
    if (!activeCategory) return [];
    return computeAwardCandidatesForCategory({
      category: activeCategory,
      allMetrics: allChildMetrics,
      assignments: localPlan.assignments,
      minSundaysThreshold: effectiveMinSundays,
    });
  }, [activeCategory, allChildMetrics, localPlan.assignments, effectiveMinSundays]);

  const shepherdNamesInScope = useMemo(() => {
    const set = new Set<string>();
    allChildMetrics.forEach((m) => {
      if (m.assignedShepherdName && m.assignedShepherdName !== "Unassigned") {
        set.add(m.assignedShepherdName);
      }
    });
    return Array.from(set).sort();
  }, [allChildMetrics]);

  const filteredCandidates = useMemo(() => {
    return rankedCandidates.filter((c) => {
      if (unrecognizedOnly && c.existingAwardCount > 0) return false;
      if (
        selectedShepherdFilter !== "ALL" &&
        c.assignedShepherdName !== selectedShepherdFilter
      ) {
        return false;
      }
      if (candidateSearch.trim()) {
        const q = candidateSearch.trim().toLowerCase();
        const matchName = c.member.name.toLowerCase().includes(q);
        const matchHouse = (c.householdLabel || "").toLowerCase().includes(q);
        const matchShep = c.assignedShepherdName.toLowerCase().includes(q);
        if (!matchName && !matchHouse && !matchShep) return false;
      }
      return true;
    });
  }, [rankedCandidates, unrecognizedOnly, selectedShepherdFilter, candidateSearch]);

  const memberById = useMemo(() => {
    const map = new Map<string, Member>();
    (data.members || []).forEach((m) => map.set(m.id, m));
    return map;
  }, [data.members]);

  const churchUnitObj = churchConfigs.find((u) => u.code === selectedChurch);
  const churchDisplayLabel = churchUnitObj
    ? `${churchUnitObj.name} (${churchUnitObj.code})`
    : selectedChurch === "CM"
      ? "All Churches"
      : `${selectedChurch} Church`;

  const assignedCategoryIds = useMemo(
    () => new Set(localPlan.assignments.map((a) => a.categoryId)),
    [localPlan.assignments],
  );

  const uniqueAwardedChildrenCount = useMemo(
    () => new Set(localPlan.assignments.map((a) => a.memberId)).size,
    [localPlan.assignments],
  );

  const handleAssignCandidate = (
    category: AwardCategoryConfig,
    memberId: string,
    tier: AwardTier,
    proofSummary: string,
    householdId?: string,
  ) => {
    const existingIdx = localPlan.assignments.findIndex(
      (a) => a.categoryId === category.id && a.memberId === memberId,
    );

    let nextAssignments: AwardAssignment[];
    if (existingIdx >= 0) {
      // Update tier if already assigned in this category
      nextAssignments = localPlan.assignments.map((a, i) =>
        i === existingIdx
          ? { ...a, tier, metricSnapshot: proofSummary, assignedAt: new Date().toISOString() }
          : a,
      );
    } else {
      const newAsg: AwardAssignment = {
        id: `awd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        categoryId: category.id,
        memberId,
        householdId,
        tier,
        metricSnapshot: proofSummary,
        assignedBy: formatMemberDisplayName(currentUser),
        assignedAt: new Date().toISOString(),
      };
      nextAssignments = [...localPlan.assignments, newAsg];
    }

    persistPlan({ ...localPlan, assignments: nextAssignments }, "Award assigned");
  };

  const handleRemoveAssignment = (assignmentId: string) => {
    const nextAssignments = localPlan.assignments.filter((a) => a.id !== assignmentId);
    persistPlan({ ...localPlan, assignments: nextAssignments }, "Assignment removed");
  };

  const handleUpdateCitation = (assignmentId: string, citation: string) => {
    const nextAssignments = localPlan.assignments.map((a) =>
      a.id === assignmentId ? { ...a, citation } : a,
    );
    setLocalPlan({ ...localPlan, assignments: nextAssignments });
  };

  const handleBlurSaveCitation = () => {
    persistPlan(localPlan);
  };

  const handleAutoFillDataCategories = () => {
    const nextAssignments = [...localPlan.assignments];
    let addedCount = 0;

    enabledCategories
      .filter((c) => c.kind === "DATA_DRIVEN")
      .forEach((cat) => {
        const alreadyHas = nextAssignments.some((a) => a.categoryId === cat.id);
        if (alreadyHas) return;

        const cands = computeAwardCandidatesForCategory({
          category: cat,
          allMetrics: allChildMetrics,
          assignments: nextAssignments,
          minSundaysThreshold: localPlan.minSundaysThreshold,
        });

        if (cat.metricKey === "GRADUATING_TRANSITION") {
          cands
            .filter((c) => c.eligible)
            .forEach((grad) => {
              nextAssignments.push({
                id: `awd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                categoryId: cat.id,
                memberId: grad.member.id,
                tier: "WINNER",
                metricSnapshot: grad.proofSummary,
                assignedBy: formatMemberDisplayName(currentUser),
                assignedAt: new Date().toISOString(),
              });
              addedCount++;
            });
        } else {
          const top = cands.find((c) => c.eligible) || cands[0];
          if (top && top.score > 0) {
            nextAssignments.push({
              id: `awd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              categoryId: cat.id,
              memberId: top.member.id,
              householdId: top.householdId,
              tier: "WINNER",
              metricSnapshot: top.proofSummary,
              assignedBy: formatMemberDisplayName(currentUser),
              assignedAt: new Date().toISOString(),
            });
            addedCount++;
          }
        }
      });

    if (addedCount === 0) {
      setStatusNotice("All data-driven categories already have winners assigned.");
      setTimeout(() => setStatusNotice(null), 2600);
      return;
    }

    persistPlan(
      { ...localPlan, assignments: nextAssignments },
      `Auto-filled ${addedCount} data-backed award winners`,
    );
  };

  const handleAddCustomCategory = () => {
    if (!canManageCategories) return;
    const cleanName = customCatName.trim();
    if (!cleanName) return;
    const resolvedGroup: AwardCategoryConfig["group"] =
      customCatGroupSelection === "AUTO"
        ? suggestAwardThemeGroup(cleanName, customCatDesc)
        : customCatGroupSelection;
    const newCat: AwardCategoryConfig = {
      id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name: cleanName,
      description: customCatDesc.trim() || "Custom recognition category.",
      group: resolvedGroup,
      kind: "SHEPHERD_NOMINATED",
      metricKey: "CUSTOM",
      enabled: true,
      allowMultiple: true,
      isCustom: true,
    };
    const nextCats = [...localPlan.categories, newCat];
    setCustomCatName("");
    setCustomCatDesc("");
    setCustomCatGroupSelection("AUTO");
    persistGlobalCategories(
      nextCats,
      `Added "${cleanName}" under ${GROUP_LABELS[resolvedGroup]} across all churches`,
    );
  };

  const ceremonyScript = useMemo(
    () =>
      generateAwardsCeremonyText({
        plan: localPlan,
        members: data.members || [],
        churchLabel: churchDisplayLabel,
      }),
    [localPlan, data.members, churchDisplayLabel],
  );

  const handleCopyCeremonyScript = async () => {
    try {
      await navigator.clipboard.writeText(ceremonyScript);
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2400);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleDownloadCsv = () => {
    const csv = generateAwardsCsv({
      plan: localPlan,
      members: data.members || [],
      churchLabel: churchDisplayLabel,
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${selectedChurch}_${selectedYear}_YearEnd_Awards.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handlePrintCertificates = () => {
    if (localPlan.assignments.length === 0) return;
    const catMap = new Map<string, AwardCategoryConfig>();
    localPlan.categories.forEach((c) => catMap.set(c.id, c));
    const origin = window.location.origin;

    const leaderSignatoryName = (localPlan.leadershipSignatoryName || "").trim();
    const leaderSignatoryTitle = (localPlan.leadershipSignatoryTitle || "Ministry Leadership").trim();
    const churchCfg = churchConfigs.find((c) => c.code === selectedChurch);
    const churchUnitLabel = churchCfg
      ? `${churchCfg.name} (${churchCfg.code})`
      : `${selectedChurch} Church`;

    const renderItems: CertificateRenderItem[] = localPlan.assignments.map((asg) => {
      const m = memberById.get(asg.memberId);
      const cat = catMap.get(asg.categoryId);
      const assignedShepherdObj = m?.assignedTeacherId
        ? memberById.get(m.assignedTeacherId)
        : undefined;
      const assignedShepherdFullName = assignedShepherdObj
        ? formatMemberDisplayName(assignedShepherdObj)
        : "";
      const template = resolveEffectiveCertificateTemplate(data.settings, asg.categoryId, {
        logoUrl: activeCertificateLogo,
        borderStyle: localPlan.certificateBorderStyle,
      });

      return {
        template,
        recipientName: resolveAwardRecipientDisplayName(asg, data.members, cat),
        branchName: resolveCertificateBranchName(m),
        churchUnitLabel,
        awardTitle: cat?.name || "Excellence Award",
        categoryDescription:
          cat?.description?.trim() ||
          "In grateful recognition of faithful participation throughout the year.",
        tierLabel: undefined,
        citation: "",
        year: localPlan.year,
        leadershipName: leaderSignatoryName,
        leadershipTitle: leaderSignatoryTitle,
        shepherdName: assignedShepherdFullName,
        origin,
      };
    });

    const docHtml = buildPrintableCertificatesDocument(
      renderItems,
      `${resolveCertificateBranchName()} ${localPlan.year} Awards Certificates`,
    );

    const win = window.open("", "_blank", "width=1024,height=768");
    if (!win) return;
    win.document.write(docHtml);
    win.document.close();
  };

  return (
    <div className="space-y-5 animate-in fade-in slide-in-from-bottom-2">
      {/* Top Studio Header and Controls */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-4 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-2xl bg-indigo-100 text-indigo-700 shrink-0">
              <Trophy size={22} />
            </div>
            <div>
              <h2 className="font-extrabold text-lg sm:text-xl text-slate-900">
                Year-End Awards Studio
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Data-guided yearly rankings, shepherd nominations, fairness tracking, and printable certificates.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isSingleChurchUser && (
              <select
                value={selectedChurch}
                onChange={(e) => setSelectedChurch(e.target.value)}
                className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {churchConfigs.map((u) => (
                  <option key={u.code} value={u.code}>
                    {u.name} ({u.code})
                  </option>
                ))}
                <option value="CM">All Churches</option>
              </select>
            )}

            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {availableYears.map((y) => (
                <option key={y} value={y}>
                  {y} Awards
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
              <span className="font-semibold text-slate-500">Min. Sundays:</span>
              <input
                type="text"
                inputMode="numeric"
                value={minSundaysInput}
                onChange={(e) => {
                  const digitsOnly = e.target.value.replace(/[^\d]/g, "").slice(0, 2);
                  setMinSundaysInput(digitsOnly);
                  if (minSundaysSaveTimerRef.current) clearTimeout(minSundaysSaveTimerRef.current);
                  if (digitsOnly !== "") {
                    const num = Math.max(0, Math.min(52, parseInt(digitsOnly, 10)));
                    minSundaysSaveTimerRef.current = setTimeout(() => {
                      persistPlan({ ...localPlan, minSundaysThreshold: num });
                    }, 550);
                  }
                }}
                onBlur={() => {
                  const finalNum =
                    minSundaysInput.trim() === ""
                      ? 0
                      : Math.max(0, Math.min(52, parseInt(minSundaysInput, 10) || 0));
                  setMinSundaysInput(String(finalNum));
                  if (finalNum !== localPlan.minSundaysThreshold) {
                    persistPlan({ ...localPlan, minSundaysThreshold: finalNum }, `Min. Sundays set to ${finalNum}`);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    (e.target as HTMLInputElement).blur();
                  }
                }}
                aria-label="Minimum Sundays threshold"
                className="w-12 px-1.5 py-0.5 rounded-lg bg-white border border-slate-200 text-xs font-extrabold text-slate-800 text-center focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <button
              type="button"
              onClick={() =>
                persistPlan(
                  { ...localPlan, minSundaysThreshold: effectiveMinSundays },
                  `Saved ${selectedYear} awards`,
                )
              }
              disabled={isSaving}
              className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold transition-colors flex items-center gap-1.5"
            >
              <Save size={13} />
              <span>Save {selectedYear}</span>
            </button>
          </div>
        </div>

        {/* Progress Metrics + 3-Step Switcher */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap bg-slate-100 p-1 rounded-2xl gap-1 self-start max-w-full">
            {(
              [
                { id: "SETUP", label: "1. Categories" },
                { id: "ASSIGN", label: "2. Assign Winners" },
                { id: "CEREMONY", label: "3. Ceremony and Print" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStep(tab.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                  step === tab.id
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
            <span className="px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
              {assignedCategoryIds.size}/{enabledCategories.length} Categories Assigned
            </span>
            <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              {uniqueAwardedChildrenCount} Unique Children Honored
            </span>
            <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-600">
              {allChildMetrics.length} Children in {churchDisplayLabel} · {getScopeDisplayLabel(activeBranchId, data.settings?.organization)}
            </span>
            {isSaving && (
              <span className="inline-flex items-center gap-1 text-indigo-600">
                <RefreshCw size={12} className="animate-spin" /> Saving...
              </span>
            )}
            {statusNotice && (
              <span className="px-2.5 py-1 rounded-full bg-emerald-600 text-white">
                {statusNotice}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* STEP 1: SETUP CATEGORIES */}
      {step === "SETUP" && (
        <div className="space-y-4">
          {/* Add Custom Category (Admins, Zonal Heads, and Branch Coordinators) */}
          {canManageCategories ? (
            <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-4 sm:p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                  <Plus size={16} className="text-indigo-600" />
                  Add Award Category (Synced Across All Churches and Branches)
                </h3>
                <span className="text-[11px] font-semibold text-slate-400">
                  Drag cards or use the theme selector to move categories across themes
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                <input
                  type="text"
                  value={customCatName}
                  onChange={(e) => setCustomCatName(e.target.value)}
                  placeholder="Category name (e.g. Sanctuary Steward Award)"
                  className="md:col-span-3 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <input
                  type="text"
                  value={customCatDesc}
                  onChange={(e) => setCustomCatDesc(e.target.value)}
                  placeholder="Category description shown on certificates..."
                  className="md:col-span-4 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <select
                  value={customCatGroupSelection}
                  onChange={(e) =>
                    setCustomCatGroupSelection(
                      e.target.value as "AUTO" | AwardCategoryConfig["group"],
                    )
                  }
                  className="md:col-span-3 px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="AUTO">Auto-Assign Theme from Description</option>
                  <option value="FAITHFULNESS">Faithfulness and Consistency</option>
                  <option value="SPIRITUAL">Spiritual Growth and Discipleship</option>
                  <option value="CHARACTER">Character and Christian Leadership</option>
                  <option value="SERVICE">Worship, Talent, and Service</option>
                  <option value="CUSTOM">Custom Church Categories</option>
                </select>
                <button
                  type="button"
                  onClick={handleAddCustomCategory}
                  disabled={!customCatName.trim()}
                  className="md:col-span-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold transition-colors flex items-center justify-center gap-1.5"
                >
                  <Plus size={14} />
                  <span>Add Category</span>
                </button>
              </div>
              {customCatGroupSelection === "AUTO" && (customCatName.trim() || customCatDesc.trim()) && (
                <div className="text-[11px] font-semibold text-indigo-700 bg-indigo-50/70 border border-indigo-200/70 rounded-xl px-3 py-1.5 inline-flex items-center gap-1.5">
                  <span>Suggested Theme:</span>
                  <strong className="font-extrabold">{GROUP_LABELS[autoSuggestedGroup]}</strong>
                </div>
              )}
            </div>
          ) : (
            <div className="bg-slate-50 rounded-2xl border border-slate-200/80 p-3.5 text-xs font-semibold text-slate-600">
              Global award categories and themes are managed by Admins, Zonal Heads, and Branch Coordinators.
            </div>
          )}

          {/* Toggle, Edit, and Drag-and-Drop Categories Across Themes */}
          {(["FAITHFULNESS", "SPIRITUAL", "CHARACTER", "SERVICE", "CUSTOM"] as const).map((groupKey) => {
            const cats = localPlan.categories.filter((c) => c.group === groupKey);
            const isDropTarget = dragOverGroup === groupKey && draggingCatId !== null;
            if (cats.length === 0 && !draggingCatId) return null;
            return (
              <div
                key={groupKey}
                onDragOver={(e) => {
                  if (!canManageCategories || !draggingCatId) return;
                  e.preventDefault();
                  if (dragOverGroup !== groupKey) setDragOverGroup(groupKey);
                }}
                onDragLeave={(e) => {
                  if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                  if (dragOverGroup === groupKey) setDragOverGroup(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const droppedId = e.dataTransfer.getData("text/plain") || draggingCatId;
                  setDragOverGroup(null);
                  setDraggingCatId(null);
                  if (droppedId) {
                    handleMoveCategoryToTheme(droppedId, groupKey);
                  }
                }}
                className={`bg-white rounded-3xl border shadow-sm p-4 sm:p-5 space-y-3 transition-all ${
                  isDropTarget
                    ? "border-indigo-500 ring-2 ring-indigo-300 bg-indigo-50/30"
                    : "border-slate-200/80"
                }`}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h4 className="font-extrabold text-xs uppercase tracking-wider text-slate-500">
                    {GROUP_LABELS[groupKey]} ({cats.length})
                  </h4>
                  {isDropTarget && (
                    <span className="text-[11px] font-extrabold text-indigo-700 bg-indigo-100 px-2.5 py-0.5 rounded-full">
                      Drop here to move to this theme
                    </span>
                  )}
                </div>
                {cats.length === 0 ? (
                  <div className="p-4 rounded-2xl border border-dashed border-indigo-300 text-center text-xs font-semibold text-indigo-600">
                    Drop category card here to place under {GROUP_LABELS[groupKey]}
                  </div>
                ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {cats.map((cat) => {
                    const isEditing = editingCatId === cat.id;
                    const isDragging = draggingCatId === cat.id;
                    return (
                    <div
                      key={cat.id}
                      draggable={canManageCategories && !isEditing}
                      onDragStart={(e) => {
                        if (!canManageCategories || isEditing) return;
                        setDraggingCatId(cat.id);
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", cat.id);
                      }}
                      onDragEnd={() => {
                        setDraggingCatId(null);
                        setDragOverGroup(null);
                      }}
                      className={`p-3.5 rounded-2xl border flex items-start justify-between gap-2.5 transition-all ${
                        isDragging
                          ? "opacity-50 scale-[0.98] border-indigo-400 bg-indigo-50/40"
                          : cat.enabled
                            ? "bg-white border-indigo-200/80"
                            : "bg-slate-50/70 border-slate-200/70 opacity-65"
                      }`}
                    >
                      {isEditing ? (
                        <div className="flex-1 space-y-2 min-w-0">
                          <input
                            type="text"
                            value={editingCatName}
                            onChange={(e) => setEditingCatName(e.target.value)}
                            placeholder="Category title"
                            className="w-full px-3 py-1.5 rounded-xl bg-slate-50 border border-indigo-300 text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <input
                            type="text"
                            value={editingCatDesc}
                            onChange={(e) => setEditingCatDesc(e.target.value)}
                            placeholder="Category description shown on certificates"
                            className="w-full px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <select
                            value={editingCatGroup}
                            onChange={(e) =>
                              setEditingCatGroup(e.target.value as AwardCategoryConfig["group"])
                            }
                            className="w-full px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          >
                            <option value="FAITHFULNESS">Theme: Faithfulness and Consistency</option>
                            <option value="SPIRITUAL">Theme: Spiritual Growth and Discipleship</option>
                            <option value="CHARACTER">Theme: Character and Christian Leadership</option>
                            <option value="SERVICE">Theme: Worship, Talent, and Service</option>
                            <option value="CUSTOM">Theme: Custom Church Categories</option>
                          </select>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                const cleanName = editingCatName.trim();
                                if (!cleanName) return;
                                const nextCats = localPlan.categories.map((c) =>
                                  c.id === cat.id
                                    ? {
                                        ...c,
                                        name: cleanName,
                                        description: editingCatDesc.trim() || c.description,
                                        group: editingCatGroup,
                                      }
                                    : c,
                                );
                                setEditingCatId(null);
                                persistGlobalCategories(
                                  nextCats,
                                  "Category updated across all churches and certificates",
                                );
                              }}
                              className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1"
                            >
                              <Check size={12} /> Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingCatId(null)}
                              className="px-3 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-bold flex items-center gap-1"
                            >
                              <X size={12} /> Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          {canManageCategories && (
                            <div
                              className="mt-0.5 text-slate-300 hover:text-indigo-500 cursor-grab active:cursor-grabbing shrink-0"
                              title="Drag to move to another theme"
                            >
                              <GripVertical size={15} />
                            </div>
                          )}
                          <label className="flex items-start gap-2 cursor-pointer flex-1 min-w-0">
                            <input
                              type="checkbox"
                              checked={cat.enabled}
                              disabled={!canManageCategories}
                              onChange={(e) => {
                                if (!canManageCategories) return;
                                const nextCats = localPlan.categories.map((c) =>
                                  c.id === cat.id ? { ...c, enabled: e.target.checked } : c,
                                );
                                persistGlobalCategories(nextCats);
                              }}
                              className="mt-1 rounded text-indigo-600 focus:ring-indigo-500"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-xs sm:text-sm text-slate-900">
                                  {cat.name}
                                </span>
                                {cat.kind === "DATA_DRIVEN" && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[9px] font-extrabold uppercase">
                                    Auto-Ranked
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                                {cat.description}
                              </p>
                              {canManageCategories && (
                                <div className="mt-2">
                                  <select
                                    value={cat.group}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) => {
                                      e.stopPropagation();
                                      handleMoveCategoryToTheme(
                                        cat.id,
                                        e.target.value as AwardCategoryConfig["group"],
                                      );
                                    }}
                                    aria-label={`Move ${cat.name} to another theme`}
                                    className="px-2 py-1 rounded-lg bg-slate-50 hover:bg-indigo-50/60 border border-slate-200 text-[10px] font-bold text-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                  >
                                    <option value="FAITHFULNESS">Theme: Faithfulness</option>
                                    <option value="SPIRITUAL">Theme: Spiritual</option>
                                    <option value="CHARACTER">Theme: Character</option>
                                    <option value="SERVICE">Theme: Service</option>
                                    <option value="CUSTOM">Theme: Custom</option>
                                  </select>
                                </div>
                              )}
                            </div>
                          </label>
                          {canManageCategories && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCatId(cat.id);
                                  setEditingCatName(cat.name);
                                  setEditingCatDesc(cat.description);
                                  setEditingCatGroup(cat.group);
                                }}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-colors"
                                title="Edit category, description, and theme"
                              >
                                <Edit2 size={14} />
                              </button>
                              {cat.isCustom && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextCats = localPlan.categories.filter((c) => c.id !== cat.id);
                                    persistGlobalCategories(
                                      nextCats,
                                      `Deleted "${cat.name}" across all churches`,
                                      cat.id,
                                    );
                                  }}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                                  title="Delete custom category"
                                >
                                  <Trash2 size={14} />
                                </button>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                    );
                  })}
                </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* STEP 2: GUIDED ASSIGNMENT */}
      {step === "ASSIGN" && (() => {
        const pendingCategories = enabledCategories.filter((c) => !assignedCategoryIds.has(c.id));
        const awardedCategories = enabledCategories.filter((c) => assignedCategoryIds.has(c.id));

        const statusScopedCategories =
          assignStatusFilter === "PENDING"
            ? pendingCategories
            : assignStatusFilter === "AWARDED"
              ? awardedCategories
              : enabledCategories;

        const groupTabs: Array<{ id: "ALL" | AwardCategoryConfig["group"]; label: string; count: number }> = (
          [
            { id: "ALL" as const, label: "All", count: statusScopedCategories.length },
            {
              id: "FAITHFULNESS" as const,
              label: "Faithfulness",
              count: statusScopedCategories.filter((c) => c.group === "FAITHFULNESS").length,
            },
            {
              id: "SPIRITUAL" as const,
              label: "Spiritual",
              count: statusScopedCategories.filter((c) => c.group === "SPIRITUAL").length,
            },
            {
              id: "CHARACTER" as const,
              label: "Character",
              count: statusScopedCategories.filter((c) => c.group === "CHARACTER").length,
            },
            {
              id: "SERVICE" as const,
              label: "Service",
              count: statusScopedCategories.filter((c) => c.group === "SERVICE").length,
            },
            {
              id: "CUSTOM" as const,
              label: "Custom",
              count: statusScopedCategories.filter((c) => c.group === "CUSTOM").length,
            },
          ]
        ).filter((g) => g.id === "ALL" || g.count > 0);

        const effectiveGroup = groupTabs.some((g) => g.id === assignGroupFilter)
          ? assignGroupFilter
          : "ALL";

        const visibleAssignCategories =
          effectiveGroup === "ALL"
            ? statusScopedCategories
            : statusScopedCategories.filter((c) => c.group === effectiveGroup);

        return (
        <div className="space-y-4 min-w-0">
          {/* Category Grid Selector (Zero Horizontal Overflow + Yet to Award / Awarded Separation) */}
          <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-4 sm:p-5 space-y-3.5 overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="space-y-2">
                {/* Status Filter: Yet to Award vs Awarded */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAssignStatusFilter("PENDING")}
                    className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-all ${
                      assignStatusFilter === "PENDING"
                        ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                        : "bg-slate-50 text-slate-600 border-slate-200 hover:border-indigo-300"
                    }`}
                  >
                    Yet to Award ({pendingCategories.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAssignStatusFilter("AWARDED")}
                    className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-all flex items-center gap-1 ${
                      assignStatusFilter === "AWARDED"
                        ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                        : "bg-emerald-50/70 text-emerald-800 border-emerald-200 hover:border-emerald-300"
                    }`}
                  >
                    <CheckCircle2 size={13} />
                    <span>Awarded ({awardedCategories.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAssignStatusFilter("ALL")}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                      assignStatusFilter === "ALL"
                        ? "bg-slate-800 text-white border-slate-800"
                        : "bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    All ({enabledCategories.length})
                  </button>
                </div>

                {/* Group Sub-Filter Pills */}
                {groupTabs.length > 1 && (
                  <div className="flex flex-wrap gap-1.5">
                    {groupTabs.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setAssignGroupFilter(g.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                          effectiveGroup === g.id
                            ? "bg-slate-800 text-white border-slate-800"
                            : "bg-slate-50 text-slate-600 border-slate-200 hover:border-indigo-300"
                        }`}
                      >
                        {g.label} ({g.count})
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={handleAutoFillDataCategories}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors flex items-center gap-1.5 self-start sm:self-center shrink-0"
              >
                <Sliders size={13} />
                <span>Auto-Fill Top Data Winners</span>
              </button>
            </div>

            {visibleAssignCategories.length === 0 ? (
              <div className="p-5 rounded-2xl border border-dashed border-emerald-200 bg-emerald-50/40 text-center space-y-1.5">
                <CheckCircle2 size={22} className="mx-auto text-emerald-600" />
                <div className="text-xs font-extrabold text-emerald-900">
                  {assignStatusFilter === "PENDING"
                    ? "All active categories have been awarded and saved!"
                    : "No categories in this filter yet."}
                </div>
                {assignStatusFilter === "PENDING" && awardedCategories.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setAssignStatusFilter("AWARDED")}
                    className="mt-1 px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700"
                  >
                    Review Awarded Categories ({awardedCategories.length})
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* Mobile compact select for narrow screens */}
                <div className="sm:hidden">
                  <select
                    value={
                      visibleAssignCategories.some((c) => c.id === activeCategory?.id)
                        ? activeCategory?.id || ""
                        : visibleAssignCategories[0]?.id || ""
                    }
                    onChange={(e) => setActiveCategoryId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-indigo-50/60 border border-indigo-200 text-xs font-extrabold text-indigo-950 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {visibleAssignCategories.map((cat) => {
                      const count = localPlan.assignments.filter((a) => a.categoryId === cat.id).length;
                      return (
                        <option key={cat.id} value={cat.id}>
                          {count > 0 ? "✓ " : ""}
                          {cat.name}
                          {count > 0 ? ` (${count})` : ""}
                        </option>
                      );
                    })}
                  </select>
                </div>

                {/* Responsive Wrapping Category Grid (Desktop and Tablet) */}
                <div className="hidden sm:grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
                  {visibleAssignCategories.map((cat) => {
                    const count = localPlan.assignments.filter((a) => a.categoryId === cat.id).length;
                    const isAct = activeCategory?.id === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setActiveCategoryId(cat.id)}
                        title={cat.name}
                        className={`w-full min-w-0 px-3 py-2.5 rounded-xl text-xs font-bold border transition-all flex items-center justify-between gap-2 text-left ${
                          isAct
                            ? "bg-indigo-600 text-white border-indigo-600 shadow-sm"
                            : count > 0
                              ? "bg-emerald-50 text-emerald-900 border-emerald-200 hover:border-emerald-300"
                              : "bg-slate-50 text-slate-700 border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40"
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          {count > 0 ? (
                            <CheckCircle2 size={13} className="shrink-0" />
                          ) : (
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                isAct
                                  ? "bg-white/80"
                                  : cat.kind === "DATA_DRIVEN"
                                    ? "bg-emerald-500"
                                    : "bg-indigo-400"
                              }`}
                            />
                          )}
                          <span className="truncate">{cat.name}</span>
                        </div>
                        {count > 0 && (
                          <span
                            className={`px-1.5 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                              isAct ? "bg-white/20 text-white" : "bg-emerald-600 text-white"
                            }`}
                          >
                            {count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {activeCategory && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left: Assigned Recipients in Active Category */}
              <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200/80 shadow-sm p-4 sm:p-5 space-y-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-extrabold text-base text-slate-900">
                      {activeCategory.name}
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${
                        activeCategory.kind === "DATA_DRIVEN"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-purple-50 text-purple-700 border-purple-200"
                      }`}
                    >
                      {activeCategory.kind === "DATA_DRIVEN" ? "Data-Guided" : "Shepherd Pick"}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">{activeCategory.description}</p>
                </div>

                {activeCategory.metricKey === "GRADUATING_TRANSITION" && (
                  <button
                    type="button"
                    onClick={() => {
                      const graduating = rankedCandidates.filter((c) => c.eligible);
                      if (graduating.length === 0) return;
                      const existingIds = new Set(
                        localPlan.assignments
                          .filter((a) => a.categoryId === activeCategory.id)
                          .map((a) => a.memberId),
                      );
                      const additions: AwardAssignment[] = graduating
                        .filter((g) => !existingIds.has(g.member.id))
                        .map((g) => ({
                          id: `awd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                          categoryId: activeCategory.id,
                          memberId: g.member.id,
                          tier: "WINNER",
                          metricSnapshot: g.proofSummary,
                          assignedBy: formatMemberDisplayName(currentUser),
                          assignedAt: new Date().toISOString(),
                        }));
                      if (additions.length > 0) {
                        persistPlan(
                          { ...localPlan, assignments: [...localPlan.assignments, ...additions] },
                          `Assigned ${additions.length} graduating children`,
                        );
                      }
                    }}
                    className="w-full py-2 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold transition-colors"
                  >
                    Assign All Graduating Children ({rankedCandidates.filter((c) => c.eligible).length})
                  </button>
                )}

                <div className="space-y-2.5">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                    Assigned Recipients (
                    {localPlan.assignments.filter((a) => a.categoryId === activeCategory.id).length})
                  </div>

                  {localPlan.assignments.filter((a) => a.categoryId === activeCategory.id).length === 0 ? (
                    <div className="p-6 rounded-2xl border border-dashed border-slate-200 text-center text-xs text-slate-400">
                      No recipient assigned yet. Pick a ranked candidate from the right panel.
                    </div>
                  ) : (
                    localPlan.assignments
                      .filter((a) => a.categoryId === activeCategory.id)
                      .map((asg) => {
                        const recipientDisplay = resolveAwardRecipientDisplayName(
                          asg,
                          data.members,
                          activeCategory,
                        );
                        return (
                          <div
                            key={asg.id}
                            className="p-3.5 rounded-2xl bg-indigo-50/50 border border-indigo-200/80 space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-extrabold text-sm text-slate-900 truncate">
                                  {recipientDisplay}
                                </div>
                                {asg.metricSnapshot && (
                                  <div className="text-[11px] font-semibold text-indigo-700 mt-0.5">
                                    {asg.metricSnapshot}
                                  </div>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-bold">
                                  {formatAwardTierLabel(asg.tier)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveAssignment(asg.id)}
                                  className="p-1 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                                  title="Remove assignment"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </div>
                            <input
                              type="text"
                              value={asg.citation || ""}
                              onChange={(e) => handleUpdateCitation(asg.id, e.target.value)}
                              onBlur={handleBlurSaveCitation}
                              placeholder="Optional certificate citation note..."
                              className="w-full px-3 py-1.5 rounded-xl bg-white border border-indigo-200/70 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>
                        );
                      })
                  )}
                </div>
              </div>

              {/* Right: Guided Candidates List */}
              <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200/80 shadow-sm p-4 sm:p-5 space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                  <div className="relative flex-1">
                    <Search
                      size={15}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                    <input
                      type="text"
                      value={candidateSearch}
                      onChange={(e) => setCandidateSearch(e.target.value)}
                      placeholder="Search child, household, or shepherd..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  {shepherdNamesInScope.length > 0 && (
                    <select
                      value={selectedShepherdFilter}
                      onChange={(e) => setSelectedShepherdFilter(e.target.value)}
                      className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="ALL">All Shepherds</option>
                      {shepherdNamesInScope.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={() => setUnrecognizedOnly(!unrecognizedOnly)}
                    className={`px-3 py-2 rounded-xl text-xs font-bold border transition-colors whitespace-nowrap ${
                      unrecognizedOnly
                        ? "bg-emerald-600 text-white border-emerald-600"
                        : "bg-slate-50 text-slate-600 border-slate-200 hover:border-emerald-300"
                    }`}
                  >
                    Not Yet Awarded
                  </button>
                </div>

                {filteredCandidates.length === 0 ? (
                  <div className="p-8 rounded-2xl border border-dashed border-slate-200 text-center space-y-1.5">
                    <AlertCircle size={24} className="mx-auto text-slate-300" />
                    <p className="text-xs font-bold text-slate-600">
                      No matching candidates found for this filter.
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {activeCategory.metricKey === "FAITHFUL_HOUSEHOLD"
                        ? "Link siblings using the Household field in People Hub to populate Faithful Household rankings."
                        : "Try clearing your search or lowering the Min. Sundays threshold above."}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
                    {filteredCandidates.slice(0, 40).map((cand, idx) => {
                      const alreadyAssignedInCat = localPlan.assignments.find(
                        (a) => a.categoryId === activeCategory.id && a.memberId === cand.member.id,
                      );
                      return (
                        <div
                          key={`${cand.member.id}-${cand.householdId || idx}`}
                          className={`p-3.5 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                            alreadyAssignedInCat
                              ? "bg-emerald-50/60 border-emerald-200"
                              : cand.eligible
                                ? "bg-white border-slate-200/80 hover:border-indigo-200"
                                : "bg-slate-50/60 border-slate-200/60 opacity-80"
                          }`}
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              {activeCategory.kind === "DATA_DRIVEN" && (
                                <span
                                  className={`w-6 h-6 rounded-lg text-[11px] font-black flex items-center justify-center shrink-0 ${
                                    idx === 0 && cand.eligible
                                      ? "bg-amber-100 text-amber-800 border border-amber-300"
                                      : idx < 3 && cand.eligible
                                        ? "bg-indigo-100 text-indigo-700"
                                        : "bg-slate-100 text-slate-500"
                                  }`}
                                >
                                  #{idx + 1}
                                </span>
                              )}
                              <span className="font-extrabold text-xs sm:text-sm text-slate-900 truncate">
                                {cand.householdLabel || cand.member.name}
                              </span>
                              {!cand.eligible && activeCategory.kind === "DATA_DRIVEN" && (
                                <span className="px-2 py-0.5 rounded-full bg-slate-200/80 text-slate-600 text-[10px] font-bold">
                                  Below Threshold
                                </span>
                              )}
                              {cand.existingAwardCount > 0 ? (
                                <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold">
                                  {cand.existingAwardCount} {cand.existingAwardCount === 1 ? "award" : "awards"} assigned
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                                  Not yet awarded
                                </span>
                              )}
                            </div>

                            <div className="text-xs font-bold text-indigo-700">
                              {cand.proofSummary}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {cand.secondaryDetail}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                handleAssignCandidate(
                                  activeCategory,
                                  cand.member.id,
                                  "WINNER",
                                  cand.proofSummary,
                                  cand.householdId,
                                )
                              }
                              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                                alreadyAssignedInCat?.tier === "WINNER"
                                  ? "bg-emerald-600 text-white"
                                  : "bg-indigo-600 hover:bg-indigo-700 text-white"
                              }`}
                            >
                              {alreadyAssignedInCat?.tier === "WINNER" ? "Winner ✓" : "Winner"}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleAssignCandidate(
                                  activeCategory,
                                  cand.member.id,
                                  "RUNNER_UP",
                                  cand.proofSummary,
                                  cand.householdId,
                                )
                              }
                              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                                alreadyAssignedInCat?.tier === "RUNNER_UP"
                                  ? "bg-emerald-600 text-white border-emerald-600"
                                  : "bg-white hover:bg-slate-50 text-slate-700 border-slate-200"
                              }`}
                            >
                              Runner-Up
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleAssignCandidate(
                                  activeCategory,
                                  cand.member.id,
                                  "HONORABLE_MENTION",
                                  cand.proofSummary,
                                  cand.householdId,
                                )
                              }
                              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                                alreadyAssignedInCat?.tier === "HONORABLE_MENTION"
                                  ? "bg-emerald-600 text-white border-emerald-600"
                                  : "bg-white hover:bg-slate-50 text-slate-600 border-slate-200"
                              }`}
                            >
                              Honor
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
        );
      })()}

      {/* STEP 3: CEREMONY SUMMARY, EXPORTS, AND CERTIFICATES */}
      {step === "CEREMONY" && (
        <div className="space-y-4">
          {/* Certificate Branding, Logo Replacement, and Signatories Panel */}
          <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h3 className="font-extrabold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                  <ImageIcon size={17} className="text-indigo-600" />
                  Certificate Branding and Signatories
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Branch name ({resolveCertificateBranchName()}) and each child's Assigned Shepherd name are placed automatically on certificates.
                </p>
              </div>
              <div className="inline-flex bg-slate-100 p-1 rounded-xl gap-1">
                <button
                  type="button"
                  onClick={() =>
                    persistPlan(
                      { ...localPlan, certificateBorderStyle: "FESTIVE_CHRISTMAS" },
                      "Christmas Joy certificate border selected",
                    )
                  }
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                    (localPlan.certificateBorderStyle || "FESTIVE_CHRISTMAS") === "FESTIVE_CHRISTMAS"
                      ? "bg-red-700 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Christmas Joy Border
                </button>
                <button
                  type="button"
                  onClick={() =>
                    persistPlan(
                      { ...localPlan, certificateBorderStyle: "CLASSIC" },
                      "Classic certificate border selected",
                    )
                  }
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all ${
                    localPlan.certificateBorderStyle === "CLASSIC"
                      ? "bg-indigo-600 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Classic Border
                </button>
                <button
                  type="button"
                  onClick={() => setShowCertDesigner((prev) => !prev)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1 ${
                    showCertDesigner
                      ? "bg-slate-900 text-white shadow-xs"
                      : "text-indigo-700 hover:bg-indigo-50"
                  }`}
                >
                  <Sliders size={12} />
                  <span>{showCertDesigner ? "Hide Designer" : "Dynamic Designer"}</span>
                </button>
              </div>
            </div>

            {showCertDesigner && (
              <div className="pt-2">
                <CertificateDesignerPanel
                  settings={data.settings}
                  categories={localPlan.categories}
                  sampleBranchName={resolveCertificateBranchName()}
                  sampleChurchLabel={
                    churchConfigs.find((c) => c.code === selectedChurch)?.name || selectedChurch
                  }
                  sampleLeaderName={localPlan.leadershipSignatoryName || "Pastor Leadership"}
                  onSaveDesign={(nextDesign) => {
                    updateSettings({
                      ...data.settings,
                      certificateDesign: nextDesign,
                    });
                    onUpdate();
                    setStatusNotice("Certificate design template saved");
                    setTimeout(() => setStatusNotice(null), 2200);
                  }}
                />
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Certificate Logo Picker and Upload */}
              <div className="lg:col-span-5 p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-3">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  Certificate Logo
                </div>
                <div className="flex items-center gap-3">
                  <div className="h-14 w-36 rounded-xl bg-white border border-slate-200 flex items-center justify-center p-2 shrink-0 overflow-hidden">
                    <img
                      src={activeCertificateLogo}
                      alt="Certificate Logo Preview"
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        persistPlan(
                          { ...localPlan, certificateLogoUrl: "/love-economy-logo.png" },
                          "Using Love Economy Church logo",
                        )
                      }
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all ${
                        activeCertificateLogo === "/love-economy-logo.png"
                          ? "bg-indigo-600 text-white border-indigo-600"
                          : "bg-white text-slate-700 border-slate-200 hover:border-indigo-300"
                      }`}
                    >
                      Love Economy
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        persistPlan(
                          { ...localPlan, certificateLogoUrl: "/icon-192.svg?v=2" },
                          "Using CMD logo",
                        )
                      }
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all ${
                        activeCertificateLogo === "/icon-192.svg?v=2"
                          ? "bg-indigo-600 text-white border-indigo-600"
                          : "bg-white text-slate-700 border-slate-200 hover:border-indigo-300"
                      }`}
                    >
                      CMD Emblem
                    </button>
                    <button
                      type="button"
                      onClick={() => certLogoInputRef.current?.click()}
                      className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 flex items-center gap-1"
                    >
                      <Upload size={12} />
                      <span>Replace Logo</span>
                    </button>
                    <input
                      ref={certLogoInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleUploadCertificateLogo}
                      className="hidden"
                    />
                  </div>
                </div>
              </div>

              {/* Leadership Signatory Selector */}
              <div className="lg:col-span-7 p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-3">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  Leadership Signatory on Certificate
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Select Leader
                    </label>
                    <select
                      value={localPlan.leadershipSignatoryId || ""}
                      onChange={(e) => {
                        const selId = e.target.value;
                        const found = leadershipSignatoryOptions.find((m) => m.id === selId);
                        persistPlan(
                          {
                            ...localPlan,
                            leadershipSignatoryId: selId,
                            leadershipSignatoryName: found ? formatMemberDisplayName(found) : localPlan.leadershipSignatoryName || "",
                          },
                          "Leadership signatory updated",
                        );
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="">-- Choose Leader --</option>
                      {leadershipSignatoryOptions.map((ldr) => (
                        <option key={ldr.id} value={ldr.id}>
                          {formatMemberDisplayName(ldr)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Printed Name
                    </label>
                    <input
                      type="text"
                      value={localPlan.leadershipSignatoryName || ""}
                      onChange={(e) =>
                        setLocalPlan({ ...localPlan, leadershipSignatoryName: e.target.value })
                      }
                      onBlur={() => persistPlan(localPlan)}
                      placeholder="e.g. Pastor John Doe"
                      className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Signature Title
                    </label>
                    <input
                      type="text"
                      value={localPlan.leadershipSignatoryTitle ?? "Ministry Leadership"}
                      onChange={(e) =>
                        setLocalPlan({ ...localPlan, leadershipSignatoryTitle: e.target.value })
                      }
                      onBlur={() => persistPlan(localPlan)}
                      placeholder="e.g. Branch Coordinator"
                      className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="inline-flex bg-slate-100 p-1 rounded-xl gap-1 self-start">
                <button
                  type="button"
                  onClick={() => setCeremonyViewMode("BY_CATEGORY")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    ceremonyViewMode === "BY_CATEGORY"
                      ? "bg-white text-indigo-700 shadow-xs"
                      : "text-slate-500"
                  }`}
                >
                  By Category (MC Program)
                </button>
                <button
                  type="button"
                  onClick={() => setCeremonyViewMode("BY_CHILD")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    ceremonyViewMode === "BY_CHILD"
                      ? "bg-white text-indigo-700 shadow-xs"
                      : "text-slate-500"
                  }`}
                >
                  By Child (Gift Bags)
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyCeremonyScript}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 ${
                    copiedScript
                      ? "bg-emerald-600 text-white border-emerald-600"
                      : "bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200"
                  }`}
                >
                  {copiedScript ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedScript ? "Copied Script" : "Copy MC Script"}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  disabled={localPlan.assignments.length === 0}
                  className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 border border-slate-200 text-xs font-bold transition-all flex items-center gap-1.5"
                >
                  <Download size={14} />
                  <span>Export CSV</span>
                </button>

                <button
                  type="button"
                  onClick={handlePrintCertificates}
                  disabled={localPlan.assignments.length === 0}
                  className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm"
                >
                  <Printer size={14} />
                  <span>Print Certificates ({localPlan.assignments.length})</span>
                </button>
              </div>
            </div>

            {localPlan.assignments.length === 0 ? (
              <div className="p-8 rounded-2xl border border-dashed border-slate-200 text-center text-xs text-slate-400">
                No awards assigned yet. Switch to Step 2 to assign winners.
              </div>
            ) : ceremonyViewMode === "BY_CATEGORY" ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {enabledCategories
                  .filter((c) => localPlan.assignments.some((a) => a.categoryId === c.id))
                  .map((cat) => {
                    const catAwards = localPlan.assignments.filter((a) => a.categoryId === cat.id);
                    return (
                      <div
                        key={cat.id}
                        className="p-4 rounded-2xl bg-slate-50/70 border border-slate-200/80 space-y-2.5"
                      >
                        <div className="flex items-center gap-2">
                          <Award size={16} className="text-indigo-600 shrink-0" />
                          <h4 className="font-extrabold text-sm text-slate-900">{cat.name}</h4>
                        </div>
                        <div className="space-y-1.5">
                          {catAwards.map((asg, i) => {
                            const recipientDisplay = resolveAwardRecipientDisplayName(
                              asg,
                              data.members,
                              cat,
                            );
                            return (
                              <div
                                key={asg.id}
                                className="p-2.5 rounded-xl bg-white border border-slate-200/70 text-xs"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-extrabold text-slate-900">
                                    {i + 1}. {recipientDisplay}
                                  </span>
                                  <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                                    {formatAwardTierLabel(asg.tier)}
                                  </span>
                                </div>
                                {(asg.citation || asg.metricSnapshot) && (
                                  <p className="text-[11px] text-slate-500 mt-1">
                                    {asg.citation || asg.metricSnapshot}
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {Array.from(new Set(localPlan.assignments.map((a) => a.memberId))).map((mid) => {
                  const m = memberById.get(mid);
                  const childAwards = localPlan.assignments.filter((a) => a.memberId === mid);
                  return (
                    <div
                      key={mid}
                      className="p-4 rounded-2xl bg-slate-50/70 border border-slate-200/80 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                          <Users size={15} className="text-indigo-600" />
                          {m?.name || "Recipient"}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                          {childAwards.length} {childAwards.length === 1 ? "Award" : "Awards"}
                        </span>
                      </div>
                      <ul className="space-y-1 text-xs text-slate-700">
                        {childAwards.map((asg) => {
                          const cat = localPlan.categories.find((c) => c.id === asg.categoryId);
                          return (
                            <li key={asg.id} className="flex items-center justify-between gap-2">
                              <span className="font-semibold">{cat?.name || asg.categoryId}</span>
                              <span className="text-[10px] font-bold text-indigo-600">
                                {formatAwardTierLabel(asg.tier)}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
