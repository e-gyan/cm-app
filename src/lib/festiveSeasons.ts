import {
  FestiveSeasonConfig,
  FestiveSeasonId,
  FestiveSeasonScheduleItem,
} from "../types";

export interface ActiveFestiveTheme {
  id: FestiveSeasonId;
  name: string;
  greeting: string;
  subtitle: string;
  badgeText: string;
  primaryHex: string;
  secondaryHex: string;
  goldHex: string;
  bgTintA: string;
  bgTintB: string;
  bgTintC: string;
  bannerGradientClass: string;
  pillClass: string;
  loginPanelGradient: string;
  particleType: "SNOW" | "GOLD_SPARK" | "DAWN_RAY" | "NONE";
}

/**
 * Computes Western Easter Sunday for any Gregorian year (Anonymous Gregorian algorithm).
 */
export const getEasterSundayDate = (year: number): Date => {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3 = March, 4 = April
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
};

export const getDefaultFestiveSchedules = (
  year: number = new Date().getFullYear(),
): Record<Exclude<FestiveSeasonId, "NONE">, FestiveSeasonScheduleItem> => {
  const easter = getEasterSundayDate(year);
  const easterStart = new Date(easter);
  easterStart.setDate(easter.getDate() - 7); // Palm Sunday
  const easterEnd = new Date(easter);
  easterEnd.setDate(easter.getDate() + 7); // Easter Octave

  const pentecost = new Date(easter);
  pentecost.setDate(easter.getDate() + 49);
  const pentecostStart = new Date(pentecost);
  pentecostStart.setDate(pentecost.getDate() - 3);
  const pentecostEnd = new Date(pentecost);
  pentecostEnd.setDate(pentecost.getDate() + 4);

  return {
    CHRISTMAS: {
      enabled: true,
      startMonth: 12,
      startDay: 1,
      endMonth: 12,
      endDay: 31,
      customGreeting: "Merry Christmas",
    },
    NEW_YEAR: {
      enabled: true,
      startMonth: 1,
      startDay: 1,
      endMonth: 1,
      endDay: 14,
      customGreeting: "Happy New Year",
    },
    EASTER: {
      enabled: true,
      startMonth: easterStart.getMonth() + 1,
      startDay: easterStart.getDate(),
      endMonth: easterEnd.getMonth() + 1,
      endDay: easterEnd.getDate(),
      customGreeting: "He Is Risen · Happy Easter",
    },
    PENTECOST: {
      enabled: true,
      startMonth: pentecostStart.getMonth() + 1,
      startDay: pentecostStart.getDate(),
      endMonth: pentecostEnd.getMonth() + 1,
      endDay: pentecostEnd.getDate(),
      customGreeting: "Pentecost · Season of the Spirit",
    },
    HARVEST: {
      enabled: true,
      startMonth: 10,
      startDay: 20,
      endMonth: 11,
      endDay: 30,
      customGreeting: "Season of Harvest and Thanksgiving",
    },
  };
};

export const DEFAULT_FESTIVE_SEASON_CONFIG: FestiveSeasonConfig = {
  enabled: true,
  mode: "AUTO",
  manualSeason: "CHRISTMAS",
  showSubtleParticles: true,
};

export const getEffectiveFestiveConfig = (
  cfg?: FestiveSeasonConfig,
  year: number = new Date().getFullYear(),
): FestiveSeasonConfig & {
  schedules: Record<Exclude<FestiveSeasonId, "NONE">, FestiveSeasonScheduleItem>;
} => {
  const defaults = getDefaultFestiveSchedules(year);
  return {
    enabled: cfg?.enabled !== false,
    mode: cfg?.mode || "AUTO",
    manualSeason: cfg?.manualSeason || "CHRISTMAS",
    showSubtleParticles: cfg?.showSubtleParticles !== false,
    schedules: {
      CHRISTMAS: { ...defaults.CHRISTMAS, ...(cfg?.schedules?.CHRISTMAS || {}) },
      NEW_YEAR: { ...defaults.NEW_YEAR, ...(cfg?.schedules?.NEW_YEAR || {}) },
      EASTER: { ...defaults.EASTER, ...(cfg?.schedules?.EASTER || {}) },
      PENTECOST: { ...defaults.PENTECOST, ...(cfg?.schedules?.PENTECOST || {}) },
      HARVEST: { ...defaults.HARVEST, ...(cfg?.schedules?.HARVEST || {}) },
    },
  };
};

