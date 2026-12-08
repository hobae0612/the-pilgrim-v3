# ADR 0001: THE PILGRIM v3 클린 리부트 기반 및 D-03 / D-04 확정

- **상태**: 승인됨 (2026-12-08)
- **대상 범위**: `the-pilgrim-v3` 모노레포 기반(P1), 비주얼 엔진(`D-03`), MVP 장비 카탈로그(`D-04`), KRV1961 선별 이관 경계

---

## 1. 런타임 및 Monorepo 패키지 DAG
- **런타임**: Node.js 24 Active LTS (`>=24 <25`, 로컬 `v24.19.0`) 및 `pnpm` workspace(`packageManager: "pnpm@10.28.0"`).
- **의존성 방향(DAG)**:
  `@pilgrim/schemas` → `@pilgrim/types` → `@pilgrim/config` / `@pilgrim/bible-core` / `@pilgrim/game-core` / `@pilgrim/ui` → `apps/api`, `apps/web`, `apps/admin`.
- **경계 불변식**:
  - `packages/*` 간 순환 의존 금지.
  - Firebase Admin/Web SDK 타입은 Repository 어댑터 외부로 유출하지 않는다.
  - `packages/bible-core`와 `packages/game-core`는 네트워크·DB·Node 전용 I/O 없는 순수 모듈로 유지한다.

---

## 2. `D-03` 확정: `pixelcore` WebGL2 + 빌드 타임 정적 PNG 폴백
- **결정(2026-12-08)**: **홈(`HomeLandscape`)·순례(`JourneyMap`)·가방(`PilgrimPreview`)** 화면에 한정해 `pixelcore` WebGL2 절차적 픽셀 아트를 채택하고, **말씀(`Reader`) 화면에는 절대 배치하지 않는다**.
- **P0 기술 스파이크 근거 (`prototypes/home-landscape`)**:
  - 동일 Unlit 5-Plane 월드 위에서 Light(`새벽의 종이`)와 Dark(`?theme=dark`, `달빛 밤`)를 계산 광원·팔레트 교체만으로 전환 확인 (`128/256` 색, `round.mjs --handover` `HAND OVER: OK`).
  - 동일 시드 독립 캡처 2회의 `SHA-256` 해시가 바이트 단위로 일치(`8FD2A94F75F70DE0C9C20AFE5CBDD6AF6FA7FCC59A0B8B08662878DF00091C5E`)하여 결정론적 재현성 검증.
  - **중요 발견**: Windows `Intel(R) UHD Graphics` 헤드리스 Chrome의 ANGLE D3D11 백엔드에서는 `CONTEXT_LOST_WEBGL` / `[gl] link failed for composite` 오류가 발생한 반면, `PX_GPU=swiftshader`에서는 `--strict` 기준 5/5 샷 오류 `0`건으로 통과함.
- **필수 후속 규격**:
  - P1부터 빌드 산출물(`apps/web/public/art/home-landscape/{dawn,night}.png`)로 정적 포스터를 포함해 **LCP 보호 + `prefers-reduced-motion` + `webglcontextlost` 폴백**을 기본 제공한다.
  - 향후 WebGL2 런타임 통합 시 동적 `import()` 청크 분리 및 4중 자동 정지(시스템 `reduced-motion`, 앱 `calmMotion`, `visibilityState === 'hidden'`, `IntersectionObserver` 뷰포트 이탈)를 강제한다.

---

## 3. `D-04` 확정: 1차 대표 14종 장비 + 전 66권 완독 인장 (옵션 B)
- **결정(2026-12-08)**: MVP 1차 출시는 **구약 8권 + 신약 6권 총 14종 대표 코스메틱 장비**를 4개 착용 슬롯(`STAFF`, `LAMP`, `BOOTS`, `CLOAK_BAG`)에 배치하고, 66권 전체 책 완독 시에는 **책 완독 인장**을 즉시 부여한다.
- **확장성 보장**: 추후 나머지 책의 장비가 카탈로그에 추가되면 기존 완독자의 서버 `Completion` 원장을 근거로 `{pilgrimageId}_{bookId}_{itemId}` 유일 키(`RewardGrant`)를 사용해 멱등 소급 지급한다.
- **반복 통독 강화**: 동일 책 재완독 시 서버만 `Inventory.level(1..5)` 및 `cosmeticVariant`(`BASE → TRIMMED → GLOW_ACCENT → HERITAGE → DAWN_CROWN`)를 상향하며, 어떤 단계도 랭킹 점수·읽기 판정에 영향을 주지 않는다.

---

## 4. 기존 저장소(`The_Pilgrim`)로부터의 선별 이관 원칙
- 참조 저장소(`C:\Users\Hobae studio\The_Pilgrim`)는 **읽기 전용**으로만 취급하며 수정하지 않는다.
- 기존 실험 과정에서 생긴 불완전 TXT/SQL 후보(`candidate-8a0864...`, `KRV1961-repaired` 등)는 이관하지 않고, 공식 대한성서공회 `KBS_OFFICIAL_HAN` 1,189장 검증 산출물(`candidate-f7321332e261bb248d94341a27aa6d57fe5c08e09445a6b750dc98cdcfdb4d86`)과 라이선스 증빙만 `.gitignore` 차단 검증 후 선별 이관한다.
- 본문 발행 상태는 운영자 사람 Golden 대조 완료 전까지 `publishAllowed=false` (`REVIEW_REQUIRED`)를 유지한다.

---

## 5. `D-01` 확정 및 `D-05` Golden 검수 완료 (2026-12-08)
- **`D-01` 확정**: Custom Token 발급을 폐지하고 새 익명 UID 재바인딩(`D3`)과 Google OAuth `sub` 서버 승인(`D2`, 복구키 유출 충돌 시 승인된 Google 소유자 우선 되찾기) 및 프로젝트 지원 확인 조건부 클라이언트 Auth 직접 삭제 차단(`D5`)을 채택한다.
- **`D-05` Golden 검수 완료**: 운영자가 22개 표본 좌표의 개역한글(`HAN`) 본문 일치를 확인하고 `bible:golden-check --strict`를 통과해 `goldenVerified=true`를 기록했다. 최종 `publishAllowed=true` 전환은 P8 불변 CDN 발행 승인 시점에 별도 진행한다.
