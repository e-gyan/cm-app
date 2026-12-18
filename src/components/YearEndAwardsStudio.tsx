import React, { useState, useMemo, useEffect } from "react";
import {
  AppData,
  AwardAssignment,
  AwardCategoryConfig,
  AwardTier,
  Church,
  Member,
  YearlyChurchAwardsPlan,
} from "../types";
import { updateSettings } from "../services/storageService";
import {
  DEFAULT_AWARD_CATEGORIES,
  buildAwardsPlanKey,
  getOrCreateAwardsPlan,
  computeAllChildAwardMetrics,
  computeAwardCandidatesForCategory,
  formatAwardTierLabel,
  generateAwardsCeremonyText,
  generateAwardsCsv,
} from "../services/awardsEngine";
import {
  formatMemberDisplayName,
  getEffectiveChurchConfigs,
  getScopeDisplayLabel,
} from "../lib/teacherDivision";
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
  const [candidateSearch, setCandidateSearch] = useState<string>("");
  const [unrecognizedOnly, setUnrecognizedOnly] = useState<boolean>(false);
  const [selectedShepherdFilter, setSelectedShepherdFilter] = useState<string>("ALL");
  const [ceremonyViewMode, setCeremonyViewMode] = useState<"BY_CATEGORY" | "BY_CHILD">("BY_CATEGORY");
  const [copiedScript, setCopiedScript] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // New custom category inputs
  const [customCatName, setCustomCatName] = useState<string>("");
  const [customCatDesc, setCustomCatDesc] = useState<string>("");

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

  useEffect(() => {
    setLocalPlan(plan);
  }, [plan]);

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
    setLocalPlan(stamped);
    setIsSaving(true);
    try {
      const nextMap = {
        ...(data.settings?.yearEndAwards || {}),
        [stamped.key]: stamped,
      };
      await updateSettings({
        ...data.settings,
        yearEndAwards: nextMap,
      });
      onUpdate();
      if (notice) {
        setStatusNotice(notice);
        setTimeout(() => setStatusNotice(null), 2600);
      }
    } finally {
      setIsSaving(false);
    }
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
      minSundaysThreshold: localPlan.minSundaysThreshold,
    });
  }, [activeCategory, allChildMetrics, localPlan.assignments, localPlan.minSundaysThreshold]);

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
    const cleanName = customCatName.trim();
    if (!cleanName) return;
    const newCat: AwardCategoryConfig = {
      id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name: cleanName,
      description: customCatDesc.trim() || "Custom recognition category.",
      group: "CUSTOM",
      kind: "SHEPHERD_NOMINATED",
      metricKey: "CUSTOM",
      enabled: true,
      allowMultiple: true,
      isCustom: true,
    };
    const nextCats = [...localPlan.categories, newCat];
    setCustomCatName("");
    setCustomCatDesc("");
    persistPlan({ ...localPlan, categories: nextCats }, `Added "${cleanName}"`);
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

    const escapeHtml = (s: string) =>
      s
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    const certPages = localPlan.assignments
      .map((asg) => {
        const m = memberById.get(asg.memberId);
        const cat = catMap.get(asg.categoryId);
        const recipient = escapeHtml(m?.name || "Recipient");
        const awardTitle = escapeHtml(cat?.name || "Excellence Award");
        const tierLabel = escapeHtml(formatAwardTierLabel(asg.tier));
        const citation = escapeHtml(
          asg.citation?.trim() ||
            asg.metricSnapshot ||
            cat?.description ||
            "In grateful recognition of faithful participation throughout the year.",
        );
        return `
          <section class="cert-page">
            <div class="cert-frame">
              <img src="${origin}/icon-192.svg?v=2" alt="CMD Logo" class="cert-logo" />
              <div class="cert-org">CHILDREN'S MINISTRY DIRECTORATE · ${escapeHtml(churchDisplayLabel.toUpperCase())}</div>
              <h1 class="cert-heading">Certificate of Recognition</h1>
              <div class="cert-sub">Presented with joy and gratitude to</div>
              <div class="cert-name">${recipient}</div>
              <div class="cert-badge">${awardTitle}${asg.tier !== "WINNER" ? ` · ${tierLabel}` : ""}</div>
              <p class="cert-citation">${citation}</p>
              <div class="cert-footer">
                <div><div class="sig-line"></div><span>Children's Ministry Leadership</span></div>
                <div class="cert-year">${localPlan.year} Christmas Awards</div>
                <div><div class="sig-line"></div><span>Assigned Shepherd</span></div>
              </div>
            </div>
          </section>
        `;
      })
      .join("");

    const win = window.open("", "_blank", "width=1024,height=768");
    if (!win) return;
    win.document.write(`<!DOCTYPE html>
      <html>
        <head>
          <title>${escapeHtml(churchDisplayLabel)} ${localPlan.year} Awards Certificates</title>
          <style>
            @page { size: landscape; margin: 0.4in; }
            body { margin: 0; font-family: 'Segoe UI', Arial, sans-serif; color: #1e293b; background: #f8fafc; }
            .cert-page { page-break-after: always; display: flex; align-items: center; justify-content: center; min-height: 92vh; padding: 16px; box-sizing: border-box; }
            .cert-frame { width: 100%; max-width: 960px; background: #ffffff; border: 8px double #4f46e5; border-radius: 24px; padding: 42px 52px; text-align: center; box-sizing: border-box; }
            .cert-logo { width: 64px; height: 64px; margin-bottom: 12px; }
            .cert-org { font-size: 12px; font-weight: 800; letter-spacing: 0.16em; color: #4f46e5; margin-bottom: 10px; }
            .cert-heading { font-size: 38px; font-weight: 800; margin: 0 0 8px; color: #0f172a; }
            .cert-sub { font-size: 15px; color: #64748b; margin-bottom: 14px; }
            .cert-name { font-size: 40px; font-weight: 800; color: #312e81; margin: 8px 0 18px; border-bottom: 2px solid #e0e7ff; display: inline-block; padding: 0 28px 8px; }
            .cert-badge { display: inline-block; background: #eef2ff; color: #3730a3; border: 1px solid #c7d2fe; padding: 8px 20px; border-radius: 999px; font-size: 16px; font-weight: 800; margin: 6px 0 18px; }
            .cert-citation { font-size: 15px; line-height: 1.6; color: #334155; max-width: 680px; margin: 0 auto 36px; }
            .cert-footer { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; margin-top: 24px; font-size: 12px; color: #64748b; }
            .sig-line { width: 190px; border-top: 1.5px solid #94a3b8; margin: 0 auto 6px; }
            .cert-year { font-weight: 800; color: #4f46e5; font-size: 13px; }
          </style>
        </head>
        <body>${certPages}<script>window.onload = function() { window.print(); };</script></body>
      </html>`);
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
                type="number"
                min={1}
                max={40}
                value={localPlan.minSundaysThreshold}
                onChange={(e) => {
                  const val = Math.max(1, Math.min(40, Number(e.target.value) || 1));
                  persistPlan({ ...localPlan, minSundaysThreshold: val });
                }}
                className="w-12 px-1.5 py-0.5 rounded-lg bg-white border border-slate-200 text-xs font-extrabold text-slate-800 text-center"
              />
            </div>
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
          {/* Add Custom Category */}
          <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-4 sm:p-5 space-y-3">
            <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
              <Plus size={16} className="text-indigo-600" />
              Add Custom Award Category
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={customCatName}
                onChange={(e) => setCustomCatName(e.target.value)}
                placeholder="Category name (e.g. Christmas Recital Award)"
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <input
                type="text"
                value={customCatDesc}
                onChange={(e) => setCustomCatDesc(e.target.value)}
                placeholder="Short description or criteria"
                className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="button"
                onClick={handleAddCustomCategory}
                disabled={!customCatName.trim()}
                className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold transition-colors flex items-center justify-center gap-1.5"
              >
                <Plus size={14} />
                <span>Add Category</span>
              </button>
            </div>
          </div>

          {/* Toggle Built-In and Custom Categories by Group */}
          {(["FAITHFULNESS", "SPIRITUAL", "CHARACTER", "SERVICE", "CUSTOM"] as const).map((groupKey) => {
            const cats = localPlan.categories.filter((c) => c.group === groupKey);
            if (cats.length === 0) return null;
            return (
              <div
                key={groupKey}
                className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-4 sm:p-5 space-y-3"
              >
                <h4 className="font-extrabold text-xs uppercase tracking-wider text-slate-500">
                  {GROUP_LABELS[groupKey]}
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {cats.map((cat) => (
                    <div
                      key={cat.id}
                      className={`p-3.5 rounded-2xl border flex items-start justify-between gap-3 transition-all ${
                        cat.enabled
                          ? "bg-white border-indigo-200/80"
                          : "bg-slate-50/70 border-slate-200/70 opacity-65"
                      }`}
                    >
                      <label className="flex items-start gap-2.5 cursor-pointer flex-1 min-w-0">
                        <input
                          type="checkbox"
                          checked={cat.enabled}
                          onChange={(e) => {
                            const nextCats = localPlan.categories.map((c) =>
                              c.id === cat.id ? { ...c, enabled: e.target.checked } : c,
                            );
                            persistPlan({ ...localPlan, categories: nextCats });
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
                        </div>
                      </label>
                      {cat.isCustom && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextCats = localPlan.categories.filter((c) => c.id !== cat.id);
                            const nextAsg = localPlan.assignments.filter((a) => a.categoryId !== cat.id);
                            persistPlan({ ...localPlan, categories: nextCats, assignments: nextAsg });
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0"
                          title="Delete custom category"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* STEP 2: GUIDED ASSIGNMENT */}
      {step === "ASSIGN" && (() => {
        const groupTabs: Array<{ id: "ALL" | AwardCategoryConfig["group"]; label: string; count: number }> = (
          [
            { id: "ALL" as const, label: "All", count: enabledCategories.length },
            {
              id: "FAITHFULNESS" as const,
              label: "Faithfulness",
              count: enabledCategories.filter((c) => c.group === "FAITHFULNESS").length,
            },
            {
              id: "SPIRITUAL" as const,
              label: "Spiritual",
              count: enabledCategories.filter((c) => c.group === "SPIRITUAL").length,
            },
            {
              id: "CHARACTER" as const,
              label: "Character",
              count: enabledCategories.filter((c) => c.group === "CHARACTER").length,
            },
            {
              id: "SERVICE" as const,
              label: "Service",
              count: enabledCategories.filter((c) => c.group === "SERVICE").length,
            },
            {
              id: "CUSTOM" as const,
              label: "Custom",
              count: enabledCategories.filter((c) => c.group === "CUSTOM").length,
            },
          ]
        ).filter((g) => g.id === "ALL" || g.count > 0);

        const effectiveGroup = groupTabs.some((g) => g.id === assignGroupFilter)
          ? assignGroupFilter
          : "ALL";

        const visibleAssignCategories =
          effectiveGroup === "ALL"
            ? enabledCategories
            : enabledCategories.filter((c) => c.group === effectiveGroup);

        return (
        <div className="space-y-4 min-w-0">
          {/* Category Grid Selector (Zero Horizontal Overflow) + Auto-Fill Helper */}
          <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-4 sm:p-5 space-y-3.5 overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="space-y-1">
                <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500 block">
                  Select Award Category ({enabledCategories.length})
                </span>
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

            {/* Mobile compact select for narrow screens */}
            <div className="sm:hidden">
              <select
                value={activeCategory?.id || ""}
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
                        const recipient = memberById.get(asg.memberId);
                        return (
                          <div
                            key={asg.id}
                            className="p-3.5 rounded-2xl bg-indigo-50/50 border border-indigo-200/80 space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-extrabold text-sm text-slate-900 truncate">
                                  {recipient?.name || "Recipient"}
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
                            const m = memberById.get(asg.memberId);
                            return (
                              <div
                                key={asg.id}
                                className="p-2.5 rounded-xl bg-white border border-slate-200/70 text-xs"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-extrabold text-slate-900">
                                    {i + 1}. {m?.name || "Recipient"}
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
