import {
  getFirebaseWebPublicConfig,
  isFirebaseClientConfigured,
  type FirebaseWebPublicConfig,
} from './firebase-config.ts';

export type { FirebaseWebPublicConfig };
export { getFirebaseWebPublicConfig, isFirebaseClientConfigured };

export interface FirebaseAuthUserSnapshot {
  uid: string;
  isAnonymous: boolean;
  email: string | null;
  providerIds: string[];
}

export interface GooglePopupLinkResult {
  user: FirebaseAuthUserSnapshot;
  firebaseIdToken: string;
  googleIdToken: string | null;
}

interface AuthSessionInternal {
  uid: string;
  isAnonymous: boolean;
  email: string | null;
  providerData: ReadonlyArray<{ providerId: string }>;
  getIdToken(forceRefresh?: boolean): Promise<string>;
}

let cachedAuthPromise: Promise<{
  app: unknown;
  auth: {
    currentUser: AuthSessionInternal | null;
    authStateReady?: () => Promise<void>;
  };
  authMod: typeof import('firebase/auth');
}> | null = null;
let emulatorConnected = false;
let cachedAppCheckInstancePromise: Promise<{
  instance: unknown;
  getToken: typeof import('firebase/app-check').getToken;
} | null> | null = null;

function toSnapshot(user: AuthSessionInternal): FirebaseAuthUserSnapshot {
  return {
    uid: user.uid,
    isAnonymous: user.isAnonymous,
    email: user.email ?? null,
    providerIds: user.providerData.map((item) => item.providerId),
  };
}

async function ensureAuthRuntime() {
  if (!isFirebaseClientConfigured()) {
    throw new Error('Firebase 웹 SDK 공개 설정이 아직 연결되지 않았습니다.');
  }

  if (cachedAuthPromise) {
    return cachedAuthPromise;
  }

  const cfg = getFirebaseWebPublicConfig();
  cachedAuthPromise = (async () => {
    const [{ getApps, initializeApp }, authMod] = await Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
    ]);

    const app =
      getApps()[0] ??
      initializeApp({
        apiKey: cfg.apiKey,
        authDomain: cfg.authDomain || `${cfg.projectId}.firebaseapp.com`,
        projectId: cfg.projectId,
        ...(cfg.appId ? { appId: cfg.appId } : {}),
      });

    const auth = authMod.getAuth(app);
    if (cfg.authEmulatorHost && !emulatorConnected) {
      const normalizedHost = cfg.authEmulatorHost.startsWith('http')
        ? cfg.authEmulatorHost
        : `http://${cfg.authEmulatorHost}`;
      authMod.connectAuthEmulator(auth, normalizedHost, { disableWarnings: true });
      emulatorConnected = true;
    }

    return {
      app,
      auth: auth as unknown as {
        currentUser: AuthSessionInternal | null;
        authStateReady?: () => Promise<void>;
      },
      authMod,
    };
  })().catch((err: unknown) => {
    cachedAuthPromise = null;
    throw err;
  });

  return cachedAuthPromise;
}

export async function getAppCheckTokenLazy(): Promise<string | null> {
  const cfg = getFirebaseWebPublicConfig();
  if (!cfg.appCheckSiteKey || !isFirebaseClientConfigured()) {
    return null;
  }
  if (!cachedAppCheckInstancePromise) {
    cachedAppCheckInstancePromise = (async () => {
      try {
        const [{ app }, appCheckMod] = await Promise.all([
          ensureAuthRuntime(),
          import('firebase/app-check'),
        ]);
        const instance = appCheckMod.initializeAppCheck(
          app as Parameters<typeof appCheckMod.initializeAppCheck>[0],
          {
            provider: new appCheckMod.ReCaptchaEnterpriseProvider(cfg.appCheckSiteKey),
            isTokenAutoRefreshEnabled: true,
          },
        );
        return { instance, getToken: appCheckMod.getToken };
      } catch {
        cachedAppCheckInstancePromise = null;
        return null;
      }
    })();
  }

  const runtime = await cachedAppCheckInstancePromise;
  if (!runtime) {
    return null;
  }
  try {
    const tokenResult = await runtime.getToken(
      runtime.instance as Parameters<typeof runtime.getToken>[0],
      false,
    );
    return tokenResult.token;
  } catch {
    return null;
  }
}

export async function restoreExistingUserLazy(): Promise<FirebaseAuthUserSnapshot | null> {
  if (!isFirebaseClientConfigured()) {
    return null;
  }
  const { auth } = await ensureAuthRuntime();
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  return auth.currentUser ? toSnapshot(auth.currentUser) : null;
}

export async function signInAnonymousLazy(): Promise<FirebaseAuthUserSnapshot> {
  const { auth, authMod } = await ensureAuthRuntime();
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  if (auth.currentUser) {
    return toSnapshot(auth.currentUser);
  }
  const credential = await authMod.signInAnonymously(
    auth as unknown as Parameters<typeof authMod.signInAnonymously>[0],
  );
  return toSnapshot(credential.user as unknown as AuthSessionInternal);
}

export async function getFreshIdTokenLazy(forceRefresh = false): Promise<string | null> {
  if (!isFirebaseClientConfigured()) {
    return null;
  }
  const { auth } = await ensureAuthRuntime();
  if (!auth.currentUser) {
    return null;
  }
  return auth.currentUser.getIdToken(forceRefresh);
}

export async function linkWithGooglePopupLazy(): Promise<GooglePopupLinkResult> {
  const { auth, authMod } = await ensureAuthRuntime();
  if (!auth.currentUser) {
    throw new Error('먼저 순례자 계정을 시작해 주세요.');
  }

  const provider = new authMod.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const result = await authMod.linkWithPopup(
      auth.currentUser as unknown as Parameters<typeof authMod.linkWithPopup>[0],
      provider,
    );
    const oauthCred = authMod.GoogleAuthProvider.credentialFromResult(result);
    const firebaseIdToken = await result.user.getIdToken(true);
    return {
      user: toSnapshot(result.user as unknown as AuthSessionInternal),
      firebaseIdToken,
      googleIdToken: oauthCred?.idToken ?? null,
    };
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    if (code === 'auth/credential-already-in-use') {
      throw new Error(
        '이미 다른 순례자 계정에 연결된 Google 계정입니다. 기존 계정 로그인을 이용해 주세요.',
      );
    }
    if (code === 'auth/popup-closed-by-user') {
      throw new Error('Google 연결 창이 닫혔습니다.');
    }
    throw error;
  }
}

export async function signInWithGooglePopupLazy(): Promise<GooglePopupLinkResult> {
  const { auth, authMod } = await ensureAuthRuntime();
  const provider = new authMod.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  const result = await authMod.signInWithPopup(
    auth as unknown as Parameters<typeof authMod.signInWithPopup>[0],
    provider,
  );
  const oauthCred = authMod.GoogleAuthProvider.credentialFromResult(result);
  const firebaseIdToken = await result.user.getIdToken(true);
  return {
    user: toSnapshot(result.user as unknown as AuthSessionInternal),
    firebaseIdToken,
    googleIdToken: oauthCred?.idToken ?? null,
  };
}

export async function signOutLazy(): Promise<void> {
  if (!isFirebaseClientConfigured()) {
    return;
  }
  const { auth, authMod } = await ensureAuthRuntime();
  await authMod.signOut(auth as unknown as Parameters<typeof authMod.signOut>[0]);
}