const isDateInMonthDayRange = (
  date: Date,
  startMonth: number,
  startDay: number,
  endMonth: number,
  endDay: number,
): boolean => {
  const cur = (date.getMonth() + 1) * 100 + date.getDate();
  const start = startMonth * 100 + startDay;
  const end = endMonth * 100 + endDay;
  if (start <= end) {
    return cur >= start && cur <= end;
  }
  // Handles wrap-around ranges like Dec 26 -> Jan 6
  return cur >= start || cur <= end;
};

export const FESTIVE_THEME_META: Record<FestiveSeasonId, Omit<ActiveFestiveTheme, "greeting"> & { defaultGreeting: string }> = {
  NONE: {
    id: "NONE",
    name: "Standard (No Season)",
    defaultGreeting: "",
    subtitle: "Clean Apple-inspired ministry workspace.",
    badgeText: "",
    primaryHex: "#4f46e5",
    secondaryHex: "#312e81",
    goldHex: "#f59e0b",
    bgTintA: "var(--theme-50, #eef2ff)",
    bgTintB: "var(--theme-100, #e0e7ff)",
    bgTintC: "#f5f5f7",
    bannerGradientClass: "from-indigo-600 to-indigo-800",
    pillClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
    loginPanelGradient: "from-[#1e1b4b] via-[#3730a3] to-[#4f46e5]",
    particleType: "NONE",
  },
  CHRISTMAS: {
    id: "CHRISTMAS",
    name: "Christmas Season",
    defaultGreeting: "Merry Christmas",
    subtitle: "Celebrating the birth of Christ through December 31.",
    badgeText: "Christmas Season",
    primaryHex: "#991b1b",
    secondaryHex: "#065f46",
    goldHex: "#d97706",
    bgTintA: "rgba(254, 226, 226, 0.72)",
    bgTintB: "rgba(209, 250, 229, 0.65)",
    bgTintC: "rgba(254, 243, 199, 0.50)",
    bannerGradientClass: "from-[#7f1d1d] via-[#991b1b] to-[#065f46]",
    pillClass: "bg-red-50/90 text-red-800 border-red-200/80",
    loginPanelGradient: "from-[#450a0a] via-[#7f1d1d] to-[#064e3b]",
    particleType: "SNOW",
  },
  NEW_YEAR: {
    id: "NEW_YEAR",
    name: "New Year Celebration",
    defaultGreeting: "Happy New Year",
    subtitle: "Welcoming a brand-new year of grace and growth.",
    badgeText: "New Year",
    primaryHex: "#1e1b4b",
    secondaryHex: "#b45309",
    goldHex: "#eab308",
    bgTintA: "rgba(224, 231, 255, 0.78)",
    bgTintB: "rgba(254, 243, 199, 0.68)",
    bgTintC: "#f5f5f7",
    bannerGradientClass: "from-[#0f172a] via-[#312e81] to-[#b45309]",
    pillClass: "bg-amber-50/90 text-amber-900 border-amber-200",
    loginPanelGradient: "from-[#0f172a] via-[#1e1b4b] to-[#92400e]",
    particleType: "GOLD_SPARK",
  },
  EASTER: {
    id: "EASTER",
    name: "Easter Resurrection",
    defaultGreeting: "He Is Risen · Happy Easter",
    subtitle: "Celebrating the resurrection life and hope of Christ.",
    badgeText: "Easter Season",
    primaryHex: "#6d28d9",
    secondaryHex: "#d97706",
    goldHex: "#f59e0b",
    bgTintA: "rgba(237, 233, 254, 0.78)",
    bgTintB: "rgba(254, 243, 199, 0.68)",
    bgTintC: "rgba(255, 241, 242, 0.45)",
    bannerGradientClass: "from-[#4c1d95] via-[#6d28d9] to-[#b45309]",
    pillClass: "bg-violet-50/90 text-violet-800 border-violet-200",
    loginPanelGradient: "from-[#2e1065] via-[#5b21b6] to-[#b45309]",
    particleType: "DAWN_RAY",
  },
  PENTECOST: {
    id: "PENTECOST",
    name: "Pentecost Season",
    defaultGreeting: "Pentecost · Season of the Spirit",
    subtitle: "Celebrating the outpouring and fire of the Holy Spirit.",
    badgeText: "Pentecost",
    primaryHex: "#c2410c",
    secondaryHex: "#991b1b",
    goldHex: "#f59e0b",
    bgTintA: "rgba(255, 237, 213, 0.78)",
    bgTintB: "rgba(254, 226, 226, 0.65)",
    bgTintC: "#f5f5f7",
    bannerGradientClass: "from-[#7c2d12] via-[#c2410c] to-[#d97706]",
    pillClass: "bg-orange-50/90 text-orange-800 border-orange-200",
    loginPanelGradient: "from-[#7c2d12] via-[#b91c1c] to-[#d97706]",
    particleType: "GOLD_SPARK",
  },
  HARVEST: {
    id: "HARVEST",
    name: "Harvest and Thanksgiving",
    defaultGreeting: "Season of Harvest and Thanksgiving",
    subtitle: "Celebrating God's faithfulness and abundant harvest.",
    badgeText: "Thanksgiving",
    primaryHex: "#b45309",
    secondaryHex: "#065f46",
    goldHex: "#eab308",
    bgTintA: "rgba(254, 243, 199, 0.78)",
    bgTintB: "rgba(209, 250, 229, 0.60)",
    bgTintC: "#f5f5f7",
    bannerGradientClass: "from-[#78350f] via-[#b45309] to-[#065f46]",
    pillClass: "bg-amber-50/90 text-amber-900 border-amber-200",
    loginPanelGradient: "from-[#451a03] via-[#92400e] to-[#065f46]",
    particleType: "GOLD_SPARK",
  },
};

