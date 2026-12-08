import { expect, test } from '@playwright/test';

test.describe('P9 MVP Beta Real Browser E2E Regression', () => {
  test('walks through 19A comeback, KRV1961 Reader, highlight selection, chapter completion, onboarding gate, PIN, and mobile/PWA safety', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    // 1. Home & §19A Comeback Flow
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');

    await expect(page.getByRole('heading', { name: '오늘의 말씀 순례' })).toBeVisible();
    await page.getByRole('button', { name: '7일+ 복귀 카드 미리보기' }).click();

    await expect(page.getByText('이탈 복귀 안내 (§19A)')).toBeVisible();
    await expect(page.getByText('멈춘 걸음이 기다리고 있어요')).toBeVisible();
    const homeBodyText = await page.locator('body').innerText();
    expect(homeBodyText).not.toContain('연속 기록이 깨졌습니다');
    expect(homeBodyText).not.toContain('밀렸습니다');

    await page.getByRole('button', { name: '가볍게 1장 이어 읽기' }).click();
    await expect(page).toHaveURL(/\/word$/);

    // 2. Word Reader: Real KRV1961 API load + Zero Canvas Guard + Page/Scroll + Highlight + Completion
    await expect(page.getByRole('heading', { name: '창세기 1장' })).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-verse="1"]')).toContainText('태초에 하나님이 천지를 창조하시니라');

    // Enforce §18A.2: Zero WebGL / <canvas> in Reader
    expect(await page.locator('canvas').count()).toBe(0);

    // Toggle settings -> switch to page mode & back to scroll mode
    await page.getByRole('button', { name: '보기 설정' }).click();
    await page.getByRole('button', { name: '페이지' }).click();
    await expect(page.getByRole('button', { name: '다음 쪽' })).toBeVisible();
    await page.getByRole('button', { name: '다음 쪽' }).click();
    await page.getByRole('button', { name: '이전 쪽' }).click();
    await page.getByRole('button', { name: '스크롤' }).click();
    await page.getByRole('button', { name: '보기 설정' }).click();

    // Programmatic DOM selection in verse 1 -> HighlightActionBar -> save OCHRE -> verify in 나의 말씀
    await page.evaluate(() => {
      const verseBody = document.querySelector('[data-verse="1"] [data-verse-body="true"]');
      if (!verseBody) {
        throw new Error('Missing verse 1 body element');
      }
      const walker = document.createTreeWalker(verseBody, NodeFilter.SHOW_TEXT);
      const firstTextNode = walker.nextNode();
      if (!firstTextNode || !firstTextNode.textContent) {
        throw new Error('Missing verse 1 text node');
      }
      const range = document.createRange();
      range.setStart(firstTextNode, 0);
      range.setEnd(firstTextNode, Math.min(8, firstTextNode.textContent.length));
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      const article = document.querySelector('article');
      article?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });

    await expect(page.getByRole('region', { name: '선택한 말씀 하이라이트 저장' })).toBeVisible();
    await page.getByRole('button', { name: '황토' }).click();
    await expect(page.getByText('선택한 말씀이 하이라이트에 저장되었습니다.')).toBeVisible();

    await page.getByRole('tab', { name: /나의 말씀 \(1\)/ }).click();
    await expect(page.getByText('창 1:1')).toBeVisible();
    await page.getByRole('tab', { name: '본문 읽기' }).click();

    // Scroll to bottom of chapter -> trigger inline completion button
    await page.evaluate(() => {
      window.scrollTo(0, document.body.scrollHeight);
    });
    await expect(page.getByRole('button', { name: '이 장 완료 기록' })).toBeVisible({
      timeout: 10_000,
    });
    await page.getByRole('button', { name: '이 장 완료 기록' }).click();
    await expect(page.getByText('로컬 프리뷰에 완료가 기록되었습니다')).toBeVisible();

    // Verify Home progress counter reflects 1 / 1189장
    await page.goto('/');
    await expect(page.getByText('1 / 1189장')).toBeVisible();

    // 3. Me Page: Under-14 Block, 14+ Consent Gate, PBKDF2 Device PIN, & SyncStatusBar
    await page.goto('/me');
    await page.getByRole('button', { name: '만 14세 미만입니다' }).click();
    await expect(page.getByRole('alert')).toContainText('만 14세 미만은 가입 및 신앙 기록 생성을 진행할 수 없습니다');

    await page.getByRole('button', { name: '만 14세 이상입니다' }).click();
    const startBtn = page.getByRole('button', { name: '동의 완료 후 계정 시작 준비' });
    await expect(startBtn).toBeDisabled();

    await page.getByLabel('[필수] 서비스 이용약관 동의').check();
    await page.getByLabel('[필수] 개인정보 수집·이용 및 보유기간 안내 확인').check();
    await page.getByLabel('[필수] 신앙 관련 기록(통독·하이라이트) 별도 보호 동의 (제23조 기준)').check();
    await expect(startBtn).toBeEnabled();
    await startBtn.click();
    await expect(page.getByText('인증 준비 완료')).toBeVisible();

    // PBKDF2 Device PIN set / verify / wrong / clear
    await page.getByPlaceholder('숫자 4~6자리').fill('1234');
    await page.getByRole('button', { name: 'PIN 설정' }).click();
    await expect(page.getByText('기기 잠금 PIN이 설정되었습니다.')).toBeVisible();
    await page.getByPlaceholder('숫자 4~6자리').fill('1234');
    await page.getByRole('button', { name: 'PIN 확인 테스트' }).click();
    await expect(page.getByText('기기 PIN 확인에 성공했습니다.')).toBeVisible();
    await page.getByRole('button', { name: 'PIN 해제' }).click();

    await expect(page.getByText('오프라인 동기화 및 PWA 상태')).toBeVisible();
    await expect(page.getByText('교회 선택은 교인 인증이 아닙니다')).toBeVisible();
    await page.getByPlaceholder('교회명 또는 지역 검색 (예: 서울, 새벽문)').fill('새벽문');
    await expect(page.getByText('(서울 종로구) 새벽문교회')).toBeVisible();
    await page.getByRole('button', { name: '이 교회로 선택' }).click();
    await expect(page.getByText('선택됨: 새벽문교회')).toBeVisible();

    // 4. Mobile Viewport (390x844) Journey (Map / Ranking / Share Card) & Bag check (no horizontal overflow)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/journey');
    await expect(page.getByRole('heading', { name: '천로역정 12거점 순례 지도' })).toBeVisible();
    await expect(page.getByText('상징적 모티프를 재해석한 여정 지도')).toBeVisible();
    const journeyOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(journeyOverflow).toBe(false);

    await page.getByRole('button', { name: '공동 랭킹' }).click();
    await expect(page.getByText('개인 닉네임·명단 비공개')).toBeVisible();

    await page.getByRole('button', { name: '공유카드' }).click();
    await expect(page.getByText('순례 공유카드 생성 (로컬 전용 · §21.1)')).toBeVisible();
    await expect(page.getByLabel('닉네임 표시 (기본 꺼짐)')).not.toBeChecked();
    await expect(page.getByLabel('소속 교회 표시 (기본 꺼짐)')).not.toBeChecked();
    await expect(page.locator('svg[aria-label="THE PILGRIM 순례 공유카드"]')).toBeVisible();

    await page.goto('/bag');
    await expect(page.getByRole('heading', { name: /순례자의 가방/ })).toBeVisible();
    const bagOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(bagOverflow).toBe(false);

    // 5. PWA Manifest, SW Install Policy, and API Security Headers
    const manifestRes = await page.request.get('/manifest.webmanifest');
    expect(manifestRes.status()).toBe(200);
    const manifestJson = (await manifestRes.json()) as { display: string };
    expect(manifestJson.display).toBe('standalone');

    const swRes = await page.request.get('/sw.js');
    expect(swRes.status()).toBe(200);
    const swText = await swRes.text();
    expect(swText).toContain("pathname.startsWith('/v1/')");

    const policyRes = await page.request.get('/v1/offline-policy');
    expect(policyRes.status()).toBe(200);
    expect(policyRes.headers()['x-content-type-options']).toBe('nosniff');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
