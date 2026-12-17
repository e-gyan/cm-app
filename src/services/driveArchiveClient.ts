import { Member, MemberType } from "../types";
import { isDemoMode } from "./demoData";
import { getMemberStoredPhotoForDrive } from "./firebase";

export interface DriveArchiveStatusResponse {
  configured: boolean;
  hasRootFolderId: boolean;
  rootFolderPath: string;
}

export interface DriveArchiveResult {
  ok: boolean;
  status?: "uploaded" | "skipped_existing";
  fileId?: string;
  folderLabel?: string;
  error?: string;
}

/**
 * Classifies a person as SHEPHERD vs CHILD for Drive folder routing:
 * - Shepherds -> Drive\church-related\Church Attendance App Pictures\Shepherds\
 * - Children  -> Drive\church-related\Church Attendance App Pictures\Children\{I|K|LJ|UJ}\
 */
export const isShepherdForDrive = (member: {
  type?: string;
  role?: string;
}): boolean => {
  const shepherdTypes = ["Teacher", "Pastor", "Rev.", "Bishop", "Helper", "Volunteer"];
  if (member.type && (shepherdTypes.includes(member.type) || member.type === MemberType.TEACHER)) {
    return true;
  }
  if (member.role && member.role !== "NONE") {
    return true;
  }
  return false;
};

/**
 * Redraws an image onto an offscreen canvas to strip ALL EXIF metadata
 * (GPS coordinates, camera serial numbers, device info) before DB or Drive archival,
 * while preserving crisp original image dimensions up to maxDimension.
 */
export const stripExifAndNormalizePhoto = async (
  source: HTMLImageElement | string,
  maxDimension = 1600,
  quality = 0.88,
): Promise<string> => {
  const img: HTMLImageElement =
    typeof source === "string"
      ? await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.crossOrigin = "anonymous";
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error("Could not load image for EXIF stripping"));
          el.src = source;
        })
      : source;

  const naturalW = img.naturalWidth || img.width || 720;
  const naturalH = img.naturalHeight || img.height || 720;
  const scale = Math.min(1, maxDimension / Math.max(naturalW, naturalH));
  const targetW = Math.max(1, Math.round(naturalW * scale));
  const targetH = Math.max(1, Math.round(naturalH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas context unavailable");
  }

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  return canvas.toDataURL("image/jpeg", quality);
};

export const getDriveArchiveStatus = async (): Promise<DriveArchiveStatusResponse | null> => {
  if (isDemoMode()) return null;
  try {
    const res = await fetch("/api/drive/status", {
      method: "GET",
      credentials: "same-origin",
    });
    if (!res.ok) return null;
    return (await res.json()) as DriveArchiveStatusResponse;
  } catch {
    return null;
  }
};

export const archiveMemberPhotoToDrive = async (params: {
  memberId: string;
  memberName: string;
  type?: string;
  role?: string;
  assignedChurch?: string;
  imageDataUrl: string;
  pseudonymizeFilename?: boolean;
  preserveExistingOnly?: boolean;
}): Promise<DriveArchiveResult> => {
  if (isDemoMode()) {
    return { ok: false, error: "Disabled in Demo Mode." };
  }

  try {
    const cleanDataUrl = params.imageDataUrl.startsWith("data:image/")
      ? params.imageDataUrl
      : await stripExifAndNormalizePhoto(params.imageDataUrl);

    const personCategory = isShepherdForDrive({
      type: params.type,
      role: params.role,
    })
      ? "SHEPHERD"
      : "CHILD";

    const res = await fetch("/api/drive/archive-photo", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        memberId: params.memberId,
        memberName: params.memberName,
        personCategory,
        church: personCategory === "CHILD" ? params.assignedChurch || "Unassigned" : undefined,
        imageDataUrl: cleanDataUrl,
        pseudonymizeFilename: Boolean(params.pseudonymizeFilename),
        preserveExistingOnly: params.preserveExistingOnly !== false,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: data?.error || `HTTP ${res.status}` };
    }

    return {
      ok: true,
      status: data.status,
      fileId: data.fileId,
      folderLabel: data.folderLabel,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || "Network error" };
  }
};

export interface DriveBatchSyncSummary {
  totalWithPhotos: number;
  uploaded: number;
  skippedExisting: number;
  failed: number;
  syncedRecords: Array<{ memberId: string; fileId: string; syncedAt: string }>;
}

/**
 * Syncs all existing DB photos to Google Drive non-destructively:
 * - Strictly preserves all existing Drive images (preserveExistingOnly: true)
 * - Only writes images currently available in the DB
 * - Strips EXIF/GPS metadata prior to upload
 */
export const syncExistingDbPhotosToDrive = async (
  members: Member[],
  options: { pseudonymizeFilename?: boolean },
  onProgress?: (current: number, total: number, label: string) => void,
): Promise<DriveBatchSyncSummary> => {
  const candidates = members.filter(
    (m) => Boolean(m.originalPhotoUrl || m.photoUrl),
  );

  const summary: DriveBatchSyncSummary = {
    totalWithPhotos: candidates.length,
    uploaded: 0,
    skippedExisting: 0,
    failed: 0,
    syncedRecords: [],
  };

  for (let i = 0; i < candidates.length; i++) {
    const m = candidates[i];
    onProgress?.(i + 1, candidates.length, m.name);

    try {
      const rawSource = await getMemberStoredPhotoForDrive(
        m.id,
        m.originalPhotoUrl,
        m.photoUrl,
      );
      if (!rawSource) {
        summary.failed++;
        continue;
      }

      const strippedDataUrl = await stripExifAndNormalizePhoto(rawSource, 1600, 0.88);
      const res = await archiveMemberPhotoToDrive({
        memberId: m.id,
        memberName: m.name,
        type: m.type,
        role: m.role,
        assignedChurch: m.assignedChurch,
        imageDataUrl: strippedDataUrl,
        pseudonymizeFilename: options.pseudonymizeFilename,
        preserveExistingOnly: true,
      });

      if (res.ok) {
        if (res.status === "skipped_existing") {
          summary.skippedExisting++;
        } else {
          summary.uploaded++;
        }
        if (res.fileId) {
          summary.syncedRecords.push({
            memberId: m.id,
            fileId: res.fileId,
            syncedAt: new Date().toISOString(),
          });
        }
      } else {
        summary.failed++;
      }
    } catch {
      summary.failed++;
    }
  }

  return summary;
};