export const resolveActiveFestiveTheme = (
  cfg?: FestiveSeasonConfig,
  now: Date = new Date(),
): ActiveFestiveTheme => {
  const effective = getEffectiveFestiveConfig(cfg, now.getFullYear());
  if (!effective.enabled) {
    const base = FESTIVE_THEME_META.NONE;
    return { ...base, greeting: base.defaultGreeting };
  }

  let activeId: FestiveSeasonId = "NONE";

  if (effective.mode === "MANUAL") {
    activeId = effective.manualSeason || "NONE";
  } else {
    const order: Array<Exclude<FestiveSeasonId, "NONE">> = [
      "CHRISTMAS",
      "NEW_YEAR",
      "EASTER",
      "PENTECOST",
      "HARVEST",
    ];
    for (const id of order) {
      const sched = effective.schedules[id];
      if (
        sched?.enabled &&
        isDateInMonthDayRange(
          now,
          sched.startMonth,
          sched.startDay,
          sched.endMonth,
          sched.endDay,
        )
      ) {
        activeId = id;
        break;
      }
    }
  }

  const meta = FESTIVE_THEME_META[activeId] || FESTIVE_THEME_META.NONE;
  const customGreeting =
    activeId !== "NONE" ? effective.schedules[activeId]?.customGreeting?.trim() : "";

  return {
    ...meta,
    greeting: customGreeting || meta.defaultGreeting,
  };
};

export const applyFestiveCssVariables = (theme: ActiveFestiveTheme) => {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.style.setProperty("--festive-bg-a", theme.bgTintA);
  root.style.setProperty("--festive-bg-b", theme.bgTintB);
  root.style.setProperty("--festive-bg-c", theme.bgTintC);
  root.style.setProperty("--festive-accent", theme.primaryHex);
  root.setAttribute("data-festive-season", theme.id);
};
