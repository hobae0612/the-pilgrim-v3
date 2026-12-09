import {
  DEFAULT_OFFLINE_POLICY,
  ITEM_CATALOG_V1,
  KRV1961_RIGHTS_MATRIX,
} from '@pilgrim/config';
import type { AuditLogDto, DeletionJobDto, TtlCleanupReportDto } from '@pilgrim/types';
import { PilgrimButton, PilgrimCard, StatusBadge } from '@pilgrim/ui';
import type {
  MultiFactorError,
  MultiFactorResolver,
  TotpSecret,
} from 'firebase/auth';
import { useCallback, useEffect, useState } from 'react';

interface AdminOverviewResponse {
  runtime: { nodeVersion: string; env: string };
  security: { activePepperKeyVersion: string; loadedPepperVersions: string[] };
  krv1961: { translationId: string; goldenVerified: boolean; publishAllowed: boolean; approvalStatus: string };
  deletionJobs: { total: number; pendingOrActive: number; failedAlert: number; completed: number };
  recentAuditLogs: AuditLogDto[];
}

function readAdminFirebasePublicConfig() {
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

let adminEmulatorConnected = false;
let adminAppCheckInstancePromise: Promise<{
  instance: unknown;
  getToken: typeof import('firebase/app-check').getToken;
} | null> | null = null;

export function App() {
  const firebaseCfg = readAdminFirebasePublicConfig();
  const firebaseReady = Boolean(firebaseCfg.apiKey && firebaseCfg.projectId);

  const [adminToken, setAdminToken] = useState('');
  const [signedInAdminEmail, setSignedInAdminEmail] = useState<string | null>(null);
  const [signedInAdminUid, setSignedInAdminUid] = useState<string | null>(null);
  const [enrolledMfaCount, setEnrolledMfaCount] = useState(0);
  const [pendingTotpSecret, setPendingTotpSecret] = useState<TotpSecret | null>(null);
  const [pendingTotpUri, setPendingTotpUri] = useState<string | null>(null);
  const [enrollOtpCode, setEnrollOtpCode] = useState('');
  const [mfaResolver, setMfaResolver] = useState<MultiFactorResolver | null>(null);
  const [mfaHintUid, setMfaHintUid] = useState<string | null>(null);
  const [signInOtpCode, setSignInOtpCode] = useState('');
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [jobs, setJobs] = useState<DeletionJobDto[]>([]);
  const [ttlReport, setTtlReport] = useState<TtlCleanupReportDto | null>(null);
  const [resumeReason, setResumeReason] = useState('재시도 허용 후 삭제 재개');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadFirebaseAuthClient = useCallback(async () => {
    const [{ getApps, initializeApp }, authMod] = await Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
    ]);
    const app =
      getApps()[0] ??
      initializeApp({
        apiKey: firebaseCfg.apiKey,
        authDomain: firebaseCfg.authDomain || `${firebaseCfg.projectId}.firebaseapp.com`,
        projectId: firebaseCfg.projectId,
        ...(firebaseCfg.appId ? { appId: firebaseCfg.appId } : {}),
      });
    const auth = authMod.getAuth(app);
    if (firebaseCfg.authEmulatorHost && !adminEmulatorConnected) {
      const hostUrl = firebaseCfg.authEmulatorHost.startsWith('http')
        ? firebaseCfg.authEmulatorHost
        : `http://${firebaseCfg.authEmulatorHost}`;
      authMod.connectAuthEmulator(auth, hostUrl, { disableWarnings: true });
      adminEmulatorConnected = true;
    }
    return { app, auth, authMod };
  }, [
    firebaseCfg.apiKey,
    firebaseCfg.appId,
    firebaseCfg.authDomain,
    firebaseCfg.authEmulatorHost,
    firebaseCfg.projectId,
  ]);

  const getAdminAppCheckToken = useCallback(async (): Promise<string | null> => {
    if (!firebaseCfg.appCheckSiteKey || !firebaseReady) {
      return null;
    }
    if (!adminAppCheckInstancePromise) {
      adminAppCheckInstancePromise = (async () => {
        try {
          const [{ app }, appCheckMod] = await Promise.all([
            loadFirebaseAuthClient(),
            import('firebase/app-check'),
          ]);
          const instance = appCheckMod.initializeAppCheck(
            app as Parameters<typeof appCheckMod.initializeAppCheck>[0],
            {
              provider: new appCheckMod.ReCaptchaEnterpriseProvider(firebaseCfg.appCheckSiteKey),
              isTokenAutoRefreshEnabled: true,
            },
          );
          return { instance, getToken: appCheckMod.getToken };
        } catch {
          adminAppCheckInstancePromise = null;
          return null;
        }
      })();
    }

    const runtime = await adminAppCheckInstancePromise;
    if (!runtime) {
      return null;
    }
    try {
      const result = await runtime.getToken(
        runtime.instance as Parameters<typeof runtime.getToken>[0],
        false,
      );
      return result.token;
    } catch {
      return null;
    }
  }, [firebaseCfg.appCheckSiteKey, firebaseReady, loadFirebaseAuthClient]);

  useEffect(() => {
    if (!firebaseReady) {
      return;
    }
    let active = true;
    void (async () => {
      try {
        const { auth, authMod } = await loadFirebaseAuthClient();
        if (typeof auth.authStateReady === 'function') {
          await auth.authStateReady();
        }
        if (!active || !auth.currentUser) {
          return;
        }
        const [idToken] = await Promise.all([
          auth.currentUser.getIdToken(false),
          getAdminAppCheckToken(),
        ]);
        if (!active) {
          return;
        }
        setAdminToken(idToken);
        setSignedInAdminEmail(auth.currentUser.email ?? auth.currentUser.uid);
        setSignedInAdminUid(auth.currentUser.uid);
        setEnrolledMfaCount(authMod.multiFactor(auth.currentUser).enrolledFactors.length);
      } catch {
        // Ignore silent restore errors on initial load.
      }
    })();
    return () => {
      active = false;
    };
  }, [firebaseReady, getAdminAppCheckToken, loadFirebaseAuthClient]);

  const buildAuthHeaders = async (): Promise<Record<string, string>> => {
    const appCheckToken = await getAdminAppCheckToken();
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken.trim()}`,
      ...(appCheckToken ? { 'X-Firebase-AppCheck': appCheckToken } : {}),
    };
  };

  const handleGoogleAdminSignIn = async () => {
    if (!firebaseReady) {
      setStatusMessage('VITE_FIREBASE_API_KEY 및 VITE_FIREBASE_PROJECT_ID 설정이 필요합니다.');
      return;
    }
    setBusy(true);
    try {
      const { auth, authMod } = await loadFirebaseAuthClient();
      const provider = new authMod.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await authMod.signInWithPopup(auth, provider);
      const token = await cred.user.getIdToken(true);
      const factors = authMod.multiFactor(cred.user).enrolledFactors;
      setAdminToken(token);
      setSignedInAdminEmail(cred.user.email ?? cred.user.uid);
      setSignedInAdminUid(cred.user.uid);
      setEnrolledMfaCount(factors.length);
      setMfaResolver(null);
      setMfaHintUid(null);
      setStatusMessage(
        factors.length > 0
          ? 'Google + 2단계 MFA 로그인 완료. Allowlist 등록 확인 후 개요 조회를 실행하세요.'
          : 'Google 로그인 완료. 아직 OTP(TOTP) 2단계 인증이 미등록 상태입니다. 아래에서 OTP를 등록해 주세요.',
      );
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      if (code === 'auth/multi-factor-auth-required') {
        const { auth, authMod } = await loadFirebaseAuthClient();
        const resolver = authMod.getMultiFactorResolver(auth, error as MultiFactorError);
        const totpHint = resolver.hints.find((hint) => hint.factorId === authMod.TotpMultiFactorGenerator.FACTOR_ID);
        if (!totpHint) {
          setStatusMessage('TOTP(OTP 앱) 2단계 인증 힌트를 찾을 수 없습니다.');
          return;
        }
        setMfaResolver(resolver);
        setMfaHintUid(totpHint.uid);
        setSignInOtpCode('');
        setStatusMessage('Google 1차 로그인 확인 완료. OTP 앱의 6자리 인증 번호를 입력해 주세요.');
        return;
      }
      const msg = error instanceof Error ? error.message : 'Google 로그인에 실패했습니다.';
      setStatusMessage(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleResolveMfaSignIn = async () => {
    if (!mfaResolver || !mfaHintUid || signInOtpCode.trim().length < 6) {
      setStatusMessage('OTP 앱의 6자리 코드를 입력해 주세요.');
      return;
    }
    setBusy(true);
    try {
      const { authMod } = await loadFirebaseAuthClient();
      const assertion = authMod.TotpMultiFactorGenerator.assertionForSignIn(
        mfaHintUid,
        signInOtpCode.trim(),
      );
      const cred = await mfaResolver.resolveSignIn(assertion);
      const token = await cred.user.getIdToken(true);
      setAdminToken(token);
      setSignedInAdminEmail(cred.user.email ?? cred.user.uid);
      setSignedInAdminUid(cred.user.uid);
      setEnrolledMfaCount(authMod.multiFactor(cred.user).enrolledFactors.length);
      setMfaResolver(null);
      setMfaHintUid(null);
      setSignInOtpCode('');
      setStatusMessage('2단계 TOTP MFA 인증을 통과해 관리자 ID 토큰을 발급받았습니다.');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'OTP 2차 인증 확인에 실패했습니다.';
      setStatusMessage(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleStartTotpEnroll = async () => {
    if (!firebaseReady) {
      return;
    }
    setBusy(true);
    try {
      const { auth, authMod } = await loadFirebaseAuthClient();
      const currentUser = auth.currentUser;
      if (!currentUser) {
        setStatusMessage('먼저 Google 로그인을 완료해 주세요.');
        return;
      }
      let session;
      try {
        session = await authMod.multiFactor(currentUser).getSession();
      } catch (err) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code)
            : '';
        if (code === 'auth/requires-recent-login') {
          const provider = new authMod.GoogleAuthProvider();
          await authMod.reauthenticateWithPopup(currentUser, provider);
          session = await authMod.multiFactor(currentUser).getSession();
        } else {
          throw err;
        }
      }
      const secret = await authMod.TotpMultiFactorGenerator.generateSecret(session);
      const qrUri = secret.generateQrCodeUrl(
        currentUser.email ?? currentUser.uid,
        'THE PILGRIM Admin',
      );
      setPendingTotpSecret(secret);
      setPendingTotpUri(qrUri);
      setEnrollOtpCode('');
      setStatusMessage(
        'OTP 비밀 키가 생성되었습니다. Google Authenticator 등에 키를 입력한 뒤 6자리 코드를 검증해 주세요.',
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'TOTP 비밀 키 생성에 실패했습니다.';
      setStatusMessage(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteTotpEnroll = async () => {
    if (!pendingTotpSecret || enrollOtpCode.trim().length < 6) {
      setStatusMessage('OTP 앱에 표시된 6자리 코드를 입력해 주세요.');
      return;
    }
    setBusy(true);
    try {
      const { auth, authMod } = await loadFirebaseAuthClient();
      const currentUser = auth.currentUser;
      if (!currentUser) {
        setStatusMessage('인증 세션이 만료되었습니다. 다시 Google 로그인해 주세요.');
        return;
      }
      const assertion = authMod.TotpMultiFactorGenerator.assertionForEnrollment(
        pendingTotpSecret,
        enrollOtpCode.trim(),
      );
      await authMod.multiFactor(currentUser).enroll(assertion, 'THE PILGRIM Admin OTP');
      const refreshedToken = await currentUser.getIdToken(true);
      setAdminToken(refreshedToken);
      setEnrolledMfaCount(authMod.multiFactor(currentUser).enrolledFactors.length);
      setPendingTotpSecret(null);
      setPendingTotpUri(null);
      setEnrollOtpCode('');
      setStatusMessage(
        'TOTP 2단계 인증 등록 및 세션 갱신이 완료되었습니다. (아래 UID가 Allowlist에 등록되어 있어야 조회 가능)',
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'TOTP 2단계 인증 등록에 실패했습니다.';
      setStatusMessage(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleAdminSignOut = async () => {
    setAdminToken('');
    setSignedInAdminEmail(null);
    setSignedInAdminUid(null);
    setEnrolledMfaCount(0);
    setPendingTotpSecret(null);
    setPendingTotpUri(null);
    setEnrollOtpCode('');
    setMfaResolver(null);
    setMfaHintUid(null);
    setSignInOtpCode('');
    setOverview(null);
    setJobs([]);
    if (firebaseReady) {
      try {
        const [{ getApps }, authMod] = await Promise.all([
          import('firebase/app'),
          import('firebase/auth'),
        ]);
        const app = getApps()[0];
        if (app) {
          await authMod.signOut(authMod.getAuth(app));
        }
      } catch {
        // Ignore cleanup errors on sign-out.
      }
    }
    setStatusMessage('관리자 세션 토큰을 메모리에서 제거했습니다.');
  };

  const handleLoadOverview = async () => {
    if (!adminToken.trim()) {
      setStatusMessage('MFA가 확인된 관리자 ID 토큰을 입력해 주세요(메모리에만 유지).');
      return;
    }
    setBusy(true);
    try {
      const headers = await buildAuthHeaders();
      const [ovRes, jobsRes] = await Promise.all([
        fetch('/v1/admin/overview', { headers }),
        fetch('/v1/admin/deletion-jobs', { headers }),
      ]);
      if (!ovRes.ok) {
        const err = (await ovRes.json().catch(() => ({}))) as { error?: { message?: string } };
        setStatusMessage(err.error?.message ?? `관리자 인증 실패 (${ovRes.status})`);
        return;
      }
      const ovBody = (await ovRes.json()) as AdminOverviewResponse;
      const jobsBody = jobsRes.ok ? ((await jobsRes.json()) as { items: DeletionJobDto[] }) : { items: [] };
      setOverview(ovBody);
      setJobs(jobsBody.items);
      setStatusMessage('관리자 개요 및 감사 로그를 불러왔습니다.');
    } catch {
      setStatusMessage('관리자 API에 연결할 수 없습니다.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunDue = async () => {
    setBusy(true);
    try {
      const headers = await buildAuthHeaders();
      const res = await fetch('/v1/admin/deletion-jobs/run-due', {
        method: 'POST',
        headers,
      });
      const body = (await res.json()) as { processedCount?: number; error?: { message?: string } };
      if (!res.ok) {
        setStatusMessage(body.error?.message ?? '삭제 배치 실행 실패');
        return;
      }
      setStatusMessage(`삭제 대기 작업 ${body.processedCount ?? 0}건을 처리했습니다.`);
      await handleLoadOverview();
    } finally {
      setBusy(false);
    }
  };

  const handleResumeJob = async (userId: string) => {
    setBusy(true);
    try {
      const headers = await buildAuthHeaders();
      const res = await fetch(`/v1/admin/deletion-jobs/${encodeURIComponent(userId)}/resume`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ reason: resumeReason }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        setStatusMessage(err.error?.message ?? '삭제 작업 재개 실패');
        return;
      }
      setStatusMessage(`삭제 작업(${userId})을 재개하고 감사 로그에 기록했습니다.`);
      await handleLoadOverview();
    } finally {
      setBusy(false);
    }
  };

  const handleRunTtl = async () => {
    setBusy(true);
    try {
      const headers = await buildAuthHeaders();
      const res = await fetch('/v1/admin/maintenance/ttl-cleanup', {
        method: 'POST',
        headers,
      });
      const body = (await res.json()) as { report?: TtlCleanupReportDto; error?: { message?: string } };
      if (!res.ok || !body.report) {
        setStatusMessage(body.error?.message ?? 'TTL 정리 실행 실패');
        return;
      }
      setTtlReport(body.report);
      setStatusMessage('만료 데이터 TTL 정리를 실행했습니다.');
      await handleLoadOverview();
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-5xl space-y-4 p-6">
      <PilgrimCard>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold" style={{ color: 'var(--ochre)' }}>
              THE PILGRIM ADMIN (SEPARATE APP · NODE 24 LTS)
            </p>
            <h1 className="mt-1 text-xl font-semibold">단일 운영자 관리·감사 콘솔 (P8)</h1>
          </div>
          <StatusBadge label="MFA + Allowlist + 최근 재인증 필수" tone="danger" />
        </div>
        <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>
          익명 인증 및 교회 관리자 계정을 금지하며, 모든 운영 쓰기는 Allowlist + 2단계 MFA + 15분 이내 재인증 검증 후 append-only `auditLogs`에 기록됩니다.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <label htmlFor="admin-token-input" className="sr-only">
            MFA 확인된 관리자 ID 토큰
          </label>
          <input
            id="admin-token-input"
            type="password"
            value={adminToken}
            onChange={(e) => setAdminToken(e.target.value)}
            placeholder="MFA 인증된 Firebase ID 토큰 (세션 메모리 전용)"
            className="pilgrim-focus-ring min-w-[260px] flex-1 rounded-lg border px-3 py-1.5 text-sm"
            style={{
              backgroundColor: 'var(--bg)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          />
          <PilgrimButton disabled={busy} onClick={() => void handleLoadOverview()}>
            개요·감사 로그 조회
          </PilgrimButton>
          <PilgrimButton
            variant="secondary"
            disabled={busy || !firebaseReady}
            onClick={() => void handleGoogleAdminSignIn()}
          >
            Google MFA 로그인
          </PilgrimButton>
          {adminToken || signedInAdminEmail ? (
            <PilgrimButton variant="secondary" disabled={busy} onClick={() => void handleAdminSignOut()}>
              토큰 지우기
            </PilgrimButton>
          ) : null}
          <PilgrimButton variant="secondary" disabled={busy || !adminToken.trim()} onClick={() => void handleRunDue()}>
            7단계 삭제 배치 실행
          </PilgrimButton>
          <PilgrimButton variant="secondary" disabled={busy || !adminToken.trim()} onClick={() => void handleRunTtl()}>
            TTL 만료 정리
          </PilgrimButton>
        </div>

        {signedInAdminEmail ? (
          <div className="mt-3 rounded-xl border p-3 text-xs" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p>
                  로그인된 운영자: <strong>{signedInAdminEmail}</strong> · 2단계 MFA 등록:{' '}
                  <strong>{enrolledMfaCount > 0 ? `완료 (${enrolledMfaCount}개)` : '미등록'}</strong>
                </p>
                {signedInAdminUid ? (
                  <p className="mt-1">
                    관리자 UID (<code>PILGRIM_ADMIN_ALLOWLIST_UIDS</code>용):{' '}
                    <code className="rounded bg-black/5 px-1.5 py-0.5 font-mono">{signedInAdminUid}</code>
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {signedInAdminUid ? (
                  <PilgrimButton
                    variant="secondary"
                    onClick={() => {
                      if (typeof navigator !== 'undefined' && navigator.clipboard) {
                        void navigator.clipboard.writeText(signedInAdminUid);
                        setStatusMessage('관리자 UID를 클립보드에 복사했습니다.');
                      }
                    }}
                  >
                    UID 복사
                  </PilgrimButton>
                ) : null}
                {enrolledMfaCount === 0 && !pendingTotpSecret ? (
                  <PilgrimButton
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void handleStartTotpEnroll()}
                  >
                    TOTP(OTP 앱) 2단계 인증 등록
                  </PilgrimButton>
                ) : null}
              </div>
            </div>

            {pendingTotpSecret ? (
              <div className="mt-3 space-y-2 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
                <p className="font-semibold">OTP 앱 수동 등록 키 (설정 키 / Secret)</p>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="rounded bg-black/5 px-2 py-1 font-mono text-xs">
                    {pendingTotpSecret.secretKey}
                  </code>
                  <PilgrimButton
                    variant="secondary"
                    onClick={() => {
                      if (typeof navigator !== 'undefined' && navigator.clipboard) {
                        void navigator.clipboard.writeText(pendingTotpSecret.secretKey);
                        setStatusMessage('TOTP 비밀 키를 복사했습니다.');
                      }
                    }}
                  >
                    키 복사
                  </PilgrimButton>
                </div>
                {pendingTotpUri ? (
                  <p className="break-all" style={{ color: 'var(--muted)' }}>
                    URI: <code>{pendingTotpUri}</code>
                  </p>
                ) : null}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={enrollOtpCode}
                    onChange={(e) => setEnrollOtpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="OTP 6자리 코드 입력"
                    className="pilgrim-focus-ring rounded-lg border px-3 py-1.5 text-sm"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--border)',
                      color: 'var(--text)',
                    }}
                  />
                  <PilgrimButton disabled={busy} onClick={() => void handleCompleteTotpEnroll()}>
                    OTP 등록 완료
                  </PilgrimButton>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {mfaResolver ? (
          <div className="mt-3 rounded-xl border p-3 text-xs" style={{ borderColor: 'var(--ochre)', backgroundColor: 'var(--bg)' }}>
            <p className="font-semibold">2단계 OTP 인증 필요</p>
            <p className="mt-1" style={{ color: 'var(--muted)' }}>
              Google Authenticator 등 등록된 OTP 앱의 6자리 코드를 입력해 로그인을 완료하세요.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={signInOtpCode}
                onChange={(e) => setSignInOtpCode(e.target.value.replace(/\D/g, ''))}
                placeholder="OTP 6자리"
                className="pilgrim-focus-ring rounded-lg border px-3 py-1.5 text-sm"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                }}
              />
              <PilgrimButton disabled={busy} onClick={() => void handleResolveMfaSignIn()}>
                2차 인증 확인
              </PilgrimButton>
            </div>
          </div>
        ) : null}

        {statusMessage ? (
          <p className="mt-2 text-xs" style={{ color: 'var(--accent)' }}>
            {statusMessage}
          </p>
        ) : null}
      </PilgrimCard>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <PilgrimCard>
          <h2 className="text-sm font-medium" style={{ color: 'var(--muted)' }}>
            성경 본문 발행 게이트 (D-05)
          </h2>
          <p className="mt-2 text-lg font-semibold">{KRV1961_RIGHTS_MATRIX.translationId}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <StatusBadge
              label={`publishAllowed=${String(overview?.krv1961.publishAllowed ?? KRV1961_RIGHTS_MATRIX.publishAllowed)}`}
              tone="ochre"
            />
            <StatusBadge
              label={`offlineCache=${String(DEFAULT_OFFLINE_POLICY.contentCacheAllowed)}`}
              tone="neutral"
            />
          </div>
        </PilgrimCard>

        <PilgrimCard>
          <h2 className="text-sm font-medium" style={{ color: 'var(--muted)' }}>
            카탈로그·보안 키 로테이션 (§24A.1)
          </h2>
          <p className="mt-2 text-lg font-semibold">대표 장비 {ITEM_CATALOG_V1.length}종</p>
          <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>
            활성 Pepper 버전: {overview?.security.activePepperKeyVersion ?? '서버 연결 시 표시'}
          </p>
        </PilgrimCard>

        <PilgrimCard>
          <h2 className="text-sm font-medium" style={{ color: 'var(--muted)' }}>
            7단계 삭제·TTL 작업 현황
          </h2>
          <p className="mt-2 text-lg font-semibold">
            대기/진행 {overview?.deletionJobs.pendingOrActive ?? 0} · 경보{' '}
            {overview?.deletionJobs.failedAlert ?? 0} · 완료 {overview?.deletionJobs.completed ?? 0}
          </p>
          {ttlReport ? (
            <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>
              TTL 삭제: 세션 {ttlReport.deletedRecoverySessions} · 제한 {ttlReport.deletedRateLimits} · 폐기키 {ttlReport.deletedRevokedVerifiers}
            </p>
          ) : null}
        </PilgrimCard>
      </div>

      {jobs.length > 0 ? (
        <PilgrimCard>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">계정 삭제 작업 목록</h2>
            <input
              type="text"
              value={resumeReason}
              onChange={(e) => setResumeReason(e.target.value)}
              placeholder="재개 사유"
              className="rounded border px-2 py-1 text-xs"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}
            />
          </div>
          <ul className="mt-3 space-y-2 text-xs">
            {jobs.map((job) => (
              <li
                key={job.userId}
                className="flex flex-wrap items-center justify-between gap-2 rounded border p-2"
                style={{ borderColor: 'var(--border)' }}
              >
                <span>
                  <code>{job.userId}</code> · {job.status} (attempts={job.attempts}, token={job.fencingToken})
                </span>
                {job.status === 'FAILED_ALERT' || job.status === 'RETRY_WAIT' ? (
                  <PilgrimButton variant="secondary" disabled={busy} onClick={() => void handleResumeJob(job.userId)}>
                    재개(Resume)
                  </PilgrimButton>
                ) : null}
              </li>
            ))}
          </ul>
        </PilgrimCard>
      ) : null}

      {overview && overview.recentAuditLogs.length > 0 ? (
        <PilgrimCard>
          <h2 className="text-base font-semibold">Append-Only 감사 로그 (최근 {overview.recentAuditLogs.length}건)</h2>
          <ul className="mt-3 space-y-1.5 text-xs" style={{ color: 'var(--muted)' }}>
            {overview.recentAuditLogs.map((log) => (
              <li key={log.id} className="rounded border p-2" style={{ borderColor: 'var(--border)' }}>
                <strong>{log.action}</strong> · target=<code>{log.targetType}:{log.targetId}</code> · actor={log.actorRole} · req=<code>{log.requestId}</code> · {log.reason}
              </li>
            ))}
          </ul>
        </PilgrimCard>
      ) : null}
    </main>
  );
}
