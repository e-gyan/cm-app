export enum MemberType {
  MEMBER = "Member",
  FNF = "FNF",
  VISITOR = "Visitor", // Merged into FNF (retained as alias for DB/runtime backwards compatibility)
  TEACHER = "Teacher",
  PASTOR = "Pastor",
  REV = "Rev.",
  BISHOP = "Bishop",
  HELPER = "Helper",
  VOLUNTEER = "Volunteer",
  NOT_MEMBER = "Not Member"
}

export const isFnfCombined = (settings?: AppSettings): boolean => {
  return settings?.combineFnfAndFirstTimers !== false;
};

export const isFnfMember = (m: { type: MemberType | string }, settings?: AppSettings): boolean => {
  if (isFnfCombined(settings)) {
    return m.type === MemberType.FNF || m.type === "FNF" || m.type === MemberType.VISITOR || m.type === "Visitor";
  }
  return m.type === MemberType.FNF || m.type === "FNF";
};

export const isVisitorMember = (m: { type: MemberType | string }, settings?: AppSettings): boolean => {
  if (isFnfCombined(settings)) {
    return false;
  }
  return m.type === MemberType.VISITOR || m.type === "Visitor";
};

export enum MemberStatus {
  ACTIVE = "Active",
  ARCHIVED = "Archived",
  TRANSFERRED = "Transferred",
  INCONSISTENT = "Inconsistent",
  NOT_ACTIVE = "Not Active",
  VACATION = "Vacation"
}

export const Church = {
  UJ: "UJ",
  LJ: "LJ",
  K: "K",
  I: "I",
  N: "N",
  All: "All",
  CM: "CM",
} as const;
export type Church = "UJ" | "LJ" | "K" | "I" | "N" | "All" | "CM";

export const Role = {
  BRANCH_COORDINATOR: "BRANCH_COORDINATOR",
  DIRECTORATE_HEAD: "DIRECTORATE_HEAD",
  ZONAL_HEAD: "ZONAL_HEAD",
  ADMIN: "ADMIN",
  SUPER_ADMIN: "SUPER_ADMIN",
  NONE: "NONE",
  TEACHER: "TEACHER",
  VOLUNTEER: "VOLUNTEER",
} as const;
export type Role =
  | "BRANCH_COORDINATOR"
  | "DIRECTORATE_HEAD"
  | "ZONAL_HEAD"
  | "ADMIN"
  | "SUPER_ADMIN"
  | "NONE"
  | "TEACHER"
  | "VOLUNTEER";
export type ServiceType = "JOY" | "ENLARGEMENT" | "SPECIAL" | "CELL";
export type NotificationType =
  | "TRANSFER_REQUEST"
  | "BIRTHDAY"
  | "GENERAL"
  | "STATUS_CHANGE"
  | "PROMOTION"
  | "GENERAL_INFO"
  | "ATTENDANCE"
  | "MEMBER_ADDED"
  | "TRANSACTION"
  | "OUTREACH"
  | "PRAYER"
  | "ORGANIZATION";

export interface PromotionRecord {
  date: string;
  fromChurch: string;
  toChurch: string;
}

export interface VacationPeriod {
  id: string;
  startDate: string;
  endDate: string;
  note?: string;
  createdAt?: string;
}

export interface ArchivedMemberSnapshot {
  archivedAt: string;
  reason?: "ARCHIVED" | "TEENS_TRANSFER" | "BULK_ARCHIVE" | string;
  previousStatus: MemberStatus;
  assignedChurch?: string;
  branchId?: string;
  zoneId?: string;
  type: MemberType;
  previousType?: MemberType;
  assignedTeacherId?: string;
  householdId?: string;
  householdName?: string;
  gender?: string;
  birthDate?: string;
  parentPhone?: string;
  phone?: string;
  address?: string;
  gpsCoordinates?: string;
  joinedDate?: string;
  lastActivationDate?: string;
  vacationStartDate?: string;
  vacationEndDate?: string;
  vacationPeriods?: VacationPeriod[];
  promotionHistory?: PromotionRecord[];
  photoUrl?: string;
  originalPhotoUrl?: string;
  drivePhotoFileId?: string;
  drivePhotoSyncedAt?: string;
  photoConsent?: boolean;
  safetyCareNote?: string;
  pastoralCareNote?: string;
  role?: string;
  isAccessActive?: boolean;
}

