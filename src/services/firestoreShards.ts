import { db } from "./firebase";
import {
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  writeBatch,
  onSnapshot,
  Unsubscribe,
} from "firebase/firestore";
import {
  AppData,
  AttendanceRecord,
  Member,
  Notification,
  OutreachSession,
  PrayerSlot,
  Transaction,
} from "../types";

export const SHARD_COLLECTION = "appShards";
export const SHARD_MANIFEST_DOC = "manifest";
export const SHARD_SETTINGS_DOC = "settings";
export const SHARD_OUTREACH_DOC = "outreach";
export const SHARD_NOTIFICATIONS_DOC = "notifications";
export const MEMBERS_PER_SHARD = 200;
export const FIRESTORE_DOC_LIMIT_BYTES = 1048576; // 1 MiB Firestore hard limit

export interface ShardManifest {
  schemaVersion: number;
  memberBuckets: string[];
  attendanceYears: string[];
  financeYears: string[];
  shardVersions: Record<string, number>;
  updatedAt: number;
}

export type CloudStorageMode = "SHARDED_V2" | "LEGACY_SINGLE_DOC" | "LEGACY_FALLBACK";

export interface ShardDiagnosticItem {
  id: string;
  label: string;
  category: "MANIFEST" | "SETTINGS" | "MEMBERS" | "ATTENDANCE" | "OUTREACH" | "FINANCES" | "NOTIFICATIONS";
  itemCount: number;
  bytes: number;
  percentOfLimit: number;
}

export interface StorageArchitectureHealth {
  mode: CloudStorageMode;
  fallbackReason?: string;
  totalEstimatedBytes: number;
  legacySingleDocPercent: number;
  largestShardBytes: number;
  largestShardPercent: number;
  shardCount: number;
  shards: ShardDiagnosticItem[];
  lastMigratedAt?: number;
}

let currentStorageMode: CloudStorageMode = "LEGACY_SINGLE_DOC";
let currentFallbackReason: string | undefined = undefined;
let lastManifest: ShardManifest | null = null;
let lastMigratedTimestamp: number | undefined = undefined;
const localShardVersions = new Map<string, number>();

export const getCloudStorageMode = (): CloudStorageMode => currentStorageMode;

export const getCloudFallbackReason = (): string | undefined => currentFallbackReason;

const getShardRef = (shardId: string) => doc(db, SHARD_COLLECTION, shardId);

const isPermissionDeniedError = (error: unknown): boolean => {
  const code = (error as any)?.code || "";
  const msg = String((error as any)?.message || "").toLowerCase();
  return (
    code === "permission-denied" ||
    msg.includes("permission-denied") ||
    msg.includes("missing or insufficient permissions")
  );
};

export const estimateJsonBytes = (value: unknown): number => {
  try {
    const str = JSON.stringify(value ?? {});
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(str).length;
    }
    return str.length * 2;
  } catch {
    return 0;
  }
};

const extractYearKey = (dateStr?: string): string => {
  if (dateStr && /^\d{4}/.test(dateStr.trim())) {
    return dateStr.trim().slice(0, 4);
  }
  return "general";
};

const sanitizeForFirestore = <T>(val: T): T => {
  try {
    return JSON.parse(JSON.stringify(val));
  } catch {
    return val;
  }
};

/**
 * Splits a full members list into bounded shard buckets (max MEMBERS_PER_SHARD each).
 */
export const partitionMembersIntoBuckets = (
  members: Member[],
): Array<{ id: string; bucketIndex: number; members: Member[] }> => {
  const list = Array.isArray(members) ? members : [];
  if (list.length === 0) {
    return [{ id: "members_0", bucketIndex: 0, members: [] }];
  }
  const buckets: Array<{ id: string; bucketIndex: number; members: Member[] }> = [];
  for (let i = 0; i < list.length; i += MEMBERS_PER_SHARD) {
    const idx = Math.floor(i / MEMBERS_PER_SHARD);
    buckets.push({
      id: `members_${idx}`,
      bucketIndex: idx,
      members: list.slice(i, i + MEMBERS_PER_SHARD),
    });
  }
  return buckets;
};

