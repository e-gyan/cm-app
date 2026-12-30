import React, { useState, useMemo, useEffect } from "react";
import { AppData, type Church, Member, MemberType, MemberStatus, isFnfMember, isVisitorMember, isFnfCombined } from "../types";
import { calculateChurchDivisions, matchesScope, getScopeDisplayLabel, formatMemberDisplayName } from "../lib/teacherDivision";
import { isSundayAttendance } from "../lib/dateUtils";
import { ModalPortal } from "./ModalPortal";
import { SmoothHorizontalMenu } from "./SmoothHorizontalMenu";
import { computeEnsembleForecast, AttendancePoint } from "../lib/forecastModel";
import {
  getPythonComputeStatus,
  requestPythonForecast,
  downloadPythonExcelWorkbook,
  PythonForecastResult,
  PythonServiceStatus,
} from "../services/pythonBridgeClient";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
} from "recharts";
import {
  Calendar,
  ChevronDown,
  TrendingUp,
  TrendingDown,
  Users,
  Target,
  Activity,
  MessageCircle,
  Share2,
  MapPin,
  Heart,
  HeartHandshake,
  Loader2,
  RefreshCw,
  Wallet,
  X,
  User,
  Cake,
  GraduationCap,
  AlertTriangle,
  CheckCircle2,
  Info,
} from "lucide-react";
import { motion } from "motion/react";
import * as d3 from "d3";

interface AnalyticsHubProps {
  data: AppData;
  activeChurch: Church;
  currentUser: Member;
  activeBranchId?: string;
}

type TimeRange = "2W" | "1M" | "3M" | "YTD" | "1Y";

const calculateAge = (birthDateString?: string) => {
  if (!birthDateString) return null;
  let parts = birthDateString.split("/");
  if (parts.length === 3) {
    const [d, m, y] = parts;
    const bd = new Date(parseInt(y), parseInt(m) - 1, parseInt(d));
    if (isNaN(bd.getTime())) return null;
    const ageDifMs = Date.now() - bd.getTime();
    const ageDate = new Date(ageDifMs);
    return Math.abs(ageDate.getUTCFullYear() - 1970);
  }
  const bd = new Date(birthDateString);
  if (!isNaN(bd.getTime())) {
    const ageDifMs = Date.now() - bd.getTime();
    const ageDate = new Date(ageDifMs);
    return Math.abs(ageDate.getUTCFullYear() - 1970);
  }
  return null;
};

