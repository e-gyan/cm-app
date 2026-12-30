import React, { useState, useMemo } from "react";
import { AppData, Member } from "../types";
import {
  getEffectiveHumanIntelligenceConfig,
  computeSundayMorningBrief,
  computeShepherdWellbeingInsights,
  computeWholeChildJourney,
  buildParentWeeklySnapshotText,
  buildTransitionHandoffSummary,
  computeYoyDiscipleshipFunnel,
  answerAskCmdQuery,
  AskCmdAnswer,
} from "../services/humanIntelligenceService";
import { updateMember } from "../services/storageService";
import { resolveUserCapabilities } from "../services/coherenceEngine";
import { formatMemberDisplayName, getBranchDisplayName } from "../lib/teacherDivision";
import { ModalPortal } from "./ModalPortal";
import {
  Heart,
  Search,
  Copy,
  Check,
  Calendar,
  Users,
  Award,
  Clock,
  ShieldCheck,
  X,
  TrendingUp,
  Send,
  AlertCircle,
} from "lucide-react";

interface HumanIntelligenceDashboardSectionProps {
  data: AppData;
  activeChurch: string;
  activeBranchId?: string;
  currentUser: Member;
}

export const HumanIntelligenceDashboardSection: React.FC<
  HumanIntelligenceDashboardSectionProps
