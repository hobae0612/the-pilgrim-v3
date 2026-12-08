# 자산 및 데이터 권리 대장 (THE PILGRIM v3)

> **작성 기준일**: 2026-12-08  
> **원칙**: 모든 코드·픽셀 장면·정적 포스터·폰트·성경 본문·아이콘의 출처와 라이선스 범위를 명시하고, 승인 없는 재배포·생성물 자동 권리 인정을 금지한다.

| 자산 | 출처 및 제작 방식 | 라이선스 / 권리 조건 | 현재 사용 위치 및 비고 |
| --- | --- | --- | --- |
| `HomeLandscape` 절차적 씬 (`prototypes/home-landscape/main.js`) | 본 프로젝트에서 `pixelcore` v0.2.0 엔진 위에 직접 작성한 코드. 외부 이미지·AI 생성물·타 게임 자산 복제 없음 | 프로젝트 자체 소스 코드 | P0 스파이크 검증용. 상징적 순례 풍경이며 실제 성경 지리가 아님 |
| `HomeLandscape` 정적 포스터 (`apps/web/public/art/home-landscape/dawn.png`, `night.png`) | 위 `prototypes/home-landscape/main.js`에서 `shot.mjs`로 캡처한 2× PNG (`960×400`) | 프로젝트 자체 생성 정적 산출물 | P1 웹 앱 홈 히어로 초기 포스터 및 WebGL2/motion 폴백 이미지 |
| PWA 앱 아이콘 (`apps/web/public/icons/*.png` 4종) | 본 프로젝트의 순수 Node.js PNG 절차적 생성기([generate-pwa-icons.ts](file:///C:/Users/%ED%98%B8%EB%B0%B0/the-pilgrim-v3/scripts/assets/generate-pwa-icons.ts))로 `favicon.svg` 심볼과 동일 도형·팔레트로 생성 (`192×192`, `512×512`, `512×512 maskable`, `180×180`) | 프로젝트 자체 소스 코드 산출물 | `manifest.webmanifest` A2HS 설치 아이콘 및 iOS `apple-touch-icon` |
| 천로역정 거점 모티프 및 명칭 (12거점) | 존 버니언 『천로역정』(1678, 저작권 만료 원작) 모티프를 일반 한국어 표현으로 재해석 | 현대 번역문·특정 출판물 삽화 인용·복제 없음 | `@pilgrim/config` (`PILGRIMAGE_STAGES_V1`). 실제 역사·지리 지도가 아님을 UI에 명시 |
| `Pretendard Variable` (예정, §6.1) | `pretendard` npm 패키지 (© Kil Hyung-jin) | SIL Open Font License 1.1 (OFL 원문 동봉 필수) | 동일 출처 셀프 호스팅 예정 (`P4` Reader 적용 시 패키지 및 OFL 전문 동봉) |
| `Noto Serif KR` 400 (예정, §6.1) | `@fontsource/noto-serif-kr` (Google / Adobe) | SIL Open Font License 1.1 (OFL 원문 동봉 필수) | 성경 본문·장 번호·표제 동일 출처 셀프 호스팅 예정 (`P4` 적용 시 동봉) |
| Lucide 아이콘 (`lucide-react`) | `lucide-react` npm 패키지 | ISC License | UI 내비게이션·배지·도구 아이콘 |
| `KRV1961` 성경전서 개역한글판 | 대한성서공회(`KBS_OFFICIAL_HAN`) 공식 페이지 수집본 및 사용자 제공 증빙 | 보호기간 경과(성명표시권·동일성유지권 준수; [KRV1961-evidence.md](./KRV1961-evidence.md)) | 로컬 검증 전용(`.gitignore` 차단, `publishAllowed=false`, `REVIEW_REQUIRED`) |
| `THE_PILGRIM_최종_개발_지시서_v2.pdf` / v3 기준서 | 운영자 제공 설계 기준 문서 | 내부 개발 기준 문서 | `docs/` 보관, 배포 번들 미포함 |

---

## 추가 자산 등록 규칙
1. 신규 `pixelcore` 씬·스프라이트·정적 PNG·폰트·번역본 도입 시 본 대장에 출처, 라이선스 유형, 의무 고지문(성명표시·OFL 전문 동봉 등)을 즉시 갱신한다.
2. AI 이미지/텍스트 생성물을 직접 배포 자산에 포함하지 않으며, 성경 본문은 어떠한 경우에도 AI 생성·추론으로 보완하지 않는다.
