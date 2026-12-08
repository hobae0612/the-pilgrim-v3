# 02. 사용자 여정(UX) · 픽셀 RPG 세계관 · `pixelcore` 렌더링 설계도

> **문서 지위**: THE PILGRIM v3 아키텍처 설계도 #2 (`D-03` · `D-04` 결정 기준 및 P4·P6·P9 UX/비주얼 구현 기준)  
> **기준 문서**: [THE_PILGRIM_최종_개발_지시서_v3.md](../THE_PILGRIM_최종_개발_지시서_v3.md) (§02, §16, §18, §18A, §19, §19A) · [01-domain-and-state-architecture.md](./01-domain-and-state-architecture.md)  
> **작성일**: 2026-12-08  
> **핵심 방향**: **“새벽의 종이, 절제된 픽셀 순례”** — 모던 UI 약 70% : 픽셀 RPG 약 30%. 성경이 콘텐츠이고 게임은 동기부여이며, 사용자의 신앙을 점수화하지 않는다.

---

## 1. 정보 구조(IA) & 5개 주 메뉴 화면 설계

### 1.1 전체 내비게이션 & 온보딩 게이트

연령(만 14세 이상)과 필수 동의를 확인하기 전에는 서버 계정이나 신앙 기록을 생성하지 않는다. 온보딩 이전에는 개인정보를 전송하지 않는 로컬 소개 화면만 노출한다.

```mermaid
flowchart TD
  INTRO["로컬 소개 화면 (개인정보 미전송)"] --> GATE_AGE["연령 확인 (만 14세 이상)"]
  GATE_AGE -->|"14세 미만"| BLOCK["가입 중단 안내"]
  GATE_AGE -->|"14세 이상"| CONSENT["개인정보 고지 및 필수/선택 동의"]
  CONSENT --> AUTH["Firebase 익명 인증 및 내부 userId 발급"]
  AUTH --> ONBOARD["닉네임 / 선택 기기 PIN / 복구키 보관 안내"]
  ONBOARD --> OPT_CHURCH["선택: 소속 교회 및 공동 랭킹 참여 (기본 OFF)"]
  OPT_CHURCH --> APP["5개 주 메뉴 앱 진입"]

  APP --> HOME["홈 (오늘 읽기 / 복귀 카드 / 순례 풍경 / 잔디)"]
  APP --> JOURNEY["순례 (천로역정 12거점 지도 / 책별 진행률 / 회차 기록)"]
  APP --> WORD["말씀 (KRV1961 Reader / 나의 말씀 하이라이트)"]
  APP --> BAG["가방 (책 완독 장비 도감 / 4슬롯 착용 / 순례자 미리보기)"]
  APP --> ME["나 (계정·Google 연결·복구키·PIN·공유·후원·접근성·문의)"]
```

### 1.2 5개 주 메뉴 책임 및 시각 비율

