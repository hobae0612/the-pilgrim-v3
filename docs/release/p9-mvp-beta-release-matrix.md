# THE PILGRIM v3 — P9 MVP Beta 출시 게이트 및 기기 매트릭스

> 기준 문서: `docs/THE_PILGRIM_최종_개발_지시서_v3.md` (§28.1, §28.2, §29, §30.3, 부록 A)  
> 작성일: 2026-12-08

---

## 1. 자동화 검증 완료 현황 (로컬 CI · 에뮬레이터 · E2E)

| 영역 | 검증 명령 / 도구 | 검증 범위 | 상태 |
| --- | --- | --- | --- |
| 정적 분석·빌드 | `corepack pnpm check` | TypeScript strict, ESLint `--max-warnings 0`, Vitest 단위/API, Web·Admin·API 빌드 | 통과 |
| KRV1961 무결성 | `bible:validate` + `bible:golden-check --strict` | 66권 1,189장 31,081절 구조·해시·22개 Golden 표본 사람 검수 대조 (`goldenVerified=true`) | 통과 |
| Firebase Emulator | `corepack pnpm test:emulator` | Deny-all Rules, D3+D2 복구, P5 동시성 원장, P6 복합 인덱스, P8 7단계 삭제/Auth 정리/TTL | 통과 |
| PWA·번들 예산 | `beta:gate` + Dist 검사 | `apps/web` 초기 진입 JS gzip < 150 KB, 초기 진입 `webgl2`/`signInAnonymously`/`ZodError` 0건, CI 강제 | 통과 |
| E2E 브라우저 회귀 | `corepack pnpm test:e2e` | Playwright Desktop(`1280x800`) + Mobile(`390x844`) 실빌드 Web + API (`19A`, Reader, 온보딩, PIN) | 통과 |
| Live Emulator E2E | `corepack pnpm test:e2e:live` | 실 Firebase Auth/Firestore 에뮬레이터 + Web + API 풀 사이클(익명 온보딩, D3 복구, 원장 기록, 탈퇴 영수증) | 통과 |
| 멀티사이트·Cloud Run | [firebase.json](file:///C:/Users/%ED%98%B8%EB%B0%B0/the-pilgrim-v3/firebase.json), [main.tf](file:///C:/Users/%ED%98%B8%EB%B0%B0/the-pilgrim-v3/infra/iac/main.tf) | `web`/`admin` 호스팅 타깃·Cloud Run `/v1/**` 프록시, startup/liveness probes, Scheduler Invoker IAM | 구비 완료 |

---

## 2. 실제 기기 검증 매트릭스 (§28.1, §28.2)

> **원칙**: Playwright 모바일 viewport 에뮬레이션은 실기기 iOS Safari · 폴더블 힌지 · 오프라인 PWA 설치 검수를 대신하지 않습니다. 아래 항목은 실기기 확보 후 직접 테스트하기 전까지 **`미검증`**으로 유지합니다.

| 환경 | 최소 확인 항목 | 현재 상태 |
| --- | --- | --- |
| Android Chrome · Samsung Internet | 바형 화면, 터치 하이라이트 선택, PWA 설치(A2HS)·오프라인 전환 | **미검증 (실기기 검수 대기)** |
| Galaxy Fold 계열 실기기 | 접힘·펼침·회전·분할창 중 anchor·선택·미전송 outbox 유지 | **미검증 (실기기 검수 대기)** |
| iPhone Safari | 주소창·키보드·safe-area·글자 확대·홈 화면 추가 실행 | **미검증 (실기기 검수 대기)** |
| iPad Safari · Android 태블릿 | 세로·가로, 단일/두 페이지 스프레드, 멀티태스킹 | **미검증 (실기기 검수 대기)** |
| Windows Chrome · Edge | 마우스 선택, 키보드 읽기, 축소 창·고배율 | **부분 검증 (Chromium E2E 통과 / 수동 감수 대기)** |
| macOS Safari · Firefox | 폰트·줄바꿈·페이지 경계·접근성 | **미검증 (실기기 검수 대기)** |
| Apple 폴더블 대응 슬롯 | 공식 사양·실기기 확보 후 Safari/PWA 접힘·펼침·회전 검수 | **미검증 (예약 슬롯)** |

---

## 3. 정식/베타 출시 최종 체크리스트 (§30.3 & 부록 A)

- [x] 원본·라이선스([KRV1961-evidence.md](file:///C:/Users/%ED%98%B8%EB%B0%B0/the-pilgrim-v3/docs/licenses/KRV1961-evidence.md))·Golden `--strict` 통과·자산 출처([assets.md](file:///C:/Users/%ED%98%B8%EB%B0%B0/the-pilgrim-v3/docs/licenses/assets.md)) 구비
- [x] 계정 연결(`D2`)·복구(`D3`)·7단계 삭제·중복 완료·오프라인 5대 경계 자동화 시험 통과
- [x] 관리자 MFA·Allowlist·감사 로그·Pepper 로테이션·Node 24 Dockerfile·Terraform IaC 구비
- [x] `19A` 복귀 UX·비식별 1차 Beta KPI 계측(`evaluateBetaKpiSummary`, 외부 Analytics 기본 OFF) 구현
- [x] `D-02` · `D-09`: `the-pilgrim-prod` Node 24 Cloud Run API/Worker/Scheduler, Standard Firestore(PITR/백업), Secret Manager, Multi-site Hosting, reCAPTCHA Enterprise App Check, 관리자 TOTP MFA + Allowlist 및 공개 Git 원격(`hobae0612/the-pilgrim-v3`) 구축·배포 완료
- [x] `D-05`: `KRV1961` 22표본 `--strict` 통과 후 비공개 불변 GCS 버킷(`gs://the-pilgrim-prod-bible-cdn`) 업로드 및 운영 `publishAllowed=true` 전환 완료
- [x] `D-06` · `D-08` · `D-10`: 오프라인 정책 `false/false` 유지(`D-06`), `GET /v1/deletion-status` 30일 TTL 상태 조회(`D-08`), Beta 1 `RANKING_V1` 기본값(`D-10`) 확정
- [x] `D-07`: [privacy-policy-and-consents-draft.md](file:///C:/Users/%ED%98%B8%EB%B0%B0/the-pilgrim-v3/docs/legal/privacy-policy-and-consents-draft.md) 운영자 확인 및 앱 `/me` 법적 고지·TTL·§24B 문의 UI 반영 완료 (Beta 1 적용)
- [x] **운영 스케줄러 실동작 확인**: Cloud Scheduler `pilgrim-deletion-worker-15m` · `pilgrim-ttl-cleanup-daily` 정상 실행 확인 (`2026-12-13`)
- [ ] **Beta 1 및 정식 출시 잔여 과제**:
  - 실기기 Beta 1(10~30명) 검증(iOS Safari · Galaxy Fold · Android PWA A2HS) 및 `VITE_SUPPORT_CONTACT_EMAIL` 확정
  - 정식 출시(GA) 전 §26 격리 백업 복원(PITR + `reapplyTombstoneAfterRestore`) 훈련 1회 수행
