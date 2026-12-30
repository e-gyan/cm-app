import React, { useMemo, useState } from "react";
import { motion } from "motion/react";
import { AppData, MemberType, MemberStatus, type Church, Member, isFnfMember, isVisitorMember, isFnfCombined, AppSettings } from "../types";
import { calculateChurchDivisions, matchesScope, getScopeDisplayLabel, formatMemberDisplayName } from "../lib/teacherDivision";
import { updateTargets } from "../services/storageService";
import { isSundayAttendance, isBirthdayThisWeek, extractBirthMonthDay } from "../lib/dateUtils";
import { ModalPortal } from "./ModalPortal";
import { PastoralMessageDrafterModal } from "./PastoralMessageDrafterModal";
import { HumanIntelligenceDashboardSection } from "./HumanIntelligenceHubCards";
import { SmoothNumberInput } from "./SmoothInputs";
import {
  computeRetentionRadarAlerts,
  RetentionRiskAlert,
} from "../services/retentionRadarService";

const containerVariants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.1 },
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 15 },
  show: {
    opacity: 1,
    y: 0,
    transition: { type: "spring" as const, stiffness: 300, damping: 24 },
  },
};

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
} from "recharts";
import {
  Users,
  TrendingUp,
  TrendingDown,
  Calendar,
  Trophy,
  Clock,
  ArrowUpRight,
  ArrowDownRight,
  Activity,
  Target,
  X,
  Save,
  Percent,
  Heart,
  MapPin,
  Hourglass,
  Phone,
  PartyPopper,
  Gift,
  MessageSquare,
  AlertCircle,
} from "lucide-react";

interface DashboardProps {
  data: AppData;
  activeChurch: Church;
  currentUser: Member;
  activeBranchId?: string;
}

const formatDateDDMMYYYY = (dateStr: string) => {
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};

const formatDuration = (mins: number) => {
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${hrs}h ${m}m` : `${hrs}h`;
};

const StatCard: React.FC<{
  title: string;
  value: string | number;
  icon: React.ReactNode;
  colorClass: string;
  trend?: number;
  subtitle?: React.ReactNode;
  target?: number;
  progressValue?: number;
}> = ({
  title,
  value,
  icon,
  colorClass,
  trend,
  subtitle,
  target,
  progressValue,
}) => (
    <motion.div
      variants={itemVariants}
      className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 flex flex-col justify-between h-full hover:shadow-md transition-all duration-300 group"
    >
      <div className="flex justify-between items-start mb-4">
        <div
          className={`p-3.5 rounded-2xl ${colorClass} text-white shadow-md group-hover:scale-110 transition-transform duration-300`}
        >
          {icon}
        </div>
        {trend !== undefined && (
          <div
            className={`flex items-center gap-1 text-xs font-bold px-2 py-1 rounded-full ${trend >= 0 ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}
          >
            {trend >= 0 ? (
              <ArrowUpRight size={12} />
            ) : (
              <ArrowDownRight size={12} />
            )}
            <span>{Math.abs(trend)}%</span>
          </div>
        )}
      </div>
      <div>
        <h3 className="text-3xl font-extrabold text-slate-800 tracking-tight">
          {value}{" "}
          {target ? (
            <span className="text-sm font-medium text-slate-400">/ {target}</span>
          ) : (
            ""
          )}
        </h3>
        <p className="text-sm text-slate-500 font-medium mt-1">{title}</p>
        {subtitle && (
          <div className="text-xs text-slate-400 mt-2 font-medium">{subtitle}</div>
        )}

        {target && typeof progressValue === "number" && (
          <div className="mt-3 w-full bg-slate-100 h-2 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full ${colorClass.replace("text-white", "")}`}
              style={{
                width: `${Math.min(100, (progressValue / target) * 100)}%`,
              }}
            ></div>
          </div>
        )}
      </div>
    </motion.div>
  );

const CustomChartTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    return (
      <div className="bg-white p-4 rounded-2xl shadow-xl border border-slate-100 animate-in fade-in zoom-in-95">
        <p className="text-slate-500 text-xs font-bold mb-2 uppercase tracking-wider">
          {label}
        </p>
        <div className="flex items-center gap-3">
          <div className="flex flex-col">
            <span className="text-2xl font-extrabold text-indigo-600 leading-none">
              {data.count}
            </span>
            <span className="text-[10px] font-bold text-slate-400">
              Attendees
            </span>
          </div>
          {data.growth !== 0 && (
            <div
              className={`flex flex-col items-end pl-3 border-l border-slate-100 ${data.growth > 0 ? "text-green-600" : "text-rose-500"}`}
            >
              <div className="flex items-center gap-0.5">
                {data.growth > 0 ? (
                  <TrendingUp size={14} />
                ) : (
                  <TrendingDown size={14} />
                )}
                <span className="text-sm font-bold">
                  {Math.abs(data.growth)}%
                </span>
              </div>
              <span className="text-[10px] font-medium text-slate-400">
                vs prev
              </span>
            </div>
          )}
        </div>
      </div>
    );
  }
  return null;
};

