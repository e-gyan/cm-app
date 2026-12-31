import React, { useState, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import {
  AppData,
  Member,
  MemberType,
  MemberStatus,
  VacationPeriod,
  type Church,
  type Role,
  PromotionRecord,
  AttendanceRecord,
  isFnfMember,
  isVisitorMember,
  isFnfCombined,
} from "../types";
import { isSundayAttendance, isCellAttendance, isWednesday, isBirthdayThisWeek, extractBirthMonthDay } from "../lib/dateUtils";
import {
  User,
  Users,
  Edit2,
  Archive, Calendar,
  X,
  Save,
  GraduationCap,
  Undo2,
  Home,
  HelpCircle,
  AlertCircle,
  AlertTriangle,
  Activity,
  Briefcase,
  ChevronDown,
  ChevronUp,
  Plus,
  Lock,
  Key,
  Heart,
  Hand,
  Trash2,
  Building2,
  Filter,
  Sun,
  Zap,
  LineChart,
  ArrowRightLeft,
  PartyPopper,
  Phone,
  MapPin,
  Smartphone,
  UserCircle,
  BadgeCheck,
  CheckCircle,
  Camera,
  UserPlus,
  Search,
  UserCheck,
  UserX,
  MoreHorizontal,
} from "lucide-react";
import {
  updateMember,
  addMember,
  deleteMember,
  bulkArchiveMembers,
  bulkRestoreMembers,
  buildArchiveSnapshot,
  mergeRestoredMemberFromSnapshot,
  syncHouseholdLinks,
  bulkDeleteMembers,
  computeChildYearlyAttendance,
  getMemberVacationPeriods,
  isDateInMemberVacation,
} from "../services/storageService";
import { uploadMemberPhoto, uploadMemberOriginalPhoto } from "../services/firebase";
import { archiveMemberPhotoToDrive } from "../services/driveArchiveClient";
import { sanitizeInput } from "../services/securityService";
import { hasRoleSubfeature, isSuperAdminUser } from "../lib/permissions";
import {
  matchesScope,
  getScopeDisplayLabel,
  getBranchDisplayName,
  getZoneDisplayName,
  setHookedTeacherId,
  isStaffOrTeacher,
  formatMemberDisplayName,
  getRoleDisplayLabel,
  stripMinisterialTitle,
  isMinisterialType,
  STAFF_MEMBER_TYPES,
  getEffectiveRoleCategories,
  getEligibleShepherdsForChurch,
  getChurchAgeRule,
  isAdminAccount,
  isTrueAdminLogin,
} from "../lib/teacherDivision";
import { MemberAvatar } from "./MemberAvatar";
import { ModalPortal } from "./ModalPortal";
import { SmoothHorizontalMenu } from "./SmoothHorizontalMenu";
import { ChildJourneyTimelineModal } from "./HumanIntelligenceHubCards";

const PhotoStudioModal = React.lazy(() =>
  import("./PhotoStudioModal").then((m) => ({ default: m.PhotoStudioModal })),
);
import { getEffectiveHumanIntelligenceConfig } from "../services/humanIntelligenceService";
import {
  auditArchivedMemberForRestore,
  ArchivedMemberAudit,
} from "../services/coherenceEngine";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";

interface MembersListProps {
  data: AppData;
  onUpdate: () => void;
  activeChurch: Church;
  currentUser: Member;
  activeBranchId?: string;
}

const MembersList: React.FC<MembersListProps> = ({
  data,
  onUpdate,
  activeChurch,
  currentUser,
  activeBranchId = "ALL",
}) => {
  const isLeadership = [
    "ADMIN",
    "SUPER_ADMIN",
    "ZONAL_HEAD",
    "BRANCH_COORDINATOR",
    "DIRECTORATE_HEAD",
  ].includes(currentUser.role || "");
  const isAdmin = isLeadership;
  const canSeeAdminAccounts = isTrueAdminLogin(currentUser);
  const isTeacher = currentUser.role === "TEACHER";
  const isSuperAdmin = isSuperAdminUser(currentUser);
  const canViewMembersTab =
    isSuperAdmin || hasRoleSubfeature(data, currentUser.role || "", "People Hub", "MEMBERS");
  const canViewTeachersTab =
    isSuperAdmin || hasRoleSubfeature(data, currentUser.role || "", "People Hub", "TEACHERS");
  const canAddMember =
    isSuperAdmin || hasRoleSubfeature(data, currentUser.role || "", "People Hub", "add_member");
  const canEditMember =
    isSuperAdmin || hasRoleSubfeature(data, currentUser.role || "", "People Hub", "edit_member");

  // Teachers can edit if they are viewing their own church and have edit/add permission
  const canManage =
    (isAdmin || (isTeacher && activeChurch === currentUser.assignedChurch)) &&
    (canAddMember || canEditMember);

  // Dynamic list of churches
  const availableChurches = Array.isArray(data.settings?.churches) ? data.settings?.churches : ["UJ", "LJ", "K", "I", "N"];

  // Tabs for the Central Hub
  const [hubTab, setHubTab] = useState<"MEMBERS" | "TEACHERS">(
    () =>
      (sessionStorage.getItem("members_hubTab") as "MEMBERS" | "TEACHERS") ||
      "MEMBERS",
  );
  const [filter, setFilter] = useState<"CM" | "ARCHIVED" | string>(
    () => sessionStorage.getItem("members_filter") || "CM",
  );

  // Church Filter for Admins
  const [churchFilter, setChurchFilter] = useState<Church | "All">(
    () =>
      (sessionStorage.getItem("members_churchFilter") as Church | "All") || "All",
  );
  const [sortOrder, setSortOrder] = useState<
    "A-Z" | "Z-A" | "ATTENDANCE_HIGH" | "ATTENDANCE_LOW" | "RECENTLY_ADDED" | "AGE_YOUNGEST" | "AGE_OLDEST"
  >(() => (sessionStorage.getItem("members_sortOrder") as any) || "A-Z");
  const [searchTerm, setSearchTerm] = useState("");
  React.useEffect(() => {
    if (hubTab === "MEMBERS" && !canViewMembersTab && canViewTeachersTab) {
      setHubTab("TEACHERS");
    } else if (hubTab === "TEACHERS" && !canViewTeachersTab && canViewMembersTab) {
      setHubTab("MEMBERS");
    }
  }, [hubTab, canViewMembersTab, canViewTeachersTab]);

  const [selectedShepherdFilter, setSelectedShepherdFilter] = useState<string>("ALL");
  const [showIncompleteOnly, setShowIncompleteOnly] = useState<boolean>(false);

  const getMissingChildFields = (m: Member): string[] => {
    if (isStaffOrTeacher(m)) return [];
    if (m.status === MemberStatus.ARCHIVED || m.status === MemberStatus.TRANSFERRED) return [];
    const missing: string[] = [];
    if (!m.birthDate || !m.birthDate.trim()) missing.push("DOB");
    if ((!m.parentPhone || !m.parentPhone.trim()) && (!m.phone || !m.phone.trim())) {
      missing.push("Parent Contact");
    }
    if (!m.gender || !m.gender.trim()) missing.push("Gender");
    return missing;
  };

  const incompleteChildStats = useMemo(() => {
    let total = 0;
    let missingDob = 0;
    let missingContact = 0;
    let missingGender = 0;
    data.members.forEach((m) => {
      if (!matchesScope(m, activeBranchId, data.settings?.organization)) return;
      if (isStaffOrTeacher(m)) return;
      if (m.status === MemberStatus.ARCHIVED || m.status === MemberStatus.TRANSFERRED) return;
      if (activeChurch !== "All" && activeChurch !== "CM" && m.assignedChurch !== activeChurch) return;
      const missing = getMissingChildFields(m);
      if (missing.length > 0) {
        total++;
        if (missing.includes("DOB")) missingDob++;
        if (missing.includes("Parent Contact")) missingContact++;
        if (missing.includes("Gender")) missingGender++;
      }
    });
    return { total, missingDob, missingContact, missingGender };
  }, [data.members, activeBranchId, activeChurch, data.settings?.organization]);

  const currentChurchScope =
    churchFilter !== "All"
      ? churchFilter
      : activeChurch !== "CM" && activeChurch !== "All"
      ? activeChurch
      : null;

  const availableShepherdsForChurch = useMemo(() => {
    return (data.members || []).filter(
      (m) =>
        matchesScope(m, activeBranchId, data.settings?.organization) &&
        isStaffOrTeacher(m) &&
        (canSeeAdminAccounts || !isAdminAccount(m)) &&
        m.status !== MemberStatus.ARCHIVED &&
        m.status !== MemberStatus.TRANSFERRED &&
        (!currentChurchScope || m.assignedChurch === currentChurchScope)
    );
  }, [data.members, activeBranchId, data.settings?.organization, currentChurchScope, canSeeAdminAccounts]);

  // Auto-reset shepherd filter if active selection is outside current church scope
  React.useEffect(() => {
    if (
      selectedShepherdFilter !== "ALL" &&
      selectedShepherdFilter !== "UNASSIGNED" &&
      !availableShepherdsForChurch.some((s) => s.id === selectedShepherdFilter)
    ) {
      setSelectedShepherdFilter("ALL");
    }
  }, [availableShepherdsForChurch, selectedShepherdFilter]);

  // Persist state changes
  React.useEffect(() => {
    sessionStorage.setItem("members_hubTab", hubTab);
  }, [hubTab]);
  React.useEffect(() => {
    sessionStorage.setItem("members_filter", filter);
  }, [filter]);
  React.useEffect(() => {
    sessionStorage.setItem("members_churchFilter", churchFilter);
  }, [churchFilter]);
  React.useEffect(() => {
    sessionStorage.setItem("members_sortOrder", sortOrder);
  }, [sortOrder]);

  // SELECTION STATE
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [sectionsOpen, setSectionsOpen] = useState<Record<string, boolean>>({});

  // MODAL STATES
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [memberToArchive, setMemberToArchive] = useState<Member | null>(null);
  const [memberToDelete, setMemberToDelete] = useState<Member | null>(null);
  const [isBulkArchiveConfirming, setIsBulkArchiveConfirming] = useState(false);
  const [isBulkDeleteConfirming, setIsBulkDeleteConfirming] = useState(false);
  const [transferMember, setTransferMember] = useState<Member | null>(null);
  const [transferTarget, setTransferTarget] = useState<string>("");
  const [transferBranchTarget, setTransferBranchTarget] = useState<string>("");
  const [transferZoneTarget, setTransferZoneTarget] = useState<string>("");

  // HISTORY MODAL STATE
  const [historyMemberId, setHistoryMemberId] = useState<string | null>(null);
  const [journeyMemberId, setJourneyMemberId] = useState<string | null>(null);
  const [restoreCandidate, setRestoreCandidate] = useState<Member | null>(null);
  const [restoreAudit, setRestoreAudit] = useState<ArchivedMemberAudit | null>(null);
  const [restoreDraft, setRestoreDraft] = useState<{
    assignedChurch: string;
    branchId: string;
    zoneId: string;
    type: MemberType;
    status: MemberStatus;
    assignedTeacherId: string;
    birthDate: string;
    parentPhone: string;
    gender: string;
  } | null>(null);
  const enableJourneyTimeline =
    getEffectiveHumanIntelligenceConfig(data.settings).pastoralCare.enableJourneyTimeline;
  const [selectedHistoryMonth, setSelectedHistoryMonth] = useState<string | null>(null);
  const [historyStatusFilter, setHistoryStatusFilter] = useState<"ALL" | "PRESENT" | "ABSENT" | "VACATION">("ALL");

  // DESKTOP UNIFIED ROW ACTIONS POPOVER STATE
  const [desktopActionMenu, setDesktopActionMenu] = useState<{
    member: Member;
    isTeacherSection: boolean;
    top: number;
    left: number;
    openUpward: boolean;
  } | null>(null);

  React.useEffect(() => {
    if (!desktopActionMenu) return;
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setDesktopActionMenu(null);
    };
    const handleResizeOrScroll = () => setDesktopActionMenu(null);
    window.addEventListener("keydown", handleKey);
    window.addEventListener("resize", handleResizeOrScroll);
    window.addEventListener("scroll", handleResizeOrScroll, true);
    return () => {
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("resize", handleResizeOrScroll);
      window.removeEventListener("scroll", handleResizeOrScroll, true);
    };
  }, [desktopActionMenu]);

  const toggleDesktopActionMenu = (
    e: React.MouseEvent<HTMLButtonElement>,
    member: Member,
    isTeacherSec: boolean,
  ) => {
    e.stopPropagation();
    if (desktopActionMenu?.member.id === member.id) {
      setDesktopActionMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 224;
    const estimatedHeight = 300;
    const openUpward =
      window.innerHeight - rect.bottom < estimatedHeight && rect.top > 240;
    const top = openUpward
      ? Math.max(12, rect.top - 6)
      : Math.min(window.innerHeight - 16, rect.bottom + 6);
    const left = Math.max(
      12,
      Math.min(window.innerWidth - menuWidth - 12, rect.right - menuWidth),
    );
    setDesktopActionMenu({
      member,
      isTeacherSection: isTeacherSec,
      top,
      left,
      openUpward,
    });
  };

  React.useEffect(() => {
    setSelectedHistoryMonth(null);
    setHistoryStatusFilter("ALL");
  }, [historyMemberId]);

  // BULK ROLE & STATUS STATE
  const [isBulkModifyModalOpen, setIsBulkModifyModalOpen] = useState(false);
  const [bulkModifyRole, setBulkModifyRole] = useState<string>("");
  const [bulkModifyStatus, setBulkModifyStatus] = useState<string>("");
  const [isBulkModifying, setIsBulkModifying] = useState(false);

  // BULK ADD STATE
  const [isBulkAddModalOpen, setIsBulkAddModalOpen] = useState(false);
  const [bulkNames, setBulkNames] = useState("");
  const [isBulkAdding, setIsBulkAdding] = useState(false);

  // BULK ASSIGN STATE
  const [isBulkAssignModalOpen, setIsBulkAssignModalOpen] = useState(false);
  const [bulkAssignData, setBulkAssignData] = useState<{ zoneId: string; branchId: string }>({
    zoneId: "",
    branchId: "",
  });
  const [isBulkAssigning, setIsBulkAssigning] = useState(false);

  // BULK GENDER STATE
  const [isBulkGenderModalOpen, setIsBulkGenderModalOpen] = useState(false);
  const [bulkGenderValue, setBulkGenderValue] = useState<"MALE" | "FEMALE" | "">("");
  const [isBulkGendering, setIsBulkGendering] = useState(false);

  // TOAST NOTIFICATION
  const [toastMessage, setToastMessage] = useState<{ title: string, message: string } | null>(null);

  // PHOTO STUDIO STATE
  const [isPhotoStudioOpen, setIsPhotoStudioOpen] = useState(false);

  // FORM DATA
  const [formData, setFormData] = useState<Partial<Member>>({
    name: "",
    type: MemberType.MEMBER,
    status: MemberStatus.ACTIVE,
    birthDate: "",
    assignedChurch: activeChurch === "CM" ? "UJ" : activeChurch,
    role: "NONE",
    passcode: "",
    isAccessActive: false,
    phone: "",
    parentPhone: "",
    address: "",
    gpsCoordinates: "",
    branchId: activeBranchId === "ALL" ? "" : activeBranchId,
    zoneId: currentUser.zoneId || "",
    photoUrl: "",
  });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [householdLinkCategory, setHouseholdLinkCategory] = useState<string>(MemberType.MEMBER);
  const [linkedHouseholdIds, setLinkedHouseholdIds] = useState<string[]>([]);
  const [syncSharedFamilyDetails, setSyncSharedFamilyDetails] = useState<boolean>(true);
  const [gpsStatus, setGpsStatus] = useState<"idle" | "locating" | "success" | "error">("idle");
  const [gpsMessage, setGpsMessage] = useState<string>("");
  const gpsPromptedRef = React.useRef<boolean>(false);

  const requestExactGpsLocation = (force: boolean = false) => {
    if (!force && (gpsPromptedRef.current || (formData.gpsCoordinates && formData.gpsCoordinates.trim().length > 0))) {
      return;
    }
    if (typeof window === "undefined" || !("geolocation" in navigator)) {
      setGpsStatus("error");
      setGpsMessage("Location services are not supported on this device.");
      return;
    }
    gpsPromptedRef.current = true;
    setGpsStatus("locating");
    setGpsMessage("Requesting location permission...");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = position.coords.latitude.toFixed(6);
        const lng = position.coords.longitude.toFixed(6);
        setFormData((prev) => ({ ...prev, gpsCoordinates: `${lat}, ${lng}` }));
        setGpsStatus("success");
        setGpsMessage("Exact location captured automatically.");
      },
      (err) => {
        setGpsStatus("error");
        if (err.code === 1) {
          setGpsMessage("Location permission denied. You can enter coordinates manually.");
        } else if (err.code === 2) {
          setGpsMessage("Location unavailable. Check device GPS and try again.");
        } else {
          setGpsMessage("Location request timed out. Tap Locate to retry.");
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  };
  const [vacationMember, setVacationMember] = useState<Member | null>(null);
  const [vacationStart, setVacationStart] = useState("");
  const [vacationEnd, setVacationEnd] = useState("");
  const [vacationNote, setVacationNote] = useState("");
  const pendingOriginalPhotoRef = useRef<string | undefined>(undefined);

  const handleSavePhotoStudio = async (dataUrl: string, originalDataUrl?: string) => {
    try {
      const targetId = editingId || `temp-${Date.now()}`;
      const driveCfg = data.settings?.drivePhotoArchive;
      const shouldAutoArchiveDrive =
        driveCfg?.enabled !== false && driveCfg?.autoSyncOnCapture !== false;

      // 1. Immediately apply the 256x256 WebP portrait to form state (0ms latency)
      setFormData((prev) => ({ ...prev, photoUrl: dataUrl }));

      if (!editingId) {
        // Stash EXIF-stripped original photo until the new member record is created
        pendingOriginalPhotoRef.current = originalDataUrl || dataUrl;
      }

      // 2. If editing an existing member, persist immediately so the change is locked in
      if (editingId) {
        updateMember(editingId, { photoUrl: dataUrl })
          .then(() => onUpdate())
          .catch(console.error);
      }

      setToastMessage({
        title: "Portrait Saved",
        message: originalDataUrl
          ? "Studio portrait and original photo queued for DB and Drive."
          : "Studio portrait applied to record.",
      });
      setTimeout(() => setToastMessage(null), 4000);

      // 3. Asynchronously upload studio portrait to cloud storage in the background (non-blocking)
      uploadMemberPhoto(targetId, dataUrl)
        .then((uploadedUrl) => {
          if (uploadedUrl && uploadedUrl !== dataUrl) {
            setFormData((prev) => ({ ...prev, photoUrl: uploadedUrl }));
            if (editingId) {
              updateMember(editingId, { photoUrl: uploadedUrl }).catch(console.error);
            }
          }
        })
        .catch((err) => {
          console.warn("Background photo sync notice:", err);
        });

      // 4. For existing members, also store the EXIF-stripped original photo in DB and archive to Google Drive
      if (editingId && originalDataUrl) {
        uploadMemberOriginalPhoto(editingId, originalDataUrl)
          .then((origUrl) => {
            if (origUrl) {
              updateMember(editingId, { originalPhotoUrl: origUrl }).catch(console.error);
            }
          })
          .catch((err) => {
            console.warn("Background original photo DB sync notice:", err);
          });

        if (shouldAutoArchiveDrive) {
          const existingMember = data.members.find((m) => m.id === editingId);
          archiveMemberPhotoToDrive({
            memberId: editingId,
            memberName: (formData.name || existingMember?.name || "Member").trim(),
            type: (formData.type || existingMember?.type) as string,
            role: (formData.role || existingMember?.role) as string,
            assignedChurch: (formData.assignedChurch || existingMember?.assignedChurch) as string,
            imageDataUrl: originalDataUrl,
            pseudonymizeFilename: Boolean(driveCfg?.pseudonymizeFilenames),
            preserveExistingOnly: false,
          })
            .then((res) => {
              if (res.ok && res.fileId) {
                updateMember(editingId, {
                  drivePhotoFileId: res.fileId,
                  drivePhotoSyncedAt: new Date().toISOString(),
                }).catch(console.error);
              }
            })
            .catch(() => {
              // Non-blocking: DB remains primary store if Drive is offline or unconfigured
            });
        }
      }
    } catch (err) {
      console.error("Failed to save portrait:", err);
    }
  };

  const openEditModal = (member: Member) => {
    setEditingId(member.id);
    setFormData({
      name: member.name,
      type: member.type,
      status: member.status,
      birthDate: member.birthDate || "",
      assignedChurch: member.assignedChurch || "UJ",
      role: member.role || "NONE",
      passcode: member.passcode || "",
      isAccessActive: member.isAccessActive || false,
      phone: member.phone || "",
      parentPhone: member.parentPhone || "",
      address: member.address || "",
      gpsCoordinates: member.gpsCoordinates || "",
      branchId: member.branchId || "",
      zoneId: member.zoneId || "",
      gender: member.gender || undefined,
      photoUrl: member.photoUrl || "",
      assignedTeacherId: member.assignedTeacherId || "",
      householdName: member.householdName || "",
      householdId: member.householdId || "",
    });
    const existingLinked =
      member.householdId && !member.householdId.startsWith("SOLO")
        ? data.members
            .filter(
              (m) =>
                m.id !== member.id &&
                m.householdId === member.householdId &&
                m.status !== MemberStatus.ARCHIVED &&
                m.status !== MemberStatus.TRANSFERRED,
            )
            .map((m) => m.id)
        : [];
    setLinkedHouseholdIds(existingLinked);
    setSyncSharedFamilyDetails(true);
    setHouseholdLinkCategory(MemberType.MEMBER);
    setGpsStatus("idle");
    setGpsMessage("");
    gpsPromptedRef.current = false;
    setIsEditModalOpen(true);
  };

  const openCreateModal = () => {
    setEditingId(null);
    setFormData({
      name: "",
      type: hubTab === "TEACHERS" ? MemberType.TEACHER : MemberType.MEMBER,
      status: MemberStatus.ACTIVE,
      birthDate: "",
      assignedChurch: activeChurch === "CM" ? "UJ" : activeChurch,
      role: "NONE",
      passcode: "",
      isAccessActive: false,
      phone: "",
      parentPhone: "",
      address: "",
      gpsCoordinates: "",
      branchId: activeBranchId === "ALL" ? "" : activeBranchId,
      zoneId: currentUser.zoneId || "",
      gender: undefined,
      photoUrl: "",
      assignedTeacherId: "",
      householdName: "",
      householdId: "",
    });
    setLinkedHouseholdIds([]);
    setSyncSharedFamilyDetails(true);
    setHouseholdLinkCategory(MemberType.MEMBER);
    setGpsStatus("idle");
    setGpsMessage("");
    gpsPromptedRef.current = false;
    setIsCreateModalOpen(true);
  };

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkNames.trim()) return;

    const names = bulkNames
      .split(/\r?\n|,/)
      .map((n) => n.trim())
      .filter((n) => n.length > 0);

    setBulkNames("");
    setIsBulkAddModalOpen(false);

    let addedCount = 0;
    for (const name of names) {
      const mId = crypto.randomUUID();
      const newMember = {
        id: mId,
        name: name,
        type: MemberType.MEMBER,
        churchId: activeChurch === "CM" ? "UJ" : activeChurch,
        assignedChurch: activeChurch === "CM" ? "UJ" : (activeChurch as Church),
        passcode: "",
        status: MemberStatus.ACTIVE,
        joinedDate: new Date().toISOString(),
        addedAt: Date.now(),
        branchId: activeBranchId === "ALL" ? "" : activeBranchId,
        zoneId: currentUser.zoneId || "",
      };
      addMember(newMember as Member);
      addedCount++;
    }

    onUpdate();
    setToastMessage({ title: "Members Added", message: `Successfully added ${addedCount} members.` });
    setTimeout(() => setToastMessage(null), 5000);
  };

  const handleBulkAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.size === 0) return;

    const ids = Array.from(selectedIds);
    setIsBulkAssignModalOpen(false);
    setSelectedIds(new Set());

    let updatedCount = 0;
    for (const id of ids) {
      const member = data.members.find((m) => m.id === id);
      if (member) {
        updateMember(id, {
          ...member,
          zoneId: bulkAssignData.zoneId,
          branchId: bulkAssignData.branchId,
        });
        updatedCount++;
      }
    }

    onUpdate();
    setToastMessage({ title: "Assignment Complete", message: `Successfully assigned ${updatedCount} members.` });
    setTimeout(() => setToastMessage(null), 5000);
  };

  const handleBulkGenderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.size === 0 || !bulkGenderValue) return;

    const ids = Array.from(selectedIds);
    const gender = bulkGenderValue as "MALE" | "FEMALE";
    setIsBulkGenderModalOpen(false);
    setSelectedIds(new Set());

    let updatedCount = 0;
    for (const id of ids) {
      const member = data.members.find((m) => m.id === id);
      if (member) {
        updateMember(id, { ...member, gender });
        updatedCount++;
      }
    }

    onUpdate();
    setToastMessage({ title: "Gender Update Complete", message: `Successfully updated gender for ${updatedCount} members.` });
    setTimeout(() => setToastMessage(null), 5000);
  };

  const handleBulkModifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.size === 0 || (!bulkModifyRole && !bulkModifyStatus)) return;
    setIsBulkModifying(true);
    const idsToUpdate = Array.from(selectedIds);
    setSelectedIds(new Set());
    setIsBulkModifyModalOpen(false);
    setIsBulkModifying(false);

    let updatedCount = 0;
    for (const id of idsToUpdate) {
      const m = data.members.find((mem) => mem.id === id);
      if (m) {
        const updates: Partial<Member> = {};
        if (bulkModifyRole) {
          updates.type = bulkModifyRole as MemberType;
          if (isMinisterialType(bulkModifyRole)) {
            updates.name = stripMinisterialTitle(m.name);
          }
        }
        if (bulkModifyStatus) {
          updates.status = bulkModifyStatus as MemberStatus;
          if (m.status === MemberStatus.INCONSISTENT && bulkModifyStatus === MemberStatus.ACTIVE) {
            updates.lastActivationDate = new Date().toISOString();
          }
        }
        await updateMember(id, updates);
        updatedCount++;
      }
    }
    onUpdate();
    setToastMessage({
      title: "Bulk Update Complete",
      message: `Updated ${updatedCount} selected record${updatedCount === 1 ? "" : "s"}.`,
    });
    setTimeout(() => setToastMessage(null), 4000);
  };

  const handleSave = async () => {
    if (!formData.name) return;

    // Sanitize inputs (store plain name without ministerial title so login stays title-free)
    const rawCleanName = sanitizeInput(formData.name);
    const cleanName = isMinisterialType(formData.type)
      ? stripMinisterialTitle(rawCleanName)
      : rawCleanName;

    if (editingId) {
      // UPDATE EXISTING
      const original = data.members.find((m) => m.id === editingId);
      if (original) {
        const rawAssignedShepherd = (formData as any).assignedTeacherId;
        const assignedShepherd =
          rawAssignedShepherd === ""
            ? "UNASSIGNED"
            : rawAssignedShepherd !== undefined
              ? rawAssignedShepherd || "UNASSIGNED"
              : original.assignedTeacherId;

        let sharedHouseholdId = original.householdId;
        const cleanHouseholdName = formData.householdName?.trim() || undefined;
        if (linkedHouseholdIds.length > 0) {
          if (!sharedHouseholdId || sharedHouseholdId.startsWith("SOLO")) {
            const linkedExistingId = linkedHouseholdIds
              .map((lid) => data.members.find((mm) => mm.id === lid)?.householdId)
              .find((hid) => hid && !hid.startsWith("SOLO"));
            sharedHouseholdId = linkedExistingId || `FAM-${Date.now()}`;
          }
        } else if (original.householdId && !original.householdId.startsWith("SOLO")) {
          sharedHouseholdId = undefined;
        }

        let updatedMember = {
          ...original,
          ...formData,
          name: cleanName,
          assignedTeacherId: assignedShepherd,
          householdId: sharedHouseholdId,
          householdName: cleanHouseholdName,
        } as Member;

        setHookedTeacherId(
          updatedMember,
          assignedShepherd === "UNASSIGNED" ? undefined : assignedShepherd,
        );

        // Check for promotion/transfer
        if (original.assignedChurch !== formData.assignedChurch) {
          const promotion: PromotionRecord = {
            date: new Date().toISOString(),
            fromChurch: original.assignedChurch,
            toChurch: formData.assignedChurch as Church,
          };
          updatedMember.promotionHistory = [
            ...(original.promotionHistory || []),
            promotion,
          ];
          updatedMember.assignedChurch = formData.assignedChurch;
        }

        // Check for Inconsistent -> Active/FNF/Member status change
        if (
          original.status === MemberStatus.INCONSISTENT &&
          updatedMember.status === MemberStatus.ACTIVE
        ) {
          updatedMember.lastActivationDate = new Date().toISOString();
        }

        const linkedIdsToSync = [...linkedHouseholdIds];
        const previousHouseholdId = original.householdId;
        const householdNameChanged =
          (cleanHouseholdName || "") !== (original.householdName?.trim() || "");
        const changedSharedKeys: Array<"parentPhone" | "address" | "gpsCoordinates"> = [];
        if ((formData.parentPhone?.trim() || "") !== (original.parentPhone?.trim() || "")) {
          changedSharedKeys.push("parentPhone");
        }
        if ((formData.address?.trim() || "") !== (original.address?.trim() || "")) {
          changedSharedKeys.push("address");
        }
        if ((formData.gpsCoordinates?.trim() || "") !== (original.gpsCoordinates?.trim() || "")) {
          changedSharedKeys.push("gpsCoordinates");
        }
        const shouldRunHouseholdSync =
          linkedIdsToSync.length > 0 ||
          Boolean(previousHouseholdId && !previousHouseholdId.startsWith("SOLO"));

        setIsEditModalOpen(false);
        setEditingId(null);
        try {
          await updateMember(editingId, updatedMember);
          // Atomically sync bidirectional sibling links and shared family details across ALL linked siblings
          let syncedCount = 0;
          if (shouldRunHouseholdSync) {
            const syncRes = await syncHouseholdLinks(editingId, linkedIdsToSync, {
              previousHouseholdId,
              explicitHouseholdName: cleanHouseholdName,
              householdNameChanged,
              sharedFamilyFields: {
                parentPhone: formData.parentPhone?.trim() || undefined,
                address: formData.address?.trim() || undefined,
                gpsCoordinates: formData.gpsCoordinates?.trim() || undefined,
              },
              changedSharedKeys,
              syncSharedFields: syncSharedFamilyDetails,
            });
            syncedCount = syncRes.syncedSiblingCount || 0;
          }
          await onUpdate();
          const bdayNow = isBirthdayThisWeek(updatedMember.birthDate);
          const promoNow = getPromotionStatus(updatedMember.assignedChurch as Church, updatedMember.birthDate);
          const siblingSyncNote =
            syncedCount > 0
              ? ` Synced across ${syncedCount} linked ${syncedCount === 1 ? "sibling" : "siblings"}.`
              : "";
          setToastMessage({
            title: bdayNow ? "🎂 Birthday This Week!" : "Record Updated",
            message: bdayNow
              ? `${updatedMember.name}'s birthday falls this week and is now highlighted across the app.${siblingSyncNote}`
              : promoNow.label === "YES" || promoNow.label === "SOON"
              ? `${updatedMember.name} updated (${getCheckColumnName()}: ${promoNow.label}${promoNow.remainingText ? ` • ${promoNow.remainingText}` : ""}).${siblingSyncNote}`
              : `${updatedMember.name}'s profile was updated.${siblingSyncNote}`,
          });
          setTimeout(() => setToastMessage(null), 4000);
        } catch (err) {
          console.error("Failed to update member:", err);
        }
        return;
      }
      setIsEditModalOpen(false);
    } else {
      // CREATE NEW
      const mId = crypto.randomUUID();
      const assignedShepherd = (formData as any).assignedTeacherId || undefined;
      const cleanHouseholdName = formData.householdName?.trim() || undefined;
      let sharedHouseholdId: string | undefined = undefined;
      if (linkedHouseholdIds.length > 0) {
        const linkedExistingId = linkedHouseholdIds
          .map((lid) => data.members.find((mm) => mm.id === lid)?.householdId)
          .find((hid) => hid && !hid.startsWith("SOLO"));
        sharedHouseholdId = linkedExistingId || `FAM-${Date.now()}`;
      }

      const newMember: Member = {
        id: mId,
        type: formData.type || MemberType.MEMBER,
        assignedChurch: formData.assignedChurch || (activeChurch === "CM" ? "UJ" : (activeChurch as Church)),
        churchId: formData.assignedChurch || (activeChurch === "CM" ? "UJ" : activeChurch),
        status: formData.status || MemberStatus.ACTIVE,
        birthDate: formData.birthDate,
        passcode: formData.birthDate || "",
        joinedDate: new Date().toISOString(),
        addedAt: Date.now(),
        ...formData,
        name: cleanName,
        assignedTeacherId: assignedShepherd,
        householdId: sharedHouseholdId,
        householdName: cleanHouseholdName,
      } as Member;

      if (assignedShepherd) {
        setHookedTeacherId(newMember, assignedShepherd);
      }

      const linkedIdsToSync = [...linkedHouseholdIds];
      const capturedOriginalForNewMember = pendingOriginalPhotoRef.current;
      pendingOriginalPhotoRef.current = undefined;
      setIsCreateModalOpen(false);
      setEditingId(null);
      try {
        await addMember(newMember);
        if (capturedOriginalForNewMember) {
          uploadMemberOriginalPhoto(newMember.id, capturedOriginalForNewMember)
            .then((origUrl) => {
              if (origUrl) {
                updateMember(newMember.id, { originalPhotoUrl: origUrl }).catch(console.error);
              }
            })
            .catch(() => {});

          const driveCfg = data.settings?.drivePhotoArchive;
          if (driveCfg?.enabled !== false && driveCfg?.autoSyncOnCapture !== false) {
            archiveMemberPhotoToDrive({
              memberId: newMember.id,
              memberName: newMember.name,
              type: newMember.type,
              role: newMember.role,
              assignedChurch: newMember.assignedChurch,
              imageDataUrl: capturedOriginalForNewMember,
              pseudonymizeFilename: Boolean(driveCfg?.pseudonymizeFilenames),
              preserveExistingOnly: false,
            })
              .then((res) => {
                if (res.ok && res.fileId) {
                  updateMember(newMember.id, {
                    drivePhotoFileId: res.fileId,
                    drivePhotoSyncedAt: new Date().toISOString(),
                  }).catch(console.error);
                }
              })
              .catch(() => {});
          }
        }
        let syncedNewCount = 0;
        if (linkedIdsToSync.length > 0) {
          const changedForNew: Array<"parentPhone" | "address" | "gpsCoordinates"> = [];
          if (formData.parentPhone?.trim()) changedForNew.push("parentPhone");
          if (formData.address?.trim()) changedForNew.push("address");
          if (formData.gpsCoordinates?.trim()) changedForNew.push("gpsCoordinates");
          const syncRes = await syncHouseholdLinks(newMember.id, linkedIdsToSync, {
            explicitHouseholdName: cleanHouseholdName,
            householdNameChanged: Boolean(cleanHouseholdName),
            sharedFamilyFields: {
              parentPhone: formData.parentPhone?.trim() || undefined,
              address: formData.address?.trim() || undefined,
              gpsCoordinates: formData.gpsCoordinates?.trim() || undefined,
            },
            changedSharedKeys: changedForNew,
            syncSharedFields: syncSharedFamilyDetails,
          });
          syncedNewCount = syncRes.syncedSiblingCount || 0;
        }
        await onUpdate();
        const bdayNow = isBirthdayThisWeek(newMember.birthDate);
        const siblingSyncNote =
          syncedNewCount > 0
            ? ` Linked with ${syncedNewCount} ${syncedNewCount === 1 ? "sibling" : "siblings"}.`
            : "";
        setToastMessage({
          title: bdayNow ? "🎂 Member Added (Birthday This Week!)" : "Member Added",
          message: bdayNow
            ? `${newMember.name} added and immediately highlighted for Birthday Week!${siblingSyncNote}`
            : `${newMember.name} has been added to ${newMember.assignedChurch} Church.${siblingSyncNote}`,
        });
        setTimeout(() => setToastMessage(null), 4000);
      } catch (err) {
        console.error("Failed to add member:", err);
      }
      return;
    }
    setEditingId(null);
    onUpdate();
  };

  const archiveMember = (member: Member) => {
    setMemberToArchive(member);
  };

  const confirmArchiveSingle = () => {
    if (memberToArchive) {
      const target = memberToArchive;
      setMemberToArchive(null);
      updateMember(target.id, {
        status: MemberStatus.ARCHIVED,
        archivedSnapshot: buildArchiveSnapshot(target, "ARCHIVED"),
      }).catch((err) => {
        console.error("Failed to archive member:", err);
      });
      onUpdate();
    }
  };

  const getTransferOptions = (currentChurch: string): string[] => {
    const defaultChurches: string[] = ["UJ", "LJ", "K", "I"];
    const allChurches = Array.from(new Set([...defaultChurches, ...availableChurches]));
    const otherChurches = allChurches.filter((c) => c !== currentChurch && c !== "CM" && c !== "All");
    return [...otherChurches, "ARCHIVED"];
  };

  const openTransferModal = (member: Member) => {
    setTransferMember(member);
    setTransferTarget(member.assignedChurch || "UJ");
    const allBranches = data.settings.organization?.zones?.flatMap((z) => z.branches || []) || [];
    const validBranch = allBranches.find((b) => (b.id || b.name) === member.branchId);
    const initialBranchId = validBranch
      ? (validBranch.id || validBranch.name)
      : (allBranches[0] ? (allBranches[0].id || allBranches[0].name) : (member.branchId || ""));
    setTransferBranchTarget(initialBranchId);

    let matchedZone = "";
    if (data.settings.organization?.zones && initialBranchId) {
      const foundZone = data.settings.organization.zones.find((z) =>
        z.branches?.some((b) => (b.id || b.name) === initialBranchId)
      );
      if (foundZone) {
        matchedZone = foundZone.id || foundZone.name;
      }
    }
    setTransferZoneTarget(matchedZone || member.zoneId || "");
  };

  const confirmTransfer = async () => {
    if (!transferMember) return;

    const isTeensTransfer = (transferTarget as string) === "Teens";
    const isArchiving = (transferTarget as string) === "ARCHIVED" || isTeensTransfer;
    const targetChurch = isArchiving ? transferMember.assignedChurch : (transferTarget as Church);
    const targetBranch = transferBranchTarget.trim();
    const targetZone = transferZoneTarget.trim();

    const churchChanged = targetChurch !== transferMember.assignedChurch;
    const branchChanged = targetBranch !== (transferMember.branchId || "");
    const archivingChanged = isArchiving && transferMember.status !== MemberStatus.ARCHIVED;

    if (!churchChanged && !branchChanged && !archivingChanged && !isTeensTransfer) {
      setTransferMember(null);
      setTransferTarget("");
      setTransferBranchTarget("");
      setTransferZoneTarget("");
      return;
    }

    const promotion: PromotionRecord = {
      date: new Date().toISOString(),
      fromChurch: transferMember.assignedChurch,
      toChurch: isTeensTransfer ? "Teens" : targetChurch,
    };

    const updatedMember: Member = {
      ...transferMember,
      assignedChurch: targetChurch,
      branchId: targetBranch || transferMember.branchId || undefined,
      zoneId: targetZone || transferMember.zoneId || undefined,
      // Keep assignedTeacherId and all child details intact so a future restore recovers everything seamlessly
      assignedTeacherId: transferMember.assignedTeacherId,
      status: isArchiving ? MemberStatus.ARCHIVED : transferMember.status,
      ...(isArchiving
        ? {
            archivedSnapshot:
              transferMember.archivedSnapshot ||
              buildArchiveSnapshot(
                transferMember,
                isTeensTransfer ? "TEENS_TRANSFER" : "ARCHIVED",
              ),
          }
        : {}),
      promotionHistory: [
        ...(transferMember.promotionHistory || []),
        promotion,
      ],
    };

    const mId = transferMember.id;
    const memberName = formatMemberDisplayName(transferMember);
    setTransferMember(null);
    setTransferTarget("");
    setTransferBranchTarget("");
    setTransferZoneTarget("");

    updateMember(mId, updatedMember).catch((err) => {
      console.error("Failed to transfer member:", err);
    });

    const destinationParts = [];
    if (isTeensTransfer) {
      destinationParts.push("Teens Church (Archived)");
    } else if (churchChanged || isArchiving) {
      destinationParts.push(
        isArchiving
          ? "Archived"
          : targetChurch === "UJ"
            ? "Upper Junior (UJ)"
            : targetChurch === "LJ"
              ? "Lower Junior (LJ)"
              : targetChurch === "K"
                ? "Kindergarten (K)"
                : targetChurch === "I"
                  ? "Infants (I)"
                  : targetChurch
      );
    }
    if (branchChanged && targetBranch) {
      destinationParts.push(`Branch: ${getBranchDisplayName(targetBranch, data.settings?.organization)}`);
    }

    setToastMessage({
      title: "Transfer Successful",
      message: `${memberName} was transferred to ${destinationParts.join(" • ") || "new target"}.`,
    });
    setTimeout(() => setToastMessage(null), 3500);
    onUpdate();
  };
  const restoreMember = (member: Member) => {
    const audit = auditArchivedMemberForRestore(
      member,
      data.members,
      data.settings,
      activeChurch,
      activeBranchId,
      data.attendance,
    );
    setRestoreCandidate(member);
    setRestoreAudit(audit);
    setRestoreDraft({ ...audit.suggestedPatch });
  };

  const handleConfirmRestore = () => {
    if (!restoreCandidate || !restoreDraft) return;
    const restoredName = restoreCandidate.name;
    const targetChurch = restoreDraft.assignedChurch;
    const targetRole = restoreDraft.type;
    const targetStatus = restoreDraft.status;
    const updatedProfile = mergeRestoredMemberFromSnapshot(restoreCandidate, {
      assignedChurch: targetChurch,
      branchId: restoreDraft.branchId || restoreCandidate.branchId,
      zoneId: restoreDraft.zoneId || restoreCandidate.zoneId,
      type: targetRole,
      status: targetStatus,
      assignedTeacherId: restoreDraft.assignedTeacherId || undefined,
      birthDate: restoreDraft.birthDate || restoreCandidate.birthDate,
      parentPhone: restoreDraft.parentPhone || restoreCandidate.parentPhone,
      gender: restoreDraft.gender || restoreCandidate.gender,
    });

    updateMember(restoreCandidate.id, updatedProfile).catch(console.error);
    setRestoreCandidate(null);
    setRestoreAudit(null);
    setRestoreDraft(null);

    // Ensure restored child/shepherd is immediately visible in active view
    setFilter("CM");
    if (
      (activeChurch === "CM" || activeChurch === "All") &&
      churchFilter !== "All" &&
      churchFilter !== targetChurch
    ) {
      setChurchFilter(targetChurch as Church);
    }

    setToastMessage({
      title: "Restored Successfully",
      message: `${restoredName} was restored with all details intact in ${targetChurch} (${targetRole} · ${targetStatus}).`,
    });
    setTimeout(() => setToastMessage(null), 4000);
    onUpdate();
  };

  const handleBulkRestore = () => {
    if (selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    const count = ids.length;
    setSelectedIds(new Set());
    bulkRestoreMembers(ids)
      .then(() => {
        setFilter("CM");
        setToastMessage({
          title: "Restored Successfully",
          message: `${count} archived ${count === 1 ? "profile was" : "profiles were"} restored with all preserved details intact.`,
        });
        setTimeout(() => setToastMessage(null), 4000);
        onUpdate();
      })
      .catch((err) => {
        console.error("Failed to bulk restore members:", err);
      });
  };

  const handleAddVacationPeriod = async () => {
    if (!vacationMember || !vacationStart || !vacationEnd) return;
    const start = vacationStart <= vacationEnd ? vacationStart : vacationEnd;
    const end = vacationEnd >= vacationStart ? vacationEnd : vacationStart;
    const existing = getMemberVacationPeriods(vacationMember);
    const newPeriod: VacationPeriod = {
      id: `vac-${Date.now()}`,
      startDate: start,
      endDate: end,
      note: vacationNote.trim() || undefined,
      createdAt: new Date().toISOString(),
    };
    const nextPeriods = [newPeriod, ...existing].sort((a, b) =>
      b.startDate.localeCompare(a.startDate),
    );
    const updatedMember: Member = {
      ...vacationMember,
      vacationPeriods: nextPeriods,
      vacationStartDate: nextPeriods[0]?.startDate || "",
      vacationEndDate: nextPeriods[0]?.endDate || "",
    };
    setVacationMember(updatedMember);
    setVacationStart("");
    setVacationEnd("");
    setVacationNote("");
    try {
      await updateMember(vacationMember.id, updatedMember);
      onUpdate();
    } catch (err) {
      console.error("Failed to save vacation period:", err);
    }
  };

  const handleRemoveVacationPeriod = async (periodId: string) => {
    if (!vacationMember) return;
    const existing = getMemberVacationPeriods(vacationMember);
    const nextPeriods = existing.filter((p) => p.id !== periodId);
    const updatedMember: Member = {
      ...vacationMember,
      vacationPeriods: nextPeriods,
      vacationStartDate: nextPeriods[0]?.startDate || "",
      vacationEndDate: nextPeriods[0]?.endDate || "",
    };
    setVacationMember(updatedMember);
    try {
      await updateMember(vacationMember.id, updatedMember);
      onUpdate();
    } catch (err) {
      console.error("Failed to remove vacation period:", err);
    }
  };

  const handleDeletePermanent = (member: Member) => {
    setMemberToDelete(member);
  };
  const confirmDeleteSingle = () => {
    if (memberToDelete) {
      deleteMember(memberToDelete.id);
      setMemberToDelete(null);
      onUpdate();
    }
  };

  const toggleSelection = (id: string) => {
    const newSelection = new Set(selectedIds);
    if (newSelection.has(id)) newSelection.delete(id);
    else newSelection.add(id);
    setSelectedIds(newSelection);
  };

  const toggleSelectAll = (members: Member[]) => {
    const allIds = members.map((m) => m.id);
    const allSelected = allIds.every((id) => selectedIds.has(id));
    const newSelection = new Set(selectedIds);
    if (allSelected) allIds.forEach((id) => newSelection.delete(id));
    else allIds.forEach((id) => newSelection.add(id));
    setSelectedIds(newSelection);
  };

  const handleBulkArchive = () => {
    if (selectedIds.size === 0) return;
    setIsBulkArchiveConfirming(true);
  };

  const confirmBulkArchive = () => {
    if (selectedIds.size > 0) {
      const ids = Array.from(selectedIds);
      setSelectedIds(new Set());
      setIsBulkArchiveConfirming(false);
      bulkArchiveMembers(ids).catch((err) => {
        console.error("Failed to bulk archive members:", err);
      });
      onUpdate();
    }
  };

  const handleBulkDelete = () => {
    if (selectedIds.size === 0) return;
    setIsBulkDeleteConfirming(true);
  };

  const confirmBulkDelete = () => {
    if (selectedIds.size > 0) {
      bulkArchiveMembers(Array.from(selectedIds));
      setSelectedIds(new Set());
      setIsBulkDeleteConfirming(false);
      onUpdate();
    }
  };

  const getPromotionStatus = (assignedChurch: Church, birthDateStr?: string) => {
    if (!birthDateStr)
      return {
        label: "NO",
        colorClass: "bg-slate-50 text-slate-500 border-slate-200",
        progress: 0
      };

    const ageRule = getChurchAgeRule(assignedChurch, data.settings);
    if (!ageRule || ageRule.maxAge <= 0) {
      return { label: "NO", colorClass: "bg-slate-50 text-slate-500 border-slate-200", progress: 0 };
    }
    const targetAge = ageRule.maxAge;
    const prevAge = Math.max(0, ageRule.minAge);

    const birth = new Date(birthDateStr);
    const today = new Date();

    const targetBirthday = new Date(birth);
    targetBirthday.setFullYear(birth.getFullYear() + targetAge);

    const prevBirthday = new Date(birth);
    prevBirthday.setFullYear(birth.getFullYear() + prevAge);

    let age = today.getFullYear() - birth.getFullYear();
    const m = today.getMonth() - birth.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;

    const totalStageMs = targetBirthday.getTime() - prevBirthday.getTime();
    const elapsedMs = today.getTime() - prevBirthday.getTime();
    let progress = Math.max(0, Math.min(100, (elapsedMs / totalStageMs) * 100));

    if (age >= targetAge) {
      return {
        label: "YES",
        colorClass: "bg-emerald-100 text-emerald-700 border-emerald-200",
        progress: 100
      };
    }

    const diffMs = targetBirthday.getTime() - today.getTime();
    const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

    let remainingText = "";
    if (diffDays <= 30) {
      remainingText = `${diffDays} days`;
    } else {
      const diffMonths = Math.ceil(diffDays / 30);
      if (diffMonths >= 12) {
        const diffYears = Math.floor(diffMonths / 12);
        const remMonths = diffMonths % 12;
        remainingText = `${diffYears} yr${diffYears > 1 ? 's' : ''}${remMonths > 0 ? ` ${remMonths} mo` : ''}`;
      } else {
        remainingText = `${diffMonths} mos`;
      }
    }

    const fiveMonthsFromNow = new Date(today);
    fiveMonthsFromNow.setMonth(today.getMonth() + 5);

    if (targetBirthday <= fiveMonthsFromNow) {
      return {
        label: "SOON",
        colorClass: "bg-amber-100 text-amber-800 border-amber-200",
        remainingText,
        progress
      };
    }

    return {
      label: "NO",
      colorClass: "bg-blue-50 text-blue-600 border-blue-100",
      remainingText,
      progress
    };
  };

  const getCheckColumnName = () => {
    if (activeChurch === "I") return "K Check";
    if (activeChurch === "K") return "LJ Check";
    if (activeChurch === "LJ") return "UJ Check";
    // Default / UJ
    return "Teen Check";
  };

  const getStatusBadgeColor = (status: MemberStatus) => {
    switch (status) {
      case MemberStatus.ACTIVE:
        return "bg-green-100 text-green-700";
      case MemberStatus.INCONSISTENT:
        return "bg-rose-100 text-rose-700 border border-rose-200";
      case MemberStatus.NOT_ACTIVE:
        return "bg-yellow-100 text-yellow-700";
      case MemberStatus.ARCHIVED:
        return "bg-gray-100 text-gray-600";
      default:
        return "bg-gray-100 text-gray-600";
    }
  };

  const formatDateDDMMYYYY = (dateStr: string) => {
    if (!dateStr) return "--";
    const d = new Date(dateStr);
    return d.toLocaleDateString("en-GB");
  };

  const formatBirthDate = (dateStr: string) => {
    if (!dateStr) return "--";
    const md = extractBirthMonthDay(dateStr);
    if (md) {
      const d = new Date(2000, md.month - 1, md.day);
      return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
    }
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return "--";
    return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
  };

  const getMemberAttendanceCount = (member: Member) => {
    const summary = computeChildYearlyAttendance(
      member,
      data.attendance,
      data.settings,
    );
    return summary.attendedSessions;
  };

  const renderAttendanceBadge = (member: Member) => {
    const summary = computeChildYearlyAttendance(
      member,
      data.attendance,
      data.settings,
    );

    const {
      records: churchAttendance,
      attendedSessions,
      effectiveTotalSessions: totalSessions,
      rawTotalSessions,
      excusedSessions,
      sundayAttended,
      effectiveTotalSundays: totalSundays,
      hasExcusedBreak,
      firstRecordDate,
      attendanceRate,
    } = summary;

    // Newly added child with 0 sessions recorded since joining
    if (totalSessions === 0 && rawTotalSessions === 0) {
      return (
        <div
          className="w-full max-w-[145px] cursor-pointer group flex items-center gap-2"
          onClick={() => setHistoryMemberId(member.id)}
          title="New Member: No attendance sessions recorded yet since joining"
        >
          <div className="flex-1">
            <div className="flex items-center justify-between mb-1 px-2 py-1 rounded-md border bg-sky-50 border-sky-200 text-sky-700 group-hover:shadow-sm transition-all">
              <span className="text-[11px] font-bold">New Member</span>
              <span className="text-[10px] font-medium opacity-80 flex items-center gap-1">
                0 sessions
              </span>
            </div>
            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden shadow-inner">
              <div className="h-full rounded-full bg-sky-400" style={{ width: "100%" }}></div>
            </div>
          </div>
        </div>
      );
    }

    // Calculate consecutive streaks
    const sortedAttendance = [...churchAttendance].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
    );
    let consecutiveAttendances = 0;
    let consecutiveAbsences = 0;
    for (const r of sortedAttendance) {
      if (r.presentMemberIds.includes(member.id)) {
        if (consecutiveAbsences > 0) break;
        consecutiveAttendances++;
      } else {
        if (consecutiveAttendances > 0) break;
        consecutiveAbsences++;
      }
    }

    // Proactive Alerts
    let alertMsg = null;
    let alertColor = "";
    if (member.status === MemberStatus.ACTIVE) {
      if (consecutiveAbsences >= 6) {
        alertMsg = "At Risk: 1 absence away from Deactivation";
        alertColor = "text-orange-500 bg-orange-100 border-orange-200";
      } else if (
        isFnfMember(member, data.settings) &&
        consecutiveAttendances >= 6
      ) {
        alertMsg = "Promotion ready: 1 visit away from Full Member";
        alertColor = "text-emerald-500 bg-emerald-100 border-emerald-200";
      }
    } else if (member.status === MemberStatus.NOT_ACTIVE || member.status === MemberStatus.INCONSISTENT) {
      if (
        isFnfMember(member, data.settings) &&
        consecutiveAttendances >= 2
      ) {
        alertMsg = "1 visit away from Active FNF";
        alertColor = "text-emerald-500 bg-emerald-100 border-emerald-200";
      } else if (
        member.type === MemberType.MEMBER &&
        consecutiveAttendances >= 3
      ) {
        alertMsg = "1 visit away from Reactivation";
        alertColor = "text-emerald-500 bg-emerald-100 border-emerald-200";
      }
    }

    // Determine visual style based on percentage
    let styles = {
      bg: "bg-slate-50",
      text: "text-slate-500",
      bar: "bg-slate-300",
      border: "border-slate-200",
    };

    if (attendanceRate >= 75) {
      styles = {
        bg: "bg-emerald-50",
        text: "text-emerald-700",
        bar: "bg-emerald-500",
        border: "border-emerald-200",
      };
    } else if (attendanceRate >= 50) {
      styles = {
        bg: "bg-amber-50",
        text: "text-amber-700",
        bar: "bg-amber-500",
        border: "border-amber-200",
      };
    } else if (attendedSessions > 0) {
      styles = {
        bg: "bg-rose-50",
        text: "text-rose-700",
        bar: "bg-rose-500",
        border: "border-rose-200",
      };
    }

    const showSundayCount = data.settings?.showSundayAttendanceCountOnChildRecord !== false;
    const breakNote = hasExcusedBreak
      ? `Excused Break: ${excusedSessions} paused (${rawTotalSessions} raw total)`
      : `No Excused Break`;
    const firstRecNote = firstRecordDate
      ? `First Record: ${formatDateDDMMYYYY(firstRecordDate)}`
      : "";

    return (
      <div
        className="w-full max-w-[155px] cursor-pointer group flex items-center gap-2"
        onClick={() => setHistoryMemberId(member.id)}
      >
        <div className="flex-1">
          <div
            className={`flex items-center justify-between mb-1 px-2 py-1 rounded-md border ${styles.bg} ${styles.border} group-hover:shadow-sm transition-all`}
            title={
              alertMsg
                ? `${alertMsg} (${attendanceRate}% • ${sundayAttended}/${totalSundays} Sundays • ${breakNote}${firstRecNote ? ` • ${firstRecNote}` : ""})`
                : `${attendanceRate}% attendance • ${sundayAttended}/${totalSundays} Sundays • ${breakNote}${firstRecNote ? ` • ${firstRecNote}` : ""}`
            }
          >
            <div className="flex flex-col items-start">
              <span
                className={`text-xs font-bold flex items-center gap-1 ${styles.text}`}
              >
                {alertMsg && (
                  <div
                    className={`w-2 h-2 rounded-full animate-pulse ${alertColor.split(" ")[1]}`}
                  />
                )}
                {attendanceRate}%
              </span>
              {hasExcusedBreak ? (
                <span className="text-[8px] font-extrabold text-amber-600 bg-amber-50 border border-amber-200 px-1 rounded mt-0.5 leading-tight">
                  {excusedSessions} Excused
                </span>
              ) : (
                <span className="text-[8px] font-semibold text-slate-400 leading-tight mt-0.5">
                  No Break
                </span>
              )}
            </div>
            <div className="flex flex-col items-end">
              <span
                className={`text-[10px] font-medium ${styles.text} opacity-80 flex items-center gap-0.5`}
              >
                <Activity size={10} />
                {attendedSessions}/{totalSessions}
              </span>
              {showSundayCount && (
                <span className="text-[9px] font-bold text-slate-500" title="Sunday attendance this year / active Sundays since first record">
                  {sundayAttended}/{totalSundays}
                </span>
              )}
            </div>
          </div>
          <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden shadow-inner">
            <div
              className={`h-full rounded-full transition-all duration-500 ${styles.bar}`}
              style={{
                width: `${totalSessions > 0 ? Math.max(5, attendanceRate) : 0}%`,
              }}
            ></div>
          </div>
        </div>
      </div>
    );
  };

  const renderMemberTableSection = ({
    title,
    members,
    icon: Icon,
    colorClass,
    badgeClass,
    isTeacherSection,
  }: any) => {
    const isOpen = sectionsOpen[title] !== false;
    if (members.length === 0) return null;
    const allSectionSelected =
      members.length > 0 && members.every((m: Member) => selectedIds.has(m.id));
    const isArchivedView = filter === "ARCHIVED";

    return (
      <div className="mb-6 border border-gray-100 rounded-2xl overflow-hidden bg-white shadow-sm transition-all hover:shadow-md">
        <button
          onClick={() =>
            setSectionsOpen((prev) => ({ ...prev, [title]: !isOpen }))
          }
          className={`w-full flex items-center justify-between p-4 bg-gray-50/50 hover:bg-gray-100/80 transition-colors ${!isOpen ? "rounded-2xl" : ""}`}
        >
          <h3
            className={`text-sm font-bold uppercase tracking-wider flex items-center gap-2 ${colorClass}`}
          >
            <Icon size={18} />
            {title} ({members.length})
          </h3>
          {isOpen ? (
            <ChevronUp size={18} className="text-gray-400" />
          ) : (
            <ChevronDown size={18} className="text-gray-400" />
          )}
        </button>

        {isOpen && (
          <div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm text-gray-500 min-w-[900px]">
                <thead className="bg-white border-b border-gray-100 text-xs uppercase text-gray-700">
                  <tr>
                    {!isArchivedView && canManage && (
                      <th className="px-6 py-4 w-10">
                        <input
                          type="checkbox"
                          className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                          checked={allSectionSelected}
                          onChange={() => toggleSelectAll(members)}
                        />
                      </th>
                    )}
                    <th className="px-6 py-4 w-[250px]">Full Name</th>
                    <th className="px-6 py-4">Assigned Church</th>
                    {isAdmin && <th className="px-6 py-4">Branch and Zone</th>}
                    <th className="px-6 py-4">Role</th>
                    <th className="px-6 py-4">Status</th>
                    <th className="px-6 py-4">Birth Date</th>
                    {!isTeacherSection && (
                      <th className="px-6 py-4">{getCheckColumnName()}</th>
                    )}
                    {isTeacherSection && isAdmin && (
                      <th className="px-6 py-4">System Access</th>
                    )}
                    {!isTeacherSection && (
                      <th className="px-6 py-4">Attendance</th>
                    )}
                    {canManage && (
                      <th className="px-6 py-4 text-right">Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {members.map((member: Member) => {
                    const isSelected = selectedIds.has(member.id);
                    const promoStatus = getPromotionStatus(member.assignedChurch as Church, member.birthDate);
                    const bdayWeek = isBirthdayThisWeek(member.birthDate);

                    return (
                      <tr
                        key={member.id}
                        className={`hover:bg-gray-50/80 transition-colors ${isSelected ? "bg-indigo-50/30" : ""}`}
                      >
                        {!isArchivedView && canManage && (
                          <td className="px-6 py-4">
                            <input
                              type="checkbox"
                              className="w-4 h-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                              checked={isSelected}
                              onChange={() => toggleSelection(member.id)}
                            />
                          </td>
                        )}

                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <MemberAvatar member={member} size="sm" />
                            <div>
                              <div className="font-semibold text-gray-900 flex items-center gap-2 flex-wrap">
                                {formatMemberDisplayName(member)}
                                {member.gender && (
                                  <span className={`text-[9px] uppercase font-bold px-1.5 py-0.5 rounded ${member.gender === 'MALE' ? 'bg-blue-50 text-blue-600 border border-blue-100' : 'bg-pink-50 text-pink-600 border border-pink-100'}`}>
                                    {member.gender.charAt(0)}
                                  </span>
                                )}
                                {isFnfMember(member) && (
                                  <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 flex items-center gap-1">
                                    <UserPlus size={8} /> FNF
                                  </span>
                                )}
                              </div>
                              {!isTeacherSection && (() => {
                                const missing = getMissingChildFields(member);
                                if (missing.length === 0) return null;
                                return (
                                  <div className="flex items-center gap-1 flex-wrap mt-1">
                                    {missing.map((field) => (
                                      <button
                                        key={field}
                                        type="button"
                                        onClick={() => canManage && openEditModal(member)}
                                        className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200/80 transition-colors"
                                        title={`Click to add ${field}`}
                                      >
                                        Missing {field}
                                      </button>
                                    ))}
                                  </div>
                                );
                              })()}
                              {bdayWeek && (
                                <div className="flex items-center gap-1 text-[10px] uppercase font-bold text-pink-600 mt-0.5 animate-pulse">
                                  <PartyPopper size={12} /> Birthday Week!
                                </div>
                              )}
                              {!isTeacherSection && selectedShepherdFilter === "ALL" && (
                                <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                                  {(() => {
                                    if (!member.assignedTeacherId) {
                                      return (
                                        <button
                                          type="button"
                                          onClick={() => openEditModal(member)}
                                          className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-400 bg-slate-50 hover:bg-indigo-50 hover:text-indigo-600 border border-slate-200 px-1.5 py-0.5 rounded transition-colors"
                                          title="Unassigned child. Click to assign a shepherd."
                                        >
                                          <UserX size={9} />
                                          <span>Unassigned</span>
                                        </button>
                                      );
                                    }

                                    const shepherd = data.members.find((m) => m.id === member.assignedTeacherId);
                                    if (shepherd) {
                                      const isInactive = shepherd.status === MemberStatus.ARCHIVED || shepherd.status === MemberStatus.TRANSFERRED;
                                      if (isInactive) {
                                        return (
                                          <button
                                            type="button"
                                            onClick={() => openEditModal(member)}
                                            className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-1.5 py-0.5 rounded transition-colors"
                                            title={`Assigned to ${formatMemberDisplayName(shepherd)}, who is currently ${shepherd.status.toLowerCase()}. Click to reassign.`}
                                          >
                                            <AlertCircle size={9} />
                                            <span>Former: {formatMemberDisplayName(shepherd)} (Inactive)</span>
                                          </button>
                                        );
                                      }
                                      return (
                                        <button
                                          type="button"
                                          onClick={() => setSelectedShepherdFilter(shepherd.id)}
                                          className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-100 px-1.5 py-0.5 rounded transition-colors cursor-pointer"
                                          title={`Assigned Shepherd: ${formatMemberDisplayName(shepherd)}. Click to view cohort.`}
                                        >
                                          <UserCheck size={9} />
                                          <span>Shepherd: {formatMemberDisplayName(shepherd)}</span>
                                        </button>
                                      );
                                    }

                                    return (
                                      <button
                                        type="button"
                                        onClick={() => openEditModal(member)}
                                        className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-1.5 py-0.5 rounded transition-colors"
                                        title="Assigned shepherd was removed or not found. Click to reassign."
                                      >
                                        <AlertCircle size={9} />
                                        <span>Unlinked Shepherd (Reassign)</span>
                                      </button>
                                    );
                                  })()}

                                  {(() => {
                                    const linkedSibs =
                                      member.householdId && !member.householdId.startsWith("SOLO")
                                        ? data.members.filter(
                                            (mm) =>
                                              mm.id !== member.id &&
                                              mm.householdId === member.householdId &&
                                              mm.status !== MemberStatus.ARCHIVED &&
                                              mm.status !== MemberStatus.TRANSFERRED,
                                          )
                                        : [];
                                    if (!member.householdName && linkedSibs.length === 0) return null;
                                    const sibNames = linkedSibs.map((s) => s.name.split(" ")[0]);
                                    const sibPreview =
                                      sibNames.length <= 2
                                        ? sibNames.join(", ")
                                        : `${sibNames.slice(0, 2).join(", ")} +${sibNames.length - 2}`;
                                    const badgeText = member.householdName
                                      ? sibPreview
                                        ? `${member.householdName} · ${sibPreview}`
                                        : member.householdName
                                      : `Linked: ${sibPreview}`;
                                    const fullTooltip = linkedSibs.length > 0
                                      ? `Household${member.householdName ? ` (${member.householdName})` : ""}: Linked with ${linkedSibs.map((s) => `${s.name} (${s.assignedChurch})`).join(", ")}`
                                      : `Household / Family: ${member.householdName}`;
                                    return (
                                      <button
                                        type="button"
                                        onClick={() => openEditModal(member)}
                                        className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200/80 px-1.5 py-0.5 rounded transition-colors"
                                        title={fullTooltip}
                                      >
                                        <Home size={9} className="shrink-0" />
                                        <span className="truncate max-w-[170px]">{badgeText}</span>
                                      </button>
                                    );
                                  })()}

                                  {member.parentPhone && (
                                    <a
                                      href={`tel:${member.parentPhone}`}
                                      className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 hover:text-indigo-600 bg-slate-50 hover:bg-indigo-50 border border-slate-200 px-1.5 py-0.5 rounded transition-colors"
                                      title={`Parent Phone: ${member.parentPhone}`}
                                    >
                                      <Phone size={8} />
                                      <span>{member.parentPhone}</span>
                                    </a>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="px-6 py-4">
                          <span
                            className={`px-2 py-1 rounded-lg text-xs font-bold border border-gray-200 bg-gray-50 text-gray-700`}
                          >
                            {member.assignedChurch}
                          </span>
                        </td>

                        {isAdmin && (
                          <td className="px-6 py-4">
                            <div className="flex flex-col gap-1">
                              {member.branchId && (
                                <span className="text-[10px] font-bold text-slate-500 truncate max-w-[140px]" title={getBranchDisplayName(member.branchId, data.settings?.organization)}>
                                  B: {getBranchDisplayName(member.branchId, data.settings?.organization)}
                                </span>
                              )}
                              {(member.zoneId || member.branchId) && getZoneDisplayName(member.zoneId, data.settings?.organization, member.branchId) && (
                                <span className="text-[10px] font-bold text-slate-400 truncate max-w-[140px]" title={getZoneDisplayName(member.zoneId, data.settings?.organization, member.branchId)}>
                                  Z: {getZoneDisplayName(member.zoneId, data.settings?.organization, member.branchId)}
                                </span>
                              )}
                              {!member.branchId && !member.zoneId && (
                                <span className="text-[10px] text-gray-300">-</span>
                              )}
                            </div>
                          </td>
                        )}

                        <td className="px-6 py-4">
                          <span
                            className={`px-2 py-1 rounded-lg text-xs font-semibold ${badgeClass}`}
                          >
                            {isTeacherSection
                              ? ((member.type as string) === "Teacher" || member.type === MemberType.TEACHER ? "Shepherd" : member.type)
                              : (isVisitorMember(member, data.settings) ? "First Timer" : isFnfMember(member, data.settings) ? "FNF" : (member.type as string) === "Teacher" ? "Shepherd" : member.type)}
                          </span>
                        </td>

                        <td className="px-6 py-4">
                          <span
                            className={`px-2 py-1 rounded-lg text-xs font-semibold ${getStatusBadgeColor(member.status)}`}
                          >
                            {member.status}
                          </span>
                        </td>

                        <td className="px-6 py-4">
                          <span className="text-sm text-gray-600">
                            {formatBirthDate(member.birthDate || "")}
                          </span>
                        </td>

                        {isTeacherSection ? (
                          isAdmin ? (
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-2">
                                {member.role !== "NONE" &&
                                  member.isAccessActive ? (
                                  <span className="flex items-center gap-1 text-xs bg-green-50 text-green-700 px-2 py-1 rounded border border-green-100 font-medium">
                                    <Key size={12} /> {getRoleDisplayLabel(member.role)}
                                  </span>
                                ) : (
                                  <span className="flex items-center gap-1 text-xs bg-gray-50 text-gray-400 px-2 py-1 rounded border border-gray-100">
                                    <Lock size={12} /> No Access
                                  </span>
                                )}
                              </div>
                            </td>
                          ) : null
                        ) : (
                          <td className="px-6 py-4">
                            <div className="flex flex-col gap-2 min-w-[120px]">
                              <div>
                                <span
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold border shadow-sm ${promoStatus.colorClass}`}
                                >
                                  {promoStatus.label}
                                </span>
                              </div>
                              {member.birthDate && (
                                <div className="w-full">
                                  <div className="flex justify-between items-end mb-1">
                                    <span className={`text-[9px] font-bold ${promoStatus.progress >= 100 ? 'text-emerald-600' : 'text-slate-500'}`}>
                                      {promoStatus.progress >= 100 ? "Ready" : `${promoStatus.remainingText}`}
                                    </span>
                                  </div>
                                  <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                                    <div
                                      className={`h-full rounded-full transition-all duration-500 ${promoStatus.progress >= 100 ? 'bg-emerald-500' : 'bg-indigo-500'}`}
                                      style={{ width: `${Math.min(100, promoStatus.progress)}%` }}
                                    ></div>
                                  </div>
                                </div>
                              )}
                            </div>
                          </td>
                        )}

                        {!isTeacherSection && (
                          <td className="px-6 py-4">
                            {renderAttendanceBadge(member)}
                          </td>
                        )}

                        {canManage && (
                          <td className="px-6 py-4 text-right">
                            <div className="flex justify-end">
                              <button
                                type="button"
                                onClick={(e) =>
                                  toggleDesktopActionMenu(e, member, isTeacherSection)
                                }
                                aria-haspopup="menu"
                                aria-expanded={desktopActionMenu?.member.id === member.id}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                                  desktopActionMenu?.member.id === member.id
                                    ? "bg-indigo-600 text-white border-indigo-600 shadow-sm"
                                    : "bg-slate-50 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border-slate-200/90 hover:border-indigo-200"
                                }`}
                                title={`Actions for ${formatMemberDisplayName(member)}`}
                              >
                                <MoreHorizontal size={15} />
                                <span>Actions</span>
                                <ChevronDown
                                  size={13}
                                  className={`transition-transform duration-150 ${
                                    desktopActionMenu?.member.id === member.id ? "rotate-180" : ""
                                  }`}
                                />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* MOBILE CARD VIEW */}
            <div className="md:hidden p-2 space-y-3">
              {canManage && members.length > 0 && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-slate-200/80 rounded-xl">
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={allSectionSelected}
                      onChange={() => toggleSelectAll(members)}
                      className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                    <span className="text-xs font-bold text-slate-700">
                      {allSectionSelected ? "Deselect All" : `Select All (${members.length})`}
                    </span>
                  </label>
                  {selectedIds.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedIds(new Set())}
                      className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 px-2 py-0.5 rounded-lg bg-indigo-50 border border-indigo-200/70"
                    >
                      Clear ({selectedIds.size})
                    </button>
                  )}
                </div>
              )}

              {members.map((member: Member) => {
                const promoStatus = getPromotionStatus(member.assignedChurch as Church, member.birthDate);
                const bdayWeek = isBirthdayThisWeek(member.birthDate);
                const isSelected = selectedIds.has(member.id);
                return (
                  <div
                    key={member.id}
                    className={`p-4 rounded-2xl border shadow-sm transition-all ${
                      isSelected
                        ? "bg-indigo-50/60 border-indigo-300 ring-1 ring-indigo-200"
                        : "bg-white border-gray-100"
                    }`}
                  >
                    <div className="flex flex-col">
                      <div className="flex items-start gap-3 w-full">
                        {canManage && (
                          <label
                            className="flex items-center justify-center pt-1.5 pr-0.5 cursor-pointer shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelection(member.id)}
                              className="w-5 h-5 rounded-md border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                              aria-label={`Select ${member.name}`}
                            />
                          </label>
                        )}
                        <MemberAvatar member={member} size="md" className="mt-0.5 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <h4 className="font-bold text-gray-900 text-lg flex flex-wrap gap-2 items-center break-words">
                            {formatMemberDisplayName(member)}
                            {member.gender && (
                              <span className={`text-[10px] uppercase font-bold px-1.5 py-0.5 rounded ${member.gender === 'MALE' ? 'bg-blue-50 text-blue-600 border border-blue-100' : 'bg-pink-50 text-pink-600 border border-pink-100'}`}>
                                {member.gender.charAt(0)}
                              </span>
                            )}
                            {isVisitorMember(member, data.settings) ? (
                              <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-orange-50 text-orange-700 border border-orange-200 flex items-center gap-1">
                                <UserCheck size={10} /> First Timer
                              </span>
                            ) : isFnfMember(member, data.settings) ? (
                              <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 flex items-center gap-1">
                                <UserPlus size={10} /> FNF
                              </span>
                            ) : null}
                            {bdayWeek && (
                              <span className="flex items-center gap-1 text-[10px] uppercase font-bold text-pink-600 bg-pink-50 px-2 py-0.5 rounded-full border border-pink-100 animate-pulse">
                                <PartyPopper size={10} /> Bday Week
                              </span>
                            )}
                          </h4>
                          <div className="flex flex-wrap gap-2 mt-2">
                            <span
                              className={`text-xs px-2 py-1 rounded-md font-medium ${getStatusBadgeColor(member.status)}`}
                            >
                              {member.status}
                            </span>
                            <span className="text-xs px-2 py-1 rounded-md bg-gray-100 text-gray-600 border border-gray-200 font-medium">
                              {member.assignedChurch}
                            </span>
                            {isTeacherSection && (
                              <span className="text-xs px-2 py-1 rounded-md bg-purple-50 text-purple-700 border border-purple-100 font-bold">
                                {(member.type as string) === "Teacher" || member.type === MemberType.TEACHER ? "Shepherd" : member.type}
                              </span>
                            )}
                            {!isTeacherSection && getMissingChildFields(member).map((field) => (
                              <button
                                key={field}
                                type="button"
                                onClick={() => canManage && openEditModal(member)}
                                className="text-[11px] px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200 font-bold"
                              >
                                Missing {field}
                              </button>
                            ))}
                            {isAdmin && member.branchId && (
                              <span className="text-xs px-2 py-1 rounded-md bg-slate-100 text-slate-600 border border-slate-200 font-medium">
                                {getBranchDisplayName(member.branchId, data.settings?.organization)}
                              </span>
                            )}
                            {isAdmin && (member.zoneId || member.branchId) && getZoneDisplayName(member.zoneId, data.settings?.organization, member.branchId) && (
                              <span className="text-xs px-2 py-1 rounded-md bg-slate-100 text-slate-600 border border-slate-200 font-medium">
                                {getZoneDisplayName(member.zoneId, data.settings?.organization, member.branchId)}
                              </span>
                            )}
                            {member.birthDate && (
                              <span className="text-xs px-2 py-1 rounded-md bg-blue-50 text-blue-600 border border-blue-100 font-medium">
                                🎂 {formatBirthDate(member.birthDate)}
                              </span>
                            )}
                            {!isTeacherSection && promoStatus.label !== "NO" && (
                              <span
                                className={`text-xs px-2 py-1 rounded-md border font-bold flex items-center gap-1 ${promoStatus.colorClass}`}
                              >
                                {getCheckColumnName()}: {promoStatus.label}
                                {promoStatus.remainingText && (
                                  <span className="opacity-75">({promoStatus.remainingText})</span>
                                )}
                              </span>
                            )}
                            {!isTeacherSection && selectedShepherdFilter === "ALL" && (
                              <div className="flex flex-wrap items-center gap-1.5 w-full mt-1">
                                {(() => {
                                  if (!member.assignedTeacherId) {
                                    return (
                                      <button
                                        type="button"
                                        onClick={() => openEditModal(member)}
                                        className="text-xs px-2 py-1 rounded-md bg-slate-50 hover:bg-indigo-50 hover:text-indigo-600 text-slate-400 border border-slate-200 font-medium flex items-center gap-1 transition-colors"
                                        title="Unassigned child. Click to assign a shepherd."
                                      >
                                        <UserX size={11} /> Unassigned
                                      </button>
                                    );
                                  }

                                  const shepherd = data.members.find((m) => m.id === member.assignedTeacherId);
                                  if (shepherd) {
                                    const isInactive = shepherd.status === MemberStatus.ARCHIVED || shepherd.status === MemberStatus.TRANSFERRED;
                                    if (isInactive) {
                                      return (
                                        <button
                                          type="button"
                                          onClick={() => openEditModal(member)}
                                          className="text-xs px-2 py-1 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 font-bold flex items-center gap-1 transition-colors"
                                          title={`Assigned to ${formatMemberDisplayName(shepherd)} (${shepherd.status.toLowerCase()}). Click to reassign.`}
                                        >
                                          <AlertCircle size={11} /> Former: {formatMemberDisplayName(shepherd)} (Inactive)
                                        </button>
                                      );
                                    }
                                    return (
                                      <button
                                        type="button"
                                        onClick={() => setSelectedShepherdFilter(shepherd.id)}
                                        className="text-xs px-2 py-1 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-100 font-bold flex items-center gap-1 transition-colors cursor-pointer"
                                        title={`Assigned Shepherd: ${formatMemberDisplayName(shepherd)}. Click to view cohort.`}
                                      >
                                        <UserCheck size={11} /> Shepherd: {formatMemberDisplayName(shepherd)}
                                      </button>
                                    );
                                  }

                                  return (
                                    <button
                                      type="button"
                                      onClick={() => openEditModal(member)}
                                      className="text-xs px-2 py-1 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 font-bold flex items-center gap-1 transition-colors"
                                      title="Assigned shepherd was removed or not found. Click to reassign."
                                    >
                                      <AlertCircle size={11} /> Unlinked Shepherd
                                    </button>
                                  );
                                })()}

                                {(() => {
                                  const linkedSibs =
                                    member.householdId && !member.householdId.startsWith("SOLO")
                                      ? data.members.filter(
                                          (mm) =>
                                            mm.id !== member.id &&
                                            mm.householdId === member.householdId &&
                                            mm.status !== MemberStatus.ARCHIVED &&
                                            mm.status !== MemberStatus.TRANSFERRED,
                                        )
                                      : [];
                                  if (!member.householdName && linkedSibs.length === 0) return null;
                                  const sibNames = linkedSibs.map((s) => s.name.split(" ")[0]);
                                  const sibPreview =
                                    sibNames.length <= 2
                                      ? sibNames.join(", ")
                                      : `${sibNames.slice(0, 2).join(", ")} +${sibNames.length - 2}`;
                                  const badgeText = member.householdName
                                    ? sibPreview
                                      ? `${member.householdName} · ${sibPreview}`
                                      : member.householdName
                                    : `Linked: ${sibPreview}`;
                                  const fullTooltip = linkedSibs.length > 0
                                    ? `Household${member.householdName ? ` (${member.householdName})` : ""}: Linked with ${linkedSibs.map((s) => `${s.name} (${s.assignedChurch})`).join(", ")}`
                                    : `Household / Family: ${member.householdName}`;
                                  return (
                                    <button
                                      type="button"
                                      onClick={() => openEditModal(member)}
                                      title={fullTooltip}
                                      className="text-xs px-2 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200/80 font-semibold flex items-center gap-1 transition-colors"
                                    >
                                      <Home size={10} className="shrink-0" />
                                      <span className="truncate max-w-[180px]">{badgeText}</span>
                                    </button>
                                  );
                                })()}

                                {member.parentPhone && (
                                  <a
                                    href={`tel:${member.parentPhone}`}
                                    className="text-xs px-2 py-1 rounded-md bg-slate-50 hover:bg-indigo-50 text-slate-600 hover:text-indigo-600 border border-slate-200 font-medium flex items-center gap-1 transition-colors"
                                    title={`Parent Contact: ${member.parentPhone}`}
                                  >
                                    <Phone size={10} /> {member.parentPhone}
                                  </a>
                                )}
                              </div>
                            )}
                            {isTeacherSection && member.isAccessActive && (
                              <span className="text-xs px-2 py-1 rounded-md bg-green-50 text-green-700 border border-green-100 flex items-center gap-1 font-medium">
                                <Key size={10} /> Access
                              </span>
                            )}
                          </div>

                          {!isTeacherSection && member.birthDate && (
                            <div className="mt-4 bg-slate-50/80 border border-slate-100 rounded-xl p-3">
                              <div className="flex justify-between items-end mb-2">
                                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Next Promotion</span>
                                <span className={`text-[10px] font-bold ${promoStatus.progress >= 100 ? 'text-emerald-600' : 'text-indigo-600'}`}>
                                  {promoStatus.progress >= 100 ? "Ready for Transition" : `${promoStatus.remainingText} remaining`}
                                </span>
                              </div>
                              <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-500 ${promoStatus.progress >= 100 ? 'bg-emerald-500' : 'bg-indigo-500'}`}
                                  style={{ width: `${Math.min(100, promoStatus.progress)}%` }}
                                ></div>
                              </div>
                            </div>
                          )}

                          {!isTeacherSection && (
                            <div className="mt-3">
                              {renderAttendanceBadge(member)}
                            </div>
                          )}
                        </div>
                      </div>

                      {canManage && (
                        <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-end gap-2 flex-wrap">
                          {!isTeacherSection && (
                            <button
                              onClick={() => setHistoryMemberId(member.id)}
                              className="p-2 text-blue-600 bg-blue-50 rounded-xl hover:bg-blue-100 transition-colors shadow-2xs"
                              title="History"
                            >
                              <LineChart size={17} />
                            </button>
                          )}
                          {!isTeacherSection && enableJourneyTimeline && (
                            <button
                              onClick={() => setJourneyMemberId(member.id)}
                              className="p-2 text-rose-600 bg-rose-50 rounded-xl hover:bg-rose-100 transition-colors shadow-2xs"
                              title="Journey Timeline"
                            >
                              <Heart size={17} />
                            </button>
                          )}
                          <button
                            onClick={() => openTransferModal(member)}
                            className="p-2 text-fuchsia-600 bg-fuchsia-50 rounded-xl hover:bg-fuchsia-100 transition-colors shadow-2xs"
                            title="Transfer"
                          >
                            <ArrowRightLeft size={17} />
                          </button>
                          <button
                            onClick={() => openEditModal(member)}
                            className="p-2 text-indigo-600 bg-indigo-50 rounded-xl hover:bg-indigo-100 transition-colors shadow-2xs"
                            title="Edit"
                          >
                            <Edit2 size={17} />
                          </button>
                          {member.status === MemberStatus.ARCHIVED ? (
                            <>
                              <button
                                onClick={() => restoreMember(member)}
                                className="p-2 text-green-600 bg-green-50 rounded-xl hover:bg-green-100 transition-colors shadow-2xs"
                                title="Restore"
                              >
                                <Undo2 size={17} />
                              </button>
                              <button
                                onClick={() => handleDeletePermanent(member)}
                                className="p-2 text-red-600 bg-red-50 rounded-xl hover:bg-red-100 transition-colors shadow-2xs"
                                title="Delete Permanently"
                              >
                                <Trash2 size={17} />
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                onClick={() => {
                                  setVacationMember(member);
                                  setVacationStart(member.vacationStartDate || "");
                                  setVacationEnd(member.vacationEndDate || "");
                                }}
                                className="p-2 text-indigo-600 bg-indigo-50 rounded-xl hover:bg-indigo-100 transition-colors shadow-2xs"
                                title="Manage Leave/Vacation"
                              >
                                <Calendar size={17} />
                              </button>
                              <button
                                onClick={() => archiveMember(member)}
                                className="p-2 text-red-400 bg-red-50 rounded-xl hover:bg-red-100 transition-colors shadow-2xs"
                                title="Archive"
                              >
                                <Archive size={17} />
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  const getFilteredContent = () => {
    // Determine sorting and filter by active branch/zone scope
    let baseList = data.members.filter((m) =>
      matchesScope(m, activeBranchId, data.settings?.organization)
    );

    if (baseList.length === 0) {
      return (
        <div className="p-12 text-center bg-white rounded-3xl border border-dashed border-slate-200 my-4">
          <div className="w-14 h-14 bg-slate-50 text-slate-400 rounded-2xl flex items-center justify-center mx-auto mb-3">
            <Users size={28} />
          </div>
          <h3 className="text-base font-bold text-slate-800">
            No {hubTab === "TEACHERS" ? "Shepherds" : "Members"} Found for {getScopeDisplayLabel(activeBranchId, data.settings?.organization)}
          </h3>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto font-medium">
            No records match the current branch scope. Switch branch or zone from the top switcher, or click "Add {hubTab === "TEACHERS" ? "Shepherd" : "Member"}" to register someone.
          </p>
        </div>
      );
    }

    // Sort list according to active sort order
    if (sortOrder === "A-Z") {
      baseList.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    } else if (sortOrder === "Z-A") {
      baseList.sort((a, b) => (b.name || "").localeCompare(a.name || ""));
    } else if (sortOrder === "RECENTLY_ADDED") {
      baseList.sort((a, b) => {
        const timeA = a.addedAt || (a.joinedDate ? new Date(a.joinedDate).getTime() : 0);
        const timeB = b.addedAt || (b.joinedDate ? new Date(b.joinedDate).getTime() : 0);
        return timeB - timeA;
      });
    } else if (sortOrder === "AGE_YOUNGEST") {
      baseList.sort((a, b) => {
        const timeA = a.birthDate ? new Date(a.birthDate).getTime() : 0;
        const timeB = b.birthDate ? new Date(b.birthDate).getTime() : 0;
        return timeB - timeA;
      });
    } else if (sortOrder === "AGE_OLDEST") {
      baseList.sort((a, b) => {
        const timeA = a.birthDate ? new Date(a.birthDate).getTime() : Number.MAX_SAFE_INTEGER;
        const timeB = b.birthDate ? new Date(b.birthDate).getTime() : Number.MAX_SAFE_INTEGER;
        return timeA - timeB;
      });
    } else if (sortOrder === "ATTENDANCE_HIGH" || sortOrder === "ATTENDANCE_LOW") {
      // Pre-calculate attendance to avoid redundant iteration
      const attendanceMap = new Map<string, number>();
      baseList.forEach((m) =>
        attendanceMap.set(m.id, getMemberAttendanceCount(m)),
      );

      baseList.sort((a, b) => {
        const countA = attendanceMap.get(a.id) || 0;
        const countB = attendanceMap.get(b.id) || 0;
        if (sortOrder === "ATTENDANCE_HIGH") {
          return countB - countA;
        } else {
          return countA - countB;
        }
      });
    }

    const teacherTypes = STAFF_MEMBER_TYPES;

    if (hubTab === "TEACHERS") {
      baseList = baseList.filter(
        (m) => teacherTypes.includes(m.type) && (canSeeAdminAccounts || !isAdminAccount(m)),
      );
    } else {
      baseList = baseList.filter((m) => !teacherTypes.includes(m.type));
      if (selectedShepherdFilter !== "ALL") {
        if (selectedShepherdFilter === "UNASSIGNED") {
          baseList = baseList.filter((m) => !m.assignedTeacherId);
        } else {
          baseList = baseList.filter((m) => m.assignedTeacherId === selectedShepherdFilter);
        }
      }
      if (showIncompleteOnly) {
        baseList = baseList.filter((m) => getMissingChildFields(m).length > 0);
      }
    }

    // Filter by Church: if activeChurch is CM or All (Leadership), show everything unless filtered, otherwise filter by assignment
    if (activeChurch !== "CM" && activeChurch !== "All") {
      baseList = baseList.filter(
        (m) =>
          m.assignedChurch === activeChurch ||
          (m.assignedChurch === "All" && isAdmin && hubTab === "TEACHERS"),
      );
    } else {
      // Admin/Leadership (CM/All) View: Filter by selected church from toolbar
      if (churchFilter !== "All") {
        baseList = baseList.filter((m) => m.assignedChurch === churchFilter);
      }
    }

    // Apply comprehensive fuzzy search matching all record attributes
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase().trim();
      const shepherdMap = new Map<string, string>();
      data.members.forEach((m) => {
        if (isStaffOrTeacher(m)) {
          shepherdMap.set(m.id, (m.name || "").toLowerCase());
        }
      });

      baseList = baseList.filter((m) => {
        const matchesName = m.name?.toLowerCase().includes(term);
        const matchesChurch = m.assignedChurch?.toLowerCase().includes(term);
        const matchesBranch = m.branchId?.toLowerCase().includes(term);
        const matchesPhone =
          m.phone?.toLowerCase().includes(term) ||
          m.parentPhone?.toLowerCase().includes(term);
        const matchesAddress = m.address?.toLowerCase().includes(term);
        const matchesHousehold = m.householdName?.toLowerCase().includes(term);
        const shepherdName = m.assignedTeacherId ? shepherdMap.get(m.assignedTeacherId) : "";
        const matchesShepherd = shepherdName?.includes(term);

        // Calculate age
        let ageStr = "";
        if (m.birthDate) {
          const birth = new Date(m.birthDate);
          const today = new Date();
          let age = today.getFullYear() - birth.getFullYear();
          const md = today.getMonth() - birth.getMonth();
          if (md < 0 || (md === 0 && today.getDate() < birth.getDate())) age--;
          ageStr = age.toString();
        }

        return (
          matchesName ||
          matchesChurch ||
          matchesBranch ||
          matchesPhone ||
          matchesAddress ||
          matchesHousehold ||
          matchesShepherd ||
          (ageStr && ageStr.includes(term))
        );
      });
    }

    const renderEmptyState = (categoryTitle?: string) => {
      const isShepherdFiltered = selectedShepherdFilter !== "ALL";
      const shepherdObj = isShepherdFiltered
        ? availableShepherdsForChurch.find((s) => s.id === selectedShepherdFilter)
        : null;
      const shepherdDisplayName = shepherdObj
        ? shepherdObj.name
        : selectedShepherdFilter === "UNASSIGNED"
        ? "Unassigned"
        : "Selected Shepherd";

      return (
        <div className="p-8 sm:p-12 text-center bg-white rounded-3xl border border-dashed border-slate-200 shadow-xs my-4 animate-in fade-in duration-300">
          <div className="w-16 h-16 bg-slate-50 text-slate-400 rounded-3xl flex items-center justify-center mx-auto mb-4 border border-slate-100 shadow-inner">
            {searchTerm.trim() ? (
              <Search size={28} className="text-indigo-500" />
            ) : (
              <Users size={28} className="text-slate-400" />
            )}
          </div>

          <h3 className="text-base sm:text-lg font-bold text-slate-800">
            {categoryTitle ? `No ${categoryTitle} Found` : "No Members Match Your Criteria"}
          </h3>

          <p className="text-xs sm:text-sm text-slate-500 mt-1.5 max-w-lg mx-auto font-medium leading-relaxed">
            {searchTerm.trim() ? (
              <>
                No records match <span className="font-semibold text-slate-700">"{searchTerm}"</span> across name, contact, address, household, or assigned shepherd.
              </>
            ) : isShepherdFiltered ? (
              <>
                No children are currently assigned to <span className="font-semibold text-slate-700">{shepherdDisplayName}</span> in {currentChurchScope || "the current church scope"}.
              </>
            ) : categoryTitle ? (
              <>There are currently no active records under {categoryTitle} in this scope.</>
            ) : (
              <>No profiles match the combination of your current church, branch, and category filters.</>
            )}
          </p>

          {/* Active Filter Pills for quick clearing */}
          <div className="flex flex-wrap items-center justify-center gap-2 mt-4 max-w-xl mx-auto">
            {searchTerm.trim() && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-100">
                <span>Search: "{searchTerm}"</span>
                <button
                  onClick={() => setSearchTerm("")}
                  className="hover:text-indigo-900 rounded-full p-0.5"
                  title="Clear search"
                >
                  <X size={12} />
                </button>
              </span>
            )}

            {isShepherdFiltered && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-purple-50 text-purple-700 border border-purple-100">
                <span>Shepherd: {shepherdDisplayName}</span>
                <button
                  onClick={() => setSelectedShepherdFilter("ALL")}
                  className="hover:text-purple-900 rounded-full p-0.5"
                  title="Reset shepherd filter"
                >
                  <X size={12} />
                </button>
              </span>
            )}

            {churchFilter !== "All" && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-100">
                <span>Church: {churchFilter}</span>
                <button
                  onClick={() => setChurchFilter("All")}
                  className="hover:text-blue-900 rounded-full p-0.5"
                  title="Reset church filter"
                >
                  <X size={12} />
                </button>
              </span>
            )}

            {filter !== "CM" && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-100">
                <span>Category: {filter === MemberType.FNF ? "FNFs" : filter === MemberType.VISITOR ? "First Timers" : filter}</span>
                <button
                  onClick={() => setFilter("CM")}
                  className="hover:text-amber-900 rounded-full p-0.5"
                  title="Reset category filter"
                >
                  <X size={12} />
                </button>
              </span>
            )}
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
            {(searchTerm.trim() || isShepherdFiltered || churchFilter !== "All" || filter !== "CM") && (
              <button
                onClick={() => {
                  setSearchTerm("");
                  setSelectedShepherdFilter("ALL");
                  setChurchFilter("All");
                  setFilter("CM");
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors flex items-center gap-1.5 shadow-2xs"
              >
                <Undo2 size={14} />
                Reset All Filters
              </button>
            )}

            {isShepherdFiltered && selectedShepherdFilter !== "UNASSIGNED" && (
              <button
                onClick={() => setSelectedShepherdFilter("UNASSIGNED")}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition-colors flex items-center gap-1.5 shadow-2xs"
              >
                <UserX size={14} />
                View Unassigned Children
              </button>
            )}

            {canManage && (
              <button
                onClick={() => {
                  setEditingId(null);
                  setFormData({
                    name: "",
                    type: hubTab === "TEACHERS" ? MemberType.TEACHER : MemberType.MEMBER,
                    assignedChurch: (currentChurchScope || "UJ") as Church,
                    status: MemberStatus.ACTIVE,
                    assignedTeacherId: isShepherdFiltered && selectedShepherdFilter !== "UNASSIGNED" ? selectedShepherdFilter : undefined,
                  });
                  setIsCreateModalOpen(true);
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition-all flex items-center gap-1.5"
              >
                <Plus size={14} />
                Add {hubTab === "TEACHERS" ? "Shepherd" : "Member"}
              </button>
            )}
          </div>
        </div>
      );
    };

    if (baseList.length === 0) {
      return renderEmptyState();
    }

    if (filter === "ARCHIVED") {
      const archivedMembers = baseList.filter(
        (m) => m.status === MemberStatus.ARCHIVED,
      );
      if (archivedMembers.length === 0) {
        return renderEmptyState("Archived Members");
      }
      return renderMemberTableSection({
        title: "Archived",
        members: archivedMembers,
        icon: Archive,
        colorClass: "text-gray-500",
        badgeClass: "bg-gray-100 text-gray-700",
        isTeacherSection: hubTab === "TEACHERS",
      });
    }

    if (filter === "MISSING_GENDER") {
      const missingGender = baseList.filter(
        (m) => m.status !== MemberStatus.ARCHIVED && !m.gender,
      );
      if (missingGender.length === 0) {
        return renderEmptyState("Missing Gender Profiles");
      }
      return renderMemberTableSection({
        title: "Missing Gender",
        members: missingGender,
        icon: Users,
        colorClass: "text-rose-500",
        badgeClass: "bg-rose-100 text-rose-700",
        isTeacherSection: hubTab === "TEACHERS",
      });
    }

    if (filter === "UNASSIGNED_BRANCH") {
      const unassignedBranch = baseList.filter(
        (m) => m.status !== MemberStatus.ARCHIVED && (!m.branchId || !m.zoneId),
      );
      if (unassignedBranch.length === 0) {
        return renderEmptyState("Unassigned Branch Profiles");
      }
      return renderMemberTableSection({
        title: "Unassigned Branch",
        members: unassignedBranch,
        icon: MapPin,
        colorClass: "text-orange-500",
        badgeClass: "bg-orange-100 text-orange-700",
        isTeacherSection: hubTab === "TEACHERS",
      });
    }

    let membersToShow = baseList.filter(
      (m) => m.status !== MemberStatus.ARCHIVED,
    );
    if (filter !== "CM") {
      membersToShow = membersToShow.filter((m) => {
        if (filter === MemberType.FNF) return isFnfMember(m, data.settings);
        if (filter === MemberType.VISITOR) return isVisitorMember(m, data.settings);
        return m.type === filter;
      });
      const title =
        filter === MemberType.FNF
          ? "FNFs"
          : filter === MemberType.VISITOR
            ? "First Timers"
            : filter === MemberType.TEACHER
              ? "Shepherds"
              : filter === MemberType.REV
                ? "Reverends"
                : `${filter}s`;
      if (membersToShow.length === 0) {
        return renderEmptyState(title);
      }
      return renderMemberTableSection({
        title,
        members: membersToShow,
        icon: Users,
        colorClass: "text-indigo-600",
        badgeClass: "bg-indigo-100 text-indigo-700",
        isTeacherSection: hubTab === "TEACHERS",
      });
    }

    if (membersToShow.length === 0) {
      return renderEmptyState();
    }

    if (hubTab === "TEACHERS") {
      return (
        <div className="space-y-4">
          {renderMemberTableSection({
            title: "All Active Shepherds",
            members: membersToShow,
            icon: GraduationCap,
            colorClass: "text-purple-600",
            badgeClass: "bg-purple-100 text-purple-700",
            isTeacherSection: true,
          })}
        </div>
      );
    } else {
      return (
        <div className="space-y-4">
          {renderMemberTableSection({
            title: "Members",
            members: membersToShow.filter((m) => m.type === MemberType.MEMBER),
            icon: User,
            colorClass: "text-indigo-600",
            badgeClass: "bg-indigo-100 text-indigo-700",
          })}
          {isFnfCombined(data.settings) ? (
            renderMemberTableSection({
              title: "FNFs",
              members: membersToShow.filter((m) => isFnfMember(m, data.settings)),
              icon: Users,
              colorClass: "text-amber-600",
              badgeClass: "bg-amber-100 text-amber-700",
            })
          ) : (
            <>
              {renderMemberTableSection({
                title: "FNFs",
                members: membersToShow.filter((m) => isFnfMember(m, data.settings)),
                icon: Users,
                colorClass: "text-amber-600",
                badgeClass: "bg-amber-100 text-amber-700",
              })}
              {renderMemberTableSection({
                title: "First Timers",
                members: membersToShow.filter((m) => isVisitorMember(m, data.settings)),
                icon: UserCheck,
                colorClass: "text-orange-600",
                badgeClass: "bg-orange-100 text-orange-700",
              })}
            </>
          )}
          {renderMemberTableSection({
            title: "Not A Member",
            members: membersToShow.filter(
              (m) => m.type === MemberType.NOT_MEMBER,
            ),
            icon: HelpCircle,
            colorClass: "text-slate-600",
            badgeClass: "bg-slate-100 text-slate-700",
          })}
          {renderMemberTableSection({
            title: "Other Categories",
            members: membersToShow.filter(
              (m) =>
                m.type !== MemberType.MEMBER &&
                !isFnfMember(m, data.settings) &&
                !isVisitorMember(m, data.settings) &&
                m.type !== MemberType.NOT_MEMBER,
            ),
            icon: Users,
            colorClass: "text-slate-600",
            badgeClass: "bg-slate-100 text-slate-700",
          })}
        </div>
      );
    }
  };

  const getCreationRoleOptions = () => {
    const configured = getEffectiveRoleCategories(data.settings).filter(
      (c) => c.enabled !== false,
    );
    if (hubTab === "TEACHERS") {
      const shepherdCats = configured
        .filter((c) => c.group === "SHEPHERD")
        .map((c) => c.name as MemberType);
      return shepherdCats.length > 0 ? shepherdCats : STAFF_MEMBER_TYPES;
    } else {
      const memberCats = configured
        .filter((c) => c.group === "MEMBER")
        .map((c) => c.name as MemberType);
      if (isFnfCombined(data.settings)) {
        return memberCats.filter((c) => c !== MemberType.VISITOR);
      }
      if (!memberCats.includes(MemberType.VISITOR)) {
        return [...memberCats, MemberType.VISITOR];
      }
      return memberCats;
    }
  };

  const renderFormContent = () => (
    <div className="space-y-6">
      {/* Basic Info Section */}
      <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-sm space-y-4">
        <h4 className="font-bold text-gray-800 flex items-center gap-2 mb-2 text-sm uppercase tracking-wider">
          <UserCircle size={16} className="text-indigo-500" /> Personal Info
        </h4>

        {/* Photo Studio / Avatar Section */}
        <div className="flex items-center gap-4 p-4 bg-gradient-to-br from-slate-50 to-indigo-50/40 rounded-2xl border border-indigo-100/60 shadow-inner">
          <MemberAvatar
            photoUrl={formData.photoUrl}
            name={formData.name || "Member"}
            size="xl"
            className="ring-4 ring-white shadow-md shrink-0"
          />
          <div className="flex-1 min-w-0">
            <div className="text-xs font-extrabold text-slate-800">
              {formData.photoUrl ? "Studio Portrait Attached" : "No Portrait Photo"}
            </div>
            <p className="text-[11px] text-slate-500 font-medium leading-snug mt-0.5">
              Take a webcam photo or upload an image with a constant studio backdrop
            </p>
            <div className="flex items-center gap-2 mt-2.5">
              <button
                type="button"
                onClick={() => setIsPhotoStudioOpen(true)}
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-sm transition-all flex items-center gap-1.5 active:scale-95"
              >
                <Camera size={13} />
                {formData.photoUrl ? "Change Photo" : "Photo Studio"}
              </button>
              {formData.photoUrl && (
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, photoUrl: "" })}
                  className="px-2.5 py-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-xl text-xs font-semibold transition-colors"
                >
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-gray-500 mb-1.5 ml-1">
            Full Name <span className="text-red-500">*</span>
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <User size={18} className="text-gray-400" />
            </div>
            <input
              type="text"
              className="w-full pl-10 p-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:bg-white focus:outline-none transition-all font-medium text-gray-800"
              placeholder="e.g., John Doe"
              value={formData.name}
              onChange={(e) =>
                setFormData({ ...formData, name: e.target.value })
              }
              autoFocus
              autoComplete="off"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-bold text-gray-500 mb-1.5 ml-1">
              Date of Birth
            </label>
            {hubTab === "TEACHERS" ? (
              (() => {
                const parsedMd = extractBirthMonthDay(formData.birthDate);
                const selectedDay = parsedMd ? String(parsedMd.day).padStart(2, "0") : "";
                const selectedMonth = parsedMd ? String(parsedMd.month).padStart(2, "0") : "";
                const months = [
                  { val: "01", label: "Jan" },
                  { val: "02", label: "Feb" },
                  { val: "03", label: "Mar" },
                  { val: "04", label: "Apr" },
                  { val: "05", label: "May" },
                  { val: "06", label: "Jun" },
                  { val: "07", label: "Jul" },
                  { val: "08", label: "Aug" },
                  { val: "09", label: "Sep" },
                  { val: "10", label: "Oct" },
                  { val: "11", label: "Nov" },
                  { val: "12", label: "Dec" },
                ];
                const updateShepherdDob = (nextDay: string, nextMonth: string) => {
                  if (!nextDay && !nextMonth) {
                    setFormData({ ...formData, birthDate: "" });
                  } else {
                    const dd = nextDay || "01";
                    const mm = nextMonth || "01";
                    setFormData({ ...formData, birthDate: `--${mm}-${dd}` });
                  }
                };
                return (
                  <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2 w-full">
                    <div className="relative min-w-0">
                      <select
                        value={selectedDay}
                        onChange={(e) => updateShepherdDob(e.target.value, selectedMonth)}
                        className="w-full py-3 pl-2.5 pr-6 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:bg-white focus:outline-none font-semibold text-gray-900 appearance-none text-xs sm:text-sm leading-tight cursor-pointer"
                        aria-label="DOB Day"
                      >
                        <option value="" className="text-gray-500">DD</option>
                        {Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, "0")).map((d) => (
                          <option key={d} value={d} className="text-gray-900">
                            {d}
                          </option>
                        ))}
                      </select>
                      <ChevronDown size={13} className="text-gray-400 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
                    </div>
                    <div className="relative min-w-0">
                      <select
                        value={selectedMonth}
                        onChange={(e) => updateShepherdDob(selectedDay, e.target.value)}
                        className="w-full py-3 pl-2.5 pr-6 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:bg-white focus:outline-none font-semibold text-gray-900 appearance-none text-xs sm:text-sm leading-tight cursor-pointer"
                        aria-label="DOB Month"
                      >
                        <option value="" className="text-gray-500">Month</option>
                        {months.map((m) => (
                          <option key={m.val} value={m.val} className="text-gray-900">
                            {m.label}
                          </option>
                        ))}
                      </select>
                      <ChevronDown size={13} className="text-gray-400 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
                    </div>
                  </div>
                );
              })()
            ) : (
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Calendar size={18} className="text-gray-400" />
                </div>
                <input
                  type="date"
                  className="w-full pl-10 p-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:bg-white focus:outline-none transition-all font-medium text-gray-800"
                  value={formData.birthDate}
                  onChange={(e) =>
                    setFormData({ ...formData, birthDate: e.target.value })
                  }
                />
              </div>
            )}
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-500 mb-1.5 ml-1">
              Gender
            </label>
            <div className="relative">
              <select
                className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:bg-white focus:outline-none transition-all font-medium text-gray-800 appearance-none"
                value={formData.gender || ""}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    gender: (e.target.value as any) || undefined,
                  })
                }
              >
                <option value="">Unassigned</option>
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
              </select>
              <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                <ChevronDown size={16} className="text-gray-400" />
              </div>
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-500 mb-1.5 ml-1">
              Status
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Activity size={18} className="text-gray-400" />
              </div>
              <select
                className="w-full pl-10 p-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:bg-white focus:outline-none transition-all font-medium text-gray-800 appearance-none"
                value={formData.status}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    status: e.target.value as MemberStatus,
                  })
                }
              >
                {Object.values(MemberStatus).map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                <ChevronDown size={16} className="text-gray-400" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Church & Role Section */}
      <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-sm space-y-4">
        <h4 className="font-bold text-gray-800 flex items-center gap-2 mb-2 text-sm uppercase tracking-wider">
          <Building2 size={16} className="text-indigo-500" /> Church & Role
        </h4>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-gray-500 mb-1.5 ml-1">
              Role Category
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <BadgeCheck size={18} className="text-gray-400" />
              </div>
              <select
                className="w-full pl-10 p-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:bg-white focus:outline-none transition-all font-medium text-gray-800 appearance-none"
                value={formData.type}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    type: e.target.value as MemberType,
                  })
                }
              >
                {getCreationRoleOptions().map((t) => (
                  <option key={t} value={t}>
                    {(t as string) === "Teacher" ? "Shepherd" : t === MemberType.FNF ? "FNF" : t === MemberType.VISITOR ? "First Timer" : t}
                  </option>
                ))}
              </select>
              <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                <ChevronDown size={16} className="text-gray-400" />
              </div>
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-500 mb-1.5 ml-1">
              Assigned Church
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Building2 size={18} className="text-gray-400" />
              </div>
              <select
                className="w-full pl-10 p-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:bg-white focus:outline-none transition-all font-medium text-gray-800 appearance-none"
                value={formData.assignedChurch}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    assignedChurch: e.target.value as Church,
                  })
                }
              >
                {availableChurches.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                {isAdmin && <option value="CM">CM (Admin)</option>}
                {hubTab === "TEACHERS" && isAdmin && (
                  <option value="All">All Churches</option>
                )}
              </select>
              <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                <ChevronDown size={16} className="text-gray-400" />
              </div>
            </div>
          </div>
        </div>

        {/* Assigned Shepherd Selector (for children/members) */}
        {hubTab !== "TEACHERS" && formData.type !== MemberType.TEACHER && (
          <div className="pt-2 border-t border-gray-100">
            <label className="block text-xs font-bold text-gray-500 mb-1.5 ml-1 flex items-center justify-between">
              <span>Assigned Shepherd {formData.assignedChurch ? `(${formData.assignedChurch})` : ""}</span>
              {(formData as any).assignedTeacherId && (
                <span className="text-[10px] text-indigo-600 font-bold uppercase tracking-wider">Assigned</span>
              )}
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <UserCheck size={18} className="text-indigo-500" />
              </div>
              <select
                className="w-full pl-10 p-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:bg-white focus:outline-none transition-all font-medium text-gray-800 appearance-none"
                value={(formData as any).assignedTeacherId || ""}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    assignedTeacherId: e.target.value,
                  })
                }
              >
                <option value="">-- No Assigned Shepherd (Unassigned) --</option>
                {data.members
                  .filter((m) =>
                    isStaffOrTeacher(m) &&
                    (canSeeAdminAccounts || !isAdminAccount(m)) &&
                    m.status !== MemberStatus.ARCHIVED &&
                    m.status !== MemberStatus.TRANSFERRED &&
                    (!formData.assignedChurch || formData.assignedChurch === "All" || formData.assignedChurch === "CM" || m.assignedChurch === formData.assignedChurch || m.assignedChurch === "All")
                  )
                  .map((shepherd) => (
                    <option key={shepherd.id} value={shepherd.id}>
                      {formatMemberDisplayName(shepherd)} ({shepherd.assignedChurch || "All"}{shepherd.branchId ? ` · ${getBranchDisplayName(shepherd.branchId, data.settings?.organization)}` : ""})
                    </option>
                  ))}
              </select>
              <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                <ChevronDown size={16} className="text-gray-400" />
              </div>
            </div>
            <p className="text-[11px] text-slate-400 mt-1 ml-1">
              {formData.type === MemberType.FNF || formData.type === MemberType.VISITOR
                ? "FNFs and First Timers stay unassigned unless you manually pick a shepherd here. You can modify or clear this anytime."
                : "Changes persist directly to the database and reflect across Shepherd Allocation and Attendance."}
            </p>
          </div>
        )}
      </div>

      {/* Organization Section */}
      <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-sm space-y-4">
        <h4 className="font-bold text-gray-800 flex items-center gap-2 mb-2 text-sm uppercase tracking-wider">
          <MapPin size={16} className="text-indigo-500" /> Organization (Zone & Branch)
        </h4>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-gray-500 mb-1.5 ml-1">
              Zone
            </label>
            <div className="relative">
              <select
                className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:bg-white focus:outline-none transition-all font-medium text-gray-800 appearance-none disabled:opacity-60 disabled:bg-gray-100"
                value={formData.zoneId || ""}
                disabled={!isAdmin}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    zoneId: e.target.value,
                    branchId: "", // Reset branch when zone changes
                  })
                }
              >
                <option value="">Select Zone...</option>
                {data.settings.organization?.zones?.map((z) => (
                  <option key={z.id || z.name} value={z.id || z.name}>
                    {z.name}
                  </option>
                ))}
              </select>
              <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                <ChevronDown size={16} className="text-gray-400" />
              </div>
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-500 mb-1.5 ml-1">
              Branch
            </label>
            <div className="relative">
              <select
                className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:bg-white focus:outline-none transition-all font-medium text-gray-800 appearance-none"
                value={formData.branchId || ""}
                onChange={(e) => {
                  const newBranchId = e.target.value;
                  let newZoneId = formData.zoneId;

                  // Auto-update zone if not admin, or if zone isn't selected
                  if (!isAdmin || !newZoneId) {
                    const matchedZone = data.settings.organization?.zones?.find(z =>
                      z.branches?.some(b => (b.id || b.name) === newBranchId)
                    );
                    if (matchedZone) {
                      newZoneId = matchedZone.id || matchedZone.name;
                    }
                  }

                  setFormData({
                    ...formData,
                    branchId: newBranchId,
                    zoneId: newZoneId,
                  });
                }}
              >
                <option value="">Select Branch...</option>
                {(isAdmin && formData.zoneId
                  ? data.settings.organization?.zones?.find(
                    (z) => (z.id || z.name) === formData.zoneId
                  )?.branches || []
                  : data.settings.organization?.zones?.flatMap((z) => z.branches || []) || []
                ).map((b) => (
                  <option key={b.id || b.name} value={b.id || b.name}>
                    {b.name}
                  </option>
                ))}
              </select>
              <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                <ChevronDown size={16} className="text-gray-400" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Contact Section */}
      <div className="bg-white p-5 rounded-2xl border border-gray-100 shadow-sm space-y-4">
        <h4 className="font-bold text-gray-800 flex items-center gap-2 mb-2 text-sm uppercase tracking-wider">
          <Phone size={16} className="text-indigo-500" /> Contact Details
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {["Teacher", "Helper", "Volunteer"].includes(formData.type as string) && (
            <div>
              <label className="block text-xs font-bold text-gray-500 mb-1.5 ml-1">
                Personal Phone
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Smartphone size={18} className="text-gray-400" />
                </div>
                <input
                  type="tel"
                  className="w-full pl-10 p-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:bg-white focus:outline-none transition-all font-medium text-gray-800"
                  value={formData.phone}
                  onChange={(e) =>
                    setFormData({ ...formData, phone: e.target.value })
                  }
                  placeholder="050..."
                />
              </div>
            </div>
          )}
          {!["Teacher", "Helper", "Volunteer"].includes(formData.type as string) && (
            <div>
              <label className="block text-xs font-bold text-gray-500 mb-1.5 ml-1">
                Parent Phone
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Phone size={18} className="text-gray-400" />
                </div>
                <input
                  type="tel"
                  className="w-full pl-10 p-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:bg-white focus:outline-none transition-all font-medium text-gray-800"
                  value={formData.parentPhone}
                  onChange={(e) =>
                    setFormData({ ...formData, parentPhone: e.target.value })
                  }
                  placeholder="Guardian..."
                />
              </div>
            </div>
          )}
        </div>

        <div>
          <label className="block text-xs font-bold text-gray-500 mb-1.5 ml-1">
            Address / Landmark
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <MapPin size={18} className="text-gray-400" />
            </div>
            <input
              type="text"
              className="w-full pl-10 p-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:bg-white focus:outline-none transition-all font-medium text-gray-800"
              value={formData.address}
              onChange={(e) =>
                setFormData({ ...formData, address: e.target.value })
              }
              placeholder="House No, Street..."
            />
          </div>
        </div>

        {/* Two-Part Multi-Link Household Section (Children Only) */}
        {hubTab !== "TEACHERS" && (
        <div className="space-y-2.5 bg-slate-50/80 border border-slate-200/80 rounded-2xl p-3.5">
          <label className="block text-xs font-bold text-slate-600 flex items-center gap-1.5">
            <Home size={14} className="text-indigo-600" />
            Household / Link Siblings
          </label>

          {(() => {
            const memberCategories = getEffectiveRoleCategories(data.settings).filter(
              (c) => c.enabled !== false && c.group === "MEMBER",
            );
            const categoryOptions: { value: string; label: string }[] = [
              ...memberCategories.map((c) => ({ value: c.name, label: c.label })),
              ...(!isFnfCombined(data.settings) &&
              !memberCategories.some((c) => c.name === MemberType.VISITOR)
                ? [{ value: MemberType.VISITOR, label: "First Timer" }]
                : []),
              { value: "ALL", label: "All Categories" },
            ];

            const candidates = data.members
              .filter((m) => {
                if (m.id === editingId) return false;
                if (linkedHouseholdIds.includes(m.id)) return false;
                if (m.status === MemberStatus.ARCHIVED || m.status === MemberStatus.TRANSFERRED) return false;
                if (isStaffOrTeacher(m)) return false;
                if (!matchesScope(m, activeBranchId, data.settings?.organization)) return false;
                if (householdLinkCategory === "ALL") return true;
                if (householdLinkCategory === MemberType.FNF) return isFnfMember(m, data.settings);
                if (householdLinkCategory === MemberType.VISITOR) return isVisitorMember(m, data.settings);
                return m.type === householdLinkCategory;
              })
              .sort((a, b) => a.name.localeCompare(b.name));

            return (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {/* Part 1: Category Selector */}
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1 ml-0.5">
                      1. Child Category
                    </span>
                    <div className="relative">
                      <select
                        value={householdLinkCategory}
                        onChange={(e) => setHouseholdLinkCategory(e.target.value)}
                        className="w-full p-2.5 pr-8 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:ring-2 focus:ring-indigo-500 focus:outline-none appearance-none"
                      >
                        {categoryOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <ChevronDown size={14} className="text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                    </div>
                  </div>

                  {/* Part 2: Children Dropdown in Selected Category (Multi-Link) */}
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1 ml-0.5">
                      2. Add Child to Household
                    </span>
                    <div className="relative">
                      <select
                        value=""
                        onChange={(e) => {
                          const pickedId = e.target.value;
                          if (!pickedId) return;
                          const pickedChild = data.members.find((mm) => mm.id === pickedId);
                          // Automatically pull in any existing active siblings of the picked child so transitive families stay intact
                          const transitiveSibIds =
                            pickedChild?.householdId && !pickedChild.householdId.startsWith("SOLO")
                              ? data.members
                                  .filter(
                                    (mm) =>
                                      mm.id !== editingId &&
                                      mm.id !== pickedId &&
                                      mm.householdId === pickedChild.householdId &&
                                      mm.status !== MemberStatus.ARCHIVED &&
                                      mm.status !== MemberStatus.TRANSFERRED,
                                  )
                                  .map((mm) => mm.id)
                              : [];
                          setLinkedHouseholdIds((prev) =>
                            Array.from(new Set([...prev, pickedId, ...transitiveSibIds])),
                          );
                          // Pre-fill empty shared family fields from the newly linked child's family
                          if (pickedChild) {
                            setFormData((prev) => ({
                              ...prev,
                              householdName: prev.householdName || pickedChild.householdName || "",
                              parentPhone: prev.parentPhone || pickedChild.parentPhone || "",
                              address: prev.address || pickedChild.address || "",
                              gpsCoordinates: prev.gpsCoordinates || pickedChild.gpsCoordinates || "",
                            }));
                          }
                        }}
                        className="w-full p-2.5 pr-8 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:ring-2 focus:ring-indigo-500 focus:outline-none appearance-none"
                      >
                        <option value="">
                          {candidates.length > 0
                            ? `Select child (${candidates.length} available)...`
                            : "No other children in this category"}
                        </option>
                        {candidates.map((c) => {
                          const existingFamCount =
                            c.householdId && !c.householdId.startsWith("SOLO")
                              ? data.members.filter(
                                  (mm) =>
                                    mm.id !== c.id &&
                                    mm.id !== editingId &&
                                    mm.householdId === c.householdId &&
                                    mm.status !== MemberStatus.ARCHIVED &&
                                    mm.status !== MemberStatus.TRANSFERRED,
                                ).length
                              : 0;
                          return (
                            <option key={c.id} value={c.id}>
                              {c.name} ({c.assignedChurch})
                              {existingFamCount > 0 ? ` [+${existingFamCount} linked]` : ""}
                            </option>
                          );
                        })}
                      </select>
                      <ChevronDown size={14} className="text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                    </div>
                  </div>
                </div>

                {/* Linked Children Pills (Multiple Linking) */}
                {linkedHouseholdIds.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {linkedHouseholdIds.map((lid) => {
                      const sib = data.members.find((mm) => mm.id === lid);
                      if (!sib) return null;
                      return (
                        <span
                          key={lid}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-[11px] font-bold"
                        >
                          <Home size={11} className="text-indigo-500" />
                          <span>
                            {sib.name} <span className="text-indigo-500 font-semibold">({sib.assignedChurch})</span>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setLinkedHouseholdIds((prev) => prev.filter((id) => id !== lid))
                            }
                            className="p-0.5 hover:bg-indigo-200/70 rounded text-indigo-600 transition-colors"
                            title={`Unlink ${sib.name}`}
                          >
                            <X size={11} />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}

                {/* Optional Family Group Label */}
                <input
                  type="text"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:outline-none text-xs font-medium text-slate-800"
                  value={formData.householdName || ""}
                  onChange={(e) =>
                    setFormData({ ...formData, householdName: e.target.value })
                  }
                  placeholder="Optional household name (e.g. Gyan Family)"
                />

                {linkedHouseholdIds.length > 0 && (
                  <label className="flex items-start gap-2 pt-1 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={syncSharedFamilyDetails}
                      onChange={(e) => setSyncSharedFamilyDetails(e.target.checked)}
                      className="mt-0.5 w-3.5 h-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                    <span className="text-[11px] leading-snug text-slate-600 font-medium">
                      Sync family changes (Household Name, Parent Contact, Address, GPS, and added/removed siblings) across all {linkedHouseholdIds.length} linked {linkedHouseholdIds.length === 1 ? "sibling" : "siblings"}.
                    </span>
                  </label>
                )}
              </>
            );
          })()}
        </div>
        )}

        {/* GPS Coordinates with Focus-Triggered Geolocation */}
        <div>
          <label className="block text-xs font-bold text-gray-500 mb-1.5 ml-1">
            GPS (Lat, Lng)
          </label>
          <div className="relative flex items-center gap-2">
            <div className="relative flex-1">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <MapPin size={18} className="text-gray-400" />
              </div>
              <input
                type="text"
                className="w-full pl-10 pr-3 p-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:bg-white focus:outline-none transition-all font-medium text-gray-800"
                value={formData.gpsCoordinates}
                onFocus={() => requestExactGpsLocation(false)}
                onChange={(e) => {
                  setFormData({ ...formData, gpsCoordinates: e.target.value });
                  if (gpsStatus !== "idle") {
                    setGpsStatus("idle");
                    setGpsMessage("");
                  }
                }}
                placeholder="Tap to auto-detect exact location (or type Lat, Lng)"
              />
            </div>
            <button
              type="button"
              onClick={() => requestExactGpsLocation(true)}
              disabled={gpsStatus === "locating"}
              className="px-3 py-3 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold shrink-0 transition-all active:scale-95 disabled:opacity-50"
              title="Use current GPS location"
            >
              {gpsStatus === "locating" ? "Locating..." : "Locate"}
            </button>
          </div>
          {gpsMessage ? (
            <p
              className={`text-[11px] font-semibold mt-1 ml-1 ${
                gpsStatus === "success"
                  ? "text-emerald-600"
                  : gpsStatus === "error"
                    ? "text-amber-600"
                    : "text-indigo-600"
              }`}
            >
              {gpsMessage}
            </p>
          ) : (
            <p className="text-[10px] text-gray-400 mt-1 ml-1">
              Engaging this field requests location permission to capture exact coordinates automatically.
            </p>
          )}
        </div>
      </div>

      {/* Teacher specific system access fields */}
      {hubTab === "TEACHERS" && isAdmin && (
        <div className="bg-indigo-50 p-5 rounded-2xl border border-indigo-100 shadow-sm space-y-4">
          <h4 className="font-bold text-indigo-700 flex items-center gap-2 mb-2 text-sm uppercase tracking-wider">
            <Key size={16} /> System Access
          </h4>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-indigo-700/70 mb-1.5 ml-1">
                Passcode (PIN)
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Lock size={18} className="text-indigo-400" />
                </div>
                <input
                  type="text"
                  placeholder="0000"
                  className="w-full pl-10 p-3 bg-white border border-indigo-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:outline-none transition-all font-mono tracking-widest text-indigo-900 font-bold"
                  value={formData.passcode}
                  onChange={(e) =>
                    setFormData({ ...formData, passcode: e.target.value })
                  }
                  maxLength={4}
                  autoComplete="off"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-indigo-700/70 mb-1.5 ml-1">
                System Role
              </label>
              <div className="relative">
                <select
                  className="w-full p-3 bg-white border border-indigo-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:outline-none transition-all font-medium text-indigo-900 appearance-none"
                  value={formData.role}
                  onChange={(e) =>
                    setFormData({ ...formData, role: e.target.value as Role })
                  }
                >
                  <option value="TEACHER">Shepherd</option>
                  <option value="ADMIN">Admin</option>
                  <option value="NONE">None</option>
                  {isAdmin && (
                    <>
                      <option value="BRANCH_COORDINATOR">Branch Coordinator</option>
                      <option value="ZONAL_HEAD">Zonal Head</option>
                      <option value="CMD_COORDINATOR">CMD Coordinator</option>
                      <option value="EXTERNAL">External</option>
                    </>
                  )}
                  {currentUser.role === "SUPER_ADMIN" && (
                    <option value="SUPER_ADMIN">
                      Super Admin
                    </option>
                  )}
                </select>
                <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                  <ChevronDown size={16} className="text-indigo-400" />
                </div>
              </div>
            </div>
          </div>
          <div className="pt-2">
            <label className="flex items-center gap-3 p-3 bg-white rounded-xl border border-indigo-200 cursor-pointer hover:bg-indigo-100/50 transition-colors">
              <div className="relative flex items-center">
                <input
                  type="checkbox"
                  checked={formData.isAccessActive}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      isAccessActive: e.target.checked,
                    })
                  }
                  className="w-5 h-5 border-2 border-indigo-300 rounded text-indigo-600 focus:ring-indigo-500 focus:ring-offset-0 transition-all cursor-pointer"
                />
              </div>
              <span className="text-sm font-bold text-indigo-900">
                Enable Login Access
              </span>
            </label>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6 relative pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-4 gap-4">
        <div>
          <h2 className="text-xl font-bold text-gray-800">
            People Hub: {activeChurch === "All" || activeChurch === "CM" ? getScopeDisplayLabel(activeBranchId, data.settings?.organization) : `${activeChurch} Church`}
          </h2>
          <p className="text-sm text-gray-500">Manage shepherds and members.</p>
        </div>
        <div className="flex items-center gap-3">
          {isAdmin && hubTab === "MEMBERS" && (
            <button
              onClick={() => setIsBulkAddModalOpen(true)}
              className="px-4 py-2 text-sm font-bold bg-indigo-100 text-indigo-700 hover:bg-indigo-200 rounded-lg transition-colors flex items-center gap-2"
            >
              <Users size={16} /> Bulk Add
            </button>
          )}
          <div className="flex bg-gray-100 p-1 rounded-xl">
            {canViewMembersTab && (
            <button
              onClick={() => setHubTab("MEMBERS")}
              className={`px-4 py-2 text-sm font-bold rounded-lg transition-all ${hubTab === "MEMBERS" ? "bg-white shadow-sm text-indigo-600" : "text-gray-500"}`}
            >
              <span className="flex items-center gap-2">
                <User size={16} /> Members
              </span>
            </button>
            )}
            {canViewTeachersTab && (
            <button
              onClick={() => setHubTab("TEACHERS")}
              className={`px-4 py-2 text-sm font-bold rounded-lg transition-all ${hubTab === "TEACHERS" ? "bg-white shadow-sm text-purple-600" : "text-gray-500"}`}
            >
              <span className="flex items-center gap-2">
                <Briefcase size={16} /> Shepherds
              </span>
            </button>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-4">
        {/* Reactive Birthdays This Week Banner */}
        {(() => {
          const celebrants = (data.members || []).filter(
            (m) =>
              m.status !== MemberStatus.ARCHIVED &&
              m.status !== MemberStatus.TRANSFERRED &&
              matchesScope(m, activeBranchId, data.settings?.organization) &&
              (!currentChurchScope || m.assignedChurch === currentChurchScope) &&
              isBirthdayThisWeek(m.birthDate)
          );
          if (celebrants.length === 0) return null;
          return (
            <div className="bg-gradient-to-r from-pink-50 via-rose-50 to-amber-50 border border-pink-200/80 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-2 animate-in fade-in duration-200">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-pink-100 text-pink-600 rounded-xl shrink-0">
                  <PartyPopper size={16} />
                </div>
                <div>
                  <div className="text-xs font-extrabold text-pink-900">
                    Birthdays This Week ({celebrants.length})
                  </div>
                  <div className="text-[11px] text-pink-700 font-medium">
                    Celebrants are highlighted live across Dashboard, People Hub, Attendance, and Reports.
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {celebrants.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSearchTerm(c.name)}
                    className="px-2.5 py-1 rounded-full bg-white hover:bg-pink-100 text-pink-800 border border-pink-200 text-xs font-bold transition-colors flex items-center gap-1 shadow-2xs"
                    title="Click to locate in list"
                  >
                    <span>🎂 {c.name}</span>
                    <span className="text-[10px] text-pink-500">({formatBirthDate(c.birthDate || "")})</span>
                  </button>
                ))}
              </div>
            </div>
          );
        })()}

        {/* Real-time Fuzzy Search */}
        <div className="bg-white p-3 rounded-2xl shadow-sm border border-gray-100 relative">
          <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400">
            <Search size={18} />
          </div>
          <input
            type="text"
            className="w-full pl-12 pr-4 py-2 bg-transparent border-none text-sm focus:ring-0 placeholder:text-gray-400 font-medium text-gray-800"
            placeholder="Search by name, age, ..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>

        {/* Church Filter (Admin and Leadership) */}
        {(activeChurch === "CM" || activeChurch === "All" || isAdmin) && (
          <div className="bg-white p-4 rounded-2xl shadow-sm border border-gray-100 flex flex-col sm:flex-row justify-between items-center gap-4">
            <h3 className="text-sm font-bold text-gray-500 uppercase tracking-wide flex items-center gap-2">
              <Building2 size={18} /> Church Filter
            </h3>

            {/* Desktop: Horizontal Scroll */}
            <SmoothHorizontalMenu
              storageKey="members_church_bar"
              activeId={churchFilter}
              className="hidden md:flex bg-gray-50 rounded-xl p-1 overflow-x-auto max-w-full w-full sm:w-auto hide-scrollbar"
            >
              {["All", ...availableChurches, "CM"].map((c) => (
                <button
                  key={c}
                  data-menu-id={c}
                  onClick={() => {
                    setChurchFilter(c);
                    setSelectedIds(new Set());
                  }}
                  className={`px-4 py-2 text-sm font-medium rounded-lg whitespace-nowrap transition-all flex-1 sm:flex-none text-center ${churchFilter === c ? "bg-white text-indigo-600 shadow-sm ring-1 ring-black/5" : "text-gray-500 hover:text-gray-700 hover:bg-gray-100"}`}
                >
                  {c === "CM" ? "CM Directorate" : c === "All" ? "All" : c}
                </button>
              ))}
            </SmoothHorizontalMenu>

            {/* Mobile: Dropdown */}
            <div className="md:hidden w-full relative">
              <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-gray-500">
                <ChevronDown size={16} />
              </div>
              <select
                value={churchFilter}
                onChange={(e) => {
                  setChurchFilter(e.target.value as Church | "All");
                  setSelectedIds(new Set());
                }}
                className="w-full appearance-none bg-gray-50 border border-gray-200 text-gray-700 text-sm font-bold rounded-xl p-3 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              >
                <option value="All">All Churches</option>
                {[...availableChurches, "CM"].map((c) => (
                  <option key={c} value={c}>
                    {c === "CM" ? "CM Directorate" : c}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* Type Filter (shows only categories with existing data and their live counts) */}
        {(() => {
          const scopedForCounts = (data.members || []).filter((m) => {
            if (!matchesScope(m, activeBranchId, data.settings?.organization)) return false;
            if (hubTab === "TEACHERS") {
              if (!STAFF_MEMBER_TYPES.includes(m.type)) return false;
              if (!canSeeAdminAccounts && isAdminAccount(m)) return false;
            } else {
              if (STAFF_MEMBER_TYPES.includes(m.type)) return false;
            }
            if (activeChurch !== "CM" && activeChurch !== "All") {
              if (
                m.assignedChurch !== activeChurch &&
                !(m.assignedChurch === "All" && isAdmin && hubTab === "TEACHERS")
              ) {
                return false;
              }
            } else if (churchFilter !== "All" && m.assignedChurch !== churchFilter) {
              return false;
            }
            return true;
          });

          const activeScoped = scopedForCounts.filter((m) => m.status !== MemberStatus.ARCHIVED);
          const presentActiveTypes = Array.from(
            new Set(activeScoped.map((m) => m.type).filter(Boolean) as string[]),
          );
          const candidateKeys = Array.from(
            new Set([
              "CM",
              ...getCreationRoleOptions(),
              ...presentActiveTypes,
              "MISSING_GENDER",
              "UNASSIGNED_BRANCH",
              "ARCHIVED",
            ]),
          );

          const getFilterLabel = (f: string) =>
            f === "CM"
              ? "All Active"
              : f === "MISSING_GENDER"
                ? "Missing Gender"
                : f === "UNASSIGNED_BRANCH"
                  ? "Unassigned Branch"
                  : f === "ARCHIVED"
                    ? "Archived"
                    : f === MemberType.VISITOR
                      ? "First Timers"
                      : f === MemberType.FNF
                        ? "FNFs"
                        : f === MemberType.MEMBER
                          ? "Members"
                          : f === MemberType.NOT_MEMBER
                            ? "Not A Member"
                            : f === "Teacher"
                              ? "Shepherd"
                              : f;

          const getFilterCount = (f: string): number => {
            if (f === "CM") return activeScoped.length;
            if (f === "ARCHIVED") return scopedForCounts.filter((m) => m.status === MemberStatus.ARCHIVED).length;
            if (f === "MISSING_GENDER") return activeScoped.filter((m) => !m.gender).length;
            if (f === "UNASSIGNED_BRANCH") return activeScoped.filter((m) => !m.branchId || !m.zoneId).length;
            if (f === MemberType.FNF) return activeScoped.filter((m) => isFnfMember(m, data.settings)).length;
            if (f === MemberType.VISITOR) return activeScoped.filter((m) => isVisitorMember(m, data.settings)).length;
            return activeScoped.filter((m) => m.type === f).length;
          };

          const visibleRoleFilters = candidateKeys
            .map((key) => ({ key, label: getFilterLabel(key), count: getFilterCount(key) }))
            .filter((item) => item.key === "CM" || item.count > 0);

          const effectiveFilterValue = visibleRoleFilters.some((item) => item.key === filter)
            ? filter
            : "CM";

          return (
            <div className="bg-white p-4 rounded-2xl shadow-sm border border-gray-100 flex flex-col sm:flex-row justify-between items-center gap-4">
              <h3 className="text-sm font-bold text-gray-500 uppercase tracking-wide flex items-center gap-2">
                <Filter size={18} /> {hubTab === "TEACHERS" ? "Role" : "Type"}{" "}
                Filter
              </h3>

              {/* Desktop: Horizontal Scroll */}
              <SmoothHorizontalMenu
                storageKey="members_type_bar"
                activeId={effectiveFilterValue}
                className="hidden md:flex bg-gray-50 rounded-xl p-1 overflow-x-auto max-w-full w-full sm:w-auto hide-scrollbar"
              >
                {visibleRoleFilters.map((item) => (
                  <button
                    key={item.key}
                    data-menu-id={item.key}
                    onClick={() => {
                      setFilter(item.key);
                      setSelectedIds(new Set());
                    }}
                    className={`px-4 py-2 text-sm font-medium rounded-lg whitespace-nowrap transition-all flex-1 sm:flex-none text-center ${
                      effectiveFilterValue === item.key
                        ? "bg-white text-indigo-600 shadow-sm ring-1 ring-black/5 font-bold"
                        : "text-gray-500 hover:text-gray-700 hover:bg-gray-100"
                    }`}
                  >
                    {item.label} ({item.count})
                  </button>
                ))}
              </SmoothHorizontalMenu>

              {/* Mobile: Dropdown */}
              <div className="md:hidden w-full relative">
                <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-gray-500">
                  <ChevronDown size={16} />
                </div>
                <select
                  value={effectiveFilterValue}
                  onChange={(e) => {
                    setFilter(e.target.value);
                    setSelectedIds(new Set());
                  }}
                  className="w-full appearance-none bg-gray-50 border border-gray-200 text-gray-700 text-sm font-bold rounded-xl p-3 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                >
                  {visibleRoleFilters.map((item) => (
                    <option key={item.key} value={item.key}>
                      {item.label} ({item.count})
                    </option>
                  ))}
                </select>
              </div>

              {/* Sort Order */}
              <div className="w-full md:w-auto relative">
                <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-gray-500">
                  <ChevronDown size={16} />
                </div>
                <select
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value as any)}
                  className="w-full md:w-56 appearance-none bg-indigo-50 border border-indigo-100 text-indigo-700 text-sm font-bold rounded-xl p-3 md:py-2 focus:ring-2 focus:ring-indigo-500 focus:outline-none cursor-pointer"
                >
                  <option value="A-Z">Sort: Name (A-Z)</option>
                  <option value="Z-A">Sort: Name (Z-A)</option>
                  <option value="ATTENDANCE_HIGH">Sort: Attendance (High-Low)</option>
                  <option value="ATTENDANCE_LOW">Sort: Attendance (Low-High)</option>
                  <option value="RECENTLY_ADDED">Sort: Recently Added</option>
                  <option value="AGE_YOUNGEST">Sort: Age (Youngest-Oldest)</option>
                  <option value="AGE_OLDEST">Sort: Age (Oldest-Youngest)</option>
                </select>
              </div>
            </div>
          );
        })()}

        {/* Incomplete Child Profile Alert Bar */}
        {hubTab === "MEMBERS" && incompleteChildStats.total > 0 && (
          <div className="bg-amber-50/80 border border-amber-200/80 rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle size={16} />
              </div>
              <div className="text-xs text-amber-950 font-medium">
                <span className="font-extrabold text-amber-900">
                  {incompleteChildStats.total} {incompleteChildStats.total === 1 ? "child profile" : "child profiles"} incomplete
                </span>
                <span className="text-amber-800/90 ml-1.5">
                  ({[
                    incompleteChildStats.missingDob > 0 ? `${incompleteChildStats.missingDob} missing DOB` : "",
                    incompleteChildStats.missingContact > 0 ? `${incompleteChildStats.missingContact} missing Parent Contact` : "",
                    incompleteChildStats.missingGender > 0 ? `${incompleteChildStats.missingGender} missing Gender` : "",
                  ].filter(Boolean).join(" • ")})
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowIncompleteOnly((prev) => !prev)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 self-start sm:self-center ${
                showIncompleteOnly
                  ? "bg-amber-700 text-white shadow-xs"
                  : "bg-white hover:bg-amber-100 text-amber-800 border border-amber-300"
              }`}
            >
              {showIncompleteOnly ? "Showing Incomplete (Show All)" : "Filter Incomplete"}
            </button>
          </div>
        )}

        {/* Shepherd Filter (when viewing children / members) */}
        {hubTab === "MEMBERS" && (
          <div className="bg-white p-4 rounded-2xl shadow-sm border border-gray-100 flex flex-col sm:flex-row justify-between items-center gap-4">
            <h3 className="text-sm font-bold text-gray-500 uppercase tracking-wide flex items-center gap-2">
              <UserCheck size={18} className="text-purple-600" />
              <span>Shepherd Filter {currentChurchScope ? `(${currentChurchScope})` : ""}</span>
            </h3>

            <div className="w-full sm:w-auto relative">
              <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-gray-500">
                <ChevronDown size={16} />
              </div>
              <select
                value={selectedShepherdFilter}
                onChange={(e) => {
                  setSelectedShepherdFilter(e.target.value);
                  setSelectedIds(new Set());
                }}
                className="w-full sm:w-72 appearance-none bg-purple-50 border border-purple-200 text-purple-900 text-sm font-bold rounded-xl p-3 sm:py-2 focus:ring-2 focus:ring-purple-500 focus:outline-none cursor-pointer"
              >
                <option value="ALL">
                  All Shepherds {currentChurchScope ? `in ${currentChurchScope}` : "(All Churches)"}
                </option>
                <option value="UNASSIGNED">
                  Unassigned Children Only {currentChurchScope ? `(${currentChurchScope})` : ""}
                </option>
                {availableShepherdsForChurch.map((shepherd) => {
                  const count = data.members.filter(
                    (m) =>
                      m.assignedTeacherId === shepherd.id &&
                      matchesScope(m, activeBranchId, data.settings?.organization) &&
                      (!currentChurchScope || m.assignedChurch === currentChurchScope) &&
                      m.status !== MemberStatus.ARCHIVED
                  ).length;
                  return (
                    <option key={shepherd.id} value={shepherd.id}>
                      {formatMemberDisplayName(shepherd)} ({count} children)
                    </option>
                  );
                })}
              </select>
            </div>
          </div>
        )}
      </div>

      {selectedIds.size > 0 && canManage && typeof document !== "undefined" && createPortal(
        <div className="fixed bottom-[84px] md:bottom-6 left-1/2 -translate-x-1/2 z-[120] w-[calc(100vw-1.25rem)] md:w-auto max-w-4xl">
          <div className="bg-slate-900/95 backdrop-blur-md text-white px-3 sm:px-5 py-2.5 rounded-2xl md:rounded-full shadow-2xl border border-slate-700/80 flex items-center gap-2 sm:gap-3 animate-in fade-in slide-in-from-bottom-4">
            <span className="font-extrabold text-xs sm:text-sm bg-indigo-600 text-white px-2.5 py-1 rounded-full whitespace-nowrap shrink-0">
              {selectedIds.size} selected
            </span>
            <SmoothHorizontalMenu
              storageKey="members_bulk_actions_bar"
              className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0 py-0.5"
            >
              <button
                type="button"
                onClick={() => {
                  setBulkModifyRole("");
                  setBulkModifyStatus("");
                  setIsBulkModifyModalOpen(true);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 font-bold text-xs whitespace-nowrap shrink-0 transition-colors"
              >
                <Edit2 size={14} /> Role / Status
              </button>
              {isAdmin && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setBulkAssignData({ zoneId: "", branchId: "" });
                      setIsBulkAssignModalOpen(true);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 font-bold text-xs whitespace-nowrap shrink-0 transition-colors"
                  >
                    <MapPin size={14} /> Assign
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBulkGenderValue("");
                      setIsBulkGenderModalOpen(true);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 font-bold text-xs whitespace-nowrap shrink-0 transition-colors"
                  >
                    <User size={14} /> Gender
                  </button>
                </>
              )}
              {filter !== "ARCHIVED" ? (
                <button
                  type="button"
                  onClick={handleBulkArchive}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 font-bold text-xs whitespace-nowrap shrink-0 transition-colors"
                >
                  <Archive size={14} /> Archive
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleBulkRestore}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 font-bold text-xs whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Undo2 size={14} /> Restore
                  </button>
                  <button
                    type="button"
                    onClick={handleBulkDelete}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-500/20 hover:bg-red-500/30 text-red-200 font-bold text-xs whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Trash2 size={14} /> Delete
                  </button>
                </>
              )}
            </SmoothHorizontalMenu>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-full transition-colors shrink-0"
              title="Clear selection"
            >
              <X size={15} />
            </button>
          </div>
        </div>,
        document.body
      )}

      {getFilteredContent()}

      {/* DESKTOP UNIFIED ROW ACTIONS POPOVER (PORTAL) */}
      {desktopActionMenu && typeof document !== "undefined" && createPortal(
        <>
          <div
            className="fixed inset-0 z-[155]"
            onClick={() => setDesktopActionMenu(null)}
          />
          <div
            role="menu"
            style={{
              position: "fixed",
              top: desktopActionMenu.top,
              left: desktopActionMenu.left,
              transform: desktopActionMenu.openUpward ? "translateY(-100%)" : undefined,
            }}
            className="z-[160] w-56 rounded-2xl bg-white/95 backdrop-blur-xl shadow-2xl border border-slate-200/80 p-1.5 animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="px-2.5 py-1.5 border-b border-slate-100 mb-1">
              <p className="text-[11px] font-extrabold text-slate-800 truncate">
                {formatMemberDisplayName(desktopActionMenu.member)}
              </p>
              <p className="text-[10px] font-semibold text-slate-400">
                Select an action
              </p>
            </div>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = desktopActionMenu.member;
                setDesktopActionMenu(null);
                openEditModal(target);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-bold text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 transition-colors text-left"
            >
              <Edit2 size={15} className="text-indigo-600 shrink-0" />
              <span>Edit Profile</span>
            </button>

            {!desktopActionMenu.isTeacherSection && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const targetId = desktopActionMenu.member.id;
                  setDesktopActionMenu(null);
                  setHistoryMemberId(targetId);
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-bold text-slate-700 hover:bg-blue-50 hover:text-blue-700 transition-colors text-left"
              >
                <LineChart size={15} className="text-blue-600 shrink-0" />
                <span>Attendance History</span>
              </button>
            )}

            {!desktopActionMenu.isTeacherSection && enableJourneyTimeline && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const targetId = desktopActionMenu.member.id;
                  setDesktopActionMenu(null);
                  setJourneyMemberId(targetId);
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-bold text-slate-700 hover:bg-rose-50 hover:text-rose-700 transition-colors text-left"
              >
                <Heart size={15} className="text-rose-600 shrink-0" />
                <span>Spiritual Journey</span>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = desktopActionMenu.member;
                setDesktopActionMenu(null);
                openTransferModal(target);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-bold text-slate-700 hover:bg-fuchsia-50 hover:text-fuchsia-700 transition-colors text-left"
            >
              <ArrowRightLeft size={15} className="text-fuchsia-600 shrink-0" />
              <span>Transfer Church or Branch</span>
            </button>

            {desktopActionMenu.member.status !== MemberStatus.ARCHIVED && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const target = desktopActionMenu.member;
                  setDesktopActionMenu(null);
                  setVacationMember(target);
                  setVacationStart(target.vacationStartDate || "");
                  setVacationEnd(target.vacationEndDate || "");
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-bold text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 transition-colors text-left"
              >
                <Calendar size={15} className="text-indigo-500 shrink-0" />
                <span>Manage Leave / Vacation</span>
              </button>
            )}

            <div className="my-1 border-t border-slate-100" />

            {desktopActionMenu.member.status === MemberStatus.ARCHIVED ? (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const target = desktopActionMenu.member;
                    setDesktopActionMenu(null);
                    restoreMember(target);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-bold text-emerald-700 hover:bg-emerald-50 transition-colors text-left"
                >
                  <Undo2 size={15} className="text-emerald-600 shrink-0" />
                  <span>Restore Profile</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const target = desktopActionMenu.member;
                    setDesktopActionMenu(null);
                    handleDeletePermanent(target);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50 transition-colors text-left"
                >
                  <Trash2 size={15} className="text-red-600 shrink-0" />
                  <span>Permanently Delete</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const target = desktopActionMenu.member;
                  setDesktopActionMenu(null);
                  archiveMember(target);
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 transition-colors text-left"
              >
                <Archive size={15} className="text-rose-500 shrink-0" />
                <span>Archive Profile</span>
              </button>
            )}
          </div>
        </>,
        document.body,
      )}

      {canManage && !isCreateModalOpen && !isEditModalOpen && (
        <button
          onClick={openCreateModal}
          className="fixed bottom-24 right-4 md:bottom-8 md:right-8 bg-indigo-600 hover:bg-indigo-700 text-white p-4 rounded-full shadow-lg shadow-indigo-300 transition-all hover:scale-110 z-40 active:scale-95 flex items-center justify-center"
          title="Create New Member/Shepherd"
        >
          <Plus size={28} />
        </button>
      )}

      {/* UNIFIED SIDE DRAWER (CREATE AND EDIT) */}
      {(isCreateModalOpen || isEditModalOpen) && (
        <ModalPortal
          align="end"
          onClose={() => {
            setIsCreateModalOpen(false);
            setIsEditModalOpen(false);
          }}
        >
          <div className="bg-gray-50 w-full max-w-md h-[100dvh] shadow-2xl flex flex-col animate-in slide-in-from-right duration-300 ease-out border-l border-gray-200">
            {/* Drawer Header */}
            <div className="bg-white px-6 py-5 border-b border-gray-200 shrink-0 flex items-center justify-between sticky top-0 z-10">
              <div className="flex items-center gap-3">
                <div
                  className={`p-2.5 rounded-xl ${hubTab === "TEACHERS" ? "bg-purple-100 text-purple-600" : "bg-indigo-100 text-indigo-600"}`}
                >
                  {hubTab === "TEACHERS" ? (
                    <Briefcase size={22} />
                  ) : (
                    <User size={22} />
                  )}
                </div>
                <div>
                  <h3 className="text-xl font-extrabold text-gray-900 tracking-tight">
                    {isEditModalOpen ? "Edit" : "New"}{" "}
                    {hubTab === "TEACHERS" ? "Shepherd" : "Member"}
                  </h3>
                  {isEditModalOpen && (
                    <p className="text-xs text-gray-400 font-mono font-bold uppercase mt-0.5 tracking-wider">
                      ID: {editingId?.substring(0, 8)}
                    </p>
                  )}
                </div>
              </div>
              <button
                onClick={() => {
                  setIsCreateModalOpen(false);
                  setIsEditModalOpen(false);
                }}
                className="text-gray-400 hover:text-gray-900 p-2 rounded-full hover:bg-gray-100 transition-colors focus:outline-none focus:ring-2 focus:ring-gray-200"
              >
                <X size={24} />
              </button>
            </div>

            {/* Drawer Body (Scrollable) */}
            <div className="flex-1 overflow-y-auto p-6 scroll-smooth">
              {renderFormContent()}
            </div>

            {/* Drawer Footer */}
            <div className="bg-white p-6 border-t border-gray-200 shrink-0 flex gap-4 sticky bottom-0 z-10 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)]">
              <button
                onClick={() => {
                  setIsCreateModalOpen(false);
                  setIsEditModalOpen(false);
                }}
                className="flex-1 bg-white border-2 border-gray-200 text-gray-700 hover:bg-gray-50 hover:border-gray-300 p-3.5 rounded-xl font-bold transition-all active:scale-[0.98]"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={!formData.name}
                className="flex-[2] bg-indigo-600 hover:bg-indigo-700 text-white p-3.5 rounded-xl font-bold shadow-md shadow-indigo-200 transition-all active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none flex items-center justify-center gap-2"
              >
                <Save size={18} />
                {isEditModalOpen ? "Save Changes" : "Create Record"}
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* PHOTO STUDIO MODAL (lazy-loaded only when opened so portrait cutout assets stay off initial load) */}
      {isPhotoStudioOpen && (
        <React.Suspense fallback={null}>
          <PhotoStudioModal
            isOpen={isPhotoStudioOpen}
            onClose={() => setIsPhotoStudioOpen(false)}
            onSave={handleSavePhotoStudio}
            currentPhotoUrl={formData.photoUrl}
            memberName={formData.name || (editingId ? "Member" : "New Member")}
          />
        </React.Suspense>
      )}

      {/* WHOLE-CHILD SPIRITUAL JOURNEY TIMELINE MODAL */}
      <ChildJourneyTimelineModal
        member={journeyMemberId ? data.members.find((m) => m.id === journeyMemberId) || null : null}
        data={data}
        currentUser={currentUser}
        onClose={() => setJourneyMemberId(null)}
        onUpdate={onUpdate}
      />

      {/* PRE-RESTORE REVIEW AND COMPATIBILITY MODAL */}
      {restoreCandidate && restoreAudit && restoreDraft && (() => {
        const isStaffRestore = isStaffOrTeacher(restoreCandidate);
        const shepherdsForSelectedChurch = getEligibleShepherdsForChurch(
          restoreDraft.assignedChurch,
          data.members,
        );
        return (
          <ModalPortal
            onClose={() => {
              setRestoreCandidate(null);
              setRestoreAudit(null);
              setRestoreDraft(null);
            }}
            zIndexClass="z-[10040]"
          >
            <div className="bg-white rounded-3xl shadow-2xl border border-slate-100 w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
              <div className="px-5 py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <h3 className="font-extrabold text-base text-slate-900 truncate">
                    Review and Restore Profile
                  </h3>
                  <p className="text-xs text-slate-500 truncate">
                    {restoreCandidate.name} · Verify church, branch, role, and status before restoring.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setRestoreCandidate(null);
                    setRestoreAudit(null);
                    setRestoreDraft(null);
                  }}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4">
                {restoreAudit.hasMismatches ? (
                  <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 space-y-1.5">
                    <div className="text-xs font-extrabold text-amber-900 flex items-center gap-1.5">
                      <AlertTriangle size={14} className="text-amber-600 shrink-0" />
                      <span>Fields Adjusted to Match Current Settings</span>
                    </div>
                    <ul className="space-y-1 text-[11px] text-amber-800 pl-4 list-disc">
                      {restoreAudit.issues.map((issue, idx) => (
                        <li key={idx}>{issue}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 flex items-center gap-2">
                    <CheckCircle size={15} className="text-emerald-600 shrink-0" />
                    <span>All profile fields match current settings. You can still adjust any field below before restoring.</span>
                  </div>
                )}

                {restoreAudit.preservedSummary && (
                  <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-100 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold text-indigo-900 uppercase tracking-wide">
                        Preserved Details Ready to Restore
                      </span>
                      {restoreAudit.preservedSummary.archivedAt && (
                        <span className="text-[10px] font-bold text-indigo-600">
                          Archived {new Date(restoreAudit.preservedSummary.archivedAt).toLocaleDateString()}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                      <span className="px-2 py-0.5 rounded-full bg-white border border-indigo-200 text-indigo-800">
                        Prior Status: {restoreAudit.preservedSummary.previousStatus}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-white border border-indigo-200 text-indigo-800">
                        Attendance History: {restoreAudit.preservedSummary.attendanceCount} {restoreAudit.preservedSummary.attendanceCount === 1 ? "session" : "sessions"}
                      </span>
                      {restoreAudit.preservedSummary.hasPhoto && (
                        <span className="px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-emerald-700">
                          Photo Intact
                        </span>
                      )}
                      {(restoreAudit.preservedSummary.householdLabel ||
                        restoreAudit.preservedSummary.siblingNames.length > 0) && (
                        <span className="px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-emerald-700">
                          Household{restoreAudit.preservedSummary.siblingNames.length > 0
                            ? `: ${restoreAudit.preservedSummary.siblingNames.slice(0, 2).join(", ")}${restoreAudit.preservedSummary.siblingNames.length > 2 ? ` +${restoreAudit.preservedSummary.siblingNames.length - 2}` : ""}`
                            : `: ${restoreAudit.preservedSummary.householdLabel}`}
                        </span>
                      )}
                      {restoreAudit.preservedSummary.vacationCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-emerald-700">
                          {restoreAudit.preservedSummary.vacationCount} Vacation {restoreAudit.preservedSummary.vacationCount === 1 ? "Period" : "Periods"}
                        </span>
                      )}
                      {restoreAudit.preservedSummary.hasAddressOrGps && (
                        <span className="px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-emerald-700">
                          Address / GPS Intact
                        </span>
                      )}
                      {restoreAudit.preservedSummary.hasCareNotes && (
                        <span className="px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-emerald-700">
                          Care Notes Intact
                        </span>
                      )}
                      {restoreAudit.preservedSummary.promotionCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-emerald-700">
                          {restoreAudit.preservedSummary.promotionCount} Promotion {restoreAudit.preservedSummary.promotionCount === 1 ? "Record" : "Records"}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Church Unit
                    </label>
                    <select
                      value={restoreDraft.assignedChurch}
                      onChange={(e) =>
                        setRestoreDraft({
                          ...restoreDraft,
                          assignedChurch: e.target.value,
                          assignedTeacherId: "",
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {restoreAudit.validChurches.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Branch
                    </label>
                    <select
                      value={restoreDraft.branchId}
                      onChange={(e) => {
                        const chosen = restoreAudit.validBranches.find((b) => b.id === e.target.value);
                        setRestoreDraft({
                          ...restoreDraft,
                          branchId: e.target.value,
                          zoneId: chosen?.zoneId || restoreDraft.zoneId,
                        });
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {restoreAudit.validBranches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.zoneName})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Role Category
                    </label>
                    <select
                      value={restoreDraft.type}
                      onChange={(e) =>
                        setRestoreDraft({
                          ...restoreDraft,
                          type: e.target.value as MemberType,
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {Array.from(
                        new Set([
                          ...restoreAudit.validRoleOptions,
                          ...(!isStaffRestore ? [MemberType.MEMBER, MemberType.FNF, MemberType.VISITOR] : []),
                        ]),
                      ).map((roleOpt) => (
                        <option key={roleOpt} value={roleOpt}>
                          {roleOpt === MemberType.VISITOR
                            ? "First Timer"
                            : roleOpt === MemberType.TEACHER
                              ? "Shepherd"
                              : roleOpt}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Restored Status
                    </label>
                    <select
                      value={restoreDraft.status}
                      onChange={(e) =>
                        setRestoreDraft({
                          ...restoreDraft,
                          status: e.target.value as MemberStatus,
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value={MemberStatus.ACTIVE}>Active</option>
                      <option value={MemberStatus.INCONSISTENT}>Inconsistent</option>
                      <option value={MemberStatus.NOT_ACTIVE}>Not Active</option>
                      <option value={MemberStatus.VACATION}>Vacation</option>
                    </select>
                  </div>

                  {!isStaffRestore && (
                    <>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Gender
                        </label>
                        <select
                          value={restoreDraft.gender}
                          onChange={(e) =>
                            setRestoreDraft({ ...restoreDraft, gender: e.target.value })
                          }
                          className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800"
                        >
                          <option value="">-- Select Gender --</option>
                          <option value="Male">Male</option>
                          <option value="Female">Female</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Assigned Shepherd
                        </label>
                        <select
                          value={restoreDraft.assignedTeacherId}
                          onChange={(e) =>
                            setRestoreDraft({
                              ...restoreDraft,
                              assignedTeacherId: e.target.value,
                            })
                          }
                          className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800"
                        >
                          <option value="">
                            {restoreDraft.type === MemberType.FNF || restoreDraft.type === MemberType.VISITOR
                              ? "Leave Unassigned (Manual Assignment Only)"
                              : "Auto-Allocate Shepherd"}
                          </option>
                          {shepherdsForSelectedChurch.map((s) => (
                            <option key={s.id} value={s.id}>
                              {formatMemberDisplayName(s)}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Date of Birth
                        </label>
                        <input
                          type="date"
                          value={restoreDraft.birthDate}
                          onChange={(e) =>
                            setRestoreDraft({ ...restoreDraft, birthDate: e.target.value })
                          }
                          className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Parent Contact
                        </label>
                        <input
                          type="text"
                          value={restoreDraft.parentPhone}
                          onChange={(e) =>
                            setRestoreDraft({ ...restoreDraft, parentPhone: e.target.value })
                          }
                          placeholder="Phone number"
                          className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-800"
                        />
                      </div>
                    </>
                  )}
                </div>
              </div>

              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setRestoreCandidate(null);
                    setRestoreAudit(null);
                    setRestoreDraft(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmRestore}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm flex items-center gap-1.5"
                >
                  <CheckCircle size={14} />
                  <span>Confirm Restore</span>
                </button>
              </div>
            </div>
          </ModalPortal>
        );
      })()}

      {/* HISTORY MODAL */}
      {historyMemberId && (
        <ModalPortal onClose={() => setHistoryMemberId(null)}>
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-100 w-full max-w-md flex flex-col max-h-[85dvh] animate-in zoom-in-95 overflow-hidden">
            {/* Header */}
            <div className="p-6 bg-slate-50 border-b border-slate-100 flex justify-between items-center shrink-0">
              <div>
                <h3 className="text-xl font-bold text-slate-800">
                  Attendance History
                </h3>
                <p className="text-sm text-slate-500 font-medium">
                  {formatMemberDisplayName(data.members.find((m) => m.id === historyMemberId))}
                </p>
              </div>
              <button
                onClick={() => setHistoryMemberId(null)}
                className="p-2 bg-white rounded-full hover:bg-slate-100 transition-colors shadow-sm"
              >
                <X size={20} className="text-slate-400" />
              </button>
            </div>

            {/* Content */}
            <div className="overflow-y-auto p-4 flex-1">
              {(() => {
                const member = data.members.find(
                  (m) => m.id === historyMemberId,
                );
                if (!member) return null;

                const summary = computeChildYearlyAttendance(
                  member,
                  data.attendance,
                  data.settings,
                );

                // All attendance records from the child's first record (newest first)
                const history = [...(summary.allRecordsSinceFirst || [])].sort(
                  (a, b) => b.date.localeCompare(a.date),
                );

                // Build monthly attendance bars covering all months from the child's first record
                const chartData: Array<{
                  name: string;
                  monthKey: string;
                  personalFreq: number;
                  totalInMonth: number;
                }> = [];
                const monthNames = [
                  "Jan",
                  "Feb",
                  "Mar",
                  "Apr",
                  "May",
                  "Jun",
                  "Jul",
                  "Aug",
                  "Sep",
                  "Oct",
                  "Nov",
                  "Dec",
                ];
                const today = new Date();
                const currentYear = summary.year || today.getFullYear();
                const startMonthIdx = summary.firstRecordDate
                  ? Math.max(0, parseInt(summary.firstRecordDate.split("-")[1], 10) - 1)
                  : Math.max(0, today.getMonth() - 5);
                const endMonthIdx =
                  currentYear === today.getFullYear() ? today.getMonth() : 11;

                for (let mIdx = startMonthIdx; mIdx <= endMonthIdx; mIdx++) {
                  const monthKey = `${currentYear}-${String(mIdx + 1).padStart(2, "0")}`;
                  const recordsInMonth = history.filter((r) =>
                    r.date.startsWith(monthKey),
                  );
                  const attendedCount = recordsInMonth.filter((r) =>
                    r.presentMemberIds.includes(member.id),
                  ).length;

                  chartData.push({
                    name: monthNames[mIdx],
                    monthKey,
                    personalFreq: attendedCount,
                    totalInMonth: recordsInMonth.length,
                  });
                }

                const memberVacationPeriods = getMemberVacationPeriods(member);
                const isDateInVacation = (dateStr: string): boolean => {
                  return isDateInMemberVacation(member, dateStr);
                };

                const monthFilteredHistory = selectedHistoryMonth
                  ? history.filter((r) => r.date.startsWith(selectedHistoryMonth))
                  : history;

                const presentCount = monthFilteredHistory.filter((r) =>
                  r.presentMemberIds.includes(member.id),
                ).length;
                const vacationCount = monthFilteredHistory.filter(
                  (r) => !r.presentMemberIds.includes(member.id) && isDateInVacation(r.date),
                ).length;
                const absentCount = monthFilteredHistory.filter(
                  (r) => !r.presentMemberIds.includes(member.id) && !isDateInVacation(r.date),
                ).length;

                const displayedHistory = monthFilteredHistory.filter((r) => {
                  const isPresent = r.presentMemberIds.includes(member.id);
                  const isVac = !isPresent && isDateInVacation(r.date);
                  if (historyStatusFilter === "PRESENT") return isPresent;
                  if (historyStatusFilter === "ABSENT") return !isPresent && !isVac;
                  if (historyStatusFilter === "VACATION") return isVac;
                  return true;
                });

                return (
                  <>
                    {/* Stored Vacation Periods Banner from Database */}
                    {(memberVacationPeriods.length > 0 || member.status === MemberStatus.VACATION) && (
                      <div className="mb-3 p-3 rounded-2xl bg-amber-50/90 border border-amber-200 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Calendar size={15} className="text-amber-600 shrink-0" />
                            <span className="text-xs font-extrabold text-amber-950">
                              Vacation Periods ({memberVacationPeriods.length})
                            </span>
                          </div>
                          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 shrink-0">
                            {vacationCount} Excused
                          </span>
                        </div>
                        <div className="space-y-1">
                          {memberVacationPeriods.map((vp) => (
                            <div
                              key={vp.id}
                              className="text-[11px] font-semibold text-amber-900 bg-white/80 border border-amber-200/70 rounded-lg px-2.5 py-1 flex items-center justify-between gap-2"
                            >
                              <span>
                                {formatDateDDMMYYYY(vp.startDate)} to {formatDateDDMMYYYY(vp.endDate)}
                              </span>
                              {vp.note && (
                                <span className="text-[10px] text-amber-700 truncate max-w-[130px]">
                                  {vp.note}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Yearly First-Record & Excused Break Summary Card */}
                    <div className="mb-4 grid grid-cols-3 gap-2">
                      <div className="p-2.5 rounded-xl bg-indigo-50/70 border border-indigo-100 text-center">
                        <div className="text-[9px] font-bold text-indigo-500 uppercase">First Record ({summary.year})</div>
                        <div className="text-xs font-extrabold text-indigo-900 mt-0.5">
                          {summary.firstRecordDate ? formatDateDDMMYYYY(summary.firstRecordDate) : "No Record Yet"}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-100 text-center">
                        <div className="text-[9px] font-bold text-emerald-600 uppercase">Active Count</div>
                        <div className="text-xs font-extrabold text-emerald-900 mt-0.5">
                          {summary.firstRecordDate
                            ? `${summary.attendedSessions} / ${summary.effectiveTotalSessions} (${summary.attendanceRate}%)`
                            : "0 / 0"}
                        </div>
                      </div>
                      <div className={`p-2.5 rounded-xl border text-center ${summary.hasExcusedBreak ? "bg-amber-50/80 border-amber-200" : "bg-slate-50 border-slate-100"}`}>
                        <div className={`text-[9px] font-bold uppercase ${summary.hasExcusedBreak ? "text-amber-700" : "text-slate-400"}`}>
                          Excused Break
                        </div>
                        <div className={`text-xs font-extrabold mt-0.5 ${summary.hasExcusedBreak ? "text-amber-900" : "text-slate-600"}`}>
                          {summary.hasExcusedBreak
                            ? `${summary.excusedSessions} paused (of ${summary.rawTotalSessions})`
                            : "None (0 paused)"}
                        </div>
                      </div>
                    </div>

                    <div className="mb-5 bg-slate-50 p-4 rounded-2xl border border-slate-100">
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                          Monthly Attendance (Tap a Month Bar to Filter)
                        </h4>
                        {selectedHistoryMonth && (
                          <button
                            type="button"
                            onClick={() => setSelectedHistoryMonth(null)}
                            className="text-[10px] font-extrabold text-indigo-600 hover:text-indigo-800 bg-indigo-50 px-2 py-0.5 rounded-lg"
                          >
                            Show All Months
                          </button>
                        )}
                      </div>
                      <div className="h-40">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={chartData}
                            margin={{ top: 4, right: 4, left: -25, bottom: 0 }}
                            onClick={(state: any) => {
                              const payload = state?.activePayload?.[0]?.payload;
                              if (payload?.monthKey) {
                                setSelectedHistoryMonth((prev) =>
                                  prev === payload.monthKey ? null : payload.monthKey
                                );
                              }
                            }}
                          >
                            <CartesianGrid
                              strokeDasharray="3 3"
                              vertical={false}
                              stroke="#E2E8F0"
                            />
                            <XAxis
                              dataKey="name"
                              axisLine={false}
                              tickLine={false}
                              tick={{ fontSize: 10, fill: "#64748B", fontWeight: 700 }}
                              dy={8}
                            />
                            <YAxis
                              axisLine={false}
                              tickLine={false}
                              tick={{ fontSize: 10, fill: "#64748B" }}
                              dx={-10}
                              allowDecimals={false}
                            />
                            <RechartsTooltip
                              cursor={{ fill: "#EEF2FF" }}
                              contentStyle={{
                                borderRadius: "12px",
                                border: "1px solid #E2E8F0",
                                fontSize: "11px",
                                fontWeight: 700,
                              }}
                              formatter={(value: any, _name: any, props: any) => [
                                `${value} / ${props?.payload?.totalInMonth || 0} sessions`,
                                "Attended",
                              ]}
                            />
                            <Bar
                              dataKey="personalFreq"
                              name="Attended"
                              fill="#4f46e5"
                              radius={[6, 6, 0, 0]}
                              maxBarSize={28}
                              className="cursor-pointer"
                              onClick={(barData: any) => {
                                const mk = barData?.monthKey || barData?.payload?.monthKey;
                                if (mk) {
                                  setSelectedHistoryMonth((prev) =>
                                    prev === mk ? null : mk
                                  );
                                }
                              }}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>

                      {/* Quick Clickable Month Filter Pills */}
                      <div className="flex items-center gap-1.5 mt-3 pt-2.5 border-t border-slate-200/70 overflow-x-auto hide-scrollbar">
                        <button
                          type="button"
                          onClick={() => setSelectedHistoryMonth(null)}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap transition-all ${
                            !selectedHistoryMonth
                              ? "bg-indigo-600 text-white shadow-2xs"
                              : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                          }`}
                        >
                          All ({history.length})
                        </button>
                        {chartData.map((mItem) => {
                          const isSel = selectedHistoryMonth === mItem.monthKey;
                          return (
                            <button
                              key={mItem.monthKey}
                              type="button"
                              onClick={() =>
                                setSelectedHistoryMonth((prev) =>
                                  prev === mItem.monthKey ? null : mItem.monthKey
                                )
                              }
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap transition-all ${
                                isSel
                                  ? "bg-indigo-600 text-white shadow-2xs"
                                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                              }`}
                            >
                              {mItem.name} ({mItem.personalFreq}/{mItem.totalInMonth})
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-col gap-2 mb-3 px-1">
                      <div className="flex items-center justify-between">
                        <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                          {selectedHistoryMonth
                            ? `Records for ${chartData.find((c) => c.monthKey === selectedHistoryMonth)?.name || selectedHistoryMonth} (${displayedHistory.length})`
                            : `Session Records (${displayedHistory.length})`}
                        </h4>
                      </div>
                      {/* Status Filter Pills: All / Present / Absent / Vacation */}
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {([
                          { id: "ALL", label: `All (${monthFilteredHistory.length})`, activeCls: "bg-slate-800 text-white" },
                          { id: "PRESENT", label: `Present (${presentCount})`, activeCls: "bg-emerald-600 text-white" },
                          { id: "ABSENT", label: `Absent (${absentCount})`, activeCls: "bg-rose-600 text-white" },
                          { id: "VACATION", label: `Vacation (${vacationCount})`, activeCls: "bg-amber-600 text-white" },
                        ] as const).map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setHistoryStatusFilter(tab.id)}
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all ${
                              historyStatusFilter === tab.id
                                ? `${tab.activeCls} shadow-2xs`
                                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-2">
                      {displayedHistory.length === 0 ? (
                        <div className="text-center py-10 text-slate-400 text-xs font-medium">
                          No attendance records found for this selection.
                        </div>
                      ) : (
                        displayedHistory.map((record, index) => {
                          const isPresent = record.presentMemberIds.includes(
                            member.id,
                          );
                          const service = record.serviceMap?.[member.id];
                          const isVacationRecord = !isPresent && isDateInVacation(record.date);

                          return (
                            <div
                              key={`${record.date}-${index}`}
                              className={`flex items-center justify-between p-3 rounded-xl border transition-colors ${
                                isPresent
                                  ? "border-emerald-100 bg-white hover:bg-emerald-50/30"
                                  : isVacationRecord
                                    ? "border-amber-200/80 bg-amber-50/40"
                                    : "border-rose-100 bg-rose-50/30"
                              }`}
                            >
                              <div className="flex items-center gap-3">
                                <div
                                  className={`w-10 h-10 rounded-full flex items-center justify-center border-2 shrink-0 ${
                                    isPresent
                                      ? "bg-emerald-50 border-emerald-500 text-emerald-600"
                                      : isVacationRecord
                                        ? "bg-amber-50 border-amber-400 text-amber-600"
                                        : "bg-rose-50 border-rose-300 text-rose-500"
                                  }`}
                                >
                                  {isPresent ? (
                                    <Activity size={18} />
                                  ) : isVacationRecord ? (
                                    <Calendar size={16} />
                                  ) : (
                                    <X size={18} />
                                  )}
                                </div>
                                <div>
                                  <div className="font-bold text-slate-800 text-sm">
                                    {formatDateDDMMYYYY(record.date)}
                                  </div>
                                  <div
                                    className={`text-[10px] font-extrabold uppercase ${
                                      isPresent
                                        ? "text-emerald-600"
                                        : isVacationRecord
                                          ? "text-amber-700"
                                          : "text-rose-600"
                                    }`}
                                  >
                                    {isPresent ? "Present" : isVacationRecord ? "Vacation / Excused Break" : "Absent"}
                                  </div>
                                  {record.churchId !==
                                    member.assignedChurch && (
                                      <div className="text-[10px] text-indigo-400 font-bold uppercase mt-0.5">
                                        {record.churchId} Church
                                      </div>
                                    )}
                                </div>
                              </div>

                              {isPresent && service && (
                                <div
                                  className={`px-2 py-1 rounded text-[10px] font-bold border uppercase flex items-center gap-1 ${service === "JOY" ? "bg-amber-50 text-amber-700 border-amber-100" : "bg-sky-50 text-sky-700 border-sky-100"}`}
                                >
                                  {service === "JOY" ? (
                                    <Sun size={10} />
                                  ) : (
                                    <Zap size={10} />
                                  )}{" "}
                                  {service}
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </ModalPortal>
      )}


      {vacationMember && (() => {
        const allPeriods = getMemberVacationPeriods(vacationMember);
        const now = new Date();
        const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
        const currentYearStr = String(now.getFullYear());
        const periodsThisYear = allPeriods.filter(
          (p) => p.startDate.startsWith(currentYearStr) || p.endDate.startsWith(currentYearStr),
        );
        const olderPeriods = allPeriods.filter(
          (p) => !p.startDate.startsWith(currentYearStr) && !p.endDate.startsWith(currentYearStr),
        );

        const getPeriodStatus = (p: VacationPeriod) => {
          if (todayStr >= p.startDate && todayStr <= p.endDate) {
            return { label: "Active Now", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
          }
          if (p.startDate > todayStr) {
            return { label: "Upcoming", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" };
          }
          return { label: "Previous", cls: "bg-slate-100 text-slate-600 border-slate-200" };
        };

        return (
          <ModalPortal
            onClose={() => {
              setVacationMember(null);
              setVacationStart("");
              setVacationEnd("");
              setVacationNote("");
            }}
          >
            <div className="bg-white rounded-3xl shadow-2xl border border-slate-100 w-full max-w-md max-h-[90dvh] overflow-y-auto p-6 animate-in zoom-in-95 space-y-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-lg font-extrabold text-slate-900">
                    Vacation and Excused Periods
                  </h3>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    {formatMemberDisplayName(vacationMember)} · Add multiple date ranges; attendance is paused during each period.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setVacationMember(null);
                    setVacationStart("");
                    setVacationEnd("");
                    setVacationNote("");
                  }}
                  className="p-1.5 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Add New Vacation Period */}
              <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-3">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                  Add New Excused Period
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Start Date</label>
                    <input
                      type="date"
                      className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none"
                      value={vacationStart}
                      onChange={(e) => setVacationStart(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">End Date</label>
                    <input
                      type="date"
                      className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none"
                      value={vacationEnd}
                      onChange={(e) => setVacationEnd(e.target.value)}
                    />
                  </div>
                </div>
                <input
                  type="text"
                  placeholder="Optional note (e.g. School Holiday, Family Travel)"
                  className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 focus:ring-2 focus:ring-indigo-500 outline-none"
                  value={vacationNote}
                  onChange={(e) => setVacationNote(e.target.value)}
                />
                <button
                  type="button"
                  onClick={handleAddVacationPeriod}
                  disabled={!vacationStart || !vacationEnd}
                  className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white font-bold text-xs rounded-xl transition-all shadow-sm flex items-center justify-center gap-1.5"
                >
                  <Plus size={14} /> Add Vacation Period
                </button>
              </div>

              {/* Recorded Periods This Year (Active, Upcoming, Previous) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {currentYearStr} Excused Periods ({periodsThisYear.length})
                  </span>
                </div>
                {periodsThisYear.length === 0 ? (
                  <div className="p-4 text-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-400 font-medium">
                    No vacation periods recorded for {currentYearStr} yet.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                    {periodsThisYear.map((p) => {
                      const st = getPeriodStatus(p);
                      return (
                        <div
                          key={p.id}
                          className="p-3 rounded-xl border border-slate-200/80 bg-white flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-extrabold text-slate-800">
                                {formatDateDDMMYYYY(p.startDate)} to {formatDateDDMMYYYY(p.endDate)}
                              </span>
                              <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full border ${st.cls}`}>
                                {st.label}
                              </span>
                            </div>
                            {p.note && (
                              <p className="text-[11px] text-slate-500 font-medium mt-0.5 truncate">
                                {p.note}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveVacationPeriod(p.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors shrink-0"
                            title="Remove period"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {olderPeriods.length > 0 && (
                  <div className="pt-2 space-y-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                      Prior Years ({olderPeriods.length})
                    </span>
                    {olderPeriods.map((p) => (
                      <div
                        key={p.id}
                        className="p-2.5 rounded-xl border border-slate-100 bg-slate-50 flex items-center justify-between gap-2 text-xs text-slate-600"
                      >
                        <span className="font-semibold">
                          {formatDateDDMMYYYY(p.startDate)} to {formatDateDDMMYYYY(p.endDate)}
                          {p.note ? ` (${p.note})` : ""}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveVacationPeriod(p.id)}
                          className="p-1 text-slate-400 hover:text-rose-600 rounded"
                          title="Remove period"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setVacationMember(null);
                  setVacationStart("");
                  setVacationEnd("");
                  setVacationNote("");
                }}
                className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition-colors"
              >
                Done
              </button>
            </div>
          </ModalPortal>
        );
      })()}

      {/* CONFIRMATION DIALOG - ARCHIVE */}
      {(memberToArchive || isBulkArchiveConfirming) && (
        <ModalPortal
          onClose={() => {
            setMemberToArchive(null);
            setIsBulkArchiveConfirming(false);
          }}
        >
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-100 w-full max-w-sm max-h-[90dvh] overflow-y-auto p-6 animate-in zoom-in-95">
            <div className="flex items-center justify-center w-12 h-12 rounded-full bg-red-100 text-red-600 mb-4 mx-auto">
              <AlertCircle size={24} />
            </div>
            <h3 className="text-lg font-bold text-gray-800 text-center mb-2">
              Confirm Action
            </h3>
            <p className="text-gray-500 text-center text-sm mb-6">
              {memberToArchive
                ? `Are you sure you want to archive ${memberToArchive.name}? All profile details, photo, household links, assigned shepherd, vacation periods, care notes, and attendance history will remain intact if you restore later.`
                : `Are you sure you want to archive ${selectedIds.size} selected members? All profile details and history will remain intact for future restore.`}
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => {
                  setMemberToArchive(null);
                  setIsBulkArchiveConfirming(false);
                }}
                className="flex-1 py-3 bg-gray-100 text-gray-700 font-bold rounded-xl hover:bg-gray-200 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={
                  memberToArchive ? confirmArchiveSingle : confirmBulkArchive
                }
                className="flex-1 py-3 bg-red-600 text-white font-bold rounded-xl hover:bg-red-700 transition-colors shadow-lg shadow-red-200"
              >
                Archive
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* CONFIRMATION DIALOG - DELETE */}
      {(memberToDelete || isBulkDeleteConfirming) && (
        <ModalPortal
          onClose={() => {
            setMemberToDelete(null);
            setIsBulkDeleteConfirming(false);
          }}
        >
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-100 w-full max-w-sm max-h-[90dvh] overflow-y-auto p-6 animate-in zoom-in-95">
            <div className="flex items-center justify-center w-12 h-12 rounded-full bg-red-100 text-red-600 mb-4 mx-auto">
              <AlertCircle size={24} />
            </div>
            <h3 className="text-lg font-bold text-gray-800 text-center mb-2">
              Confirm Deletion
            </h3>
            <p className="text-gray-500 text-center text-sm mb-6">
              {memberToDelete
                ? `WARNING: This will PERMANENTLY delete ${memberToDelete.name} from the database. This cannot be undone. Are you sure?`
                : `WARNING: This will PERMANENTLY delete ${selectedIds.size} selected members. This cannot be undone. Are you sure?`}
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => {
                  setMemberToDelete(null);
                  setIsBulkDeleteConfirming(false);
                }}
                className="flex-1 py-3 bg-gray-100 text-gray-700 font-bold rounded-xl hover:bg-gray-200 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={
                  memberToDelete ? confirmDeleteSingle : confirmBulkDelete
                }
                className="flex-1 py-3 bg-red-600 text-white font-bold rounded-xl hover:bg-red-700 transition-colors shadow-lg shadow-red-200"
              >
                Delete
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* TRANSFER MODAL */}
      {transferMember && (
        <ModalPortal
          onClose={() => {
            setTransferMember(null);
            setTransferTarget("");
            setTransferBranchTarget("");
            setTransferZoneTarget("");
          }}
        >
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md max-h-[90dvh] overflow-y-auto p-6 animate-in zoom-in-95 border border-slate-100">
            <div className="flex items-center justify-center w-12 h-12 rounded-2xl bg-fuchsia-100 text-fuchsia-600 mb-3 mx-auto">
              <ArrowRightLeft size={24} />
            </div>
            <h3 className="text-lg font-extrabold text-gray-900 text-center mb-4">
              Transfer <span className="text-fuchsia-600">{formatMemberDisplayName(transferMember)}</span> to a different church or branch
            </h3>

            {/* Current Profile Summary */}
            <div className="p-3 bg-slate-50 border border-slate-200/70 rounded-2xl mb-4 flex items-center justify-between text-xs">
              <div>
                <span className="text-slate-400 font-bold block text-[10px] uppercase">Current Church</span>
                <span className="font-extrabold text-slate-800">{transferMember.assignedChurch} Church</span>
              </div>
              <div className="text-right">
                <span className="text-slate-400 font-bold block text-[10px] uppercase">Current Branch</span>
                <span className="font-extrabold text-slate-800">{getBranchDisplayName(transferMember.branchId, data.settings?.organization) || "None (Unassigned)"}</span>
              </div>
            </div>

            <div className="space-y-4 mb-6">
              {/* Target Church Selector */}
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5 flex items-center gap-1.5">
                  <Building2 size={14} className="text-fuchsia-600" />
                  Target Church
                </label>
                <div className="relative">
                  <select
                    className="w-full p-3 border border-gray-200 rounded-xl bg-white focus:ring-2 focus:ring-fuchsia-500 focus:outline-none text-xs font-bold text-gray-800 appearance-none"
                    value={transferTarget}
                    onChange={(e) => setTransferTarget(e.target.value as any)}
                  >
                    {(["I", "K", "LJ", "UJ"] as const).map((c) => (
                      <option key={c} value={c}>
                        {c} {c === transferMember.assignedChurch ? "(Current)" : ""}
                      </option>
                    ))}
                    {transferMember.assignedChurch === "UJ" && (
                      <option value="Teens">Teens (Move Outside CM and Archive)</option>
                    )}
                  </select>
                  <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                    <ChevronDown size={16} className="text-gray-400" />
                  </div>
                </div>
                {(transferTarget as string) === "Teens" && (
                  <p className="mt-2 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                    Moving to Teens Church archives this child's record since they have moved outside Children's Ministry.
                  </p>
                )}
              </div>

              {/* Target Branch Selector */}
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5 flex items-center gap-1.5">
                  <MapPin size={14} className="text-fuchsia-600" />
                  Target Branch
                </label>
                <div className="relative">
                  <select
                    className="w-full p-3 border border-gray-200 rounded-xl bg-white focus:ring-2 focus:ring-fuchsia-500 focus:outline-none text-xs font-bold text-gray-800 appearance-none"
                    value={transferBranchTarget}
                    onChange={(e) => {
                      const newBranchId = e.target.value;
                      let matchedZone = "";
                      if (data.settings.organization?.zones) {
                        const foundZone = data.settings.organization.zones.find((z) =>
                          z.branches?.some((b) => (b.id || b.name) === newBranchId)
                        );
                        if (foundZone) {
                          matchedZone = foundZone.id || foundZone.name;
                        }
                      }
                      setTransferBranchTarget(newBranchId);
                      setTransferZoneTarget(matchedZone);
                    }}
                  >
                    {(data.settings.organization?.zones?.flatMap((z) => z.branches || []) || []).map((b) => {
                      const bVal = b.id || b.name;
                      const isCurrent = bVal === transferMember.branchId;
                      return (
                        <option key={bVal} value={bVal}>
                          {b.name} {isCurrent ? "(Current)" : ""}
                        </option>
                      );
                    })}
                  </select>
                  <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                    <ChevronDown size={16} className="text-gray-400" />
                  </div>
                </div>
                {transferZoneTarget && (
                  <p className="text-[10px] text-fuchsia-600 font-bold mt-1 ml-1">
                    Auto-linked Zone: {transferZoneTarget}
                  </p>
                )}
              </div>
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => {
                  setTransferMember(null);
                  setTransferTarget("");
                  setTransferBranchTarget("");
                  setTransferZoneTarget("");
                }}
                className="flex-1 py-3 bg-gray-100 text-gray-700 font-bold rounded-xl hover:bg-gray-200 transition-colors text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmTransfer}
                disabled={
                  (!transferTarget || transferTarget === transferMember.assignedChurch) &&
                  transferBranchTarget === (transferMember.branchId || "")
                }
                className="flex-1 py-3 bg-fuchsia-600 text-white font-bold rounded-xl hover:bg-fuchsia-700 transition-colors shadow-lg shadow-fuchsia-200 disabled:opacity-50 disabled:pointer-events-none text-xs flex items-center justify-center gap-1.5"
              >
                <ArrowRightLeft size={16} />
                Transfer
              </button>
            </div>
          </div>
        </ModalPortal>
      )}
      {/* TOAST NOTIFICATION */}
      {toastMessage && (
        <div className="fixed top-[max(0.75rem,env(safe-area-inset-top))] inset-x-3 sm:inset-x-auto sm:top-6 sm:right-6 z-[130] pointer-events-none">
          <div className="pointer-events-auto bg-emerald-50 text-emerald-800 border border-emerald-200 p-3 sm:p-4 rounded-2xl shadow-xl flex items-start gap-3 sm:gap-4 w-full sm:max-w-sm animate-in slide-in-from-top-4 fade-in duration-300">
            <div className="p-2 bg-emerald-100 rounded-full shrink-0">
              <CheckCircle size={18} className="text-emerald-600 sm:w-5 sm:h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <h4 className="font-bold text-sm sm:text-base text-emerald-900 break-words">{toastMessage.title}</h4>
              <p className="text-emerald-700 text-xs sm:text-sm break-words leading-snug">{toastMessage.message}</p>
            </div>
            <button onClick={() => setToastMessage(null)} className="p-1 text-emerald-500 hover:text-emerald-700 shrink-0" aria-label="Dismiss notification">
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* BULK GENDER MODAL */}
      {isBulkGenderModalOpen && (
        <ModalPortal onClose={() => setIsBulkGenderModalOpen(false)}>
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-100 w-full max-w-sm max-h-[90dvh] overflow-y-auto p-6 animate-in zoom-in-95">
            <div className="flex items-center justify-center w-12 h-12 rounded-full bg-indigo-100 text-indigo-600 mb-4 mx-auto">
              <User size={24} />
            </div>
            <h3 className="text-xl font-bold text-gray-900 text-center mb-2">
              Update Gender for {selectedIds.size} Members
            </h3>
            <p className="text-gray-500 text-sm text-center mb-6">
              Select the new gender to assign to all selected members.
            </p>

            <form onSubmit={handleBulkGenderSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1.5 ml-1">
                  Gender
                </label>
                <div className="relative">
                  <select
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:bg-white focus:outline-none transition-all font-medium text-gray-800 appearance-none"
                    value={bulkGenderValue}
                    onChange={(e) => setBulkGenderValue(e.target.value as any)}
                  >
                    <option value="">Select Gender...</option>
                    <option value="MALE">Male</option>
                    <option value="FEMALE">Female</option>
                  </select>
                  <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                    <ChevronDown size={16} className="text-gray-400" />
                  </div>
                </div>
              </div>

              <div className="flex gap-3 mt-6 pt-4">
                <button
                  type="button"
                  onClick={() => setIsBulkGenderModalOpen(false)}
                  className="flex-1 py-3 bg-gray-100 text-gray-700 font-bold rounded-xl hover:bg-gray-200 transition-colors"
                  disabled={isBulkGendering}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isBulkGendering || !bulkGenderValue}
                  className="flex-1 py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isBulkGendering ? (
                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                  ) : (
                    "Apply Update"
                  )}
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}

      {/* BULK MODIFY ROLE / STATUS MODAL */}
      {isBulkModifyModalOpen && (
        <ModalPortal onClose={() => setIsBulkModifyModalOpen(false)}>
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-100 w-full max-w-sm max-h-[90dvh] overflow-y-auto p-6 animate-in zoom-in-95">
            <div className="flex items-center justify-center w-12 h-12 rounded-full bg-indigo-100 text-indigo-600 mb-3 mx-auto">
              <Edit2 size={22} />
            </div>
            <h3 className="text-lg font-extrabold text-gray-900 text-center mb-1">
              Modify {selectedIds.size} Selected
            </h3>
            <p className="text-gray-500 text-xs text-center mb-5">
              Update role and/or status for all selected records.
            </p>

            <form onSubmit={handleBulkModifySubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1.5">
                  Role / Category
                </label>
                <select
                  value={bulkModifyRole}
                  onChange={(e) => setBulkModifyRole(e.target.value)}
                  className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold text-gray-800 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                >
                  <option value="">-- Keep Current Role --</option>
                  <option value={MemberType.MEMBER}>Member</option>
                  <option value={MemberType.FNF}>FNF</option>
                  {!isFnfCombined(data.settings) && (
                    <option value={MemberType.VISITOR}>First Timer</option>
                  )}
                  <option value={MemberType.NOT_MEMBER}>Not Member</option>
                  <option value={MemberType.TEACHER}>Shepherd</option>
                  <option value={MemberType.PASTOR}>Pastor</option>
                  <option value={MemberType.REV}>Rev.</option>
                  <option value={MemberType.BISHOP}>Bishop</option>
                  <option value={MemberType.HELPER}>Helper</option>
                  <option value={MemberType.VOLUNTEER}>Volunteer</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1.5">
                  Status
                </label>
                <select
                  value={bulkModifyStatus}
                  onChange={(e) => setBulkModifyStatus(e.target.value)}
                  className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold text-gray-800 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                >
                  <option value="">-- Keep Current Status --</option>
                  <option value={MemberStatus.ACTIVE}>Active</option>
                  <option value={MemberStatus.INCONSISTENT}>Inconsistent</option>
                  <option value={MemberStatus.NOT_ACTIVE}>Not Active</option>
                  <option value={MemberStatus.VACATION}>Vacation</option>
                  <option value={MemberStatus.ARCHIVED}>Archived</option>
                </select>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsBulkModifyModalOpen(false)}
                  className="flex-1 py-2.5 bg-gray-100 text-gray-700 font-bold text-xs rounded-xl hover:bg-gray-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isBulkModifying || (!bulkModifyRole && !bulkModifyStatus)}
                  className="flex-1 py-2.5 bg-indigo-600 text-white font-bold text-xs rounded-xl hover:bg-indigo-700 transition-colors disabled:opacity-50"
                >
                  {isBulkModifying ? "Updating..." : "Apply Changes"}
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}

      {/* BULK ASSIGN MODAL */}
      {isBulkAssignModalOpen && (
        <ModalPortal onClose={() => setIsBulkAssignModalOpen(false)}>
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-100 w-full max-w-sm max-h-[90dvh] overflow-y-auto p-6 animate-in zoom-in-95">
            <div className="flex items-center justify-center w-12 h-12 rounded-full bg-indigo-100 text-indigo-600 mb-4 mx-auto">
              <MapPin size={24} />
            </div>
            <h3 className="text-xl font-bold text-gray-900 text-center mb-2">
              Assign {selectedIds.size} Members
            </h3>
            <p className="text-gray-500 text-sm text-center mb-6">
              Select the zone and branch to assign to the selected members.
            </p>

            <form onSubmit={handleBulkAssignSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1.5 ml-1">
                  Zone
                </label>
                <div className="relative">
                  <select
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:bg-white focus:outline-none transition-all font-medium text-gray-800 appearance-none"
                    value={bulkAssignData.zoneId}
                    onChange={(e) =>
                      setBulkAssignData({
                        ...bulkAssignData,
                        zoneId: e.target.value,
                        branchId: "", // Reset branch when zone changes
                      })
                    }
                  >
                    <option value="">Select Zone...</option>
                    {data.settings.organization?.zones?.map((z) => (
                      <option key={z.id || z.name} value={z.id || z.name}>
                        {z.name}
                      </option>
                    ))}
                  </select>
                  <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                    <ChevronDown size={16} className="text-gray-400" />
                  </div>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1.5 ml-1">
                  Branch
                </label>
                <div className="relative">
                  <select
                    className="w-full p-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:bg-white focus:outline-none transition-all font-medium text-gray-800 appearance-none"
                    value={bulkAssignData.branchId}
                    onChange={(e) => {
                      const newBranchId = e.target.value;
                      let newZoneId = bulkAssignData.zoneId;

                      // Auto-update zone if not selected
                      if (!newZoneId) {
                        const matchedZone = data.settings.organization?.zones?.find(z =>
                          z.branches?.some(b => (b.id || b.name) === newBranchId)
                        );
                        if (matchedZone) {
                          newZoneId = matchedZone.id || matchedZone.name;
                        }
                      }

                      setBulkAssignData({
                        ...bulkAssignData,
                        branchId: newBranchId,
                        zoneId: newZoneId,
                      });
                    }}
                  >
                    <option value="">Select Branch...</option>
                    {(bulkAssignData.zoneId
                      ? data.settings.organization?.zones?.find(
                        (z) => (z.id || z.name) === bulkAssignData.zoneId
                      )?.branches || []
                      : data.settings.organization?.zones?.flatMap((z) => z.branches || []) || []
                    ).map((b) => (
                      <option key={b.id || b.name} value={b.id || b.name}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                    <ChevronDown size={16} className="text-gray-400" />
                  </div>
                </div>
              </div>

              <div className="flex gap-3 mt-6 pt-4">
                <button
                  type="button"
                  onClick={() => setIsBulkAssignModalOpen(false)}
                  className="flex-1 py-3 bg-gray-100 text-gray-700 font-bold rounded-xl hover:bg-gray-200 transition-colors"
                  disabled={isBulkAssigning}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!bulkAssignData.branchId || isBulkAssigning}
                  className="flex-[2] py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 transition-colors shadow-lg shadow-indigo-200 disabled:opacity-50 disabled:pointer-events-none flex items-center justify-center gap-2"
                >
                  {isBulkAssigning ? (
                    <>
                      <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
                      Processing...
                    </>
                  ) : (
                    "Assign Members"
                  )}
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}

      {/* BULK ADD MODAL */}
      {isBulkAddModalOpen && (
        <ModalPortal onClose={() => setIsBulkAddModalOpen(false)}>
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-100 w-full max-w-lg p-6 animate-in zoom-in-95 flex flex-col max-h-[90dvh]">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="flex items-center justify-center w-10 h-10 rounded-full bg-indigo-100 text-indigo-600">
                  <Users size={20} />
                </div>
                <h3 className="text-xl font-bold text-gray-800">
                  Bulk Add Members
                </h3>
              </div>
              <button
                onClick={() => setIsBulkAddModalOpen(false)}
                className="text-gray-400 hover:text-gray-900 p-2 rounded-full hover:bg-gray-100 transition-colors"
                disabled={isBulkAdding}
              >
                <X size={20} />
              </button>
            </div>

            <p className="text-gray-500 text-sm mb-4">
              Paste a list of member names to add them in bulk. You can separate
              names by new lines or commas. They will be added as ACTIVE members
              to {activeChurch === "CM" ? "UJ" : activeChurch}.
            </p>

            <form
              onSubmit={handleBulkSubmit}
              className="flex-1 flex flex-col overflow-hidden min-h-0"
            >
              <textarea
                value={bulkNames}
                onChange={(e) => setBulkNames(e.target.value)}
                placeholder="John Doe&#10;Jane Smith&#10;Michael Johnson"
                className="w-full flex-1 p-4 border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:outline-none resize-none font-medium min-h-[200px]"
                disabled={isBulkAdding}
              />

              <div className="flex gap-3 mt-6">
                <button
                  type="button"
                  onClick={() => setIsBulkAddModalOpen(false)}
                  className="flex-1 py-3 bg-gray-100 text-gray-700 font-bold rounded-xl hover:bg-gray-200 transition-colors"
                  disabled={isBulkAdding}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!bulkNames.trim() || isBulkAdding}
                  className="flex-[2] py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 transition-colors shadow-lg shadow-indigo-200 disabled:opacity-50 disabled:pointer-events-none flex items-center justify-center gap-2"
                >
                  {isBulkAdding ? (
                    <>
                      <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
                      Processing...
                    </>
                  ) : (
                    <>
                      <Save size={18} /> Add Members
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};

export default React.memo(MembersList);
