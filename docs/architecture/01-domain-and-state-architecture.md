# 01. 도메인 데이터 모델 · 핵심 상태 머신 · Repository 및 API 경계 설계도

> **문서 지위**: THE PILGRIM v3 아키텍처 설계도 #1 (P1 ~ P8 구현 기준 및 향후 P11 DB 이전 대비)  
> **기준 지시서**: [THE_PILGRIM_최종_개발_지시서_v3.md](../THE_PILGRIM_최종_개발_지시서_v3.md)  
> **작성일**: 2026-12-08  
> **설계 목표**: 웹(`apps/web`), 관리자(`apps/admin`), API(`apps/api`), 오프라인(`IndexedDB`), 향후 `PostgreSQL` 이전 계층이 단일 데이터·상태 불변식 위에서 동작하도록 시스템 경계, Firestore 컬렉션/인덱스, 상태 머신, Repository 인터페이스, API 보안 계약을 확정한다.

---

## 1. 시스템 아키텍처 경계 & 패키지 의존성 DAG

### 1.1 런타임 시스템 경계

클라이언트는 Firestore·Storage에 직접 접근하지 않으며(`firestore.rules` / `storage.rules`는 전면 `deny-all`), 모든 도메인 쓰기와 개인 데이터 조회는 `apps/api`(Hono · Node.js 24 LTS · Cloud Run)를 경유한다. Firebase Auth SDK는 클라이언트에서 인증 토큰 및 App Check 증명 발급 전용으로만 사용하며, 비로그인 소개 화면·로컬 검수 Reader에서는 지연 로딩한다.

```mermaid
flowchart LR
  subgraph Client["Client Layer"]
    WEB["apps/web (React 19 PWA / TanStack Query / Zustand)"]
    IDB["IndexedDB (idb: Outbox / Allowed Cache / Position)"]
    PIXEL["pixelcore (WebGL2: Home / Map / Bag Only)"]
    ADMIN["apps/admin (Separate Admin App + MFA)"]
    WEB --- IDB
    WEB --- PIXEL
  end

  subgraph Edge["Auth & Edge Protection"]
    FBAUTH["Firebase Auth & App Check"]
    CDN["Cloud Storage + Hosting / CDN (Chapter JSON & Art)"]
  end

  subgraph Backend["apps/api (Cloud Run / Node.js 24 LTS / Hono)"]
    MW["Security Middleware (RateLimit / Token / AppCheck / D2 sub / Zod)"]
    SVC["Domain Services (Account / Reading / Highlight / Deletion)"]
    REPO["Repository Interfaces (SDK-Agnostic DTO & Tx)"]
    MW --> SVC --> REPO
  end

  subgraph Data["Persistence Layer (asia-northeast3)"]
    FS["Cloud Firestore (Standard Edition)"]
    PG["Future P11 Adapter (PostgreSQL via ReadingRepository)"]
    SEC["Secret Manager (HMAC Pepper Versions)"]
  end

  WEB --> FBAUTH
  WEB -->|"Signed HTTPS + ID Token + App Check"| MW
  WEB -->|"Immutable Chapter JSON (PUBLIC/Signed URL)"| CDN
  ADMIN -->|"MFA Verified Session"| MW
  REPO --> FS
  REPO -.->|"Future Migration"| PG
  SVC --> SEC
  SVC --> FBAUTH
```

### 1.2 Monorepo 패키지 의존성 DAG 및 경계 불변식

`pnpm workspace` 내부 패키지는 반드시 단방향 비순환 그래프(DAG)를 유지한다.

```mermaid
flowchart LR
  SCHEMAS["packages/schemas (Zod Contracts)"] --> TYPES["packages/types (Inferred TS Types)"]
  TYPES --> CONFIG["packages/config (Stage / Catalog / Policy Config)"]
  TYPES --> BIBLE["packages/bible-core (Versification / UTF-16 Anchor / Hash)"]
  TYPES --> GAME["packages/game-core (Pure Progress & Stage Calc)"]
  CONFIG --> GAME
  TYPES --> UI["packages/ui (Design Tokens / Accessible Primitives)"]
  BIBLE --> API["apps/api"]
  GAME --> API
  CONFIG --> API
  BIBLE --> WEB["apps/web"]
  GAME --> WEB
  UI --> WEB
  UI --> ADMIN["apps/admin"]
  SCHEMAS --> API
  SCHEMAS --> WEB
  SCHEMAS --> ADMIN
```

**불변 규칙 5항**:
1. **SDK 타입 격리**: Firestore의 `Timestamp`, `DocumentReference`, `FieldValue` 등 SDK 전용 타입은 `Repository` 어댑터 내부에만 존재하며 Service·DTO·Frontend로 유출하지 않는다.
2. **단방향 타입 유도**: 모든 요청/응답/로컬 저장 스키마는 `packages/schemas`의 strict Zod 스키마로 선언하고, `packages/types`는 `z.infer<>`로 유도해 이중 정의를 막는다.
3. **순수 도메인 계산**: `packages/bible-core`와 `packages/game-core`는 네트워크·DB·브라우저 전역 I/O 없이 순수 함수로 구현해 서버와 클라이언트가 동일한 계산식을 공유한다.
4. **서버 권한 최종 기준**: 클라이언트 App Check 통과나 UI 메뉴 숨김을 권한 부여로 보지 않는다. 모든 Service가 `userId` 소유권, 계정 상태(`ACTIVE`/`LOCKED`/`DELETING`), D2 승인 `sub`를 검증한다.
5. **Reader 성역 원칙**: `pixelcore` WebGL2 캔버스는 홈·순례 지도·가방에만 배치하고, `말씀` Reader 본문 영역에는 절대 마운트하지 않는다.