export interface Member {
  addedAt?: number;
  id: string;
  name: string;
  role?: string;
  assignedChurch?: string;
  branchId?: string;
  zoneId?: string;
  type: MemberType;
  previousType?: MemberType;
  status: MemberStatus;
  gender?: string;
  parentPhone?: string;
  phone?: string;
  address?: string;
  gpsCoordinates?: string;
  joinedDate?: string;
  birthDate?: string;
  passcode?: string;
  isAccessActive?: boolean;
  transferPendingDate?: string;
  promotionHistory?: PromotionRecord[];
  lastActivationDate?: string;
  vacationStartDate?: string;
  vacationEndDate?: string;
  vacationPeriods?: VacationPeriod[];
  assignedTeacherId?: string;
  householdId?: string;
  householdName?: string;
  photoUrl?: string;
  originalPhotoUrl?: string;
  drivePhotoFileId?: string;
  drivePhotoSyncedAt?: string;
  photoConsent?: boolean;
  safetyCareNote?: string;
  pastoralCareNote?: string;
  archivedSnapshot?: ArchivedMemberSnapshot;
}

export interface Notification {
  branchId?: string;
  zoneId?: string;
  id: string;
  message: string;
  read?: boolean;
  isRead?: boolean;
  createdAt: string;
  type?: string;
  relatedMemberId?: string;
  targetChurch?: string;
  actorName?: string;
  targetRole?: string;
}

export interface Transaction {
  id: string;
  date: string;
  amount: number;
  type: "INCOME" | "EXPENSE";
  description: string;
  category?: string;
  churchId?: string;
  branchId?: string;
  recordedBy?: string;
}

export interface OrgBranch {
  id: string;
  name: string;
  churches?: string[];
}

export interface OrgZone {
  id: string;
  name: string;
  branches: OrgBranch[];
}

export interface AppOrganization {
  directorate?: string;
  zones: OrgZone[];
}

export interface NotificationAlertConfig {
  enabled?: boolean;
  prayerAlertsEnabled?: boolean;
  prayerAlertEnabled?: boolean;
  prayerReminderTime?: string;
  prayerAlertTime?: string;
  outreachAlertsEnabled?: boolean;
  outreachAlertEnabled?: boolean;
  outreachReminderDay?: string;
  outreachAlertDay?: string;
  outreachReminderTime?: string;
  outreachAlertTime?: string;
  reportingAlertsEnabled?: boolean;
  reportingAlertEnabled?: boolean;
  reportingReminderTime?: string;
  reportingAlertTime?: string;
  promotionAlertsEnabled?: boolean;
  promotionsAlertEnabled?: boolean;
}

export type PrefillPeriodUnit = "WEEKS" | "MONTHS" | "QUARTER" | "YEARLY";

export interface SundayPrefillConfig {
  enabled: boolean;
  periodUnit: PrefillPeriodUnit;
  periodCount: number;
  minAppearances?: number;
}

export interface RoleCategoryConfig {
  id: string;
  name: string;
  label: string;
  group: "SHEPHERD" | "MEMBER";
  titlePrefix?: string;
  enabled: boolean;
  isBuiltIn?: boolean;
}

export interface ChurchUnitConfig {
  code: string;
  name: string;
  minAge: number;
  maxAge: number;
  nextChurch?: string;
}

export interface StatusAutomationConfig {
  enabled: boolean;
  firstTimerInitialStatus: "Not Active" | "Active";
  firstTimerToFnfCount: number;
  firstTimerMissedInconsistent: number;
  fnfActiveCount: number;
  fnfToMemberCount: number;
  memberMissedInconsistent: number;
  memberMissedNotActive: number;
}

export interface ShareableComponentLink {
  id: string;
  slug: string;
  label: string;
  church: string;
  branchId?: string; // "ALL" | "ZONE:<zoneId>" | "<branchId>"
  targetView:
    | "ATTENDANCE"
    | "MEMBERS"
    | "OUTREACH"
    | "DASHBOARD"
    | "ANALYTICS"
    | "FINANCES"
    | "EXPORT"
    | "SETTINGS";
  allowedSubfeatures?: string[]; // Granular subfeature IDs from APP_FEATURES_REGISTRY (empty = all)
  /** When true (default), strictly shows ONLY the selected component and subcomponents regardless of user role permissions */
  strictComponentOnly?: boolean;
  allowedRoles: string[];
  autoFocusSunday?: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
}