| 메뉴 | UI : 픽셀 비율 | 핵심 책임 및 포함 요소 | 절대 금지 요소 |
| --- | --- | --- | --- |
| **홈** | 65% UI : 35% 픽셀 | 최상단 **이탈 복귀 카드**(7일+ 중단 시) 또는 **오늘 읽기 이어서** 원탭 CTA, 현재 순례 거점이 반영된 **`HomeLandscape`** 픽셀 풍경, 현재 책·전체 진행률, 말씀 잔디(Asia/Seoul), 다음 보상 예고, (참여자 한정) 교회 공동 목표 요약 | 개인 순위 비교, 끊긴 스트릭 비난 문구, 후원 팝업 |
| **순례** | 40% UI : 60% 픽셀 | 천로역정(1678) 모티프 **12개 상징 거점 지도(`JourneyMap`)**, 서버 승인 `Progress` 기반 순례자 위치, 66권 책별 진행률 목록, 완료된 과거 순례 회차 조회 및 새 순례 시작 | 실제 성경 역사·지리 지도와의 혼동 표기, 클라이언트 임의 진행률 변경 |
| **말씀** | **100% 모던 UI (픽셀 0%)** | **최우선 화면**: KRV1961 장 단위 Reader(세로 스크롤/페이지 넘김, 병합 절 `18-19` 보존, 보기 설정 떠 있는 패널, UTF-16 하이라이트 선택), 서브탭 `나의 말씀`(최신순/성경순 필터 목록) | **WebGL2/canvas/배경 입자/글자 애니메이션/광고/후원 플로팅 버튼/픽셀 서체** |
| **가방** | 50% UI : 50% 픽셀 | 책 완독 장비 컬렉션 도감, **순례자 코스메틱 4슬롯 장착 미리보기(`PilgrimPreview`)**, 반복 통독 강화(`level 1~5`) 외형 비교, 미획득 장비 획득 조건 안내 | 유료 장비, 가챠/확률형 뽑기, 랭킹 점수/읽기 속도 가산치 |
| **나** | **100% 모던 UI** | 계정 상태(익명/Google D2 연결 상태), 128-bit 복구키 재발급, 기기 PIN 설정, 선택적 교회 선택(30일 주기)·랭킹 참여 토글, 순례 공유카드 생성, 접근성 설정(글자·줄간격·다크·고대비·동작 줄이기), 조용한 후원 메뉴, `안내 및 문의`(CS 창구), 데이터 내보내기/탈퇴 | 후원 강제 노출, 닉네임+PIN 서버 복구 |

### 1.3 반응형 레이아웃 기준 (`Container Query` 우선)

전체 viewport 폭보다 컴포넌트(`home`, `reader-panel`)의 **Container Query**를 우선 적용한다.

| 구간 (`CSS px`) | 메뉴 배치 | 홈 & 순례 구성 | 말씀 Reader 구성 |
| --- | --- | --- | --- |
| `Compact < 600` | 하단 고정 탭바 (`safe-area` 포함) | 글 위 · `HomeLandscape(compact)` 아래, 지도 가로 스크롤 | 화면 끝까지 채우는 단일 본문 + 한 줄 도구 + 접힌 보기 설정 |
| `Medium 600~899` | 하단 탭바 유지 | 넓은 단일 열 또는 2열 요약 카드 | 넓은 단일 본문 (최대 줄폭 34em 유지) + 선택 보조 패널 |
| `Expanded 900~1199` | 좌측 사이드 내비 (208px) | 히어로 좌·우 분할 (`HomeLandscape(wide)`), 지도·잔디 2단 | 충분한 줄폭일 때 두 페이지 또는 본문 + 하이라이트 패널 |
| `Wide >= 1200` | 좌측 사이드 내비 (240px) | 넓은 순례 대시보드 + 풍경 풀 뷰 | 중앙 Reader(34em 제한) + 좌측 책/장 탐색 + 우측 진행·하이라이트 |

---

## 2. 3대 사용자 루프 & 이탈 복귀 UX (`§19A`)

### 2.1 핵심 순환 구조

```mermaid
flowchart LR
  subgraph LoopA["Loop A: Daily Pilgrimage"]
    A1["홈: 오늘 읽기 1탭"] --> A2["Reader: 장 읽기 및 마지막 구간 도달"]
    A2 --> A3["인라인 완료 배너 -> 서버 승인"]
    A3 --> A4["순례자 1스텝 이동 + 잔디 점등"]
  end

  subgraph LoopB["Loop B: Comeback UX (Core KPI)"]
    B1["7일 이상 미활동 감지"] --> B2["홈 최상단 복귀 카드: 가볍게 1장 이어 읽기"]
    B2 --> B3["직전 ReadingPosition 원탭 진입"]
    B3 --> B4["충돌/미동기화 시 부드러운 선택 배너"]
  end

  subgraph LoopC["Loop C: Completion & Legacy"]
    C1["한 권 마지막 장 승인"] --> C2["서버 RewardGrant 발급 + 기념 모달"]
    C2 --> C3["가방 코스메틱 장착 & 공유카드"]
    C1 -->|"66권 전체 완독"| C4["순례 COMPLETED 고정 + 새 순례 시작하기"]
  end
```

### 2.2 이탈 복귀 UX 상세 명세 (`§19A`)