// --- ADMIN DASHBOARD ---
const AdminDashboard: React.FC<{
  data: AppData;
  activeBranchId?: string;
  currentUser?: Member;
  onUpdateTargets?: () => void;
}> = ({ data, activeBranchId, currentUser, onUpdateTargets }) => {
  // Dynamic church list from settings
  const churches: Church[] = Array.isArray(data.settings?.churches) ? data.settings?.churches : ["UJ", "LJ", "K", "I", "N"];
  const [isTargetModalOpen, setIsTargetModalOpen] = useState(false);

  // Local state for target editing
  const [editTargets, setEditTargets] = useState<Record<string, number>>(
    data.targets || {},
  );

  const handleSaveTargets = () => {
    updateTargets(editTargets);
    setIsTargetModalOpen(false);
    if (onUpdateTargets) onUpdateTargets();
  };

  const churchStats = useMemo(() => {
    return churches.map((church) => {
      // New "Membership Goal" Logic: Active Members + FNF + First Timers (when separated)
      const membersInChurch = data.members.filter(
        (m) =>
          m.assignedChurch === church &&
          matchesScope(m, activeBranchId, data.settings?.organization) &&
          [MemberStatus.ACTIVE, MemberStatus.INCONSISTENT, MemberStatus.NOT_ACTIVE].includes(m.status) &&
          (m.type === MemberType.MEMBER ||
            isFnfMember(m, data.settings) ||
            isVisitorMember(m, data.settings) ||
            ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) ||
            m.type === MemberType.TEACHER),
      );

      const population = membersInChurch.length;

      let memberPop = 0;
      let fnfPop = 0;
      let firstTimersPop = 0;
      let teacherPop = 0;
      membersInChurch.forEach(m => {
        if (m.type === MemberType.TEACHER || ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) || (m.role && m.role !== "NONE")) {
          teacherPop++;
        } else if (isVisitorMember(m, data.settings)) {
          firstTimersPop++;
        } else if (isFnfMember(m, data.settings)) {
          fnfPop++;
        } else {
          memberPop++;
        }
      });

      const attendance = data.attendance.filter(
        (r) => isSundayAttendance(r) && r.churchId === church && matchesScope(r, activeBranchId, data.settings?.organization, data.members)
      );
      const sortedAttendance = [...attendance].sort(
        (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
      );

      // Average (Last 5 weeks)
      const totalAtt = attendance.reduce((sum, r) => {
        return (
          sum +
          r.presentMemberIds.filter((id) => {
            const m = data.members.find((mem) => mem.id === id);
            return !!m;
          }).length
        );
      }, 0);

      const avg = attendance.length
        ? Math.round(totalAtt / attendance.length)
        : 0;
      const retention = population ? Math.round((avg / population) * 100) : 0;

      const now = new Date();
      const isSundayToday = now.getDay() === 0;
      const currentSunday = new Date(now);
      currentSunday.setDate(now.getDate() - now.getDay());
      const currentSundayStr = currentSunday.toISOString().split("T")[0];
      const todayYear = now.getFullYear();
      const todayMonth = String(now.getMonth() + 1).padStart(2, "0");
      const todayDay = String(now.getDate()).padStart(2, "0");
      const localTodayStr = `${todayYear}-${todayMonth}-${todayDay}`;

      const churchAttendance = sortedAttendance.filter(r => r.churchId === church);
      const hasTodayRecord = churchAttendance.some(
        (r) => r.date === currentSundayStr || r.date === localTodayStr
      );
      const isPendingToday = isSundayToday && !hasTodayRecord;

      let lastAttendance = 0;
      let prevAttendance = 0;
      let growth: number | null = 0;
      let lastMemberAttendance = 0;
      let lastTeacherAttendance = 0;

      if (isPendingToday) {
        // Today is Sunday, and this church has NOT taken attendance today yet
        // Show 0 and mark as pending - strictly do NOT use previous Sunday's count!
        lastAttendance = 0;
        lastMemberAttendance = 0;
        lastTeacherAttendance = 0;
        growth = null; // Pending, exclude from false drop calculation
      } else if (churchAttendance.length > 0) {
        const lastRec = churchAttendance[churchAttendance.length - 1];
        lastRec.presentMemberIds.forEach((id) => {
          const m = data.members.find((mem) => mem.id === id);
          if (m) {
            lastAttendance++;
            if (m.type === MemberType.TEACHER || ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) || (m.role && m.role !== "NONE")) {
              lastTeacherAttendance++;
            } else {
              lastMemberAttendance++;
            }
          }
        });

        if (churchAttendance.length >= 2) {
          const prevRec = churchAttendance[churchAttendance.length - 2];
          prevAttendance = prevRec.presentMemberIds.filter((id) => {
            const m = data.members.find((mem) => mem.id === id);
            return !!m;
          }).length;
          growth =
            prevAttendance === 0
              ? lastAttendance > 0
                ? 100
                : 0
              : Math.round(
                ((lastAttendance - prevAttendance) / prevAttendance) * 100,
              );
        }
      }

      const target = data.targets?.[church] || 0;
      const targetAchievement =
        target > 0 ? Math.round((population / target) * 100) : 0;

      let male = 0;
      let female = 0;
      let unassigned = 0;
      data.members
        .filter(m => m.assignedChurch === church && matchesScope(m, activeBranchId, data.settings?.organization) && [MemberStatus.ACTIVE, MemberStatus.INCONSISTENT, MemberStatus.NOT_ACTIVE].includes(m.status))
        .forEach(m => {
          if (m.gender === "MALE") male++;
          else if (m.gender === "FEMALE") female++;
          else unassigned++;
        });
      const genderData = [
        { name: "Male", value: male },
        { name: "Female", value: female },
        { name: "Unassigned", value: unassigned }
      ];

      // Pastoral shepherd coverage accounting for this department
      const churchKids = data.members.filter(
        (m) =>
          m.assignedChurch === church &&
          matchesScope(m, activeBranchId, data.settings?.organization) &&
          [MemberStatus.ACTIVE, MemberStatus.INCONSISTENT, MemberStatus.NOT_ACTIVE].includes(m.status) &&
          m.type !== MemberType.TEACHER &&
          !["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) &&
          (!m.role || m.role === "NONE")
      );
      const assignedKidsCount = churchKids.filter((m) => !!m.assignedTeacherId).length;
      const unassignedKidsCount = churchKids.length - assignedKidsCount;
      const shepherdCoverage = churchKids.length > 0 ? Math.round((assignedKidsCount / churchKids.length) * 100) : 0;

      return {
        church,
        population,
        memberPop,
        fnfPop,
        firstTimersPop,
        teacherPop,
        totalKidsCount: churchKids.length,
        assignedKidsCount,
        unassignedKidsCount,
        shepherdCoverage,
        avg,
        retention,
        lastAttendance,
        lastMemberAttendance,
        lastTeacherAttendance,
        prevAttendance,
        growth,
        isPending: isPendingToday,
        target,
        targetAchievement,
        genderData,
      };
    });
  }, [data, churches, activeBranchId]);

  const totalPop = churchStats.reduce((acc, curr) => acc + curr.population, 0);
  const totalMemberPop = churchStats.reduce((acc, curr) => acc + curr.memberPop, 0);
  const totalTeacherPop = churchStats.reduce((acc, curr) => acc + curr.teacherPop, 0);
  const totalAvg = churchStats.reduce((acc, curr) => acc + curr.avg, 0);

  const { globalGenderBreakdown, globalAttendanceBreakdown } = useMemo(() => {
    let maleMembers = 0, femaleMembers = 0;
    let maleTeachers = 0, femaleTeachers = 0;

    data.members
      .filter(m => matchesScope(m, activeBranchId, data.settings?.organization))
      .forEach(m => {
        if ([MemberStatus.ACTIVE, MemberStatus.INCONSISTENT, MemberStatus.NOT_ACTIVE].includes(m.status)) {
          const isTeacher = m.type === MemberType.TEACHER || ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) || (m.role && m.role !== "NONE");
          if (isTeacher) {
            if (m.gender === "MALE") maleTeachers++;
            else if (m.gender === "FEMALE") femaleTeachers++;
          } else {
            if (m.gender === "MALE") maleMembers++;
            else if (m.gender === "FEMALE") femaleMembers++;
          }
        }
      });

    let memberAttendance = 0;
    let teacherAttendance = 0;
    let prevMemberAttendance = 0;
    let prevTeacherAttendance = 0;

    const today = new Date();
    const isTodaySunday = today.getDay() === 0;
    const currentSunday = new Date(today);
    currentSunday.setDate(today.getDate() - today.getDay());
    const latestDateStr = currentSunday.toISOString().split("T")[0];

    const prevSunday = new Date(currentSunday);
    prevSunday.setDate(currentSunday.getDate() - 7);
    const prevDateStr = prevSunday.toISOString().split("T")[0];

    const scopedAttendance = data.attendance.filter(r => isSundayAttendance(r) && matchesScope(r, activeBranchId, data.settings?.organization, data.members));
    const datesWithRecords = [...new Set(scopedAttendance.map(r => r.date))].sort((a, b) => new Date(b).getTime() - new Date(a).getTime());

    let hasLatestRecord = false;
    let effectiveLatestDate = latestDateStr;
    let effectivePrevDate = prevDateStr;

    if (isTodaySunday) {
      const hasTodayRecord = scopedAttendance.some(r => r.date === latestDateStr);
      if (hasTodayRecord) {
        hasLatestRecord = true;
        effectiveLatestDate = latestDateStr;
        effectivePrevDate = scopedAttendance.some(r => r.date === prevDateStr)
          ? prevDateStr
          : (datesWithRecords.find(d => d !== latestDateStr) || prevDateStr);
      } else {
        // Today is Sunday, but no attendance recorded yet today!
        // Show 0 and Pending. Strictly do NOT use previous Sunday's count as today's count!
        hasLatestRecord = false;
        effectiveLatestDate = latestDateStr;
        effectivePrevDate = scopedAttendance.some(r => r.date === prevDateStr)
          ? prevDateStr
          : (datesWithRecords[0] || prevDateStr);
      }
    } else {
      effectiveLatestDate = scopedAttendance.some(r => r.date === latestDateStr) ? latestDateStr : (datesWithRecords[0] || latestDateStr);
      effectivePrevDate = scopedAttendance.some(r => r.date === prevDateStr)
        ? prevDateStr
        : (datesWithRecords.filter(d => d !== effectiveLatestDate)[0] || prevDateStr);
      hasLatestRecord = scopedAttendance.some(r => r.date === effectiveLatestDate);
    }

    const hasPrevRecord = scopedAttendance.some(r => r.date === effectivePrevDate);

    if (hasLatestRecord) {
      const latestRecords = scopedAttendance.filter(r => r.date === effectiveLatestDate);
      latestRecords.forEach(r => {
        r.presentMemberIds.forEach(id => {
          const m = data.members.find(mem => mem.id === id);
          if (m) {
            const isTeacher = m.type === MemberType.TEACHER || ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) || (m.role && m.role !== "NONE");
            if (isTeacher) teacherAttendance++;
            else memberAttendance++;
          }
        });
      });
    }

    const prevRecords = scopedAttendance.filter(r => r.date === effectivePrevDate);
    prevRecords.forEach(r => {
      r.presentMemberIds.forEach(id => {
        const m = data.members.find(mem => mem.id === id);
        if (m) {
          const isTeacher = m.type === MemberType.TEACHER || ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) || (m.role && m.role !== "NONE");
          if (isTeacher) prevTeacherAttendance++;
          else prevMemberAttendance++;
        }
      });
    });

    return {
      globalGenderBreakdown: {
        members: { male: maleMembers, female: femaleMembers },
        teachers: { male: maleTeachers, female: femaleTeachers }
      },
      globalAttendanceBreakdown: {
        members: memberAttendance,
        teachers: teacherAttendance,
        prevMembers: prevMemberAttendance,
        prevTeachers: prevTeacherAttendance,
        latestDateStr,
        prevDateStr,
        hasLatestRecord,
        hasPrevRecord,
      }
    };
  }, [data.members, data.attendance, activeBranchId, data.settings?.organization]);

  const totalTarget = churchStats.reduce(
    (acc, curr) => acc + (curr.target > 0 ? curr.target : 0),
    0,
  );
  const totalTargetPop = churchStats.reduce(
    (acc, curr) => acc + (curr.target > 0 ? curr.population : 0),
    0,
  );

  const globalRetention =
    totalPop > 0 ? Math.round((totalAvg / totalPop) * 100) : 0;

  const totalLastAtt = churchStats.reduce(
    (acc, curr) => acc + curr.lastAttendance,
    0,
  );
  const totalPrevAtt = churchStats.reduce(
    (acc, curr) => acc + curr.prevAttendance,
    0,
  );
  const globalGrowth =
    totalPrevAtt === 0
      ? totalLastAtt > 0
        ? 100
        : 0
      : Math.round(((totalLastAtt - totalPrevAtt) / totalPrevAtt) * 100);

  const globalOutreachStats = useMemo(() => {
    const isOutreachEnabled = Object.values(data.settings.features || {}).some((f: any) => f.outreach);
    if (!isOutreachEnabled) return null;

    // Calculate dynamic divisions for all target churches within active scope
    const divisions = calculateChurchDivisions(data.members, ["UJ", "LJ", "K", "I", "N"], activeBranchId);
    const allAssignments = Object.values(divisions).flatMap((d) => d.assignments);
    const assignedMembers = allAssignments.flatMap((a) => a.members);
    const assignedKidIds = new Set(assignedMembers.map((m) => m.id));

    // Dynamic assigned count responsive to increases or reductions in children per teacher
    let totalAssignedKids = assignedMembers.length;
    let eligibleKidIds = assignedKidIds;

    // Fallback if divisions has no members assigned yet
    if (totalAssignedKids === 0) {
      const fallbackMembers = data.members.filter(
        (m) =>
          matchesScope(m, activeBranchId, data.settings?.organization) &&
          (m.type === MemberType.MEMBER || isFnfMember(m, data.settings) || isVisitorMember(m, data.settings)) &&
          ["Active", "Inconsistent", "Not Active"].includes(m.status)
      );
      totalAssignedKids = fallbackMembers.length;
      eligibleKidIds = new Set(fallbackMembers.map((m) => m.id));
    }

    const activeTeachersWithAssignments = allAssignments.filter((a) => a.members.length > 0).length;
    const totalEligibleTeachers = Object.values(divisions).reduce((sum, d) => sum + d.eligibleTeachers.length, 0);
    const activeTeachersCount = activeTeachersWithAssignments > 0 ? activeTeachersWithAssignments : totalEligibleTeachers;
    const avgKidsPerTeacher = activeTeachersCount > 0 ? (totalAssignedKids / activeTeachersCount).toFixed(1) : "0";

    // Dynamic targets scale directly with assigned roster: 2 visits and 4 calls per child per year
    const visitTarget = totalAssignedKids * 2;
    const callTarget = totalAssignedKids * 4;
    const prayerTargetMins = Math.max(1, activeTeachersCount) * 5 * 52 * 30;

    const currentYear = new Date().getFullYear();
    const visitedMemberIdsThisYear = new Set<string>();
    const calledMemberIdsThisYear = new Set<string>();

    const totalVisitsDone = (data.outreachSessions || [])
      .filter(
        (s) =>
          s.status === "COMPLETED" &&
          s.sessionType !== "CALL" &&
          new Date(s.date).getFullYear() === currentYear,
      )
      .reduce((acc, s) => {
        const validVisits = (s.visitedMemberIds || []).filter((id) => {
          if (eligibleKidIds.has(id)) {
            visitedMemberIdsThisYear.add(id);
            return true;
          }
          return false;
        }).length;
        return acc + validVisits;
      }, 0);

    const totalCallsDone = (data.outreachSessions || [])
      .filter(
        (s) =>
          s.status === "COMPLETED" &&
          s.sessionType === "CALL" &&
          s.outcome === "REACHED" &&
          new Date(s.date).getFullYear() === currentYear,
      )
      .reduce((acc, s) => {
        const validCalls = (s.visitedMemberIds || []).filter((id) => {
          if (eligibleKidIds.has(id)) {
            calledMemberIdsThisYear.add(id);
            return true;
          }
          return false;
        }).length;
        return acc + validCalls;
      }, 0);

    const totalPrayerMins = (data.prayerSchedule || [])
      .filter(
        (s) =>
          s.isCompleted &&
          new Date(s.date).getFullYear() === currentYear,
      )
      .reduce((acc, s) => {
        const hasAssigned = (s.assignedMemberIds || []).some((id) =>
          eligibleKidIds.has(id),
        );
        if (hasAssigned) {
          return acc + (s.durationMins !== undefined && s.durationMins !== null ? Number(s.durationMins) : 30);
        }
        return acc;
      }, 0);

    const uniqueVisitedKidsCount = visitedMemberIdsThisYear.size;
    const uniqueCalledKidsCount = calledMemberIdsThisYear.size;
    const visitProgressPct = visitTarget > 0 ? Math.min(100, Math.round((totalVisitsDone / visitTarget) * 100)) : 0;
    const callProgressPct = callTarget > 0 ? Math.min(100, Math.round((totalCallsDone / callTarget) * 100)) : 0;
    const prayerProgressPct = prayerTargetMins > 0 ? Math.min(100, Math.round((totalPrayerMins / prayerTargetMins) * 100)) : 0;

    return {
      totalAssignedKids,
      activeTeachersCount,
      avgKidsPerTeacher,
      visitTarget,
      totalVisitsDone,
      uniqueVisitedKidsCount,
      visitProgressPct,
      callTarget,
      totalCallsDone,
      uniqueCalledKidsCount,
      callProgressPct,
      prayerTargetMins,
      totalPrayerMins,
      prayerProgressPct,
    };
  }, [data, activeBranchId]);

  return (
    <motion.div
      className="space-y-6"
      variants={containerVariants}
      initial="hidden"
      animate="show"
    >
      <motion.div
        variants={itemVariants}
        className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4"
      >
        <div className="bg-gradient-to-br from-indigo-600 to-violet-700 rounded-3xl p-6 text-white shadow-xl shadow-indigo-200 lg:col-span-1 flex flex-col justify-center relative overflow-hidden group">
          <div className="absolute top-0 right-0 w-32 h-32 bg-white opacity-10 rounded-full translate-x-10 -translate-y-10 group-hover:scale-110 transition-transform duration-500"></div>
          <Users className="mb-4 text-indigo-200" size={32} />
          <h2 className="text-5xl font-extrabold mb-2 tracking-tight">
            {totalPop}
          </h2>
          <p className="text-indigo-100 font-medium text-lg mb-2">
            Total Membership
          </p>
          <div className="flex items-center gap-3 text-xs font-medium text-indigo-200">
            <span className="bg-white/10 px-2 py-1 rounded-md">{totalMemberPop} Members</span>
            <span className="bg-white/10 px-2 py-1 rounded-md">{totalTeacherPop} Shepherds</span>
          </div>
        </div>

        <div className="bg-white rounded-3xl p-6 shadow-sm border border-slate-100 lg:col-span-3 flex flex-col justify-center relative">
          <button
            onClick={() => {
              setEditTargets(data.targets || {});
              setIsTargetModalOpen(true);
            }}
            className="absolute top-6 right-6 p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-colors"
            title="Set Annual Targets"
          >
            <Target size={20} />
          </button>

          <div className="flex items-center justify-between mb-6">
            <div>
              <h3 className="text-lg font-bold text-slate-800">
                Ministry Overview
              </h3>
              <p className="text-slate-500 text-sm">
                {getScopeDisplayLabel(activeBranchId, data.settings?.organization)} ({new Date().getFullYear()})
              </p>
            </div>
            <div className="px-3 py-1 bg-green-50 text-green-700 rounded-full text-xs font-bold mr-10 md:mr-0">
              Live Data
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-8 divide-y md:divide-y-0 md:divide-x divide-slate-100">
            <div className="px-4">
              <p className="text-slate-400 text-xs font-bold uppercase tracking-wider mb-2">
                Avg Attendance
              </p>
              <div className="flex items-baseline gap-2">
                <h2 className="text-4xl font-bold text-slate-800">
                  {totalAvg}
                </h2>
                <span className="text-sm text-slate-400 font-medium">
                  / week
                </span>
              </div>
            </div>
            <div className="px-4 pt-4 md:pt-0">
              <p className="text-slate-400 text-xs font-bold uppercase tracking-wider mb-2">
                WoW Change
              </p>
              <div className="flex items-baseline gap-2">
                <h2
                  className={`text-4xl font-bold flex items-center gap-2 ${globalGrowth >= 0 ? "text-green-600" : "text-rose-500"}`}
                >
                  {globalGrowth > 0 ? "+" : ""}
                  {globalGrowth}%
                </h2>
              </div>
              <p className="text-xs text-slate-400 mt-1">vs prev Sunday</p>
            </div>
            <div className="px-4 pt-4 md:pt-0">
              <p className="text-slate-400 text-xs font-bold uppercase tracking-wider mb-2">
                Retention Rate
              </p>
              <div className="flex items-baseline gap-2">
                <h2
                  className={`text-4xl font-bold ${globalRetention >= 70 ? "text-green-600" : "text-amber-600"}`}
                >
                  {globalRetention}%
                </h2>
              </div>
              <p className="text-xs text-slate-400 mt-1">Avg vs Total Active</p>
            </div>
            <div className="px-4 pt-4 md:pt-0">
              <p className="text-slate-400 text-xs font-bold uppercase tracking-wider mb-2">
                Membership Goal
              </p>
              <div className="flex items-center gap-3">
                <h2 className="text-4xl font-bold text-slate-800">
                  {totalTarget > 0
                    ? Math.round((totalTargetPop / totalTarget) * 100)
                    : 0}
                  %
                </h2>
                <div className="h-2 flex-1 bg-slate-100 rounded-full overflow-hidden flex">
                  <div
                    className="h-full bg-blue-500 rounded-full"
                    style={{
                      width: `${Math.min(100, (totalTargetPop / (totalTarget || 1)) * 100)}%`,
                    }}
                  ></div>
                </div>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Cumulative Target: {totalTarget}
              </p>
            </div>
            <div className="px-4 pt-4 md:pt-0">
              <p className="text-slate-400 text-xs font-bold uppercase tracking-wider mb-2">
                Churches
              </p>
              <div className="flex items-center gap-2">
                {churches.map((c) => (
                  <div
                    key={c}
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white shadow-sm ${c === "UJ" ? "bg-indigo-500" : c === "I" ? "bg-emerald-500" : c === "K" ? "bg-rose-500" : "bg-amber-500"}`}
                  >
                    {c.substring(0, 2)}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </motion.div>

      {globalOutreachStats && (
        <motion.div
          variants={itemVariants}
          className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                <Heart size={20} className="text-pink-500" /> Outreach Impact (YTD)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Dynamic outreach performance across active shepherd assignments
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-indigo-50 text-indigo-700 text-xs font-bold rounded-full border border-indigo-100">
                <Users size={13} className="text-indigo-500" />
                {globalOutreachStats.totalAssignedKids} Children &bull; {globalOutreachStats.activeTeachersCount} Shepherds
              </span>
              <span className="inline-flex items-center gap-1 px-3 py-1 bg-violet-50 text-violet-700 text-xs font-bold rounded-full border border-violet-100">
                ~{globalOutreachStats.avgKidsPerTeacher} children / shepherd
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Visits */}
            <div className="p-4 bg-blue-50/80 rounded-2xl border border-blue-100 flex flex-col justify-between space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-blue-600 uppercase tracking-wider">
                    Visits Done
                  </p>
                  <h4 className="text-2xl font-bold text-slate-800 mt-0.5">
                    {globalOutreachStats.totalVisitsDone}{" "}
                    <span className="text-sm text-slate-400 font-medium">
                      / {globalOutreachStats.visitTarget}
                    </span>
                  </h4>
                </div>
                <div className="h-10 w-10 bg-white rounded-full flex items-center justify-center text-blue-500 shadow-xs">
                  <MapPin size={20} />
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="w-full bg-blue-100/70 h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-blue-600 h-full rounded-full transition-all duration-500"
                    style={{ width: `${globalOutreachStats.visitProgressPct}%` }}
                  />
                </div>
                <div className="flex justify-between items-center text-[11px] font-semibold text-slate-500">
                  <span>{globalOutreachStats.uniqueVisitedKidsCount} of {globalOutreachStats.totalAssignedKids} children reached</span>
                  <span className="text-blue-700 font-bold">{globalOutreachStats.visitProgressPct}% goal</span>
                </div>
              </div>
            </div>

            {/* Calls */}
            <div className="p-4 bg-emerald-50/80 rounded-2xl border border-emerald-100 flex flex-col justify-between space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-emerald-600 uppercase tracking-wider">
                    Calls Reached
                  </p>
                  <h4 className="text-2xl font-bold text-slate-800 mt-0.5">
                    {globalOutreachStats.totalCallsDone}{" "}
                    <span className="text-sm text-slate-400 font-medium">
                      / {globalOutreachStats.callTarget}
                    </span>
                  </h4>
                </div>
                <div className="h-10 w-10 bg-white rounded-full flex items-center justify-center text-emerald-500 shadow-xs">
                  <Phone size={20} />
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="w-full bg-emerald-100/70 h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-emerald-600 h-full rounded-full transition-all duration-500"
                    style={{ width: `${globalOutreachStats.callProgressPct}%` }}
                  />
                </div>
                <div className="flex justify-between items-center text-[11px] font-semibold text-slate-500">
                  <span>{globalOutreachStats.uniqueCalledKidsCount} of {globalOutreachStats.totalAssignedKids} children reached</span>
                  <span className="text-emerald-700 font-bold">{globalOutreachStats.callProgressPct}% goal</span>
                </div>
              </div>
            </div>

            {/* Prayer */}
            <div className="p-4 bg-amber-50/80 rounded-2xl border border-amber-100 flex flex-col justify-between space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-amber-600 uppercase tracking-wider">
                    Prayer Time
                  </p>
                  <h4 className="text-2xl font-bold text-slate-800 mt-0.5">
                    {formatDuration(globalOutreachStats.totalPrayerMins)}{" "}
                    <span className="text-sm text-slate-400 font-medium">
                      / {formatDuration(globalOutreachStats.prayerTargetMins)}
                    </span>
                  </h4>
                </div>
                <div className="h-10 w-10 bg-white rounded-full flex items-center justify-center text-amber-500 shadow-xs">
                  <Hourglass size={20} />
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="w-full bg-amber-100/70 h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-amber-600 h-full rounded-full transition-all duration-500"
                    style={{ width: `${globalOutreachStats.prayerProgressPct}%` }}
                  />
                </div>
                <div className="flex justify-between items-center text-[11px] font-semibold text-slate-500">
                  <span>Dynamic targets update with roster</span>
                  <span className="text-amber-700 font-bold">{globalOutreachStats.prayerProgressPct}% goal</span>
                </div>
              </div>
            </div>
          </div>
        </motion.div>
      )}

      {/* Global Gender Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <motion.div variants={itemVariants} className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100">
          <h3 className="font-bold text-slate-800 flex items-center gap-2 mb-6 text-sm uppercase tracking-wider">
            <Users size={16} className="text-indigo-500" /> Global Demographics
          </h3>
          <div className="grid grid-cols-2 gap-6">
            <div>
              <p className="text-xs font-bold text-slate-500 uppercase mb-3">Members</p>
              <div className="flex flex-col gap-2">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-slate-600">Male</span>
                  <span className="font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded">{globalGenderBreakdown.members.male}</span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-slate-600">Female</span>
                  <span className="font-bold text-pink-600 bg-pink-50 px-2 py-0.5 rounded">{globalGenderBreakdown.members.female}</span>
                </div>
              </div>
            </div>
            <div>
              <p className="text-xs font-bold text-slate-500 uppercase mb-3">Shepherds/Staff</p>
              <div className="flex flex-col gap-2">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-slate-600">Male</span>
                  <span className="font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded">{globalGenderBreakdown.teachers.male}</span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-slate-600">Female</span>
                  <span className="font-bold text-pink-600 bg-pink-50 px-2 py-0.5 rounded">{globalGenderBreakdown.teachers.female}</span>
                </div>
              </div>
            </div>
          </div>
        </motion.div>

        <motion.div variants={itemVariants} className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 flex flex-col justify-between">
          <h3 className="font-bold text-slate-800 flex items-center justify-between gap-2 mb-4 text-sm tracking-tight">
            <div className="flex items-center gap-2 uppercase tracking-wider">
              <Calendar size={16} className="text-emerald-500" /> Recent Attendance
            </div>
          </h3>

          <div className="space-y-4">
            <div>
              <div className="flex justify-between items-center mb-2">
                <span className="text-xs font-bold text-slate-500 uppercase">This Sunday {globalAttendanceBreakdown.latestDateStr ? `(${formatDateDDMMYYYY(globalAttendanceBreakdown.latestDateStr)})` : ''}</span>
                {!globalAttendanceBreakdown.hasLatestRecord && (
                  <span className="text-[10px] font-bold px-2 py-0.5 bg-amber-50 text-amber-600 rounded-full border border-amber-200">Pending</span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-indigo-50/50 rounded-xl p-3 border border-indigo-100 flex flex-col items-center justify-center">
                  <span className="text-2xl font-black text-indigo-600">{globalAttendanceBreakdown.members}</span>
                  <span className="text-[10px] font-bold text-indigo-400 uppercase mt-0.5">Members</span>
                </div>
                <div className="bg-emerald-50/50 rounded-xl p-3 border border-emerald-100 flex flex-col items-center justify-center">
                  <span className="text-2xl font-black text-emerald-600">{globalAttendanceBreakdown.teachers}</span>
                  <span className="text-[10px] font-bold text-emerald-400 uppercase mt-0.5">Shepherds</span>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100">
              <div className="flex justify-between items-center mb-2">
                <span className="text-xs font-bold text-slate-400 uppercase">Last Sunday {globalAttendanceBreakdown.prevDateStr ? `(${formatDateDDMMYYYY(globalAttendanceBreakdown.prevDateStr)})` : ''}</span>
                {!globalAttendanceBreakdown.hasPrevRecord && (
                  <span className="text-[10px] font-bold px-2 py-0.5 bg-slate-50 text-slate-400 rounded-full border border-slate-200">No Record</span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3 opacity-70 grayscale-[0.5]">
                <div className="bg-slate-50 rounded-xl p-2 border border-slate-100 flex justify-between items-center px-4">
                  <span className="text-[10px] font-bold text-slate-500 uppercase mt-0.5">Members</span>
                  <span className="text-lg font-black text-slate-600">{globalAttendanceBreakdown.prevMembers}</span>
                </div>
                <div className="bg-slate-50 rounded-xl p-2 border border-slate-100 flex justify-between items-center px-4">
                  <span className="text-[10px] font-bold text-slate-500 uppercase mt-0.5">Shepherds</span>
                  <span className="text-lg font-black text-slate-600">{globalAttendanceBreakdown.prevTeachers}</span>
                </div>
              </div>
            </div>
          </div>
        </motion.div>
      </div>

      <UpcomingBirthdays
        members={data.members.filter(
          (m) =>
            matchesScope(m, activeBranchId, data.settings?.organization) &&
            [MemberStatus.ACTIVE, MemberStatus.INCONSISTENT, MemberStatus.NOT_ACTIVE].includes(m.status)
        )}
        settings={data.settings}
        showChurchBadge
      />

      <EarlyWarningRadarCard
        data={data}
        activeChurch="CM"
        activeBranchId={activeBranchId}
        currentUser={currentUser}
      />

      {currentUser && (
        <HumanIntelligenceDashboardSection
          data={data}
          activeChurch="CM"
          activeBranchId={activeBranchId}
          currentUser={currentUser}
        />
      )}

      {totalPop === 0 && totalAvg === 0 && (
        <motion.div
          variants={itemVariants}
          className="p-8 bg-slate-50 border border-dashed border-slate-200 rounded-3xl text-center my-4"
        >
          <div className="w-12 h-12 bg-slate-100 text-slate-400 rounded-2xl flex items-center justify-center mx-auto mb-3">
            <MapPin size={24} />
          </div>
          <h4 className="text-base font-bold text-slate-800">
            No Records Found for {getScopeDisplayLabel(activeBranchId, data.settings?.organization)}
          </h4>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto font-medium">
            There are currently no active members or attendance logs associated with this scope. Select another branch or zone from the top switcher to view records.
          </p>
        </motion.div>
      )}

      <motion.div
        variants={itemVariants}
        className="grid grid-cols-1 md:grid-cols-2 gap-4"
      >
        {churchStats.map((stat) => (
          <div
            key={stat.church}
            className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 hover:shadow-lg transition-all duration-300 group"
          >
            <div className="flex justify-between items-start mb-6">
              <div className="flex items-center gap-4">
                <div
                  className={`w-12 h-12 rounded-2xl flex items-center justify-center text-white font-bold text-lg shadow-md group-hover:scale-105 transition-transform
                                    ${stat.church === "UJ"
                      ? "bg-indigo-600 shadow-indigo-200"
                      : stat.church === "I"
                        ? "bg-emerald-500 shadow-emerald-200"
                        : stat.church === "K"
                          ? "bg-rose-500 shadow-rose-200"
                          : "bg-amber-500 shadow-amber-200"
                    }
                                `}
                >
                  {stat.church.substring(0, 2)}
                </div>
                <div>
                  <h3 className="text-xl font-bold text-slate-800">
                    {stat.church}
                  </h3>
                  <p className="text-sm text-slate-500 font-medium">
                    {stat.population} Active Members
                  </p>
                  <p className="text-[10px] text-slate-400 font-medium uppercase mt-0.5">
                    {stat.memberPop} M • {!isFnfCombined(data.settings) ? `${stat.firstTimersPop} FT • ${stat.fnfPop} FNF` : `${stat.fnfPop} FNF`} • {stat.teacherPop} S
                  </p>
                </div>
              </div>
              <div
                className={`flex flex-col items-end ${stat.isPending ? "text-amber-600" : (stat.growth !== null && stat.growth >= 0) ? "text-green-600" : "text-rose-600"}`}
              >
                <div className="text-right">
                  <span className="text-xs text-slate-400 font-bold uppercase block">
                    This Sunday
                  </span>
                  {stat.isPending ? (
                    <div>
                      <div className="flex items-center justify-end gap-1.5 mt-0.5">
                        <span className="text-2xl font-bold text-slate-400">0</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-700 border border-amber-200 uppercase tracking-wide">
                          Pending
                        </span>
                      </div>
                      <div className="text-[10px] font-semibold text-amber-600/80 mt-1">
                        Awaiting check-in
                      </div>
                    </div>
                  ) : (
                    <div>
                      <span className="text-2xl font-bold">
                        {stat.lastAttendance}
                      </span>
                      <div className="text-[10px] font-medium text-slate-400 uppercase mt-1">
                        {stat.lastMemberAttendance} M • {stat.lastTeacherAttendance} S
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Target Progress Bar */}
            <div className="space-y-3">
              <div>
                <div className="flex justify-between text-xs font-bold text-slate-500 mb-1">
                  <span>Membership Goal</span>
                  <span>
                    {stat.population} / {stat.target}
                  </span>
                </div>
                <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${stat.church === "UJ" ? "bg-indigo-500" : stat.church === "I" ? "bg-emerald-500" : stat.church === "K" ? "bg-rose-500" : "bg-amber-500"}`}
                    style={{
                      width: `${Math.min(100, (stat.population / (stat.target || 1)) * 100)}%`,
                    }}
                  ></div>
                </div>
              </div>

              {/* Gender Breakdown */}
              {stat.genderData && (
                <div className="pt-3 border-t border-slate-100 mt-3 flex items-center justify-between text-xs font-bold">
                  {stat.genderData.map(g => {
                    const total = stat.genderData.reduce((a, b) => a + b.value, 0);
                    const percent = total > 0 ? Math.round((g.value / total) * 100) : 0;
                    return (
                      <div key={g.name} className="flex flex-col items-center">
                        <span className="text-slate-400 mb-0.5">{g.name === "Unassigned" ? "Un" : g.name}</span>
                        <span className={`px-2 py-0.5 rounded-md ${g.name === "Male" ? "bg-blue-50 text-blue-600" : g.name === "Female" ? "bg-pink-50 text-pink-600" : "bg-slate-100 text-slate-600"}`}>
                          {g.value} ({percent}%)
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ))}
      </motion.div>

      {/* Target Modal */}
      {isTargetModalOpen && (
        <ModalPortal onClose={() => setIsTargetModalOpen(false)}>
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-100 w-full max-w-sm max-h-[90dvh] overflow-y-auto p-6 animate-in zoom-in-95">
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-xl font-bold text-slate-800">
                Set Membership Targets
              </h3>
              <button
                onClick={() => setIsTargetModalOpen(false)}
                className="p-2 hover:bg-slate-100 rounded-full text-slate-400"
              >
                <X size={20} />
              </button>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              Enter the target number of ACTIVE members + FNF for each church.
            </p>
            <div className="space-y-4">
              {churches.map((c) => (
                <div key={c} className="flex items-center gap-4">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center text-white font-bold text-sm shadow-sm
                                        ${c === "UJ"
                        ? "bg-indigo-600"
                        : c === "I"
                          ? "bg-emerald-500"
                          : c === "K"
                            ? "bg-rose-500"
                            : "bg-amber-500"
                      }
                                    `}
                  >
                    {c.substring(0, 2)}
                  </div>
                  <div className="flex-1">
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">
                      {c} Target
                    </label>
                    <SmoothNumberInput
                      min={0}
                      max={10000}
                      fallback={0}
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg font-bold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                      value={editTargets[c] ?? 0}
                      onChange={(val) =>
                        setEditTargets({
                          ...editTargets,
                          [c]: val,
                        })
                      }
                    />
                  </div>
                </div>
              ))}
            </div>
            <button
              onClick={handleSaveTargets}
              className="w-full mt-6 py-3 bg-indigo-600 text-white font-bold rounded-xl shadow-lg shadow-indigo-200 hover:shadow-xl hover:bg-indigo-700 transition-all active:scale-95 flex items-center justify-center gap-2"
            >
              <Save size={18} /> Save Targets
            </button>
          </div>
        </ModalPortal>
      )}
    </motion.div>
  );
};

const EarlyWarningRadarCard: React.FC<{
  data: AppData;
  activeChurch: string;
  activeBranchId?: string;
  currentUser?: Member | null;
}> = ({ data, activeChurch, activeBranchId, currentUser }) => {
  const [selectedAlert, setSelectedAlert] = useState<RetentionRiskAlert | null>(null);
  const alerts = useMemo(
    () =>
      computeRetentionRadarAlerts({
        data,
        activeChurch,
        activeBranchId,
        currentUser,
      }),
    [data, activeChurch, activeBranchId, currentUser],
  );

  if (alerts.length === 0) return null;

  const highCount = alerts.filter((a) => a.priority === "HIGH").length;
  const medCount = alerts.filter((a) => a.priority === "MEDIUM").length;
  const watchCount = alerts.filter((a) => a.priority === "WATCH").length;
  const topThree = alerts.slice(0, 3);

  return (
    <>
      <motion.div
        variants={itemVariants}
        className="bg-white p-5 sm:p-6 rounded-3xl shadow-sm border border-amber-200/80 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5">
            <div className="p-2 rounded-xl bg-amber-50 text-amber-600 border border-amber-200/70 shrink-0">
              <Activity size={18} />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                Early-Warning Retention Radar ({alerts.length})
              </h3>
              <p className="text-xs text-slate-500">
                Children showing early drop-off signals who need proactive follow-up before Sunday.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {highCount > 0 && (
              <span className="px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200">
                High: {highCount}
              </span>
            )}
            {medCount > 0 && (
              <span className="px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-amber-50 text-amber-700 border border-amber-200">
                Medium: {medCount}
              </span>
            )}
            {watchCount > 0 && (
              <span className="px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-sky-50 text-sky-700 border border-sky-200">
                Watch: {watchCount}
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {topThree.map((alert) => {
            const badgeStyle =
              alert.priority === "HIGH"
                ? "bg-rose-50 text-rose-700 border-rose-200"
                : alert.priority === "MEDIUM"
                  ? "bg-amber-50 text-amber-700 border-amber-200"
                  : "bg-sky-50 text-sky-700 border-sky-200";
            return (
              <div
                key={alert.member.id}
                className="p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200/70 flex flex-col justify-between gap-2.5"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-xs sm:text-sm text-slate-900 truncate">
                      {alert.member.name}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase border shrink-0 ${badgeStyle}`}>
                      {alert.priority}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 font-medium">
                    {alert.member.assignedChurch ? `${alert.member.assignedChurch} Church · ` : ""}
                    {alert.assignedShepherdName}
                  </div>
                  <div className="text-[11px] font-semibold text-slate-700 flex items-start gap-1.5">
                    <AlertCircle size={13} className="text-amber-500 shrink-0 mt-0.5" />
                    <span className="leading-snug">{alert.signals[0]?.label}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedAlert(alert)}
                  className="w-full py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors flex items-center justify-center gap-1.5"
                >
                  <MessageSquare size={13} />
                  <span>Draft Check-In</span>
                </button>
              </div>
            );
          })}
        </div>

        {alerts.length > 3 && (
          <p className="text-[11px] font-semibold text-slate-500">
            Showing top 3 of {alerts.length} flagged children. Open Outreach → Radar to view all.
          </p>
        )}
      </motion.div>

      <PastoralMessageDrafterModal
        isOpen={Boolean(selectedAlert)}
        onClose={() => setSelectedAlert(null)}
        member={selectedAlert?.member || null}
        shepherdName={currentUser ? formatMemberDisplayName(currentUser) : "Children's Ministry Team"}
        initialScenario={selectedAlert?.defaultScenario}
        missedCount={selectedAlert?.consecutiveMissedSundays}
        siblingNames={selectedAlert?.siblingNames}
      />
    </>
  );
};

const UpcomingBirthdays: React.FC<{
  members: Member[];
  settings?: AppSettings;
  showChurchBadge?: boolean;
}> = ({ members, settings, showChurchBadge = false }) => {
  const birthdaysThisWeek = useMemo(() => {
    return members.filter((m) => isBirthdayThisWeek(m.birthDate)).sort((a, b) => {
      const dateA = extractBirthMonthDay(a.birthDate);
      const dateB = extractBirthMonthDay(b.birthDate);
      if (!dateA || !dateB) return 0;
      if (dateA.month !== dateB.month) return dateA.month - dateB.month;
      return dateA.day - dateB.day;
    });
  }, [members]);

  if (birthdaysThisWeek.length === 0) return null;

  return (
    <motion.div variants={itemVariants} className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100">
      <h3 className="font-bold text-slate-800 flex items-center gap-2 mb-6 text-sm uppercase tracking-wider">
        <PartyPopper size={16} className="text-pink-500" /> Upcoming Birthdays (This Week • {birthdaysThisWeek.length})
      </h3>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {birthdaysThisWeek.map((member) => (
          <div key={member.id} className="flex items-center gap-4 p-4 rounded-2xl bg-pink-50/50 border border-pink-100/50">
            <div className="h-10 w-10 bg-pink-100 text-pink-600 rounded-full flex items-center justify-center shrink-0">
              <Gift size={20} />
            </div>
            <div className="flex-1 min-w-0">
              <h4 className="font-bold text-slate-800 truncate">{member.name}</h4>
              <p className="text-xs font-medium text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                <Calendar size={12} />
                <span>{member.birthDate}</span>
                {showChurchBadge && member.assignedChurch && (
                  <span className="text-[10px] bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-100 text-indigo-700 uppercase font-extrabold">
                    {member.assignedChurch}
                  </span>
                )}
                <span className="text-[10px] bg-white px-2 py-0.5 rounded-full border border-pink-100 text-pink-500 uppercase tracking-wider font-bold">
                  {isVisitorMember(member, settings) ? "First Timer" : isFnfMember(member, settings) ? "FNF" : member.type}
                </span>
              </p>
            </div>
          </div>
        ))}
      </div>
    </motion.div>
  );
};

// --- CHURCH DASHBOARD ---
const ChurchDashboard: React.FC<{
  data: AppData;
  activeChurch: Church;
  currentUser: Member;
  activeBranchId?: string;
}> = ({
  data,
  activeChurch,
  currentUser,
  activeBranchId,
}) => {
    const isAdmin = ["ADMIN", "SUPER_ADMIN", "ZONAL_HEAD"].includes(
      currentUser.role || "",
    );
    // ... existing stats calculation ...
    const isTeacherUser = currentUser.type === MemberType.TEACHER || ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(currentUser.type) || (currentUser.role && currentUser.role !== "NONE");

    const teacherSummary = useMemo(() => {
      let completedPrayers = 0;
      let completedVisits = 0;
      let divisionTarget = 0;

      if (isTeacherUser) {
        const divisions = calculateChurchDivisions(data.members, [activeChurch], activeBranchId);
        const myDiv = divisions[activeChurch];
        if (myDiv) {
          const myAssignment = myDiv.assignments.find(a => a.teacher.id === currentUser.id);
          if (myAssignment) {
            divisionTarget = myAssignment.members.length;
            const assignedIds = new Set(myAssignment.members.map(m => m.id));
            const todayStr = new Date().toISOString().split("T")[0];

            completedPrayers = (data.prayerSchedule || []).filter(s =>
              s.isCompleted &&
              s.date === todayStr &&
              s.assignedMemberIds?.some(id => assignedIds.has(id))
            ).length;

            completedVisits = (data.outreachSessions || []).filter(s =>
              s.status === "COMPLETED" &&
              (s.sessionType === "VISIT" || !s.sessionType) &&
              s.date === todayStr &&
              s.assignedMemberIds?.some(id => assignedIds.has(id))
            ).length;
          }
        }
      }
      return { completedPrayers, completedVisits, divisionTarget };
    }, [data.members, data.prayerSchedule, data.outreachSessions, activeChurch, currentUser, isTeacherUser]);

    const stats = useMemo(() => {
      // ... (existing code for population, members, attendance) ...
      const membersInChurch = data.members.filter(
        (m) =>
          m.assignedChurch === activeChurch &&
          matchesScope(m, activeBranchId, data.settings?.organization) &&
          [MemberStatus.ACTIVE, MemberStatus.INCONSISTENT, MemberStatus.NOT_ACTIVE].includes(m.status) &&
          (m.type === MemberType.MEMBER ||
            isFnfMember(m, data.settings) ||
            isVisitorMember(m, data.settings) ||
            ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) ||
            m.type === MemberType.TEACHER),
      );
      const population = membersInChurch.length;

      let memberPop = 0;
      let fnfPop = 0;
      let firstTimersPop = 0;
      let teacherPop = 0;
      membersInChurch.forEach(m => {
        if (m.type === MemberType.TEACHER || ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) || (m.role && m.role !== "NONE")) {
          teacherPop++;
        } else if (isVisitorMember(m, data.settings)) {
          firstTimersPop++;
        } else if (isFnfMember(m, data.settings)) {
          fnfPop++;
        } else {
          memberPop++;
        }
      });

      const members = data.members.filter(
        (m) =>
          m.assignedChurch === activeChurch &&
          matchesScope(m, activeBranchId, data.settings?.organization) &&
          [MemberStatus.ACTIVE, MemberStatus.INCONSISTENT, MemberStatus.NOT_ACTIVE].includes(m.status),
      );
      const kids = members;
      const attendance = data.attendance
        .filter((r) => isSundayAttendance(r) && r.churchId === activeChurch && matchesScope(r, activeBranchId, data.settings?.organization, data.members))
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

      const getCount = (r: any) =>
        r.presentMemberIds.filter((id: string) => {
          const m = data.members.find((mem) => mem.id === id);
          return !!m;
        }).length;

      const last5 = attendance.slice(-5).map((r, i) => {
        const count = getCount(r);
        const date = formatDateDDMMYYYY(r.date);
        let growth = 0;
        const originalIndex = attendance.indexOf(r);
        if (originalIndex > 0) {
          const prevRecord = attendance[originalIndex - 1];
          const prevCount = getCount(prevRecord);
          growth =
            prevCount === 0
              ? count > 0
                ? 100
                : 0
              : Math.round(((count - prevCount) / prevCount) * 100);
        }
        return { name: date, count, growth };
      });

      const avg = last5.length
        ? Math.round(
          last5.reduce((acc, curr) => acc + curr.count, 0) / last5.length,
        )
        : 0;
      const now = new Date();
      const isSundayToday = now.getDay() === 0;
      const currentSunday = new Date(now);
      currentSunday.setDate(now.getDate() - now.getDay());
      const currentSundayStr = currentSunday.toISOString().split("T")[0];
      const todayYear = now.getFullYear();
      const todayMonth = String(now.getMonth() + 1).padStart(2, "0");
      const todayDay = String(now.getDate()).padStart(2, "0");
      const localTodayStr = `${todayYear}-${todayMonth}-${todayDay}`;

      const churchAttendance = attendance;
      const hasTodayAttendance = churchAttendance.some(
        (r) => r.date === currentSundayStr || r.date === localTodayStr
      );
      const isPendingToday = isSundayToday && !hasTodayAttendance;

      let lastAtt = 0;
      let lastMemberAttendance = 0;
      let lastTeacherAttendance = 0;

      if (isPendingToday) {
        lastAtt = 0;
        lastMemberAttendance = 0;
        lastTeacherAttendance = 0;
      } else if (attendance.length > 0) {
        lastAtt = last5.length > 0 ? last5[last5.length - 1].count : 0;
        const lastRec = attendance[attendance.length - 1];
        lastRec.presentMemberIds.forEach(id => {
          const m = data.members.find(mem => mem.id === id);
          if (m) {
            if (m.type === MemberType.TEACHER || ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) || (m.role && m.role !== "NONE")) {
              lastTeacherAttendance++;
            } else {
              lastMemberAttendance++;
            }
          }
        });
      }

      const trend = (!isPendingToday && avg > 0) ? Math.round(((lastAtt - avg) / avg) * 100) : 0;
      const target = data.targets?.[activeChurch] || 0;
      const retention = population > 0 ? Math.round((avg / population) * 100) : 0;

      // Pastoral shepherd coverage accounting for this active church
      const churchKids = membersInChurch.filter(
        (m) =>
          m.type !== MemberType.TEACHER &&
          !["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) &&
          (!m.role || m.role === "NONE")
      );
      const assignedKidsCount = churchKids.filter((m) => !!m.assignedTeacherId).length;
      const unassignedKidsCount = churchKids.length - assignedKidsCount;
      const shepherdCoverage = churchKids.length > 0 ? Math.round((assignedKidsCount / churchKids.length) * 100) : 0;
      const avgKidsPerShepherd = teacherPop > 0 ? (assignedKidsCount / teacherPop).toFixed(1) : "0";

      return {
        totalMembers: population,
        memberPop,
        fnfPop,
        firstTimersPop,
        teacherPop,
        churchKidsCount: churchKids.length,
        assignedKidsCount,
        unassignedKidsCount,
        shepherdCoverage,
        avgKidsPerShepherd,
        avgAttendance: avg,
        lastAttendance: lastAtt,
        lastMemberAttendance,
        lastTeacherAttendance,
        trendData: last5,
        trend,
        isPending: isPendingToday,
        target,
        retention,
      };
    }, [data, activeChurch, activeBranchId]);

    // Active Church Specific Outreach Stats
    const outreachStats = useMemo(() => {
      const isOutreachEnabled = data.settings.features?.[activeChurch]?.outreach ?? false;
      if (!isOutreachEnabled) return null;

      // Calculate church division for this church respecting current activeBranchId
      const divisions = calculateChurchDivisions(data.members, [activeChurch], activeBranchId);
      const churchDiv = divisions[activeChurch];

      const isTeacherUser = !isAdmin &&
        (currentUser.type === MemberType.TEACHER || currentUser.role === "TEACHER" || currentUser.type === MemberType.HELPER) &&
        currentUser.role !== "BRANCH_COORDINATOR" && currentUser.role !== "ZONAL_HEAD" && currentUser.role !== "DIRECTORATE_HEAD";

      let assignedKids: Member[] = [];
      let isTeacherView = false;
      let myAssignment: any = null;

      if (isTeacherUser && churchDiv) {
        myAssignment = churchDiv.assignments.find((a) => a.teacher.id === currentUser.id);
        if (myAssignment) {
          assignedKids = myAssignment.members;
          isTeacherView = true;
        }
      }

      if (!isTeacherView) {
        if (churchDiv) {
          assignedKids = churchDiv.assignments.flatMap((a) => a.members);
        } else {
          assignedKids = data.members.filter(
            (m) =>
              m.assignedChurch === activeChurch &&
              matchesScope(m, activeBranchId, data.settings?.organization) &&
              (m.type === MemberType.MEMBER || isFnfMember(m, data.settings) || isVisitorMember(m, data.settings)) &&
              ["Active", "Inconsistent", "Not Active"].includes(m.status)
          );
        }
      }

      const assignedCount = assignedKids.length;
      const assignedKidIds = new Set(assignedKids.map((m) => m.id));

      const totalEligibleTeachers = churchDiv?.eligibleTeachers.length || 0;
      const avgKidsPerTeacher = churchDiv?.membersPerTeacherAvg || (totalEligibleTeachers > 0 ? (assignedCount / totalEligibleTeachers).toFixed(1) : "0");

      // Dynamic targets scale directly with the current assigned count per teacher
      const visitTarget = assignedCount * 2; // 2 visits per kid per year
      const callTarget = assignedCount * 4; // 4 calls per kid per year
      const prayerTargetMins = (isTeacherView ? 1 : totalEligibleTeachers || 1) * 5 * 52 * 30; // 5 days * 52 weeks * 30 mins

      const currentYear = new Date().getFullYear();
      const visitedKidsSet = new Set<string>();
      const calledKidsSet = new Set<string>();

      const totalVisitsDone = (data.outreachSessions || [])
        .filter(
          (s) =>
            s.status === "COMPLETED" &&
            s.sessionType !== "CALL" &&
            new Date(s.date).getFullYear() === currentYear,
        )
        .reduce((acc, s) => {
          const validVisits = (s.visitedMemberIds || []).filter((id) => {
            if (assignedKidIds.has(id)) {
              visitedKidsSet.add(id);
              return true;
            }
            return false;
          }).length;
          return acc + validVisits;
        }, 0);

      const totalCallsDone = (data.outreachSessions || [])
        .filter(
          (s) =>
            s.status === "COMPLETED" &&
            s.sessionType === "CALL" &&
            s.outcome === "REACHED" &&
            new Date(s.date).getFullYear() === currentYear,
        )
        .reduce((acc, s) => {
          const validCalls = (s.visitedMemberIds || []).filter((id) => {
            if (assignedKidIds.has(id)) {
              calledKidsSet.add(id);
              return true;
            }
            return false;
          }).length;
          return acc + validCalls;
        }, 0);

      const totalPrayerMins = (data.prayerSchedule || [])
        .filter(
          (s) =>
            s.isCompleted &&
            new Date(s.date).getFullYear() === currentYear,
        )
        .reduce((acc, s) => {
          const matches =
            (s.assignedMemberIds || []).some((id) => assignedKidIds.has(id)) ||
            (s.teacherId && isTeacherView && s.teacherId === currentUser.id);
          if (matches) {
            return acc + (s.durationMins !== undefined && s.durationMins !== null ? Number(s.durationMins) : 30);
          }
          return acc;
        }, 0);

      const uniqueVisitedKidsCount = visitedKidsSet.size;
      const uniqueCalledKidsCount = calledKidsSet.size;
      const visitProgressPct = visitTarget > 0 ? Math.min(100, Math.round((totalVisitsDone / visitTarget) * 100)) : 0;
      const callProgressPct = callTarget > 0 ? Math.min(100, Math.round((totalCallsDone / callTarget) * 100)) : 0;
      const prayerProgressPct = prayerTargetMins > 0 ? Math.min(100, Math.round((totalPrayerMins / prayerTargetMins) * 100)) : 0;

      return {
        isTeacherView,
        assignedCount,
        totalChurchKids: assignedCount,
        totalEligibleTeachers,
        avgKidsPerTeacher,
        visitTarget,
        totalVisitsDone,
        uniqueVisitedKidsCount,
        visitProgressPct,
        callTarget,
        totalCallsDone,
        uniqueCalledKidsCount,
        callProgressPct,
        prayerTargetMins,
        totalPrayerMins,
        prayerProgressPct,
      };
    }, [data, activeChurch, activeBranchId, currentUser, isAdmin]);

    const { churchGenderBreakdown, churchAttendanceBreakdown, statusBreakdown } = useMemo(() => {
      let maleMembers = 0, femaleMembers = 0;
      let maleTeachers = 0, femaleTeachers = 0;

      const statuses = {
        active: 0,
        inconsistent: 0,
        notActive: 0,
        fnf: 0,
        firstTimers: 0,
      };

      data.members.forEach(m => {
        if (m.assignedChurch === activeChurch && m.status !== MemberStatus.ARCHIVED) {
          if (m.type === MemberType.MEMBER) {
            if (m.status === MemberStatus.ACTIVE) statuses.active++;
            else if (m.status === MemberStatus.INCONSISTENT) statuses.inconsistent++;
            else if (m.status === MemberStatus.NOT_ACTIVE) statuses.notActive++;
          } else if (isVisitorMember(m, data.settings)) {
            statuses.firstTimers++;
          } else if (isFnfMember(m, data.settings)) {
            statuses.fnf++;
          }

          if ([MemberStatus.ACTIVE, MemberStatus.INCONSISTENT, MemberStatus.NOT_ACTIVE].includes(m.status)) {
            const isTeacher = m.type === MemberType.TEACHER || ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) || (m.role && m.role !== "NONE");
            if (isTeacher) {
              if (m.gender === "MALE") maleTeachers++;
              else if (m.gender === "FEMALE") femaleTeachers++;
            } else {
              if (m.gender === "MALE") maleMembers++;
              else if (m.gender === "FEMALE") femaleMembers++;
            }
          }
        }
      });

      let memberAttendance = 0;
      let teacherAttendance = 0;
      let prevMemberAttendance = 0;
      let prevTeacherAttendance = 0;

      const today = new Date();
      const isTodaySunday = today.getDay() === 0;

      const currentSunday = new Date(today);
      currentSunday.setDate(today.getDate() - today.getDay());
      const latestDateStr = currentSunday.toISOString().split("T")[0];

      const prevSunday = new Date(currentSunday);
      prevSunday.setDate(currentSunday.getDate() - 7);
      const prevDateStr = prevSunday.toISOString().split("T")[0];

      const churchAttendance = data.attendance.filter(r => isSundayAttendance(r) && r.churchId === activeChurch && matchesScope(r, activeBranchId, data.settings?.organization, data.members));
      const datesWithRecords = [...new Set(churchAttendance.map(r => r.date))].sort((a, b) => new Date(b).getTime() - new Date(a).getTime());

      let hasLatestRecord = false;
      let effectiveLatestDate = latestDateStr;
      let effectivePrevDate = prevDateStr;

      if (isTodaySunday) {
        const hasTodayRecord = churchAttendance.some(r => r.date === latestDateStr);
        if (hasTodayRecord) {
          hasLatestRecord = true;
          effectiveLatestDate = latestDateStr;
          effectivePrevDate = churchAttendance.some(r => r.date === prevDateStr)
            ? prevDateStr
            : (datesWithRecords.find(d => d !== latestDateStr) || prevDateStr);
        } else {
          // It is Sunday, but no attendance recorded yet today:
          // Keep hasLatestRecord as false (shows Pending badge) and figures at 0
          hasLatestRecord = false;
          effectiveLatestDate = latestDateStr;
          // Last Sunday points to previous recorded Sunday or calendar previous Sunday
          effectivePrevDate = churchAttendance.some(r => r.date === prevDateStr)
            ? prevDateStr
            : (datesWithRecords[0] || prevDateStr);
        }
      } else {
        effectiveLatestDate = churchAttendance.some(r => r.date === latestDateStr) ? latestDateStr : (datesWithRecords[0] || latestDateStr);
        effectivePrevDate = churchAttendance.some(r => r.date === prevDateStr)
          ? prevDateStr
          : (datesWithRecords.filter(d => d !== effectiveLatestDate)[0] || prevDateStr);
        hasLatestRecord = churchAttendance.some(r => r.date === effectiveLatestDate);
      }

      const hasPrevRecord = churchAttendance.some(r => r.date === effectivePrevDate);

      if (hasLatestRecord) {
        const latestRecords = churchAttendance.filter(r => r.date === effectiveLatestDate);
        latestRecords.forEach(r => {
          r.presentMemberIds.forEach(id => {
            const m = data.members.find(mem => mem.id === id);
            if (m) {
              const isTeacher = m.type === MemberType.TEACHER || ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) || (m.role && m.role !== "NONE");
              if (isTeacher) teacherAttendance++;
              else memberAttendance++;
            }
          });
        });
      }

      const prevRecords = churchAttendance.filter(r => r.date === effectivePrevDate);
      prevRecords.forEach(r => {
        r.presentMemberIds.forEach(id => {
          const m = data.members.find(mem => mem.id === id);
          if (m) {
            const isTeacher = m.type === MemberType.TEACHER || ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"].includes(m.type) || (m.role && m.role !== "NONE");
            if (isTeacher) prevTeacherAttendance++;
            else prevMemberAttendance++;
          }
        });
      });

      return {
        churchGenderBreakdown: {
          members: { male: maleMembers, female: femaleMembers },
          teachers: { male: maleTeachers, female: femaleTeachers }
        },
        statusBreakdown: statuses,
        churchAttendanceBreakdown: {
          members: memberAttendance,
          teachers: teacherAttendance,
          prevMembers: prevMemberAttendance,
          prevTeachers: prevTeacherAttendance,
          latestDateStr: effectiveLatestDate,
          prevDateStr: effectivePrevDate,
          hasLatestRecord,
          hasPrevRecord,
        }
      };
    }, [data.members, data.attendance, activeChurch, data.settings]);

    const dynamicTips = useMemo(() => {
      const tips: { id: number; text: string; action?: string; icon?: any }[] = [];

      // 1. Attendance Trend
      const curAtt = churchAttendanceBreakdown.members;
      const prevAtt = churchAttendanceBreakdown.prevMembers;
      const isSundayToday = new Date().getDay() === 0;

      if (isSundayToday && !churchAttendanceBreakdown.hasLatestRecord) {
        tips.push({
          id: tips.length + 1,
          text: "Today's Sunday attendance is pending. Awaiting service check-in.",
          action: "Open Attendance Taker to record today's attendance."
        });
      } else if (churchAttendanceBreakdown.hasLatestRecord && churchAttendanceBreakdown.hasPrevRecord) {
        if (curAtt > prevAtt) {
          tips.push({
            id: tips.length + 1,
            text: `Attendance is UP! You had ${curAtt} children last Sunday vs ${prevAtt} the week before.`,
            action: "Keep up the momentum and gamify early arrivals!"
          });
        } else if (curAtt < prevAtt) {
          tips.push({
            id: tips.length + 1,
            text: `Attendance dipped slightly (${curAtt} vs ${prevAtt} last week).`,
            action: "Check the Outreach Hub to see who was missing and follow up."
          });
        } else {
          tips.push({
            id: tips.length + 1,
            text: `Attendance was steady at ${curAtt} children last Sunday.`,
            action: "A great foundation! Look for ways to invite new FNFs."
          });
        }
      } else if (churchAttendanceBreakdown.hasLatestRecord) {
        tips.push({
          id: tips.length + 1,
          text: `You recorded ${curAtt} members present last Sunday.`,
          action: "Make sure all absent members are followed up with."
        });
      }

      // 2. Un-converted FNFs / First Timers
      if (!isFnfCombined(data.settings)) {
        if (statusBreakdown.firstTimers > 0) {
          tips.push({
            id: tips.length + 1,
            text: `You have ${statusBreakdown.firstTimers} First Timer(s) recorded in directory.`,
            action: "Engage your First Timers with welcoming outreach to transition them into regular church family.",
          });
        }
        if (statusBreakdown.fnf > 0) {
          tips.push({
            id: tips.length + 1,
            text: `You have ${statusBreakdown.fnf} FNF(s) recorded in directory.`,
            action: "Reach out to your regular FNFs and encourage continuous participation.",
          });
        }
      } else if (statusBreakdown.fnf > 0) {
        tips.push({
          id: tips.length + 1,
          text: `You have ${statusBreakdown.fnf} FNF(s) recorded in directory.`,
          action: "Visit the Outreach Hub to easily promote them to full members."
        });
      }

      // 3. Inconsistent/Not Active follow-ups
      const atRiskCount = statusBreakdown.inconsistent + statusBreakdown.notActive;
      if (atRiskCount > 0) {
        tips.push({
          id: tips.length + 1,
          text: `${atRiskCount} member(s) are currently marked as Inconsistent or Not Active.`,
          action: "Use the 1-click calls in the Outreach Hub to check in on them."
        });
      }

      // 4. Birthdays This Week
      const bdayCount = data.members.filter(
        (m) =>
          m.assignedChurch === activeChurch &&
          matchesScope(m, activeBranchId, data.settings?.organization) &&
          m.status !== MemberStatus.ARCHIVED &&
          isBirthdayThisWeek(m.birthDate)
      ).length;
      if (bdayCount > 0) {
        tips.push({
          id: tips.length + 1,
          text: `${bdayCount} member${bdayCount > 1 ? 's have' : ' has a'} birthday this week!`,
          action: "Wish them a Happy Birthday! Find them in the People Hub."
        });
      }

      // Fallbacks if not enough tips
      if (tips.length === 0) {
        tips.push({ id: 1, text: "Great job! All your members are active.", action: "Use the Punctual toggle for early arrivals to gamify the experience." });
      }
      if (tips.length < 2) {
        tips.push({ id: tips.length + 1, text: "Ensure accurate tracking.", action: "Mark new FNFs to track friends and family outreach." });
      }
      if (tips.length < 3) {
        tips.push({ id: tips.length + 1, text: "Keep members engaged.", action: "Regularly check the Outreach Hub to schedule visits and calls." });
      }

      return tips.slice(0, 3);
    }, [data.members, activeChurch, churchAttendanceBreakdown, statusBreakdown]);

    return (
      <motion.div
        className="space-y-6"
        variants={containerVariants}
        initial="hidden"
        animate="show"
      >
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <motion.div variants={itemVariants} className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100">
            <h3 className="font-bold text-slate-800 flex items-center gap-2 mb-6 text-sm uppercase tracking-wider">
              <Users size={16} className="text-indigo-500" /> Demographics ({activeChurch})
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              <div>
                <p className="text-xs font-bold text-slate-500 uppercase mb-3">Gender</p>
                <div className="flex flex-col gap-2">
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-slate-600">Male Members</span>
                    <span className="font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded">{churchGenderBreakdown.members.male}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-slate-600">Female Members</span>
                    <span className="font-bold text-pink-600 bg-pink-50 px-2 py-0.5 rounded">{churchGenderBreakdown.members.female}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm border-t border-slate-50 pt-2 mt-1">
                    <span className="text-slate-600">Male Shepherds</span>
                    <span className="font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded">{churchGenderBreakdown.teachers.male}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-slate-600">Female Shepherds</span>
                    <span className="font-bold text-pink-600 bg-pink-50 px-2 py-0.5 rounded">{churchGenderBreakdown.teachers.female}</span>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-2">
                <p className="text-xs font-bold text-slate-500 uppercase mb-3">Status Breakdown</p>
                <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                  <div className="flex justify-between items-center text-sm bg-slate-50 p-1.5 rounded-lg">
                    <span className="text-slate-600 font-medium">Active</span>
                    <span className="font-bold text-slate-800">{statusBreakdown.active}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm bg-slate-50 p-1.5 rounded-lg">
                    <span className="text-slate-600 font-medium">Inconsistent</span>
                    <span className="font-bold text-rose-600">{statusBreakdown.inconsistent}</span>
                  </div>
                  <div className="flex justify-between items-center text-sm bg-slate-50 p-1.5 rounded-lg">
                    <span className="text-slate-600 font-medium">Not Active</span>
                    <span className="font-bold text-amber-600">{statusBreakdown.notActive}</span>
                  </div>
                  {!isFnfCombined(data.settings) ? (
                    <>
                      <div className="flex justify-between items-center text-sm bg-cyan-50/70 p-1.5 rounded-lg border border-cyan-200/60">
                        <span className="text-cyan-800 font-medium">First Timers</span>
                        <span className="font-bold text-cyan-900 bg-cyan-100 px-2 py-0.5 rounded">{statusBreakdown.firstTimers}</span>
                      </div>
                      <div className="flex justify-between items-center text-sm bg-teal-50/70 p-1.5 rounded-lg border border-teal-200/60">
                        <span className="text-teal-800 font-medium">FNFs</span>
                        <span className="font-bold text-teal-900 bg-teal-100 px-2 py-0.5 rounded">{statusBreakdown.fnf}</span>
                      </div>
                    </>
                  ) : (
                    <div className="flex justify-between items-center text-sm bg-slate-50 p-1.5 rounded-lg col-span-2 mt-1 border border-teal-100">
                      <span className="text-teal-700 font-medium">FNFs</span>
                      <span className="font-bold text-teal-800 bg-teal-100 px-2 py-0.5 rounded">{statusBreakdown.fnf}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </motion.div>

          <motion.div variants={itemVariants} className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 flex flex-col justify-between">
            <h3 className="font-bold text-slate-800 flex items-center justify-between gap-2 mb-4 text-sm tracking-tight">
              <div className="flex items-center gap-2 uppercase tracking-wider">
                <Calendar size={16} className="text-emerald-500" /> Recent Attendance
              </div>
            </h3>

            <div className="space-y-4">
              <div>
                <div className="flex justify-between items-center mb-2">
                  <span className="text-xs font-bold text-slate-500 uppercase">This Sunday {churchAttendanceBreakdown.latestDateStr ? `(${formatDateDDMMYYYY(churchAttendanceBreakdown.latestDateStr)})` : ''}</span>
                  {!churchAttendanceBreakdown.hasLatestRecord && (
                    <span className="text-[10px] font-bold px-2 py-0.5 bg-amber-50 text-amber-600 rounded-full border border-amber-200">Pending</span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-indigo-50/50 rounded-xl p-3 border border-indigo-100 flex flex-col items-center justify-center">
                    <span className="text-2xl font-black text-indigo-600">{churchAttendanceBreakdown.members}</span>
                    <span className="text-[10px] font-bold text-indigo-400 uppercase mt-0.5">Members</span>
                  </div>
                  <div className="bg-emerald-50/50 rounded-xl p-3 border border-emerald-100 flex flex-col items-center justify-center">
                    <span className="text-2xl font-black text-emerald-600">{churchAttendanceBreakdown.teachers}</span>
                    <span className="text-[10px] font-bold text-emerald-400 uppercase mt-0.5">Shepherds</span>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100">
                <div className="flex justify-between items-center mb-2">
                  <span className="text-xs font-bold text-slate-400 uppercase">Last Sunday {churchAttendanceBreakdown.prevDateStr ? `(${formatDateDDMMYYYY(churchAttendanceBreakdown.prevDateStr)})` : ''}</span>
                  {!churchAttendanceBreakdown.hasPrevRecord && (
                    <span className="text-[10px] font-bold px-2 py-0.5 bg-slate-50 text-slate-400 rounded-full border border-slate-200">No Record</span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3 opacity-70 grayscale-[0.5]">
                  <div className="bg-slate-50 rounded-xl p-2 border border-slate-100 flex justify-between items-center px-4">
                    <span className="text-[10px] font-bold text-slate-500 uppercase mt-0.5">Members</span>
                    <span className="text-lg font-black text-slate-600">{churchAttendanceBreakdown.prevMembers}</span>
                  </div>
                  <div className="bg-slate-50 rounded-xl p-2 border border-slate-100 flex justify-between items-center px-4">
                    <span className="text-[10px] font-bold text-slate-500 uppercase mt-0.5">Shepherds</span>
                    <span className="text-lg font-black text-slate-600">{churchAttendanceBreakdown.prevTeachers}</span>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4 md:gap-6">
          {/* Stats Cards */}
          <StatCard
            title="Total Membership"
            value={stats.totalMembers}
            icon={<Users size={24} />}
            colorClass="bg-indigo-600"
            subtitle={
              <div className="flex flex-wrap items-center gap-1.5 mt-1 text-xs">
                <span>{stats.memberPop} Members</span>
                <span>•</span>
                {!isFnfCombined(data.settings) ? (
                  <>
                    <span>{stats.firstTimersPop} First Timers</span>
                    <span>•</span>
                    <span>{stats.fnfPop} FNFs</span>
                  </>
                ) : (
                  <span>{stats.fnfPop} FNFs</span>
                )}
                <span>•</span>
                <span>{stats.teacherPop} Shepherds</span>
              </div>
            }
          />
          <StatCard
            title="Retention Rate"
            value={`${stats.retention}%`}
            icon={<Percent size={24} />}
            colorClass="bg-sky-600"
            subtitle="Avg / Active"
          />
          <StatCard
            title={stats.isPending ? "Today's Attendance" : "Last Attendance"}
            value={stats.isPending ? 0 : stats.lastAttendance}
            icon={<Calendar size={24} />}
            colorClass={stats.isPending ? "bg-amber-500" : "bg-emerald-500"}
            trend={stats.isPending ? undefined : stats.trend}
            subtitle={
              stats.isPending ? (
                <div className="flex flex-col gap-1 mt-1">
                  <span className="inline-flex items-center gap-1.5 font-bold text-amber-600">
                    <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                    Pending Attendance
                  </span>
                  <span>Awaiting today's service check-in</span>
                </div>
              ) : (
                <div className="flex flex-col gap-1 mt-1">
                  <span>{stats.lastMemberAttendance} Members • {stats.lastTeacherAttendance} Shepherds</span>
                  <span>vs Avg ({stats.avgAttendance})</span>
                </div>
              )
            }
          />
          <StatCard
            title="WoW Change"
            value={
              stats.isPending
                ? "Pending"
                : stats.trendData.length > 0
                ? (stats.trendData[stats.trendData.length - 1].growth > 0
                  ? "+"
                  : "") +
                stats.trendData[stats.trendData.length - 1].growth +
                "%"
                : "0%"
            }
            icon={<TrendingUp size={24} />}
            colorClass={stats.isPending ? "bg-amber-500" : "bg-sky-500"}
            subtitle={stats.isPending ? "Awaiting today's attendance" : "vs Previous Sunday"}
          />
          <StatCard
            title="Membership Goal"
            value={stats.totalMembers}
            target={stats.target}
            progressValue={stats.totalMembers}
            icon={<Target size={24} />}
            colorClass="bg-rose-500"
            subtitle="Population vs Target"
          />
        </div>

        <UpcomingBirthdays
          members={data.members.filter(m => m.assignedChurch === activeChurch && [MemberStatus.ACTIVE, MemberStatus.INCONSISTENT, MemberStatus.NOT_ACTIVE].includes(m.status))}
          settings={data.settings}
        />

        <EarlyWarningRadarCard
          data={data}
          activeChurch={activeChurch}
          activeBranchId={activeBranchId}
          currentUser={currentUser}
        />

        <HumanIntelligenceDashboardSection
          data={data}
          activeChurch={activeChurch}
          activeBranchId={activeBranchId}
          currentUser={currentUser}
        />

        {/* Outreach Section */}
        {outreachStats && (
          <motion.div
            variants={itemVariants}
            className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                  <Heart size={20} className="text-pink-500" /> Outreach Impact (YTD)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {outreachStats.isTeacherView
                    ? `Personal outreach impact dynamically scaled to your ${outreachStats.assignedCount} assigned children`
                    : `Dynamic outreach impact for ${activeChurch} across assigned shepherds and children`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {outreachStats.isTeacherView ? (
                  <>
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-indigo-50 text-indigo-700 text-xs font-bold rounded-full border border-indigo-100">
                      <Users size={13} className="text-indigo-500" />
                      Your Roster: {outreachStats.assignedCount} Children
                    </span>
                    <span className="inline-flex items-center gap-1 px-3 py-1 bg-slate-50 text-slate-600 text-xs font-bold rounded-full border border-slate-200">
                      2 visits &bull; 4 calls / child
                    </span>
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-indigo-50 text-indigo-700 text-xs font-bold rounded-full border border-indigo-100">
                      <Users size={13} className="text-indigo-500" />
                      {outreachStats.totalChurchKids} Children &bull; {outreachStats.totalEligibleTeachers} Shepherds
                    </span>
                    <span className="inline-flex items-center gap-1 px-3 py-1 bg-violet-50 text-violet-700 text-xs font-bold rounded-full border border-violet-100">
                      ~{outreachStats.avgKidsPerTeacher} children / shepherd
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {/* Visits */}
              <div className="p-4 bg-blue-50/80 rounded-2xl border border-blue-100 flex flex-col justify-between space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-blue-600 uppercase tracking-wider">
                      Visits Done
                    </p>
                    <h4 className="text-2xl font-bold text-slate-800 mt-0.5">
                      {outreachStats.totalVisitsDone}{" "}
                      <span className="text-sm text-slate-400 font-medium">
                        / {outreachStats.visitTarget}
                      </span>
                    </h4>
                  </div>
                  <div className="h-10 w-10 bg-white rounded-full flex items-center justify-center text-blue-500 shadow-xs">
                    <MapPin size={20} />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="w-full bg-blue-100/70 h-2 rounded-full overflow-hidden">
                    <div
                      className="bg-blue-600 h-full rounded-full transition-all duration-500"
                      style={{ width: `${outreachStats.visitProgressPct}%` }}
                    />
                  </div>
                  <div className="flex justify-between items-center text-[11px] font-semibold text-slate-500">
                    <span>{outreachStats.uniqueVisitedKidsCount} of {outreachStats.assignedCount} children reached</span>
                    <span className="text-blue-700 font-bold">{outreachStats.visitProgressPct}% goal</span>
                  </div>
                </div>
              </div>

              {/* Calls */}
              <div className="p-4 bg-emerald-50/80 rounded-2xl border border-emerald-100 flex flex-col justify-between space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-emerald-600 uppercase tracking-wider">
                      Calls Reached
                    </p>
                    <h4 className="text-2xl font-bold text-slate-800 mt-0.5">
                      {outreachStats.totalCallsDone}{" "}
                      <span className="text-sm text-slate-400 font-medium">
                        / {outreachStats.callTarget}
                      </span>
                    </h4>
                  </div>
                  <div className="h-10 w-10 bg-white rounded-full flex items-center justify-center text-emerald-500 shadow-xs">
                    <Phone size={20} />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="w-full bg-emerald-100/70 h-2 rounded-full overflow-hidden">
                    <div
                      className="bg-emerald-600 h-full rounded-full transition-all duration-500"
                      style={{ width: `${outreachStats.callProgressPct}%` }}
                    />
                  </div>
                  <div className="flex justify-between items-center text-[11px] font-semibold text-slate-500">
                    <span>{outreachStats.uniqueCalledKidsCount} of {outreachStats.assignedCount} children reached</span>
                    <span className="text-emerald-700 font-bold">{outreachStats.callProgressPct}% goal</span>
                  </div>
                </div>
              </div>

              {/* Prayer */}
              <div className="p-4 bg-amber-50/80 rounded-2xl border border-amber-100 flex flex-col justify-between space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-amber-600 uppercase tracking-wider">
                      Prayer Time
                    </p>
                    <h4 className="text-2xl font-bold text-slate-800 mt-0.5">
                      {formatDuration(outreachStats.totalPrayerMins)}{" "}
                      <span className="text-sm text-slate-400 font-medium">
                        / {formatDuration(outreachStats.prayerTargetMins)}
                      </span>
                    </h4>
                  </div>
                  <div className="h-10 w-10 bg-white rounded-full flex items-center justify-center text-amber-500 shadow-xs">
                    <Hourglass size={20} />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="w-full bg-amber-100/70 h-2 rounded-full overflow-hidden">
                    <div
                      className="bg-amber-600 h-full rounded-full transition-all duration-500"
                      style={{ width: `${outreachStats.prayerProgressPct}%` }}
                    />
                  </div>
                  <div className="flex justify-between items-center text-[11px] font-semibold text-slate-500">
                    <span>Dynamic targets update with roster</span>
                    <span className="text-amber-700 font-bold">{outreachStats.prayerProgressPct}% goal</span>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        <motion.div
          variants={itemVariants}
          className="grid grid-cols-1 lg:grid-cols-3 gap-6 h-full"
        >
          {/* CHART */}
          <div className="bg-white p-6 rounded-3xl shadow-sm border border-slate-100 lg:col-span-2">
            {/* ... Existing Chart Code ... */}
            <div className="flex items-center justify-between mb-8">
              <div>
                <h3 className="text-xl font-bold text-slate-800">
                  Attendance Trend
                </h3>
                <p className="text-slate-500 text-sm">Last 5 Sessions</p>
              </div>
              <div className="bg-indigo-50 text-indigo-700 px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1">
                <TrendingUp size={14} /> Analysis
              </div>
            </div>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={stats.trendData}>
                  <defs>
                    <linearGradient id="colorCount" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#4f46e5" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="#f1f5f9"
                  />
                  <XAxis
                    dataKey="name"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: "#94a3b8", fontSize: 12 }}
                    dy={10}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: "#94a3b8", fontSize: 12 }}
                  />
                  <Tooltip
                    content={<CustomChartTooltip />}
                    cursor={{
                      stroke: "#4f46e5",
                      strokeWidth: 1,
                      strokeDasharray: "4 4",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="count"
                    stroke="#4f46e5"
                    strokeWidth={3}
                    fillOpacity={1}
                    fill="url(#colorCount)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Quick Actions / Tips */}
          <div className="bg-gradient-to-br from-slate-900 to-slate-800 p-6 rounded-3xl text-white shadow-lg flex flex-col justify-center relative overflow-hidden">
            {/* ... Existing Tips Code ... */}
            <div className="absolute top-0 right-0 w-40 h-40 bg-white opacity-5 rounded-full blur-3xl translate-x-10 -translate-y-10"></div>
            <h3 className="text-xl font-bold mb-4 relative z-10">Sunday Tips</h3>
            <ul className="space-y-4 relative z-10">
              {dynamicTips.map((tip, index) => (
                <li key={tip.id} className="flex gap-3 items-start">
                  <div className="w-6 h-6 bg-white/10 rounded-full flex items-center justify-center shrink-0 mt-0.5">
                    {index + 1}
                  </div>
                  <div className="text-sm">
                    <p className="text-white font-medium mb-1">{tip.text}</p>
                    <p className="text-slate-300 font-medium">{tip.action}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </motion.div>
      </motion.div>
    );
  };

const Dashboard: React.FC<DashboardProps> = ({
  data,
  activeChurch,
  currentUser,
  activeBranchId,
}) => {
  const isLeadership = [
    "ADMIN",
    "SUPER_ADMIN",
    "ZONAL_HEAD",
    "BRANCH_COORDINATOR",
    "DIRECTORATE_HEAD",
  ].includes(currentUser.role || "");
  const showAdminView =
    (isLeadership && (activeChurch === "CM" || activeChurch === "All")) ||
    (currentUser.role === "BRANCH_COORDINATOR" && activeChurch === "All");

  return (
    <div className="pb-10">
      {showAdminView ? (
        <AdminDashboard data={data} activeBranchId={activeBranchId} currentUser={currentUser} />
      ) : (
        <ChurchDashboard
          data={data}
          activeChurch={activeChurch}
          currentUser={currentUser}
          activeBranchId={activeBranchId}
        />
      )}
    </div>
  );
};

export default React.memo(Dashboard);