> = ({ data, activeChurch, activeBranchId = "ALL", currentUser }) => {
  const hiCfg = useMemo(
    () => getEffectiveHumanIntelligenceConfig(data.settings),
    [data.settings],
  );

  const [copiedSnapshot, setCopiedSnapshot] = useState(false);
  const [askQuery, setAskQuery] = useState("");
  const [askAnswer, setAskAnswer] = useState<AskCmdAnswer | null>(null);
  const [showYoyPanel, setShowYoyPanel] = useState(false);

  const capabilities = useMemo(
    () => resolveUserCapabilities(currentUser, data.settings),
    [currentUser, data.settings],
  );

  const sundayBrief = useMemo(
    () =>
      capabilities.canViewHumanIntelligence && hiCfg.pastoralCare.enableSundayBrief
        ? computeSundayMorningBrief({
            data,
            activeChurch,
            activeBranchId,
            currentUser,
          })
        : null,
    [capabilities.canViewHumanIntelligence, hiCfg.pastoralCare.enableSundayBrief, data, activeChurch, activeBranchId, currentUser],
  );

  const shepherdCareAlerts = useMemo(
    () =>
      capabilities.canViewShepherdBurnoutGuard && hiCfg.pastoralCare.enableBurnoutGuard
        ? computeShepherdWellbeingInsights({
            data,
            activeChurch,
            activeBranchId,
          })
        : [],
    [capabilities.canViewShepherdBurnoutGuard, hiCfg.pastoralCare.enableBurnoutGuard, data, activeChurch, activeBranchId],
  );

  const yoyFunnel = useMemo(
    () =>
      capabilities.canViewYoyFunnel && hiCfg.leadershipForesight.enableYoyFunnel
        ? computeYoyDiscipleshipFunnel({
            data,
            activeChurch,
            activeBranchId,
            baseYear: hiCfg.leadershipForesight.compareBaseYear,
            targetYear: hiCfg.leadershipForesight.compareTargetYear,
          })
        : null,
    [
      capabilities.canViewYoyFunnel,
      hiCfg.leadershipForesight.enableYoyFunnel,
      hiCfg.leadershipForesight.compareBaseYear,
      hiCfg.leadershipForesight.compareTargetYear,
      data,
      activeChurch,
      activeBranchId,
    ],
  );

  const handleCopyParentSnapshot = async () => {
    const branchName =
      getBranchDisplayName(
        activeBranchId && activeBranchId !== "ALL" && !activeBranchId.startsWith("ZONE:")
          ? activeBranchId
          : currentUser.branchId,
        data.settings?.organization,
      ) || "Love Economy Church";
    const text = buildParentWeeklySnapshotText({
      settings: data.settings,
      churchLabel:
        activeChurch === "CM" || activeChurch === "All"
          ? "Children's Ministry"
          : `${activeChurch} Church`,
      branchName,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSnapshot(true);
      setTimeout(() => setCopiedSnapshot(false), 2400);
    } catch {}
  };

  const handleAskSubmit = (customQ?: string) => {
    const q = (customQ ?? askQuery).trim();
    if (!q) return;
    if (customQ) setAskQuery(customQ);
    setAskAnswer(
      answerAskCmdQuery({
        query: q,
        data,
        activeChurch,
        activeBranchId,
      }),
    );
  };

  const canShowAskCmd = capabilities.canUseAskCmd && hiCfg.leadershipForesight.enableAskCmd;
  const hasAnySection =
    capabilities.canViewHumanIntelligence &&
    (Boolean(sundayBrief) ||
      shepherdCareAlerts.length > 0 ||
      canShowAskCmd ||
      Boolean(yoyFunnel));

  if (!hasAnySection) return null;

  return (
    <div className="space-y-4">
      {/* 1. SUNDAY MORNING SHEPHERD BRIEF + PARENT SNAPSHOT */}
      {sundayBrief && (
        <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-2xl bg-indigo-50 text-indigo-600 border border-indigo-100 shrink-0">
                <Heart size={18} />
              </div>
              <div>
                <h3 className="font-extrabold text-sm sm:text-base text-slate-900">
                  {hiCfg.pastoralCare.briefGreetingTitle}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  A calm pre-service glance at the children and families to welcome warmly today.
                </p>
              </div>
            </div>

            {capabilities.canShareParentSnapshot && hiCfg.familyAndTransitions.enableParentSnapshot && (
              <button
                type="button"
                onClick={handleCopyParentSnapshot}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 self-start sm:self-center shrink-0 ${
                  copiedSnapshot
                    ? "bg-emerald-600 text-white border-emerald-600"
                    : "bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200"
                }`}
              >
                {copiedSnapshot ? <Check size={13} /> : <Send size={13} />}
                <span>{copiedSnapshot ? "Parent Snapshot Copied" : "Share Weekly Parent Snapshot"}</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-2xl bg-pink-50/70 border border-pink-100 space-y-1">
              <div className="text-[11px] font-bold text-pink-700">Birthdays This Week</div>
              <div className="text-xl font-extrabold text-pink-950">
                {sundayBrief.birthdaysThisWeek.length}
              </div>
              <div className="text-[11px] text-pink-800/80 truncate">
                {sundayBrief.birthdaysThisWeek.length > 0
                  ? sundayBrief.birthdaysThisWeek.slice(0, 2).map((m) => m.name.split(" ")[0]).join(", ")
                  : "None this week"}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-100 space-y-1">
              <div className="text-[11px] font-bold text-emerald-700">Returning from Break</div>
              <div className="text-xl font-extrabold text-emerald-950">
                {sundayBrief.returningFromVacation.length}
              </div>
              <div className="text-[11px] text-emerald-800/80 truncate">
                {sundayBrief.returningFromVacation.length > 0
                  ? sundayBrief.returningFromVacation.slice(0, 2).map((x) => x.member.name.split(" ")[0]).join(", ")
                  : "No recent returns"}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-100 space-y-1">
              <div className="text-[11px] font-bold text-indigo-700">Recent First Timers</div>
              <div className="text-xl font-extrabold text-indigo-950">
                {sundayBrief.expectedFirstTimers.length}
              </div>
              <div className="text-[11px] text-indigo-800/80 truncate">
                {sundayBrief.expectedFirstTimers.length > 0
                  ? sundayBrief.expectedFirstTimers.slice(0, 2).map((m) => m.name.split(" ")[0]).join(", ")
                  : "Watch for new visitors"}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-100 space-y-1">
              <div className="text-[11px] font-bold text-amber-700">Warm Check-Ins</div>
              <div className="text-xl font-extrabold text-amber-950">
                {sundayBrief.missedCheckIns.length}
              </div>
              <div className="text-[11px] text-amber-800/80 truncate">
                {sundayBrief.missedCheckIns.length > 0
                  ? sundayBrief.missedCheckIns.slice(0, 2).map((x) => x.member.name.split(" ")[0]).join(", ")
                  : "Attendance steady"}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. ASK CMD NATURAL-LANGUAGE LEADERSHIP COPILOT + YOY FUNNEL */}
      {(canShowAskCmd || yoyFunnel) && (
        <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div>
              <h3 className="font-extrabold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                <Search size={17} className="text-indigo-600" />
                Ask CMD and Multi-Year Foresight
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Instant, private answers computed locally from your scoped church records.
              </p>
            </div>
            {yoyFunnel && (
              <button
                type="button"
                onClick={() => setShowYoyPanel(!showYoyPanel)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all inline-flex items-center gap-1.5 self-start sm:self-center ${
                  showYoyPanel
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:border-indigo-300"
                }`}
              >
                <TrendingUp size={13} />
                <span>
                  {yoyFunnel.base.year} vs {yoyFunnel.target.year} Funnel
                </span>
              </button>
            )}
          </div>

          {canShowAskCmd && (
            <div className="space-y-2.5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAskSubmit();
                }}
                className="flex gap-2"
              >
                <div className="relative flex-1">
                  <Search
                    size={15}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    type="text"
                    value={askQuery}
                    onChange={(e) => setAskQuery(e.target.value)}
                    placeholder="Ask anything: e.g. Who is due to transition? Which shepherds need support?"
                    className="w-full pl-10 pr-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs sm:text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors shrink-0"
                >
                  Ask
                </button>
              </form>

              <div className="flex flex-wrap gap-1.5">
                {[
                  "Which children need follow-up this week?",
                  "Who is due to transition this year?",
                  "Which shepherds need support?",
                  "Compare this year vs last year",
                ].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => handleAskSubmit(prompt)}
                    className="px-2.5 py-1 rounded-full bg-slate-50 hover:bg-indigo-50 text-slate-600 hover:text-indigo-700 border border-slate-200 hover:border-indigo-200 text-[11px] font-semibold transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>

              {askAnswer && (
                <div className="p-4 rounded-2xl bg-indigo-50/50 border border-indigo-200/70 space-y-2 animate-in fade-in">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-extrabold text-xs sm:text-sm text-indigo-950">
                      {askAnswer.headline}
                    </div>
                    <button
                      type="button"
                      onClick={() => setAskAnswer(null)}
                      className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
                    >
                      <X size={14} />
                    </button>
                  </div>
                  <ul className="space-y-1 text-xs text-slate-700">
                    {askAnswer.details.map((line, i) => (
                      <li key={i} className="leading-relaxed">
                        • {line}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {showYoyPanel && yoyFunnel && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 animate-in fade-in">
              {[
                {
                  label: "Total Check-Ins",
                  base: yoyFunnel.base.totalCheckIns,
                  target: yoyFunnel.target.totalCheckIns,
                },
                {
                  label: "Unique Children",
                  base: yoyFunnel.base.uniqueChildren,
                  target: yoyFunnel.target.uniqueChildren,
                },
                {
                  label: "Active Members",
                  base: yoyFunnel.base.activeMembers,
                  target: yoyFunnel.target.activeMembers,
                },
                {
                  label: "Transitions",
                  base: yoyFunnel.base.transitionsRecorded,
                  target: yoyFunnel.target.transitionsRecorded,
                },
              ].map((row) => {
                const diff = row.target - row.base;
                return (
                  <div
                    key={row.label}
                    className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1"
                  >
                    <div className="text-[11px] font-bold text-slate-500">{row.label}</div>
                    <div className="text-lg font-extrabold text-slate-900">{row.target}</div>
                    <div className="text-[10px] font-bold text-slate-500">
                      {yoyFunnel.base.year}: {row.base}{" "}
                      <span className={diff >= 0 ? "text-emerald-600" : "text-rose-600"}>
                        ({diff >= 0 ? `+${diff}` : diff})
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3. SHEPHERD WELL-BEING AND SUPPORTIVE CARE GUARD (Leadership Only) */}
      {shepherdCareAlerts.length > 0 && (
        <div className="bg-white rounded-3xl border border-emerald-200/80 shadow-sm p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-extrabold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                <ShieldCheck size={17} className="text-emerald-600" />
                Shepherd Care and Support Guard ({shepherdCareAlerts.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Caring for the caregivers: shepherds who may appreciate encouragement or a lighter follow-up load.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {shepherdCareAlerts.slice(0, 4).map((al) => (
              <div
                key={al.shepherd.id}
                className="p-3.5 rounded-2xl bg-emerald-50/50 border border-emerald-200/70 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-xs sm:text-sm text-slate-900">
                    {formatMemberDisplayName(al.shepherd)}
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-emerald-700">
                    {al.shepherd.assignedChurch || "CM"}
                  </span>
                </div>
                <div className="text-[11px] font-semibold text-slate-700">
                  {al.supportReasons.join(" · ")}
                </div>
                <div className="text-[11px] text-emerald-800">{al.careSuggestion}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

// =========================================================================
// WHOLE-CHILD SPIRITUAL JOURNEY TIMELINE + TRANSITION HANDOFF MODAL
// =========================================================================

interface ChildJourneyTimelineModalProps {
  member: Member | null;
  data: AppData;
  currentUser?: Member | null;
  onClose: () => void;
  onUpdate: () => void;
}

export const ChildJourneyTimelineModal: React.FC<ChildJourneyTimelineModalProps> = ({
  member,
  data,
  currentUser,
  onClose,
  onUpdate,
}) => {
  const [pastoralNote, setPastoralNote] = useState(member?.pastoralCareNote || "");
  const [safetyNote, setSafetyNote] = useState(member?.safetyCareNote || "");
  const [photoConsent, setPhotoConsent] = useState(Boolean(member?.photoConsent));
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedHandoff, setCopiedHandoff] = useState(false);
  const capabilities = useMemo(
    () => (currentUser ? resolveUserCapabilities(currentUser, data.settings) : null),
    [currentUser, data.settings],
  );
  const canEditCareNotes = capabilities ? capabilities.canEditJourneyNotes : true;

  React.useEffect(() => {
    if (member) {
      setPastoralNote(member.pastoralCareNote || "");
      setSafetyNote(member.safetyCareNote || "");
      setPhotoConsent(Boolean(member.photoConsent));
    }
  }, [member]);

  if (!member) return null;

  const journey = computeWholeChildJourney(member, data);

  const handleSaveCareContext = () => {
    if (!canEditCareNotes) return;
    updateMember(member.id, {
      pastoralCareNote: pastoralNote.trim(),
      safetyCareNote: safetyNote.trim(),
      photoConsent,
    }).catch(console.error);
    onUpdate();
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  const handleCopyTransitionHandoff = async () => {
    const text = buildTransitionHandoffSummary(member, data);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedHandoff(true);
      setTimeout(() => setCopiedHandoff(false), 2400);
    } catch {}
  };

  return (
    <ModalPortal onClose={onClose} zIndexClass="z-[10030]">
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-100 w-full max-w-xl max-h-[90dvh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/80 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="font-extrabold text-base text-slate-900 truncate">
              Spiritual Journey: {member.name}
            </h3>
            <p className="text-xs text-slate-500 truncate">
              {member.assignedChurch || "CM"} Church · Shepherd: {journey.assignedShepherdName} ·{" "}
              {journey.yearlySummary.attendedSessions}/{journey.yearlySummary.effectiveTotalSessions} Sundays ({journey.yearlySummary.attendanceRate}%)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {/* Private Pastoral & Safety Notes */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                Humane Pastoral Context and Safeguarding (Internal Only)
              </span>
              <button
                type="button"
                onClick={handleCopyTransitionHandoff}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all inline-flex items-center gap-1 ${
                  copiedHandoff
                    ? "bg-emerald-600 text-white border-emerald-600"
                    : "bg-white hover:bg-indigo-50 text-indigo-700 border-indigo-200"
                }`}
              >
                {copiedHandoff ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedHandoff ? "Handoff Copied" : "Transition Handoff"}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Strengths and Pastoral Note
                </label>
                <input
                  type="text"
                  value={pastoralNote}
                  onChange={(e) => setPastoralNote(e.target.value)}
                  placeholder="e.g. Loves singing, warm with new kids"
                  className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Allergy / Care Note
                </label>
                <input
                  type="text"
                  value={safetyNote}
                  onChange={(e) => setSafetyNote(e.target.value)}
                  placeholder="e.g. Peanut allergy, quiet encouragement"
                  className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-800"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={photoConsent}
                  disabled={!canEditCareNotes}
                  onChange={(e) => {
                    const nextVal = e.target.checked;
                    setPhotoConsent(nextVal);
                    if (canEditCareNotes) {
                      updateMember(member.id, {
                        pastoralCareNote: pastoralNote.trim(),
                        safetyCareNote: safetyNote.trim(),
                        photoConsent: nextVal,
                      }).catch(console.error);
                      onUpdate();
                      setSavedNotice(true);
                      setTimeout(() => setSavedNotice(false), 1600);
                    }
                  }}
                  className="rounded text-emerald-600"
                />
                <span>Parent photo and media consent granted</span>
              </label>
              {canEditCareNotes && (
                <button
                  type="button"
                  onClick={handleSaveCareContext}
                  className={`px-3.5 py-1.5 rounded-xl text-white text-xs font-bold transition-colors ${
                    savedNotice
                      ? "bg-emerald-600"
                      : "bg-indigo-600 hover:bg-indigo-700"
                  }`}
                >
                  {savedNotice ? "Saved Instantly" : "Save Care Note"}
                </button>
              )}
            </div>
          </div>

          {/* Chronological Milestones */}
          <div className="space-y-2.5">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
              Chronological Milestones ({journey.milestones.length})
            </div>
            {journey.milestones.length === 0 ? (
              <div className="p-6 rounded-2xl border border-dashed border-slate-200 text-center text-xs text-slate-400">
                Milestones will appear automatically as attendance, visits, prayers, promotions, and awards are recorded.
              </div>
            ) : (
              <div className="space-y-2">
                {journey.milestones.map((ms) => {
                  const badgeColor =
                    ms.category === "AWARD"
                      ? "bg-amber-50 text-amber-800 border-amber-200"
                      : ms.category === "PROMOTION"
                        ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                        : ms.category === "OUTREACH" || ms.category === "PRAYER"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-slate-100 text-slate-700 border-slate-200";
                  return (
                    <div
                      key={ms.id}
                      className="p-3 rounded-2xl bg-white border border-slate-200/80 flex items-start gap-3"
                    >
                      <div className="p-2 rounded-xl bg-slate-50 text-indigo-600 shrink-0 mt-0.5">
                        {ms.category === "AWARD" ? (
                          <Award size={14} />
                        ) : ms.category === "OUTREACH" || ms.category === "PRAYER" ? (
                          <Heart size={14} />
                        ) : ms.category === "VACATION" ? (
                          <Calendar size={14} />
                        ) : ms.category === "PROMOTION" ? (
                          <Users size={14} />
                        ) : (
                          <Clock size={14} />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-bold text-xs text-slate-900">{ms.title}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${badgeColor}`}>
                            {ms.date}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                          {ms.detail}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};