v3 최우선 성과 지표인 **“7일 이상 중단한 사용자 중 30일 내 재독률”**을 높이기 위해, 재방문 첫 화면의 마찰과 심리적 부담을 0에 가깝게 낮춘다.

1. **복귀 상태 판별**: 마지막 승인 완료일(`effectiveDate`) 기준 미활동 경과일(기본값 `7일 이상`, `configVersion` 관리)이 넘은 사용자는 `isReturningPilgrim = true` 상태로 홈을 렌더링한다.
2. **홈 최상단 복귀 카드**:
   - 빈 잔디 칸이나 “0일 연속” 숫자를 상단에 크게 두지 않는다.
   - 대신 최상단에 **“[책 이름 N장]에서 멈춘 걸음이 기다리고 있어요”** 카드와 **“가볍게 1장 이어 읽기”** 원탭 버튼을 배치한다. 누르면 즉시 저장된 `ReadingPosition`(UTF-16 절 anchor)으로 스크롤된 Reader가 열린다.
3. **기기 변경·오프라인 충돌 연결**: 복귀 시 서버에 타 기기의 더 최신 `ReadingPosition`이 있거나 로컬 IndexedDB에 미전송 대기열이 남아 있으면, 복귀 카드 아래에 조용한 선택 배너(`이 기기에서 이어 읽기` / `동기화 대기 N건 확인`)를 연결한다.

### 2.3 카피라이팅 원칙 (금지 vs 권장)

| 상황 | 절대 금지 표현 | 권장 표현 |
| --- | --- | --- |
| 장기 중단 후 복귀 | “연속 기록이 끊겼습니다”, “N일째 밀렸습니다”, “스트릭 초기화!” | **“오늘부터 다시 걸을 수 있어요”**, **“이전 N장의 걸음은 그대로 남아 있습니다”** |
| 책 완독 / 반복 순례 | “신앙 레벨 UP”, “상위 5% 달성”, “점수 +100” | **“[책 이름] 통독을 마쳤어요”**, **“두 번째 순례를 시작할 수 있어요”** |
| 익명 계정 안내 | “완전 익명으로 영구 보관됩니다” | **“기기 초기화 시 접근을 잃을 수 있어요. 복구키나 Google 연결을 권장합니다”** |
| 오프라인 대기 상태 | “읽기 완료! (미전송인데 확정처럼 표시)” | **“오프라인 대기 중 — 연결되면 서버에서 확정됩니다”** |

---

## 3. 천로역정(1678) 모티프 순례 지도 & 12개 거점 설계

### 3.1 상징 여정 원칙

- 순례 지도는 존 번연의 **천로역정(1678) 모티프를 재해석한 상징적 여정**이며, 성경 속 실제 역사·지리(이스라엘/지중해 지도)가 아님을 지도 하단에 명확히 표기한다.
- 현대 번역문·특정 출판물 삽화·타 게임 에셋을 복제하지 않는다.
- 지도 위 순례자의 좌표는 오직 서버가 승인한 `completedCount / totalUnits` 비율에서 결정적으로 파생한다.

### 3.2 12개 상징 거점 테이블 (`PilgrimageStageConfig` v1)

