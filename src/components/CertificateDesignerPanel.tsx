import React, { useState, useMemo, useRef } from "react";
import {
  AppSettings,
  AwardCategoryConfig,
  CertificateDesignSettings,
  CertificateElementKey,
  CertificateTemplateConfig,
} from "../types";
import { DEFAULT_AWARD_CATEGORIES } from "../services/awardsEngine";
import {
  ALL_CERTIFICATE_ELEMENTS,
  CERTIFICATE_THEME_PRESETS,
  resolveEffectiveCertificateTemplate,
} from "../services/certificateRenderer";
import { SmoothTextInput } from "./SmoothInputs";
import {
  Award,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Upload,
  Eye,
  Check,
} from "lucide-react";

interface CertificateDesignerPanelProps {
  settings: AppSettings;
  categories?: AwardCategoryConfig[];
  sampleBranchName?: string;
  sampleChurchLabel?: string;
  sampleLeaderName?: string;
  onSaveDesign: (nextDesign: CertificateDesignSettings) => void;
}

export const CertificateDesignerPanel: React.FC<CertificateDesignerPanelProps> = ({
  settings,
  categories,
  sampleBranchName = "Your Branch Name",
  sampleChurchLabel = "Upper Junior (UJ)",
  sampleLeaderName = "Pastor Leadership",
  onSaveDesign,
}) => {
  const allCats = useMemo(() => {
    if (categories && categories.length > 0) return categories;
    // Merge default categories with any custom categories saved in yearEndAwards
    const map = new Map<string, AwardCategoryConfig>();
    DEFAULT_AWARD_CATEGORIES.forEach((c) => map.set(c.id, c));
    Object.values(settings.yearEndAwards || {}).forEach((p) => {
      (p.categories || []).forEach((c) => {
        if (!map.has(c.id)) map.set(c.id, c);
      });
    });
    return Array.from(map.values());
  }, [categories, settings.yearEndAwards]);

  const [targetScope, setTargetScope] = useState<string>("DEFAULT");
  const [savedPing, setSavedPing] = useState(false);
  const logoUploadRef = useRef<HTMLInputElement | null>(null);

  const activeTemplate = useMemo<CertificateTemplateConfig>(() => {
    return resolveEffectiveCertificateTemplate(
      settings,
      targetScope === "DEFAULT" ? undefined : targetScope,
    );
  }, [settings, targetScope]);

  const hasCategoryOverride = Boolean(
    targetScope !== "DEFAULT" &&
      settings.certificateDesign?.categoryOverrides?.[targetScope],
  );

  const commitPatch = (patch: Partial<CertificateTemplateConfig>) => {
    const currentDesign: CertificateDesignSettings = settings.certificateDesign || {
      defaultTemplate: resolveEffectiveCertificateTemplate(settings),
      categoryOverrides: {},
    };

    if (targetScope === "DEFAULT") {
      const nextDefault: CertificateTemplateConfig = {
        ...activeTemplate,
        ...patch,
        visibleElements: {
          ...activeTemplate.visibleElements,
          ...(patch.visibleElements || {}),
        },
      };
      onSaveDesign({
        ...currentDesign,
        defaultTemplate: nextDefault,
      });
    } else {
      const prevOverride = currentDesign.categoryOverrides?.[targetScope] || {};
      const nextOverride: Partial<CertificateTemplateConfig> = {
        ...prevOverride,
        ...patch,
        ...(patch.visibleElements
          ? {
              visibleElements: {
                ...activeTemplate.visibleElements,
                ...patch.visibleElements,
              },
            }
          : {}),
      };
      onSaveDesign({
        ...currentDesign,
        categoryOverrides: {
          ...(currentDesign.categoryOverrides || {}),
          [targetScope]: nextOverride,
        },
      });
    }

    setSavedPing(true);
    setTimeout(() => setSavedPing(false), 1800);
  };

  const handleResetCategoryOverride = () => {
    if (targetScope === "DEFAULT" || !settings.certificateDesign?.categoryOverrides) return;
    const nextOverrides = { ...settings.certificateDesign.categoryOverrides };
    delete nextOverrides[targetScope];
    onSaveDesign({
      ...settings.certificateDesign,
      categoryOverrides: nextOverrides,
    });
  };

  const moveElement = (key: CertificateElementKey, dir: -1 | 1) => {
    const order = [...activeTemplate.elementOrder];
    const idx = order.indexOf(key);
    const nextIdx = idx + dir;
    if (idx < 0 || nextIdx < 0 || nextIdx >= order.length) return;
    const tmp = order[idx];
    order[idx] = order[nextIdx];
    order[nextIdx] = tmp;
    commitPatch({ elementOrder: order });
  };

  const handleUploadLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      const raw = evt.target?.result as string;
      if (!raw) return;
      const img = new Image();
      img.onload = () => {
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
          commitPatch({ logoUrl: canvas.toDataURL("image/png") });
        } else {
          commitPatch({ logoUrl: raw });
        }
      };
      img.src = raw;
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const selectedCategoryObj = allCats.find((c) => c.id === targetScope);
  const sampleAwardName = selectedCategoryObj?.name || "Faithfulness Champion";

  return (
    <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden">
      {/* Header */}
      <div className="p-4 sm:p-6 border-b border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-2xl bg-indigo-100 text-indigo-700 shrink-0">
            <Award size={20} />
          </div>
          <div>
            <h4 className="font-extrabold text-sm sm:text-base text-slate-900">
              Dynamic Certificate Studio
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Design, reorder, toggle elements, and customize look and wording globally or for any specific award category.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={targetScope}
            onChange={(e) => setTargetScope(e.target.value)}
            className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="DEFAULT">Default Template (All Categories)</option>
            {allCats.map((cat) => {
              const hasCustom = Boolean(settings.certificateDesign?.categoryOverrides?.[cat.id]);
              return (
                <option key={cat.id} value={cat.id}>
                  {hasCustom ? "[Custom] " : ""}
                  {cat.name}
                </option>
              );
            })}
          </select>
          {hasCategoryOverride && (
            <button
              type="button"
              onClick={handleResetCategoryOverride}
              className="px-2.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-bold flex items-center gap-1"
            >
              <RotateCcw size={12} />
              <span>Use Default</span>
            </button>
          )}
          {savedPing && (
            <span className="px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[10px] font-bold inline-flex items-center gap-1">
              <Check size={11} /> Saved
            </span>
          )}
        </div>
      </div>

      {/* Main Split: Controls + Live Interactive Preview */}
      <div className="p-4 sm:p-6 grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left: Design & Element Controls */}
        <div className="xl:col-span-6 space-y-4">
          {/* 1. Theme Presets */}
          <div className="space-y-2">
            <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
              Border Theme Preset
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {CERTIFICATE_THEME_PRESETS.map((preset) => {
                const isAct = activeTemplate.borderTheme === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      commitPatch({
                        borderTheme: preset.id,
                        primaryColor: preset.primaryColor,
                        accentColor: preset.accentColor,
                        ribbonText: preset.ribbonDefault,
                      })
                    }
                    className={`p-2.5 rounded-xl border text-left transition-all flex items-center gap-2 ${
                      isAct
                        ? "bg-slate-900 text-white border-slate-900 shadow-xs"
                        : "bg-slate-50 text-slate-700 border-slate-200 hover:border-indigo-300"
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/40"
                      style={{
                        background: `linear-gradient(135deg, ${preset.primaryColor}, ${preset.accentColor})`,
                      }}
                    />
                    <span className="text-xs font-bold truncate">{preset.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Orientation, Paper Tone, and Colors */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Orientation</label>
              <select
                value={activeTemplate.orientation}
                onChange={(e) =>
                  commitPatch({ orientation: e.target.value as "landscape" | "portrait" })
                }
                className="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800"
              >
                <option value="landscape">Landscape</option>
                <option value="portrait">Portrait</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Paper Tone</label>
              <select
                value={activeTemplate.backgroundTone}
                onChange={(e) =>
                  commitPatch({
                    backgroundTone: e.target.value as "WARM_IVORY" | "PURE_WHITE" | "SOFT_SLATE",
                  })
                }
                className="w-full px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800"
              >
                <option value="WARM_IVORY">Warm Ivory</option>
                <option value="PURE_WHITE">Pure White</option>
                <option value="SOFT_SLATE">Soft Slate</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Primary</label>
              <input
                type="color"
                value={activeTemplate.primaryColor}
                onChange={(e) => commitPatch({ primaryColor: e.target.value })}
                className="w-full h-9 rounded-xl border border-slate-200 bg-white p-1 cursor-pointer"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Accent</label>
              <input
                type="color"
                value={activeTemplate.accentColor}
                onChange={(e) => commitPatch({ accentColor: e.target.value })}
                className="w-full h-9 rounded-xl border border-slate-200 bg-white p-1 cursor-pointer"
              />
            </div>
          </div>

          {/* 3. Logo Selection and Size */}
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                Certificate Logo and Size ({activeTemplate.logoMaxHeightPx}px)
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => commitPatch({ logoUrl: "/love-economy-logo.png" })}
                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-700 hover:border-indigo-300"
                >
                  Love Economy
                </button>
                {settings.customAppLogoUrl && (
                  <button
                    type="button"
                    onClick={() => commitPatch({ logoUrl: settings.customAppLogoUrl! })}
                    className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-700 hover:border-indigo-300"
                  >
                    App Logo
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => commitPatch({ logoUrl: "/icon-192.svg?v=2" })}
                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-700 hover:border-indigo-300"
                >
                  CMD Emblem
                </button>
                <button
                  type="button"
                  onClick={() => logoUploadRef.current?.click()}
                  className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 inline-flex items-center gap-1"
                >
                  <Upload size={11} /> Upload
                </button>
                <input
                  ref={logoUploadRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadLogo}
                  className="hidden"
                />
              </div>
            </div>
            <input
              type="range"
              min={40}
              max={110}
              value={activeTemplate.logoMaxHeightPx}
              onChange={(e) => commitPatch({ logoMaxHeightPx: Number(e.target.value) })}
              className="w-full accent-indigo-600"
            />
          </div>

          {/* 4. Customizable Wording */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 min-w-0">
            <div className="min-w-0">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Top Ribbon Text</label>
              <SmoothTextInput
                value={activeTemplate.ribbonText}
                onChange={(val) => commitPatch({ ribbonText: val })}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Main Heading</label>
              <SmoothTextInput
                value={activeTemplate.headingText}
                onChange={(val) => commitPatch({ headingText: val })}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Presented-To Subtitle</label>
              <SmoothTextInput
                value={activeTemplate.presentedSubtitle}
                onChange={(val) => commitPatch({ presentedSubtitle: val })}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Branch Header Override (blank = Branch Name)
              </label>
              <SmoothTextInput
                value={activeTemplate.branchHeaderOverride || ""}
                onChange={(val) => commitPatch({ branchHeaderOverride: val })}
                placeholder={sampleBranchName}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800"
              />
            </div>
            <div className="sm:col-span-2 min-w-0">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Category Description Override (blank = Selected Category Meaning)
              </label>
              <SmoothTextInput
                value={activeTemplate.categoryDescriptionOverride || ""}
                onChange={(val) => commitPatch({ categoryDescriptionOverride: val })}
                placeholder={
                  selectedCategoryObj?.description ||
                  "Highest overall vacation-adjusted Sunday attendance rate across the year."
                }
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800"
              />
            </div>
            <div className="sm:col-span-2 min-w-0">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Optional Scripture Verse
              </label>
              <SmoothTextInput
                value={activeTemplate.scriptureVerse}
                onChange={(val) => commitPatch({ scriptureVerse: val })}
                placeholder="Proverbs 22:6: Train up a child in the way he should go."
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800"
              />
            </div>
          </div>

          {/* 5. Reorderable & Toggleable Certificate Elements */}
          <div className="space-y-2">
            <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
              Arrange and Toggle Elements (Top to Bottom)
            </label>
            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
              {activeTemplate.elementOrder.map((elKey, idx) => {
                const def = ALL_CERTIFICATE_ELEMENTS.find((x) => x.key === elKey);
                if (!def) return null;
                const isVis = activeTemplate.visibleElements[elKey] !== false;
                return (
                  <div
                    key={elKey}
                    className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 transition-all ${
                      isVis
                        ? "bg-white border-slate-200"
                        : "bg-slate-50/70 border-slate-200/60 opacity-60"
                    }`}
                  >
                    <label className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0">
                      <input
                        type="checkbox"
                        checked={isVis}
                        onChange={(e) =>
                          commitPatch({
                            visibleElements: {
                              ...activeTemplate.visibleElements,
                              [elKey]: e.target.checked,
                            },
                          })
                        }
                        className="rounded text-indigo-600 focus:ring-indigo-500"
                      />
                      <span className="text-xs font-bold text-slate-800 truncate">
                        {def.label}
                      </span>
                    </label>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveElement(elKey, -1)}
                        className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                        title="Move up"
                      >
                        <ArrowUp size={13} />
                      </button>
                      <button
                        type="button"
                        disabled={idx === activeTemplate.elementOrder.length - 1}
                        onClick={() => moveElement(elKey, 1)}
                        className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                        title="Move down"
                      >
                        <ArrowDown size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Live Real-Time Certificate Preview */}
        <div className="xl:col-span-6 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 inline-flex items-center gap-1.5">
              <Eye size={13} className="text-indigo-600" />
              Live Certificate Preview ({targetScope === "DEFAULT" ? "Default" : sampleAwardName})
            </span>
            <span className="text-[10px] font-bold text-slate-400 uppercase">
              {activeTemplate.orientation}
            </span>
          </div>

          <div
            className={`rounded-2xl p-3 sm:p-4 flex items-center justify-center border border-slate-200/80 bg-slate-100/70 ${
              activeTemplate.orientation === "portrait" ? "min-h-[520px]" : "min-h-[380px]"
            }`}
          >
            <div
              className={`relative w-full rounded-2xl p-3 overflow-hidden transition-all ${
                activeTemplate.orientation === "portrait" ? "max-w-[360px]" : "max-w-[540px]"
              }`}
              style={{
                background:
                  activeTemplate.backgroundTone === "PURE_WHITE"
                    ? "#ffffff"
                    : activeTemplate.backgroundTone === "SOFT_SLATE"
                      ? "#f8fafc"
                      : "linear-gradient(135deg, #fffdf7 0%, #ffffff 50%, #fef9f2 100%)",
                border:
                  activeTemplate.borderTheme === "APPLE_MINIMAL"
                    ? "1.5px solid rgba(15,23,42,0.16)"
                    : activeTemplate.borderTheme === "CLASSIC_INDIGO"
                      ? `5px double ${activeTemplate.primaryColor}`
                      : `4px solid ${activeTemplate.primaryColor}`,
                boxShadow:
                  activeTemplate.borderTheme !== "APPLE_MINIMAL" &&
                  activeTemplate.borderTheme !== "CLASSIC_INDIGO"
                    ? `inset 0 0 0 3px #ffffff, inset 0 0 0 5px ${activeTemplate.accentColor}`
                    : "0 14px 32px -14px rgba(15,23,42,0.18)",
              }}
            >
              <div
                className="rounded-xl px-4 py-5 text-center flex flex-col items-center justify-center gap-1.5"
                style={
                  activeTemplate.borderTheme !== "APPLE_MINIMAL" &&
                  activeTemplate.borderTheme !== "CLASSIC_INDIGO"
                    ? { border: `1px dashed ${activeTemplate.accentColor}66` }
                    : undefined
                }
              >
                {activeTemplate.elementOrder.map((key) => {
                  if (!activeTemplate.visibleElements[key]) return null;
                  switch (key) {
                    case "FESTIVE_RIBBON":
                      return (
                        <div
                          key={key}
                          className="px-3 py-0.5 rounded-full text-[8px] font-extrabold uppercase tracking-widest text-amber-100 border border-amber-400"
                          style={{
                            background: `linear-gradient(90deg, ${activeTemplate.accentColor}, ${activeTemplate.primaryColor})`,
                          }}
                        >
                          {activeTemplate.ribbonText}
                        </div>
                      );
                    case "LOGO":
                      return (
                        <img
                          key={key}
                          src={activeTemplate.logoUrl || "/love-economy-logo.png"}
                          alt="Logo Preview"
                          className="object-contain mx-auto my-1"
                          style={{
                            maxHeight: `${Math.round((activeTemplate.logoMaxHeightPx || 70) * 0.55)}px`,
                            maxWidth: "150px",
                          }}
                        />
                      );
                    case "BRANCH_HEADER":
                      return (
                        <div
                          key={key}
                          className="text-[9px] font-extrabold uppercase tracking-widest"
                          style={{ color: activeTemplate.primaryColor }}
                        >
                          {(activeTemplate.branchHeaderOverride || sampleBranchName).toUpperCase()}
                        </div>
                      );
                    case "CHURCH_UNIT":
                      return (
                        <div key={key} className="text-[8px] font-bold uppercase tracking-wider text-slate-500">
                          {sampleChurchLabel}
                        </div>
                      );
                    case "TITLE":
                      return (
                        <div key={key} className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">
                          {activeTemplate.headingText}
                        </div>
                      );
                    case "PRESENTED_SUBTITLE":
                      return (
                        <div key={key} className="text-[10px] text-slate-500">
                          {activeTemplate.presentedSubtitle}
                        </div>
                      );
                    case "RECIPIENT_NAME":
                      return (
                        <div
                          key={key}
                          className="text-xl sm:text-2xl font-extrabold px-4 pb-1 border-b"
                          style={{
                            color: activeTemplate.accentColor,
                            borderColor: `${activeTemplate.primaryColor}33`,
                          }}
                        >
                          Ama Serwaa Mensah
                        </div>
                      );
                    case "AWARD_BADGE":
                      return (
                        <div
                          key={key}
                          className="px-3 py-1 rounded-full text-[10px] font-extrabold border mt-0.5"
                          style={{
                            color: activeTemplate.accentColor,
                            borderColor: `${activeTemplate.accentColor}66`,
                            backgroundColor: `${activeTemplate.accentColor}12`,
                          }}
                        >
                          {sampleAwardName}
                        </div>
                      );
                    case "CATEGORY_DESCRIPTION": {
                      const previewDesc =
                        (activeTemplate.categoryDescriptionOverride || "").trim() ||
                        selectedCategoryObj?.description ||
                        "Highest overall vacation-adjusted Sunday attendance rate across the year.";
                      return (
                        <p key={key} className="text-[10px] text-slate-600 max-w-xs leading-relaxed font-medium">
                          {previewDesc}
                        </p>
                      );
                    }
                    case "CITATION":
                      return (
                        <p key={key} className="text-[9px] text-slate-500 max-w-xs leading-relaxed italic">
                          Optional custom note (hidden by default so only category and description appear).
                        </p>
                      );
                    case "SCRIPTURE_VERSE":
                      return activeTemplate.scriptureVerse?.trim() ? (
                        <p key={key} className="text-[9px] italic text-slate-500 max-w-xs">
                          "{activeTemplate.scriptureVerse}"
                        </p>
                      ) : null;
                    case "SIGNATURES":
                      return (
                        <div
                          key={key}
                          className="w-full flex items-end justify-between gap-2 pt-3 mt-1 text-[8px] text-slate-500"
                        >
                          {activeTemplate.showLeadershipSignature && (
                            <div className="flex-1 text-center">
                              <div className="font-bold text-slate-800 text-[9px]">{sampleLeaderName}</div>
                              <div
                                className="w-24 mx-auto border-t my-0.5"
                                style={{ borderColor: activeTemplate.accentColor }}
                              />
                              <div>Ministry Leadership</div>
                            </div>
                          )}
                          {activeTemplate.showDateStamp && (
                            <div
                              className="font-extrabold text-[9px] whitespace-nowrap"
                              style={{ color: activeTemplate.primaryColor }}
                            >
                              {activeTemplate.dateStampText || `${new Date().getFullYear()} Christmas Awards`}
                            </div>
                          )}
                          {activeTemplate.showShepherdSignature && (
                            <div className="flex-1 text-center">
                              <div className="font-bold text-slate-800 text-[9px]">Shepherd Name</div>
                              <div
                                className="w-24 mx-auto border-t my-0.5"
                                style={{ borderColor: activeTemplate.accentColor }}
                              />
                              <div>Assigned Shepherd</div>
                            </div>
                          )}
                        </div>
                      );
                    default:
                      return null;
                  }
                })}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 text-[11px] font-semibold text-slate-600 bg-slate-50 p-3 rounded-2xl border border-slate-200/80">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={activeTemplate.showLeadershipSignature}
                onChange={(e) => commitPatch({ showLeadershipSignature: e.target.checked })}
                className="rounded text-indigo-600"
              />
              <span>Leadership Signature</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={activeTemplate.showDateStamp}
                onChange={(e) => commitPatch({ showDateStamp: e.target.checked })}
                className="rounded text-indigo-600"
              />
              <span>Year/Date Stamp</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={activeTemplate.showShepherdSignature}
                onChange={(e) => commitPatch({ showShepherdSignature: e.target.checked })}
                className="rounded text-indigo-600"
              />
              <span>Assigned Shepherd Signature</span>
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};