---

## 2. 도메인 ERD & Firestore 컬렉션 트리

### 2.1 개념적 도메인 ERD

```mermaid
erDiagram
  AUTH_IDENTITY }o--|| USER : "maps uid to userId"
  USER ||--|| SECURITY_PROFILE : "has D2 sub & events"
  USER ||--o{ CONSENT : "records"
  USER ||--o{ PILGRIMAGE : "starts"
  PILGRIMAGE ||--|| PROGRESS : "projects"
  PILGRIMAGE ||--o{ COMPLETION : "ledgers unique unit"
  PILGRIMAGE ||--o{ READING_EVENT : "audits"
  USER ||--o{ EVENT_RECEIPT : "dedupes eventId"
  USER ||--o{ DAILY_ACTIVITY : "tracks Asia/Seoul grass"
  USER ||--o{ READING_POSITION : "saves anchor"
  USER ||--o{ HIGHLIGHT : "stores UTF-16 range"
  USER ||--o{ INVENTORY : "owns cosmetic gear"
  PILGRIMAGE ||--o{ REWARD_GRANT : "grants once per book"
  USER ||--o| DELETION_JOB : "executes purge"
  CHURCH ||--o{ CHURCH_MEMBERSHIP : "private membership"
  USER ||--o| CHURCH_MEMBERSHIP : "optional opt-in"
  CHURCH ||--o{ SEASON_CONTRIBUTION : "private ledger"
  CHURCH ||--o{ RANKING : "public season DTO"
```

### 2.2 Firestore 컬렉션 트리 및 키·불변성·TTL 규격

