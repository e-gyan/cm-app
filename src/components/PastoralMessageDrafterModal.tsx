import React, { useState, useEffect } from "react";
import { Member } from "../types";
import { ModalPortal } from "./ModalPortal";
import {
  PastoralScenario,
  PastoralTone,
  getLocalPastoralTemplate,
  hydratePastoralTemplate,
  requestZeroPiiAiPastoralTemplate,
  buildWhatsAppShareUrl,
} from "../services/retentionRadarService";
import {
  X,
  Copy,
  Check,
  MessageSquare,
  Send,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

interface PastoralMessageDrafterModalProps {
  isOpen: boolean;
  onClose: () => void;
  member: Member | null;
  shepherdName: string;
  initialScenario?: PastoralScenario;
  missedCount?: number;
  siblingNames?: string[];
}

const SCENARIO_OPTIONS: Array<{ id: PastoralScenario; label: string }> = [
  { id: "MISSED_STREAK", label: "Missed Sundays" },
  { id: "FIRST_TIMER_WELCOME", label: "First Timer Welcome" },
  { id: "POST_VACATION", label: "Post-Vacation Return" },
  { id: "SIBLING_CHECKIN", label: "Family / Siblings" },
  { id: "BIRTHDAY_GREETING", label: "Birthday Greeting" },
];

const TONE_OPTIONS: Array<{ id: PastoralTone; label: string }> = [
  { id: "WARM", label: "Warm" },
  { id: "CONCISE", label: "Concise" },
  { id: "PRAYERFUL", label: "Prayerful" },
];

export const PastoralMessageDrafterModal: React.FC<PastoralMessageDrafterModalProps> = ({
  isOpen,
  onClose,
  member,
  shepherdName,
  initialScenario = "MISSED_STREAK",
  missedCount = 2,
  siblingNames = [],
}) => {
  const [scenario, setScenario] = useState<PastoralScenario>(initialScenario);
  const [tone, setTone] = useState<PastoralTone>("WARM");
  const [draftText, setDraftText] = useState<string>("");
  const [isRefiningAi, setIsRefiningAi] = useState<boolean>(false);
  const [draftSource, setDraftSource] = useState<"local" | "ai">("local");
  const [copied, setCopied] = useState<boolean>(false);

  const churchLabel = member?.assignedChurch
    ? `${member.assignedChurch} Church`
    : "Children's Ministry";

  useEffect(() => {
    if (!isOpen || !member) return;
    setScenario(initialScenario);
    setTone("WARM");
    setDraftSource("local");
    const tpl = getLocalPastoralTemplate(initialScenario, "WARM", missedCount);
    setDraftText(
      hydratePastoralTemplate(tpl, {
        childName: member.name,
        siblingNames: initialScenario === "SIBLING_CHECKIN" ? siblingNames : [],
        churchLabel,
        shepherdName,
      }),
    );
  }, [isOpen, member, initialScenario, missedCount, siblingNames, churchLabel, shepherdName]);

  if (!isOpen || !member) return null;

  const applyLocalTemplate = (nextScenario: PastoralScenario, nextTone: PastoralTone) => {
    setScenario(nextScenario);
    setTone(nextTone);
    setDraftSource("local");
    const tpl = getLocalPastoralTemplate(nextScenario, nextTone, missedCount);
    setDraftText(
      hydratePastoralTemplate(tpl, {
        childName: member.name,
        siblingNames: nextScenario === "SIBLING_CHECKIN" ? siblingNames : [],
        churchLabel,
        shepherdName,
      }),
    );
  };

  const handleRefineWithAi = async () => {
    setIsRefiningAi(true);
    try {
      const res = await requestZeroPiiAiPastoralTemplate({
        scenario,
        tone,
        churchCode: member.assignedChurch || "CM",
        missedCount,
        isSiblingGroup: scenario === "SIBLING_CHECKIN" && siblingNames.length > 0,
      });
      setDraftSource(res.source);
      setDraftText(
        hydratePastoralTemplate(res.template, {
          childName: member.name,
          siblingNames: scenario === "SIBLING_CHECKIN" ? siblingNames : [],
          churchLabel,
          shepherdName,
        }),
      );
    } finally {
      setIsRefiningAi(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(draftText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const contactPhone = member.parentPhone || member.phone;
  const whatsappUrl = buildWhatsAppShareUrl(contactPhone, draftText);

  return (
    <ModalPortal onClose={onClose} zIndexClass="z-[10020]">
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-100 w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/80 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-xl bg-indigo-100 text-indigo-700 shrink-0">
              <MessageSquare size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="font-extrabold text-sm sm:text-base text-slate-900 truncate">
                Pastoral Message Drafter
              </h3>
              <p className="text-xs text-slate-500 truncate">
                {member.name} · {churchLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors shrink-0"
            aria-label="Close drafter"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Scenario selector */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Message Scenario
            </label>
            <div className="flex flex-wrap gap-1.5">
              {SCENARIO_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => applyLocalTemplate(opt.id, tone)}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                    scenario === opt.id
                      ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                      : "bg-slate-50 text-slate-600 border-slate-200 hover:border-indigo-300"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Tone selector + AI Refine */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Tone
              </label>
              <div className="inline-flex bg-slate-100 p-1 rounded-xl gap-1">
                {TONE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => applyLocalTemplate(scenario, opt.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      tone === opt.id
                        ? "bg-white text-indigo-700 shadow-xs"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={handleRefineWithAi}
              disabled={isRefiningAi}
              className="px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold transition-all flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              <RefreshCw size={13} className={isRefiningAi ? "animate-spin" : ""} />
              <span>{isRefiningAi ? "Generating..." : "AI Variation (Zero-PII)"}</span>
            </button>
          </div>

          {/* Editable Draft Area */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Message Preview
              </label>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                <ShieldCheck size={11} />
                {draftSource === "ai" ? "AI Template · Hydrated Locally" : "Offline Template · Zero-PII"}
              </span>
            </div>
            <textarea
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              rows={5}
              className="w-full p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-sm text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white transition-all resize-none"
            />
            <p className="text-[11px] text-slate-400 mt-1.5">
              Child names and parent phone numbers never leave your device.
            </p>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 ${
              copied
                ? "bg-emerald-600 text-white border-emerald-600"
                : "bg-white hover:bg-slate-100 text-slate-700 border-slate-200"
            }`}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            <span>{copied ? "Copied Message" : "Copy Message"}</span>
          </button>

          {whatsappUrl ? (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-all flex items-center justify-center gap-1.5 shadow-sm"
            >
              <Send size={14} />
              <span>Send via WhatsApp</span>
            </a>
          ) : (
            <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-3 py-2 rounded-xl text-center">
              No parent phone on file — copy message to send manually
            </span>
          )}
        </div>
      </div>
    </ModalPortal>
  );
};
