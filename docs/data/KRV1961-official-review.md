# 대한성서공회 공식 본문 적용

2026-09-23. 사용자가 “대한성서공회의 공식본문대로 처리”하도록 지시한 것을 출처 선택과 대조·교정의 근거로 기록했다. 파일별 오자를 추정하여 수정하는 대신 공식 사이트의 **HAN / 개역한글**을 직접 수집했다. 개역개정(GAE/NKRV), 국한문 SQL, 다른 제공처의 본문을 혼합하지 않았다.

## 검증과 결과

- 공식 `bible/js/bible.list.js`의 `szHANBook`에서 66권과 장 목록을 독립적으로 확인했다. 내려받은 JavaScript는 실행하지 않았다.
- `https://www.bskorea.or.kr/bible/korbibReadpage.php?version=HAN&book=<공식 코드>&chap=<장>`의 1,189개 페이지를 받았다. HTML은 스크립트 실행 없이 DOM으로 파싱했다.
- 각 페이지에서 번역 선택 HAN, 제목 개역한글, 해당 책·장 식별자를 검사했다. HTML 원본 바이트, 실제 URL, 수신 시각, SHA-256을 보존했다.
- 후보를 만들 때 원본 HTML 해시를 다시 검사하고, 모든 절을 다시 파싱한 결과와 저장된 문자열을 비교했다. 최종 장 파일 1,189개에 대해 크기·해시 검증을 통과했다.
- 자동 구조·문자 오류 0건. 66권·1,189장·31,081개 본문 항목이다. 공식 병합 절 19개 항목을 번호 범위로 세면 **31,102개의 절 번호**를 포함한다. 절 누락이 아니다.
- 이전 제한 교정본과 10,317개 현재 항목에서 문자열 또는 ID가 달랐다. 병합 전 단일 절 ID 40개는 공식 병합 ID 19개로 바뀌었다. 전후 문자열과 별도 ID 목록을 전부 저장했다.

## 본문과 표시 요소 분리

절 번호, 각주 링크, 숨겨진 각주, 소제목은 본문에서 분리한다. 이름·지명 등의 인라인 글자는 그대로 남긴다. HTML 엔티티는 DOM으로 해석한다. `<br>`과 HTML ASCII 공백은 화면 표시 규칙에 맞게 처리하며, 원문 `rawText`와 각주는 별도 보존한다. 맞춤법, 문장부호, 고어, Unicode 문자는 교정하거나 정규화하지 않는다.

이는 일반 TXT에 대한 무조건 `trim`·공백 축약 규칙이 아니다. 공식 HTML 렌더링 구조에 한정한 명시적인 변환이다. `scripts/import-bible/official-dom.mjs`와 테스트에 규칙을 고정했다.

예를 들어 신 6:18–19를 공식 표기 `18-19`로 보존하고 각 절의 문장을 임의로 나누지 않는다. 시 72:19와 20은 공식 페이지대로 각각 존재한다. 13개 `(없음)`과 각주는 서로 다른 데이터로 보존한다.

## 추적 정보

| 항목 | 값 |
| --- | --- |
| 수집 원본 | `data/source/KBS-HAN/2026-09-23/` |
| 공식 파싱 원본 해시 | `d0da39f18c33956d99244e3784fdf44500953b3c51efb73da5d3b561b78cfa86` |
| 본문 후보 해시 | `e14ecab9af4bc0211c3fcb2e390f672f58932306ee3f3bfe6f7313914ecbb4f9` |
| 본문 버전 | `candidate-f7321332e261bb248d94341a27aa6d57fe5c08e09445a6b750dc98cdcfdb4d86` |
| 검수 보고서·전체 diff | `data/normalized/KBS-HAN/<본문 후보 해시>/report.json`, `comparison.json` |
| 로컬 Reader 포인터 | `data/translations/KRV1961.preview.json` |

이전 TXT·SQL과 교정 산출물은 이력으로 보존한다. 새 포인터는 전체 생성과 해시 검증이 완료된 뒤에만 교체한다. 다운로드 원본은 변경하지 않았다.

## 승인 범위

사용자가 지정한 공식 본문을 로컬 검수용 Reader에 연결했다. 최종 산출물 해시의 공개 발행 승인이나 사람이 대조한 Golden 표본을 자동 생성하지 않았다. import의 일반 검토 34건(병합 절 19, 생략 표기 13, 승인 참조·Golden 미제공 2)은 기록으로 남고, 앞의 32개 공식 예외는 원본 페이지와 대조된 상태다. 전체 발행 상태는 `REVIEW_REQUIRED`, `publishAllowed=false`다. 웹 수집만으로 지시서의 모든 정식 출시 조건을 충족했다고 선언하지 않는다.

재현: `node scripts/import-bible/fetch-official.mjs`는 이미 받은 HTML의 해시를 확인하고 재사용한다. `node --experimental-strip-types scripts/import-bible/build-official.ts data/normalized/KBS-HAN/<공식 파싱 원본 해시>/official.json`으로 같은 본문·장 파일·비교 보고서를 생성한다.