| 순서 | `stageId` | 거점명 (한글) | 진행률 구간 (`minRatio ~ maxRatio`) | 풍경 · `pixelcore` 조명 분위기 |
| :---: | --- | --- | :---: | --- |
| 1 | `CITY_GATE` | 성 밖의 첫걸음 | `0.00 ~ 0.05` | 어스름한 성벽 밖 들판, 좁은 오솔길, 먼 지평선의 첫 여명 |
| 2 | `WICKET_GATE` | 좁은 문 | `0.05 ~ 0.12` | 돌담과 아치형 작은 문, 문 위 등불(soft emissive), 정적 안내표 |
| 3 | `INTERPRETER_HOUSE` | 해석자의 집 | `0.12 ~ 0.20` | 따뜻한 촛불이 켜진 돌집 창문, 안뜰 정원, 이슬 맺힌 풀 |
| 4 | `HILL_OF_THE_CROSS` | 언덕 위의 쉼 | `0.20 ~ 0.30` | 완만한 언덕길, 맑은 새벽빛이 구름 사이로 비치는 트인 능선 |
| 5 | `HILL_DIFFICULTY` | 가파른 오르막길 | `0.30 ~ 0.39` | 바위 계단과 세 갈래 갈림길, 정자 쉼터, 짙은 숲 그늘 |
| 6 | `PALACE_BEAUTIFUL` | 아름다운 쉼의 집 | `0.39 ~ 0.48` | 산등성이 위의 석조 회랑과 아치 창, 저녁 노을이 물든 지붕 |
| 7 | `VALLEY_OF_HUMILITY` | 낮은 들판의 골짜기 | `0.48 ~ 0.56` | 안개가 낮게 깔린 목초지, 잔잔한 시냇물 반사(`bakeReflection`) |
| 8 | `VALLEY_OF_SHADOW` | 깊은 어둠의 골짜기 | `0.56 ~ 0.65` | 좁은 협곡과 바위, 등불 하나에 의지해 걷는 고요한 야경 |
| 9 | `QUIET_BYWAY` | 장터 너머 우회길 | `0.65 ~ 0.74` | 북적이는 멀리 불빛을 뒤로하고 강변을 따라 이어지는 고요한 길 |
| 10 | `DELECTABLE_MOUNTAINS` | 기쁨의 산마루 | `0.74 ~ 0.84` | 탁 트인 고원, 양 떼가 풀을 뜯는 목초지, 먼 시온의 빛 |
| 11 | `LAND_OF_BEULAH` | 쁄라의 들판 | `0.84 ~ 0.94` | 황금빛 들판과 과수원, 강 건너 성곽이 보이기 시작하는 정원 |
| 12 | `CELESTIAL_GATE` | 빛나는 성문 | `0.94 ~ 1.00` | 강 위의 나루와 황금빛·새벽빛이 감도는 높은 성문(완독 축하 지점) |

### 3.3 순례자 좌표 결정 스키마 (`@pilgrim/config` · `@pilgrim/game-core`)

```ts
export interface PilgrimageStageConfig {
  id: string;
  order: number;
  nameKo: string;
  minRatio: number;
  maxRatio: number;
  mapAnchor: { x: number; y: number }; // 880x320 논리 좌표계 위 고정 경로점
  moodKey: 'DAWN' | 'WARM_LANTERN' | 'VALLEY_MIST' | 'DEEP_NIGHT' | 'GOLDEN_GATE';
}

export function resolvePilgrimMapPosition(
  completedCount: number,
  totalUnits: number,
  stages: readonly PilgrimageStageConfig[],
): {
  ratio: number;
  currentStage: PilgrimageStageConfig;
  point: { x: number; y: number };
} {
  // totalUnits == 0 방어, stages 경로 폴리라인 위 선형 보간으로 결정적 좌표 산출
}
```

---

## 4. 장비 카탈로그(`D-04` 초안) · 착용 슬롯 · 반복 통독 강화

### 4.1 `D-04` 1차 출시(MVP) 범위 제안

| 옵션 | 내용 | 장단점 | 권장 여부 |
| --- | --- | --- | --- |
| **옵션 A**: 66권 전체 개별 장비 | MVP부터 66종 아이템과 아트를 모두 제작 | 도감 풍성하나 초기 아트 공수 과다(Beta 일정 지연) | 보류 |
| **옵션 B (권장안)**: **핵심 대표 14종 + 전 66권 완독 인장** | 66권 모두 완독 시 즉시 **책 완독 인장(기록)**을 부여하되, **대표 14권(구약 8 + 신약 6)**에 코스메틱 장비를 우선 배치. 추후 새 장비 추가 시 기존 완독자에게 `RewardGrant` 유일 키로 **멱등 소급 지급** | MVP 품질과 일정을 동시에 지키며 추후 확장도 데이터 손실 없이 자연스러움 | **권장 (D-04)** |

### 4.2 1차 대표 장비 14종 카탈로그 초안 (코스메틱 슬롯 4종)