| 컬렉션 / 문서 경로 | 문서 ID 규칙 | 핵심 필드 | 쓰기 주체 / 불변성 | 보관·TTL / 삭제 정책 |
| --- | --- | --- | --- | --- |
| `authIdentities/{firebaseUid}` | Firebase UID | `userId`, `provider`, `status(ACTIVE\|MOVED\|DELETING)`, `movedTo?`, `updatedAt` | API 트랜잭션만 | 탈퇴 완료 6단계에서 삭제 (`MOVED` 포함 일괄 정리) |
| `users/{userId}` | 서버 발급 UUID v4 | `id`, `schemaVersion`, `status(ACTIVE\|LOCKED\|DELETING)`, `nickname`, `locale`, `timezone`, `ageBand`, `consentRefs`, `churchId?`, `rankingOptIn`, `translationId`, `readingMode`, `currentPilgrimageId`, `revision` | API만 | 탈퇴 6단계에서 삭제 |
| `users/{userId}/security/current` | 고정 `"current"` | `approvedIdentities[{providerId, providerUid(sub), approvedAt, via, status}]`, `activeRecoveryKeyId?` | API만 | 탈퇴 4단계에서 삭제 |
| `users/{userId}/securityEvents/{eventId}` | UUID / 시간 정렬 ID | `type(RECOVERED_TO_NEW_SIGN_IN\|UNAPPROVED_IDENTITY_SEEN\|REMOVED_OUTSIDE_APP\|...)`, `occurredAt`, `expiresAt` | Append-only | 탈퇴 시 삭제; 운영 정책상 TTL(`expiresAt`) 만료 |
| `users/{userId}/consents/{consentId}` | UUID | `policyVersion`, `items`, `grantedAt`, `revokedAt?`, `noticeRef` | Append-only | 탈퇴 시 삭제 (법적 보존 필요 최소 항목 분리 시 별도 정책) |
| `users/{userId}/pilgrimages/{pilgrimageId}` | UUID | `id`, `number`, `canonId`, `canonVersion`, `progressSchemeId`, `status(ACTIVE\|COMPLETED)`, `startedAt`, `completedAt?` | API 트랜잭션 | `COMPLETED` 후 불변; 탈퇴 시 삭제 |
| `users/{userId}/progress/{pilgrimageId}` | `pilgrimageId` | `schemaVersion`, `pilgrimageId`, `projectionVersion`, `completedCount`, `totalUnits`, `perBookCounts`, `lastProcessedEvent`, `revision`, `updatedAt` | `Completion`에서 재구축 가능 projection | 탈퇴 시 삭제 |
| `users/{userId}/completions/{key}` | `{pilgrimageId}_{progressUnitId}` | `pilgrimageId`, `progressUnitId`, `bookId`, `chapter`, `eventId`, `acceptedAt` | **유일 원장 (생성 후 불변)** | 회차 전체 유지; 탈퇴 시 삭제 |
| `users/{userId}/readingEvents/{eventId}` | 클라이언트 고정 `eventId` | `id`, `schemaVersion`, `pilgrimageId`, `translationId`, `contentVersion`, `versificationId`, `bookId`, `chapter`, `progressUnitId`, `sessionId?`, `clientOccurredAt`, `receivedAt`, `effectiveDate`, `activeSeconds`, `validationStatus`, `payloadHash` | **원본 불변** (정정은 별도 이벤트) | 탈퇴 시 삭제; 향후 `Archive` 이관 대상 |
| `users/{userId}/eventReceipts/{eventId}` | `eventId` | `eventId`, `payloadHash`, `result(ACCEPTED\|ALREADY_COMPLETED)`, `savedResponse`, `createdAt`, `expiresAt` | 1회 생성 후 불변 | 단기 TTL 만료 가능 (`completions`가 의미적 중복 영구 방어) |
| `users/{userId}/dailyActivities/{effectiveDate}` | `YYYY-MM-DD` (Asia/Seoul) | `effectiveDate`, `acceptedCount`, `updatedAt` | 완료 트랜잭션 내 **동기 증가** | 회차 무관 보존; 탈퇴 시 삭제 |
| `users/{userId}/positions/{scope}` | `"default"` 등 | `translationId`, `contentVersion`, `versificationId`, `bookId`, `chapter`, `verseId`, `offset`, `offsetUnit`, `revision`, `deviceId`, `updatedAt` | 낙관적 잠금 (`revision`) | 탈퇴 시 삭제 |
| `users/{userId}/highlights/{highlightId}` | UUID | `schemaVersion`, `translationId`, `contentVersion`, `versificationId`, `bookId`, `bookOrder`, `chapter`, `verseStartId`, `verseEndId`, `verseOrder`, `startOffset`, `endOffset`, `offsetUnit`, `selectedTextHash`, `color`, `sourcePilgrimageId?`, `createdAt`, `updatedAt`, `revision`, `deletedAt?` | `revision` 검증 + soft-delete tombstone | tombstone 유예 경과 후 정리 가능; 탈퇴 시 삭제 |
| `users/{userId}/inventory/{itemId}` | 카탈로그 `itemId` | `schemaVersion`, `itemId`, `level`, `cosmeticVariant`, `equippedSlot?`, `sourceBookId`, `earnedAt`, `lastUpgradedAt`, `rewardConfigVersion` | 서버만 `level` 수정, 유저는 `equippedSlot`만 | 회차 계승; 탈퇴 시 삭제 |
| `users/{userId}/rewardGrants/{grantKey}` | `{pilgrimageId}_{bookId}_{itemId}` | `pilgrimageId`, `bookId`, `itemId`, `triggerEventId`, `grantedAt` | **유일 원장 (생성 후 불변)** | 소급 지급 포함 중복 원천 차단; 탈퇴 시 삭제 |
| `recoveryVerifiers/{verifierId}` | 키 ID (비식별) | `userId`, `hmacDigest`, `pepperKeyVersion`, `status(ACTIVE\|REVOKED)`, `createdAt`, `revokedAt?`, `expiresAt?` | API만 | 폐기 후 TTL(`expiresAt`) 만료; 탈퇴 시 즉시 삭제 |
| `recoverySessions/{sessionId}` | 해시된 세션 ID | `verifierId`, `userId`, `proofChallenge`, `status(ISSUED\|COMPLETED\|EXPIRED)`, `createdAt`, `expiresAt` | API만 (10분 만료) | 만료/완료 후 단기 TTL(`expiresAt`) 삭제 |
| `recoveryRateLimits/{bucketKey}` | 주소·버킷 해시 | `count`, `windowStart`, `expiresAt` | API만 | 1일 TTL(`expiresAt`) 자동 만료 |
| `deletionJobs/{userId}` | 내부 `userId` | `status`, `step`, `attempts`, `leaseOwner?`, `fencingToken`, `nextAttemptAt`, `lastError?`, `completedAt?`, `expiresAt?` | API 생성 + Worker lease | 완료 후 UID 등 신원 제거, 최소 증빙 보관 기간 만료 시 TTL 삭제 |
| `deletionStatusTokens/{tokenHash}` | SHA-256(token) | `jobId`, `statusSnapshot`, `expiresAt` | API 생성 + Worker 갱신 | 단기 TTL(예: 30일) 만료 자동 삭제 (D-08 확정 시 사용) |
| `serverOutbox/{eventId}` | `eventId` | `eventType`, `payload`, `status(PENDING\|LEASED\|DONE\|DEAD)`, `leaseOwner?`, `fencingToken`, `attempts`, `expiresAt?` | 완료 트랜잭션 생성 (flag 기반) | 소비 완료 후 TTL(`expiresAt`) 삭제 |
| `churches/{churchId}` | 교회 ID | `schemaVersion`, `id`, `name`, `regionCode`, `regionLabel`, `publicAddress`, `sourceReference`, `status(ACTIVE\|HIDDEN\|MERGED)`, `mergedInto?` | 관리자 API만 | 공개 조회 (개인정보 미포함) |
| `churchMemberships/{userId}` | 내부 `userId` | `churchId`, `selectedAt`, `changedAt`, `rankingOptInAt`, `effectiveSeason`, `eligibilityStatus` | API만 (비공개 분리) | 탈퇴 시 삭제 |
| `seasonContributions/{id}` | `{seasonId}_{eventId}` | `userId`, `churchId`, `seasonId`, `eventId`, `effectiveDate`, `eligibleUnits`, `contributionVersion` | Outbox Worker만 | 탈퇴·철회 시 정정; 비공개 |
| `rankings/{seasonId}/churches/{churchId}` | `churchId` | `schemaVersion`, `seasonId`, `churchId`, `score`, `formulaVersion`, `asOf`, `visibilityStatus`, `projectionVersion` | 집계 Worker만 | 공개 최소 DTO만 포함 |
| `auditLogs/{logId}` | 시간순 ID | `actor`, `action`, `target`, `beforeHash?`, `afterHash?`, `reason`, `approvalId?`, `requestId`, `timestamp` | Append-only | 토큰·키·하이라이트 본문 제외 |

