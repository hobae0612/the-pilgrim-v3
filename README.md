# THE PILGRIM (v3 Clean Reboot)

말씀을 따라 걷는 성경 통독 순례 서비스.

## 기준 문서

- 최종 개발 지시서 v3: [docs/THE_PILGRIM_최종_개발_지시서_v3.md](docs/THE_PILGRIM_최종_개발_지시서_v3.md)
  - 기존 `THE_PILGRIM_최종_개발_지시서_v2.pdf`(2026-09-20)의 32개 전 섹션과 v2.1 보완안(계정 복구 `D3+D2+D5`, 서버 Outbox 경계, Node.js 24 LTS 상향, `pixelcore` WebGL2 공존 기준, 공식 KRV1961 예외 절 규격, P7 5대 오프라인 경계, 66권 장비·소급 지급, 탈퇴 후 상태 확인·TTL, 하이라이트 정렬, 픽셀 RPG 연출·복귀 UX·키 로테이션/IaC·CS 체계, 운영자 단일 의사결정표)을 통합한 기준서다.

## 로컬 환경 기준

- **런타임**: Node.js 24 Active LTS (로컬 확인: `v24.19.0`)
- **패키지 매니저**: `pnpm` (`corepack enable` 후 사용)
- **버전 관리**: Git (`main` 브랜치 초기화 완료; 최초 커밋 전 `.gitignore` 및 비밀정보/원본 본문 제외 확인 필수)

## 현재 구현 범위 및 다음 단계

- **구현 완료 (`P0 ~ P11` + 실서비스·배포 준비)**:
  - `packages/*`: `bible-core`, `config`, `game-core`, `schemas`, `types`, `ui`
  - `apps/api`: Node 24 + Hono API (`D3+D2` 계정·복구, `P5` 동시성 원장·66권 보상, `P6` 하이라이트·회차 전환·소급 지급, `P8` 관리자 MFA·7단계 삭제·TTL, `P10` 교회·공동 랭킹, `CdnBibleDeliveryService`, CORS/Rate Limit/Redacted Logger)
  - `apps/web`: React 19 + Tailwind CSS v4 + PWA + IndexedDB Outbox (`PilgrimOutboxEngine`) + 동적 지연 로딩 Firebase Auth/App Check + 5대 핵심 화면(`Home`, `Journey`, `Word`, `Bag`, `Me`)
  - `apps/admin`: 분리된 관리자 앱 + 지연 로딩 Google MFA 로그인 도우미 + 감사 로그·삭제 배치 콘솔
  - `infra/`: Deny-all Firestore/Storage Rules, 9개 복합 인덱스, Firebase Hosting 멀티사이트 타깃(`firebase.json`), Terraform IaC(`infra/iac/`), CI(`beta:gate`)
- **주요 검증 명령**:
  - `corepack pnpm check` (TypeScript, ESLint, Vitest, Build)
  - `corepack pnpm beta:gate` (번들 용량 `< 150 KB`, 금지 SDK/WebGL 검사, 규칙/IaC 확인)
  - `corepack pnpm test:e2e` (로컬 프리뷰 브라우저 E2E)
  - `firebase emulators:exec --project demo-the-pilgrim --only auth,firestore "corepack pnpm test:emulator"`
  - `firebase emulators:exec --project demo-the-pilgrim --only auth,firestore "corepack pnpm test:e2e:live"` (실 Auth/Firestore 에뮬레이터 브라우저 E2E)
- **운영자 최종 승인 대기 항목**:
  - `D-02`: `the-pilgrim-prod` Cloud Run 및 Firebase Hosting 멀티사이트 운영 배포
  - `D-05`: 불변 CDN 버킷 업로드 후 `KRV1961` `publishAllowed=true` 전환 승인
  - `D-06 ~ D-10`: 실기기(Android/iOS/폴더블) 검수 및 Closed Beta 1 진행