착용 슬롯은 순례자 실루엣에서 1× 픽셀 크기로도 명확히 구분되는 **4종(`STAFF`, `LAMP`, `BOOTS`, `CLOAK_BAG`)**으로 구성한다.

| # | `itemId` | 대상 책 (`sourceBookId`) | 착용 슬롯 | 아이템명 (안) | 픽셀 실루엣 특징 |
| :---: | --- | --- | --- | --- | --- |
| 1 | `GEN_TRAVELER_CLOAK` | 창세기 (`GEN`) | `CLOAK_BAG` | 약속의 들판 망토 | 어스름한 모래색·이끼색 겉옷 |
| 2 | `MOSES_STAFF` | 출애굽기 (`EXO`) | `STAFF` | 광야의 지팡이 | v3 확정 예시 아이템. 마디 진 단단한 나무 지팡이 |
| 3 | `JOS_CROSSING_BOOTS` | 여호수아 (`JOS`) | `BOOTS` | 요단 가죽 신발 | 강가를 건너는 튼튼한 갈색 가죽 부츠 |
| 4 | `PSA_DAWN_HARP_BAG` | 시편 (`PSA`) | `CLOAK_BAG` | 새벽의 시편 배낭 | 작은 수금 장식이 달린 천 순례 가방 |
| 5 | `PRO_WISDOM_LAMP` | 잠언 (`PRO`) | `LAMP` | 지혜의 황동 등불 | 따뜻한 호박색 불빛의 손등불 |
| 6 | `ISA_WATCHMAN_CLOAK` | 이사야 (`ISA`) | `CLOAK_BAG` | 파수꾼의 외투 | 높은 산바람을 막는 짙은 숲색 후드 망토 |
| 7 | `DAN_IRON_LAMP` | 다니엘 (`DAN`) | `LAMP` | 창가의 밤등불 | 사각형 격자 틀의 은은한 석유 등불 |
| 8 | `JON_SEA_BOOTS` | 요나 (`JON`) | `BOOTS` | 항해자의 장화 | 비와 물결을 견디는 접이식 긴 장화 |
| 9 | `MAT_MOUNTAIN_STAFF` | 마태복음 (`MAT`) | `STAFF` | 산상 지팡이 | 둥근 손잡이가 있는 참나무 순례 지팡이 |
| 10 | `LUK_SAMARITAN_BAG` | 누가복음 (`LUK`) | `CLOAK_BAG` | 길 위의 구급 배낭 | 올리브 기름병이 꽂힌 가죽 숄더백 |
| 11 | `JHN_LIVING_LAMP` | 요한복음 (`JHN`) | `LAMP` | 말씀의 빛 등불 | 맑고 밝은 빛이 뻗는 유리 등불 |
| 12 | `ACT_WITNESS_BOOTS` | 사도행전 (`ACT`) | `BOOTS` | 땅끝의 순례 신발 | 먼 길용 끈 매는 여행자 신발 |
| 13 | `ROM_PEACE_STAFF` | 로마서 (`ROM`) | `STAFF` | 화평의 지팡이 | 매끈한 올리브나무 지팡이 |
| 14 | `REV_MORNING_LAMP` | 요한계시록 (`REV`) | `LAMP` | 새벽별 등불 | 별 모양 창을 가진 황금빛 등불 |

### 4.3 반복 통독 강화 단계 (`Inventory.level`)

동일한 책을 다음 순례 회차(`pilgrimageId`)에서 다시 완독할 때마다 서버가 `Inventory.level`을 올리고 `cosmeticVariant`를 해금한다. **어떠한 단계도 랭킹 점수나 읽기 판정에 영향을 주지 않는다.**

| 회차 완독 | `level` | `cosmeticVariant` (시각 변화) |
| :---: | :---: | --- |
| 1회차 완독 | `1` | 기본 형태 (소박한 천/나무/황동) |
| 2회차 완독 | `2` | `TRIMMED` (가장자리 스티치·금속 테두리 장식 추가) |
| 3회차 완독 | `3` | `GLOW_ACCENT` (등불·장식에 미세한 warm amber 픽셀 점 강조) |
| 5회차 완독 | `4` | `HERITAGE` (고전 순례자 문양 배색 해금) |
| 10회차 완독 | `5` | `DAWN_CROWN` (새벽빛 은은한 림라이트 테두리 변형 해금) |

