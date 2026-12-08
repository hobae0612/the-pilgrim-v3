import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getOrInitFirebaseAdminApp } from '../security/auth-adapter.ts';

export async function createEmulatorCustomToken(uid: string): Promise<string> {
  const app = getOrInitFirebaseAdminApp('test');
  return getAuth(app).createCustomToken(uid);
}

export async function readEmulatorAuthUserMeta(uid: string): Promise<{
  disabled: boolean;
  tokensValidAfterTime: string | undefined;
}> {
  const app = getOrInitFirebaseAdminApp('test');
  const record = await getAuth(app).getUser(uid);
  return {
    disabled: record.disabled,
    tokensValidAfterTime: record.tokensValidAfterTime,
  };
}

export async function readFirestoreDocument(
  collectionPath: string,
  docId: string,
): Promise<Record<string, unknown> | null> {
  const app = getOrInitFirebaseAdminApp('test');
  const snap = await getFirestore(app).collection(collectionPath).doc(docId).get();
  if (!snap.exists) {
    return null;
  }
  return (snap.data() as Record<string, unknown>) ?? null;
}

export async function emulatorAuthUserExists(uid: string): Promise<boolean> {
  const app = getOrInitFirebaseAdminApp('test');
  try {
    await getAuth(app).getUser(uid);
    return true;
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    if (code === 'auth/user-not-found') {
      return false;
    }
    throw error;
  }
}

export async function writeEmulatorFirestoreDoc(
  collectionPath: string,
  docId: string,
  data: Record<string, unknown>,
): Promise<void> {
  const app = getOrInitFirebaseAdminApp('test');
  await getFirestore(app).collection(collectionPath).doc(docId).set(data);
}
