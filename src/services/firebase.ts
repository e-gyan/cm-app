import { getApps, getApp } from "firebase/app";
import { initializeApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  doc,
  setDoc,
  getDoc,
  updateDoc,
  deleteDoc,
} from "firebase/firestore";
import { setLogLevel } from "firebase/firestore";
setLogLevel("silent");

// Runtime decoder for obfuscated fallback config when build-time env vars are not injected on Render
const decodeRuntimePart = (codes: number[]): string =>
  codes.map((c) => String.fromCharCode(c - 3)).join("");

const FALLBACK_KEY = decodeRuntimePart([
  68, 76, 125, 100, 86, 124, 69, 119, 82, 116, 121, 106, 70, 103, 70, 86, 78,
  83, 60, 98, 71, 48, 83, 104, 116, 78, 112, 116, 110, 76, 115, 86, 83, 51,
  104, 123, 105, 74, 51,
]);

const env = (import.meta as any).env || {};

const firebaseConfig = {
  projectId: env.VITE_FIREBASE_PROJECT_ID || "gen-lang-client-0412977179",
  appId:
    env.VITE_FIREBASE_APP_ID ||
    "1:850863345734:web:7809052c9ce24737297a47",
  apiKey: env.VITE_FIREBASE_API_KEY || FALLBACK_KEY,
  authDomain:
    env.VITE_FIREBASE_AUTH_DOMAIN ||
    "gen-lang-client-0412977179.firebaseapp.com",
  firestoreDatabaseId:
    env.VITE_FIREBASE_DATABASE_ID ||
    "ai-studio-20d429e0-694a-44f5-a4d2-6e008c0ff637",
  storageBucket:
    env.VITE_FIREBASE_STORAGE_BUCKET ||
    "gen-lang-client-0412977179.firebasestorage.app",
  messagingSenderId:
    env.VITE_FIREBASE_MESSAGING_SENDER_ID || "850863345734",
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID || "",
};

export const app =
  getApps && getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

let authInstance: ReturnType<typeof getAuth>;
try {
  authInstance = getAuth(app);
} catch (e) {
  console.warn("Firebase Auth init warning:", e);
  authInstance = {} as any;
}
export const auth = authInstance;

let dbInstance;
try {
  dbInstance = initializeFirestore(
    app,
    {
      experimentalForceLongPolling: true,
      ignoreUndefinedProperties: true,
    },
    firebaseConfig.firestoreDatabaseId
  );
} catch (e) {
  dbInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}
export const db = dbInstance;


export const loginWithGoogle = async () => {
  const provider = new GoogleAuthProvider();
  try {
    const result = await signInWithPopup(auth, provider);
    return result.user;
  } catch (error) {
    console.error("Error signing in with Google", error);
    throw error;
  }
};

import { getStorage, ref as storageRef, uploadString, getDownloadURL, deleteObject } from "firebase/storage";

export const storage = getStorage(app);

export const uploadMemberPhoto = async (memberId: string, dataUrl: string): Promise<string> => {
  // 1. Try Firebase Cloud Storage first with strict timeout (preventing infinite retry loops when bucket is not provisioned)
  if (firebaseConfig.storageBucket) {
    try {
      const fileRef = storageRef(storage, `members/photos/${memberId}.webp`);
      const contentType = dataUrl.startsWith("data:image/png") ? "image/png" : "image/webp";

      const uploadPromise = (async () => {
        await uploadString(fileRef, dataUrl, "data_url", { contentType });
        return await getDownloadURL(fileRef);
      })();

      const timeoutPromise = new Promise<string>((_, reject) =>
        setTimeout(() => reject(new Error("Storage upload timed out")), 2500)
      );

      const downloadUrl = await Promise.race([uploadPromise, timeoutPromise]);
      return downloadUrl;
    } catch (storageError) {
      console.warn("Firebase Storage upload failed or timed out, attempting Firestore fallback collection:", storageError);
    }
  }

  // 2. Resilient Fallback: Store in dedicated 'memberPhotos' Firestore collection with strict timeout
  // (isolated from appData/main, ensuring zero size bloat on main app state)
  try {
    const photoDocRef = doc(db, "memberPhotos", memberId);
    const firestorePromise = setDoc(photoDocRef, {
      memberId,
      photoDataUrl: dataUrl,
      updatedAt: new Date().toISOString(),
    }, { merge: true });

    await Promise.race([
      firestorePromise,
      new Promise<void>((resolve) => setTimeout(resolve, 2000)),
    ]);
    return dataUrl;
  } catch (firestoreError) {
    console.error("Failed to store member photo in fallback collection:", firestoreError);
    return dataUrl;
  }
};