---

## 5. `pixelcore` (WebGL2) 렌더링 아키텍처 & 폴백 설계 (`D-03` · `§18A`)

### 5.1 `pixelcore` 6대 프리미티브 & 10대 법칙 적용 매핑

`pixelcore`는 스프라이트 시트나 미리 그린 비트맵을 붙이지 않고, **깊이 평면·법선·재질·연산된 2D 조명**을 코드로 조합하는 절차적 WebGL2 엔진이다.

| 프리미티브 | 역할 | THE PILGRIM 적용 규칙 |
| --- | --- | --- |
| **PLANE** | 깊이 밴드·시차·명도 범위·안개 비율(`layerStack`) | 4~5개 평면 구성(하늘 → 먼 산 → 중간 숲/언덕 → 순례길 플레이 평면 → 전경 실루엣). 배경 70% 고요 / 30% 디테일, 각 배경 평면은 화면의 8% 이상 차지 |
| **SHAPE** | 실루엣 마스크(`shapePoly`, `shapeProfile`, `shapeBlob`, `shapeEdge`) | 계단형 언덕, 천로역정 거점 건축물, 순례자(최소 높이 `14 px` 이상 유지), 4대 장비 실루엣. 외곽선 남발 금지(세계 배경은 무외곽선 또는 절제된 명암 분리) |
| **FORM** | 픽셀별 표면 좌표 `u, v`, 법선 `normal`, 깊이 오프셋(`formPlane`, `formRound`, `formRelief`) | 평면 채우기 금지(화면 2.5% 이상 면적은 반드시 light 뷰에서 명암이 갈리도록 법선·요철 부여) |
| **MATERIAL** | 언릿 알베도 램프, 패턴, 마모, 발광, 반사(`paintSurface`, `patternOf`) | **조명을 미리 칠하지 않은 중립 명도의 언릿 알베도만 작성** (벽돌, 이끼 낀 돌, 흙길, 나뭇결, 잔잔한 물면, 황동 등불) |
| **LIGHT OPERATOR** | 주광(`keyLight`), 지역 등불(`addLight`), AO(`bakeOcclusion`), 반사(`bakeReflection`), 블룸, 팔레트 스냅 | 라이트(새벽)/다크(밤) 테마를 별도 이미지로 그리지 않고 **동일한 씬의 조명 연산자와 팔레트(`≤ 256` 색, `mixRamps`)만 교체**해 구현. 창문은 `soft: true` 면광원 사용, 인위적 원형 후광(drawn halo) 금지 |
| **MOTION OPERATOR** | 시간 기반 정수 픽셀 이동(`createPart`, `createWarp`, `createField`) | `1/60s` 고정 틱 위 held steps, 반드시 **정수 픽셀(`2 px` 이상 변위) 이동**으로 sub-pixel 떨림 방지, 결정적 **seeded RNG만 사용(`Math.random` 금지)** |

### 5.2 3대 픽셀 씬(Scene) 규격

| 씬 ID | 위치 | 논리 해상도(art-px) & 배율 | 구성 및 동적 요소 |
| --- | --- | --- | --- |
| **`HomeLandscape`** | `홈` 상단 히어로 | `Compact`: `320×160` / `Wide`: `480×200` (정수 배율 `1x/2x/3x`) | 현재 순례 거점(`PilgrimageStageConfig.moodKey`)에 맞춰 하늘·거점 실루엣·등불이 변화. 구름·물결 등 최소한의 절제된 움직임 |
| **`JourneyMap`** | `순례` 지도 | `880×320` (가로 스크롤 컨테이너 내부 정수 배율) | 12개 상징 거점 랜드마크가 배치된 파노라마 길. 장 완료 승인 이벤트 직후에만 순례자가 다음 위치로 짧게 이동 후 정지 |
| **`PilgrimPreview`** | `가방` 상단 | `160×120` (정수 배율 `3x/4x`) | 최소 `14px` 이상 바닥 규격을 지키는 순례자(또는 전용 피규어 킷) 위에 `STAFF`, `LAMP`, `BOOTS`, `CLOAK_BAG` 4슬롯 및 강화 단계(`level 1~5`)를 합성 표시 |