/**
 * Partitions attendance records by calendar year (e.g. attendance_2025, attendance_2026).
 */
export const partitionAttendanceByYear = (
  attendance: AttendanceRecord[],
): Array<{ id: string; year: string; attendance: AttendanceRecord[] }> => {
  const byYear = new Map<string, AttendanceRecord[]>();
  (attendance || []).forEach((rec) => {
    const yr = extractYearKey(rec.date);
    if (!byYear.has(yr)) byYear.set(yr, []);
    byYear.get(yr)!.push(rec);
  });
  if (byYear.size === 0) {
    const currentYear = String(new Date().getFullYear());
    byYear.set(currentYear, []);
  }
  return Array.from(byYear.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([year, list]) => ({
      id: `attendance_${year}`,
      year,
      attendance: list,
    }));
};

/**
 * Partitions financial transactions by calendar year (e.g. finances_2026).
 */
export const partitionFinancesByYear = (
  transactions: Transaction[],
): Array<{ id: string; year: string; transactions: Transaction[] }> => {
  const byYear = new Map<string, Transaction[]>();
  (transactions || []).forEach((tx) => {
    const yr = extractYearKey(tx.date);
    if (!byYear.has(yr)) byYear.set(yr, []);
    byYear.get(yr)!.push(tx);
  });
  if (byYear.size === 0) {
    const currentYear = String(new Date().getFullYear());
    byYear.set(currentYear, []);
  }
  return Array.from(byYear.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([year, list]) => ({
      id: `finances_${year}`,
      year,
      transactions: list,
    }));
};

/**
 * Computes live storage health and per-shard size metrics for Settings -> Cloud Sync.
 */
export const computeStorageArchitectureHealth = (
  data: AppData,
): StorageArchitectureHealth => {
  const shards: ShardDiagnosticItem[] = [];

  const settingsPayload = {
    settings: data.settings || {},
    targets: data.targets || {},
  };
  const settingsBytes = estimateJsonBytes(settingsPayload);
  shards.push({
    id: SHARD_SETTINGS_DOC,
    label: "Settings and Targets",
    category: "SETTINGS",
    itemCount: Object.keys(data.settings || {}).length,
    bytes: settingsBytes,
    percentOfLimit: Math.round((settingsBytes / FIRESTORE_DOC_LIMIT_BYTES) * 1000) / 10,
  });

  const memberBuckets = partitionMembersIntoBuckets(data.members || []);
  memberBuckets.forEach((b) => {
    const bytes = estimateJsonBytes({ members: b.members, bucketIndex: b.bucketIndex });
    shards.push({
      id: b.id,
      label: `Members Bucket #${b.bucketIndex + 1}`,
      category: "MEMBERS",
      itemCount: b.members.length,
      bytes,
      percentOfLimit: Math.round((bytes / FIRESTORE_DOC_LIMIT_BYTES) * 1000) / 10,
    });
  });

  const attShards = partitionAttendanceByYear(data.attendance || []);
  attShards.forEach((a) => {
    const bytes = estimateJsonBytes({ year: a.year, attendance: a.attendance });
    shards.push({
      id: a.id,
      label: `Attendance (${a.year})`,
      category: "ATTENDANCE",
      itemCount: a.attendance.length,
      bytes,
      percentOfLimit: Math.round((bytes / FIRESTORE_DOC_LIMIT_BYTES) * 1000) / 10,
    });
  });

  const outreachPayload = {
    outreachSessions: data.outreachSessions || [],
    prayerSchedule: data.prayerSchedule || [],
  };
  const outreachBytes = estimateJsonBytes(outreachPayload);
  shards.push({
    id: SHARD_OUTREACH_DOC,
    label: "Outreach and Prayer Logs",
    category: "OUTREACH",
    itemCount: (data.outreachSessions || []).length + (data.prayerSchedule || []).length,
    bytes: outreachBytes,
    percentOfLimit: Math.round((outreachBytes / FIRESTORE_DOC_LIMIT_BYTES) * 1000) / 10,
  });

  const financeShards = partitionFinancesByYear(data.transactions || []);
  financeShards.forEach((f) => {
    const bytes = estimateJsonBytes({ year: f.year, transactions: f.transactions });
    shards.push({
      id: f.id,
      label: `Finances (${f.year})`,
      category: "FINANCES",
      itemCount: f.transactions.length,
      bytes,
      percentOfLimit: Math.round((bytes / FIRESTORE_DOC_LIMIT_BYTES) * 1000) / 10,
    });
  });

  const notifList = (data.notifications || []).slice(0, 150);
  const notifBytes = estimateJsonBytes({ notifications: notifList });
  shards.push({
    id: SHARD_NOTIFICATIONS_DOC,
    label: "Notifications Feed",
    category: "NOTIFICATIONS",
    itemCount: notifList.length,
    bytes: notifBytes,
    percentOfLimit: Math.round((notifBytes / FIRESTORE_DOC_LIMIT_BYTES) * 1000) / 10,
  });

  const totalEstimatedBytes = shards.reduce((sum, s) => sum + s.bytes, 0);
  const largestShardBytes = shards.reduce((max, s) => Math.max(max, s.bytes), 0);

  return {
    mode: currentStorageMode,
    fallbackReason: currentFallbackReason,
    totalEstimatedBytes,
    legacySingleDocPercent:
      Math.round((totalEstimatedBytes / FIRESTORE_DOC_LIMIT_BYTES) * 1000) / 10,
    largestShardBytes,
    largestShardPercent:
      Math.round((largestShardBytes / FIRESTORE_DOC_LIMIT_BYTES) * 1000) / 10,
    shardCount: shards.length + 1, // +1 for manifest
    shards,
    lastMigratedAt: lastMigratedTimestamp,
  };
};