### 2.3 필수 Firestore 복합 인덱스 (`infra/firestore.indexes.json` 기준)

하이라이트 목록에서 문서 UUID 정렬과 빈 페이지(`items: []` + `nextCursor`) 문제를 해소하고, 삭제 작업자·역조회를 효율화하기 위해 아래 인덱스만 명시적으로 유지한다.

| 컬렉션 범위 | 인덱스 필드 구성 | 용도 |
| --- | --- | --- |
| `highlights` (Collection) | `deletedAt ASC, createdAt DESC, __name__ DESC` | 기본 최신순 목록 (전체) |
| `highlights` (Collection) | `deletedAt ASC, bookOrder ASC, chapter ASC, verseOrder ASC, startOffset ASC, __name__ ASC` | 성경순 정렬 목록 (전체) |
| `highlights` (Collection) | `deletedAt ASC, bookId ASC, createdAt DESC, __name__ DESC` | 책별 필터 + 최신순 |
| `highlights` (Collection) | `deletedAt ASC, color ASC, createdAt DESC, __name__ DESC` | 색상 필터 + 최신순 |
| `highlights` (Collection) | `deletedAt ASC, translationId ASC, createdAt DESC, __name__ DESC` | 번역본 필터 + 최신순 |
| `highlights` (Collection) | `deletedAt ASC, sourcePilgrimageId ASC, createdAt DESC, __name__ DESC` | 회차 필터 + 최신순 |
| `authIdentities` (Collection) | `userId ASC, status ASC` | 복구 시 기존 UID 조회 및 탈퇴 작업자 전체 UID 수집 (`MOVED` 포함) |
| `deletionJobs` (Collection) | `status ASC, nextAttemptAt ASC` | 삭제 스케줄러(`--due`) 대상 추출 |
| `serverOutbox` (Collection) | `status ASC, nextAttemptAt ASC` | P10 랭킹/집계 Outbox 소비자 추출 |

---

## 3. 성경 본문 불변 모델 & UTF-16 Anchor 규격

### 3.1 4계층 모델 및 KRV1961 공식 실측 규격

1. **4계층 분리**: `Canon(PROTESTANT_66)` · `Versification(66권 1,189장 규격)` · `Translation(KRV1961)` · `UserProgress(pilgrimageId 기준)`는 서로 독립이며, 어떤 UI/보상 로직도 `1,189` 같은 상수를 하드코딩하지 않고 `progressScheme`에서 계산한다.
2. **복합 본문 키**: `translationId + contentVersion + versificationId + bookId + chapter + verseId`
3. **KRV1961 공식(`HAN`) 실측 규격 반영**:
   - 총 **66권 · 1,189장 · 31,081개 본문 항목(31,102개 절 번호 포함)**.
   - **공식 병합 절 19개**: 예) 신명기 6장 `verseId = "18-19"`. 임의로 분리하지 않고 단일 `verseId`로 보존·표시한다.
   - **생략 표기 `(없음)` 13개**: 절 메타는 유지하되 본문 텍스트 선택·하이라이트 생성 대상에서는 제외한다. 위치(`ReadingPosition`)가 해당 절에 닿을 경우 인접 유효 절 또는 장 머리(`verseId: null` 또는 첫 유효 절 `offset: 0`)로 안전하게 해석한다.

### 3.2 UTF-16 Anchor & 무결성 해시 규격

- **범위 표현**: 절 내 반열린 구간 `[startOffset, endOffset)`, `offsetUnit = "UTF16_CODE_UNIT"`.
- **경계 검증**: JavaScript DOM `Range`와 동일하게 UTF-16 code unit 기준을 쓰되, 저장·검증 시 **UTF-16 surrogate pair 및 Unicode grapheme cluster 중간 절단을 거부**한다.
- **다중 절 선택**: 동일 장 내에서 여러 절을 선택할 때 각 절의 태그 제거 승인 본문 구간을 LF(`\n`, `0x0A`) 한 글자로 연결한다. 최대 선택 길이는 **8,192 UTF-16 code units**다.
- **해시 계산**: `selectedTextHash` = 연결된 선택 문자열의 UTF-8 바이트열에 대한 **SHA-256 소문자 hex(64자)**.

### 3.3 버전·번역본 변경 시 하이라이트 상태 판정