const DemographicsChart = ({
  members,
  effectiveChurch,
}: {
  members: Member[];
  effectiveChurch: string;
}) => {
  const svgRef = React.useRef<SVGSVGElement>(null);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState({ width: 0, height: 240 });

  useEffect(() => {
    const observeTarget = containerRef.current;
    if (!observeTarget) return;
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        setDimensions({
          width: entry.contentRect.width,
          height: entry.contentRect.height > 0 ? entry.contentRect.height : 240,
        });
      }
    });
    resizeObserver.observe(observeTarget);
    return () => resizeObserver.disconnect();
  }, []);

  const demographicsData = useMemo(() => {
    const filtered = members.filter((m) =>
      m.status !== MemberStatus.ARCHIVED &&
      (effectiveChurch === "All" ? true : m.assignedChurch === effectiveChurch)
    );

    let ageGroups: { group: string; min: number; max: number; count: number; desc: string }[] = [];

    switch (effectiveChurch) {
      case "I":
      case "N":
        ageGroups = [
          { group: "0 yrs", min: 0, max: 0, count: 0, desc: "Infants (Under 1)" },
          { group: "1 yr", min: 1, max: 1, count: 0, desc: "Early Toddlers" },
          { group: "2 yrs", min: 2, max: 2, count: 0, desc: "Approaching Kinder" },
          { group: "Outliers", min: -1, max: -1, count: 0, desc: "Promotion overdue (3+)" },
          { group: "Unknown", min: -1, max: -1, count: 0, desc: "Birth date not provided" },
        ];
        break;
      case "K":
        ageGroups = [
          { group: "3 yrs", min: 3, max: 3, count: 0, desc: "Junior Kinder" },
          { group: "4 yrs", min: 4, max: 4, count: 0, desc: "Mid Kinder" },
          { group: "5 yrs", min: 5, max: 5, count: 0, desc: "Approaching Lower Junior" },
          { group: "Outliers", min: -1, max: -1, count: 0, desc: "Outside core age bracket" },
          { group: "Unknown", min: -1, max: -1, count: 0, desc: "Birth date not provided" },
        ];
        break;
      case "LJ":
        ageGroups = [
          { group: "6 yrs", min: 6, max: 6, count: 0, desc: "Lower Junior (6 yrs)" },
          { group: "7 yrs", min: 7, max: 7, count: 0, desc: "Lower Junior (7 yrs)" },
          { group: "8 yrs", min: 8, max: 8, count: 0, desc: "Approaching Upper Junior" },
          { group: "Outliers", min: -1, max: -1, count: 0, desc: "Outside core age bracket" },
          { group: "Unknown", min: -1, max: -1, count: 0, desc: "Birth date not provided" },
        ];
        break;
      case "UJ":
        ageGroups = [
          { group: "9 yrs", min: 9, max: 9, count: 0, desc: "Upper Junior (9 yrs)" },
          { group: "10 yrs", min: 10, max: 10, count: 0, desc: "Upper Junior (10 yrs)" },
          { group: "11 yrs", min: 11, max: 11, count: 0, desc: "Upper Junior (11 yrs)" },
          { group: "12 yrs", min: 12, max: 12, count: 0, desc: "Approaching Teens" },
          { group: "Outliers", min: -1, max: -1, count: 0, desc: "Outside core age bracket" },
          { group: "Unknown", min: -1, max: -1, count: 0, desc: "Birth date not provided" },
        ];
        break;
      default: // "All" or unknown
        ageGroups = [
          { group: "I (0-2)", min: 0, max: 2, count: 0, desc: "Infants and Toddlers" },
          { group: "K (3-5)", min: 3, max: 5, count: 0, desc: "Kindergarten" },
          { group: "LJ (6-8)", min: 6, max: 8, count: 0, desc: "Lower Junior" },
          { group: "UJ (9-12)", min: 9, max: 12, count: 0, desc: "Upper Junior" },
          { group: "Teens (13+)", min: 13, max: 999, count: 0, desc: "Adolescents / Youth" },
          { group: "Unknown", min: -1, max: -1, count: 0, desc: "Birth date not recorded" },
        ];
        break;
    }

    const knownAges: number[] = [];
    let unknownCount = 0;

    filtered.forEach((m) => {
      const age = calculateAge(m.birthDate);
      if (age === null) {
        unknownCount++;
        const unk = ageGroups.find((g) => g.group === "Unknown");
        if (unk) unk.count++;
      } else {
        knownAges.push(age);
        let placed = false;
        for (let i = 0; i < ageGroups.length; i++) {
          if (ageGroups[i].group !== "Unknown" && !ageGroups[i].group.startsWith("Outliers")) {
            if (age >= ageGroups[i].min && age <= ageGroups[i].max) {
              ageGroups[i].count++;
              placed = true;
              break;
            }
          }
        }
        if (!placed) {
          const outlier = ageGroups.find(
            (g) => g.group.startsWith("Outliers") || g.group.startsWith("Teens")
          );
          if (outlier) {
            outlier.count++;
          }
        }
      }
    });

    const totalCount = filtered.length;
    const avgAge =
      knownAges.length > 0
        ? (knownAges.reduce((s, a) => s + a, 0) / knownAges.length).toFixed(1)
        : null;

    const enrichedGroups = ageGroups.map((g) => ({
      ...g,
      pct: totalCount > 0 ? Math.round((g.count / totalCount) * 100) : 0,
    }));

    const validGroups = enrichedGroups.filter((g) => g.group !== "Unknown");
    const dominant = validGroups.reduce(
      (prev, curr) => (curr.count > prev.count ? curr : prev),
      validGroups[0] || enrichedGroups[0]
    );

    const transitionGroup =
      effectiveChurch === "I" || effectiveChurch === "N"
        ? enrichedGroups.find((g) => g.group === "2 yrs")
        : effectiveChurch === "K"
          ? enrichedGroups.find((g) => g.group === "5 yrs")
          : effectiveChurch === "LJ"
            ? enrichedGroups.find((g) => g.group === "8 yrs")
            : effectiveChurch === "UJ"
              ? enrichedGroups.find((g) => g.group === "12 yrs")
              : enrichedGroups.find((g) => g.group === "UJ (9-12)");

    const outliers = enrichedGroups.find(
      (g) => g.group.includes("Outliers") || g.group.includes("Teens")
    );

    return {
      totalCount,
      avgAge,
      unknownCount,
      enrichedGroups,
      dominant,
      transitionGroup,
      outliers,
    };
  }, [members, effectiveChurch]);

  const AGE_COLORS_BY_CHURCH: Record<string, Record<string, string>> = {
    I: {
      "0 yrs": "#ec4899",
      "1 yr": "#a855f7",
      "2 yrs": "#6366f1",
      "Outliers": "#f97316",
      "Outliers (3+)": "#f97316",
      "Unknown": "#94a3b8",
    },
    N: {
      "0 yrs": "#ec4899",
      "1 yr": "#a855f7",
      "2 yrs": "#6366f1",
      "Outliers": "#f97316",
      "Outliers (3+)": "#f97316",
      "Unknown": "#94a3b8",
    },
    K: {
      "3 yrs": "#3b82f6",
      "4 yrs": "#8b5cf6",
      "5 yrs": "#ec4899",
      "Outliers": "#f97316",
      "Unknown": "#94a3b8",
    },
    LJ: {
      "6 yrs": "#10b981",
      "7 yrs": "#3b82f6",
      "8 yrs": "#8b5cf6",
      "Outliers": "#f97316",
      "Unknown": "#94a3b8",
    },
    UJ: {
      "9 yrs": "#10b981",
      "10 yrs": "#3b82f6",
      "11 yrs": "#6366f1",
      "12 yrs": "#a855f7",
      "Outliers": "#f97316",
      "Unknown": "#94a3b8",
    },
    All: {
      "I (0-2)": "#ec4899",
      "K (3-5)": "#06b6d4",
      "LJ (6-8)": "#10b981",
      "UJ (9-12)": "#6366f1",
      "Teens (13+)": "#f97316",
      "Unknown": "#94a3b8",
    },
  };

  const DEFAULT_AGE_PALETTE = [
    "#6366f1",
    "#06b6d4",
    "#10b981",
    "#f59e0b",
    "#ec4899",
    "#8b5cf6",
    "#3b82f6",
    "#f97316",
    "#94a3b8",
  ];

  const getAgeGroupColor = (group: string, church: string, index: number): string => {
    const churchMap = AGE_COLORS_BY_CHURCH[church] || AGE_COLORS_BY_CHURCH.All;
    if (churchMap && churchMap[group]) return churchMap[group];
    return DEFAULT_AGE_PALETTE[index % DEFAULT_AGE_PALETTE.length];
  };

  useEffect(() => {
    if (!svgRef.current || dimensions.width === 0) return;

    const ageData = demographicsData.enrichedGroups.map((g) => ({
      group: g.group,
      count: g.count,
    }));

    const margin = { top: 28, right: 20, bottom: 40, left: 35 };
    const width = dimensions.width - margin.left - margin.right;
    const height = dimensions.height - margin.top - margin.bottom;

    const selection = d3.select(svgRef.current);
    selection.selectAll("*").remove();

    selection
      .attr("viewBox", `0 0 ${dimensions.width} ${dimensions.height}`)
      .attr("preserveAspectRatio", "xMidYMid meet");

    const svg = selection
      .append("g")
      .attr("transform", `translate(${margin.left},${margin.top})`);

    const x = d3
      .scaleBand()
      .range([0, width])
      .domain(ageData.map((d) => d.group))
      .padding(0.28);

    svg
      .append("g")
      .attr("transform", `translate(0,${height})`)
      .call(d3.axisBottom(x))
      .selectAll("text")
      .attr("fill", "#64748b")
      .style("font-size", "11px")
      .style("font-weight", "600");

    svg.selectAll(".domain, .tick line").attr("stroke", "#e2e8f0");

    const maxCount = Math.max(5, d3.max(ageData, (d) => d.count) || 5);
    // Add headroom above the highest bar for value label and tooltip
    const yMax = Math.ceil(maxCount * 1.15);
    const y = d3.scaleLinear().domain([0, yMax]).range([height, 0]);

    svg
      .append("g")
      .call(d3.axisLeft(y).ticks(5).tickFormat(d3.format("d")))
      .selectAll("text")
      .attr("fill", "#64748b")
      .style("font-size", "11px");

    svg.selectAll(".domain").attr("stroke", "transparent");
    svg
      .selectAll(".tick line")
      .attr("stroke", "#f1f5f9")
      .attr("stroke-dasharray", "3 3");

    // Clean up any stale tooltips inside containerRef
    d3.select(containerRef.current).selectAll(".d3-age-tooltip").remove();

    // Create stylish floating tooltip attached to relative container
    const tooltip = d3
      .select(containerRef.current)
      .append("div")
      .attr("class", "d3-age-tooltip")
      .style("position", "absolute")
      .style("pointer-events", "none")
      .style("opacity", 0)
      .style("transition", "opacity 0.15s ease-out, transform 0.15s ease-out")
      .style("z-index", "40");

    const handleMouseOver = (_event: any, d: { group: string; count: number }) => {
      const idx = ageData.findIndex((a) => a.group === d.group);
      const color = getAgeGroupColor(d.group, effectiveChurch, idx >= 0 ? idx : 0);
      const groupObj = demographicsData.enrichedGroups.find((g) => g.group === d.group);

      // Highlight active bar, dim sibling bars
      svg
        .selectAll(".bar-rect")
        .transition()
        .duration(150)
        .style("opacity", (b: any) => (b.group === d.group ? 1 : 0.35));

      const barCenterX = margin.left + x(d.group)! + x.bandwidth() / 2;
      const barTopY = margin.top + y(d.count);
      const tooltipY = Math.max(margin.top + 5, barTopY - 10);

      tooltip
        .html(`
          <div style="
            background: #0f172a;
            color: white;
            padding: 8px 12px;
            border-radius: 10px;
            box-shadow: 0 10px 25px -3px rgba(0, 0, 0, 0.35), 0 4px 6px -4px rgba(0, 0, 0, 0.2);
            border: 1px solid rgba(255, 255, 255, 0.12);
            min-width: 120px;
            text-align: center;
            position: relative;
          ">
            <div style="display:flex;align-items:center;justify-content:center;gap:6px;margin-bottom:3px">
              <span style="width:8px;height:8px;border-radius:50%;background:${color};display:inline-block;box-shadow:0 0 6px ${color}"></span>
              <span style="font-size:12px;font-weight:700;color:#f8fafc">${d.group}</span>
            </div>
            <div style="display:flex;align-items:baseline;justify-content:center;gap:4px">
              <span style="font-size:15px;font-weight:800;color:#ffffff">${d.count}</span>
              <span style="font-size:11px;font-weight:500;color:#94a3b8">${d.count === 1 ? "child" : "children"}</span>
              <span style="font-size:11px;font-weight:700;color:#38bdf8;margin-left:2px">(${groupObj?.pct || 0}%)</span>
            </div>
            ${
              groupObj?.desc
                ? `<div style="font-size:10px;color:#cbd5e1;margin-top:4px;padding-top:4px;border-top:1px solid rgba(255,255,255,0.1);font-weight:400">${groupObj.desc}</div>`
                : ""
            }
            <div style="position:absolute;bottom:-6px;left:50%;transform:translateX(-50%);width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:6px solid #0f172a"></div>
          </div>
        `)
        .style("left", `${barCenterX}px`)
        .style("top", `${tooltipY}px`)
        .style("transform", "translate(-50%, -100%)")
        .style("opacity", 1);
    };

    const handleMouseOut = () => {
      svg
        .selectAll(".bar-rect")
        .transition()
        .duration(200)
        .style("opacity", 1);

      tooltip.style("opacity", 0);
    };

    // Render bars with enter animation
    svg
      .selectAll(".bar-rect")
      .data(ageData)
      .enter()
      .append("rect")
      .attr("class", "bar-rect")
      .attr("x", (d) => x(d.group)!)
      .attr("y", height)
      .attr("width", x.bandwidth())
      .attr("height", 0)
      .attr("fill", (d, i) => getAgeGroupColor(d.group, effectiveChurch, i))
      .attr("rx", 6)
      .attr("cursor", "pointer")
      .on("mouseenter", handleMouseOver)
      .on("mouseleave", handleMouseOut)
      .transition()
      .duration(650)
      .attr("y", (d) => y(d.count))
      .attr("height", (d) => height - y(d.count))
      .delay((d, i) => i * 60);

    // Value labels directly above each non-zero bar
    svg
      .selectAll(".bar-val")
      .data(ageData)
      .enter()
      .append("text")
      .attr("class", "bar-val")
      .attr("x", (d) => x(d.group)! + x.bandwidth() / 2)
      .attr("y", (d) => y(d.count) - 6)
      .attr("text-anchor", "middle")
      .attr("fill", "#64748b")
      .style("font-size", "11px")
      .style("font-weight", "700")
      .style("opacity", 0)
      .text((d) => (d.count > 0 ? d.count : ""))
      .transition()
      .duration(600)
      .delay((d, i) => i * 60 + 200)
      .style("opacity", 1);

    // Full-height invisible hit area for effortless hover trigger
    svg
      .selectAll(".hit-rect")
      .data(ageData)
      .enter()
      .append("rect")
      .attr("class", "hit-rect")
      .attr("x", (d) => x(d.group)!)
      .attr("y", 0)
      .attr("width", x.bandwidth())
      .attr("height", height)
      .attr("fill", "transparent")
      .attr("cursor", "pointer")
      .on("mouseenter", handleMouseOver)
      .on("mouseleave", handleMouseOut);

    return () => {
      d3.select(containerRef.current).selectAll(".d3-age-tooltip").remove();
    };
  }, [demographicsData, effectiveChurch, dimensions]);

  const profileIntegrityPct =
    demographicsData.totalCount > 0
      ? Math.round(
        ((demographicsData.totalCount - demographicsData.unknownCount) /
          demographicsData.totalCount) *
        100
      )
      : 100;

  return (
    <div className="space-y-6">
      {/* Header & Subtitle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-slate-800 text-lg flex items-center gap-2">
            <Users size={20} className="text-indigo-600" /> Age Demographics
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Age distribution, developmental group sizing, and promotion readiness for{" "}
            <span className="font-bold text-indigo-700">
              {effectiveChurch === "All" ? "All Departments" : `${effectiveChurch} Church`}
            </span>
          </p>
        </div>

      </div>

      {/* 4 Executive KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-slate-50/80 p-4 rounded-2xl border border-slate-100 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 mb-1">
            <span className="text-[11px] font-bold uppercase tracking-wider">Average Age</span>
            <Cake size={16} className="text-pink-500" />
          </div>
          <div className="text-2xl font-black text-slate-800">
            {demographicsData.avgAge ? `${demographicsData.avgAge} yrs` : "-"}
          </div>
          <span className="text-[10px] text-slate-400 mt-1">Active age group</span>
        </div>

        <div className="bg-indigo-50/60 p-4 rounded-2xl border border-indigo-100 flex flex-col justify-between">
          <div className="flex items-center justify-between text-indigo-600 mb-1">
            <span className="text-[11px] font-bold uppercase tracking-wider">Active Children</span>
            <Users size={16} className="text-indigo-600" />
          </div>
          <div className="text-2xl font-black text-indigo-900">
            {demographicsData.totalCount}
          </div>
          <span className="text-[10px] text-indigo-600/80 mt-1">Total in current church</span>
        </div>

        <div className="bg-teal-50/60 p-4 rounded-2xl border border-teal-100 flex flex-col justify-between">
          <div className="flex items-center justify-between text-teal-700 mb-1">
            <span className="text-[11px] font-bold uppercase tracking-wider">Primary Age Group</span>
            <Target size={16} className="text-teal-600" />
          </div>
          <div className="text-lg font-black text-teal-900 truncate" title={demographicsData.dominant?.group}>
            {demographicsData.dominant?.group || "-"}
          </div>
          <span className="text-[10px] text-teal-600/80 mt-1">
            {demographicsData.dominant?.count || 0} children ({demographicsData.dominant?.pct || 0}% of children)
          </span>
        </div>

        <div className={`p-4 rounded-2xl border flex flex-col justify-between ${demographicsData.unknownCount > 0
          ? "bg-amber-50/70 border-amber-200"
          : "bg-emerald-50/60 border-emerald-100"
          }`}>
          <div className={`flex items-center justify-between mb-1 ${demographicsData.unknownCount > 0 ? "text-amber-700" : "text-emerald-700"
            }`}>
            <span className="text-[11px] font-bold uppercase tracking-wider">DOB Quality</span>
            {demographicsData.unknownCount > 0 ? (
              <AlertTriangle size={16} className="text-amber-600" />
            ) : (
              <CheckCircle2 size={16} className="text-emerald-600" />
            )}
          </div>
          <div className={`text-2xl font-black ${demographicsData.unknownCount > 0 ? "text-amber-900" : "text-emerald-900"
            }`}>
            {profileIntegrityPct}%
          </div>
          <span className={`text-[10px] mt-1 ${demographicsData.unknownCount > 0 ? "text-amber-700 font-bold" : "text-emerald-600/80"
            }`}>
            {demographicsData.unknownCount > 0
              ? `${demographicsData.unknownCount} child(ren) missing birth date`
              : "All birth dates recorded"}
          </span>
        </div>
      </div>

      {/* Visual Chart Container */}
      <div className="p-4 bg-slate-50/60 rounded-2xl border border-slate-100">
        <div className="flex items-center justify-between mb-3 px-1">
          <span className="text-xs font-bold text-slate-700 uppercase tracking-wide">
            Age Group Distribution Bar
          </span>
          <span className="text-[11px] text-slate-400">Hover bars to view details</span>
        </div>
        <div className="w-full overflow-x-auto hide-scrollbar">
          <div className="min-w-[480px] h-[240px] relative flex items-center justify-center" ref={containerRef}>
            <svg ref={svgRef} className="w-full h-full" style={{ maxHeight: "240px" }}></svg>
          </div>
        </div>
      </div>

      {/* Cohort Breakdown Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {demographicsData.enrichedGroups.map((g, idx) => {
          const color = getAgeGroupColor(g.group, effectiveChurch, idx);
          const isDominant = demographicsData.dominant?.group === g.group && g.group !== "Unknown";
          const isTransition = demographicsData.transitionGroup?.group === g.group;

          return (
            <div
              key={g.group}
              className={`p-3.5 rounded-2xl border transition-all ${isDominant
                ? "bg-indigo-50/30 border-indigo-200 shadow-xs"
                : "bg-white border-slate-100 shadow-xs hover:border-slate-200"
                }`}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: color }}
                  />
                  <span className="font-bold text-xs text-slate-800 truncate">{g.group}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {isDominant && (
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700">
                      Core Group
                    </span>
                  )}
                  {isTransition && g.count > 0 && (
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 flex items-center gap-1">
                      <GraduationCap size={10} /> Transition Ready
                    </span>
                  )}
                  <span className="font-black text-xs text-slate-700">{g.count}</span>
                  <span className="text-[10px] text-slate-400 font-medium">({g.pct}%)</span>
                </div>
              </div>

              {/* Progress bar */}
              <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden mb-2">
                <div
                  className="h-full rounded-full transition-all duration-700"
                  style={{
                    width: `${g.pct}%`,
                    backgroundColor: color,
                  }}
                />
              </div>

              <div className="text-[10px] text-slate-400 font-medium flex items-center justify-between">
                <span>{g.desc}</span>
                <span>{g.count === 1 ? "1 child" : `${g.count} children`}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const AnalyticsHub: React.FC<AnalyticsHubProps> = ({
  data,
  activeChurch,
  currentUser,
  activeBranchId,
}) => {
  const hasManagementView = [
    "SUPER_ADMIN",
    "ADMIN",
    "DIRECTORATE_HEAD",
    "ZONAL_HEAD",
    "BRANCH_COORDINATOR",
    "CM",
  ].includes(currentUser.role || "");
  const isAdmin = ["ADMIN", "SUPER_ADMIN", "ZONAL_HEAD"].includes(
    currentUser.role || "",
  );
  const isCM = currentUser.role === "CM";

  const scopedMembers = useMemo(() => {
    return data.members.filter((m) =>
      matchesScope(m, activeBranchId, data.settings?.organization),
    );
  }, [data.members, activeBranchId, data.settings?.organization]);

  const scopeLabel = useMemo(() => {
    return getScopeDisplayLabel(activeBranchId, data.settings?.organization);
  }, [activeBranchId, data.settings?.organization]);


  // Use dynamic list from settings
  const availableChurches = Array.isArray(data.settings?.churches) ? data.settings?.churches : ["UJ", "LJ", "K", "I", "N"];

  // --- STATE ---
  const [selectedYear, setSelectedYear] = useState<number>(() => {
    const saved = sessionStorage.getItem("analytics_year");
    return saved ? parseInt(saved) : new Date().getFullYear();
  });
  const [timeRange, setTimeRange] = useState<TimeRange>(
    () => (sessionStorage.getItem("analytics_timeRange") as TimeRange) || "1M",
  );
  const [adminFilterChurch, setAdminFilterChurch] = useState<Church | "All">(
    () =>
      (sessionStorage.getItem("analytics_churchFilter") as Church | "All") ||
      "All",
  );

  // Persist State
  useEffect(() => {
    sessionStorage.setItem("analytics_year", selectedYear.toString());
  }, [selectedYear]);
  useEffect(() => {
    sessionStorage.setItem("analytics_timeRange", timeRange);
  }, [timeRange]);
  useEffect(() => {
    sessionStorage.setItem("analytics_churchFilter", adminFilterChurch);
  }, [adminFilterChurch]);

  // Teacher selection for Outreach Intelligence
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>(
    () => currentUser?.id || ""
  );
  const [chartViewMode, setChartViewMode] = useState<"ATTENDANCE" | "GENDER">("ATTENDANCE");
  const [selectedChartDate, setSelectedChartDate] = useState<{
    date: string;
    presentIds: string[];
  } | null>(null);

  useEffect(() => {
    if (currentUser?.id && !selectedTeacherId) {
      setSelectedTeacherId(currentUser.id);
    }
  }, [currentUser?.id, selectedTeacherId]);

  // --- HELPERS ---
  const effectiveChurch = hasManagementView ? adminFilterChurch : activeChurch;
  const isOutreachEnabled = data.settings.features?.[effectiveChurch]?.outreach ?? false;
  const isTeacher = (currentUser.type === "Teacher" || currentUser.role === "TEACHER" || currentUser.role === "BRANCH_COORDINATOR" || currentUser.type === "Helper");

  const getAvailableYears = () => {
    const years = new Set<number>();
    years.add(new Date().getFullYear());
    data.attendance.forEach((r) => years.add(new Date(r.date).getFullYear()));
    return Array.from(years).sort((a, b) => b - a);
  };

  const getDateRange = () => {
    const end = new Date(); // Today default
    // If selected year is previous, end date is Dec 31 of that year
    if (selectedYear !== new Date().getFullYear()) {
      end.setFullYear(selectedYear, 11, 31);
    }
    end.setHours(23, 59, 59, 999); // End of day inclusive

    const start = new Date(end);

    switch (timeRange) {
      case "2W":
        start.setDate(end.getDate() - 14);
        break;
      case "1M":
        start.setMonth(end.getMonth() - 1);
        break;
      case "3M":
        start.setMonth(end.getMonth() - 3);
        break;
      case "YTD":
        start.setFullYear(selectedYear, 0, 1);
        break;
      case "1Y":
        start.setFullYear(end.getFullYear() - 1);
        break;
    }
    start.setHours(0, 0, 0, 0); // Start of day inclusive

    return { start, end };
  };

  // --- DATA PROCESSING ---

  // 1. Attendance Data for Charts
  const chartData = useMemo(() => {
    const { start, end } = getDateRange();

    // Filter records strictly within range, scope, and Sunday mainstream
    let records = data.attendance.filter((r) => {
      const d = new Date(r.date);
      const churchMatch =
        effectiveChurch === "All" ? true : r.churchId === effectiveChurch;
      const scopeMatch = matchesScope(r, activeBranchId, data.settings?.organization, data.members);
      return isSundayAttendance(r) && d >= start && d <= end && churchMatch && scopeMatch;
    });

    // Sort chronological
    records.sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
    );

    // Group by Date (handles combined view having multiple records per date)
    const groupedByDate = new Map<
      string,
      {
        date: string;
        dateObj: Date;
        Member: number;
        FNF: number;
        Visitor: number;
        Inconsistent: number;
        Total: number;
        Male: number;
        Female: number;
        Unassigned: number;
        presentIds: string[];
      }
    >();

    records.forEach((r) => {
      // Normalize date string to ensure grouping by day
      const dateKey = r.date;

      if (!groupedByDate.has(dateKey)) {
        groupedByDate.set(dateKey, {
          date: new Date(r.date).toLocaleDateString("en-GB", {
            day: "numeric",
            month: "short",
          }),
          dateObj: new Date(r.date),
          Member: 0,
          FNF: 0,
          Visitor: 0,
          Inconsistent: 0,
          Total: 0,
          Male: 0,
          Female: 0,
          Unassigned: 0,
          presentIds: [],
        });
      }

      const entry = groupedByDate.get(dateKey)!;

      // Count all attendees including teachers
      r.presentMemberIds.forEach((id) => {
        const m = scopedMembers.find((mem) => mem.id === id);
        if (m) {
          entry.Total++;
          entry.presentIds.push(id);
          const isTeacher =
            ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) ||
            m.type === MemberType.TEACHER;
          if (m.status === MemberStatus.INCONSISTENT) entry.Inconsistent++;
          else if (m.type === MemberType.MEMBER || isTeacher) entry.Member++;
          else if (isVisitorMember(m, data.settings)) entry.Visitor++;
          else if (isFnfMember(m, data.settings)) entry.FNF++;

          if ([MemberStatus.ACTIVE, MemberStatus.INCONSISTENT, MemberStatus.NOT_ACTIVE].includes(m.status)) {
            if (m.gender === "MALE") entry.Male++;
            else if (m.gender === "FEMALE") entry.Female++;
            else entry.Unassigned++;
          }
        }
      });
    });

    return Array.from(groupedByDate.values());
  }, [data.attendance, effectiveChurch, timeRange, selectedYear, scopedMembers, activeBranchId, data.settings]);

  // 2. High Level KPI
  const stats = useMemo(() => {
    if (chartData.length === 0)
      return { avg: 0, growth: 0, retention: 0, newFaces: 0 };

    const totalAtt = chartData.reduce((acc, d) => acc + d.Total, 0);
    const avg = Math.round(totalAtt / chartData.length);

    // Growth (Compare first half vs second half of period roughly)
    const mid = Math.floor(chartData.length / 2);
    const firstHalf = chartData.slice(0, mid);
    const secondHalf = chartData.slice(mid);

    const avg1 = firstHalf.length
      ? firstHalf.reduce((a, b) => a + b.Total, 0) / firstHalf.length
      : 0;
    const avg2 = secondHalf.length
      ? secondHalf.reduce((a, b) => a + b.Total, 0) / secondHalf.length
      : 0;

    const growth =
      avg1 === 0
        ? avg2 > 0
          ? 100
          : 0
        : Math.round(((avg2 - avg1) / avg1) * 100);

    // Simple Retention Proxy: Active Members vs Total
    const totalMembersAttended = chartData.reduce(
      (acc, d) => acc + d.Member,
      0,
    );
    const retention =
      totalAtt > 0 ? Math.round((totalMembersAttended / totalAtt) * 100) : 0;

    // New Faces Proxy (Average FNF count)
    const newFaces = Math.round(
      chartData.reduce((acc, d) => acc + d.FNF, 0) / chartData.length,
    );

    return { avg, growth, retention, newFaces };
  }, [chartData]);

  // 6. Management Overview
  const managementOverview = useMemo(() => {
    if (!hasManagementView) return null;
    const { start, end } = getDateRange();
    const churchStats: Record<
      string,
      {
        totalKids: number;
        services: Record<string, { teachersCount: number; kidsCount: number }>;
      }
    > = {};

    availableChurches.forEach((c) => {
      churchStats[c] = { totalKids: 0, services: {} };
    });

    const records = data.attendance.filter((r) => {
      const d = new Date(r.date);
      return isSundayAttendance(r) && d >= start && d <= end && availableChurches.includes(r.churchId);
    });

    records.forEach((record) => {
      if (!churchStats[record.churchId]) return;
      const map = record.serviceMap || {};

      record.presentMemberIds.forEach((id) => {
        const m = data.members.find((mem) => mem.id === id);
        if (!m) return;
        const isStaff = ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type);
        const service = map[id] || "JOY";

        if (!churchStats[record.churchId].services[service]) {
          churchStats[record.churchId].services[service] = {
            teachersCount: 0,
            kidsCount: 0,
          };
        }

        if (isStaff) {
          churchStats[record.churchId].services[service].teachersCount++;
          churchStats[record.churchId].totalKids++;
        } else if (["Active", "Not Active"].includes(m.status)) {
          churchStats[record.churchId].services[service].kidsCount++;
          churchStats[record.churchId].totalKids++;
        }
      });
    });
    return churchStats;
  }, [data, timeRange, selectedYear, hasManagementView, availableChurches]);


  const branchGrowthData = useMemo(() => {
    if (!hasManagementView) return [];

    const months = [];
    const now = new Date();
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const mObj = {
        label: d.toLocaleString('default', { month: 'short' }) + " " + d.getFullYear().toString().substring(2),
        month: d.getMonth(),
        year: d.getFullYear(),
      };
      availableChurches.forEach(c => mObj[c] = 0);
      mObj["Unassigned"] = 0;
      months.push(mObj);
    }

    data.attendance.forEach((r) => {
      const d = new Date(r.date);
      const recordMonth = d.getMonth();
      const recordYear = d.getFullYear();

      const monthObj = months.find(m => m.month === recordMonth && m.year === recordYear);
      if (monthObj) {
        if (availableChurches.includes(r.churchId)) {
          monthObj[r.churchId] += r.presentMemberIds.length;
        } else {
          monthObj["Unassigned"] += r.presentMemberIds.length;
        }
      }
    });

    return months;
  }, [data.attendance, hasManagementView, availableChurches]);

  // Church divisions for teacher assignments
  const divisions = useMemo(() => {
    return calculateChurchDivisions(
      data.members,
      ["UJ", "LJ", "K", "I", "N"]
    );
  }, [data.members]);

  // 3. Outreach Intelligence (Focus per teacher's login & assigned children only)
  const outreachIntel = useMemo(() => {
    if (!isOutreachEnabled) return null;

    const { start, end } = getDateRange();

    // Determine church for assignments
    const churchKey =
      effectiveChurch !== "All" && effectiveChurch !== "CM"
        ? effectiveChurch
        : currentUser.assignedChurch &&
          currentUser.assignedChurch !== "All" &&
          currentUser.assignedChurch !== "CM"
          ? currentUser.assignedChurch
          : "UJ";

    const churchDiv =
      divisions[churchKey] || divisions["UJ"] || Object.values(divisions)[0];
    const availableAssignments = churchDiv ? churchDiv.assignments : [];
    const availableTeachers = availableAssignments.map((a) => ({
      id: a.teacher.id,
      name: formatMemberDisplayName(a.teacher),
      assignedCount: a.count,
    }));

    // Find active assignment
    let activeAssignment = availableAssignments.find(
      (a) => a.teacher.id === selectedTeacherId
    );
    if (!activeAssignment && isTeacher) {
      activeAssignment = availableAssignments.find(
        (a) => a.teacher.id === currentUser.id
      );
    }
    if (!activeAssignment && availableAssignments.length > 0) {
      activeAssignment = availableAssignments[0];
    }

    const teacher = activeAssignment ? activeAssignment.teacher : currentUser;
    const assignedMembers = activeAssignment ? activeAssignment.members : [];
    const assignedMemberIds = new Set(assignedMembers.map((m) => m.id));
    const totalEligible = assignedMembers.length;

    // Visits in period for this teacher's assigned kids
    const visits = (data.outreachSessions || []).filter((s) => {
      const d = new Date(s.date);
      return (
        d >= start &&
        d <= end &&
        s.status === "COMPLETED" &&
        (s.sessionType === "VISIT" || s.sessionType === "VISITATION" || !s.sessionType)
      );
    });

    const visitedIds = new Set<string>();
    visits.forEach((s) =>
      s.visitedMemberIds?.forEach((id) => {
        if (assignedMemberIds.has(id)) visitedIds.add(id);
      })
    );

    const visitCoverage =
      totalEligible > 0
        ? Math.round((visitedIds.size / totalEligible) * 100)
        : 0;

    // Prayers in period for this teacher's assigned kids
    const prayers = (data.prayerSchedule || []).filter((s) => {
      const d = new Date(s.date);
      return d >= start && d <= end && s.isCompleted;
    });

    const prayedIds = new Set<string>();
    prayers.forEach((s) =>
      s.assignedMemberIds?.forEach((id) => {
        if (assignedMemberIds.has(id)) prayedIds.add(id);
      })
    );

    const prayerCoverage =
      totalEligible > 0
        ? Math.round((prayedIds.size / totalEligible) * 100)
        : 0;

    // Insights
    const notVisited = assignedMembers.filter((m) => !visitedIds.has(m.id)).length;
    const notPrayed = assignedMembers.filter((m) => !prayedIds.has(m.id)).length;

    return {
      teacherId: teacher?.id || "",
      teacherName: teacher?.name || "Teacher",
      availableTeachers,
      visitCoverage,
      prayerCoverage,
      notVisited,
      notPrayed,
      totalEligible,
      visitedCount: visitedIds.size,
      prayedCount: prayedIds.size,
    };
  }, [
    data,
    isOutreachEnabled,
    divisions,
    effectiveChurch,
    currentUser,
    selectedTeacherId,
    isTeacher,
    timeRange,
    selectedYear,
  ]);

  // 4. Financial Intelligence
  const financialIntel = useMemo(() => {
    const { start, end } = getDateRange();

    let txns = data.transactions || [];

    // Filter by Church and Date
    txns = txns.filter((t) => {
      const d = new Date(t.date);
      const churchMatch =
        effectiveChurch === "All" ? true : t.churchId === effectiveChurch;
      return d >= start && d <= end && churchMatch;
    });

    let totalIncome = 0;
    let totalExpense = 0;

    // Group by Date for chart
    const groupedByDate = new Map<
      string,
      { date: string; income: number; expense: number }
    >();

    txns.forEach((t) => {
      if (t.type === "INCOME") totalIncome += t.amount;
      else totalExpense += t.amount;

      const dateKey = t.date;
      if (!groupedByDate.has(dateKey)) {
        groupedByDate.set(dateKey, {
          date: new Date(t.date).toLocaleDateString("en-GB", {
            day: "numeric",
            month: "short",
          }),
          income: 0,
          expense: 0,
        });
      }
      const entry = groupedByDate.get(dateKey)!;
      if (t.type === "INCOME") entry.income += t.amount;
      else entry.expense += t.amount;
    });

    // Sort chronological
    const chartData = Array.from(groupedByDate.values()).sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
    );

    return {
      totalIncome,
      totalExpense,
      balance: totalIncome - totalExpense,
      chartData,
    };
  }, [data.transactions, effectiveChurch, timeRange, selectedYear]);

  // --- EXPORT LOGIC (Grouped) ---
  const handleExport = (church: Church) => {
    // Get all people for this church, sorted by name, matching active branch scope
    const churchPeople = data.members
      .filter((m) => {
        const matchesChurch = church === "All" || church === "CM" ? true : m.assignedChurch === church;
        const matchesBranch = matchesScope(m, activeBranchId, data.settings?.organization);
        const isValidStatus = [
          MemberStatus.ACTIVE,
          MemberStatus.INCONSISTENT,
          MemberStatus.NOT_ACTIVE,
        ].includes(m.status);
        return matchesChurch && matchesBranch && isValidStatus;
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    // Group Members by Status
    const isMember = (m: Member) =>
      (m.type as unknown as string) === "Member" || m.type === MemberType.MEMBER;

    const activeMembers = churchPeople.filter(
      (m) => isMember(m) && m.status === MemberStatus.ACTIVE
    );
    const inconsistentMembers = churchPeople.filter(
      (m) => isMember(m) && m.status === MemberStatus.INCONSISTENT
    );
    const inactiveMembers = churchPeople.filter(
      (m) => isMember(m) && m.status === MemberStatus.NOT_ACTIVE
    );

    // Friends & Family (FNFs) and First Timers
    const firstTimers = churchPeople.filter((m) => isVisitorMember(m, data.settings));
    const fnf = churchPeople.filter((m) => isFnfMember(m, data.settings));

    const totalCount =
      activeMembers.length +
      inconsistentMembers.length +
      inactiveMembers.length +
      firstTimers.length +
      fnf.length;

    if (totalCount === 0) {
      alert(`No members or guests found for ${church}.`);
      return;
    }

    const churchTitle = church === "All" || church === "CM" ? "All Churches" : church;
    let text = `*${churchTitle} CHURCH MEMBERS LIST*\n\n`;

    // 1. ACTIVE MEMBERS
    if (activeMembers.length > 0) {
      text += `*ACTIVE MEMBERS (${activeMembers.length})*\n`;
      activeMembers.forEach((m, i) => {
        text += `${i + 1}. ${m.name}\n`;
      });
      text += `\n`;
    }

    // 2. INCONSISTENT MEMBERS
    if (inconsistentMembers.length > 0) {
      text += `*INCONSISTENT MEMBERS (${inconsistentMembers.length})*\n`;
      inconsistentMembers.forEach((m, i) => {
        text += `${i + 1}. ${m.name}\n`;
      });
      text += `\n`;
    }

    // 3. NOT ACTIVE MEMBERS
    if (inactiveMembers.length > 0) {
      text += `*NOT ACTIVE MEMBERS (${inactiveMembers.length})*\n`;
      inactiveMembers.forEach((m, i) => {
        text += `${i + 1}. ${m.name}\n`;
      });
      text += `\n`;
    }

    // 4. FIRST TIMERS & FNFS
    if (!isFnfCombined(data.settings)) {
      if (firstTimers.length > 0) {
        text += `*FIRST TIMERS (${firstTimers.length})*\n`;
        firstTimers.forEach((m, i) => {
          text += `${i + 1}. ${m.name}\n`;
        });
        text += `\n`;
      }
      if (fnf.length > 0) {
        text += `*FNFS (${fnf.length})*\n`;
        fnf.forEach((m, i) => {
          text += `${i + 1}. ${m.name}\n`;
        });
        text += `\n`;
      }
    } else {
      if (fnf.length > 0) {
        text += `*FNFS (${fnf.length})*\n`;
        fnf.forEach((m, i) => {
          text += `${i + 1}. ${m.name}\n`;
        });
        text += `\n`;
      }
    }

    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, "_blank");
  };

  const chronologicalForecastPoints = useMemo<AttendancePoint[]>(() => {
    const today = new Date();
    const sundayRecords = data.attendance.filter(
      (r) =>
        isSundayAttendance(r) &&
        matchesScope(r, activeBranchId, data.settings?.organization, data.members) &&
        (effectiveChurch === "All" ? true : r.churchId === effectiveChurch)
    );

    const allDatesAsc = [...new Set(sundayRecords.map((a) => a.date))]
      .filter((d) => {
        const dt = new Date(d);
        if (isNaN(dt.getTime()) || dt > today) return false;
        if (timeRange === "YTD") return dt.getFullYear() === selectedYear;
        return true;
      })
      .sort((a, b) => new Date(a).getTime() - new Date(b).getTime());

    return allDatesAsc.map((dateStr) => {
      const records = sundayRecords.filter((a) => a.date === dateStr);
      let members = 0;
      let fnf = 0;
      let visitors = 0;
      let teachers = 0;
      const seenIds = new Set<string>();

      records.forEach((r) => {
        (r.presentMemberIds || []).forEach((id) => {
          if (seenIds.has(id)) return;
          seenIds.add(id);
          const m = data.members.find((mem) => mem.id === id);
          if (m) {
            const isTeacher =
              m.type === MemberType.TEACHER ||
              ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) ||
              (m.role && m.role !== "NONE");
            if (isTeacher) teachers++;
            else if (isVisitorMember(m, data.settings)) visitors++;
            else if (isFnfMember(m, data.settings)) fnf++;
            else members++;
          }
        });
      });

      return {
        dateStr,
        members,
        fnf,
        visitors,
        teachers,
        total: members + fnf + visitors + teachers,
      };
    });
  }, [
    data.attendance,
    data.members,
    effectiveChurch,
    data.settings,
    activeBranchId,
    timeRange,
    selectedYear,
  ]);

  const predictionModel = useMemo(() => {
    if (chronologicalForecastPoints.length === 0) return null;
    return computeEnsembleForecast(chronologicalForecastPoints, timeRange);
  }, [chronologicalForecastPoints, timeRange]);

  const [pyStatus, setPyStatus] = useState<PythonServiceStatus | null>(null);
  const [pyForecast, setPyForecast] = useState<PythonForecastResult | null>(null);
  const [isExportingExcel, setIsExportingExcel] = useState(false);

  useEffect(() => {
    let active = true;
    getPythonComputeStatus().then((st) => {
      if (active) setPyStatus(st);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!pyStatus?.online || !pyStatus.capabilities.forecasting || chronologicalForecastPoints.length < 3) {
      setPyForecast(null);
      return;
    }
    let active = true;
    requestPythonForecast({
      points: chronologicalForecastPoints.map((p) => ({
        date: p.dateStr,
        total: p.total,
        members: p.members,
        fnf: p.fnf,
        visitors: p.visitors,
        teachers: p.teachers,
      })),
      horizonWeeks: predictionModel?.horizonWeeks || 8,
      churchLabel: effectiveChurch === "All" ? "CM Directorate" : `${effectiveChurch} Church`,
    }).then((res) => {
      if (active) setPyForecast(res);
    });
    return () => {
      active = false;
    };
  }, [pyStatus, chronologicalForecastPoints, predictionModel?.horizonWeeks, effectiveChurch]);

  const handleExportStyledExcel = async () => {
    if (!pyStatus?.online || !pyStatus.capabilities.excel_export) return;
    setIsExportingExcel(true);
    try {
      const scopeLabel = getScopeDisplayLabel(activeBranchId, data.settings?.organization);
      const churchCodes =
        effectiveChurch === "All"
          ? Array.isArray(data.settings?.churches) && data.settings.churches.length > 0
            ? data.settings.churches
            : ["I", "K", "LJ", "UJ"]
          : [effectiveChurch];

      const churchRows = churchCodes.map((code: string) => {
        const activeKids = data.members.filter(
          (m) =>
            m.assignedChurch === code &&
            m.status !== MemberStatus.ARCHIVED &&
            matchesScope(m, activeBranchId, data.settings?.organization) &&
            !["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) &&
            m.type !== MemberType.TEACHER,
        ).length;
        const sheps = data.members.filter(
          (m) =>
            m.assignedChurch === code &&
            m.status !== MemberStatus.ARCHIVED &&
            matchesScope(m, activeBranchId, data.settings?.organization) &&
            (["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) ||
              m.type === MemberType.TEACHER),
        ).length;
        const cRecs = data.attendance
          .filter(
            (r) =>
              r.churchId === code &&
              isSundayAttendance(r) &&
              matchesScope(r, activeBranchId, data.settings?.organization, data.members),
          )
          .sort((a, b) => b.date.localeCompare(a.date));
        const latestAtt = cRecs[0]?.presentMemberIds?.length || 0;
        const avgAtt =
          cRecs.length > 0
            ? cRecs.reduce((s, r) => s + (r.presentMemberIds?.length || 0), 0) / cRecs.length
            : 0;
        return {
          church: code,
          active_children: activeKids,
          shepherds: sheps,
          latest_attendance: latestAtt,
          avg_attendance: Math.round(avgAtt * 10) / 10,
        };
      });

      const attendanceRows = chronologicalForecastPoints
        .slice(-100)
        .reverse()
        .map((p) => ({
          date: p.dateStr,
          church: effectiveChurch === "All" ? "All" : effectiveChurch,
          total: p.total,
          members: p.members,
          fnf: p.fnf,
          visitors: p.visitors,
          shepherds: p.teachers,
          lc_venue: "",
        }));

      await downloadPythonExcelWorkbook({
        title: `CMD Analytics ${effectiveChurch === "All" ? "All Churches" : effectiveChurch}`,
        scope_label: scopeLabel,
        generated_date: new Date().toISOString().slice(0, 10),
        summary_rows: [
          { metric: "Scope", value: scopeLabel },
          { metric: "Church Filter", value: effectiveChurch === "All" ? "All Churches" : effectiveChurch },
          { metric: "Sessions Analyzed", value: String(chronologicalForecastPoints.length) },
          ...(predictionModel
            ? [
                {
                  metric: "Next Sunday Forecast",
                  value: `${pyForecast ? pyForecast.next_sunday_expected : predictionModel.total.nextSunday} attendees`,
                },
                {
                  metric: "Forecast Confidence",
                  value: `${pyForecast ? pyForecast.confidence_pct : predictionModel.confidencePct}%`,
                },
              ]
            : []),
        ],
        church_rows: churchRows,
        attendance_rows: attendanceRows,
      });
    } finally {
      setIsExportingExcel(false);
    }
  };

  return (
    <div className="space-y-6 pb-20 animate-in fade-in slide-in-from-bottom-4">
      {/* TOP BAR: Controls */}
      <div className="bg-white p-4 rounded-3xl shadow-sm border border-slate-100 flex flex-col md:flex-row justify-between items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-extrabold text-slate-800">
              Analytics Hub
            </h2>
            {scopeLabel && (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-indigo-50 text-indigo-700 border border-indigo-200">
                {scopeLabel}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 font-medium">
            Deep dive into data and trends.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 justify-center md:justify-end w-full md:w-auto">
          {/* Church Filter (Management Only) */}
          {hasManagementView && (
            <div className="relative">
              <select
                className="appearance-none bg-slate-100 border border-slate-200 text-slate-700 font-bold text-xs py-2 pl-3 pr-8 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none"
                value={adminFilterChurch}
                onChange={(e) =>
                  setAdminFilterChurch(e.target.value as Church | "All")
                }
              >
                <option value="All">All Churches</option>
                {availableChurches.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={14}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
            </div>
          )}

          {/* Year Selector */}
          <div className="relative">
            <select
              className="appearance-none bg-slate-100 border border-slate-200 text-slate-700 font-bold text-xs py-2 pl-3 pr-8 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none"
              value={selectedYear}
              onChange={(e) => setSelectedYear(parseInt(e.target.value))}
            >
              {getAvailableYears().map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <Calendar
              size={14}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
          </div>

          {/* Period Selector */}
          <SmoothHorizontalMenu
            storageKey="analytics_period_tabs"
            activeId={timeRange}
            className="bg-slate-100 p-1 rounded-xl flex overflow-x-auto hide-scrollbar"
          >
            {(["2W", "1M", "3M", "YTD", "1Y"] as TimeRange[]).map((range) => (
              <button
                key={range}
                data-menu-id={range}
                onClick={() => setTimeRange(range)}
                className={`px-3 py-1 text-xs font-bold rounded-lg transition-all whitespace-nowrap ${timeRange === range ? "bg-white text-indigo-600 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
              >
                {range}
              </button>
            ))}
          </SmoothHorizontalMenu>
        </div>
      </div>

      {scopedMembers.length === 0 && chartData.length === 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-3xl p-6 text-center space-y-2 animate-in fade-in">
          <MapPin className="mx-auto text-amber-500" size={32} />
          <h3 className="font-extrabold text-amber-900 text-base">
            No Records Found {scopeLabel ? `for ${scopeLabel}` : ""}
          </h3>
          <p className="text-xs text-amber-700 max-w-md mx-auto">
            There are currently no attendance or member records associated with this selection. Switch to another branch or add members to view analytics.
          </p>
        </div>
      )}

      {/* HIGHER-ORDER ENSEMBLE PREDICTION WIDGET */}
      {predictionModel && (
        <motion.div
          key={`pred-${predictionModel.timeRange}-${effectiveChurch}`}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-gradient-to-br from-indigo-900 via-indigo-950 to-slate-900 rounded-3xl p-5 md:p-7 text-white shadow-xl relative overflow-hidden space-y-5"
        >
          <div className="absolute top-0 right-0 p-8 opacity-10 pointer-events-none">
            <Target size={160} />
          </div>

          <div className="relative z-10 flex flex-col xl:flex-row gap-6 justify-between items-start xl:items-center">
            <div className="max-w-xl space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="px-3 py-1 bg-white/15 backdrop-blur-md rounded-full text-[10px] font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                  <TrendingUp size={12} className="text-amber-300" />
                  <span>{predictionModel.periodLabel} Forecast</span>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-200 text-[10px] font-bold">
                  {predictionModel.confidencePct}% Confidence
                </span>
                <span className="px-2.5 py-1 rounded-full bg-white/10 text-indigo-200 text-[10px] font-bold">
                  {predictionModel.sampleCount} Sessions Analyzed
                </span>
                {pyForecast && (
                  <span className="px-2.5 py-1 rounded-full bg-cyan-400/20 border border-cyan-300/40 text-cyan-100 text-[10px] font-extrabold">
                    Python Holt-Winters Active
                  </span>
                )}
                {pyStatus?.online && pyStatus.capabilities.excel_export && (
                  <button
                    type="button"
                    onClick={handleExportStyledExcel}
                    disabled={isExportingExcel}
                    className="px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-white border border-white/20 text-[10px] font-bold transition-colors disabled:opacity-50"
                  >
                    {isExportingExcel ? "Exporting..." : "Export Excel (.xlsx)"}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-baseline gap-3">
                <h3 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                  Predicted: {pyForecast ? pyForecast.next_sunday_expected : predictionModel.total.nextSunday} Attendees
                </h3>
                <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-white/10 text-indigo-100">
                  Range: {pyForecast ? `${pyForecast.next_sunday_lower}-${pyForecast.next_sunday_upper}` : `${predictionModel.total.low}-${predictionModel.total.high}`}
                </span>
                <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-amber-400/20 text-amber-200 border border-amber-300/30">
                  Goal: {predictionModel.total.target}
                </span>
              </div>

              <p className="text-xs sm:text-sm text-indigo-200/90 leading-relaxed">
                {pyForecast ? (
                  pyForecast.summary_note
                ) : (
                  <>
                    {predictionModel.modelName} calibrated to your <strong className="text-white">{predictionModel.timeRange}</strong> window ({predictionModel.horizonWeeks}-week horizon, avg{" "}
                    <strong className="text-white">{predictionModel.total.horizonAvg}</strong>/Sunday, momentum{" "}
                    <strong className={predictionModel.weeklySlope >= 0 ? "text-emerald-300" : "text-rose-300"}>
                      {predictionModel.weeklySlope >= 0 ? "+" : ""}
                      {predictionModel.weeklySlope}/wk
                    </strong>
                    ).
                  </>
                )}
              </p>
            </div>

            <div className="w-full xl:w-auto">
              <div className={`grid gap-3 ${!isFnfCombined(data.settings) ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}>
                <div className="bg-white/10 backdrop-blur-md rounded-2xl p-3.5 border border-white/10 flex flex-col items-center">
                  <div className="text-[10px] font-bold text-indigo-200 uppercase tracking-wider mb-1">Members</div>
                  <div className="text-2xl font-extrabold text-white">{predictionModel.members.nextSunday}</div>
                  <div className="text-[10px] text-indigo-200/80 font-semibold mt-0.5">
                    {predictionModel.members.low}–{predictionModel.members.high} • Goal {predictionModel.members.target}
                  </div>
                </div>
                {!isFnfCombined(data.settings) && (
                  <div className="bg-white/10 backdrop-blur-md rounded-2xl p-3.5 border border-white/10 flex flex-col items-center">
                    <div className="text-[10px] font-bold text-cyan-200 uppercase tracking-wider mb-1">First Timers</div>
                    <div className="text-2xl font-extrabold text-white">{predictionModel.visitors.nextSunday}</div>
                    <div className="text-[10px] text-cyan-200/80 font-semibold mt-0.5">
                      {predictionModel.visitors.low}–{predictionModel.visitors.high} • Goal {predictionModel.visitors.target}
                    </div>
                  </div>
                )}
                <div className="bg-white/10 backdrop-blur-md rounded-2xl p-3.5 border border-white/10 flex flex-col items-center">
                  <div className="text-[10px] font-bold text-indigo-200 uppercase tracking-wider mb-1">FNFs</div>
                  <div className="text-2xl font-extrabold text-white">{predictionModel.fnf.nextSunday}</div>
                  <div className="text-[10px] text-indigo-200/80 font-semibold mt-0.5">
                    {predictionModel.fnf.low}–{predictionModel.fnf.high} • Goal {predictionModel.fnf.target}
                  </div>
                </div>
                <div className="bg-white/10 backdrop-blur-md rounded-2xl p-3.5 border border-white/10 flex flex-col items-center">
                  <div className="text-[10px] font-bold text-emerald-200 uppercase tracking-wider mb-1">Shepherds</div>
                  <div className="text-2xl font-extrabold text-emerald-300">{predictionModel.teachers.nextSunday}</div>
                  <div className="text-[10px] text-emerald-200/80 font-semibold mt-0.5">
                    {predictionModel.teachers.low}–{predictionModel.teachers.high} • Avg {predictionModel.teachers.baselineAvg}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Multi-Week Forecast Trajectory Strip */}
          {predictionModel.trajectory.length > 0 && (
            <div className="relative z-10 pt-4 border-t border-white/10">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-200">
                  Upcoming {predictionModel.horizonWeeks}-Sunday Forecast Trajectory
                </span>
                <span className="text-[10px] font-semibold text-indigo-300">
                  {predictionModel.seasonalFactorApplied ? "Week-of-month seasonality active" : "Recency-weighted trend active"}
                </span>
              </div>
              <SmoothHorizontalMenu
                storageKey="analytics_forecast_trajectory"
                className="flex gap-2 overflow-x-auto hide-scrollbar pb-1"
              >
                {predictionModel.trajectory.map((step) => (
                  <div
                    key={step.dateStr}
                    className={`min-w-[92px] flex-1 rounded-2xl p-2.5 border text-center transition-all ${
                      step.step === 1
                        ? "bg-white/20 border-amber-300/40 shadow-sm"
                        : "bg-white/5 border-white/10"
                    }`}
                  >
                    <div className="text-[10px] font-bold text-indigo-200 uppercase">
                      {step.step === 1 ? "Next Sun" : step.label}
                    </div>
                    <div className="text-lg font-black text-white leading-tight mt-0.5">
                      {step.predicted}
                    </div>
                    <div className="text-[9px] font-semibold text-indigo-300/90">
                      {step.low}–{step.high}
                    </div>
                  </div>
                ))}
              </SmoothHorizontalMenu>
            </div>
          )}
        </motion.div>
      )}

      {/* SECTION A: ATTENDANCE INTELLIGENCE */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* KPI Cards */}
        <div className="space-y-4 lg:col-span-1">
          <motion.div
            key={`avg-${stats.avg}`}
            initial={{ opacity: 0.8, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.3 }}
            className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100"
          >
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
                <Users size={20} />
              </div>
              <span className="text-xs font-bold text-slate-400 uppercase">
                Avg Attendance
              </span>
            </div>
            <div className="flex items-end gap-3">
              <motion.span
                key={`avg-val-${stats.avg}`}
                initial={{ y: -10, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                className="text-4xl font-extrabold text-slate-800"
              >
                {stats.avg}
              </motion.span>
              {stats.growth !== 0 && (
                <motion.div
                  key={`growth-${stats.growth}`}
                  initial={{ x: -10, opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  className={`flex items-center text-xs font-bold mb-1.5 px-2 py-0.5 rounded-full ${stats.growth > 0 ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"}`}
                >
                  {stats.growth > 0 ? (
                    <TrendingUp size={12} className="mr-1" />
                  ) : (
                    <TrendingDown size={12} className="mr-1" />
                  )}
                  {Math.abs(stats.growth)}%
                </motion.div>
              )}
            </div>
            <p className="text-[10px] text-slate-400 mt-2 font-medium">
              vs previous period
            </p>
          </motion.div>

          <div className="grid grid-cols-2 gap-4">
            <motion.div
              key={`retention-${stats.retention}`}
              initial={{ opacity: 0.8, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: 0.1 }}
              className="bg-white p-5 rounded-3xl shadow-sm border border-slate-100"
            >
              <div className="text-xs font-bold text-slate-400 uppercase mb-2">
                Retention
              </div>
              <motion.div
                key={`retention-val-${stats.retention}`}
                initial={{ scale: 0.9 }}
                animate={{ scale: 1 }}
                className="text-2xl font-bold text-slate-800"
              >
                {stats.retention}%
              </motion.div>
              <div className="w-full bg-slate-100 h-1.5 rounded-full mt-2 overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${stats.retention}%` }}
                  transition={{ duration: 0.8, ease: "easeOut" }}
                  className="bg-purple-500 h-full rounded-full"
                />
              </div>
            </motion.div>
            <motion.div
              key={`newfaces-${stats.newFaces}`}
              initial={{ opacity: 0.8, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: 0.2 }}
              className="bg-white p-5 rounded-3xl shadow-sm border border-slate-100"
            >
              <div className="text-xs font-bold text-slate-400 uppercase mb-2">
                New Faces
              </div>
              <div className="text-2xl font-bold text-slate-800 flex items-center gap-1">
                <motion.span
                  key={`newfaces-val-${stats.newFaces}`}
                  initial={{ scale: 0.9 }}
                  animate={{ scale: 1 }}
                >
                  +{stats.newFaces}
                </motion.span>
                <span className="text-xs text-slate-400 font-normal">/wk</span>
              </div>
              <p className="text-[10px] text-slate-400 mt-1">
                Avg FNF attendees
              </p>
            </motion.div>
          </div>
        </div>

        {/* Attendance Chart */}
        <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 lg:col-span-2 flex flex-col">
          <div className="mb-6 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
            <h3 className="font-bold text-slate-800">Attendance Breakdown</h3>
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex bg-slate-100 p-1 rounded-xl">
                <button
                  onClick={() => setChartViewMode("ATTENDANCE")}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${chartViewMode === "ATTENDANCE" ? "bg-white text-indigo-600 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
                >
                  Type
                </button>
                <button
                  onClick={() => setChartViewMode("GENDER")}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${chartViewMode === "GENDER" ? "bg-white text-indigo-600 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
                >
                  Gender
                </button>
              </div>
              {chartViewMode === "ATTENDANCE" ? (
                <div className="flex flex-wrap gap-2 text-[10px] font-bold uppercase tracking-wide">
                  <div className="flex items-center gap-1 text-indigo-600">
                    <div className="w-2 h-2 rounded-full bg-indigo-500"></div>{" "}
                    Member
                  </div>
                  {!isFnfCombined(data.settings) && (
                    <div className="flex items-center gap-1 text-cyan-600">
                      <div className="w-2 h-2 rounded-full bg-cyan-500"></div> First Timers
                    </div>
                  )}
                  <div className="flex items-center gap-1 text-amber-600">
                    <div className="w-2 h-2 rounded-full bg-amber-500"></div> FNFs
                  </div>
                  <div className="flex items-center gap-1 text-rose-600">
                    <div className="w-2 h-2 rounded-full bg-rose-500"></div> Inconsistent
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2 text-[10px] font-bold uppercase tracking-wide">
                  <div className="flex items-center gap-1 text-blue-600">
                    <div className="w-2 h-2 rounded-full bg-blue-500"></div> Male
                  </div>
                  <div className="flex items-center gap-1 text-pink-600">
                    <div className="w-2 h-2 rounded-full bg-pink-500"></div> Female
                  </div>
                  <div className="flex items-center gap-1 text-slate-600">
                    <div className="w-2 h-2 rounded-full bg-slate-500"></div> Unassigned
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex-1 min-h-[250px] overflow-x-auto hide-scrollbar">
            <div className="min-w-[600px] h-full">
              {chartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={chartData}
                    margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                    onClick={(e: any) => {
                      if (e && e.activePayload && e.activePayload.length > 0) {
                        const payload = e.activePayload[0].payload;
                        setSelectedChartDate({
                          date: payload.date,
                          presentIds: payload.presentIds,
                        });
                      }
                    }}
                    className="cursor-pointer"
                  >
                    <defs>
                      <linearGradient id="colorMem" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#6366f1" stopOpacity={0.8} />
                        <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="colorFnf" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.8} />
                        <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="colorMale" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.8} />
                        <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="colorFemale" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#ec4899" stopOpacity={0.8} />
                        <stop offset="95%" stopColor="#ec4899" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="#f1f5f9"
                    />
                    <XAxis
                      dataKey="date"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: "#94a3b8", fontSize: 10 }}
                      dy={10}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: "#94a3b8", fontSize: 10 }}
                    />
                    <Tooltip
                      content={<CustomAnalyticsTooltip />}
                      cursor={{
                        stroke: "#cbd5e1",
                        strokeWidth: 1,
                        strokeDasharray: "4 4",
                      }}
                    />
                    {chartViewMode === "ATTENDANCE" ? (
                      <>
                        <Area
                          type="monotone"
                          dataKey="Member"
                          stackId="1"
                          stroke="#6366f1"
                          fill="url(#colorMem)"
                        />
                        {!isFnfCombined(data.settings) && (
                          <Area
                            type="monotone"
                            dataKey="Visitor"
                            name="First Timers"
                            stackId="1"
                            stroke="#06b6d4"
                            fill="#06b6d4"
                            fillOpacity={0.6}
                          />
                        )}
                        <Area
                          type="monotone"
                          dataKey="FNF"
                          name="FNFs"
                          stackId="1"
                          stroke="#f59e0b"
                          fill="url(#colorFnf)"
                        />
                        <Area
                          type="monotone"
                          dataKey="Inconsistent"
                          stackId="1"
                          stroke="#f43f5e"
                          fill="#f43f5e"
                          fillOpacity={0.6}
                        />
                      </>
                    ) : (
                      <>
                        <Area
                          type="monotone"
                          dataKey="Male"
                          stackId="1"
                          stroke="#3b82f6"
                          fill="url(#colorMale)"
                        />
                        <Area
                          type="monotone"
                          dataKey="Female"
                          stackId="1"
                          stroke="#ec4899"
                          fill="url(#colorFemale)"
                        />
                        <Area
                          type="monotone"
                          dataKey="Unassigned"
                          stackId="1"
                          stroke="#64748b"
                          fill="#64748b"
                          fillOpacity={0.6}
                        />
                      </>
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-sm font-medium text-slate-400">
                  No attendance records found for this period.
                </div>
              )}
            </div>
          </div>
        </div>


        {hasManagementView && branchGrowthData.length > 0 && (
          <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 lg:col-span-3 flex flex-col overflow-hidden">
            <div className="mb-6 flex justify-between items-center">
              <h3 className="font-bold text-slate-800">
                Branch Growth (Last 12 Months)
              </h3>
              <div className="text-xs text-slate-400">
                Cross-tabulation of attendance
              </div>
            </div>
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={branchGrowthData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorUJ" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6366f1" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="colorLJ" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#ec4899" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#ec4899" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="colorK" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="colorI" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="colorN" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#94a3b8' }} />
                  <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#94a3b8' }} />
                  <Tooltip
                    contentStyle={{ borderRadius: '16px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)' }}
                  />
                  {availableChurches.includes("UJ") && <Area type="monotone" dataKey="UJ" stroke="#6366f1" fillOpacity={1} fill="url(#colorUJ)" strokeWidth={2} />}
                  {availableChurches.includes("LJ") && <Area type="monotone" dataKey="LJ" stroke="#ec4899" fillOpacity={1} fill="url(#colorLJ)" strokeWidth={2} />}
                  {availableChurches.includes("K") && <Area type="monotone" dataKey="K" stroke="#f59e0b" fillOpacity={1} fill="url(#colorK)" strokeWidth={2} />}
                  {availableChurches.includes("I") && <Area type="monotone" dataKey="I" stroke="#10b981" fillOpacity={1} fill="url(#colorI)" strokeWidth={2} />}
                  {availableChurches.includes("N") && <Area type="monotone" dataKey="N" stroke="#8b5cf6" fillOpacity={1} fill="url(#colorN)" strokeWidth={2} />}
                  <Area type="monotone" dataKey="Unassigned" stroke="#94a3b8" fillOpacity={1} fill="transparent" strokeWidth={2} strokeDasharray="3 3" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {hasManagementView && managementOverview && (
          <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 lg:col-span-3 flex flex-col overflow-hidden">
            <div className="mb-6 flex justify-between items-center">
              <h3 className="font-bold text-slate-800">
                Overview: Service Breakdown
              </h3>
              <div className="text-xs text-slate-400">
                Total Children Aggregated over Period
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[600px]">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/50">
                    <th className="px-4 py-3 font-bold text-xs text-slate-500 uppercase">
                      Church/Branch
                    </th>
                    <th className="px-4 py-3 font-bold text-xs text-slate-500 uppercase text-center">
                      Total Attendance
                    </th>
                    <th className="px-4 py-3 font-bold text-xs text-slate-500 uppercase">
                      Enlargement Service
                    </th>
                    <th className="px-4 py-3 font-bold text-xs text-slate-500 uppercase">
                      Joy Service
                    </th>
                    <th className="px-4 py-3 font-bold text-xs text-slate-500 uppercase">
                      Special Services
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {Object.entries(managementOverview || {}).map(
                    ([churchId, stats]: [string, any]) => (
                      <tr
                        key={churchId}
                        className="hover:bg-slate-50/50 transition-colors"
                      >
                        <td className="px-4 py-4">
                          <span className="font-bold text-slate-700">
                            {churchId}
                          </span>
                        </td>
                        <td className="px-4 py-4 text-center">
                          <span className="font-extrabold text-indigo-600">
                            {stats.totalKids}
                          </span>
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex flex-col gap-1 text-xs">
                            <span className="text-slate-600 font-medium">
                              {stats.services["ENLARGEMENT"]?.kidsCount || 0}{" "}
                              Children
                            </span>
                            <span className="text-indigo-600 font-bold">
                              {stats.services["ENLARGEMENT"]?.teachersCount ||
                                0}{" "}
                              Teachers
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex flex-col gap-1 text-xs">
                            <span className="text-slate-600 font-medium">
                              {stats.services["JOY"]?.kidsCount || 0} Children
                            </span>
                            <span className="text-indigo-600 font-bold">
                              {stats.services["JOY"]?.teachersCount || 0}{" "}
                              Teachers
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex flex-col gap-1 text-xs">
                            <span className="text-slate-600 font-medium">
                              {stats.services["SPECIAL"]?.kidsCount || 0} Children
                            </span>
                            <span className="text-indigo-600 font-bold">
                              {stats.services["SPECIAL"]?.teachersCount || 0}{" "}
                              Teachers
                            </span>
                          </div>
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Demographics Dashboard */}
        <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 lg:col-span-3">
          <DemographicsChart
            members={data.members}
            effectiveChurch={effectiveChurch}
          />
        </div>
      </div>

      {/* SECTION B: OUTREACH INTELLIGENCE */}
      {outreachIntel && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1">
            <div>
              <h3 className="font-bold text-slate-800 text-lg flex items-center gap-2">
                <HeartHandshake size={20} className="text-indigo-600" /> Outreach
                Intelligence
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Targeted visitation and prayer metrics for assigned children
              </p>
            </div>

            {hasManagementView && outreachIntel.availableTeachers.length > 0 ? (
              <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-2xl border border-slate-200 shadow-sm">
                <User size={15} className="text-indigo-600" />
                <span className="text-xs font-semibold text-slate-500">Shepherd:</span>
                <select
                  value={outreachIntel.teacherId}
                  onChange={(e) => setSelectedTeacherId(e.target.value)}
                  className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none cursor-pointer"
                >
                  {outreachIntel.availableTeachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.assignedCount} children)
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="flex items-center gap-2 bg-indigo-50 border border-indigo-100 px-3 py-1.5 rounded-2xl">
                <User size={14} className="text-indigo-600" />
                <span className="text-xs font-bold text-indigo-700">
                  {outreachIntel.teacherName} ({outreachIntel.totalEligible} assigned children)
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Visits Card */}
            <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 relative overflow-hidden">
              <div className="flex justify-between items-start mb-4 relative z-10">
                <div>
                  <h4 className="font-bold text-slate-700">
                    Visitation Coverage
                  </h4>
                  <p className="text-xs text-slate-400">
                    Assigned children visited in period
                  </p>
                </div>
                <div className="p-2 bg-blue-50 text-blue-600 rounded-xl">
                  <MapPin size={20} />
                </div>
              </div>

              <div className="flex items-end gap-2 relative z-10">
                <span className="text-4xl font-extrabold text-slate-800">
                  {outreachIntel.visitCoverage}%
                </span>
                <span className="text-sm text-slate-400 mb-1.5 font-medium">
                  ({outreachIntel.visitedCount} of {outreachIntel.totalEligible} assigned children)
                </span>
              </div>

              <div className="mt-4 p-3 bg-slate-50 rounded-xl border border-slate-100 flex items-center gap-3 relative z-10">
                <div className="bg-rose-100 text-rose-600 p-1.5 rounded-lg">
                  <Target size={14} />
                </div>
                <p className="text-xs text-slate-600">
                  {outreachIntel.totalEligible === 0 ? (
                    <span>No children assigned to this shepherd yet.</span>
                  ) : (
                    <span>
                      <b>{outreachIntel.notVisited} assigned children</b> have not been
                      visited in this period.
                    </span>
                  )}
                </p>
              </div>

              {/* Background Decor */}
              <div className="absolute -right-6 -bottom-6 w-32 h-32 bg-blue-50 rounded-full opacity-50 pointer-events-none"></div>
            </div>

            {/* Prayer Card */}
            <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 relative overflow-hidden">
              <div className="flex justify-between items-start mb-4 relative z-10">
                <div>
                  <h4 className="font-bold text-slate-700">Prayer Coverage</h4>
                  <p className="text-xs text-slate-400">
                    Assigned children prayed for in period
                  </p>
                </div>
                <div className="p-2 bg-purple-50 text-purple-600 rounded-xl">
                  <Heart size={20} />
                </div>
              </div>

              <div className="flex items-end gap-2 relative z-10">
                <span className="text-4xl font-extrabold text-slate-800">
                  {outreachIntel.prayerCoverage}%
                </span>
                <span className="text-sm text-slate-400 mb-1.5 font-medium">
                  ({outreachIntel.prayedCount} of {outreachIntel.totalEligible} assigned children)
                </span>
              </div>

              <div className="mt-4 p-3 bg-slate-50 rounded-xl border border-slate-100 flex items-center gap-3 relative z-10">
                <div className="bg-amber-100 text-amber-600 p-1.5 rounded-lg">
                  <Target size={14} />
                </div>
                <p className="text-xs text-slate-600">
                  {outreachIntel.totalEligible === 0 ? (
                    <span>No children assigned to this teacher yet.</span>
                  ) : (
                    <span>
                      <b>{outreachIntel.notPrayed} assigned children</b> pending prayer
                      coverage.
                    </span>
                  )}
                </p>
              </div>

              <div className="absolute -right-6 -bottom-6 w-32 h-32 bg-purple-50 rounded-full opacity-50 pointer-events-none"></div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION C: FINANCIAL INTELLIGENCE */}
      {hasManagementView && (
        <div className="space-y-4">
          <h3 className="font-bold text-slate-800 text-lg flex items-center gap-2 px-1">
            <Wallet size={20} className="text-emerald-600" /> Financial
            Intelligence
          </h3>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="space-y-4 lg:col-span-1">
              <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100">
                <div className="flex items-center gap-3 mb-2">
                  <div className="p-2 bg-emerald-50 text-emerald-600 rounded-xl">
                    <TrendingUp size={20} />
                  </div>
                  <span className="text-xs font-bold text-slate-400 uppercase">
                    Total Income
                  </span>
                </div>
                <div className="text-3xl font-extrabold text-slate-800">
                  GH₵ {financialIntel.totalIncome.toLocaleString()}
                </div>
              </div>
              <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100">
                <div className="flex items-center gap-3 mb-2">
                  <div className="p-2 bg-rose-50 text-rose-600 rounded-xl">
                    <TrendingDown size={20} />
                  </div>
                  <span className="text-xs font-bold text-slate-400 uppercase">
                    Total Expense
                  </span>
                </div>
                <div className="text-3xl font-extrabold text-slate-800">
                  GH₵ {financialIntel.totalExpense.toLocaleString()}
                </div>
              </div>
              <div className="bg-gradient-to-br from-slate-800 to-slate-900 text-white p-6 rounded-3xl shadow-lg">
                <div className="flex items-center gap-3 mb-2">
                  <div className="p-2 bg-white/10 text-white rounded-xl">
                    <Wallet size={20} />
                  </div>
                  <span className="text-xs font-bold text-slate-400 uppercase">
                    Net Balance
                  </span>
                </div>
                <div className="text-3xl font-extrabold">
                  GH₵ {financialIntel.balance.toLocaleString()}
                </div>
              </div>
            </div>

            <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 lg:col-span-2 flex flex-col">
              <div className="mb-6 flex justify-between items-center">
                <h3 className="font-bold text-slate-800">Financial Trend</h3>
              </div>
              <div className="flex-1 min-h-[250px] overflow-x-auto hide-scrollbar">
                {financialIntel.chartData.length > 0 ? (
                  <div className="min-w-[500px] h-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={financialIntel.chartData}
                        margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          vertical={false}
                          stroke="#f1f5f9"
                        />
                        <XAxis
                          dataKey="date"
                          axisLine={false}
                          tickLine={false}
                          tick={{ fill: "#94a3b8", fontSize: 10 }}
                          dy={10}
                        />
                        <YAxis
                          axisLine={false}
                          tickLine={false}
                          tick={{ fill: "#94a3b8", fontSize: 10 }}
                        />
                        <Tooltip
                          contentStyle={{
                            borderRadius: "12px",
                            border: "none",
                            boxShadow: "0 10px 15px -3px rgb(0 0 0 / 0.1)",
                          }}
                          cursor={{ fill: "#f8fafc" }}
                        />
                        <Bar
                          dataKey="income"
                          name="Income"
                          fill="#10b981"
                          radius={[4, 4, 0, 0]}
                          barSize={20}
                        />
                        <Bar
                          dataKey="expense"
                          name="Expense"
                          fill="#f43f5e"
                          radius={[4, 4, 0, 0]}
                          barSize={20}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <div className="h-full flex items-center justify-center text-slate-400 text-sm">
                    No financial data for this period
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

      )}
      {/* SECTION D: MEMBER EXPORT */}
      <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h3 className="font-bold text-slate-800 text-lg flex items-center gap-2">
              <MessageCircle size={20} className="text-green-600" /> WhatsApp
              Export
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Export members grouped by status (Active, Inconsistent, Inactive) and FNFs directly to WhatsApp.
            </p>
          </div>
        </div>

        {isAdmin ? (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {availableChurches.map((church) => (
              <button
                key={church}
                onClick={() => handleExport(church)}
                className="flex flex-col items-center justify-center p-4 bg-slate-50 hover:bg-green-50 border border-slate-200 hover:border-green-200 rounded-2xl transition-all group"
              >
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center text-white font-bold text-sm shadow-sm mb-2 group-hover:scale-110 transition-transform
                                ${church === "UJ" ? "bg-indigo-500" : church === "I" ? "bg-emerald-500" : church === "K" ? "bg-rose-500" : "bg-amber-500"}
                            `}
                >
                  {church.substring(0, 2)}
                </div>
                <span className="text-sm font-bold text-slate-700 group-hover:text-green-700">
                  Export {church}
                </span>
                <span className="text-[10px] text-slate-400 group-hover:text-green-600 flex items-center gap-1 mt-1">
                  <Share2 size={10} /> Share List
                </span>
              </button>
            ))}
          </div>
        ) : (
          <button
            onClick={() => handleExport(activeChurch)}
            className="w-full py-4 bg-green-50 text-green-700 border border-green-200 rounded-2xl font-bold flex items-center justify-center gap-3 hover:bg-green-100 transition-all shadow-sm active:scale-[0.99]"
          >
            <Share2 size={20} />
            <span>Export {activeChurch} Members List</span>
          </button>
        )}
      </div>

      {/* DETAILS MODAL */}
      {selectedChartDate && (
        <ModalPortal onClose={() => setSelectedChartDate(null)}>
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-100 flex flex-col max-h-[85dvh] animate-in zoom-in-95">
            <div className="flex justify-between items-center p-4 border-b border-slate-100 bg-slate-50 rounded-t-3xl text-slate-800">
              <div>
                <h3 className="font-bold">
                  Attendees on {selectedChartDate.date}
                </h3>
                <p className="text-xs text-slate-500 font-medium">
                  {selectedChartDate.presentIds.length} present (including
                  shepherds)
                </p>
              </div>
              <button
                onClick={() => setSelectedChartDate(null)}
                className="p-2 hover:bg-slate-200 rounded-full transition-colors"
              >
                <X size={20} />
              </button>
            </div>
            <div className="overflow-y-auto p-4 flex-1">
              <div className="space-y-2">
                {(() => {
                  // Maps ids to member names and sort alphabetically
                  const membersPresent = selectedChartDate.presentIds
                    .map((id) => data.members.find((m) => m.id === id))
                    .filter((m) => !!m)
                    .sort((a, b) => a!.name.localeCompare(b!.name));

                  if (membersPresent.length === 0) {
                    return (
                      <div className="text-center py-10 text-slate-400">
                        No attendees found.
                      </div>
                    );
                  }

                  return membersPresent.map((m) => (
                    <div
                      key={m!.id}
                      className="flex items-center gap-3 p-3 rounded-xl border border-slate-100 hover:bg-slate-50 transition-colors"
                    >
                      <div className="w-10 h-10 rounded-full flex items-center justify-center bg-indigo-50 text-indigo-500">
                        <User size={18} />
                      </div>
                      <div className="flex-1">
                        <div className="font-bold text-slate-700">
                          {m!.name}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="text-[10px] font-bold uppercase text-slate-400">
                            {m!.type}
                          </span>
                          {m!.assignedChurch !== effectiveChurch && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-50 text-indigo-600 uppercase border border-indigo-100">
                              {m!.assignedChurch}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  ));
                })()}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};

const CustomAnalyticsTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-white p-3 border border-slate-100 rounded-xl shadow-lg shadow-slate-200/50">
        <p className="font-bold text-slate-800 text-xs mb-2">{label}</p>
        {payload.map((entry: any, index: number) => (
          <div key={`item-${index}`} className="flex items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-1.5">
              <div
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: entry.color }}
              />
              <span className="text-slate-600 font-medium">{entry.name}</span>
            </div>
            <span className="font-bold text-slate-800">{entry.value}</span>
          </div>
        ))}
      </div>
    );
  }
  return null;
};

export default React.memo(AnalyticsHub);