export type PartitionedLoadResult =
  | { status: "LOADED"; data: Partial<AppData> }
  | { status: "NOT_MIGRATED" }
  | { status: "PERMISSION_DENIED" }
  | { status: "ERROR"; error: unknown };

/**
 * Loads all partitioned shards if `appShards/manifest` exists.
 * Distinguishes cleanly between not-yet-migrated, permission-denied, and transient network errors
 * so a transient network glitch NEVER silently falls back to stale `appData/main`.
 */
export const loadPartitionedCloudData = async (): Promise<PartitionedLoadResult> => {
  try {
    const manifestSnap = await getDoc(getShardRef(SHARD_MANIFEST_DOC));
    if (!manifestSnap.exists()) {
      currentStorageMode = "LEGACY_SINGLE_DOC";
      return { status: "NOT_MIGRATED" };
    }

    const manifest = manifestSnap.data() as ShardManifest;
    if (!manifest || (manifest.schemaVersion || 0) < 2) {
      currentStorageMode = "LEGACY_SINGLE_DOC";
      return { status: "NOT_MIGRATED" };
    }

    lastManifest = manifest;
    currentStorageMode = "SHARDED_V2";
    currentFallbackReason = undefined;

    const memberIds = Array.isArray(manifest.memberBuckets) ? manifest.memberBuckets : ["members_0"];
    const attYears = Array.isArray(manifest.attendanceYears) ? manifest.attendanceYears : [];
    const finYears = Array.isArray(manifest.financeYears) ? manifest.financeYears : [];

    const docIdsToFetch: string[] = [
      SHARD_SETTINGS_DOC,
      SHARD_OUTREACH_DOC,
      SHARD_NOTIFICATIONS_DOC,
      ...memberIds,
      ...attYears.map((y) => `attendance_${y}`),
      ...finYears.map((y) => `finances_${y}`),
    ];

    const snaps = await Promise.all(docIdsToFetch.map((id) => getDoc(getShardRef(id))));
    const snapMap = new Map<string, any>();
    snaps.forEach((snap, idx) => {
      const id = docIdsToFetch[idx];
      if (snap.exists()) {
        snapMap.set(id, snap.data());
      }
      if (manifest.shardVersions && manifest.shardVersions[id]) {
        localShardVersions.set(id, manifest.shardVersions[id]);
      }
    });

    const settingsDoc = snapMap.get(SHARD_SETTINGS_DOC) || {};
    const outreachDoc = snapMap.get(SHARD_OUTREACH_DOC) || {};
    const notifDoc = snapMap.get(SHARD_NOTIFICATIONS_DOC) || {};

    const members: Member[] = [];
    memberIds.forEach((id) => {
      const d = snapMap.get(id);
      if (d && Array.isArray(d.members)) {
        members.push(...d.members);
      }
    });

    const attendance: AttendanceRecord[] = [];
    attYears.forEach((y) => {
      const d = snapMap.get(`attendance_${y}`);
      if (d && Array.isArray(d.attendance)) {
        attendance.push(...d.attendance);
      }
    });

    const transactions: Transaction[] = [];
    finYears.forEach((y) => {
      const d = snapMap.get(`finances_${y}`);
      if (d && Array.isArray(d.transactions)) {
        transactions.push(...d.transactions);
      }
    });

    return {
      status: "LOADED",
      data: {
        settings: settingsDoc.settings || {},
        targets: settingsDoc.targets || {},
        members,
        attendance,
        outreachSessions: Array.isArray(outreachDoc.outreachSessions)
          ? outreachDoc.outreachSessions
          : [],
        prayerSchedule: Array.isArray(outreachDoc.prayerSchedule)
          ? outreachDoc.prayerSchedule
          : [],
        transactions,
        notifications: Array.isArray(notifDoc.notifications) ? notifDoc.notifications : [],
        lastUpdated: manifest.updatedAt,
      },
    };
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      currentStorageMode = "LEGACY_FALLBACK";
      currentFallbackReason =
        "Deploy updated firestore.rules (firebase deploy --only firestore:rules) to activate Partitioned Shards.";
      return { status: "PERMISSION_DENIED" };
    }
    return { status: "ERROR", error };
  }
};