| 상태 코드 | 판정 조건 | Reader 본문 렌더링 | 나의 말씀 목록 처리 |
| --- | --- | --- | --- |
| `CURRENT` | 동일 `translationId` + 동일 `contentVersion` (또는 hash 완전 일치) | 정확한 `[start, end)` 구간 색칠 | 선택 텍스트 재구성 및 원문 이동 가능 |
| `VERSION_CHANGED` | 동일 번역본이나 `contentVersion` 변경 + hash 불일치 | **본문에 잘못된 위치로 덧그리지 않음** | “본문 변경으로 위치 확인 필요” 배너 표시 |
| `TEXT_CHANGED` | 동일 버전인데 offset 구간 텍스트와 `selectedTextHash` 불일치 | 본문 덧그리기 생략 | 검토 필요 안내 및 안전 이동 |
| `SOURCE_UNAVAILABLE` | 다른 번역본 열람 중 (승인 매핑 존재) | ‘이 절에 이전 표시가 있음’ 힌트만 표시 (자동 단어 복사 금지) | 원래 번역본·버전 메타와 함께 안내 |
| `DELETED` | `deletedAt != null` (tombstone) | 표시 안 함 | 목록 제외 (오프라인 동기화 시 부활 차단) |

---

## 4. 핵심 트랜잭션 & 상태 머신 4종

### 4.1 장 완료 원자 트랜잭션 (이중 멱등성 + 동기 잔디 + 선택적 Outbox)

```mermaid
sequenceDiagram
  autonumber
  participant C as "Client (Reader / Outbox)"
  participant API as "Hono API"
  participant FS as "Firestore Transaction"

  C->>API: "POST /v1/reading-sessions (bookId, chapter, translationId)"
  API-->>C: "201 { sessionId, expiresAt }"
  Note over C: "Reader reaches end of chapter (activeSeconds >= 5s)"
  C->>API: "POST /v1/chapter-completions (eventId, payload)"
  API->>API: "Validate Token, AppCheck, D2 sub, Zod, RateLimit, payloadHash"
  API->>FS: "runTransaction (All reads before writes)"
  FS-->>API: "Read receipt, completionLedger, pilgrimage, progress, dailyActivity"
  alt "receipt exists & payloadHash mismatch"
    API-->>C: "409 IDEMPOTENCY_CONFLICT"
  else "receipt exists & payloadHash match"
    API-->>C: "200 savedResponse (idempotent replay)"
  else "completionLedger exists (different eventId)"
    FS->>FS: "Write eventReceipt (ALREADY_COMPLETED)"
    API-->>C: "200 { status: ALREADY_COMPLETED, progress }"
  else "new chapter completion"
    FS->>FS: "Write readingEvent, completionLedger, progress, dailyActivity (sync)"
    opt "book becomes 100% complete"
      FS->>FS: "Write rewardGrant (unique key) & inventory"
    end
    opt "rankingOrAsyncOutboxEnabled == true"
      FS->>FS: "Write serverOutbox(eventId)"
    end
    FS->>FS: "Write eventReceipt(ACCEPTED, savedResponse)"
    API-->>C: "201 { status: ACCEPTED, progress, newReward? }"
  end
```

**이중 멱등성 판정표**:

| 요청 상황 | `eventReceipt` 존재 여부 | `completionLedger` 존재 여부 | 서버 처리 및 반환 |
| --- | --- | --- | --- |
| 정상 신규 완료 | 없음 | 없음 | 원장·진행률·잔디·(완독 시)보상·영수증 원자 저장 (`201`) |
| 응답 유실로 동일 `eventId` 재전송 | 있음 (`payloadHash` 일치) | 있음 | 저장된 `savedResponse` 그대로 반환 (`200`), 보상/잔디 2중 증가 없음 |
| 동일 `eventId`로 다른 장/본문 전송 | 있음 (`payloadHash` 불일치) | 무관 | 즉시 거부 (`409 IDEMPOTENCY_CONFLICT`) |
| 다른 `eventId`로 동일 회차·동일 장 제출 | 없음 | 있음 | 완료 수/보상 증가 없이 `eventReceipt(ALREADY_COMPLETED)` 저장 후 `200` 반환 |

---

### 4.2 계정 복구 `D3 + D2 (+ D5)` 보안 흐름

기존 custom token 발급을 폐지하고, **새 익명 Firebase UID(`U2`) 재바인딩(`D3`)**과 **Google OAuth `sub` 서버 승인(`D2`)**을 결합한다.

```mermaid
sequenceDiagram
  autonumber
  participant B as "Browser (Recovery)"
  participant FB as "Firebase Auth"
  participant API as "Hono API"
  participant FS as "Firestore"

  Note over B,FS: "Phase 1: D2 Google Link (Trusted Session)"
  B->>FB: "linkWithPopup(GoogleAuthProvider)"
  FB-->>B: "Google OAuth idToken"
  B->>API: "POST /v1/me/identity/approve { googleIdToken }"
  API->>API: "Verify Google Public Key, iss, aud, exp, recent, providerData"
  API->>FS: "Save approvedIdentities[sub] under users/{userId}/security"

  Note over B,FS: "Phase 2: D3 Recovery Without Custom Token"
  B->>API: "POST /v1/recovery/redeem { recoveryKey, proofChallenge }"
  API->>FS: "Verify HMAC(recoveryKey, pepper[version]), create recoverySession (10m)"
  API-->>B: "200 { sessionToken } (No account existence leak on fail)"
  B->>FB: "signInAnonymously() -> New UID U2"
  FB-->>B: "U2 ID Token"
  B->>API: "POST /v1/recovery/complete { sessionToken, proofVerifier } + U2 ID Token"
  API->>FS: "Tx: Check U2 anon-only & <10m, U->MOVED(to U2), create U2->same userId, revoke key"
  API->>FB: "revokeRefreshTokens(U)"
  API-->>B: "200 { recovered: true } (Zero Firebase credentials returned)"
```

