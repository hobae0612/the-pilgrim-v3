import {
  DEFAULT_OFFLINE_POLICY,
  ITEM_CATALOG_V1,
  KRV1961_RIGHTS_MATRIX,
} from '@pilgrim/config';
import type { AuditLogDto, DeletionJobDto, TtlCleanupReportDto } from '@pilgrim/types';
import { PilgrimButton, PilgrimCard, StatusBadge } from '@pilgrim/ui';
import { useState } from 'react';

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
  };
}

let adminEmulatorConnected = false;

export function App() {
  const firebaseCfg = readAdminFirebasePublicConfig();
  const firebaseReady = Boolean(firebaseCfg.apiKey && firebaseCfg.projectId);

  const [adminToken, setAdminToken] = useState('');
  const [signedInAdminEmail, setSignedInAdminEmail] = useState<string | null>(null);
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [jobs, setJobs] = useState<DeletionJobDto[]>([]);
  const [ttlReport, setTtlReport] = useState<TtlCleanupReportDto | null>(null);
  const [resumeReason, setResumeReason] = useState('재시도 허용 후 삭제 재개');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const authHeaders = (): Record<string, string> => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${adminToken.trim()}`,
  });

  const handleGoogleAdminSignIn = async () => {
    if (!firebaseReady) {
      setStatusMessage('VITE_FIREBASE_API_KEY 및 VITE_FIREBASE_PROJECT_ID 설정이 필요합니다.');
      return;
    }
    setBusy(true);
    try {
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
      const provider = new authMod.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await authMod.signInWithPopup(auth, provider);
      const token = await cred.user.getIdToken(true);
      setAdminToken(token);
      setSignedInAdminEmail(cred.user.email ?? cred.user.uid);
      setStatusMessage(
        'Google 관리자 ID 토큰을 로드했습니다. Allowlist·MFA(2차 인증) 확인 후 개요 조회를 실행하세요.',
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Google 로그인에 실패했습니다.';
      setStatusMessage(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleAdminSignOut = async () => {
    setAdminToken('');
    setSignedInAdminEmail(null);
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
      const [ovRes, jobsRes] = await Promise.all([
        fetch('/v1/admin/overview', { headers: authHeaders() }),
        fetch('/v1/admin/deletion-jobs', { headers: authHeaders() }),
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
      const res = await fetch('/v1/admin/deletion-jobs/run-due', {
        method: 'POST',
        headers: authHeaders(),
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
      const res = await fetch(`/v1/admin/deletion-jobs/${encodeURIComponent(userId)}/resume`, {
        method: 'POST',
        headers: authHeaders(),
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
      const res = await fetch('/v1/admin/maintenance/ttl-cleanup', {
        method: 'POST',
        headers: authHeaders(),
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
          <p className="mt-2 text-xs" style={{ color: 'var(--muted)' }}>
            로그인된 운영자: {signedInAdminEmail}
          </p>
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