/**
 * Full migration / rebalance of an AppData snapshot into partitioned `appShards/*` documents.
 * Never deletes `appData/main`, keeping it safely preserved as a legacy backup.
 */
export const migrateFullDataToShards = async (
  fullData: AppData,
): Promise<{ ok: boolean; shardCount: number; permissionDenied?: boolean; error?: string }> => {
  try {
    const now = Math.max(Date.now(), (lastManifest?.updatedAt || 0) + 1);
    const memberBuckets = partitionMembersIntoBuckets(fullData.members || []);
    const attShards = partitionAttendanceByYear(fullData.attendance || []);
    const finShards = partitionFinancesByYear(fullData.transactions || []);

    const shardVersions: Record<string, number> = {};
    const ops: Array<{ id: string; payload: Record<string, any> }> = [];

    ops.push({
      id: SHARD_SETTINGS_DOC,
      payload: sanitizeForFirestore({
        settings: fullData.settings || {},
        targets: fullData.targets || {},
        updatedAt: now,
      }),
    });

    memberBuckets.forEach((b) => {
      ops.push({
        id: b.id,
        payload: sanitizeForFirestore({
          members: b.members,
          bucketIndex: b.bucketIndex,
          updatedAt: now,
        }),
      });
    });

    attShards.forEach((a) => {
      ops.push({
        id: a.id,
        payload: sanitizeForFirestore({
          year: a.year,
          attendance: a.attendance,
          updatedAt: now,
        }),
      });
    });

    ops.push({
      id: SHARD_OUTREACH_DOC,
      payload: sanitizeForFirestore({
        outreachSessions: fullData.outreachSessions || [],
        prayerSchedule: fullData.prayerSchedule || [],
        updatedAt: now,
      }),
    });

    finShards.forEach((f) => {
      ops.push({
        id: f.id,
        payload: sanitizeForFirestore({
          year: f.year,
          transactions: f.transactions,
          updatedAt: now,
        }),
      });
    });

    ops.push({
      id: SHARD_NOTIFICATIONS_DOC,
      payload: sanitizeForFirestore({
        notifications: (fullData.notifications || []).slice(0, 150),
        updatedAt: now,
      }),
    });

    ops.forEach((op) => {
      shardVersions[op.id] = now;
    });

    const manifest: ShardManifest = {
      schemaVersion: 2,
      memberBuckets: memberBuckets.map((b) => b.id),
      attendanceYears: attShards.map((a) => a.year),
      financeYears: finShards.map((f) => f.year),
      shardVersions,
      updatedAt: now,
    };

    // Commit in chunks of <= 400 writes per Firestore writeBatch
    const allWrites = [...ops, { id: SHARD_MANIFEST_DOC, payload: manifest }];
    for (let i = 0; i < allWrites.length; i += 400) {
      const batch = writeBatch(db);
      allWrites.slice(i, i + 400).forEach((item) => {
        batch.set(getShardRef(item.id), item.payload);
      });
      await batch.commit();
    }

    // Clean up obsolete trailing member buckets if member count shrank
    if (lastManifest && Array.isArray(lastManifest.memberBuckets)) {
      const nextSet = new Set(manifest.memberBuckets);
      const stale = lastManifest.memberBuckets.filter((id) => !nextSet.has(id));
      await Promise.all(stale.map((id) => deleteDoc(getShardRef(id)).catch(() => {})));
    }

    lastManifest = manifest;
    Object.entries(shardVersions).forEach(([k, v]) => localShardVersions.set(k, v));
    currentStorageMode = "SHARDED_V2";
    currentFallbackReason = undefined;
    lastMigratedTimestamp = now;

    return { ok: true, shardCount: allWrites.length };
  } catch (error: any) {
    const denied = isPermissionDeniedError(error);
    if (denied) {
      currentStorageMode = "LEGACY_FALLBACK";
      currentFallbackReason =
        "Deploy updated firestore.rules (firebase deploy --only firestore:rules) to activate Partitioned Shards.";
    }
    return {
      ok: false,
      shardCount: 0,
      permissionDenied: denied,
      error: error?.message || "Failed to write partitioned shards.",
    };
  }
};