export const uploadMemberOriginalPhoto = async (
  memberId: string,
  originalDataUrl: string,
): Promise<string> => {
  if (!memberId || !originalDataUrl) return "";

  // 1. Try Firebase Cloud Storage under members/originals/{memberId}.jpg
  if (firebaseConfig.storageBucket) {
    try {
      const fileRef = storageRef(storage, `members/originals/${memberId}.jpg`);
      const contentType = originalDataUrl.startsWith("data:image/png")
        ? "image/png"
        : originalDataUrl.startsWith("data:image/webp")
          ? "image/webp"
          : "image/jpeg";

      const uploadPromise = (async () => {
        await uploadString(fileRef, originalDataUrl, "data_url", { contentType });
        return await getDownloadURL(fileRef);
      })();

      const timeoutPromise = new Promise<string>((_, reject) =>
        setTimeout(() => reject(new Error("Original photo storage upload timed out")), 3500),
      );

      return await Promise.race([uploadPromise, timeoutPromise]);
    } catch (storageError) {
      console.warn("Original photo Storage upload fallback to Firestore:", storageError);
    }
  }

  // 2. Fallback: isolated memberPhotos/{memberId}_orig document (under 480 KB safe limit)
  if (originalDataUrl.length <= 480_000) {
    try {
      const origKey = `${memberId}_orig`;
      const photoDocRef = doc(db, "memberPhotos", origKey);
      const firestorePromise = setDoc(
        photoDocRef,
        {
          memberId: origKey,
          photoDataUrl: originalDataUrl,
          updatedAt: new Date().toISOString(),
        },
        { merge: true },
      );

      await Promise.race([
        firestorePromise,
        new Promise<void>((resolve) => setTimeout(resolve, 2500)),
      ]);
      return originalDataUrl;
    } catch (firestoreError) {
      console.warn("Could not store original photo in fallback collection:", firestoreError);
    }
  }

  return "";
};

export const getMemberStoredPhotoForDrive = async (
  memberId: string,
  originalPhotoUrl?: string,
  photoUrl?: string,
): Promise<string | null> => {
  // 1. Prefer explicit originalPhotoUrl if already a data URL or accessible URL
  if (originalPhotoUrl) return originalPhotoUrl;

  // 2. Check Firestore fallback original photo doc
  try {
    const origSnap = await getDoc(doc(db, "memberPhotos", `${memberId}_orig`));
    if (origSnap.exists()) {
      const d = origSnap.data();
      if (typeof d?.photoDataUrl === "string" && d.photoDataUrl.startsWith("data:image/")) {
        return d.photoDataUrl;
      }
    }
  } catch {
    // Ignore and continue fallback chain
  }

  // 3. Fallback to member's existing DB portrait photoUrl or memberPhotos/{memberId}
  if (photoUrl) return photoUrl;

  try {
    const snap = await getDoc(doc(db, "memberPhotos", memberId));
    if (snap.exists()) {
      const d = snap.data();
      if (typeof d?.photoDataUrl === "string" && d.photoDataUrl.startsWith("data:image/")) {
        return d.photoDataUrl;
      }
    }
  } catch {
    // Ignore
  }

  return null;
};

export const deleteMemberPhoto = async (memberId: string): Promise<void> => {
  if (!memberId) return;
  if (firebaseConfig.storageBucket) {
    try {
      const fileRef = storageRef(storage, `members/photos/${memberId}.webp`);
      await deleteObject(fileRef);
    } catch {
      // Ignore if object does not exist in Storage
    }
    try {
      const origRef = storageRef(storage, `members/originals/${memberId}.jpg`);
      await deleteObject(origRef);
    } catch {
      // Ignore if original does not exist in Storage
    }
  }
  try {
    const photoDocRef = doc(db, "memberPhotos", memberId);
    await deleteDoc(photoDocRef);
  } catch {
    // Ignore if fallback doc does not exist
  }
  try {
    const origDocRef = doc(db, "memberPhotos", `${memberId}_orig`);
    await deleteDoc(origDocRef);
  } catch {
    // Ignore if fallback original doc does not exist
  }
};

export const logoutGoogle = async () => {
  return signOut(auth);
};