export type AwardCategoryKind = "DATA_DRIVEN" | "SHEPHERD_NOMINATED";

export type AwardMetricKey =
  | "ATTENDANCE_RATE"
  | "PUNCTUALITY"
  | "MOST_IMPROVED"
  | "NEWCOMER_MILESTONE"
  | "FAITHFUL_HOUSEHOLD"
  | "GRADUATING_TRANSITION"
  | "CUSTOM";

export type AwardTier = "WINNER" | "RUNNER_UP" | "HONORABLE_MENTION";

export interface AwardCategoryConfig {
  id: string;
  name: string;
  description: string;
  group: "FAITHFULNESS" | "SPIRITUAL" | "CHARACTER" | "SERVICE" | "CUSTOM";
  kind: AwardCategoryKind;
  metricKey: AwardMetricKey;
  enabled: boolean;
  allowMultiple: boolean;
  isCustom?: boolean;
}

export interface AwardAssignment {
  id: string;
  categoryId: string;
  memberId: string;
  householdId?: string;
  tier: AwardTier;
  citation?: string;
  metricSnapshot?: string;
  assignedBy?: string;
  assignedAt: string;
}

export type FestiveSeasonId =
  | "NONE"
  | "CHRISTMAS"
  | "NEW_YEAR"
  | "EASTER"
  | "PENTECOST"
  | "HARVEST";

export interface FestiveSeasonScheduleItem {
  enabled: boolean;
  startMonth: number; // 1..12
  startDay: number;   // 1..31
  endMonth: number;   // 1..12
  endDay: number;     // 1..31
  customGreeting?: string;
}

export type CertificateBorderTheme =
  | "FESTIVE_CHRISTMAS"
  | "ROYAL_GOLD"
  | "APPLE_MINIMAL"
  | "CLASSIC_INDIGO"
  | "EASTER_DAWN"
  | "HARVEST_GOLD";

export type CertificateElementKey =
  | "FESTIVE_RIBBON"
  | "LOGO"
  | "BRANCH_HEADER"
  | "CHURCH_UNIT"
  | "TITLE"
  | "PRESENTED_SUBTITLE"
  | "RECIPIENT_NAME"
  | "AWARD_BADGE"
  | "CATEGORY_DESCRIPTION"
  | "CITATION"
  | "SCRIPTURE_VERSE"
  | "SIGNATURES";

export interface CertificateTemplateConfig {
  borderTheme: CertificateBorderTheme;
  orientation: "landscape" | "portrait";
  backgroundTone: "WARM_IVORY" | "PURE_WHITE" | "SOFT_SLATE";
  primaryColor: string;
  accentColor: string;
  logoUrl: string;
  logoMaxHeightPx: number;
  ribbonText: string;
  branchHeaderOverride?: string;
  headingText: string;
  presentedSubtitle: string;
  categoryDescriptionOverride?: string;
  scriptureVerse: string;
  showDateStamp: boolean;
  dateStampText?: string;
  showLeadershipSignature: boolean;
  showShepherdSignature: boolean;
  elementOrder: CertificateElementKey[];
  visibleElements: Record<CertificateElementKey, boolean>;
}

export interface CertificateDesignSettings {
  defaultTemplate: CertificateTemplateConfig;
  categoryOverrides?: Record<string, Partial<CertificateTemplateConfig>>;
}

export interface HumanIntelligenceConfig {
  pastoralCare: {
    enableSundayBrief: boolean;
    briefGreetingTitle: string;
    showBirthdaysInBrief: boolean;
    showReturningFromVacation: boolean;
    showFirstTimersExpected: boolean;
    showMissedCheckIns: boolean;
    enableJourneyTimeline: boolean;
    enableBurnoutGuard: boolean;
    maxChildrenPerShepherd: number;
    maxHighRiskPerShepherd: number;
    shepherdMissedAlertCount: number;
  };
  sundayOps: {
    enablePickupPass: boolean;
    pickupPassChurches: string[];
    pickupCodePrefix: string;
    enableVoiceCheckIn: boolean;
  };
  familyAndTransitions: {
    enableParentSnapshot: boolean;
    weeklyLessonTheme: string;
    weeklyMemoryVerse: string;
    weeklyParentNote: string;
    enableTransitionHandoff: boolean;
    requirePhotoConsent: boolean;
  };
  leadershipForesight: {
    enableAskCmd: boolean;
    enableYoyFunnel: boolean;
    compareBaseYear: number;
    compareTargetYear: number;
  };
}