/**
 * Writes ONLY the dirty shards corresponding to keys in `partialUpdates`,
 * dramatically reducing Firestore write size and avoiding the 1 MB doc cap.
 * Returns true if written to shards, false if caller should fall back to `appData/main`.
 */
export const writeDirtyShards = async (
  partialUpdates: Partial<AppData>,
  fullData: AppData,
): Promise<boolean> => {
  if (currentStorageMode === "LEGACY_FALLBACK") {
    return false;
  }

  // If shards have not been initialized yet, perform full initial migration on first write
  if (currentStorageMode !== "SHARDED_V2" || !lastManifest) {
    const res = await migrateFullDataToShards(fullData);
    if (res.ok) return true;
    if (res.permissionDenied) return false;
    throw new Error(res.error || "Transient shard migration failure");
  }

  try {
    const now = Math.max(Date.now(), (lastManifest?.updatedAt || 0) + 1);
    const ops: Array<{ id: string; payload: Record<string, any> }> = [];
    const prevMemberBuckets = [...(lastManifest.memberBuckets || ["members_0"])];
    const nextManifest: ShardManifest = {
      schemaVersion: 2,
      memberBuckets: [...prevMemberBuckets],
      attendanceYears: [...(lastManifest.attendanceYears || [])],
      financeYears: [...(lastManifest.financeYears || [])],
      shardVersions: { ...(lastManifest.shardVersions || {}) },
      updatedAt: now,
    };

    if ("settings" in partialUpdates || "targets" in partialUpdates) {
      ops.push({
        id: SHARD_SETTINGS_DOC,
        payload: sanitizeForFirestore({
          settings: fullData.settings || {},
          targets: fullData.targets || {},
          updatedAt: now,
        }),
      });
    }

    if ("members" in partialUpdates) {
      const buckets = partitionMembersIntoBuckets(fullData.members || []);
      nextManifest.memberBuckets = buckets.map((b) => b.id);
      buckets.forEach((b) => {
        ops.push({
          id: b.id,
          payload: sanitizeForFirestore({
            members: b.members,
            bucketIndex: b.bucketIndex,
            updatedAt: now,
          }),
        });
      });
    }

    if ("attendance" in partialUpdates) {
      const attShards = partitionAttendanceByYear(fullData.attendance || []);
      nextManifest.attendanceYears = attShards.map((a) => a.year);
      attShards.forEach((a) => {
        ops.push({
          id: a.id,
          payload: sanitizeForFirestore({
            year: a.year,
            attendance: a.attendance,
            updatedAt: now,
          }),
        });
      });
    }

    if ("outreachSessions" in partialUpdates || "prayerSchedule" in partialUpdates) {
      ops.push({
        id: SHARD_OUTREACH_DOC,
        payload: sanitizeForFirestore({
          outreachSessions: fullData.outreachSessions || [],
          prayerSchedule: fullData.prayerSchedule || [],
          updatedAt: now,
        }),
      });
    }

    if ("transactions" in partialUpdates) {
      const finShards = partitionFinancesByYear(fullData.transactions || []);
      nextManifest.financeYears = finShards.map((f) => f.year);
      finShards.forEach((f) => {
        ops.push({
          id: f.id,
          payload: sanitizeForFirestore({
            year: f.year,
            transactions: f.transactions,
            updatedAt: now,
          }),
        });
      });
    }

    if ("notifications" in partialUpdates) {
      ops.push({
        id: SHARD_NOTIFICATIONS_DOC,
        payload: sanitizeForFirestore({
          notifications: (fullData.notifications || []).slice(0, 150),
          updatedAt: now,
        }),
      });
    }

    if (ops.length === 0) return true;

    ops.forEach((op) => {
      nextManifest.shardVersions[op.id] = now;
    });

    const batch = writeBatch(db);
    ops.forEach((op) => {
      batch.set(getShardRef(op.id), op.payload);
    });
    batch.set(getShardRef(SHARD_MANIFEST_DOC), nextManifest);
    await batch.commit();

    // Update local shard version watermarks ONLY AFTER Firestore confirms commit
    ops.forEach((op) => {
      localShardVersions.set(op.id, now);
    });
    lastManifest = nextManifest;

    // Clean up obsolete trailing member buckets if member list shrank
    if ("members" in partialUpdates) {
      const nextBucketSet = new Set(nextManifest.memberBuckets);
      const staleBuckets = prevMemberBuckets.filter((id) => !nextBucketSet.has(id));
      if (staleBuckets.length > 0) {
        Promise.all(staleBuckets.map((id) => deleteDoc(getShardRef(id)).catch(() => {}))).catch(() => {});
      }
    }

    // Best-effort consistency mirror to legacy `appData/main` while total payload < 850 KB
    // so older cached devices or tabs never see stale data. Automatically skips once > 850 KB.
    try {
      if (estimateJsonBytes(fullData) < 850_000) {
        const legacyPatch = sanitizeForFirestore({
          ...partialUpdates,
          lastUpdated: now,
        });
        setDoc(doc(db, "appData", "main"), legacyPatch, { merge: true }).catch(() => {});
      }
    } catch {
      // Non-critical mirror; appShards/* is authoritative
    }

    return true;
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      currentStorageMode = "LEGACY_FALLBACK";
      currentFallbackReason =
        "Deploy updated firestore.rules (firebase deploy --only firestore:rules) to activate Partitioned Shards.";
      return false;
    }
    throw error;
  }
};