**공격 시나리오 방어 매트릭스**:

| 공격 시나리오 | 기존 D1(custom token) | v3 `D3 + D2 (+ D5)` |
| --- | --- | --- |
| **R1**: 사본 세션이 익명 계정에 공격자 Google 연결 후 로그인 | API 200 우회 성공 | `U` 자격 미발급(`D3`) + 미승인 `sub` 로그인 `401 IDENTITY_NOT_APPROVED`(`D2`)로 차단 |
| **R2**: 사본 세션이 피해자 Google 해제 후 공격자 Google 연결 | API 200 우회 성공 | `U` 자격 미발급(`D3`) + 공격자 `sub` 거절 & 피해자 `REMOVED_OUTSIDE_APP` 감지(`D2`) |
| **R3**: 사본 세션이 Auth 사용자 삭제 | 삭제 200 (서비스 거부) | `U` 자격 미발급(`D3`) + `disabledUserDeletion`(`D5` 적용 가능 시)으로 표면을 최소화 |
| **복구키 vs 기존 승인 Google 충돌** | 불명확 | **Google 소유자 우선(되찾기)**: 승인된 Google 로그인 시 `U2 -> U` 복원 및 `U2` 철회·새 키 요구 |

---

### 4.3 클라이언트 오프라인 Outbox 5대 경계 상태 머신

```mermaid
stateDiagram-v2
  [*] --> PENDING : "Save record (IDBTransaction.oncomplete)"
  PENDING --> SENDING : "Acquire navigator.lock & verify UID + latest /offline-policy"
  SENDING --> PENDING : "App restarted while SENDING -> recover same payload"
  SENDING --> ACKNOWLEDGED : "Server 200/201 OR /receipt == ACKNOWLEDGED"
  SENDING --> RETRY : "Network / 429 / 5xx OR /receipt == UNKNOWN"
  RETRY --> SENDING : "Backoff + jitter & re-verify UID + policy"
  SENDING --> ACTION_REQUIRED : "401 / 409 / policyVersion or contentVersion mismatch"
  RETRY --> ACTION_REQUIRED : "Policy changed before retry"
  ACTION_REQUIRED --> PENDING : "User resolves conflict / re-authenticates"
  ACKNOWLEDGED --> [*]
```

**클라이언트 Outbox 필수 5대 경계 계약**:
1. **`SENDING` 강제 종료 복구**: 앱 재시작(`load()`) 시 남아 있는 `SENDING` 레코드를 버리지 않고 동일 `eventId`/`mutationId`·`payload`로 복구한다. 장 완료 요청은 `/v1/me/chapter-completions/:eventId/receipt`를 먼저 조회해 `ACKNOWLEDGED`면 중복 전송 없이 완료 확정한다.
2. **트랜잭션 완료 커밋**: `IDBRequest.onsuccess`가 아니라 반드시 **`IDBTransaction.oncomplete`** 이후에 UI 저장 완료 및 drain 개시를 허용한다.
3. **계정 전환 경합 차단**: `OutboxRecord`는 `(accountId, firebaseUid)`를 고정 보유하며, `put(SENDING)` 직후와 HTTP 요청 직전 **현재 Firebase Auth UID 일치 여부**를 재검사한다. UI 목록에서도 타 계정의 위치·오류·항목을 완전 격리한다.
4. **다중 탭 단일 Drain**: `navigator.locks.request("pilgrim-outbox-drain", ...)`(미지원 환경은 IndexedDB lease fallback)로 다중 탭 중복 전송을 방지한다.
5. **전송 직전 최신 정책 재검증**: drain 시작 시 `/v1/offline-policy`를 우선 조회해 `policyVersion`·`contentVersion`·허용 범위(`contentCacheAllowed`, `offlineCompletionAllowed`)가 변했으면 `ACTION_REQUIRED`로 전환하고, 정책 조회 실패 시 전송을 보류한다.

---

### 4.4 탈퇴 작업자 (`AccountDeletionService`) 7단계 상태 머신

```mermaid
stateDiagram-v2
  [*] --> LOCKED_DELETING : "POST /v1/me/deletion-requests (user.status=DELETING)"
  LOCKED_DELETING --> REVOKE_CREDENTIALS : "Acquire lease + fencingToken"
  REVOKE_CREDENTIALS --> INVENTORY : "Disable & revoke all tokens"
  INVENTORY --> PURGE_RANKING_LINKS : "Collect all authIdentities (incl. MOVED) & subcollections"
  PURGE_RANKING_LINKS --> PURGE_DATA : "Remove church/ranking contribution & FCM/share links"
  PURGE_DATA --> PURGE_EXTERNAL : "Batch recursive delete user subcollections & security"
  PURGE_EXTERNAL --> DELETE_AUTH_AND_MAPPING : "Purge uploads/exports/search/Archive"
  DELETE_AUTH_AND_MAPPING --> VERIFY : "Delete Firebase Auth users, identities, user doc"
  VERIFY --> COMPLETE : "Verify zero residual docs & write minimal proof"
  REVOKE_CREDENTIALS --> RETRY_WAIT : "Transient failure (attempts < max)"
  PURGE_DATA --> RETRY_WAIT : "Transient failure"
  RETRY_WAIT --> REVOKE_CREDENTIALS : "Scheduler --due / exponential backoff"
  RETRY_WAIT --> FAILED_ALERT : "attempts >= max -> operator alert & --reset"
  COMPLETE --> [*]
```