export interface FestiveSeasonConfig {
  enabled: boolean;
  mode: "AUTO" | "MANUAL";
  manualSeason: FestiveSeasonId;
  showSubtleParticles: boolean;
  schedules?: Partial<Record<Exclude<FestiveSeasonId, "NONE">, FestiveSeasonScheduleItem>>;
}

export interface YearlyChurchAwardsPlan {
  key: string; // e.g., "2026__UJ__ALL"
  year: number;
  church: string;
  branchId: string;
  minSundaysThreshold: number;
  categories: AwardCategoryConfig[];
  assignments: AwardAssignment[];
  certificateLogoUrl?: string;
  certificateBorderStyle?: "FESTIVE_CHRISTMAS" | "CLASSIC";
  leadershipSignatoryId?: string;
  leadershipSignatoryName?: string;
  leadershipSignatoryTitle?: string;
  updatedAt: string;
}

export interface DrivePhotoArchiveConfig {
  enabled: boolean;
  autoSyncOnCapture: boolean;
  pseudonymizeFilenames: boolean;
}

export interface AppSettings {
  organization?: AppOrganization;
  churches?: any;
  churchConfigs?: ChurchUnitConfig[];
  features?: any;
  permissions?: Record<string, string[]>;
  themeColors?: any;
  combineFnfAndFirstTimers?: boolean;
  attendanceCountMode?: "SUNDAY_ONLY" | "SUNDAY_AND_WEDNESDAY" | "ALL_DAYS";
  attendanceDays?: string[];
  showSundayAttendanceCountOnChildRecord?: boolean;
  sundayPrefillConfig?: SundayPrefillConfig;
  roleCategories?: RoleCategoryConfig[];
  autoGeneratePrayerWall?: boolean;
  statusAutomation?: StatusAutomationConfig;
  notificationConfig?: NotificationAlertConfig;
  drivePhotoArchive?: DrivePhotoArchiveConfig;
  shareLinks?: ShareableComponentLink[];
  awardCategoryCatalog?: AwardCategoryConfig[];
  yearEndAwards?: Record<string, YearlyChurchAwardsPlan>;
  festiveTheme?: FestiveSeasonConfig;
  customAppLogoUrl?: string;
  certificateDesign?: CertificateDesignSettings;
  humanIntelligence?: HumanIntelligenceConfig;
  lcVenues?: string[];
}

export interface AttendanceRecord {
  punctualMemberIds?: string[];
  id: string;
  date: string;
  churchId: string;
  branchId?: string;
  eventName?: string;
  presentMemberIds: string[];
  serviceMap?: any;
  lastUpdated?: number | string;
  attendanceType?: "SUNDAY" | "CELL";
  lcVenue?: string;
  lcVenueByMemberId?: Record<string, string>;
}

export interface CloudConfig {
  apiKey?: string;
  projectId?: string;
}

export interface OutreachSession {
  date?: string;
  status?: string;
  sessionType?: string;
  outcome?: string;
  assignedMemberIds?: string[];
  visitedMemberIds?: string[];
  id: string;
  completedBy?: string;
  teacherId?: string;
  startTime?: string;
  endTime?: string;
  notes?: string;
  branchId?: string;
}
export interface PrayerSlot {
  date?: string;
  isCompleted?: boolean;
  assignedMemberIds?: string[];
  durationMins?: number;
  id: string;
  dayOfWeek?: string;
  teacherId?: string;
  branchId?: string;
  completedBy?: string;
}

export interface AppData {
  members: Member[];
  attendance: AttendanceRecord[];
  settings: AppSettings;
  notifications?: Notification[];
  targets?: any;
  transactions?: Transaction[];
  outreachSessions?: OutreachSession[];
  prayerSchedule?: PrayerSlot[];
  lastUpdated?: string | number;
}
