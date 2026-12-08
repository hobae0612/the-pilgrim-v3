export interface FirebaseWebPublicConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  authEmulatorHost: string;
  appCheckSiteKey: string;
}

export function getFirebaseWebPublicConfig(): FirebaseWebPublicConfig {
  const hasEnv = typeof import.meta !== 'undefined' && typeof import.meta.env !== 'undefined';
  return {
    apiKey: hasEnv ? (import.meta.env.VITE_FIREBASE_API_KEY?.trim() ?? '') : '',
    authDomain: hasEnv ? (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() ?? '') : '',
    projectId: hasEnv ? (import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() ?? '') : '',
    appId: hasEnv ? (import.meta.env.VITE_FIREBASE_APP_ID?.trim() ?? '') : '',
    authEmulatorHost: hasEnv
      ? (import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_HOST?.trim() ?? '')
      : '',
    appCheckSiteKey: hasEnv
      ? (import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY?.trim() ?? '')
      : '',
  };
}

export function isFirebaseClientConfigured(): boolean {
  const cfg = getFirebaseWebPublicConfig();
  return Boolean(cfg.apiKey && cfg.projectId);
}
