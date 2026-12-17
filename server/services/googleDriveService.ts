import crypto from "crypto";

/**
 * Secure Server-Side Google Drive Photo Archive Service
 *
 * Folder layout inside root ("Drive\church-related\Church Attendance App Pictures\"):
 *   - Shepherds/
 *   - Children/I/
 *   - Children/K/
 *   - Children/LJ/
 *   - Children/UJ/
 *
 * Security & PII Controls:
 *   - Service account credentials read exclusively from environment variables.
 *   - Strictly private uploads (never sets public/anyone permissions).
 *   - Non-destructive: checks existing files first and NEVER overwrites or deletes existing Drive images.
 *   - Sanitizes all filenames and prevents path/query injection.
 *   - Zero-PII logging (logs only hashed IDs and folder categories).
 */

const DRIVE_API_BASE = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_BASE = "https://www.googleapis.com/upload/drive/v3";
const OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive";

// Default root folder ID for "Drive\church-related\Church Attendance App Pictures\"
const DEFAULT_ROOT_FOLDER_ID = "1GZEJe1qr4wjy9CPjwp536F4XcBiXSHPg";
const DEFAULT_FOLDER_PATH = ["church-related", "Church Attendance App Pictures"];

const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB

interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
}

interface CachedToken {
  accessToken: string;
  expiresAt: number;
}

let cachedToken: CachedToken | null = null;
const folderIdCache = new Map<string, string>();

const hashMemberIdForLog = (memberId: string): string =>
  crypto.createHash("sha256").update(memberId).digest("hex").slice(0, 10);

const getServiceAccountCreds = (): ServiceAccountCreds | null => {
  const rawJson = process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed.client_email && parsed.private_key) {
        return {
          client_email: String(parsed.client_email),
          private_key: String(parsed.private_key).replace(/\\n/g, "\n"),
        };
      }
    } catch {
      console.error("[Drive] Invalid GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON format.");
      return null;
    }
  }

  const clientEmail = process.env.GOOGLE_DRIVE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.GOOGLE_DRIVE_PRIVATE_KEY?.trim();
  if (clientEmail && privateKey) {
    return {
      client_email: clientEmail,
      private_key: privateKey.replace(/\\n/g, "\n"),
    };
  }

  return null;
};

export const getDriveConfigStatus = () => {
  const creds = getServiceAccountCreds();
  const rootFolderId = process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID?.trim() || DEFAULT_ROOT_FOLDER_ID;
  return {
    configured: Boolean(creds),
    hasRootFolderId: Boolean(rootFolderId),
    rootFolderPath: "Drive\\church-related\\Church Attendance App Pictures\\",
  };
};

const base64UrlEncode = (input: string | Buffer): string =>
  Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");