### 5.3 라이트(새벽 종이) ↔ 다크(달빛 밤) Computed 2D Lighting 전환

```mermaid
flowchart LR
  SCENE["단일 Unlit 씬 데이터 (Albedo + Normal + Depth + Emitter)"] --> THEME{"사용자 테마?"}
  THEME -->|"Light: 새벽의 종이"| KEY_DAY["Key: 우측 지평선 여명 (#f3c98b) + 차가운 하늘 Fill + 약한 안개"]
  THEME -->|"Dark: 달빛 밤"| KEY_NIGHT["Key: 상단 달빛 (#6f8fa6) + 거점 창문/등불 Warm Point Light (#e8a848)"]
  KEY_DAY --> SNAP_DAY["팔레트 스냅 (<= 256색, 새벽 톤) -> Canvas 1x 정수 배율"]
  KEY_NIGHT --> SNAP_NIGHT["팔레트 스냅 (<= 256색, 깊은 숲 밤 톤) -> Canvas 1x 정수 배율"]
```

### 5.4 성능 · 배터리 · 접근성 · 정적 폴백 가드레일 (필수)

1. **번들 격리 및 지연 로딩**: `pixelcore` 엔진과 씬 코드는 `React.lazy` / 동적 `import()`로 분리해 `말씀` Reader·초기 온보딩·`apps/admin` 청크에 1바이트도 섞이지 않게 한다.
2. **4중 자동 정지(Pause) 계약**:
   - `window.matchMedia('(prefers-reduced-motion: reduce)').matches === true`
   - 앱 내 설정 `동작 줄이기(calmMotion) === true`
   - `document.visibilityState === 'hidden'` (백그라운드 탭/앱 전환)
   - `IntersectionObserver` 기준 캔버스가 뷰포트 밖으로 벗어남
   → 위 중 하나라도 참이면 즉시 애니메이션 루프를 멈추고 **0프레임 정적 이미지(또는 1회 렌더링 후 정지)**만 유지한다.
3. **FPS·해상도 제한**: 활성 상태에서도 최대 `24~30fps` 상한(내부 `1/60s` 틱 기반 held steps)을 두며, 상시 루프가 불필요한 `JourneyMap`·`PilgrimPreview`는 **장 완료 이동이나 장착 변경 연출(약 1.5~2.4초) 후 자동 정지**한다.
4. **빌드 타임 정적 PNG/SVG 폴백 파이프라인**:
   - `pixelcore`의 headless 캡처 도구(`scripts/shot.mjs`)를 빌드 파이프라인에 연동해 `HomeLandscape(Compact/Wide × Light/Dark)`와 `JourneyMap(Light/Dark)` 정적 PNG를 사전 생성해 둔다.
   - ① 초기 페이지 진입 시 WebGL2 로딩 전 **즉시 LCP 포스터로 표시**(LCP ≤ 2.5초 보호), ② `reduced-motion` 켜진 사용자, ③ WebGL2 미지원 브라우저 또는 `webglcontextlost` 발생 시 **해당 정적 이미지(+ 기존 SVG 스프라이트)로 무결점 폴백**한다.

---

## 6. 디자인 토큰 · 서체 · Reader 안전 규칙 & 검증 체크리스트

### 6.1 색상 및 서체 토큰 (v3 유지 규격)

- **색상 팔레트**:
  - **라이트(“새벽의 종이”)**: `--bg: #f5f1e8`, `--surface: #fbf9f4`, `--soft: #eee8db`, `--text: #1f2b23`, `--muted: #5d695e`, `--accent: #2e4a37`, `--ochre: #a8742c`, `--danger: #9b3b2e`
  - **다크(“달빛 밤”)**: `--bg: #131915`, `--surface: #1a211c`, `--soft: #222b24`, `--text: #e9e4d6`, `--muted: #a6ad9f`, `--accent: #bfd0a6`, `--ochre: #d4a95c`, `--danger: #f0a191`
  - **고대비 모드(`[data-contrast=true]`)**: `--muted`, `--text-2`, 구분선을 모두 본문 텍스트 대비 수준으로 상향. 상태는 색만으로 구분하지 않고 아이콘+텍스트 레이블을 병행한다.