- **Auth 삭제 이후 완료 확인(`D-08` 연계)**: 6단계에서 Firebase Auth 사용자를 삭제하므로, 요청 접수 시 1회성 비식별 `statusReceiptToken`(해시 저장, 30일 TTL)을 발급해 `GET /v1/deletion-status`로 확인하거나, 접수 시점 안내 후 종료하는 정책 중 `D-08` 결정에 따라 구현한다.

---

## 5. Repository 인터페이스 & API 계약 경계

### 5.1 Repository 추상화 계약 (P11 PostgreSQL 이전 대비)

서비스 계층은 아래 인터페이스만 의존한다. Firestore SDK 타입은 구현체(`Firestore*Repository`) 내부에만 캡슐화된다.

```ts
export interface PageRequest {
  cursor?: string;
  limit: number;
}

export interface PageResult<T> {
  items: T[];
  nextCursor: string | null;
}

export interface AccountRepository {
  resolveOrCreateByFirebaseUid(input: {
    firebaseUid: string;
    provider: string;
    ageBand: string;
    consents: ConsentSnapshot;
  }): Promise<{ userId: string; created: boolean }>;

  getUserById(userId: string): Promise<UserDto | null>;

  rebindIdentityD3(input: {
    sessionId: string;
    proofVerifier: string;
    newFirebaseUid: string;
    authTimeSec: number;
  }): Promise<{ userId: string; previousUid: string }>;

  approveIdentityD2(input: {
    userId: string;
    providerId: 'google.com';
    providerUid: string;
    via: 'LINK' | 'SIGN_IN';
  }): Promise<void>;
}

export interface ReadingRepository {
  createSession(input: CreateSessionInput): Promise<ReadingSessionDto>;

  commitCompletion(input: ValidatedCompletionInput): Promise<CompletionResultDto>;

  getCompletionReceipt(
    userId: string,
    eventId: string,
  ): Promise<{ status: 'ACKNOWLEDGED' | 'UNKNOWN'; savedResponse?: CompletionResultDto }>;

  getProgress(userId: string, pilgrimageId: string): Promise<ProgressDto>;

  upsertPosition(input: {
    userId: string;
    scope: string;
    expectedRevision: number;
    position: ReadingPositionInput;
  }): Promise<{ status: 'UPDATED'; position: ReadingPositionDto } | { status: 'CONFLICT'; current: ReadingPositionDto }>;
}

export interface HighlightRepository {
  list(input: {
    userId: string;
    sort: 'RECENT' | 'CANONICAL';
    filters: HighlightFilter;
    page: PageRequest;
  }): Promise<PageResult<HighlightDto>>;

  upsertWithRevision(input: {
    userId: string;
    highlightId: string;
    expectedRevision: number | null;
    payload: HighlightMutationInput;
  }): Promise<{ status: 'OK'; item: HighlightDto } | { status: 'CONFLICT'; current: HighlightDto }>;

  softDelete(input: {
    userId: string;
    highlightId: string;
    expectedRevision: number;
    deletedAt: string;
  }): Promise<{ status: 'DELETED'; revision: number } | { status: 'CONFLICT'; current: HighlightDto }>;
}

export interface DeletionJobRepository {
  enqueueDeletion(userId: string, requestedAt: string): Promise<DeletionJobDto>;
  acquireDueLease(workerId: string, nowIso: string, leaseMs: number): Promise<DeletionJobLease | null>;
  advanceCheckpoint(lease: DeletionJobLease, nextStep: DeletionStep, statePatch: Record<string, unknown>): Promise<void>;
}

export interface BibleDeliveryService {
  getChapter(input: {
    translationId: string;
    contentVersion: string;
    bookId: string;
    chapter: number;
    requesterUserId?: string;
  }): Promise<ChapterDocumentDto>;
}
```

### 5.2 API 공통 보안 미들웨어 체인 & 엔드포인트 계약표

**공통 보안 처리 순서**:
`TLS` → `요청 크기 상한` → `분산 Rate Limit (IP/Endpoint/Account)` → `Firebase ID Token 검증` → `App Check 검증` → `authIdentities → 내부 userId 해석 & User status(DELETING 차단) 확인` → `D2 google.com sub 승인 확인` → `Zod Schema 검증` → `소유권 및 도메인 규칙 검증`