const getAccessToken = async (): Promise<string> => {
  if (cachedToken && Date.now() < cachedToken.expiresAt - 60_000) {
    return cachedToken.accessToken;
  }

  const creds = getServiceAccountCreds();
  if (!creds) {
    throw new Error("DRIVE_NOT_CONFIGURED");
  }

  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: creds.client_email,
      scope: DRIVE_SCOPE,
      aud: OAUTH_TOKEN_URL,
      iat: now,
      exp: now + 3600,
    }),
  );

  const signingInput = `${header}.${claimSet}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(creds.private_key));
  const assertion = `${signingInput}.${signature}`;

  const tokenRes = await fetch(OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });

  if (!tokenRes.ok) {
    console.error("[Drive] OAuth token exchange failed with status:", tokenRes.status);
    throw new Error("DRIVE_AUTH_FAILED");
  }

  const tokenData = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  if (!tokenData.access_token) {
    throw new Error("DRIVE_AUTH_FAILED");
  }

  cachedToken = {
    accessToken: tokenData.access_token,
    expiresAt: Date.now() + (Number(tokenData.expires_in) || 3600) * 1000,
  };
  return cachedToken.accessToken;
};

const escapeDriveQuery = (value: string): string =>
  value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

const findOrCreateSubfolder = async (
  accessToken: string,
  folderName: string,
  parentId?: string,
): Promise<string> => {
  const cacheKey = `${parentId || "root"}::${folderName}`;
  const cached = folderIdCache.get(cacheKey);
  if (cached) return cached;

  const parentClause = parentId ? ` and '${escapeDriveQuery(parentId)}' in parents` : "";
  const query = `name = '${escapeDriveQuery(folderName)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false${parentClause}`;

  const searchUrl = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(query)}&fields=files(id,name)&pageSize=5&supportsAllDrives=true&includeItemsFromAllDrives=true`;
  const searchRes = await fetch(searchUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!searchRes.ok) {
    throw new Error(`DRIVE_FOLDER_LOOKUP_FAILED_${searchRes.status}`);
  }

  const searchData = (await searchRes.json()) as { files?: Array<{ id: string; name: string }> };
  if (searchData.files && searchData.files.length > 0) {
    const id = searchData.files[0].id;
    folderIdCache.set(cacheKey, id);
    return id;
  }

  const createRes = await fetch(`${DRIVE_API_BASE}/files?fields=id&supportsAllDrives=true`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name: folderName,
      mimeType: "application/vnd.google-apps.folder",
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });

  if (!createRes.ok) {
    throw new Error(`DRIVE_FOLDER_CREATE_FAILED_${createRes.status}`);
  }

  const created = (await createRes.json()) as { id: string };
  folderIdCache.set(cacheKey, created.id);
  return created.id;
};

const resolveRootPicturesFolderId = async (accessToken: string): Promise<string> => {
  const envRootId = process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID?.trim() || DEFAULT_ROOT_FOLDER_ID;
  if (envRootId) {
    // Verify folder is accessible by the service account
    const checkUrl = `${DRIVE_API_BASE}/files/${encodeURIComponent(envRootId)}?fields=id,trashed&supportsAllDrives=true`;
    const checkRes = await fetch(checkUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (checkRes.ok) {
      const meta = (await checkRes.json()) as { id?: string; trashed?: boolean };
      if (meta.id && !meta.trashed) {
        return meta.id;
      }
    }
  }

  // Fallback: traverse/create Drive\church-related\Church Attendance App Pictures\
  let parentId: string | undefined = undefined;
  for (const segment of DEFAULT_FOLDER_PATH) {
    parentId = await findOrCreateSubfolder(accessToken, segment, parentId);
  }
  return parentId!;
};

const sanitizeSegment = (raw: string, fallback: string): string => {
  const cleaned = raw
    .replace(/[^a-zA-Z0-9 _-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 64);
  return cleaned || fallback;
};

const normalizeChurchFolderName = (church?: string): string => {
  const clean = (church || "").trim().toUpperCase();
  if (clean === "I" || clean === "K" || clean === "LJ" || clean === "UJ") {
    return clean;
  }
  return sanitizeSegment(church || "Unassigned", "Unassigned");
};

const parseImageDataUrl = (
  dataUrl: string,
): { mimeType: string; ext: string; buffer: Buffer } => {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl.trim());
  if (!match) {
    throw new Error("INVALID_IMAGE_DATA_URL");
  }

  const mimeType = match[1];
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    throw new Error("UNSUPPORTED_IMAGE_MIME");
  }

  const buffer = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    throw new Error("IMAGE_SIZE_OUT_OF_BOUNDS");
  }

  // Verify magic bytes to prevent spoofed payloads
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP";

  if ((mimeType === "image/jpeg" && !isJpeg) || (mimeType === "image/png" && !isPng) || (mimeType === "image/webp" && !isWebp)) {
    throw new Error("INVALID_IMAGE_MAGIC_BYTES");
  }

  const ext = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
  return { mimeType, ext, buffer };
};

export interface ArchivePhotoInput {
  memberId: string;
  memberName: string;
  personCategory: "SHEPHERD" | "CHILD";
  church?: string;
  imageDataUrl: string;
  pseudonymizeFilename?: boolean;
  /** When true, skips upload if ANY image for this member already exists in the target folder */
  preserveExistingOnly?: boolean;
}

export interface ArchivePhotoResult {
  status: "uploaded" | "skipped_existing";
  fileId: string;
  folderLabel: string;
}

export const archiveOriginalPhotoToDrive = async (
  input: ArchivePhotoInput,
): Promise<ArchivePhotoResult> => {
  const { mimeType, ext, buffer } = parseImageDataUrl(input.imageDataUrl);
  const accessToken = await getAccessToken();
  const rootId = await resolveRootPicturesFolderId(accessToken);

  let targetFolderId: string;
  let folderLabel: string;

  if (input.personCategory === "SHEPHERD") {
    targetFolderId = await findOrCreateSubfolder(accessToken, "Shepherds", rootId);
    folderLabel = "Shepherds";
  } else {
    const childrenRootId = await findOrCreateSubfolder(accessToken, "Children", rootId);
    const churchFolder = normalizeChurchFolderName(input.church);
    targetFolderId = await findOrCreateSubfolder(accessToken, churchFolder, childrenRootId);
    folderLabel = `Children/${churchFolder}`;
  }

  const shortId = sanitizeSegment(input.memberId, "member").slice(-10);
  const baseName = input.pseudonymizeFilename
    ? `member_${hashMemberIdForLog(input.memberId)}`
    : `${sanitizeSegment(input.memberName, "Member")}_${shortId}`;
  const fileName = `${baseName}.${ext}`;

  // Non-destructive check: inspect existing files by appProperties.memberId OR matching name
  const existingQuery = `'${escapeDriveQuery(targetFolderId)}' in parents and trashed = false and (appProperties has { key='memberId' and value='${escapeDriveQuery(input.memberId)}' } or name = '${escapeDriveQuery(fileName)}')`;
  const existingUrl = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(existingQuery)}&fields=files(id,name)&pageSize=5&supportsAllDrives=true&includeItemsFromAllDrives=true`;
  const existingRes = await fetch(existingUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (existingRes.ok) {
    const existingData = (await existingRes.json()) as { files?: Array<{ id: string; name: string }> };
    if (existingData.files && existingData.files.length > 0) {
      // Always maintain existing images without overwriting or deleting them
      const existingFileId = existingData.files[0].id;
      if (input.preserveExistingOnly !== false) {
        return {
          status: "skipped_existing",
          fileId: existingFileId,
          folderLabel,
        };
      }
      // If a brand-new original capture is taken for someone who already has a prior photo,
      // preserve the old image untouched and append a date stamp to the new filename.
      const dateStamp = new Date().toISOString().slice(0, 10);
      const versionedName = `${baseName}_${dateStamp}_${Date.now().toString().slice(-4)}.${ext}`;
      return await uploadMultipartFile(accessToken, targetFolderId, versionedName, mimeType, buffer, input.memberId, folderLabel);
    }
  }

  return await uploadMultipartFile(accessToken, targetFolderId, fileName, mimeType, buffer, input.memberId, folderLabel);
};

const uploadMultipartFile = async (
  accessToken: string,
  parentId: string,
  fileName: string,
  mimeType: string,
  buffer: Buffer,
  memberId: string,
  folderLabel: string,
): Promise<ArchivePhotoResult> => {
  const boundary = `cm_drive_boundary_${crypto.randomBytes(8).toString("hex")}`;
  const metadata = JSON.stringify({
    name: fileName,
    parents: [parentId],
    appProperties: {
      memberId,
      source: "cm-app-original",
    },
  });

  const prefix = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
    "utf8",
  );
  const suffix = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
  const body = Buffer.concat([prefix, buffer, suffix]);

  const uploadRes = await fetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id&supportsAllDrives=true`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
        "Content-Length": String(body.length),
      },
      body,
    },
  );

  if (!uploadRes.ok) {
    console.error(
      `[Drive] Upload failed status=${uploadRes.status} folder=${folderLabel} ref=${hashMemberIdForLog(memberId)}`,
    );
    throw new Error(`DRIVE_UPLOAD_FAILED_${uploadRes.status}`);
  }

  const uploaded = (await uploadRes.json()) as { id: string };
  return {
    status: "uploaded",
    fileId: uploaded.id,
    folderLabel,
  };
};
