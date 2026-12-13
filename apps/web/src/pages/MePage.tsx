import { DEFAULT_ONBOARDING_POLICY } from '@pilgrim/config';
import type { ChurchDto } from '@pilgrim/types';
import { PilgrimButton, PilgrimCard, StatusBadge } from '@pilgrim/ui';
import {
  Building2,
  Copy,
  Download,
  KeyRound,
  Lock,
  LogOut,
  Moon,
  ShieldCheck,
  Sun,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { SyncStatusBar } from '../components/SyncStatusBar.tsx';
import {
  type StoredDevicePinRecord,
  createDevicePinRecord,
  isValidPinFormat,
  verifyDevicePinAttempt,
} from '../lib/device-pin.ts';
import { useAuthSessionStore } from '../stores/auth-session.ts';
import { useUiPreferencesStore } from '../stores/ui-preferences.ts';

type AgeSelection = 'UNSET' | 'AGE_14_PLUS' | 'UNDER_14';

async function createPkceChallengePair(): Promise<{
  proofVerifier: string;
  proofChallenge: string;
}> {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  const proofVerifier = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const encoded = new TextEncoder().encode(proofVerifier);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  const proofChallenge = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
  return { proofVerifier, proofChallenge };
}

export function MePage() {
  const theme = useUiPreferencesStore((s) => s.theme);
  const highContrast = useUiPreferencesStore((s) => s.highContrast);
  const calmMotion = useUiPreferencesStore((s) => s.calmMotion);
  const toggleTheme = useUiPreferencesStore((s) => s.toggleTheme);
  const toggleHighContrast = useUiPreferencesStore((s) => s.toggleHighContrast);
  const toggleCalmMotion = useUiPreferencesStore((s) => s.toggleCalmMotion);

  const [ageSelection, setAgeSelection] = useState<AgeSelection>('UNSET');
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [privacyAgreed, setPrivacyAgreed] = useState(false);
  const [faithDataAgreed, setFaithDataAgreed] = useState(false);
  const [rankingOptIn, setRankingOptIn] = useState(false);
  const [onboardingReady, setOnboardingReady] = useState(false);

  const [pinRecord, setPinRecord] = useState<StoredDevicePinRecord | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [pinStatusMsg, setPinStatusMsg] = useState<string | null>(null);

  const [churchQuery, setChurchQuery] = useState('');
  const [churches, setChurches] = useState<ChurchDto[]>([]);
  const [selectedChurch, setSelectedChurch] = useState<ChurchDto | null>(null);
  const [churchStatusMsg, setChurchStatusMsg] = useState<string | null>(null);

  const [recoveryKeyInput, setRecoveryKeyInput] = useState('');
  const [receiptTokenInput, setReceiptTokenInput] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [copiedKeyNotice, setCopiedKeyNotice] = useState<string | null>(null);

  const authMode = useAuthSessionStore((s) => s.mode);
  const firebaseConfigured = useAuthSessionStore((s) => s.firebaseConfigured);
  const authMe = useAuthSessionStore((s) => s.me);
  const serverMyChurch = useAuthSessionStore((s) => s.serverMyChurch);
  const lastIssuedRecoveryKey = useAuthSessionStore((s) => s.lastIssuedRecoveryKey);
  const deletionJob = useAuthSessionStore((s) => s.deletionJob);
  const deletionReceiptToken = useAuthSessionStore((s) => s.deletionReceiptToken);
  const deletionStatus = useAuthSessionStore((s) => s.deletionStatus);
  const authBusy = useAuthSessionStore((s) => s.busyAction);
  const authNotice = useAuthSessionStore((s) => s.notice);
  const authError = useAuthSessionStore((s) => s.errorMessage);
  const unsyncedSignOutWarning = useAuthSessionStore((s) => s.unsyncedSignOutWarning);

  const startPilgrimAccount = useAuthSessionStore((s) => s.startPilgrimAccount);
  const linkGoogleAccount = useAuthSessionStore((s) => s.linkGoogleAccount);
  const signInExistingGoogle = useAuthSessionStore((s) => s.signInExistingGoogle);
  const rotateRecoveryKey = useAuthSessionStore((s) => s.rotateRecoveryKey);
  const recoverWithKey = useAuthSessionStore((s) => s.recoverWithKey);
  const exportMyDataAsJson = useAuthSessionStore((s) => s.exportMyDataAsJson);
  const requestAccountDeletion = useAuthSessionStore((s) => s.requestAccountDeletion);
  const lookupDeletionStatus = useAuthSessionStore((s) => s.lookupDeletionStatus);
  const safeSignOut = useAuthSessionStore((s) => s.safeSignOut);
  const syncNow = useAuthSessionStore((s) => s.syncNow);
  const updateMyChurchLive = useAuthSessionStore((s) => s.updateMyChurchLive);
  const dismissRecoveryKey = useAuthSessionStore((s) => s.dismissRecoveryKey);

  useEffect(() => {
    if (serverMyChurch?.church) {
      setSelectedChurch(serverMyChurch.church);
    }
    if (serverMyChurch?.membership) {
      setRankingOptIn(serverMyChurch.membership.rankingOptIn);
    }
  }, [serverMyChurch]);

  useEffect(() => {
    if (deletionReceiptToken && !receiptTokenInput) {
      setReceiptTokenInput(deletionReceiptToken);
    }
  }, [deletionReceiptToken, receiptTokenInput]);

  useEffect(() => {
    let active = true;
    const loadChurches = async () => {
      try {
        const res = await fetch(
          `/v1/churches?q=${encodeURIComponent(churchQuery.trim())}`,
        );
        if (!res.ok || !active) {
          return;
        }
        const json = (await res.json()) as { items?: ChurchDto[] };
        if (active && Array.isArray(json.items)) {
          setChurches(json.items);
        }
      } catch {
        // ignore offline church fetch failure
      }
    };
    void loadChurches();
    return () => {
      active = false;
    };
  }, [churchQuery]);

  const allRequiredConsentsChecked = termsAgreed && privacyAgreed && faithDataAgreed;
  const canProceedOnboarding = ageSelection === 'AGE_14_PLUS' && allRequiredConsentsChecked;
  const isGoogleApproved = Boolean(
    authMe?.security.approvedIdentities.some(
      (entry) => entry.providerId === 'google.com' && entry.status === 'ACTIVE',
    ),
  );

  const handleSetPin = async () => {
    if (!isValidPinFormat(pinInput)) {
      setPinStatusMsg('PIN은 숫자 4~6자리로 입력해 주세요.');
      return;
    }
    const record = await createDevicePinRecord(pinInput);
    setPinRecord(record);
    setPinInput('');
    setPinStatusMsg('Web Crypto PBKDF2-SHA256 기기 잠금 PIN이 설정되었습니다.');
  };

  const handleVerifyPin = async () => {
    if (!pinRecord) {
      return;
    }
    const result = await verifyDevicePinAttempt(pinRecord, pinInput);
    setPinRecord(result.nextRecord);
    setPinInput('');
    if (result.matched) {
      setPinStatusMsg('기기 PIN 확인에 성공했습니다.');
    } else if (result.locked) {
      setPinStatusMsg(`5회 이상 실패하여 기기 측 입력이 ${result.retryAfterSec}초 동안 제한됩니다.`);
    } else {
      setPinStatusMsg(`PIN이 일치하지 않습니다 (${result.nextRecord.failedAttempts}/5회 실패).`);
    }
  };

  const handleClearPin = () => {
    setPinRecord(null);
    setPinInput('');
    setPinStatusMsg('기기 잠금 PIN이 해제되었습니다.');
  };

  return (
    <div className="space-y-4">
      <PilgrimCard>
        <h1 className="text-xl font-semibold">내 설정 및 화면 접근성</h1>
        <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
          읽기 환경(테마·고대비·모션 감소)은 로그인 전에도 즉시 적용됩니다.
        </p>

        <div className="mt-4 flex flex-wrap gap-3">
          <PilgrimButton variant="secondary" onClick={toggleTheme}>
            {theme === 'light' ? (
              <Moon className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Sun className="h-4 w-4" aria-hidden="true" />
            )}
            테마 전환 ({theme === 'light' ? '새벽의 종이' : '달빛 밤'})
          </PilgrimButton>
          <PilgrimButton variant="secondary" onClick={toggleHighContrast}>
            고대비 모드: {highContrast ? '켜짐' : '꺼짐'}
          </PilgrimButton>
          <PilgrimButton variant="secondary" onClick={toggleCalmMotion}>
            동작 줄이기: {calmMotion ? '켜짐' : '꺼짐'}
          </PilgrimButton>
        </div>
      </PilgrimCard>

      <PilgrimCard>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <h2 className="text-base font-semibold">연령 확인 및 필수 동의 (온보딩 게이트)</h2>
          </div>
          <StatusBadge
            label={
              ageSelection === 'UNDER_14'
                ? '가입 제한 (만 14세 미만)'
                : onboardingReady
                  ? '인증 준비 완료'
                  : '동의 대기'
            }
            tone={ageSelection === 'UNDER_14' ? 'danger' : onboardingReady ? 'accent' : 'ochre'}
          />
        </div>

        <p className="mt-2 text-xs" style={{ color: 'var(--muted)' }}>
          만 {DEFAULT_ONBOARDING_POLICY.minimumAge}세 확인과 고지·동의 완료 전에는 서버 계정이나 신앙 기록을 생성하지 않습니다.
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          <PilgrimButton
            variant={ageSelection === 'AGE_14_PLUS' ? 'primary' : 'secondary'}
            onClick={() => {
              setAgeSelection('AGE_14_PLUS');
              setOnboardingReady(false);
            }}
          >
            만 14세 이상입니다
          </PilgrimButton>
          <PilgrimButton
            variant={ageSelection === 'UNDER_14' ? 'primary' : 'secondary'}
            onClick={() => {
              setAgeSelection('UNDER_14');
              setOnboardingReady(false);
            }}
          >
            만 14세 미만입니다
          </PilgrimButton>
        </div>

        {ageSelection === 'UNDER_14' ? (
          <p
            className="mt-3 rounded-lg border p-3 text-sm"
            style={{ borderColor: 'var(--border)', color: 'var(--danger)' }}
            role="alert"
          >
            MVP 정책상 만 14세 미만은 가입 및 신앙 기록 생성을 진행할 수 없습니다. 로컬 읽기 프리뷰만 이용해 주세요.
          </p>
        ) : (
          <div className="mt-3 space-y-2 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={termsAgreed}
                onChange={(e) => {
                  setTermsAgreed(e.target.checked);
                  setOnboardingReady(false);
                }}
              />
              <span>[필수] 서비스 이용약관 동의</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={privacyAgreed}
                onChange={(e) => {
                  setPrivacyAgreed(e.target.checked);
                  setOnboardingReady(false);
                }}
              />
              <span>[필수] 개인정보 수집·이용 및 보유기간 안내 확인</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={faithDataAgreed}
                onChange={(e) => {
                  setFaithDataAgreed(e.target.checked);
                  setOnboardingReady(false);
                }}
              />
              <span>[필수] 신앙 관련 기록(통독·하이라이트) 별도 보호 동의 (제23조 기준)</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={rankingOptIn}
                onChange={(e) => setRankingOptIn(e.target.checked)}
              />
              <span>[선택] 소속 교회 랭킹 참여 동의 (거부해도 순례·읽기 기능 제한 없음)</span>
            </label>

            <div className="pt-2">
              <PilgrimButton
                disabled={!canProceedOnboarding || authBusy === 'ONBOARDING'}
                onClick={() => {
                  if (!firebaseConfigured) {
                    setOnboardingReady(true);
                    return;
                  }
                  void startPilgrimAccount({
                    ageBand: 'AGE_14_PLUS',
                    serviceTerms: true,
                    privacyPolicy: true,
                    sensitiveFaithData: true,
                    churchRankingOptIn: rankingOptIn,
                  }).then((ok) => {
                    if (ok) {
                      setOnboardingReady(true);
                    }
                  });
                }}
              >
                {authBusy === 'ONBOARDING'
                  ? '계정 연결 중...'
                  : authMode === 'AUTHENTICATED' && authMe
                    ? `연결 완료 (${authMe.user.nickname})`
                    : onboardingReady
                      ? '동의 상태 확인됨 (익명 Auth 지연 로딩 대기)'
                      : '동의 완료 후 계정 시작 준비'}
              </PilgrimButton>
            </div>
          </div>
        )}
      </PilgrimCard>

      <PilgrimCard>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="h-5 w-5" style={{ color: 'var(--ochre)' }} aria-hidden="true" />
            <h2 className="text-base font-semibold">기기 잠금 PIN (현재 브라우저 전용)</h2>
          </div>
          <StatusBadge label={pinRecord ? 'PIN 설정됨' : '미설정'} tone={pinRecord ? 'accent' : 'neutral'} />
        </div>

        <p className="mt-2 text-xs" style={{ color: 'var(--muted)' }}>
          기기 잠금 PIN은 현재 브라우저의 화면 접근을 가리는 편의 기능입니다. 평문을 저장·전송하지 않으며 서버 로그인이나 계정 복구 수단으로 사용할 수 없습니다.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label htmlFor="device-pin-input" className="sr-only">
            기기 PIN 4~6자리
          </label>
          <input
            id="device-pin-input"
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
            placeholder="숫자 4~6자리"
            className="pilgrim-focus-ring rounded-lg border px-3 py-1.5 text-sm"
            style={{
              backgroundColor: 'var(--bg)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          />
          {!pinRecord ? (
            <PilgrimButton variant="secondary" onClick={handleSetPin}>
              PIN 설정
            </PilgrimButton>
          ) : (
            <>
              <PilgrimButton variant="secondary" onClick={handleVerifyPin}>
                PIN 확인 테스트
              </PilgrimButton>
              <PilgrimButton variant="secondary" onClick={handleClearPin}>
                PIN 해제
              </PilgrimButton>
            </>
          )}
        </div>

        {pinStatusMsg ? (
          <p className="mt-2 text-xs" style={{ color: 'var(--accent)' }}>
            {pinStatusMsg}
          </p>
        ) : null}
      </PilgrimCard>

      <SyncStatusBar />

      <PilgrimCard>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <h2 className="text-base font-semibold">소속 교회 선택 및 공동 랭킹 참여 (선택 · §20)</h2>
          </div>
          <StatusBadge
            label={selectedChurch ? `선택됨: ${selectedChurch.name}` : '미선택 (기본)'}
            tone={selectedChurch ? 'accent' : 'neutral'}
          />
        </div>
        <p className="mt-2 text-xs" style={{ color: 'var(--muted)' }}>
          교회 선택은 교인 인증이 아닙니다(신분증·교적 증명 수집 없음). 변경은 30일에 1회로 제한되며 공동 랭킹 참여는 기본 꺼짐 상태입니다.
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          <label htmlFor="church-search-input" className="sr-only">
            교회명 또는 지역 검색
          </label>
          <input
            id="church-search-input"
            type="text"
            value={churchQuery}
            onChange={(e) => setChurchQuery(e.target.value)}
            placeholder="교회명 또는 지역 검색 (예: 서울, 새벽문)"
            className="pilgrim-focus-ring min-w-[220px] flex-1 rounded-lg border px-3 py-1.5 text-sm"
            style={{
              backgroundColor: 'var(--bg)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          />
        </div>

        {churches.length > 0 ? (
          <ul className="mt-3 space-y-2 text-xs">
            {churches.map((church) => {
              const isSelected = selectedChurch?.id === church.id;
              return (
                <li
                  key={church.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-2.5"
                  style={{ borderColor: 'var(--border)', backgroundColor: 'var(--bg)' }}
                >
                  <div>
                    <p className="font-semibold">
                      ({church.regionLabel}) {church.name}
                    </p>
                    <p style={{ color: 'var(--muted)' }}>{church.publicAddress}</p>
                  </div>
                  <PilgrimButton
                    variant={isSelected ? 'primary' : 'secondary'}
                    onClick={() => {
                      setSelectedChurch(church);
                      if (authMode === 'AUTHENTICATED') {
                        void updateMyChurchLive({
                          churchId: church.id,
                          rankingOptIn,
                        }).then((updated) => {
                          if (updated) {
                            setChurchStatusMsg(
                              `${church.name} 선택이 서버에 반영되었습니다 (랭킹 참여: ${rankingOptIn ? '켜짐' : '꺼짐'}).`,
                            );
                          }
                        });
                      } else {
                        setChurchStatusMsg(`${church.name} 선택이 로컬 프리뷰에 저장되었습니다.`);
                      }
                    }}
                  >
                    {isSelected ? '선택됨' : '이 교회로 선택'}
                  </PilgrimButton>
                </li>
              );
            })}
          </ul>
        ) : null}

        {churchStatusMsg ? (
          <p className="mt-2 text-xs" style={{ color: 'var(--accent)' }}>
            {churchStatusMsg}
          </p>
        ) : null}
      </PilgrimCard>

      <PilgrimCard>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5" style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <h2 className="text-base font-semibold">계정 보호 및 복구 설계 (`D3 + D2 + D5`)</h2>
          </div>
          <StatusBadge
            label={
              authMode === 'AUTHENTICATED' && authMe
                ? isGoogleApproved
                  ? 'Google 승인 연결됨'
                  : '익명 순례자 연결됨'
                : firebaseConfigured
                  ? '인증 대기 중'
                  : '로컬 프리뷰 모드'
            }
            tone={
              authMode === 'AUTHENTICATED'
                ? isGoogleApproved
                  ? 'accent'
                  : 'ochre'
                : 'neutral'
            }
          />
        </div>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs" style={{ color: 'var(--muted)' }}>
          <li>복구 시 Custom Token을 발급하지 않고 새 익명 UID 재바인딩(`D3`)으로 기존 내부 `userId`만 이전하며, 이전 세션 토큰은 즉시 철회됩니다.</li>
          <li>Google 연결 시 서버가 OAuth ID 토큰의 불변 `sub`를 승인(`D2`)하며, 복구키 유출 충돌 시 승인된 Google 소유자에게 우선권이 부여됩니다.</li>
          <li>128-bit 복구키는 발급 시 1회만 표시되며 서버에는 `pepperKeyVersion`이 포함된 HMAC 검증값만 보관합니다.</li>
        </ul>

        {authNotice ? (
          <p className="mt-3 rounded-lg border p-2.5 text-xs" style={{ borderColor: 'var(--border)', color: 'var(--accent)' }}>
            {authNotice}
          </p>
        ) : null}

        {authError ? (
          <p
            className="mt-3 rounded-lg border p-2.5 text-xs"
            style={{ borderColor: 'var(--border)', color: 'var(--danger)' }}
            role="alert"
          >
            {authError}
          </p>
        ) : null}

        {lastIssuedRecoveryKey ? (
          <div
            className="mt-3 rounded-xl border p-3 text-xs"
            style={{ borderColor: 'var(--ochre)', backgroundColor: 'var(--bg)' }}
          >
            <p className="font-semibold">1회성 D3 복구키 (지금 복사하여 안전한 곳에 보관하세요)</p>
            <code className="mt-1 block break-all rounded bg-black/5 px-2 py-1.5 font-mono text-xs">
              {lastIssuedRecoveryKey.recoveryKey}
            </code>
            <p className="mt-1" style={{ color: 'var(--muted)' }}>
              Key ID: {lastIssuedRecoveryKey.keyId} · Pepper: {lastIssuedRecoveryKey.pepperKeyVersion}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <PilgrimButton
                variant="secondary"
                onClick={() => {
                  if (typeof navigator !== 'undefined' && navigator.clipboard) {
                    void navigator.clipboard.writeText(lastIssuedRecoveryKey.recoveryKey).then(() => {
                      setCopiedKeyNotice('복구키가 클립보드에 복사되었습니다.');
                    });
                  }
                }}
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                복구키 복사
              </PilgrimButton>
              <PilgrimButton variant="secondary" onClick={dismissRecoveryKey}>
                보관 완료 (화면에서 숨기기)
              </PilgrimButton>
            </div>
            {copiedKeyNotice ? (
              <p className="mt-1" style={{ color: 'var(--accent)' }}>
                {copiedKeyNotice}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="mt-3 flex flex-wrap gap-2">
          {authMode !== 'AUTHENTICATED' ? (
            <PilgrimButton
              variant="secondary"
              disabled={!firebaseConfigured || Boolean(authBusy)}
              onClick={() => {
                void signInExistingGoogle();
              }}
            >
              Google 기존 계정으로 로그인
            </PilgrimButton>
          ) : (
            <>
              <PilgrimButton
                variant="secondary"
                disabled={Boolean(authBusy) || isGoogleApproved}
                onClick={() => {
                  void linkGoogleAccount();
                }}
              >
                {isGoogleApproved ? 'Google 연결 완료' : 'Google 계정 연결 (D2)'}
              </PilgrimButton>
              <PilgrimButton
                variant="secondary"
                disabled={Boolean(authBusy)}
                onClick={() => {
                  void rotateRecoveryKey();
                }}
              >
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                D3 복구키 발급·재발급
              </PilgrimButton>
              <PilgrimButton
                variant="secondary"
                disabled={Boolean(authBusy)}
                onClick={() => {
                  void exportMyDataAsJson();
                }}
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                내 기록 JSON 내보내기
              </PilgrimButton>
              <PilgrimButton
                variant="secondary"
                disabled={Boolean(authBusy)}
                onClick={() => {
                  void safeSignOut(false);
                }}
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                안전한 로그아웃
              </PilgrimButton>
              <PilgrimButton
                variant="secondary"
                disabled={Boolean(authBusy)}
                onClick={() => setConfirmDeleteOpen((prev) => !prev)}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                탈퇴 요청
              </PilgrimButton>
            </>
          )}
        </div>

        {unsyncedSignOutWarning ? (
          <div
            className="mt-3 rounded-xl border p-3 text-xs"
            style={{ borderColor: 'var(--danger)', backgroundColor: 'var(--bg)' }}
            role="alert"
          >
            <p className="font-semibold" style={{ color: 'var(--danger)' }}>
              {unsyncedSignOutWarning}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <PilgrimButton
                variant="primary"
                onClick={() => {
                  void syncNow();
                }}
              >
                먼저 동기화 시도
              </PilgrimButton>
              <PilgrimButton
                variant="secondary"
                onClick={() => {
                  void safeSignOut(true);
                }}
              >
                미동기화 기록 폐기 후 로그아웃
              </PilgrimButton>
            </div>
          </div>
        ) : null}

        {confirmDeleteOpen && authMode === 'AUTHENTICATED' ? (
          <div
            className="mt-3 rounded-xl border p-3 text-xs"
            style={{ borderColor: 'var(--danger)', backgroundColor: 'var(--bg)' }}
          >
            <p className="font-semibold" style={{ color: 'var(--danger)' }}>
              계정 탈퇴를 요청하면 모든 신앙 기록·하이라이트·교회 소속 정보가 분리 및 순차 파기됩니다.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <PilgrimButton
                variant="primary"
                disabled={Boolean(authBusy)}
                onClick={() => {
                  void requestAccountDeletion().then((ok) => {
                    if (ok) {
                      setConfirmDeleteOpen(false);
                    }
                  });
                }}
              >
                탈퇴 및 영구 파기 확정
              </PilgrimButton>
              <PilgrimButton variant="secondary" onClick={() => setConfirmDeleteOpen(false)}>
                취소
              </PilgrimButton>
            </div>
          </div>
        ) : null}

        <details className="mt-3 rounded-xl border p-3 text-xs" style={{ borderColor: 'var(--border)' }}>
          <summary className="cursor-pointer font-semibold">
            다른 기기에서 D3 복구키로 계정 복구 / 탈퇴 영수증 상태 조회
          </summary>
          <div className="mt-3 space-y-3">
            <div className="flex flex-wrap gap-2">
              <label htmlFor="d3-recovery-input" className="sr-only">
                D3 복구키 입력
              </label>
              <input
                id="d3-recovery-input"
                type="text"
                value={recoveryKeyInput}
                onChange={(e) => setRecoveryKeyInput(e.target.value)}
                placeholder="PLG-XXXXXXXX-XXXX-..."
                className="pilgrim-focus-ring min-w-[220px] flex-1 rounded-lg border px-3 py-1.5 font-mono text-xs"
                style={{
                  backgroundColor: 'var(--bg)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                }}
              />
              <PilgrimButton
                variant="secondary"
                disabled={!firebaseConfigured || recoveryKeyInput.trim().length < 20 || Boolean(authBusy)}
                onClick={() => {
                  void createPkceChallengePair().then((pair) =>
                    recoverWithKey({
                      recoveryKey: recoveryKeyInput,
                      proofChallenge: pair.proofChallenge,
                      proofVerifier: pair.proofVerifier,
                    }),
                  );
                }}
              >
                복구키로 계정 복구
              </PilgrimButton>
            </div>

            <div className="flex flex-wrap gap-2">
              <label htmlFor="deletion-receipt-input" className="sr-only">
                탈퇴 상태 영수증 토큰
              </label>
              <input
                id="deletion-receipt-input"
                type="text"
                value={receiptTokenInput}
                onChange={(e) => setReceiptTokenInput(e.target.value)}
                placeholder="탈퇴 영수증 토큰(X-Deletion-Status-Token)"
                className="pilgrim-focus-ring min-w-[220px] flex-1 rounded-lg border px-3 py-1.5 font-mono text-xs"
                style={{
                  backgroundColor: 'var(--bg)',
                  borderColor: 'var(--border)',
                  color: 'var(--text)',
                }}
              />
              <PilgrimButton
                variant="secondary"
                disabled={receiptTokenInput.trim() === '' || Boolean(authBusy)}
                onClick={() => {
                  void lookupDeletionStatus(receiptTokenInput);
                }}
              >
                탈퇴 처리 상태 조회
              </PilgrimButton>
            </div>

            {deletionJob || deletionStatus ? (
              <p style={{ color: 'var(--muted)' }}>
                최근 탈퇴 상태:{' '}
                {deletionStatus
                  ? `${deletionStatus.status} (${deletionStatus.step})`
                  : `${deletionJob?.status ?? ''} (${deletionJob?.step ?? ''})`}
              </p>
            ) : null}
          </div>
        </details>
      </PilgrimCard>

      <PilgrimCard>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">법적 고지 · 개인정보 · 문의 (§22.4 · §24B)</h2>
          <StatusBadge label="Beta 1 고지·문의" tone="neutral" />
        </div>
        <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>
          일반 정정 문의는 7영업일 이내, 개인정보 열람·정정·삭제 요청은 법정 기한(72시간 내 1차 접수 목표) 기준으로 처리합니다.
        </p>
        <div className="mt-3 space-y-2 text-xs" style={{ color: 'var(--muted)' }}>
          <details className="rounded-lg border p-2.5" style={{ borderColor: 'var(--border)' }}>
            <summary className="cursor-pointer font-semibold" style={{ color: 'var(--text)' }}>
              서비스 이용약관 핵심 안내 (Beta 1)
            </summary>
            <p className="mt-2 leading-relaxed">
              THE PILGRIM은 광고·유료 결제·후원 팝업이 없는 무료·비영리 성경 통독 서비스입니다.
              통독 장수와 공동 랭킹 지표는 신앙의 우열을 평가하지 않으며(신앙 비점수화),
              만 14세 미만은 서버 가입·기록 생성이 제한되어 로컬 읽기 프리뷰만 이용할 수 있습니다.
            </p>
          </details>
          <details className="rounded-lg border p-2.5" style={{ borderColor: 'var(--border)' }}>
            <summary className="cursor-pointer font-semibold" style={{ color: 'var(--text)' }}>
              개인정보 처리방침 · 신앙 기록 보호(제23조) · 보유기간/TTL 안내
            </summary>
            <p className="mt-2 leading-relaxed">
              최소 수집 원칙에 따라 Firebase Auth UID, Google 연결 시 식별자(sub)·이메일, 선택한 교회 ID 및 동의된 통독·하이라이트 기록만 서울 리전(asia-northeast3)에 저장합니다.
              외부 행동 추적 SDK는 비활성화(externalAnalyticsEnabled=false)되어 있으며 제3자 광고·마케팅에 제공하지 않습니다.
              자동 만료(TTL): 읽기 세션(readingSessions) 30분 · 복구 제한 카운터(recoveryRateLimits) 24시간 · 서버 Outbox(serverOutbox) 7일 · 완료 영수증/탈퇴 작업 및 상태 조회 토큰(deletionJobs·statusReceiptToken)/폐기된 복구 검증자 30일 · 활성 복구 검증자 90일.
              탈퇴 시 7단계 파이프라인으로 즉시 파기하며, 백업 복원 차단용 비식별 해시(deletionTombstones)만 남기고 완료 여부는 GET /v1/deletion-status 토큰(D-08)으로 확인할 수 있습니다.
            </p>
          </details>
          <details className="rounded-lg border p-2.5" style={{ borderColor: 'var(--border)' }}>
            <summary className="cursor-pointer font-semibold" style={{ color: 'var(--text)' }}>
              성경 본문 저작권(KRV1961) 및 오프라인·공유 정책 (D-05 · D-06)
            </summary>
            <p className="mt-2 leading-relaxed">
              『성경전서 개역한글판(1961)』 · 대한성서공회 공식 본문(KBS-FAQ-2017-10-27)에 따르며, Golden 22표본 검증 및 비공개 불변 저장소 발행 승인(D-05)이 적용되어 있습니다.
              Beta 1 정책(D-06)에 따라 오프라인 본문 캐시 및 오프라인 장 완료는 비활성(false / false)으로 유지되며, 공유카드 본문 인용도 차단(quoteShareAllowed=false)됩니다.
            </p>
          </details>
          <details className="rounded-lg border p-2.5" style={{ borderColor: 'var(--border)' }}>
            <summary className="cursor-pointer font-semibold" style={{ color: 'var(--text)' }}>
              1인 운영자 정정 · 이의제기 · 개인정보 문의 창구 (§24B)
            </summary>
            <p className="mt-2 leading-relaxed">
              교회 디렉터리 정정(교회명·공개 주소·정정 사유), 랭킹 이의제기(비식별 진단 ID), 개인정보 열람·정정·삭제 요청을 접수합니다.
              신분증·교인 증명·원문 하이라이트 제출은 요구하지 않습니다.{' '}
              {import.meta.env.VITE_SUPPORT_CONTACT_EMAIL?.trim() ? (
                <>
                  운영자 문의 이메일:{' '}
                  <a
                    href={`mailto:${import.meta.env.VITE_SUPPORT_CONTACT_EMAIL.trim()}`}
                    className="underline"
                    style={{ color: 'var(--accent)' }}
                  >
                    {import.meta.env.VITE_SUPPORT_CONTACT_EMAIL.trim()}
                  </a>
                </>
              ) : (
                '운영자 공식 문의 채널(배포 환경 설정 이메일 또는 공식 저장소 Issue)을 통해 접수해 주세요.'
              )}
            </p>
          </details>
        </div>
      </PilgrimCard>
    </div>
  );
}