- **서체(동일 출처 셀프 호스팅, 외부 CDN 금지)**:
  - **UI 전체**: `Pretendard Variable` (400–700)
  - **성경 본문 · 장 번호 · 홈 표제**: `Noto Serif KR` (400), 한국어 `word-break: keep-all`, 본문 크기 사용자 선택 `18~34px`, 행간 `1.95`, 최대 폭 `34em`.

### 6.2 `말씀` Reader 렌더링 & 위치 보존 절대 규칙

1. **실제 DOM 텍스트 유지**: 성경 본문은 `<p id="verse-{verseId}" data-verse="{verseId}">` 실제 텍스트 노드로 렌더링한다. 본문 텍스트를 이미지나 `<canvas>`로 렌더링하지 않는다.
2. **예외 절 보존**: 공식 병합 절(`data-verse="18-19"`)을 쪼개지 않고 그대로 출력하며, `(없음)` 절(13개)은 하이라이트 텍스트 선택 대상에서 안전하게 제외한다.
3. **떠 있는 보기 설정 패널**: 설정 패널을 여닫아도 본문 흐름을 밀어내지 않도록 오버레이/플로팅 패널로 배치하며 `Esc` 닫기 및 포커스 복귀를 구현한다.
4. **이중 스크롤 보정**: Reader 내부에서는 브라우저 기본 `overflow-anchor`를 끄고, `IntersectionObserver`(현재 기준 절 추적) + `ResizeObserver`(폰트 스왑·글자 크기·사이드바/폴더블 폭 변화 감지)로 **읽던 기준 절의 화면 높이를 정확히 보존**한다.

### 6.3 P4 · P6 · P9 디자인 & 비주얼 검증 체크리스트

- [ ] **Reader 성역 검증**: `말씀` 화면 진입 시 `pixelcore` WebGL2 청크가 로드되지 않으며, 본문 내 배경 움직임·후원 배너·점수 UI가 없다.
- [ ] **정수 배율 픽셀 무결성**: `pixelcore` 캔버스가 `1x/2x/3x` 정수 배율로 렌더링되어 흐릿한 보간(blurry upscale)이 없다.
- [ ] **4중 정지 & 폴백 시험**: `prefers-reduced-motion`, 앱 ‘동작 줄이기’, 탭 비활성화, `webglcontextlost` 강제 유발 시 즉시 정지 및 정적 포스터 폴백으로 전환된다.
- [ ] **이탈 복귀 UX E2E**: 7일 이상 미활동 mock 계정 로그인 시 홈 최상단에 비난 없는 복귀 카드가 노출되고, 1탭으로 직전 `ReadingPosition` 절로 이동한다.
- [ ] **반응형 & 실기기 검수**: Compact(<600)부터 Wide(>=1200), iOS Safari 주소창/safe-area, Galaxy Fold 접힘/펼침에서 글자 크기·anchor 위치 유실이 없다.
- [ ] **자산 권리 기록**: 제작된 모든 `pixelcore` 장면 코드·팔레트·정적 폴백 이미지·폰트 라이선스가 `docs/licenses/assets.md`에 등재되어 있다.

---

> **다음 실행 단계**:  
> 1. [부록 A 의사결정표](../THE_PILGRIM_최종_개발_지시서_v3.md#부록-a-운영자-단일-의사결정표-d-01--d-10)에서 `D-03 (pixelcore 도입 확정)`과 `D-04 (1차 장비 14종 범위 확정)`을 결정한다.  
> 2. 확정 즉시 `P1` Monorepo 골격(`pnpm workspace` + `schemas/types/config/bible-core/game-core`)을 구축하거나, `pixelcore`로 **`HomeLandscape` 첫 프로토타입**을 제작해 시각 품질과 LCP/폴백을 선검증한다.
