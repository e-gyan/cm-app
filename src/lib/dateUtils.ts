import { AttendanceRecord } from "../types";

/**
 * Parses YYYY-MM-DD string into a local Date at midnight to avoid timezone shifting.
 */
export const parseLocalDate = (dateStr: string): Date => {
  if (!dateStr) return new Date();
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(year, month - 1, day);
};

/**
 * Formats a Date object into YYYY-MM-DD local date string.
 */
export const formatLocalDate = (date: Date): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

/**
 * Returns true if the given date string falls on a Sunday.
 */
export const isSunday = (dateStr: string): boolean => {
  if (!dateStr) return false;
  return parseLocalDate(dateStr).getDay() === 0;
};

/**
 * Returns true if the given date string falls on a Wednesday.
 */
export const isWednesday = (dateStr: string): boolean => {
  if (!dateStr) return false;
  return parseLocalDate(dateStr).getDay() === 3;
};

/**
 * Returns true if the attendance record represents a Cell meeting
 * (either explicitly flagged as CELL or recorded on a Wednesday / non-Sunday).
 */
export const isCellAttendance = (record: AttendanceRecord): boolean => {
  if (!record || !record.date) return false;
  if (record.attendanceType === "CELL") return true;
  if (record.attendanceType === "SUNDAY") return false;
  return !isSunday(record.date);
};

/**
 * Returns true if the attendance record represents Sunday mainstream service attendance.
 */
export const isSundayAttendance = (record: AttendanceRecord): boolean => {
  if (!record || !record.date) return false;
  if (record.attendanceType === "CELL") return false;
  if (record.attendanceType === "SUNDAY") return true;
  return isSunday(record.date);
};

/**
 * Given a Sunday date string (or any reference date), returns the YYYY-MM-DD
 * of the Wednesday immediately preceding it (e.g. Sunday minus 4 days).
 */
export const getPrecedingWednesday = (refDateStr: string): string => {
  const date = parseLocalDate(refDateStr);
  const day = date.getDay(); // 0 is Sunday, 3 is Wednesday
  const diff = day === 3 ? 0 : (day === 0 ? 4 : (day > 3 ? day - 3 : day + 4));
  date.setDate(date.getDate() - diff);
  return formatLocalDate(date);
};

/**
 * Given a Wednesday date string (or any reference date), returns the YYYY-MM-DD
 * of the following Sunday (e.g. Wednesday plus 4 days).
 */
export const getNextSunday = (refDateStr: string): string => {
  const date = parseLocalDate(refDateStr);
  const day = date.getDay();
  const diff = day === 0 ? 0 : (7 - day);
  date.setDate(date.getDate() + diff);
  return formatLocalDate(date);
};

/**
 * Returns the current active Sunday (defaults to today if today is Sunday,
 * otherwise the most recent Sunday).
 */
export const getActiveSunday = (refDate: Date = new Date()): string => {
  const d = new Date(refDate);
  const day = d.getDay();
  d.setDate(d.getDate() - day);
  return formatLocalDate(d);
};

/**
 * Returns the Wednesday corresponding to the active week/cycle
 * (Wednesday of the current week).
 */
export const getActiveWednesday = (refDate: Date = new Date()): string => {
  const d = new Date(refDate);
  const day = d.getDay();
  const diff = day === 0 ? -4 : (3 - day);
  d.setDate(d.getDate() + diff);
  return formatLocalDate(d);
};

/**
 * Extracts { month, day } (1-indexed month 1..12, day 1..31) from YYYY-MM-DD, DD/MM/YYYY, or ISO date string.
 */
export const extractBirthMonthDay = (
  birthDateString?: string
): { month: number; day: number; year?: number } | null => {
  if (!birthDateString) return null;
  const clean = birthDateString.trim().split("T")[0];
  if (!clean) return null;

  if (clean.startsWith("--")) {
    const parts = clean.slice(2).split("-");
    if (parts.length < 2) return null;
    const month = parseInt(parts[0], 10);
    const day = parseInt(parts[1], 10);
    if (isNaN(month) || isNaN(day) || month < 1 || month > 12 || day < 1 || day > 31) return null;
    return { month, day, year: undefined };
  }

  if (clean.includes("-")) {
    const parts = clean.split("-");
    if (parts.length === 2) {
      const month = parseInt(parts[0], 10);
      const day = parseInt(parts[1], 10);
      if (isNaN(month) || isNaN(day) || month < 1 || month > 12 || day < 1 || day > 31) return null;
      return { month, day, year: undefined };
    }
    if (parts.length < 3) return null;
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10);
    const day = parseInt(parts[2], 10);
    if (isNaN(month) || isNaN(day) || month < 1 || month > 12 || day < 1 || day > 31) return null;
    return { month, day, year: isNaN(year) ? undefined : year };
  }

  if (clean.includes("/")) {
    const parts = clean.split("/");
    if (parts.length < 2) return null;
    const day = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10);
    const year = parts.length >= 3 ? parseInt(parts[2], 10) : undefined;
    if (isNaN(month) || isNaN(day) || month < 1 || month > 12 || day < 1 || day > 31) return null;
    return { month, day, year: year && !isNaN(year) ? year : undefined };
  }

  return null;
};

/**
 * Returns true if the given birthDate falls within the current Sunday-to-Saturday week
 * OR within the upcoming 7 days from refDate (handling year-end boundaries cleanly).
 */
export const isBirthdayThisWeek = (
  birthDateString?: string,
  refDate: Date = new Date()
): boolean => {
  const md = extractBirthMonthDay(birthDateString);
  if (!md) return false;

  const today = new Date(refDate);
  today.setHours(0, 0, 0, 0);

  // Current calendar week (Sunday 00:00:00 to Saturday 23:59:59.999)
  const startOfWeek = new Date(today);
  startOfWeek.setDate(today.getDate() - today.getDay());
  startOfWeek.setHours(0, 0, 0, 0);

  const endOfWeek = new Date(startOfWeek);
  endOfWeek.setDate(startOfWeek.getDate() + 6);
  endOfWeek.setHours(23, 59, 59, 999);

  // Upcoming 7-day rolling window (Today 00:00:00 to Today + 7 days 23:59:59.999)
  const rollingEnd = new Date(today);
  rollingEnd.setDate(today.getDate() + 7);
  rollingEnd.setHours(23, 59, 59, 999);

  const currentYear = today.getFullYear();
  for (const yr of [currentYear - 1, currentYear, currentYear + 1]) {
    const candidate = new Date(yr, md.month - 1, md.day, 12, 0, 0);
    if (
      (candidate >= startOfWeek && candidate <= endOfWeek) ||
      (candidate >= today && candidate <= rollingEnd)
    ) {
      return true;
    }
  }

  return false;
};

/**
 * Returns true if a member's birthday (month/day) falls within [startStr, endStr] (YYYY-MM-DD).
 */
export const isBirthdayInDateRange = (
  birthDateString: string | undefined,
  startStr: string,
  endStr: string
): boolean => {
  const md = extractBirthMonthDay(birthDateString);
  if (!md || !startStr || !endStr) return false;

  const start = parseLocalDate(startStr);
  start.setHours(0, 0, 0, 0);
  const end = parseLocalDate(endStr);
  end.setHours(23, 59, 59, 999);

  const startYear = start.getFullYear();
  const endYear = end.getFullYear();
  for (let yr = startYear - 1; yr <= endYear + 1; yr++) {
    const candidate = new Date(yr, md.month - 1, md.day, 12, 0, 0);
    if (candidate >= start && candidate <= end) {
      return true;
    }
  }
  return false;
};
