# THE PILGRIM 최종 개발 지시서 v3

> **DEVELOPMENT DIRECTIVE / VERSION 3 (Clean Reboot 기준서)**  
> **말씀을 따라 걷는 성경 통독 순례 서비스**  
> **성경이 콘텐츠이고, 게임은 동기부여다. 사용자의 신앙을 점수화하지 않는다. 중단한 사용자도 언제든 다시 걸을 수 있다.**

- **작성 기준일**: 2026년 12월 8일 (원본 v2: 2026년 9월 20일 + v2.1 보완안 통합)
- **대상**: 프로젝트 운영자 / 개발 에이전트(Antigravity · Claude · Codex 등 공통)
- **기술·영역**: 한국어 | React 19 · TypeScript · Firebase · Cloud Run · Node.js 24 LTS | 제품 · 데이터 무결성 · 계정 · 운영 · 보안 · 테스트
- **문서 상태**: v2의 확정 원칙(본문 무결성·신앙 비점수화·기록 보존·단일 관리자)은 그대로 유지한다. v3에서 새로 추가·개정된 항목 및 [부록 A. 운영자 단일 의사결정표](#부록-a-운영자-단일-의사결정표-d-01--d-10)는 **운영자 검토·서명 전까지 초안(승인 대기)**으로 관리한다.

---

## 목차

- [01 프로젝트 목표와 문서 적용 원칙](#01-프로젝트-목표와-문서-적용-원칙)
- [02 MVP 범위와 단계별 출시 계획](#02-mvp-범위와-단계별-출시-계획)
- [03 프론트엔드 기술과 상태 관리](#03-프론트엔드-기술과-상태-관리)
- [04 백엔드와 시스템 경계](#04-백엔드와-시스템-경계)
- [05 Monorepo와 dev/prod 분리](#05-monorepo와-devprod-분리)
- [06 Canon / Translation / Versification 분리](#06-canon--translation--versification-분리)
- [07 KRV1961 원본 확보와 라이선스](#07-krv1961-원본-확보와-라이선스)
- [08 성경 DB 할루시네이션 방지 규칙](#08-성경-db-할루시네이션-방지-규칙)
- [09 본문 발행·변경이력·전달 정책](#09-본문-발행변경이력전달-정책)
- [10 익명 인증·내부 userId·온보딩](#10-익명-인증내부-userid온보딩)
- [11 PIN·복구키·계정 복구](#11-pin복구키계정-복구)
- [12 핵심 스키마 I: 사용자·읽기·진행](#12-핵심-스키마-i-사용자읽기진행)
- [13 핵심 스키마 II: 개인 기록·교회·랭킹](#13-핵심-스키마-ii-개인-기록교회랭킹)
- [14 장 완료·idempotency·서버 트랜잭션](#14-장-완료idempotency서버-트랜잭션)
- [15 API 계약·검증·남용 방지](#15-api-계약검증남용-방지)
- [16 Reader·페이지 위치·반응형 설계](#16-reader페이지-위치반응형-설계)
- [17 PWA·IndexedDB·오프라인 동기화](#17-pwaindexeddb오프라인-동기화)
- [18 진행률·순례 지도·장비·반복 통독](#18-진행률순례-지도장비반복-통독)
- [18A [신규] 픽셀 RPG 비주얼·세계관·연출 명세](#18a-신규-픽셀-rpg-비주얼세계관연출-명세)
- [19 잔디·스트릭·하이라이트 모아보기](#19-잔디스트릭하이라이트-모아보기)
- [19A [신규] 이탈 복귀 UX ("중단 후 다시 걷기")](#19a-신규-이탈-복귀-ux-중단-후-다시-걷기)
- [20 교회 선택·공동 랭킹·조작 방지](#20-교회-선택공동-랭킹조작-방지)
- [21 공유카드·후원·알림·Analytics](#21-공유카드후원알림analytics)
- [22 개인정보·민감정보·미성년자 정책](#22-개인정보민감정보미성년자-정책)
- [23 AccountDeletionService와 데이터 권리](#23-accountdeletionservice와-데이터-권리)
- [24 단일 관리자·보안·감사·장애 대응](#24-단일-관리자보안감사장애-대응)
- [24A [신규] 시크릿·키 로테이션 및 IaC](#24a-신규-시크릿키-로테이션-및-iac)
- [24B [신규] 1인 운영자 고객지원(CS)·정정·이의제기 체계](#24b-신규-1인-운영자-고객지원cs정정이의제기-체계)
- [25 비용·성능·5천 명 운영 기준](#25-비용성능5천-명-운영-기준)
- [26 PITR·예약백업·Export·복구훈련](#26-pitr예약백업export복구훈련)
- [27 20만 명 확장·DB 이전·Archive](#27-20만-명-확장db-이전archive)
- [28 테스트 전략과 실제 기기 매트릭스](#28-테스트-전략과-실제-기기-매트릭스)
- [29 실행 순서·완료 조건·Beta 성공지표](#29-실행-순서완료-조건beta-성공지표)
- [30 에이전트 공통 작업 규칙·최종 게이트](#30-에이전트-공통-작업-규칙최종-게이트)
- [31 공식 근거·확인 기록 I](#31-공식-근거확인-기록-i)
- [32 공식 근거·확인 기록 II](#32-공식-근거확인-기록-ii)
- [부록 A. 운영자 단일 의사결정표 (`D-01 ~ D-10`)](#부록-a-운영자-단일-의사결정표-d-01--d-10)

> 읽는 순서: 1~5절로 범위와 구조를 확인한 뒤 29절 실행 계획을 따른다. 각 단계의 상세 계약은 관련 섹션에서 확인한다.

---

## 01 프로젝트 목표와 문서 적용 원칙

### 1.1 제품의 목적

THE PILGRIM은 ‘말씀을 따라 걷는 성경 통독 순례 서비스’다. 성경을 펼치고 한 장을 읽는 행동이 순례자의 이동, 말씀 잔디, 책 완독 장비, 다음 순례로 이어지도록 만든다. 첫 운영 목표는 사용자 약 5천 명이며, 20만 명까지 성장할 때도 기록과 계정을 안전하게 유지한다.

> 성경이 콘텐츠이고, 게임은 동기부여다. 사용자의 신앙을 점수화하지 않는다. 중단한 사용자도 언제든 다시 걸을 수 있다.

### 1.2 변경할 수 없는 제품 원칙

- 성경 본문은 승인된 원본을 그대로 표시한다. 쉬운 읽기 방식도 본문을 의역하거나 축약하지 않는다.
- Reader의 가독성과 사용자 기록의 무결성을 게임 연출보다 우선한다. 게임 화면의 단순 ‘읽었음’ 체크만으로 진행을 올리지 않는다.
- 개인 랭킹, 신앙 점수, PvP, 가챠, 유료 장비, 후원자 점수 혜택을 만들지 않는다.
- 교회와 랭킹 참여는 선택이다. 혼자 읽는 사용자에게 같은 핵심 기능을 제공한다.
- 하이라이트는 개인 기록이며 보상과 분리한다. 개인 기도제목은 수집하지 않는다.

### 1.3 이 문서의 지위

이 문서는 v2 최종 개발 지시서(2026-09-20)에 실무 검증 과정에서 도출된 v2.1 개정·보완·신규 요구사항을 통합한 **v3 클린 리부트 개발 기준서**다. 초기 대화의 개인·소그룹 랭킹, 교회 관리자, 기도제목 수집 제안은 대체된 상태를 유지하며, 기존 72개 Phase는 단계 P0~P11로 편제한다.

| 구분 | 의미와 적용 |
| --- | --- |
| 확정 원칙 | 요청한 기술 스택, 본문 무결성, 기록 보존, 단일 관리자 등. 변경 시 결정 기록 필수 |
| 구현 기본안 | 충돌 처리, 이벤트 키, API 등 개발 가능한 기준. 동등한 안전성을 입증하면 변경 가능 |
| 베타 조정값 | 시간 기준, 랭킹 가중치, 참여자 임계값, KPI 목표. 설정 버전으로 관리 |
| 출시 승인 항목 | 원본 파일 권리, 개인정보 문구, 보관 기간, 후원 계약, 의사결정표 D-01~D-10 등 실제 증빙·승인이 필요한 사항 |

### 1.4 문서 사용법

P0부터 순서대로 구현하고 각 단계의 완료 조건과 해당 상세 섹션을 함께 확인한다. 코드 예시는 계약·알고리즘 설명용이며 완성된 운영 코드가 아니다. 예시 ID·해시·수치는 실데이터로 오인하지 않는다. 외부 사실은 v2 기준일(2026-09-20) 및 v3 개정일(2026-12-08) 확인 기준이며 착수·출시 시점에 재확인한다.

---

## 02 MVP 범위와 단계별 출시 계획

### 2.1 MVP는 핵심 경험을 안전하게 검증하는 버전

MVP(Minimum Viable Product)는 최소 기능 제품이다. ‘읽을수록 순례가 진행되는 경험이 꾸준한 통독에 도움이 되는가’를 검증한다. 보안·복구·삭제·본문 검증은 축소하지 않는다.

| 단계 | 구현 범위 | 통과 조건 |
| --- | --- | --- |
| MVP / Beta 1 | 튜토리얼, 연령·동의, 익명 계정, 소셜연결·복구키(`D3+D2`), PIN, KRV1961 Reader, 장 완료, 책·전체 진행률, 지도, 잔디, 기본 장비, 하이라이트, 교회 선택, 오프라인 기본 동기화 | 본문 검증·기록 중복 방지·복구·삭제·백업 검수 완료. 10~30명 Reader 사용성 점검 |
| Beta 2 | 50~100명, 다중 기기·오프라인 안정화, 접근성·복귀 경험 개선 | 동기화 손실 0건을 목표로 재현 시험 통과. 비용과 7일 유지율 측정 |
| Beta 3 | 500~1,000명, 교회 랭킹, 공유카드, 반복 통독, 장비 강화·초월 | 랭킹 조작·재식별 위험 시험, 회차 전환·중복 보상 시험, 정책 승인 |
| 정식 1차 | 약 5,000명 운영, 비용·지연·장애 대응, 정기 복구훈련 | 운영 대시보드, 비상복구, 지원 창구와 롤백 준비 |
| 후속 확장 | 추가 번역본, 검증된 도움말, 오디오, Archive, 필요 시 DB 이전 | 별도 라이선스·품질·비용 검토 후 단계적 적용 |

### 2.2 MVP에서 제외할 항목

AI 성경 설명, 자유 생성 해설, TTS·오디오, 원어 분석, 채팅·게시판, 광고, 개인 순위는 제외한다. ‘첫걸음 / 말씀길 / 깊은길’ 데이터 구조는 마련하되 승인 자료가 없는 도움말 선택지는 공개하지 않는다. 기본 읽기 방식은 말씀길이다.

### 2.3 제품 화면과 디자인

주 메뉴는 **홈 / 순례 / 말씀 / 가방 / 나**다. 홈은 오늘 읽기(및 장기 중단 시 복귀 카드), 현재 책 진행률, 전체 순례, 지도, 잔디, 다음 보상 순으로 읽기 행동을 강조한다. 교회 공동 목표는 참여자에게만 표시한다.

모던 UI 약 70%, 픽셀 RPG 약 30%를 시각 방향으로 삼는다. 본문·설정·통계는 명확한 글꼴과 여백, 지도·캐릭터·장비·홈 풍경은 픽셀 아트(정적 SVG 또는 [18A절](#18a-신규-픽셀-rpg-비주얼세계관연출-명세) 규칙을 준수한 WebGL2 `pixelcore`)를 사용한다. 자산의 저작권·폰트 라이선스도 관리한다. 천로역정 모티프 사용 시 현대 번역문·삽화·기존 게임 자산을 무단 복제하지 않는다.

---

## 03 프론트엔드 기술과 상태 관리

| 계층 | 확정 기술 / 패키지 | 적용 규칙 |
| --- | --- | --- |
| UI·언어 | React 19, react-dom, TypeScript | strict 사용, 기능별 컴포넌트·훅 분리 |
| 빌드·라우팅 | Vite, @vitejs/plugin-react, React Router | react-ts 기반, 경로별 지연 로딩·오류 경계 |
| 서버 상태 | @tanstack/react-query | user/progress/inventory/ranking 캐시와 mutation |
| UI 상태 | Zustand | 서랍·모달·Reader 도구 등 일시 상태만 |
| 검증 | Zod | API 입력·출력·로컬 저장 데이터 검증 |
| 스타일 | Tailwind CSS 4, @tailwindcss/vite | 디자인 토큰·Container Query·테마 |
| 연출·아이콘 | Motion(`motion/react`), lucide-react | 장 완료·지도 연출, reduced-motion 준수 |
| 픽셀 엔진 (선택) | `pixelcore` (WebGL2) 또는 SVG 스프라이트 | 홈·지도·가방 전용, Reader 제외, 폴백·성능 예산 준수([18A절](#18a-신규-픽셀-rpg-비주얼세계관연출-명세)) |
| 인증·앱 검증 | Firebase Web SDK | Auth·App Check 전용, 도메인 데이터는 API 경유. 초기 비로그인 화면에서는 지연 로딩([25.3절](#253-성능-기본안과-관찰)) |
| 설치·오프라인 | vite-plugin-pwa / Workbox, IndexedDB / idb | 앱 셸, 허용 본문 캐시, outbox·동기화 상태 |
| 검증 도구 | Vitest, RTL, jest-dom, Playwright | 단위·컴포넌트·E2E 역할 분리 |

### 3.1 상태의 단일 책임

서버에서 승인한 진행률을 Zustand에 다시 복제하지 않는다. TanStack Query 키에는 `userId`·순례·필요한 버전을 포함하고 계정 전환 시 개인 캐시를 삭제한다. IndexedDB의 미전송 기록은 서버 확정값과 분리해 ‘동기화 대기’로 표시한다. 사용자에게 확정 보상을 미리 지급하지 않는다.

### 3.2 버전 고정과 브라우저 기준

정확한 마이너·패치 버전은 설치 시 호환성 시험 후 `package.json`과 `pnpm-lock.yaml`에 고정한다. ‘항상 latest’ 설치와 검증 없는 메이저 갱신을 금지한다. Vite의 Node 요구 조건과 모든 패키지의 React 19 호환성을 CI에서 확인한다.[S2]

Tailwind CSS 4는 현대 브라우저를 전제로 한다. 공식 기준인 **Safari 16.4+, Chrome 111+, Firefox 128+**를 최소 검토선으로 사용하고 실제 채택 버전의 요구 사항을 재확인한다. 지원하지 않는 구형 환경에 ‘모든 모바일 호환’을 약속하지 않는다.[S3]

### 3.3 접근성 기본값

Semantic HTML, 키보드 이동, 보이는 포커스, 스크린리더 레이블, 200% 확대, 충분한 대비를 적용한다. 상태는 색뿐 아니라 텍스트·아이콘으로 표현한다. 본문 크기·줄간격·굵기·다크모드·고대비·동작 줄이기를 지원한다.

---

## 04 백엔드와 시스템 경계

| 계층 | 기술 | 책임 |
| --- | --- | --- |
| API | **Node.js 24 Active LTS**, TypeScript, Hono, `@hono/node-server` | 인증·요청 검증·도메인 서비스 제공 |
| 실행 | Google Cloud Run | 컨테이너 배포, 서비스 계정, 확장 제한 |
| 인증 검증 | Firebase Admin SDK | ID Token·App Check 검증, 사용자 상태·권한 검사, 공급자 `sub` 검증 |
| 개인 데이터 | Cloud Firestore (**Standard 에디션, 서울 `asia-northeast3` 고정**) | 사용자·이벤트·진행도·하이라이트·보상 |
| 정적 자산 | Cloud Storage + Firebase Hosting 또는 Cloud CDN | 버전별 본문 JSON, 지도·장비 자산 |
| 검증·로그 | Zod, Pino / Cloud Structured Logging | 계약 검증, 구조화·민감정보 제거 로그 |
| 개발·운영 | Firebase Emulator Suite, Secret Manager | 로컬 통합 검증, 비밀 관리 |

### 4.1 데이터 흐름

```text
React PWA -> API Client -> Hono route -> Service
                                         -> Repository -> Firestore
                                         -> BibleDeliveryService -> 승인된 Storage/CDN
Firebase Auth -> ID Token -> 내부 userId 해석
관리자 앱 -> MFA 확인 -> Admin API -> 승인·감사 로그
```

컴포넌트와 도메인 서비스에서 Firestore SDK를 직접 호출하지 않는다. 라우트는 요청/응답, 서비스는 업무 규칙, Repository는 저장소 접근을 담당한다. Realtime Database는 도입하지 않는다. 정적 성경 본문은 절마다 Firestore 문서로 제공하지 않고 장 단위로 전달한다.

### 4.2 서버 권한이 최종 기준

Firebase Admin SDK의 DB 접근은 Security Rules에 의존하지 않는다. 따라서 모든 서비스에서 `userId` 소유권, 정지·삭제 상태, 역할을 직접 검증하고 IAM을 최소화한다. 프론트의 관리자 메뉴 숨김이나 App Check 통과만으로 권한을 부여하지 않는다. 클라이언트 직접 Firestore/Storage 접근은 Rules에서 `deny-all`로 유지한다.

### 4.3 런타임 유지보수 (v3 개정)

v2 작성 당시(2026-09-20) 기준이었던 Node.js 22 Maintenance LTS는 공식 지원 종료(`2027-04-30`)까지 기간이 얼마 남지 않았다.[S1] 따라서 **v3에서는 Node.js 24 Active LTS(로컬 기준 `v24.x`)를 기본 운영 런타임으로 상향**한다. P8 운영 인프라 및 Cloud Run 컨테이너 이미지를 구성하기 전에 모든 의존성·네이티브 모듈·Docker 베이스 이미지의 Node 24 호환성을 검증하고, 실제 배포 시 보안 패치 버전과 이미지 digest를 기록한다.

Hono의 Node 어댑터를 사용하고 Cloud Run의 `PORT`, 종료 신호(`SIGTERM`/`SIGINT`), 상태 검사(`/healthz`, `/readyz`), 요청 시간 제한을 처리한다. 인메모리 상태를 계정·중복 방지·분산 Rate Limit의 최종 저장소로 사용하지 않는다.[S4]

---

## 05 Monorepo와 dev/prod 분리

```text
the-pilgrim-v3/
  apps/        web/ admin/ api/
  packages/    types/ schemas/ bible-core/ game-core/
               ui/ config/
  data/        canons/ translations/ seed/
               source/ normalized/ generated/
  scripts/     import-bible/ validate-bible/ migration/
  tests/       integration/ e2e/ fixtures/
  docs/        adr/ runbooks/ licenses/ api/ policies/
  infra/       firestore.rules storage.rules firestore.indexes.json iac/
  pnpm-workspace.yaml
  pnpm-lock.yaml
```

### 5.1 저장소 규칙 및 Git 선행 게이트

`pnpm workspace`를 사용한다. `main`은 운영 배포 가능 상태, `develop`은 통합 개발, `feature/*`와 `fix/*`는 작업 단위다. 공유 패키지는 순환 의존을 금지한다. `types`는 Zod 계약에서 유도해 이중 정의를 줄이고 `game-core`는 외부 I/O 없는 순수 계산을 우선한다.

**[v3 추가] Git 초기화 및 제외 검증 게이트**: 새 프로젝트 시작 시점에 Git 저장소를 `main` 브랜치로 초기화하되, **최초 커밋 전 `.gitignore`가 비밀정보(`.env*`, 서비스 계정 키, 복구 비밀), 대용량/비공개 원본 성경(`data/source/`, `data/normalized/`, `data/generated/`), 임시 로그(`tmp/`, `*.log`)를 확실히 차단하는지 검증**한다.

원본 성경 파일은 읽기 전용으로 취급한다. 라이선스가 공개를 허용하지 않으면 Git 저장소에 넣지 않고 보호된 버킷의 불변 파일을 manifest로 참조한다. 테스트 fixture는 승인된 소량 본문 또는 ‘테스트 문장’으로 표시한 비성경 합성 데이터를 사용한다.

### 5.2 환경 분리

| 대상 | 개발 | 운영 |
| --- | --- | --- |
| 프로젝트 | `the-pilgrim-4639a` (개발 검증용) / 로컬 `demo-the-pilgrim` Emulator | `the-pilgrim-prod` (별도 생성, Blaze 전제, Standard/`asia-northeast3`) |
| 자원 | 별도 Auth·Firestore·Storage·Cloud Run | 개발과 별도 IAM·버킷·도메인·Secret |
| 데이터 | 합성·비식별 fixture | 실제 사용자 데이터. 개발로 무단 복제 금지 |
| App Check | Emulator·제한된 debug 설정 (토큰 혼용 금지) | Enforcement, debug token 금지 |
| 배포 | CI 자동 검증 | 보호된 배포 단계, 롤백 가능한 artifact |

추가 `staging`은 별도 프로젝트를 권장한다. `.env.development`/`.env.production`은 환경 선택용이며 비밀은 Secret Manager에 둔다. `VITE_*` 값은 사용자에게 노출되는 값이다. Firebase 공개 구성값을 서버 비밀처럼 오해하지 말고 Admin credential·복구 비밀·서명키는 절대 포함하지 않는다.

### 5.3 CI 완료 조건

- frozen lockfile 설치(`pnpm install --frozen-lockfile`), `typecheck`, `lint`, 관련 단위·통합 테스트, `web`/`admin`/`api` `build` 통과.
- `prod` `projectId`를 사용한 테스트·seed를 차단하고 Rules·index·migration 차이를 검토한다.
- 배포 artifact, Git SHA, `schemaVersion`, `contentVersion`, 설정 버전을 기록한다.

---

## 06 Canon / Translation / Versification 분리

### 6.1 네 가지 독립 모델

| 모델 | 책임 | 핵심 필드 |
| --- | --- | --- |
| Canon | 정경의 책 목록과 순서 | `id`, `version`, `books[bookId, order, testament]` |
| Versification | 장·절 구분과 번호 체계 | `id`, `version`, `chapters`, `verseIds`, `omissions`, `mappings` |
| Translation | 번역문·원본·라이선스 | `id`, `language`, `canonId`, `versificationId`, `contentVersion`, `license` |
| User Progress | 순례 기준으로 완료한 단위 | `userId`, `pilgrimageId`, `canonVersion`, `progressSchemeId`, 완료 집합 |

첫 정경은 `PROTESTANT_66`, 첫 번역본은 `KRV1961`이다. Canon과 검증된 기준 절 체계로 최초 66권·1,189장을 확인하되 숫자를 UI·보상 코드에 반복 하드코딩하지 않는다. 총 장 수는 해당 순례가 고정한 `progressScheme`에서 계산한다.

### 6.2 식별자와 번역본 변경 (병합 절·생략 절 실측 규격 보완)

`bookId`는 `GEN`, `EXO`, `REV`와 같은 안정 ID를 사용한다. `GEN.1` 또는 `GEN.1.1`만으로 모든 번역본의 동일 범위를 단정하지 않는다. 실제 본문 키는 `translationId + contentVersion + versificationId + bookId + chapter + verseId` 조합으로 해석한다.

**[v3 보완 — 공식 본문 예외 절 규격]**: 대한성서공회 공식 개역한글(`HAN`) 전수 대조에서 확인된 **66권·1,189장·31,081개 본문 항목(31,102개 절 번호), 공식 병합 절 19개, `(없음)` 표기 절 13개**를 `Versification` 표준 규격에 반영한다.

- `verseId`는 단일 숫자(`"17"`)뿐 아니라 **공식 병합 표기(예: 신 6:18–19 → `"18-19"`)**를 정식 ID로 허용하며, 병합 절을 임의로 쪼개 숫자를 맞추지 않는다.
- `(없음)`으로 표기된 생략 절 13개는 `omissions` 및 절 메타로 보존하되, 본문 텍스트 선택·하이라이트 생성 대상에서 제외(또는 비활성) 처리한다.

같은 장 체계의 번역본 전환은 진행도를 유지한다. 다른 절 체계는 검수·승인된 매핑만 사용한다. 장 분할·병합 또는 정경 차이가 있는 번역본을 번호 일치만으로 자동 인정하지 않는다. 매핑이 없으면 개인 열람은 허용 범위에서 제공하되 해당 순례 진행 반영은 보류하고 안내한다.

### 6.3 최소 타입 예시

```ts
type SchemaVersion = 1;

interface Translation {
  id: string;
  canonId: string;
  versificationId: string;
  contentVersion: string;
  schemaVersion: SchemaVersion;
  sourceManifestId: string;
  licensePolicyId: string;
  deliveryPolicy: 'PUBLIC' | 'LICENSED' | 'RESTRICTED';
}

interface Pilgrimage {
  id: string;
  number: number;
  canonId: string;
  canonVersion: string;
  progressSchemeId: string;
  status: 'ACTIVE' | 'COMPLETED';
  startedAt: string;
  completedAt?: string;
}
```

`Book` 타입과 유효한 ID 집합은 검증된 데이터에서 생성한다. `schemaVersion`은 데이터 모양, `contentVersion`은 본문 내용, `configVersion`은 보상·랭킹 정책을 나타내며 서로 대체하지 않는다.

---

## 07 KRV1961 원본 확보와 라이선스

### 7.1 최초 번역본 전략

최초 배포는 성경전서 개역한글판(1961), 내부 ID `KRV1961`로 시작한다. 대한성서공회 FAQ는 저작재산권 보호기간 경과로 저작권료 없이 사용할 수 있다고 안내하면서 성명표시권·동일성유지권 준수를 요구한다.[S5]

이 안내가 인터넷의 모든 성경 파일·사이트·DB의 재배포 권리를 보장하는 것은 아니다. 실제 데이터 파일의 제공자, 취득 경로, 편집물·주석·데이터베이스 이용 조건, 재배포·오프라인·공유 허용 범위를 별도로 확인해야 한다. 현재 지시서 자체는 실제 원본 확보나 최종 발행 승인을 대신 증명하지 않으므로, 기존 공식 `HAN` 수집·대조 증빙과 별도 발행 검수 기록을 반드시 연결해 관리한다.

### 7.2 출처 manifest 필수 항목

```json
{
  "translationId": "KRV1961",
  "sourceManifestId": "assigned-by-import-pipeline",
  "provider": "verified-provider-name",
  "acquiredAt": "ISO-8601",
  "sourceUri": "protected-source-reference",
  "originalFileHash": "actual-sha256",
  "licenseReference": "approved-evidence-id",
  "parserVersion": "git-sha",
  "encoding": "UTF-8",
  "approvalStatus": "REVIEW_REQUIRED"
}
```

위 값은 필드 예시다. 실제 공급자·해시·취득일을 추측해 채우지 않는다. 원본이 없으면 원본 확보 작업을 미완료로 보고하고 본문 없는 구조 개발까지만 진행한다.

### 7.3 기능별 권리 행렬

`readerAllowed`, `offlineAllowed`, `searchAllowed`, `highlightAllowed`, `quoteShareAllowed`, `audioAllowed`를 각각 관리한다. 계약 증빙, 필수 저작권 문구(예: *성경전서 개역한글판 · 대한성서공회 공식 본문*), 인용 한도, 허용 지역, 시작·만료일, 캐시 보유 기간, 철회 시 처리 방침을 함께 기록한다. 허가를 모르면 `false`로 처리한다.

### 7.4 출판 승인 체크리스트

- [ ] 웹 크롤링·임의 GitHub 파일을 승인 원본으로 간주하지 않았다.
- [ ] 번역명·연도·권리 표시가 Reader, 다운로드 안내, 공유카드에 반영된다.
- [ ] 데이터셋 권리와 본문 권리를 각각 확인했고 증빙을 보관했다.
- [ ] 추가 번역본은 독립 `contentVersion`·검증·라이선스 심사 후 공개한다.
- [ ] 오디오·TTS·주석은 본문 사용 가능 여부와 별도로 승인한다.

---

## 08 성경 DB 할루시네이션 방지 규칙

### 8.1 AI 역할 제한

AI는 구조 설계, Import Script, Validator, 누락·중복 탐지, 체크섬 비교, 형식 변환, 검수 보고서만 수행한다. 기억·추론으로 본문을 생성하거나 수정하지 않는다. 원본에 없는 데이터는 실패이며, 앞뒤 문맥이나 다른 번역본으로 메우지 않는다.

### 8.2 금지 변환과 예외 처리

맞춤법·띄어쓰기·문장부호·인명·고어·존댓말·절 번호를 자동 교정하지 않는다. 원본 파일은 변경하지 않고 파싱·구조 변환 결과를 별도 경로에 쓴다. 인코딩 변환·HTML DOM 태그 분리 등 필요한 변환도 명세(`official-dom.mjs` 등)와 전후 비교를 남긴다. 본문에 무조건 `trim`, Unicode normalize, 연속 공백 축약을 적용하지 않는다.

| 발견 상태 | 필수 처리 |
| --- | --- |
| 원본 절·장 누락, 중복 ID | `IMPORT_FAILED`. 공개·배포 중단 |
| 본문 오류 의심, 예외 표기 | `REVIEW_REQUIRED`. 원본 제공자 증빙과 관리자 승인 필요 |
| 정당한 절 생략·병합 | 승인된 `Versification` 예외와 대조. 임의 절 생성 금지 |
| 번역본 혼입·원본 해시 변경 | 격리 후 조사. 기존 공개본 유지 |

### 8.3 검증 파이프라인

원본 수신 → SHA-256 기록 → 읽기 전용 보존 → 파싱 → 구조 검증 → 본문 동일성 비교 → Golden Dataset 대조 → 검수 보고 → 관리자 승인 → 버전 경로 발행 → 공개 manifest 전환 순서로 실행한다.

전체 검증은 책·장 목록, 장별 절 ID, 중복·누락·빈 본문, 인코딩, 허용 문자, 순서, 번역본 ID, 원본 추적성을 확인한다. 책·장 수가 맞는 것만으로 본문 정확성을 보증하지 않는다.

### 8.4 Golden Dataset과 체크섬

Golden Dataset은 승인 원본에서 사람이 대조한 대표 구간·경계·긴 절·특수문자·예외 절(병합 절/`(없음)` 포함)의 고정 fixture다. import 결과에서 자동 추출해 스스로 정답으로 삼지 않는다. 표본 검사와 전수 구조·문자 동일성 검사를 함께 수행한다.

원본 파일 해시와 JSON 파일 해시는 서로 같을 필요가 없다. 각 산출물의 실제 byte hash, 절별 본문 비교 결과, 변환 규칙 버전을 기록해 재현성을 증명한다. 같은 입력·같은 importer로 같은 결과를 얻어야 한다.

```text
IMPORT_FAILED | KRV1961 | GEN.3.17
SOURCE_VERSE_MISSING | DO_NOT_GENERATE_CONTENT
publishAllowed=false
```

---

## 09 본문 발행·변경이력·전달 정책

### 9.1 발행은 불변 버전으로

```text
data/source/KRV1961/<sourceHash>/original.*
data/generated/KRV1961/<contentVersion>/manifest.json
/bible/KRV1961/<contentVersion>/GEN/1.json
```

각 Chapter JSON은 `translationId`, `versificationId`, `contentVersion`, `bookId`, `chapter`, `verses`를 포함한다. 해시는 자기 자신을 포함한 JSON을 다시 해싱하지 않도록 외부 manifest에 기록하거나 해시 제외 규칙을 명시한다. manifest는 파일 크기·해시·구조 버전·승인 ID를 포함한다.

검수 실패 시 기존 공개본을 유지한다. 승인자는 배포될 정확한 hash를 승인하며 승인 후 파일이 바뀌면 승인을 무효화한다. 관리자가 한 명이어도 ‘가져오기’와 ‘공개’는 분리하고 재인증·diff 확인을 거친다.

### 9.2 Bible delivery policy

| 정책 | 전달 방식 | 오프라인·공유 기준 |
| --- | --- | --- |
| `PUBLIC` | 승인된 불변 경로의 공개 CDN, 장 단위 캐시 | 권리 행렬에서 허용한 범위만. `PUBLIC`도 자동으로 모든 권리 허용은 아님 |
| `LICENSED` | 인증·이용권·지역·기간을 서버 확인 후 전달. 필요 시 짧은 만료 서명 URL | 계약 범위와 만료·캐시 정책 적용. 개인 응답을 공개 캐시에 섞지 않음 |
| `RESTRICTED` | 전체 다운로드·장기 캐시 차단, 서버 허용 구간만 전달 | 기본 오프라인 금지. 인용·검색·공유도 개별 승인 |

공개 URL에 올린 전체 본문을 프론트 버튼 숨김으로 보호하지 않는다. 서명 URL도 수신 후 복사·캡처를 완벽하게 막지 못한다. 브라우저 내 사용으로 지킬 수 없는 계약 조건이면 해당 전달 방식을 채택하지 않는다.

### 9.3 변경·철회·롤백

변경이력에는 변경 사유, 원본 증빙, importer Git SHA, 이전/다음 해시, diff, 검수 결과, 승인자·시각, 배포자·시각을 남긴다. 소급 덮어쓰기 없이 새 `contentVersion`을 발행한다. 오류 시 manifest를 승인된 이전 버전으로 되돌리고 문제 캐시 갱신 정책을 적용한다.

하이라이트·읽기 위치는 원래 `contentVersion`에 고정한다. 자동 재배치가 검증되지 않으면 ‘본문 변경으로 위치 확인 필요’를 표시한다. 계약 철회 시 새 다운로드 차단, 캐시 만료·삭제 안내, 관련 공유·인용 기능 제한을 수행한다. 오프라인 단말의 즉시 삭제를 보장한다고 주장하지 않는다.

---

## 10 익명 인증·내부 userId·온보딩

### 10.1 가입 순서

튜토리얼 → 연령 확인 → 개인정보 고지·필요한 동의 → Firebase 익명 인증 → 내부 `userId` 발급 → 닉네임 → 선택적 기기 PIN → 복구키 보관·소셜연결 안내 → 선택적 소속 교회·랭킹 참여 → 기본 읽기 설정 → 첫 순례 순으로 구현한다.

연령·동의 확인 전에 서버 계정과 신앙 기록부터 만드는 행위를 금지한다. 온보딩 이전에는 개인정보를 보내지 않는 로컬 소개 화면을 제공한다. 동의 거부·중단 시 미완성 프로필 및 계정을 생성하지 않은 익명 Auth 사용자 정리 정책도 함께 구현한다.

### 10.2 인증 ID와 서비스 ID 분리

```text
authIdentities/{firebaseUid} -> { userId, provider, status, movedTo? }
users/{userId}               -> profile, settings, consentRefs
users/{userId}/pilgrimages/{pilgrimageId}
```

`userId`는 서버 발급 불투명 UUID이며 계정 복구·인증사 교체 후에도 유지한다. 요청 body의 `userId`를 믿지 않고 검증한 토큰 UID를 매핑해 결정한다. Identity 생성과 프로필 초기화는 동시 요청에서도 한 번만 수행한다.

### 10.3 익명 계정의 한계와 보호

브라우저 데이터 삭제·휴대전화 교체 시 익명 인증 자격을 잃을 수 있다. ‘기록이 서버에 있음’과 ‘사용자가 접근할 수 있음’을 구분해 안내한다. 첫 기록·첫 책 완독 등 적절한 시점에 Google/Apple 연결을 권하되 읽기를 반복 차단하지 않는다.

Firebase Anonymous User에 provider credential을 link하여 기존 계정을 유지한다.[S6] 이미 다른 계정에 연결된 credential이면 자동 덮어쓰기하지 않는다. 두 계정의 소유권을 검증하는 별도 병합 흐름에서 순례·하이라이트·보상 충돌을 검토한다.

### 10.4 자동 삭제 설정

Identity Platform의 익명 계정 자동 정리는 운영 기본값 OFF로 관리한다. 활성화 시 오래된 익명 계정이 자동 삭제될 수 있고, OFF로 바꿔도 이미 삭제 예약된 계정은 남아 있을 수 있다. 콘솔 설정을 점검하고 영향을 분석한다.[S6]

- [ ] 내부 `userId` 유지, 익명→소셜연결, 제공자 충돌, 다중 탭 초기화를 시험했다.
- [ ] 소셜 연결만으로 민감정보 동의가 완료된 것으로 간주하지 않는다.
- [ ] 로그아웃 전 미동기화 기록과 미연결 계정의 복구 위험을 안내한다.

---

## 11 PIN·복구키·계정 복구

### 11.1 PIN은 기기 잠금 전용

닉네임+짧은 PIN으로 서버 로그인·계정 검색·복구를 허용하지 않는다. PIN은 현재 브라우저의 앱 접근을 가리는 편의 기능이다. Web Crypto 기반 salt·검증값을 저장하고 평문 PIN을 저장하거나 로그에 남기지 않는다. 기본안은 5회 실패 후 지연이며 기기 측 제한임을 명시한다.

웹 PIN은 개발자 도구·로컬 데이터 삭제·XSS까지 방어하는 강한 보안 경계가 아니다. 민감한 계정 변경·삭제는 서버 재인증으로 보호한다. PIN 분실 시 검증된 소셜 로그인 또는 복구키로 재인증하고 기기 잠금을 재설정한다.

### 11.2 복구키 발급

암호학적 난수로 최소 128-bit 엔트로피의 복구 비밀을 생성한다. 사람이 읽기 쉬운 그룹 형식과 checksum을 사용할 수 있으나 짧은 예시 코드를 그대로 채택하지 않는다. 원문은 사용자에게 한 번만 보여주고 서버에는 salt를 포함한 검증값 또는 비밀키 기반 HMAC(로테이션 대비 `pepperKeyVersion` 포함, [24A절](#24a-신규-시크릿키-로테이션-및-iac))만 둔다. 복구키·검증값 접근 권한을 분리한다.

키 재발급은 기존 키 폐기와 원자적으로 수행한다. 로그·Analytics·URL·클립보드 자동 복사에 복구키를 남기지 않는다. 사용자가 직접 보관할 수 있게 다운로드·복사 선택을 제공한다.

### 11.3 복구 절차 및 Firebase 계정 보호 (`D3+D2+D5`, v3 핵심 개정)

> **v3 개정 배경**: 기존 Firebase UID `U`에 대해 custom token을 발급해 복구하면, 1시간 내 재교환된 사본 세션이 우리 API를 거치지 않고 Firebase Auth REST API를 직접 호출해 공격자 Google을 연결(R1)·피해자 Google을 해제/교체(R2)·Auth 사용자를 삭제(R3)할 수 있음이 에뮬레이터에서 재현되었다. v3에서는 **custom token 발급을 폐지하고 `D3 + D2 (+ D5)` 구조를 기본 계약**으로 채택한다.

#### 1) D3 — Custom Token 없는 새 익명 UID 재바인딩 절차

| 순서 | 서버 및 클라이언트 처리 |
| :---: | --- |
| 1 | 사용자가 복구키 입력 → `POST /v1/recovery/redeem { recoveryKey, proofChallenge }` 호출 (App Check · 분산 Rate Limit · 계정 존재 여부를 누설하지 않는 응답 적용). 서버는 10분 만료 복구 세션 발급 및 challenge 저장. |
| 2 | 브라우저가 **새 익명 Firebase 사용자(`U2`)**로 로그인 (이미 로그인된 세션이 있으면 `AccountSwitchGuard`로 확인). |
| 3 | 브라우저가 `U2`의 ID Token + `App Check` + `{ sessionToken, proofVerifier }`로 `POST /v1/recovery/complete` 호출. |
| 4 | 서버 트랜잭션 검증: 복구 세션 `ISSUED`·미만료·`proofVerifier` 일치, 복구키 `ACTIVE`, 대상 계정 `ACTIVE`; `U2`는 익명 전용(연결 공급자 없음)·기존 `authIdentities/U2` 미소속·생성 및 `auth_time` 10분 이내. |
| 5 | 매핑 전환: `authIdentities/U` → `status: 'MOVED', movedTo: U2`, `authIdentities/U2` 생성(**동일한 내부 `userId` 유지**), 기존 복구키 폐기, 보안 이력 `RECOVERED_TO_NEW_SIGN_IN` 기록. 응답에는 어떠한 Firebase 자격도 포함하지 않음(`{ recovered: true }`). |
| 6 | 트랜잭션 직후 `revokeRefreshTokens(U)` 실행, 새 복구키 발급(또는 재발급) 및 소셜 연결 권장. |

서버는 `custom` 로그인 프로바이더 토큰을 예외 없이 거절한다. 완료 실패 시 남는 고아 익명 사용자 `U2`는 정리 대상 목록에 기록·정리한다.

#### 2) D2 — 공급자 계정 식별자(`sub`) 서버 승인 검증

- 소셜 연결 시 공급자 이름(`google.com`)만 기록하지 않고, Google OAuth ID 토큰(`credentialFromResult(result).idToken`)을 `POST /v1/me/identity/approve`로 전달해 서버가 **Google 공개키 서명·`iss`·`aud`·`exp`·최근 발급 여부**를 검증한 뒤 불변 식별자 `sub`를 `users/{userId}/security`의 `approvedIdentities`에 저장한다.
- `google.com` 로그인 세션은 ID 토큰의 `firebase.identities["google.com"][0]`이 승인된 `sub` 목록에 없으면 `401 IDENTITY_NOT_APPROVED`로 거부한다.
- 다른 세션 토큰의 `identities`에 미승인 연합 계정이 관찰되면 `UNAPPROVED_IDENTITY_SEEN` 보안 이력을 남기고 주인에게 경고 및 신뢰 세션 기반 제거(`providersToDelete`)를 제공한다. 승인된 `sub`가 외부에서 해제되면 `REMOVED_OUTSIDE_APP`으로 기록하고 알린다.

#### 3) D5 — 클라이언트 직접 삭제 차단 검토 및 충돌 우선순위

- Firebase Auth 설정 `client.permissions.disabledUserDeletion`이 현행 프로젝트 유형에 적용 가능한지 확인해 적용 가능 시 활성화함으로써 탈취 세션의 직접 Auth 삭제(R3)를 축소한다(서버 `AccountDeletionService`는 Admin SDK 사용으로 무관).
- **원래 `U`에 승인된 Google이 이미 연결된 경우의 충돌 원칙**: 기본안으로 **Google 소유자 우선(되찾기)**을 채택한다. 복구키 유출로 매핑이 `U2`로 이동되었더라도 원래 승인된 Google 주인이 로그인하면 서버가 매핑을 `U2 → U`로 되돌리고 `U2` 세션을 철회하며 새 복구키 재발급을 요구한다.

복구 성공은 계정 전체 접근권을 준다. 키가 유출되면 계정이 탈취될 수 있으므로 비밀로 안내한다. 사용자 스스로 분실한 키를 운영자가 닉네임만으로 재발급하지 않는다. 소셜 계정·복구키·기존 인증 세션이 모두 없으면 복구를 보장하지 않는다.

### 11.4 병합과 충돌

계정 병합은 일반 로그인과 분리한다. 양쪽 인증 확인, 미리보기, 중복 장 완료·보상 dedupe, 삭제 상태 확인, 재시도 가능 job, 감사 이력이 필요하다. 첫 출시에서 안전한 병합이 없다면 명확한 오류와 지원 절차를 제공하고 자동 병합은 비활성화한다.

---

## 12 핵심 스키마 I: 사용자·읽기·진행

모든 영속 모델에 `schemaVersion`을 둔다. 시각은 서버 UTC로 저장하고 사용자 달력 날짜는 별도 계산한다. 아래는 필수 필드 계약이며 Firestore Timestamp 등 SDK 타입은 Repository 밖으로 내보내지 않는다.

| 모델 / 저장 위치 | 필수 필드·불변 조건 |
| --- | --- |
| `User` / `users/{userId}` | `id`, `schemaVersion`, `status(ACTIVE/LOCKED/DELETING)`, `nickname`, `locale`, `timezone`, `ageBand`, `consentRefs`, `churchId?`, `rankingOptIn`, `translationId`, `readingMode`, `currentPilgrimageId`, `createdAt`, `updatedAt`, `revision` |
| `ReadingEvent` / `users/{id}/readingEvents/{eventId}` | `id`, `schemaVersion`, `userId`, `pilgrimageId`, `eventType`, `canonId`, `progressSchemeId`, `translationId`, `contentVersion`, `versificationId`, `bookId`, `chapter`, `progressUnitId`, `sessionId?`, `clientOccurredAt`, `receivedAt`, `effectiveDate`, `activeSeconds`, `validationStatus`, `validationPolicyVersion`, `payloadHash` |
| `Progress` / `users/{id}/progress/{pilgrimageId}` | `schemaVersion`, `pilgrimageId`, `projectionVersion`, `completedCount`, `totalUnits`, `perBookCounts`, `lastProcessedEvent`, `revision`, `updatedAt`. 완료 집합은 별도 ledger에 둠 |
| `Completion` / `users/{id}/completions/{key}` | `pilgrimageId + progressUnitId`의 유일 ledger. 최초 승인 `eventId`, `acceptedAt` |
| `ReadingPosition` / `users/{id}/positions/{scope}` | `translationId`, `contentVersion`, `versificationId`, `bookId`, `chapter`, `verseId`, `offset`, `offsetUnit`, `updatedAt`, `revision`, `deviceId` |

### 12.1 이벤트 상태와 불변성

로컬 `PENDING`/`SENDING`/`RETRY`는 outbox 상태다. 서버 이벤트는 `ACCEPTED`/`REJECTED`/`REVIEW_REQUIRED` 판정과 사유를 가진다. 판정을 확정한 원본 이벤트는 무단 수정하지 않고 정정 이벤트·재집계 버전을 사용한다. 개인정보 삭제 요청에는 불변성보다 법적 삭제 정책을 우선한다.

### 12.2 진행도 저장 규칙

`Progress`는 빠른 조회용 projection이며 원천 기록·완료 ledger에서 재구축할 수 있어야 한다. 회차의 전체 완료 목록을 계속 커지는 하나의 문서 배열에 누적하지 않는다. 책별 bitmap 또는 완료 문서로 분할하고 조회·인덱스 비용을 측정한다.

### 12.3 타입 예시

```ts
interface CompletionRequest {
  eventId: string;
  pilgrimageId: string;
  translationId: string;
  contentVersion: string;
  bookId: string;
  chapter: number;
  sessionId?: string;
  clientOccurredAt: string;
  evidence: { activeSeconds: number; endReached: boolean };
}
// userId, reward, rankScore, verified는 요청으로 받지 않는다.
```

---

## 13 핵심 스키마 II: 개인 기록·교회·랭킹

| 모델 / 경로 | 필수 필드·불변 조건 |
| --- | --- |
| `Highlight` / `users/{id}/highlights/{id}` | `schemaVersion`, `userId`, `translationId`, `contentVersion`, `versificationId`, `bookId`, `bookOrder`, `chapter`, `verseStartId`, `verseEndId`, `verseOrder`, `startOffset`, `endOffset`, `offsetUnit`, `selectedTextHash`, `color`, `sourcePilgrimageId?`, `createdAt`, `updatedAt`, `revision`, `deletedAt?` |
| `Inventory` / `users/{id}/inventory/{itemId}` | `schemaVersion`, `itemId`, `level`, `cosmeticVariant`, `equippedSlot?`, `sourceBookId`, `earnedAt`, `lastUpgradedAt`, `rewardConfigVersion`. 사용자가 직접 `level` 수정 불가 |
| `RewardGrant` / `users/{id}/rewardGrants/{grantKey}` | `pilgrimageId`, `bookId`, `itemId`, `triggerEventId`, `grantedAt`. 회차·책·보상 종류의 유일성 |
| `Church` / `churches/{churchId}` | `schemaVersion`, `id`, `name`, `regionCode`, `regionLabel`, `publicAddress`, `sourceReference`, `status(ACTIVE/HIDDEN/MERGED)`, `mergedInto?`, `updatedAt` |
| `ChurchMembership` / 비공개 관계 | `userId`, `churchId`, `selectedAt`, `changedAt`, `rankingOptInAt`, `effectiveSeason`, `eligibilityStatus`. 신앙 관련 개인정보로 접근 제한 |
| `Ranking` / `rankings/{seasonId}/churches/{id}` | `schemaVersion`, `seasonId`, `churchId`, `score`, `formulaVersion`, `asOf`, `visibilityStatus`, `projectionVersion`. 공개 DTO는 최소 필드만 |
| `SeasonContribution` / 비공개 원장 | `userId`, `churchId`, `seasonId`, `eventId`, `effectiveDate`, `eligibleUnits`, `contributionVersion`. 삭제·재집계·중복 방지에 사용 |

### 13.1 계정·운영 보조 모델

`consents`에는 정책 버전, 항목, 동의·철회 시각, 고지 근거를 둔다. `recoveryCredentials`/`recoveryVerifiers`에는 키 검증값·`pepperKeyVersion`·상태·교체 시각만 저장한다. `users/{id}/security`에는 D2 `approvedIdentities` 및 `securityEvents`를 둔다. `deletionJobs`는 단계·시도 횟수·최종 오류·완료 시각·만료 예정일을 둔다. `auditLogs`는 관리자 행동·대상 ID·변경 요약·승인 ID·`requestId`를 저장한다.

`ItemCatalog`, `PilgrimageStageConfig`, `RankingConfig`, `ReadingValidationPolicy`, `TranslationLicense`는 버전 있는 설정 모델로 둔다. 과거 이벤트를 재계산할 때 당시 정책을 재현할 수 있어야 한다.

### 13.2 인덱스와 크기 (하이라이트 정렬 계약 보완)

**[v3 보완 — 하이라이트 정렬 및 복합 인덱스]**: 기존 문서 UUID 순서 반환은 빈 페이지(`items: []` + `nextCursor`) 및 예측 불가한 정렬을 유발한다.

- 하이라이트 목록은 `deletedAt == null` 기준으로 **최신순(`createdAt DESC`, `id DESC`)**을 기본 제공하고, **성경순(`bookOrder ASC`, `chapter ASC`, `verseOrder ASC`, `startOffset ASC`)** 정렬 모드를 지원한다.
- `userId` 범위의 책·색·회차·번역본·정렬 조합에 필요한 최소한의 복합 인덱스만 `infra/firestore.indexes.json`에 정의하고, cursor pagination으로 빈 페이지 반복을 방지한다.

본문·evidence의 거대한 배열·비밀값에 불필요한 인덱스를 만들지 않는다. 공개 교회 데이터와 개인 소속 관계는 같은 공개 문서에 넣지 않는다.

닉네임·지도 좌표·교회 주소는 입력 검증과 출력 escape를 적용한다. 사용자 집 주소, 주민등록번호, 개인 기도제목을 수집하지 않는다. 교회 좌표도 기능에 필요한 경우에만 추가한다.

---

## 14 장 완료·idempotency·서버 트랜잭션

### 14.1 장 완료 판정

Reader에서 마지막 구간 도달 시 완료 후보를 만든다. 서버는 존재하는 장·활성 순례·번역 매핑·동의·계정 상태·읽기 세션·활성 시간·중복·요청 빈도를 검증한다. 화면 활성·위치 정보는 보조 신호이며 실제 독서를 증명하지 못한다. 접근성 도구나 빠른 독자를 불필요하게 차단하지 않도록 정책을 베타에서 조정한다.

온라인은 서버 발급 읽기 세션으로 시작·완료를 묶고, 숨김 탭 시간은 활성 시간에서 제외한다. 매 스크롤을 서버에 쓰지 않고 요약 신호만 전송한다. 오프라인 증거는 신뢰 수준을 구분해 검증하며 의심 이벤트의 교회 점수는 보류할 수 있다. 사용자에게 처리 상태를 설명한다.

### 14.2 중복 방지는 두 겹으로

요청 키는 `userId+eventId`, 의미적 완료 키는 `userId+pilgrimageId+progressUnitId`다. 같은 장을 다른 `eventId`로 제출해도 한 회차 진행률·보상이 두 번 증가하지 않는다. 같은 `eventId`에 다른 payload가 오면 `409 IDEMPOTENCY_CONFLICT`를 반환한다.

```text
transaction:
  read eventReceipt, completionLedger, pilgrimage, progress, dailyActivity
  if receipt exists:
    require receipt.payloadHash == validatedPayloadHash
    return receipt.savedResponse
  validate ownership, status, chapter and policy
  if completionLedger exists:
    save receipt(result=ALREADY_COMPLETED); return result
  create acceptedReadingEvent + completionLedger
  update per-book/current progress + dailyActivity (개인 잔디 동기 반영)
  create unique rewardGrant when book becomes complete
  if rankingOrAsyncOutboxEnabled:
    create outbox(eventId, church-ranking / analytics-projection work)
  save receipt(savedResponse)
```

### 14.3 원자성과 비동기 Outbox 경계 재정의 (v3 개정)

트랜잭션의 모든 read를 write보다 먼저 수행하고, callback 내부에서 외부 HTTP·메일·결제를 실행하지 않는다. 재실행되어도 안전해야 한다. 중복 방지 영수증 만료 후에도 의미적 완료 ledger는 해당 회차 동안 유지한다.

**[v3 개정 — 동기 vs 비동기 Outbox 경계]**:
- **트랜잭션 내 동기 반영**: 개인 진행률(`Progress`), 책 완독 장비(`RewardGrant`/`Inventory`), **개인 활동일(잔디)**, 완료 영수증(`eventReceipt`).
- **서버 Outbox 비동기 처리**: **교회 시즌 기여·공동 랭킹(`Ranking`)**, 통계 집계, 향후 선택적 알림 등 다중 사용자·외부 파생 작업.
- **미소비 단계 적체 방지**: P5~P9처럼 교회 랭킹 소비 핸들러가 아직 활성화되지 않은 단계에서는 feature flag로 불필요한 `outbox` 발행을 제어하거나 보존·만료(TTL) 정책을 적용해 소비되지 않는 이벤트가 무한 누적되지 않도록 관리한다.

`worker`는 `eventId` 기준으로 중복 소비를 방지하고 lease·fencing token·재시도·실패 큐(dead letter)·재처리를 제공한다. 전역 교회 점수 한 문서에 모든 사용자 요청을 직접 집중시키지 않는다.

- [ ] 동시에 100회 같은 장 요청, 응답 유실 재전송, 서로 다른 기기 요청에서 완료·보상이 1회만 반영된다.

---

## 15 API 계약·검증·남용 방지

| API 예시 | 서버 책임 |
| --- | --- |
| `POST /v1/reading-sessions` | 허용된 장·번역본 확인, 읽기 세션 발급 |
| `POST /v1/chapter-completions` | Zod 검증, idempotency, 원자적 완료 처리 |
| `GET /v1/me/chapter-completions/:eventId/receipt` | 응답 유실 복구용 영수증 조회(`ACKNOWLEDGED` / `UNKNOWN`) |
| `GET /v1/me/progress` | 본인 순례 projection 조회 |
| `GET/POST/PUT/DELETE /v1/me/highlights` | 소유권·anchor·revision·정렬·라이선스 검증 |
| `POST /v1/me/identity/approve` | D2 Google OAuth ID 토큰 검증 및 `sub` 승인 |
| `POST /v1/recovery/redeem`, `/complete` | D3 challenge/verifier 검증, 새 익명 UID 재바인딩 |
| `PATCH /v1/me/church` | 교회 상태·변경 주기·시즌 적용 시점 검증 |
| `GET /v1/rankings/{seasonId}` | 공개용 집계 DTO·cursor·캐시 |
| `POST /v1/me/recovery-key/rotate` | 최근 재인증, 이전 키 폐기, `pepperKeyVersion` 기록 |
| `POST /v1/me/deletion-requests` | 재인증 후 삭제 job 생성, `202`·상태 ID(및 확정 시 비식별 조회 토큰) 반환 |

### 15.1 공통 보안 처리

TLS → 요청 크기 제한 → 분산 Rate Limit → ID Token → App Check → 내부 `userId`·상태 → Zod schema → 소유권·업무 검증 순으로 구성하되 인증 없는 공격도 초기 제한한다. CORS는 명시적 출처만 허용하며 CORS 자체를 인증 수단으로 보지 않는다. 쿠키 인증을 추가하면 CSRF 대책도 설계한다.

App Check는 모든 악용을 제거하지 않는다.[S7] 정상 앱에서 얻은 토큰을 가진 공격자도 고려한다. 계정/IP/endpoint별 제한, 읽기 세션 남용 탐지, 요청 크기·페이지 크기 상한, 보상·랭킹 서버 검증을 함께 적용한다. IP는 공유망·개인정보 영향을 고려해 단독 차단 근거로 쓰지 않는다.

### 15.2 오류와 충돌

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

400 형식 오류, 401 재인증(`IDENTITY_NOT_APPROVED` 포함), 403 권한·동의, 409 버전/idempotency 충돌, 429 속도 제한, 503 일시 장애를 구분한다. 내부 DB 오류·토큰·stack trace를 사용자에게 노출하지 않는다. 429에는 `Retry-After`, 클라이언트에는 지수 backoff와 jitter를 적용한다.

관리 API는 별도 역할·최근 MFA·감사 로그를 요구한다. 제한 수치는 부하 시험 후 `config`로 고정하고 무제한 재시도·클라이언트 우회로를 만들지 않는다.

---

## 16 Reader·페이지 위치·반응형 설계

### 16.1 Reader가 최우선 화면

세로 스크롤과 페이지 넘김을 모두 지원한다. 한 장은 여러 화면 페이지로 나뉠 수 있다. 페이지 번호는 현재 레이아웃에서 계산하는 표시값이며 영구 진행 기준이 아니다. 페이지 애니메이션은 텍스트 선택·스크린리더·키보드 이동을 방해하지 않아야 한다.

### 16.2 위치 저장 계약

```json
{
  "translationId": "KRV1961",
  "contentVersion": "approved-version",
  "versificationId": "approved-scheme",
  "bookId": "GEN",
  "chapter": 12,
  "verseId": "17",
  "offset": 42,
  "offsetUnit": "UTF16_CODE_UNIT"
}
```

`offset`은 태그를 제외한 해당 절의 승인된 본문 문자열 기준, 0부터 시작한다. JavaScript DOM Range와 동일한 UTF-16 code unit 규약을 사용하며 surrogate pair·grapheme 경계를 검증한다. 저장 시 버전·절 범위(공식 병합 절 ID `"18-19"` 포함, `(없음)` 절은 인접 유효 절 또는 장 머리 anchor 처리)를 검사한다.

페이지 변경·스크롤 정지 때 debounce하여 로컬에 저장하고 서버에는 저빈도로 동기화한다. background 전환 시 최선의 저장을 수행하되 `unload` 요청 성공에만 의존하지 않는다. 다중 기기에서는 최신 `revision`을 비교하고 필요 시 ‘이 기기에서 이어 읽기’를 선택하게 한다. 되돌아 읽기도 정상 행동이므로 항상 가장 먼 위치만 강제하지 않는다.

### 16.3 레이아웃 기준

| 가용 폭 기본안 | 배치 |
| --- | --- |
| Compact `< 600 CSS px` | 단일 본문·하단 메뉴·접히는 도구 |
| Medium `600~899` | 넓은 단일 본문 또는 선택 보조 패널 |
| Expanded `900~1199` | 충분한 글줄 폭일 때 두 페이지 또는 본문+패널 |
| Wide `>= 1200` | 중앙 Reader, 좌측 탐색, 우측 진행·하이라이트 |

숫자는 베타 조정값이다. 전체 viewport보다 컴포넌트 **Container Query**를 우선한다. 최대 본문 폭(예: 34em)을 제한하고 두 페이지 때문에 글씨가 작아지지 않게 한다.

폰트 로딩·글자 크기·줄간격·회전·접기/펼치기 때 현재 anchor를 보존한 뒤 레이아웃을 재계산한다. `ResizeObserver`, `safe-area`, 동적 viewport 단위(`dvh`/`svh`)를 사용하고 폴더블 힌지 영역 API는 기능 감지로만 보강한다. 지원 API가 없어도 단일 페이지로 읽을 수 있어야 한다.

---

## 17 PWA·IndexedDB·오프라인 동기화

### 17.1 저장소 역할

Cache Storage는 앱 셸·공개 자산, IndexedDB/`idb`는 버전별 허용 본문·읽기 위치·outbox·하이라이트 변경 대기를 맡는다. 개인 데이터 및 `/v1` 인증 응답을 Service Worker의 공개 응답 캐시에 넣지 않는다. 사용자별 저장 영역과 `contentVersion`을 구분한다.

브라우저 저장 공간은 삭제·축출될 수 있으며 영구 백업이 아니다. 저장 한도·실패를 감지하고 미동기화 기록 수와 마지막 성공 시각을 보여준다. 전체 성경 자동 다운로드는 기본값으로 하지 않는다.

**[v3 보완 — 오프라인 본문/완료 정식 허용 조건]**:
- 기본 정책은 `contentCacheAllowed=false`, `offlineCompletionAllowed=false`로 시작하며, 위치·하이라이트 대기열만 허용한다(이미 온라인에서 생성한 완료 요청의 재전송과 새로운 오프라인 완료 생성을 구분).
- 향후 `contentCacheAllowed=true` 또는 `offlineCompletionAllowed=true`를 열려면 ① 번역본 권리 행렬(`offlineAllowed`) 승인, ② 명시적 다운로드·용량 안내 UI, ③ 오프라인 완료의 신뢰 등급 구분·랭킹 분리 정책이 모두 승인되어야 한다.

### 17.2 outbox 계약 및 필수 5대 경계 (v3 보완)

```text
PENDING -> SENDING -> ACKNOWLEDGED
             |-> RETRY (network / 429 / temporary 5xx)
             |-> ACTION_REQUIRED (401 / 409 / policy failure)
```

`eventId`와 `payload`는 첫 생성 시 고정한다. 재시도마다 새 `eventId`를 만들지 않는다. 서버가 확정 응답을 반환한 뒤 로컬 ACK를 저장한다. `Background Sync`는 선택 보강이며 foreground 재접속·수동 재시도를 반드시 제공한다.

**[v3 필수 5대 경계 계약]**:
1. **`SENDING` 상태 강제 종료 복구**: 앱 시작(`load()`) 시 이전 실행에서 남은 `SENDING` 레코드를 동일 `eventId`/`mutationId`·동일 `payload`로 복구한다. 장 완료 요청은 `/v1/me/chapter-completions/:eventId/receipt`를 우선 조회해 `ACKNOWLEDGED`면 중복 전송 없이 확정하고 `UNKNOWN`일 때만 재전송한다.
2. **IndexedDB 트랜잭션 완료 기준 커밋**: 저장 완료 판정은 `IDBRequest.onsuccess`가 아니라 **`IDBTransaction.oncomplete` 이후**로만 처리하며 `onabort`/`onerror` 시 실패로 반환한다.
3. **계정 전환 경합 차단**: `canSend` 검사 후 `put(SENDING)`과 실제 HTTP 전송 사이에 계정이 A→B로 전환되면 즉시 중단한다. 전송 직전 **현재 Firebase UID가 레코드 생성 당시 UID와 일치하는지** 검증해 교차 오염을 차단한다.
4. **다중 탭 동시 Drain 제어**: 여러 탭이 동시에 outbox를 처리하지 않도록 `navigator.locks`(또는 fallback lease)로 단일 drain을 보장한다.
5. **전송 직전 최신 정책·버전 재검증**: 온라인 복귀 후 전송을 시작하기 전 최신 `/v1/offline-policy`를 조회해 `policyVersion`·`contentVersion`·허용 범위를 재검증한다. 변경 시 `ACTION_REQUIRED`로 옮기고 조회 실패 시 전송을 보류한다.

### 17.3 개인 기록 충돌

하이라이트 수정·삭제에는 `revision`/`If-Match`를 사용한다. 충돌을 마지막 업로드로 무조건 덮어쓰지 않는다. 삭제 tombstone은 정해진 동기화 유예 동안 유지해 오래된 기기가 삭제 기록을 부활시키지 못하게 한다. 유예를 넘긴 기기는 전체 재동기화를 요구한다.

서버 처리 전 진행은 ‘대기’이며 랭킹·확정 장비와 구분한다. 의심되거나 오래 지연된 오프라인 기록의 개인 진행 인정과 시즌 점수 인정은 각각 정책화한다. 기본안은 개인 기록 검수 경로를 제공하고 마감한 시즌에 조용히 점수를 소급하지 않는 것이다.

### 17.4 업데이트·계정 전환

새 Service Worker는 미전송 queue와 DB migration 호환성을 확인한 후 사용자에게 갱신을 안내한다. IndexedDB schema migration은 중단·재실행 시험을 수행한다. 로그아웃·탈퇴·계정 전환 시 개인 캐시와 다른 계정의 대기열 목록·위치·오류 표시를 철저히 분리/정리하고 미전송 데이터 손실 가능성을 먼저 안내한다. 사용 중인 이전 `contentVersion`은 권리 범위 안에서 안전하게 유지한다.

- [ ] 비행기 모드, 저장 공간 부족, 앱 강제 종료(`SENDING` 직후), 토큰 만료, 계정 전환 경합, 다중 탭, 같은 요청 10회 재전송을 검증했다.

---

## 18 진행률·순례 지도·장비·반복 통독

### 18.1 진행률 계산

- 책별 진행률 = 현재 순례에서 완료한 해당 책의 고유 장 수 / 해당 책의 전체 장 수 × 100
- 전체 진행률 = 현재 순례의 고유 완료 단위 수 / 기준 `progressScheme` 전체 단위 수 × 100
- 책별 백분율의 단순 평균을 전체 진행률로 쓰지 않는다.

최초 기준에서 창세기 34/50장은 68%다. 장별 길이가 달라도 각 장은 같은 1단위다. 실제 완료 수로 완독을 판단하고 화면의 반올림된 100%로 보상을 지급하지 않는다. 번역본 변경이나 동일 장 재독으로 한 회차 완료 수가 증가하지 않는다.

### 18.2 순례 지도와 장비 (카탈로그 범위·소급 지급 보완)

지도 위치는 승인된 `Progress`에서 파생한다. 픽셀 순례자는 장 완료 후 짧게 이동하며 효과를 끌 수 있다. 지도는 천로역정 모티프의 상징적 여정임을 명확히 하고 성경 속 실제 역사·지리와 혼동시키지 않는다.

책 완독은 서버가 해당 책의 모든 완료 단위를 확인해 장비를 지급한다(예: 출애굽기 완독 → `MOSES_STAFF`). `ItemCatalog`의 `sourceBookId`·`asset`·외형 단계를 설정으로 관리한다. 지급은 `RewardGrant` 유일 키로 보호하며 클라이언트 `inventory` 갱신으로 보상하지 않는다.

**[v3 보완 — 장비 카탈로그 범위 및 소급 지급 규칙]**:
1. **1차 출시 범위 결정**: 66권 전체 개별 장비(66종)로 출발할지, 대표 권역·주요 책(예: 12~15종) + 기본 완독 표식으로 출발할지 부록 `D-04`에서 확정한다.
2. **신규 장비 추가 시 소급 지급(Backfill)**: 운영 중 `ItemCatalog`에 새 책 장비가 추가되면, 해당 `pilgrimageId`의 `Completion` ledger를 검증해 이미 해당 책을 완독한 사용자에게 `RewardGrant`(유일 키: `pilgrimageId + bookId + itemId`)로 멱등 소급 지급할 수 있어야 한다.

### 18.3 새 순례·계승·초월

모든 기준 단위를 완료하면 순례를 `COMPLETED`로 고정하고 ‘새 순례 시작하기’를 제공한다. 사용자의 선택으로 다음 `ACTIVE` 순례를 한 개만 생성한다. 완료 직후 과거 진행 문서를 초기화하지 않는다. 순서 자유 읽기에서도 마지막 미완료 단위가 채워졌을 때 완독을 인정한다.

| 기록 | 다음 회차 처리 |
| --- | --- |
| 현재 회차 장 진행률 | 새 `pilgrimageId`에서 0으로 시작 |
| 이전 순례·누적 통독 횟수 | 보존, 과거 기록에서 조회 |
| 장비·컬렉션 | 계승. 다음 회차 책 완독 시 외형·레벨 강화 |
| 하이라이트·잔디 | 회차와 무관하게 보존. 이전 기록 선택 표시 |
| 랭킹 능력치 | 장비·초월로 증가하지 않음 |

초월은 ‘새 순례’ 또는 ‘계승’이라는 사용자 문구로 구현한다. 3·5·10회 기념 외형·칭호는 설정 기반 후속 콘텐츠다. 지급 주기와 외형 명칭은 베타에서 승인하며 신앙의 우열을 암시하지 않는다. 반복 읽기 기록과 회차별 고유 완료 수는 별도로 집계한다.

---

## 18A [신규] 픽셀 RPG 비주얼·세계관·연출 명세

### 18A.1 모던 UI 70% : 픽셀 RPG 30% 적용 경계

- **모던 UI 70% 영역**: `말씀` Reader(본문·절 번호·보기 설정·하이라이트 목록), `나`(계정·동의·복구·후원·개인정보), 온보딩, `apps/admin`. 이 영역에는 픽셀 서체, 캔버스 배경, 입자 효과를 사용하지 않는다.
- **픽셀 RPG 30% 영역**: `홈` 상단 순례 풍경, `순례` 지도, `가방`(장비 도감 및 순례자 착용/미리보기), 장·책 완독 성취 카드.

### 18A.2 WebGL2 (`pixelcore`) 및 SVG 공존 규칙 (v3 개정)

홈 풍경, 순례 지도, 가방 연출에 절차적 WebGL2 2D 조명·레이어 엔진(`pixelcore`)을 도입할 경우에도 다음 가드레일을 반드시 준수한다.

1. **렌더 경계**: `pixelcore` 캔버스는 홈·지도·가방 구역에만 배치하고 **Reader 본문 영역에는 절대 배치하지 않는다.**
2. **전력·모션 제어**: `prefers-reduced-motion` 또는 앱 내 ‘동작 줄이기’ 활성화 시, 브라우저 비활성 탭/백그라운드 전환 시, 또는 캔버스가 뷰포트 밖에 있을 때는 **즉시 렌더 루프를 정지하고 정적 프레임만 유지**한다. 활성 상태에서도 FPS 상한(예: 24~30fps 또는 이벤트 발생 시 짧은 연출 후 정지)과 해상도 상한을 적용해 모바일 발열·배터리를 보호한다.
3. **폴백 보장**: WebGL2 미지원 브라우저 또는 `webglcontextlost` 발생 시 즉시 정적 PNG/SVG 아트 폴백으로 전환한다.
4. **로딩 예산**: WebGL2 엔진 코드·셰이더는 동적 `import()`로 지연 로딩하고 초기 렌더링에는 정적 포스터/레이아웃을 먼저 표시해 **LCP ≤ 2.5초** 목표를 지킨다.

### 18A.3 순례 지도 거점·장비 착용·성취 연출·자산 파이프라인

- **순례 지도 거점 데이터(`PilgrimageStageConfig`)**: 지도는 천로역정(1678) 모티프의 상징적 여정임을 화면에 명시하고 실제 성경 지리와 혼동시키지 않는다. 진행률 `0% ~ 100%`에 매핑되는 고정 상징 거점(예: 멸망의 성 → 좁은 문 → 해석자의 집 → 십자가 언덕 → 아름다운 궁전 → 시온산 등 10~12개 거점)을 `@pilgrim/config`로 관리하며, 순례자 좌표는 **서버 승인 `Progress` 수치**에서만 결정적으로 파생한다.
- **장비 착용(Cosmetic)과 강화**: 획득한 장비는 도감 보관과 더불어 순례자 외형 슬롯(지팡이·등불·신발·망토/가방 등)에 선택 장착할 수 있으며, 반복 통독 강화(`Inventory.level`, `cosmeticVariant`)는 시각적 기념일 뿐 게임 수치나 랭킹 가중치를 올리지 않는다.
- **완독 성취 연출 UX**: 장 완료 시에는 Reader 흐름을 방해하지 않는 절제된 인라인 배너 + 짧은 순례자 이동(끄기 가능)만 제공하고, 한 권 완독·전체 완독 시에만 기념 카드와 공유카드 바로가기를 노출한다.
- **팔레트·저작권 관리**: 모든 픽셀 자산은 **라이트(새벽 종이) / 다크(달빛 밤)** 테마 대응과 **단일 광원(좌상단)**을 유지하며, 출처·제작 도구·라이선스를 `docs/licenses/assets.md`에 기록한다.

---

## 19 잔디·스트릭·하이라이트 모아보기

### 19.1 날짜와 스트릭

잔디는 승인된 날짜별 완료 장 수로 `0장 / 1장 / 2~3장 / 4~5장 / 6장 이상` 단계를 표시한다. 숫자·날짜 레이블을 함께 제공한다. 스트릭은 연속된 활동 날짜 수이며 과거 기록을 잃었다고 비난하지 않는다. ‘오늘부터 다시 걸을 수 있어요’처럼 복귀를 돕는다.

서버 `receivedAt`과 사용자 `timezone`에서 얻은 `effectiveDate`를 함께 보관한다. 한국 운영 기본값은 `Asia/Seoul`이다. 기기 시계·시간대 변경으로 과거 잔디를 무제한 조작하지 못하게 허용 지연 기간·검수 기준을 `config`로 둔다. 개인 잔디 날짜와 랭킹 시즌 날짜는 명시적으로 구분한다.

### 19.2 하이라이트

스마트폰은 길게 누르기, PC는 드래그로 절·일부 문장을 선택한다. 노랑·초록·분홍·파랑·보라를 제공하며 색별 이름은 설정으로 확장한다. 페이지 넘김 제스처와 텍스트 선택 충돌을 시험한다. 선택 범위는 절 anchor와 반열린 offset 구간 `[start, end)`로 저장한다. 한 장 내 여러 절 선택 시 절 사이를 LF(`\n`) 한 글자로 연결하며 최대 선택은 8,192 UTF-16 단위로 제한한다.

`selectedTextHash`는 선택 문자열의 정확한 UTF-8 bytes를 SHA-256 소문자 hex로 계산하는 등 명시된 규칙을 사용한다. UTF-16 offset에서 잘라낸 문자열과 일치하는지 검증한다. 해시는 무결성 보조값이지 익명화 수단이 아니다. 짧은 성경 구간은 역추정할 수 있으므로 비공개로 취급한다.

### 19.3 버전·번역본 간 표시

동일 번역·동일 `contentVersion`에서는 정확한 선택 위치를 표시한다(`CURRENT`). 본문이 바뀌면 hash를 대조하고 맞지 않으면 검토 필요(`VERSION_CHANGED` / `TEXT_CHANGED`)로 표시하며 Reader 본문에 잘못된 위치로 덧그리지 않는다. 다른 번역본은 승인된 절 매핑이 있을 때 ‘이 절에 이전 표시가 있음’만 안내한다. 다른 번역의 단어 위치로 자동 복사하지 않는다.

### 19.4 나의 말씀

‘말씀 → 나의 말씀’에서 하이라이트 목록(**최신순 기본 / 성경순 선택**, [13.2절](#132-인덱스와-크기-하이라이트-정렬-계약-보완)), 책·색·날짜·회차·번역본 필터, 원문으로 이동을 제공한다. 하이라이트는 회차가 끝나도 보존한다. 검색은 허용된 본문에서 선택 구간을 재구성해 수행하며 라이선스가 없는 전체 본문 색인을 만들지 않는다. 규모가 커지면 비공개 검색 계층을 별도 설계한다.

하이라이트·즐겨찾기 생성 수에 경험치나 장비를 지급하지 않는다. 묵상은 후속 선택 기능이며 도입 시 별도 데이터·동의·비공개 정책을 적용한다. 본문 복제 저장은 번역본 라이선스가 허용하는 경우에만 사용한다.

---

## 19A [신규] 이탈 복귀 UX ("중단 후 다시 걷기")

v2 §1.1의 철학(*"중단한 사용자도 언제든 다시 걸을 수 있다"*)과 [29.1절](#291-성과-지표의-정의) 최우선 KPI(*"7일 이상 중단한 사용자 중 30일 내 재독률"*)를 뒷받침하기 위해 아래 복귀 경험을 필수 구현한다.

1. **미활동 감지**: 마지막 승인 완료일(`effectiveDate`) 기준 경과일(기본값 7일 이상, `configVersion`으로 조정)을 판별해 복귀 상태 UI를 활성화한다.
2. **홈 최상단 복귀 카드**: 비어 있는 잔디 칸이나 끊긴 연속일을 부각하는 대신, **"[책 이름 N장]에서 멈춘 걸음이 기다리고 있어요 — 가볍게 1장 이어 읽기"** 원탭 버튼을 홈 최상단에 배치해 탭 한 번으로 직전 `ReadingPosition`의 Reader로 즉시 진입하게 한다.
3. **비난·죄책감 배제 문구 원칙**: "연속 기록이 깨졌습니다", "N일째 밀렸습니다" 같은 부정적 표현을 금지하고, `"오늘부터 다시 걸을 수 있어요"`, `"이전 N장의 걸음은 그대로 남아 있습니다"`처럼 기존 기록 보존을 안심시키는 표현만 사용한다.
4. **기기 변경·오프라인 점검 연결**: 장기 중단 후 복귀 시 로컬 미전송 대기열이나 타 기기의 더 최신 읽기 위치가 감지되면 복귀 흐름을 방해하지 않으면서 충돌 선택 배너로 부드럽게 안내한다.

---

## 20 교회 선택·공동 랭킹·조작 방지

### 20.1 교회 선택은 교인 인증이 아니다

검색 결과의 지역·교회명·공개 주소를 보고 ‘이 교회로 선택’을 누르게 한다. 주소 선택을 ‘교회 인증’으로 부르지 않는다. 집 주소·교적·재직 증명을 받지 않는다. 교회별 관리자도 만들지 않는다. 교회 데이터 정정은 서비스 운영자에게 요청한다([24B절](#24b-신규-1인-운영자-고객지원cs정정이의제기-체계)).

공개 랭킹은 순위, ‘(지역) 교회명’, 집계점수, 기준 시각만 제공한다. 닉네임·나이·개인 진행률·스트릭·하이라이트·참여자 명단은 노출하지 않는다. 소속 선택과 랭킹 참여 동의는 분리하며 초기값은 미참여다.

### 20.2 베타 기본안: 설정으로 관리

교회 변경은 30일에 1회, 정상 활동 3일 이상 확인된 계정부터 집계, 활성 참여자 5명 이상 교회만 공개를 기본 시험값으로 둔다. 이는 법적 익명성 보장이 아니다. 작은 집단의 점수 변화로 활동을 추정할 수 있어 일 단위 지연·최소 집계·순위 숨김을 병행한다. 충분히 보호되지 않으면 공개를 보류한다.

### 20.3 시즌 점수 기본식

```text
score = round(1000 * (0.4*P + 0.3*R + 0.2*C + 0.1*G))
P = 활동한 적격 참여자 수 / 시즌 적격 참여자 수
R = min(1, 참여자당 일평균 인정 장 수 / 목표 장 수)
C = 활동한 적격 participant-days / 가능한 participant-days
G = min(1, 인정 총 장 수 / 시즌 공동 목표 장 수)
```

모든 항은 `0~1`, 분모 0이면 공개하지 않는다. 분모는 교회 전체 교인 수가 아니라 앱의 적격 참여자다. 가중치·목표·일일 인정 상한·동점 규칙은 시즌 시작 전에 공개하고 `formulaVersion`으로 고정한다. 규모 편향·소수 고활동 효과를 Beta 3에서 비교 검증한다.

### 20.4 집계·시즌 경계

이벤트 발생 당시의 적격 소속·참여 상태로 기여 원장을 남긴다. 교회 변경 시 과거 기여를 새 교회로 옮기지 않는다. 지연 이벤트 마감·탈퇴·동의 철회 시 정정 정책을 적용하고 `score` projection을 재계산한다. 공개 목록은 미리 집계·캐시하고 요청마다 전체 사용자 스캔을 하지 않는다.

가짜 계정 다중 생성, 비정상 완료 속도, 반복 기기·네트워크 패턴을 보조적으로 탐지한다. 실제 독서·교인 여부를 완벽하게 판별한다고 주장하지 않는다. 의심 시 랭킹 기여만 보류하고 설명·이의제기 경로([24B절](#24b-신규-1인-운영자-고객지원cs정정이의제기-체계))를 제공한다.

---

## 21 공유카드·후원·알림·Analytics

### 21.1 순례 공유카드

순례지도형·잔디형·RPG형·미니멀형 템플릿을 제공한다. 현재 책·진행률·회차·스트릭 표시를 사용자가 선택한다. 닉네임·교회는 기본 OFF이며 저장/공유 전 미리보기에서 확인한다. 로컬 이미지 생성과 Web Share 또는 이미지 저장을 우선한다. 공개 링크 방식은 별도 만료·철회 설계 후 추가한다.

성경 본문 인용은 `quoteShareAllowed`와 인용 한도·출처 표시를 검증한 뒤 제공한다. 진행률만 담는 카드와 성구 카드를 구분한다. 이미지의 숨은 metadata·파일명에 `userId`·교회·인증정보를 넣지 않는다. 사용자의 명시적 공유 동작 없이 외부로 전송하지 않는다.

### 21.2 후원은 게임과 분리

‘나 → 서비스 운영 후원’에 조용히 배치한다. Reader의 후원 팝업·플로팅 버튼·강제 노출을 금지한다. 장비·경험치·진행률·랭킹·스트릭 보호와 연결하지 않는다. 사용 목적과 자발성을 설명한다.

초기에는 운영 주체·결제 제공자·환불·정기 결제 해지·영수증·세무·미성년 결제 조건을 확인한 외부 후원 경로를 사용한다. 앱 서버에 카드번호를 보관하지 않는다. 관련 검토 전에는 실제 결제 버튼을 공개하지 않는다.

### 21.3 Push 개인정보 최소화

FCM은 2차 기능이다. 사용자 동작 후 알림 권한을 요청하고 시간·해지·조용한 시간대를 제공한다. 기본 문구는 ‘설정한 시간이 되었어요’처럼 종교활동을 드러내지 않는 표현으로 한다. ‘오늘의 순례’도 앱 맥락을 드러낼 수 있음을 고려한다. 상세 책·장·교회 알림은 사용자가 별도로 선택한 경우에만 허용한다.

### 21.4 Analytics의 제한

외부 Analytics는 MVP 기본 OFF로 시작한다. 교회 ID, 성구·책·장, 하이라이트, 묵상, `userId`, 복구키, 종교활동 이력을 전송하지 않는다. `reader_open`이나 `chapter_complete`도 앱 맥락·기기 식별자와 결합하면 민감한 활동이 될 수 있으므로 ‘본문이 없으니 익명’이라고 간주하지 않는다.

성과 측정은 접근이 제한된 자체 집계로 우선 구현하고 최소 집단 크기·보유 기간을 정한다. 외부 도입 시 동의·위탁·국외 이전·SDK 자동 수집을 검토한다. URL·오류 추적·세션 리플레이에도 개인정보가 섞이지 않게 allowlist와 차단 시험을 적용한다.

---

## 22 개인정보·민감정보·미성년자 정책

### 22.1 보수적 분류와 출시 검토

계정 식별자와 교회·읽기 기록·하이라이트가 연결되면 신앙·신념을 드러낼 수 있다. 서비스 설계에서는 민감정보 수준으로 보호한다. 개인정보 보호법 제23조의 별도 동의 등 적법 근거와 안전성 조치를 실제 수집 형태에 맞춰 검토한다. 교회 이름만 공개한다는 이유로 개인정보 처리 의무가 사라지지 않는다.[S8]

운영자는 수집 목적·항목·보유 기간·거부 시 영향·철회·열람·정정·삭제 방법, 처리위탁·국외 이전, 연락처, 침해 대응 절차를 확정해야 한다. 이 문서는 개발 기준이며 개인정보 처리방침이나 법률 검토 완료를 대신하지 않는다.

### 22.2 동의와 최소 수집

일반 개인정보 처리, 신앙 관련 정보 처리, 선택적 교회 랭킹 참여, 알림·분석 관련 선택 항목을 구분한다. 필수·선택을 명확히 하고 선택 동의 거부로 읽기 핵심 기능을 부당하게 제한하지 않는다. 동의문 버전·시각·철회를 서버에 기록한다.

정확한 생년월일을 무조건 수집하지 말고 연령 확인에 필요한 최소 방법을 검토한다. 닉네임도 실명 대신 사용할 수 있게 한다. IP·`deviceId`는 운영 목적·보유 기간을 제한하며 ‘익명 계정’이라는 이름이 법적 익명정보를 뜻하지 않음을 문서화한다.

### 22.3 만 14세 미만 처리

MVP는 만 14세 이상 가입만 허용하는 정책을 기본안으로 채택한다. 연령 확인은 인증·서버 프로필 생성 전에 배치하고, 만 14세 미만 응답에는 가입을 중단하는 안내를 제공한다. 단순 체크박스만으로 모든 법적 위험이 해소되는 것은 아니므로 출시 전에 확인 방식의 적정성을 검토한다.

향후 14세 미만을 허용하면 법정대리인 동의와 동의 여부 확인, 아동 눈높이 고지, 보호자 권리 행사·철회·삭제, 최소 보호자 정보, 증빙 보유 정책을 먼저 구현한다. 개인정보 처리에 법상 동의가 필요한 경우의 보호자 동의 요건은 제22조의2를 확인한다.[S9]

### 22.4 보유 기간 결정표

| 데이터 | 출시 전 결정할 기준 |
| --- | --- |
| 프로필·통독·하이라이트 | 서비스 제공 기간, 탈퇴 처리 기한, 사용자 내보내기 |
| 동의·보안 감사·삭제 증빙 | 필요한 근거·최소 항목·기간·접근자 |
| 이벤트 상세·IP·오류 로그 | 목적별 최소 기간, 집계 후 삭제·축약 |
| 백업·Archive·후원 기록 | 복구·법정 의무 구분, 만료 삭제와 복원 후 재삭제 |

임의로 ‘영구 보관’을 기본값으로 두지 않는다. 운영자가 기간표와 예외 사유를 승인하고 TTL/만료 정리 작업을 구현해야 P9 출시 게이트를 통과한다.

---

## 23 AccountDeletionService와 데이터 권리

### 23.1 삭제는 재시도 가능한 서버 작업 (완료 확인·TTL 보완)

Firestore는 부모 문서를 삭제해도 하위 컬렉션이 자동 삭제되지 않는다.[S10] `users` 문서 한 개 삭제를 탈퇴 완료로 구현하지 않는다. 최근 재인증 후 삭제 범위와 미동기화 기록을 안내하고 `deletionJob`을 생성한다.

| 순서 | 작업·검증 |
| :---: | --- |
| 1 | `user.status = DELETING`, 모든 쓰기·세션·복구 경로 차단, 토큰 철회 |
| 2 | `authIdentities`(MOVED 포함)·저장소·하위컬렉션·기여 원장 등 대상 inventory 생성 |
| 3 | 랭킹 기여 제거·재집계, 연결된 공유 링크·FCM token 폐기 |
| 4 | `highlights`, `readingEvents`, `progress`, `positions`, `pilgrimages`, `inventory`, `rewardGrants`, `outbox`, `security` 등 재귀·배치 삭제 |
| 5 | 사용자 업로드·export·검색 색인·Archive의 해당 데이터 정리 |
| 6 | Auth 계정·provider 연결·복구 자격·identity 매핑·`user` 삭제 |
| 7 | 대상 잔존 점검, 최소 삭제 증빙 보관, 완료 상태 제공 |

실행 순서는 종속 관계에 맞게 구현하되 `job`이 필요한 식별자를 잃어버리지 않게 한다. 전체를 단일 거대 트랜잭션으로 처리하지 않는다. lease·fencing token·단계 checkpoint·재시도 backoff·시도 예산·실패 알림·운영자 재개를 제공하며 사용자 요청이 반복되어도 같은 `job`을 반환한다.

**[v3 보완 — Auth 삭제 후 상태 확인 및 TTL 정리]**:
- **6단계 이후 상태 확인**: 6단계에서 Firebase Auth 사용자가 삭제되면 기존 인증 API로 7단계 완료 여부를 조회할 수 없다. 따라서 탈퇴 요청 접수 시 **1회성 단기 만료 비식별 상태 조회 토큰(status receipt token, 해시만 서버 저장)**을 발급해 전용 조회 엔드포인트(`GET /v1/deletion-status`)로 완료 확인을 제공하거나, 접수 시점 안내 후 Auth 삭제와 함께 조회를 종료하는 정책 중 하나를 부록 `D-08`에서 확정한다.
- **미구현 TTL/만료 대상**: `recoverySessions`, `recoveryRateLimits`, 폐기된 `recoveryKeys`/`recoveryVerifiers`, 완료된 `deletionJobs` 증빙, 서버 계정을 생성하지 않고 이탈한 미가입 익명 Auth 사용자에 대해 **Firestore TTL 필드(`expiresAt`) 및 주기적 정리 작업**을 P8에 구현한다.

### 23.2 백업 속 개인정보

즉시 변경할 수 없는 백업은 공개된 보관 기간에 따라 격리·만료 처리하고 일반 서비스 조회에 사용하지 않는다. 복구 시 삭제 tombstone을 먼저 적용해 탈퇴 계정이 부활하지 않게 한다. 법령상 보존이 필요한 최소 자료는 근거·항목·기간을 별도 관리하며 일반 사용자 데이터와 분리한다.

### 23.3 내보내기·철회

사용자 데이터 내려받기는 재인증 후 `job`으로 생성하고 만료된 보호 링크로 제공한다. 계정 정보·회차·진행·하이라이트 anchor 등 이동 가능한 JSON을 포함한다. 라이선스 없는 전체 성경 본문은 내보내기에 포함하지 않는다. 생성 파일과 다운로드 로그도 보유 기간을 제한한다.

랭킹 참여 철회는 신규 기여 즉시 중단과 기존 공개 집계 정정 정책을 적용한다. 민감정보 동의 철회 시 가능한 서비스 범위와 관련 데이터 삭제를 명확히 안내한다.

- [ ] 깊은 하위컬렉션·고아 문서·실패 후 재실행·백업 복원 후 재삭제를 시험했다.
- [ ] 탈퇴 중인 사용자에게 API·worker·복구 서비스가 새 데이터를 쓰지 못한다.

---

## 24 단일 관리자·보안·감사·장애 대응

### 24.1 사람은 한 명, 권한은 분리

`apps/admin`은 별도 앱으로 제공한다. 교회 관리자는 만들지 않는다. 일상 운영 계정은 익명 인증을 금지하고 강한 로그인+MFA를 필수화한다. 연동 계정에 MFA가 설정되었다는 추정만으로 끝내지 말고 관리 세션에서 MFA 수행을 검증할 수 있는 인증 경계를 사용한다.

서버의 `ADMIN` 역할·allowlist·최근 재인증을 확인하고 사용자 검색·제재·본문 공개·라이선스·랭킹 설정에 최소 권한을 적용한다. 관리자 UID·비밀을 코드에 하드코딩하지 않는다. 개발·운영 서비스 계정도 분리한다.

### 24.2 Audit Log

성경 import·publish·rollback, Church 변경·병합, `RankingConfig` 변경, 사용자 제재, 권한 변경, 삭제 job 재개, 백업 복구를 기록한다. `actor`, `action`, `target`, `before/after` 요약 또는 hash, `reason`, `approvalId`, `requestId`, `time`을 남긴다. 토큰·키·하이라이트 본문은 제외한다.

애플리케이션에서 수정 불가능한 append-only 감사 경로와 별도 보존·접근 정책을 둔다. IAM 관리자까지 절대 변조할 수 없다고 주장하지 않는다. 로그 접근과 보존 설정 변경도 감시한다.

### 24.3 비상복구 수단

별도 비상 Cloud Owner 접근 수단, 하드웨어 보안키·복구코드, 안전한 오프라인 보관 위치, 계정 분실 시 복구 절차를 준비한다. 평상시 사용하지 않으며 사용 시 알림·감사·사후 자격 교체를 수행한다. 1인 운영의 부재 위험을 고려해 비상 운영 문서를 남긴다.

### 24.4 Logging과 Incident Runbook

운영 로그는 `requestId`, `endpoint`, `status`, `latency`, `errorCode` 중심으로 구성한다. 개인 식별자도 필요한 보안 로그에서만 제한적으로 사용한다. PIN·Auth Token·복구키·Secret·본문 개인 기록·전체 request body 로깅을 금지한다.

장애 대응은 감지 → 읽기 전용·문제 기능 차단 → 영향 범위 보존 → 이전 배포·본문 버전 롤백 → 무결성 검증 → 사용자 안내 → 재발 방지 순서다. 침해가 의심되면 세션·관리 자격·비밀을 회전하고 통지·신고 의무와 기한은 실제 사건·관할 기준으로 즉시 확인한다.

- [ ] 관리자 MFA 우회·일반 사용자 관리 API 접근·탈취 토큰·debug token 운영 유입을 시험했다.

---

## 24A [신규] 시크릿·키 로테이션 및 IaC

### 24A.1 복구키 HMAC Pepper 무중단 로테이션

- [11.2절](#112-복구키-발급)의 복구키 검증값(`recoveryVerifiers`)을 Secret Manager의 서버 비밀 `pepper` 기반 HMAC으로 계산할 때, 단일 키만 지원하면 키 교체 시 기존 사용자의 유효한 복구키가 모두 무효화된다.
- 따라서 `recoveryVerifiers` 문서에 **`pepperKeyVersion`**(또는 `keyId`)을 함께 저장하고, 서버는 `ACTIVE` 버전 키(신규 발급·재발급용)와 `VERIFY_ONLY` 이전 버전 키를 동시에 로드해 기존 복구키 호환성을 유지한 채 무중단 키 순환이 가능하도록 구현한다.

### 24A.2 인프라 코드화(IaC) 및 재현성

- Cloud Run 서비스 설정(최대 인스턴스, 동시성, CPU/메모리, 요청 timeout, 인증/비로그인 정책), Secret Manager 바인딩, 최소 권한 서비스 계정 IAM, Cloud Scheduler(P8 삭제 작업자 `--due`, TTL 만료 정리), Budget Alert 수신자, Firestore Rules·Indexes 배포를 **콘솔 수동 클릭에만 의존하지 않고 `infra/iac/` 선언 파일(Terraform 또는 재현 가능한 배포 스크립트)로 관리**한다.

---

## 24B [신규] 1인 운영자 고객지원(CS)·정정·이의제기 체계

지시서 각 절에 분산된 운영자 요청(§11.4 계정 병합 지원, §20.1 교회 정보 정정, §20.4 랭킹 보류 이의제기, §22.1 개인정보 권리행사)을 1인 운영 규모에 맞는 단일 창구로 표준화한다.

1. **단일 접수 창구**: 앱 내 `나 → 안내 및 문의`에 운영자 연락처 및 지원 창구(전용 이메일 또는 최소 웹 폼)를 배치하고 개인정보 처리방침과 일치시킨다.
2. **유형별 최소 수집 원칙**:
   - 교회 데이터 정정·추가 요청: 교회명, 공개 주소, 정정 사유(교인 증명·신분증 수집 금지)
   - 랭킹 기여 보류 이의제기: 요청 시점의 비식별 진단 참조 ID(원본 본문·하이라이트 미포함)
   - 개인정보 열람·정정·삭제 요청: 본인 확인에 필요한 최소 인증 정보 및 요청 항목
3. **응답·처리 기준(SLA) 및 감사**: 일반 문의·정정 7영업일 이내 처리 목표, 법정 개인정보 권리행사 및 삭제 문의는 법정 기한 준수(72시간 내 1차 접수 회신 목표)를 기준으로 두고 모든 처리 결과를 `auditLogs`에 기록한다.

---

## 25 비용·성능·5천 명 운영 기준

### 25.1 Blaze와 비용 통제 (Firestore 에디션·리전 고정 보완)

운영은 Blaze 및 결제 계정 연결을 전제로 예산을 산정한다. ‘5천 명은 무료’처럼 가입자 수만으로 비용을 단정하지 않는다. Auth/Identity Platform 선택, DAU·MAU, Firestore 연산, Cloud Run, Storage, CDN, App Check 제공자, Logging, 백업·PITR를 포함한다.[S11]

**[v3 보완 — Firestore Standard 에디션·서울 리전 고정]**: 프로젝트당 무료 할당량은 첫 번째 DB에만 적용되므로([DECISION_FIRESTORE_BILLING.md](file:///C:/Users/Hobae%20studio/The_Pilgrim/docs/DECISION_FIRESTORE_BILLING.md) 참조), `the-pilgrim-prod` 생성 시 **첫 번째 `(default)` 데이터베이스를 처음부터 Standard 에디션, 서울 리전(`asia-northeast3`)으로 생성**한다(Enterprise 에디션 임의 생성 금지).

`Budget Alert`는 지출 상한이나 자동 차단이 아니다.[S12] 월 예산의 50/80/100%와 예측 초과 알림을 기본안으로 설정하고 수신·응답자를 지정한다. Cloud Run 최대 인스턴스·시간 제한·서비스별 quota·요청 제한·비필수 기능 kill switch를 함께 설계한다. 읽기 기록을 잃게 만드는 무조건 전체 종료는 피한다.

### 25.2 계산 가능한 비용 모델

```text
dailyWrites ~= DAU * (acceptedChapters * writesPerCompletion
                    + highlightMutations + positionFlushes)
dailyReads  ~= DAU * sessionReads + workerReads + adminReads
monthlyCost  = DB + API compute + Auth + CDN/egress
             + Storage + logs + backup/PITR + other services
```

예를 들어 DAU 1,000, 하루 3장, 완료당 6 writes라면 완료 흐름만 약 18,000 writes/일이다. 실제 트랜잭션 read·재시도·index·projection 비용은 추가된다. 이 수치는 구조 검토용 예시이며 청구 견적이 아니다. 개발 부하 시험에서 실측 계수를 기록한다.

### 25.3 성능 기본안과 관찰 (초기 번들 예산 보완)

장 단위 본문 다운로드, 캐시·ETag, 경로 분할, 이미지 WebP/AVIF, 제한된 prefetch를 적용한다. 실시간 listener를 전체 사용자·이벤트에 걸지 않는다. 위치 저장은 묶어서 하고 랭킹은 사전 집계·페이지네이션한다. 전체 배열·오프셋 페이지네이션·전역 hot document를 피한다.[S13]

**[v3 보완 — 초기 번들 예산 및 Auth SDK 지연 로딩]**: 비로그인 소개 화면 및 로컬 Reader 진입 경로에서는 Firebase Auth SDK를 초기 청크에 포함하지 않고 **온보딩·계정 연결·동기화 시점에 동적 `import()`**로 분리해 초기 JS 번들 크기(목표: 메인 엔트리 gzip 150 KB 이하, Vite 500 KB 청크 경고 해소)를 관리한다.

베타 검증 목표안: 주요 화면 **LCP 2.5초 이하, INP 200ms 이하, CLS 0.1 이하**를 실제 지원 기기에서 확인한다. API p95는 일반 조회 500ms·완료 1초 이내를 초기 목표로 두고 cold start·네트워크 조건을 함께 기록한다. 달성 보증이 아니라 출시 판단용 목표다.

대시보드는 API 5xx·latency, pending queue 나이, 중복 거부, DB read/write, Cloud Run instance·오류, CDN hit ratio, Auth 실패, 비용, 삭제 job 지연, 백업 결과를 보여준다. 핵심 데이터 유실·중복 보상은 즉시 출시 차단 결함이다.

---

## 26 PITR·예약백업·Export·복구훈련

### 26.1 세 층의 복구

| 수단 | 목적 | 운영 기본안 |
| --- | --- | --- |
| PITR | 짧은 기간의 오삭제·오수정 복구 | `prod` 활성화. 공식 최대 7일 범위와 실제 보존 시각 확인 |
| 예약백업 | 일 단위 안정 스냅샷 | 일일 백업, 보존 기간은 비용·개인정보 정책에 맞춰 승인 |
| 정기 Export | 장기 보관·이전·독립 검증 | 월간 기본안, 암호화·IAM·수명주기 정책 적용 |

PITR·예약백업은 실제 설정·권한·지원 범위에 따라 동작한다.[S14][S15] 백업 생성 성공만으로 복구 가능하다고 판단하지 않는다. Export의 일관성 보장 범위를 확인하고 애플리케이션 checkpoint·필요한 쓰기 정지 절차를 함께 설계한다.

### 26.2 데이터 외의 복구 대상

Firestore만 백업하면 Firebase Auth, Storage 객체, Secret, IAM, Rules, indexes, Cloud Run 설정이 모두 자동 복구되는 것은 아니다. 인증 제공자·내부 ID 매핑, 원본 성경·manifest·license 증빙, 장비 자산, 설정 버전, 배포 artifact, 인프라 선언 파일(`infra/`)을 별도 계획에 포함한다.

### 26.3 실제 복구 훈련

1. 격리된 복구 프로젝트에 지정 시점 데이터를 복원한다.
2. 삭제 tombstone·보유 기간 만료 정책을 먼저 재적용한다.
3. 사용자·이벤트·완료 ledger·보상 수와 checksum을 비교한다.
4. `Progress`·잔디·랭킹을 원장으로 재생성해 결과를 대조한다.
5. 시험 계정의 로그인·연결·읽기·하이라이트·내보내기를 확인한다.
6. API 연결 전환·롤백을 연습하고 소요 시간·누락을 기록한다.

### 26.4 운영 목표

초기 목표안은 핵심 사용자 데이터 **RPO 1시간 이내, RTO 8시간 이내**다. 실제 복구훈련으로 입증한 뒤 운영 약속으로 확정한다. 예약백업만으로 1시간 RPO를 달성한다고 주장하지 않는다. 최소 분기 1회와 주요 schema 변경 후 훈련한다.

백업 접근은 일상 관리자 권한과 구분하고 복원 행동을 감사한다. 복구 데이터에서 실제 사용자 알림·외부 결제를 실행하지 않는다. 실패한 백업, 보존 기간 누락, Export 부재는 자동 알림 대상으로 둔다.

---

## 27 20만 명 확장·DB 이전·Archive

### 27.1 이전은 사용자 수가 아닌 증거로 결정

20만 가입자가 곧 20만 동시접속자는 아니다. DAU, peak RPS, 장 완료 트랜잭션, p95 지연, hot key, 이벤트 보관량, 관계형 질의 요구, 월 비용을 기준으로 Firestore 유지·부분 이전·PostgreSQL 전환을 판단한다.

```ts
interface ReadingRepository {
  commitCompletion(input: ValidatedCompletion): Promise<CompletionResult>;
  getProgress(userId: string, pilgrimageId: string): Promise<ProgressDto>;
}
// Firestore / PostgreSQL adapter가 동일한 업무 계약을 구현한다.
```

서비스는 Firestore `DocumentReference`·`Timestamp`에 종속되지 않는다. Repository는 원자성·유일성·페이지네이션 의미도 정의한다. CRUD 메서드만 감싼 채 트랜잭션 로직을 UI에 남기지 않는다.

### 27.2 안전한 이전 절차

스키마 대응표·stable ID·유일 키 → 백업·dry-run → snapshot backfill → outbox/CDC 기반 변경분 반영 → 건수·hash·업무 불변식 비교 → shadow read → 소수 읽기 전환 → 검증 → 쓰기 전환 → 롤백 유예 순으로 진행한다.

무제한 dual write는 두 DB의 불일치를 만든다. 원천 저장소를 하나로 정하고 outbox로 재전송·재조정한다. 전환 기준 시각·중복 방지·쓰기 중지 또는 fence·장애 시 복귀 범위를 정한다. 인증 공급자 변경과 데이터베이스 이전은 별도 작업으로 관리한다.

### 27.3 Archive 계획

Active Event, Archive Event, Summary를 분리할 수 있도록 schema를 독립 유지한다. MVP부터 복잡한 Archive를 운영할 필요는 없다. 실제 보관량과 비용이 임계값을 넘을 때 비공개 장기 저장으로 이동한다.

Archive manifest에는 `userId` 범위, 기간, `schemaVersion`, event 수, hash, 생성 시각, 복원 경로를 기록한다. 사용자가 과거 순례를 조회·내보내기·삭제할 수 있어야 한다. Archive를 삭제 정책의 예외로 만들지 않는다.

### 27.4 변경 호환성과 재현

`schemaVersion` migration은 전·후 검증, 부분 실패 재시도, 역호환 read 기간, 롤백 또는 전진 복구 계획을 포함한다. `contentVersion` 업데이트로 사용자 진행률을 초기화하지 않는다. 오래된 이벤트를 요약·삭제하기 전에 회차·보상 재현에 필요한 원장 또는 검증된 checkpoint를 보존한다.

- [ ] 새 DB에서도 동일 장 중복 처리, 회차 전환, 탈퇴·기여 제거 계약 테스트가 통과한다.

---

## 28 테스트 전략과 실제 기기 매트릭스

| 계층 | 도구 | 핵심 검증 |
| --- | --- | --- |
| 단위 | Vitest | 진행률 분모·반올림, 매핑, 보상 유일성, 회차 전환, 날짜·스트릭, 랭킹식·Zod |
| 컴포넌트 | React Testing Library | 키보드·포커스, Reader 설정, 상태 안내, 하이라이트·동의, 복귀 카드 |
| 통합 | Emulator Suite + API 테스트 | 소유권·삭제·transaction·outbox·Rules·idempotency·계정 연결(`D3+D2`) |
| E2E | Playwright | 튜토리얼→읽기→완료→보상, offline 5대 경계, 복구, 계정 전환, 공유 |
| 데이터 | Validator·Golden Dataset | 전수 구조·원본 동일성·병합/생략 절·checksum·오류 차단·발행 롤백 |
| 운영 | 부하·복구·보안 시나리오 | 동시 완료·hotspot·비용, PITR 복원, MFA, 탈퇴 재실행, 키 로테이션 |

### 28.1 기기 매트릭스

| 환경 | 최소 확인 항목 |
| --- | --- |
| Android Chrome·Samsung Internet | 좁은/큰 바형, 터치 선택, 설치 PWA·브라우저 양쪽 |
| Galaxy Fold 계열 실기기 | 접힘·펼침·회전·분할창 중 anchor·선택·미전송 기록 유지 |
| iPhone Safari | 주소창·키보드·safe-area·글자 확대·홈 화면 실행 |
| iPad Safari·Android 태블릿 | 세로·가로, 단일/두 페이지, 멀티태스킹 |
| Windows Chrome·Edge | 마우스 선택, 키보드 읽기, 축소 창·고배율 |
| macOS Safari·Firefox | 폰트·줄바꿈·페이지 경계·접근성 |
| Apple 폴더블 대응 슬롯 | 공식 사양·실기기 확보 후 Safari/PWA 접힘·펼침·회전 검수 |

Apple 폴더블의 제품명·출시일·화면 해상도는 이 문서에서 확정하지 않는다. 이전 대화의 구체적 사양을 구현 상수로 사용하지 않는다. Galaxy Fold도 모델명 탐지 대신 가용 영역·기능 감지를 사용한다. 실기기 미검수 상태는 ‘미검증’으로 기록한다.

### 28.2 회귀 시험 합격선

Playwright의 WebKit·모바일 viewport 에뮬레이션은 실제 iOS Safari·폴더블 힌지·PWA 동작 검수를 대신하지 않는다. 지원 브라우저 버전·OS·기기·테스트 날짜를 release matrix에 남긴다. 네트워크 단절·큰 글씨·화면 전환에서 위치 유실과 중복 완료가 없어야 한다.

---

## 29 실행 순서·완료 조건·Beta 성공지표

| 단계 | 구현·산출물 | 다음 단계 진입 조건 |
| --- | --- | --- |
| P0 결정·권리 | 요구사항, ADR, Git 초기화, 부록 D-01~D-10 결정, 원본·동의·지원기기·비용 검토 | 미확정 항목·담당·출시 차단 여부 기록 |
| P1 기반 | Monorepo, dev/prod, CI, API·Repository 골격 | `typecheck`/`lint`/`build`, Emulator smoke 통과 |
| P2 성경 데이터 | Canon·Versification·라이선스·import·Golden·manifest | 오류 0건, 동일성 확인, 사람 Golden 검수·관리자 발행 승인 |
| P3 계정 | 연령·동의·익명·내부 ID·`D2` 연결·`D3` 복구·삭제 골격 | 계정 유실·중복 매핑·권한·R1~R3 차단 시험 통과 |
| P4 Reader | 반응형·페이지/스크롤·anchor·병합절·접근성 | 실제 휴대전화·태블릿·PC 읽기 검수 |
| P5 읽기 원장 | 이벤트·ledger·projection·잔디·idempotency·outbox 경계 | 동시 요청·재전송에도 1회 반영 |
| P6 순례·기록 | 진행률·지도·장비(소급 포함)·픽셀 연출(`18A`)·잔디·하이라이트 정렬 | 보상 유일성·원문 위치·회차 독립성·성능 예산 검증 |
| P7 오프라인 | 캐시·outbox 5대 경계·충돌·PWA 갱신 | 종료·재시작·계정 전환·만료·용량 부족 시험 |
| P8 운영 | Node 24 LTS·IaC·관리자 MFA·감사·삭제/TTL 완성·백업·모니터링·CS | 실제 복구·탈퇴·권한·키 로테이션·비용 알림 시험 |
| P9 MVP Beta | 10~30명 후 50~100명, 복귀 UX(`19A`) 계측 | 본문·보안·데이터 결함 해소, Reader 개선 |
| P10 확장 Beta | 500~1,000명, 랭킹·공유·반복·초월 | 정책·남용·시즌·동기화·기기 검증 |
| P11 운영·확장 | 5천 명 운영, 20만 대비 계측 | 실측 기반 최적화·Archive·이전 판단 |

### 29.1 성과 지표의 정의

첫 순례 시작률은 동의를 마친 신규 사용자 중 첫 장을 승인 완료한 비율로 정의한다. D7/D30 유지율은 같은 가입 코호트의 7일/30일째 유효 읽기 활동 비율로 측정하고 분모·시간대를 고정한다. 한 권·전체 완독률은 해당 순례 시작 코호트와 관찰 기간을 함께 보고한다.

핵심 지표는 **‘7일 이상 중단한 사용자 중 이후 30일 안에 다시 읽은 비율’**이다. 두 번째 순례 시작률, 장 완료 실패율, 복구 성공률, 동기화 지연도 함께 본다. 이 정의는 측정 기본안이며 코호트 크기와 개인정보 보호 기준을 승인해 사용한다.

체류시간·광고 노출·게임 조작 시간을 핵심 KPI로 두지 않는다. Beta 1에서 기준선을 얻고 Beta 2 전에 개선 목표를 정한다. 데이터 유실·본문 오염·권한 우회·중복 보상은 비율 목표와 무관하게 출시 차단 결함이다.

---

## 30 에이전트 공통 작업 규칙·최종 게이트

### 30.1 한 번에 한 단계 (에이전트 공통 계약)

개발 에이전트(Antigravity · Claude · Codex 등)는 요청받은 P단계와 관련 상세 섹션만 구현한다. 작업 전 현재 구조·영향 파일·선행 조건·구현 순서를 확인하고, 구현 후 `typecheck`·`lint`·관련 테스트·`build`를 수행한다. 실패를 고치지 않은 채 다음 단계 완료를 선언하지 않는다. 수행하지 못한 검증은 명확히 보고한다.

기존 코드·테스트·미커밋 변경을 읽고 수정한다. 없는 API·패키지·성경 파일·권리 허가·기기 검증 결과를 만들어내지 않는다. `any` 남용, 핵심 TODO 방치, 하드코딩 사용자·관리자 ID, 검증 없는 DB schema 변경을 금지한다. 불명확한 제품 선택은 가정과 영향을 기록하고 안전한 로컬 작업을 우선한다.

```text
작업 진행 표준 절차:
1) 현재 구조, 영향 파일, 선행 조건과 작업 계획을 보고한다.
2) 해당 P단계 계약(예: 12~15절)을 구현한다.
3) 단위·통합·재현 테스트 및 typecheck/lint/build를 실행한다.
4) 변경 파일, 실행한 검사와 결과, 남은 위험·미검증 사항을 보고한다.
5) 승인 없이 운영 데이터·원본 성경·Secrets를 변경하지 않는다.
```

### 30.2 절대 금지사항

- AI 기억으로 성경 생성·누락 보완·의역, 번역본 혼합, 검증되지 않은 해설 공개.
- 원본 덮어쓰기, 승인 없이 본문 발행, migration 없이 schema 변경, 통독 기록 초기화.
- Secret commit, Admin credential 노출, Firestore Rules 전체 공개, 클라이언트 단독 보상.
- PIN 서버 인증, 닉네임만으로 복구, **Custom Token 기반 복구(v3 추가 금지)**, 사용자 요청 없이 계정 병합·데이터 삭제.
- 개인 신앙점수·개인 공개 순위, 후원자 게임 혜택, 하이라이트 보상, Reader 광고·후원 팝업·WebGL 캔버스 배치.
- ‘실제 독서 100% 검증’, ‘모든 기기 호환’, ‘완전 익명’, ‘무료 운영 보장’이라는 과장.

### 30.3 정식 출시 최종 체크리스트

- [ ] 원본·라이선스·Golden·hash·변경이력·본문 승인 증빙이 있다.
- [ ] 연령·동의·권리행사·보유 기간·TTL·국외 이전·후원 조건을 검토했다.
- [ ] 계정 연결(`D2`)·복구(`D3`)·삭제·중복 완료·오프라인 5대 경계 시험을 통과했다.
- [ ] 관리자 MFA·비상복구·감사·키 로테이션·IaC·Rate Limit·App Check Enforcement를 확인했다.
- [ ] 기기 matrix, 백업 복원, 비용 알림, CS 창구, 장애 대응·롤백을 실제 검증했다.
- [ ] 미해결 출시 차단 결함이 없으며 운영자가 검증 보고서를 승인했다.

---

## 31 공식 근거·확인 기록 I

외부 사실 1차 확인일: `2026-09-20` (v3 문서 통합일: `2026-12-08`). 정책·버전·요금은 개발 착수와 출시 직전에 다시 확인한다. 아래 링크는 검증 근거이며 본 프로젝트의 원본 취득·법률 검토·실기기 시험 완료를 의미하지 않는다.

- **S1. Node.js 지원 일정**: Node.js Release Working Group. Node 22 Maintenance LTS(`2027-04-30` EOL) 및 Node 24 Active LTS 전환 기준. 적용: 4절 런타임 업그레이드 계획. `https://github.com/nodejs/Release`
- **S2. Vite 시작 가이드**: 설치 시점 Node 요구 버전·템플릿·빌드 환경 확인. 적용: 3절 lockfile와 CI 호환성. `https://vite.dev/guide/`
- **S3. Tailwind CSS 호환성**: Tailwind CSS 4의 현대 브라우저 전제와 지원 기준. 적용: 3·28절 브라우저 matrix. `https://tailwindcss.com/docs/compatibility`
- **S4. Hono Node.js 가이드**: Node adapter 기반 실행 구성. 적용: 4절 API 실행 경계. `https://hono.dev/docs/getting-started/nodejs`
- **S5. 대한성서공회 개역한글판 저작권 FAQ**: 저작권료 없이 사용 가능 안내와 성명표시권·동일성유지권 준수. 실제 파일 권리는 별도 확인. 적용: 7절. `https://www.bskorea.or.kr/bbs/board.php?bo_table=copyright_faq&wr_id=5`
- **S6. Firebase Web 익명 인증**: 익명 계정의 provider 연결, Identity Platform 자동 정리의 조건·주의점. 적용: 10절. `https://firebase.google.com/docs/auth/web/anonymous-auth`
- **S7. Firebase App Check**: Auth와의 상호 보완 관계와 모든 악용을 제거하지 않는 한계. 적용: 15절 다층 검증. `https://firebase.google.com/docs/app-check`

> **출처 사용 원칙**: 공식 자료의 기능 설명과 이 문서가 새로 정한 구현 정책을 구분한다. 예를 들어 128-bit 복구키, D3 재바인딩, 랭킹 가중치, Beta 인원, RPO/RTO 목표는 프로젝트 기본안이다. 공식 서비스가 해당 설계를 자동 제공하거나 보장한다는 뜻이 아니다.

---

## 32 공식 근거·확인 기록 II

- **S8. 개인정보 보호법 제23조**: 민감정보 처리 제한·예외 및 보호 조치. 적용: 22절 보수적 데이터 분류·동의 검토. `https://www.law.go.kr/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1029335401`
- **S9. 개인정보 보호법 제22조의2**: 동의가 필요한 만 14세 미만 아동 정보 처리의 법정대리인 동의·확인. 적용: 22절 연령 정책. `https://www.law.go.kr/LSW/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1020398523`
- **S10. Firestore 데이터 삭제**: 문서 삭제 시 하위컬렉션이 자동 삭제되지 않는 동작. 적용: 23절 AccountDeletionService. `https://firebase.google.com/docs/firestore/manage-data/delete-data`
- **S11. Firebase 요금**: 서비스·요금제별 비용 확인용. 이 문서는 무료 한도 숫자를 고정하지 않는다. 적용: 25절. `https://firebase.google.com/pricing`
- **S12. Google Cloud Budget Alert**: 예산 알림은 사용량·지출을 자동 제한하는 상한이 아니다. 적용: 25절 비용 보호. `https://docs.cloud.google.com/billing/docs/how-to/budgets`
- **S13. Firestore 모범 사례**: hotspot·인덱스·대규모 연산 설계 검토. 적용: 25·27절 비용·확장. `https://firebase.google.com/docs/firestore/best-practices`
- **S14. Firestore PITR**: 복구 가능 시점·활성화·복구 절차. 적용: 26절 단기 복구. `https://firebase.google.com/docs/firestore/use-pitr`
- **S15. Firestore 백업·복원**: 예약 백업 설정·보존·복원 절차. 적용: 26절 예약백업·훈련. `https://firebase.google.com/docs/firestore/backups`

### 최종 개발 판단 기준

새 기능을 추가하기 전에 **‘이 기능이 사용자를 말씀으로 다시 돌아가게 하는가’**를 확인한다. 사용자가 한 장을 읽고, 기록을 믿고, 여정을 이어가며, 완독 후 다시 성경을 펼치고 싶어지는 경험을 기준으로 개발한다.

---

## 부록 A. 운영자 단일 의사결정표 (`D-01 ~ D-10`)

클린 리부트(`P0` 착수) 및 정식 출시 전 운영자가 최종 확정·서명해야 할 항목을 단일 표로 통합한다.

| 번호 | 결정 항목 | 선택지 및 권장안 | 미확정 시 차단되는 단계 | 현재 상태 |
| :---: | :--- | :--- | :--- | :--- |
| **D-01** | **복구 계정 보호 설계 (`D3+D2+D5`)** | 권장: Custom token 폐기·새 익명 UID 재바인딩(`D3`) + Google `sub` 승인(`D2`) + 가능 시 클라이언트 삭제 차단(`D5`), 충돌 시 Google 소유자 우선 | P3 계정 · P9 Beta | 확정 (2026-12-08: Custom Token 폐기 · 새 익명 UID 재바인딩(D3) + Google `sub` 서버 승인(D2) + 프로젝트 지원 확인 조건부 클라이언트 삭제 차단(D5), 충돌 시 Google 소유자 우선) |
| **D-02** | **운영 런타임 Node.js 24 LTS 전환** | 권장: P8 클라우드 구성 전 Node 24 Active LTS로 상향 (Node 22 EOL 2027-04-30 대비) | P8 운영 · 정식 출시 | 확정·완료 (2026-12-09: Node 24 LTS 컨테이너·Cloud Run `pilgrim-api` / Jobs 배포 완료) |
| **D-03** | **픽셀 아트 렌더링 방식 (`pixelcore`)** | 선택: 정적 SVG 유지 vs 홈·지도·가방 한정 `pixelcore` WebGL2 고도화 (Reader 제외·폴백 준수) | P6 비주얼 · P9 Beta | 확정 (2026-12-08: `pixelcore` WebGL2 + 빌드 타임 정적 PNG 폴백 채택, Reader 제외) |
| **D-04** | **1차 출시(MVP) 장비 카탈로그 범위** | 선택: 66권 전체 개별 장비 vs 대표 권역·주요 책(12~15종) 우선 + 이후 소급 지급 | P6 콘텐츠 · P9 Beta | 확정 (2026-12-08: 옵션 B — 1차 대표 14종 장비 + 전 66권 완독 인장 + 추후 멱등 소급 지급) |
| **D-05** | **KRV1961 Golden 표본 사람 검수·발행 승인** | 공식 HAN 1,189장 자동 검사 오류 0건 기반 → 사람 대조 Golden Dataset 확정 및 `publishAllowed=true` 승인 | P2 발행 · P9 Beta | 확정·완료 (2026-12-10: 22표본 `--strict` 통과 + 비공개 GCS `the-pilgrim-prod-bible-cdn` 불변 아티팩트 업로드·`publishAllowed=true` 운영 전환 완료) |
| **D-06** | **오프라인 본문 캐시·완료 허용 정책** | 현행 `false/false` 유지 여부 vs 권리·용량·신뢰 등급 설계 후 허용 | P7 최종 정책 · P9 Beta | 확정 (2026-12-10: Beta 1 현행 `contentCacheAllowed=false` / `offlineCompletionAllowed=false` 유지 확정) |
| **D-07** | **개인정보 처리방침·동의문·보유 기간·TTL 확정** | 운영 동의문·보유 기간표(만료·TTL 대상 포함) 법률/운영자 검토·승인 | P3 실제 가입 · P9 Beta | 확정 (2026-12-13: 운영자 검토 완료 · [privacy-policy-and-consents-draft.md](file:///C:/Users/%ED%98%B8%EB%B0%B0/the-pilgrim-v3/docs/legal/privacy-policy-and-consents-draft.md) 및 앱 `/me` 법적 고지·TTL·문의 창구 반영, Beta 1 적용) |
| **D-08** | **탈퇴 완료 후 사용자 확인 수단** | 단기 비식별 상태 조회 토큰(`GET /v1/deletion-status`) 제공 vs 접수 안내 후 Auth 삭제 시 조회 종료 | P8 삭제 운영화 · P9 Beta | 확정 (2026-12-10: 단기 비식별 상태 조회 토큰 `GET /v1/deletion-status` · 30일 TTL 제공 확정) |
| **D-09** | **Git 원격·`prod` 프로젝트 분리 및 관리자 MFA** | `.gitignore` 검증 후 원격 연결, `the-pilgrim-prod` 생성(Standard/`asia-northeast3`), 관리자 MFA·비상복구 수단 구축 | P8 클라우드 운영 · 정식 출시 | 확정·완료 (2026-12-09: `hobae0612/the-pilgrim-v3` 공개 원격·`the-pilgrim-prod` Standard/PITR/Backup·TOTP MFA+Allowlist 구축 완료) |
| **D-10** | **서버 Outbox 및 교회 랭킹 정책 확정** | P5~P9 기간 `COMPLETION_ACCEPTED` 발행/만료 정책 정리 및 P10 교회 랭킹 가중치·임계값·이의제기 절차 승인 | P5/P8 정리 · P10 확장 Beta | 확정 (2026-12-10: Beta 1 현행 `RANKING_V1` 기본값 — 최소 5명·일일 5장·30일 쿨다운·가중치 40/30/20/10%·7일 Outbox TTL 확정) |
