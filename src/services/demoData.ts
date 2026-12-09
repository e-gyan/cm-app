import {
  AppData,
  AttendanceRecord,
  Member,
  MemberStatus,
  MemberType,
  Notification,
  OutreachSession,
  PrayerSlot,
  Transaction,
} from "../types";
import { DEFAULT_SETTINGS } from "../constants";
import { DEFAULT_CHURCH_CONFIGS, DEFAULT_ROLE_CATEGORIES } from "../lib/teacherDivision";

/**
 * Returns true when the app is accessed via /demo (or ?demo=1).
 * In Demo Mode all reads and mutations stay strictly in memory and never touch Firestore.
 */
export const isDemoMode = (): boolean => {
  if (typeof window === "undefined") return false;
  const path = window.location.pathname.toLowerCase();
  if (path === "/demo" || path.startsWith("/demo/")) return true;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get("demo") === "1" || params.get("demo") === "true";
  } catch {
    return false;
  }
};

const pad2 = (n: number) => String(n).padStart(2, "0");
const toYMD = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

export const createDemoDataset = (): AppData => {
  const now = new Date();
  const year = now.getFullYear();

  // Dynamic dates so Birthday Week, Due Soon, and Vacation demos always look alive
  const bdayThisWeekDate = new Date(now);
  bdayThisWeekDate.setDate(now.getDate() + 1);
  const bdayChildDob = `${year - 10}-${pad2(bdayThisWeekDate.getMonth() + 1)}-${pad2(bdayThisWeekDate.getDate())}`;

  const dueSoonDate = new Date(now);
  dueSoonDate.setDate(now.getDate() + 40);
  const dueSoonUjDob = `${year - 13}-${pad2(dueSoonDate.getMonth() + 1)}-${pad2(dueSoonDate.getDate())}`;
  const dueSoonKDob = `${year - 6}-${pad2(dueSoonDate.getMonth() + 1)}-${pad2(dueSoonDate.getDate())}`;

  const vacStart = new Date(now);
  vacStart.setDate(now.getDate() - 21);
  const vacEnd = new Date(now);
  vacEnd.setDate(now.getDate() + 14);

  const organization = {
    directorate: "Central Children's Ministry Directorate (Demo)",
    zones: [
      {
        id: "demo-zone-central",
        name: "Central Zone",
        branches: [
          { id: "demo-branch-main", name: "Main Campus", churches: ["I", "K", "LJ", "UJ"] },
          { id: "demo-branch-east", name: "East Campus", churches: ["I", "K", "LJ", "UJ"] },
        ],
      },
      {
        id: "demo-zone-north",
        name: "Northern Zone",
        branches: [
          { id: "demo-branch-north", name: "North Campus", churches: ["I", "K", "LJ", "UJ"] },
        ],
      },
    ],
  };

  // Shepherds and Leadership Profiles
  const shepherds: Member[] = [
    {
      id: "demo-admin-1",
      name: "Samuel Mensah",
      type: MemberType.BISHOP,
      role: "SUPER_ADMIN",
      assignedChurch: "CM",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      status: MemberStatus.ACTIVE,
      gender: "MALE",
      phone: "024-555-0101",
      birthDate: "--04-12",
      isAccessActive: true,
      passcode: "0000",
      joinedDate: `${year - 3}-01-10`,
    },
    {
      id: "demo-zonal-1",
      name: "Grace Osei",
      type: MemberType.REV,
      role: "ZONAL_HEAD",
      assignedChurch: "All",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      status: MemberStatus.ACTIVE,
      gender: "FEMALE",
      phone: "024-555-0102",
      birthDate: "--07-19",
      isAccessActive: true,
      passcode: "0000",
      joinedDate: `${year - 2}-03-15`,
    },
    {
      id: "demo-branch-coord-1",
      name: "David Boateng",
      type: MemberType.PASTOR,
      role: "BRANCH_COORDINATOR",
      assignedChurch: "All",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      status: MemberStatus.ACTIVE,
      gender: "MALE",
      phone: "024-555-0103",
      birthDate: "--09-05",
      isAccessActive: true,
      passcode: "0000",
      joinedDate: `${year - 2}-05-20`,
    },
    {
      id: "demo-shep-uj-1",
      name: "Abigail Asante",
      type: MemberType.TEACHER,
      role: "TEACHER",
      assignedChurch: "UJ",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      status: MemberStatus.ACTIVE,
      gender: "FEMALE",
      phone: "024-555-0104",
      birthDate: `--${pad2(bdayThisWeekDate.getMonth() + 1)}-${pad2(bdayThisWeekDate.getDate())}`,
      isAccessActive: true,
      passcode: "0000",
      joinedDate: `${year - 2}-02-01`,
    },
    {
      id: "demo-shep-uj-2",
      name: "Daniel Owusu",
      type: MemberType.PASTOR,
      role: "TEACHER",
      assignedChurch: "UJ",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      status: MemberStatus.ACTIVE,
      gender: "MALE",
      phone: "024-555-0105",
      birthDate: "--11-23",
      isAccessActive: true,
      passcode: "0000",
      joinedDate: `${year - 1}-06-11`,
    },
    {
      id: "demo-shep-lj-1",
      name: "Esther Appiah",
      type: MemberType.TEACHER,
      role: "TEACHER",
      assignedChurch: "LJ",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      status: MemberStatus.ACTIVE,
      gender: "FEMALE",
      phone: "024-555-0106",
      birthDate: "--02-14",
      isAccessActive: true,
      passcode: "0000",
      joinedDate: `${year - 1}-08-03`,
    },
    {
      id: "demo-shep-k-1",
      name: "Rebecca Quaye",
      type: MemberType.HELPER,
      role: "TEACHER",
      assignedChurch: "K",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      status: MemberStatus.ACTIVE,
      gender: "FEMALE",
      phone: "024-555-0107",
      birthDate: "--05-28",
      isAccessActive: true,
      passcode: "0000",
      joinedDate: `${year - 1}-09-12`,
    },
    {
      id: "demo-shep-i-1",
      name: "Priscilla Tetteh",
      type: MemberType.VOLUNTEER,
      role: "TEACHER",
      assignedChurch: "I",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      status: MemberStatus.ACTIVE,
      gender: "FEMALE",
      phone: "024-555-0108",
      birthDate: "--10-08",
      isAccessActive: true,
      passcode: "0000",
      joinedDate: `${year}-01-05`,
    },
  ];

  // Children across I, K, LJ, UJ + East Campus
  const children: Member[] = [
    {
      id: "demo-child-1",
      name: "Caleb Mensah",
      type: MemberType.MEMBER,
      status: MemberStatus.ACTIVE,
      assignedChurch: "UJ",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      gender: "MALE",
      birthDate: bdayChildDob,
      parentPhone: "024-555-1001",
      address: "14 Cedar Avenue, Central",
      gpsCoordinates: "5.603700, -0.187000",
      assignedTeacherId: "demo-shep-uj-1",
      householdId: "FAM-DEMO-1",
      householdName: "Mensah Family",
      joinedDate: `${year - 2}-01-12`,
    },
    {
      id: "demo-child-2",
      name: "Naomi Mensah",
      type: MemberType.MEMBER,
      status: MemberStatus.ACTIVE,
      assignedChurch: "LJ",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      gender: "FEMALE",
      birthDate: `${year - 7}-06-14`,
      parentPhone: "024-555-1001",
      address: "14 Cedar Avenue, Central",
      assignedTeacherId: "demo-shep-lj-1",
      householdId: "FAM-DEMO-1",
      householdName: "Mensah Family",
      joinedDate: `${year - 2}-01-12`,
    },
    {
      id: "demo-child-3",
      name: "Joshua Boateng",
      type: MemberType.MEMBER,
      status: MemberStatus.ACTIVE,
      assignedChurch: "UJ",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      gender: "MALE",
      birthDate: dueSoonUjDob,
      parentPhone: "024-555-1003",
      address: "8 Palm Street",
      assignedTeacherId: "demo-shep-uj-2",
      joinedDate: `${year - 3}-04-02`,
    },
    {
      id: "demo-child-4",
      name: "Hannah Adjei",
      type: MemberType.MEMBER,
      status: MemberStatus.VACATION,
      assignedChurch: "UJ",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      gender: "FEMALE",
      birthDate: `${year - 11}-08-22`,
      parentPhone: "024-555-1004",
      address: "22 Liberation Road",
      vacationStartDate: toYMD(vacStart),
      vacationEndDate: toYMD(vacEnd),
      assignedTeacherId: "demo-shep-uj-1",
      joinedDate: `${year - 2}-09-10`,
    },
    {
      id: "demo-child-5",
      name: "Ethan Amoah",
      type: MemberType.MEMBER,
      status: MemberStatus.ACTIVE,
      assignedChurch: "UJ",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      gender: "MALE",
      birthDate: `${year - 10}-03-19`,
      parentPhone: "024-555-1005",
      assignedTeacherId: "demo-shep-uj-2",
      joinedDate: `${year - 1}-02-14`,
    },
    {
      id: "demo-child-6",
      name: "Chloe Darko",
      type: MemberType.FNF,
      status: MemberStatus.ACTIVE,
      assignedChurch: "UJ",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      gender: "FEMALE",
      birthDate: `${year - 11}-11-04`,
      parentPhone: "024-555-1006",
      address: "East Ridge Lane",
      assignedTeacherId: "demo-shep-uj-1",
      joinedDate: `${year}-02-01`,
    },
    {
      id: "demo-child-7",
      name: "Micah Frimpong",
      type: MemberType.VISITOR,
      status: MemberStatus.ACTIVE,
      assignedChurch: "UJ",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      gender: "MALE",
      parentPhone: "024-555-1007",
      assignedTeacherId: "demo-shep-uj-1",
      joinedDate: toYMD(now),
    },
    {
      id: "demo-child-8",
      name: "Lydia Owusu",
      type: MemberType.MEMBER,
      status: MemberStatus.ACTIVE,
      assignedChurch: "LJ",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      gender: "FEMALE",
      birthDate: `${year - 8}-05-11`,
      parentPhone: "024-555-1008",
      assignedTeacherId: "demo-shep-lj-1",
      joinedDate: `${year - 2}-03-18`,
    },
    {
      id: "demo-child-9",
      name: "Isaac Ofori",
      type: MemberType.MEMBER,
      status: MemberStatus.ACTIVE,
      assignedChurch: "LJ",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      gender: "MALE",
      birthDate: `${year - 7}-09-30`,
      parentPhone: "024-555-1009",
      assignedTeacherId: "demo-shep-lj-1",
      joinedDate: `${year - 1}-05-20`,
    },
    {
      id: "demo-child-10",
      name: "Deborah Sarpong",
      type: MemberType.MEMBER,
      status: MemberStatus.INCONSISTENT,
      assignedChurch: "LJ",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      gender: "FEMALE",
      birthDate: "",
      parentPhone: "",
      assignedTeacherId: "demo-shep-lj-1",
      joinedDate: `${year - 1}-07-08`,
    },
    {
      id: "demo-child-11",
      name: "Joel Antwi",
      type: MemberType.MEMBER,
      status: MemberStatus.ACTIVE,
      assignedChurch: "K",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      gender: "MALE",
      birthDate: dueSoonKDob,
      parentPhone: "024-555-1011",
      assignedTeacherId: "demo-shep-k-1",
      joinedDate: `${year - 2}-06-01`,
    },
    {
      id: "demo-child-12",
      name: "Miriam Kyei",
      type: MemberType.MEMBER,
      status: MemberStatus.ACTIVE,
      assignedChurch: "K",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      gender: "FEMALE",
      birthDate: `${year - 4}-10-16`,
      parentPhone: "024-555-1012",
      assignedTeacherId: "demo-shep-k-1",
      joinedDate: `${year - 1}-04-22`,
    },
    {
      id: "demo-child-13",
      name: "Noah Boadu",
      type: MemberType.FNF,
      status: MemberStatus.ACTIVE,
      assignedChurch: "K",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      gender: "MALE",
      birthDate: `${year - 5}-01-25`,
      parentPhone: "024-555-1013",
      assignedTeacherId: "demo-shep-k-1",
      joinedDate: `${year}-01-19`,
    },
    {
      id: "demo-child-14",
      name: "Sarah Addo",
      type: MemberType.MEMBER,
      status: MemberStatus.ACTIVE,
      assignedChurch: "I",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      gender: "FEMALE",
      birthDate: `${year - 1}-07-12`,
      parentPhone: "024-555-1014",
      assignedTeacherId: "demo-shep-i-1",
      joinedDate: `${year}-01-07`,
    },
    {
      id: "demo-child-15",
      name: "Eli Kumi",
      type: MemberType.MEMBER,
      status: MemberStatus.ACTIVE,
      assignedChurch: "I",
      branchId: "demo-branch-main",
      zoneId: "demo-zone-central",
      gender: "MALE",
      birthDate: `${year - 1}-03-04`,
      parentPhone: "024-555-1015",
      assignedTeacherId: "demo-shep-i-1",
      joinedDate: `${year}-02-02`,
    },
    {
      id: "demo-child-16",
      name: "Faith Yeboah",
      type: MemberType.MEMBER,
      status: MemberStatus.ACTIVE,
      assignedChurch: "UJ",
      branchId: "demo-branch-east",
      zoneId: "demo-zone-central",
      gender: "FEMALE",
      birthDate: `${year - 11}-04-08`,
      parentPhone: "024-555-2001",
      joinedDate: `${year - 1}-03-10`,
    },
    {
      id: "demo-child-17",
      name: "Aaron Danso",
      type: MemberType.MEMBER,
      status: MemberStatus.ACTIVE,
      assignedChurch: "LJ",
      branchId: "demo-branch-east",
      zoneId: "demo-zone-central",
      gender: "MALE",
      birthDate: `${year - 8}-12-01`,
      parentPhone: "024-555-2002",
      joinedDate: `${year - 1}-03-10`,
    },
  ];

  const members: Member[] = [...shepherds, ...children];

  // Generate 12 past Sundays of realistic attendance records for Main Campus
  const attendance: AttendanceRecord[] = [];
  const lastSunday = new Date(now);
  lastSunday.setDate(now.getDate() - now.getDay());
  if (lastSunday.getTime() > now.getTime()) {
    lastSunday.setDate(lastSunday.getDate() - 7);
  }

  const mainChildrenByChurch: Record<string, string[]> = {
    UJ: ["demo-child-1", "demo-child-3", "demo-child-4", "demo-child-5", "demo-child-6", "demo-child-7"],
    LJ: ["demo-child-2", "demo-child-8", "demo-child-9", "demo-child-10"],
    K: ["demo-child-11", "demo-child-12", "demo-child-13"],
    I: ["demo-child-14", "demo-child-15"],
  };
  const shepherdsByChurch: Record<string, string[]> = {
    UJ: ["demo-shep-uj-1", "demo-shep-uj-2", "demo-branch-coord-1"],
    LJ: ["demo-shep-lj-1", "demo-zonal-1"],
    K: ["demo-shep-k-1"],
    I: ["demo-shep-i-1"],
  };

  for (let w = 11; w >= 1; w--) {
    const sun = new Date(lastSunday);
    sun.setDate(lastSunday.getDate() - w * 7);
    const dateStr = toYMD(sun);

    (["UJ", "LJ", "K", "I"] as const).forEach((ch) => {
      const kids = mainChildrenByChurch[ch];
      const staff = shepherdsByChurch[ch];
      const presentKids = kids.filter((kidId, idx) => {
        if (kidId === "demo-child-4" && w <= 3) return false; // On vacation recently
        if (kidId === "demo-child-7" && w > 2) return false; // Recent first timer
        if (kidId === "demo-child-10") return w % 3 === 0; // Inconsistent child
        return (w + idx) % 5 !== 0; // Realistic occasional absences
      });
      const presentIds = [...presentKids, ...staff];
      const serviceMap: Record<string, string> = {};
      presentIds.forEach((id, i) => {
        serviceMap[id] = i % 3 === 0 ? "ENLARGEMENT" : "JOY";
      });
      attendance.push({
        id: `${dateStr}_${ch}`,
        date: dateStr,
        churchId: ch,
        branchId: "demo-branch-main",
        presentMemberIds: presentIds,
        punctualMemberIds: presentIds.slice(0, Math.ceil(presentIds.length * 0.7)),
        serviceMap,
        attendanceType: "SUNDAY",
        lastUpdated: sun.getTime(),
      });
    });
  }

  const transactions: Transaction[] = [
    {
      id: "demo-tx-1",
      date: toYMD(lastSunday),
      amount: 420,
      type: "INCOME",
      description: "Sunday Service Offering",
      category: "Offering",
      churchId: "UJ",
      branchId: "demo-branch-main",
      recordedBy: "Pastor David Boateng",
    },
    {
      id: "demo-tx-2",
      date: toYMD(lastSunday),
      amount: 150,
      type: "EXPENSE",
      description: "Craft Materials and Activity Sheets",
      category: "Supplies",
      churchId: "K",
      branchId: "demo-branch-main",
      recordedBy: "Pastor David Boateng",
    },
  ];

  const outreachSessions: OutreachSession[] = [
    {
      id: "demo-outreach-1",
      date: toYMD(now),
      status: "COMPLETED",
      sessionType: "CALL",
      outcome: "Spoke with parent; child returning next Sunday.",
      assignedMemberIds: ["demo-child-1", "demo-child-6"],
      visitedMemberIds: ["demo-child-1"],
      teacherId: "demo-shep-uj-1",
      completedBy: "Abigail Asante",
      branchId: "demo-branch-main",
    },
  ];

  const prayerSchedule: PrayerSlot[] = [
    {
      id: "demo-prayer-1",
      date: toYMD(now),
      dayOfWeek: "WEDNESDAY",
      isCompleted: true,
      durationMins: 30,
      assignedMemberIds: ["demo-child-1", "demo-child-4"],
      teacherId: "demo-shep-uj-1",
      completedBy: "Abigail Asante",
      branchId: "demo-branch-main",
    },
  ];

  const notifications: Notification[] = [
    {
      id: "demo-notif-1",
      message: "Welcome to the Interactive Demo! Explore Analytics, Attendance, People Hub, Outreach, Reports, and Settings safely.",
      type: "GENERAL_INFO",
      branchId: "ALL",
      targetChurch: "ALL",
      actorName: "Demo Guide",
      createdAt: now.toISOString(),
      isRead: false,
      read: false,
    },
  ];

  return {
    members,
    attendance,
    settings: {
      ...DEFAULT_SETTINGS,
      organization,
      churches: ["I", "K", "LJ", "UJ"],
      churchConfigs: DEFAULT_CHURCH_CONFIGS,
      roleCategories: DEFAULT_ROLE_CATEGORIES,
      sundayPrefillConfig: {
        enabled: false,
        periodUnit: "WEEKS",
        periodCount: 4,
        minAppearances: 1,
      },
    },
    notifications,
    transactions,
    outreachSessions,
    prayerSchedule,
    lastUpdated: Date.now(),
  };
};