/**
 * Listens to `appShards/manifest` for cross-device updates and fetches ONLY
 * the specific shard documents whose version timestamp changed.
 */
export const subscribeToShardManifest = (
  getCurrentData: () => AppData | null,
  onDeltaMerged: (partialUpdate: Partial<AppData>) => void,
): Unsubscribe => {
  return onSnapshot(
    getShardRef(SHARD_MANIFEST_DOC),
    async (snap) => {
      if (!snap.exists()) return;
      const manifest = snap.data() as ShardManifest;
      if (!manifest || (manifest.schemaVersion || 0) < 2) return;

      currentStorageMode = "SHARDED_V2";
      currentFallbackReason = undefined;

      const changedIds: string[] = [];
      const remoteVersions = manifest.shardVersions || {};
      Object.entries(remoteVersions).forEach(([docId, ver]) => {
        const localVer = localShardVersions.get(docId) || 0;
        if (ver > localVer) {
          changedIds.push(docId);
        }
      });

      lastManifest = manifest;
      if (changedIds.length === 0) return;

      try {
        const current = getCurrentData();
        const delta: Partial<AppData> = {};

        const hasMemberChanges = changedIds.some((id) => id.startsWith("members_"));
        const hasAttChanges = changedIds.some((id) => id.startsWith("attendance_"));
        const hasFinChanges = changedIds.some((id) => id.startsWith("finances_"));

        const docsToRead = new Set<string>(changedIds);
        if (hasMemberChanges) {
          (manifest.memberBuckets || []).forEach((id) => docsToRead.add(id));
        }
        if (hasAttChanges) {
          (manifest.attendanceYears || []).forEach((y) => docsToRead.add(`attendance_${y}`));
        }
        if (hasFinChanges) {
          (manifest.financeYears || []).forEach((y) => docsToRead.add(`finances_${y}`));
        }

        const idList = Array.from(docsToRead);
        const snaps = await Promise.all(idList.map((id) => getDoc(getShardRef(id))));
        const fetched = new Map<string, any>();
        snaps.forEach((s, i) => {
          const id = idList[i];
          if (s.exists()) fetched.set(id, s.data());
          if (remoteVersions[id]) localShardVersions.set(id, remoteVersions[id]);
        });

        if (changedIds.includes(SHARD_SETTINGS_DOC)) {
          const sDoc = fetched.get(SHARD_SETTINGS_DOC);
          if (sDoc) {
            delta.settings = sDoc.settings || current?.settings;
            delta.targets = sDoc.targets || current?.targets;
          }
        }
        if (hasMemberChanges) {
          const members: Member[] = [];
          (manifest.memberBuckets || []).forEach((id) => {
            const d = fetched.get(id);
            if (d && Array.isArray(d.members)) members.push(...d.members);
          });
          delta.members = members;
        }
        if (hasAttChanges) {
          const attendance: AttendanceRecord[] = [];
          (manifest.attendanceYears || []).forEach((y) => {
            const d = fetched.get(`attendance_${y}`);
            if (d && Array.isArray(d.attendance)) attendance.push(...d.attendance);
          });
          delta.attendance = attendance;
        }
        if (changedIds.includes(SHARD_OUTREACH_DOC)) {
          const oDoc = fetched.get(SHARD_OUTREACH_DOC);
          if (oDoc) {
            delta.outreachSessions = Array.isArray(oDoc.outreachSessions) ? oDoc.outreachSessions : [];
            delta.prayerSchedule = Array.isArray(oDoc.prayerSchedule) ? oDoc.prayerSchedule : [];
          }
        }
        if (hasFinChanges) {
          const transactions: Transaction[] = [];
          (manifest.financeYears || []).forEach((y) => {
            const d = fetched.get(`finances_${y}`);
            if (d && Array.isArray(d.transactions)) transactions.push(...d.transactions);
          });
          delta.transactions = transactions;
        }
        if (changedIds.includes(SHARD_NOTIFICATIONS_DOC)) {
          const nDoc = fetched.get(SHARD_NOTIFICATIONS_DOC);
          if (nDoc && Array.isArray(nDoc.notifications)) {
            delta.notifications = nDoc.notifications;
          }
        }

        if (Object.keys(delta).length > 0) {
          onDeltaMerged(delta);
        }
      } catch (err) {
        console.warn("[Shards] Failed to merge remote shard delta:", err);
      }
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        currentStorageMode = "LEGACY_FALLBACK";
        currentFallbackReason =
          "Deploy updated firestore.rules (firebase deploy --only firestore:rules) to activate Partitioned Shards.";
      }
    },
  );
};