| Method & Path | 인증 · App Check | Idempotency / Revision | Rate Limit (분당 기본안) | 주요 응답 / 오류 |
| --- | --- | --- | --- | --- |
| `GET /healthz`, `/readyz`, `/v1/release-status` | 공개 | - | IP 버킷 | `200`, `503` |
| `GET /v1/bible/catalog`, `/v1/bible/:version/:book/:chapter` | 공개(`PUBLIC`) / 인증(`LICENSED`) | ETag / `contentVersion` | IP·계정 버킷 | `200`, `304`, `403`, `404` |
| `GET /v1/onboarding-policy`, `/v1/offline-policy`, `/v1/catalog/items` | 공개/앱 | `policyVersion` | IP 버킷 | `200` |
| `POST /v1/me` | ID Token + App Check | `firebaseUid` 멱등 생성 | 계정/IP 10 | `201`/`200`, `400`, `403` |
| `GET /v1/me` | ID Token + App Check | - | 계정 60 | `200`, `401`, `403(DELETING)` |
| `POST /v1/me/identity/approve` | 신뢰 세션 + App Check | `providerUid(sub)` 멱등 | 계정 10 | `200`, `401`, `409` |
| `POST /v1/recovery/redeem` | App Check (비인증 허용) | `proofChallenge` 1회성 | IP/주소 해시 엄격 제한 | `200 { sessionToken }`, `400` (존재 비누설) |
| `POST /v1/recovery/complete` | `U2` ID Token + App Check | `sessionToken + proofVerifier` | IP/세션 엄격 제한 | `200 { recovered: true }`, `401`, `409` |
| `POST /v1/me/recovery-key/rotate` | 최근 재인증 + App Check | 기존 키 폐기와 원자 처리 | 계정 5 | `201 { recoveryKey }` (1회만 반환) |
| `POST /v1/reading-sessions` | ID Token + App Check | - | 계정 30 | `201`, `400`, `403` |
| `POST /v1/chapter-completions` | ID Token + App Check | `eventId` + `pilgrimageId+unit` | 계정 150 | `201`, `200(ALREADY_COMPLETED)`, `409` |
| `GET /v1/me/chapter-completions/:eventId/receipt` | ID Token + App Check | 본인 소유 `eventId`만 | 계정 120 | `200 { ACKNOWLEDGED \| UNKNOWN }` |
| `GET /v1/me/progress`, `/books`, `/inventory` | ID Token + App Check | - | 계정 60 | `200` |
| `GET`, `PUT /v1/me/reading-position` | ID Token + App Check | `expectedRevision` | 계정 120 | `200`, `409 SYNC_CONFLICT` |
| `GET`, `PUT`, `DELETE /v1/me/highlights/:id` | ID Token + App Check | `mutationId` + `revision` | 계정 60 | `200(DELETED)`, `409 SYNC_CONFLICT` |
| `PATCH /v1/me/church` | ID Token + App Check | 30일 변경 제한 검증 | 계정 10 | `200`, `409` |
| `GET /v1/rankings/{seasonId}` | 공개/인증 (정책 따름) | Cursor + Cache | IP/계정 60 | `200` (최소 공개 DTO만) |
| `POST /v1/me/deletion-requests` | 최근 재인증 + App Check | 동일 `jobId` 반환 | 계정 5 | `202 { jobId, statusToken? }` |
| `POST/GET /v1/admin/*` | 별도 Admin App + MFA + Allowlist | `requestId` + `approvalId` | 관리자 엄격 제한 | `200`, `401`, `403` (+ `auditLogs`) |

**표준 오류 응답 규격**:
```json
{
  "error": {
    "code": "SYNC_CONFLICT",
    "message": "다른 기기의 변경을 확인해 주세요.",
    "requestId": "opaque-request-id",
    "retryable": false
  }
}
```
- 상태 코드 규칙: `400` 형식/검증 오류, `401` 재인증 또는 `IDENTITY_NOT_APPROVED`, `403` 권한·동의·`DELETING` 상태, `409` `SYNC_CONFLICT` / `IDEMPOTENCY_CONFLICT`, `429` 속도 제한(`Retry-After` 헤더 필수), `503` `STORAGE_RETRY_REQUIRED`(클라이언트 지수 backoff + jitter).

---

## 6. 단계별 자동 검증 매트릭스 & 다음 설계도 안내

| 검증 대상 | 담당 계층 | 필수 통과 시나리오 |
| --- | --- | --- |
| **KRV1961 예외 절** | `bible-core` + Validator | 66권·1,189장·31,081 항목(병합 절 19, `(없음)` 13) 오류 0건, UTF-16 surrogate pair 경계 거부 |
| **장 완료 트랜잭션** | Emulator + API 통합 | 동일 장 100회 동시 요청 시 완료·보상 1회 반영, 동일 `eventId` 다른 payload `409`, 동기 잔디 반영 |
| **계정 복구 `D3+D2`** | Emulator + API 통합 | Custom token 전면 거부, `U → MOVED(U2)` 후 `U` refresh token 철회, R1/R2 미승인 `sub` `401`, Google 되찾기 |
| **Outbox 5대 경계** | Vitest + Playwright + Emulator | `SENDING` 강제 종료 복구(`/receipt`), `oncomplete` 커밋, `put` 지연 중 A→B 계정 전환 UID 차단, 다중 탭, 정책 변경 `ACTION_REQUIRED` |
| **하이라이트 정렬** | Emulator + Index 테스트 | 최신순/성경순 정렬, 필터 조합 시 빈 페이지+`nextCursor` 없음, tombstone 삭제 후 재전송 부활 차단 |
| **탈퇴 작업자 & 로테이션** | Emulator + Worker CLI | 7단계 중단 후 재개, lease fencing token 경합 차단, `pepperKeyVersion` 구버전 키 검증 호환 |

> **다음 설계도**: [02-ux-and-pixelcore-world-design.md](./02-ux-and-pixelcore-world-design.md) — 5개 화면(`홈/순례/말씀/가방/나`) 여정 동선, 이탈 복귀 UX(`§19A`), 천로역정 순례 지도 거점, 1차 장비 카탈로그, `pixelcore`(WebGL2) 렌더링·폴백 설계.
