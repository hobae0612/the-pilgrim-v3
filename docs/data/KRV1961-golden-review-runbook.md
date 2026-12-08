# KRV1961 Golden Dataset 사람 검수 및 발행 승인 런북 (`D-05`)

> **지시서 근거**: `docs/THE_PILGRIM_최종_개발_지시서_v3.md` §7 · §8.4 · §9.1 · 부록 A `D-05`  
> **원칙**: AI 또는 import 스크립트가 생성물에서 Golden 정답을 자동 추출하거나 스스로 `publishAllowed = true`로 승격하는 행위를 금지한다.

## 1. 현재 상태

- 대상 버전: `candidate-f7321332e261bb248d94341a27aa6d57fe5c08e09445a6b750dc98cdcfdb4d86`
- 자동 구조·해시 검증: 66권 · 1,189장 · 31,081개 본문 항목(31,102절 번호) · 병합 절 19건 · `(없음)` 13건 · 오류 0건
- Golden 표본 상태: `PENDING_HUMAN_REVIEW` (`data/translations/KRV1961.golden.template.json`, 22개 좌표)
- 발행 게이트: `publishAllowed = false` (`REVIEW_REQUIRED`)

## 2. 자동 전수 무결성 검증 실행

```powershell
corepack pnpm bible:validate `
  --manifest data/generated/KRV1961/candidate-f7321332e261bb248d94341a27aa6d57fe5c08e09445a6b750dc98cdcfdb4d86/manifest.json `
  --status data/translations/KRV1961.status.json `
  --preview data/translations/KRV1961.preview.json
```

확인 항목:
- `status: "HASHES_VERIFIED"`, `booksChecked: 66`, `chaptersChecked: 1189`
- `versesChecked: 31081`, `coveredVerseNumbers: 31102`
- `mergedVerseCount: 19`, `omissionVerseCount: 13`, `structuralErrorCount: 0`

## 3. 사람 검수 절차 (`D-05`)

1. [KRV1961.golden.template.json](../../data/translations/KRV1961.golden.template.json)을 작업용 사본(예: `data/seed/KRV1961.golden.local.json`, 본문 포함 시 Git 추적 금지 여부 확인)으로 복사한다.
2. 운영자가 **대한성서공회 개역한글판(1961) 공식 본문**(공식 웹페이지 또는 공인 인쇄본)을 직접 대조하여 22개 표본 좌표의 `expectedText`를 공백·고어·문장부호 수정 없이 기입한다.
3. 각 항목의 `status`를 `"VERIFIED_BY_HUMAN"`으로 바꾸고 `verifiedBy`(검수자 식별명), `verifiedAt`(ISO-8601 UTC/KST 시각)을 기록한다.
4. 모든 22개 항목 검수가 끝나면 문서 최상위 `approvalStatus`를 `"VERIFIED"`로 변경한다.
5. 아래 명령으로 `--strict` 검증을 실행해 `status: "GOLDEN_PASSED"`, `publishEligible: true`를 확인한다:

```powershell
corepack pnpm bible:golden-check `
  --golden data/seed/KRV1961.golden.local.json `
  --manifest data/generated/KRV1961/candidate-f7321332e261bb248d94341a27aa6d57fe5c08e09445a6b750dc98cdcfdb4d86/manifest.json `
  --strict
```

6. 로컬 Reader 화면(`/word`)에서 병합 절(`신 6:18-19` 등)과 생략 절(`마 17:21` 등) 표시 및 저작권 표기 문구를 육안 확인한 뒤, 운영자가 별도 승인 기록(`D-05`)을 서명하고 불변 CDN 발행 버전을 확정한다.
