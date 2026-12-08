import { expect, test } from '@playwright/test';

test.describe('Live Firebase Auth & Firestore Emulator Real Browser E2E', () => {
  test('walks through anonymous onboarding, live chapter completion, reload restore, D3 recovery, and deletion receipt check', async ({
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

    await page.setViewportSize({ width: 1280, height: 800 });

    // 1. Live Onboarding Gate -> Lazy Firebase Auth Emulator Anonymous Sign-in + POST /v1/me + D3 Key
    await page.goto('/me');
    await page.getByRole('button', { name: '만 14세 이상입니다' }).click();
    await page.getByLabel('[필수] 서비스 이용약관 동의').check();
    await page.getByLabel('[필수] 개인정보 수집·이용 및 보유기간 안내 확인').check();
    await page
      .getByLabel('[필수] 신앙 관련 기록(통독·하이라이트) 별도 보호 동의 (제23조 기준)')
      .check();

    await page.getByRole('button', { name: '동의 완료 후 계정 시작 준비' }).click();
    await expect(page.getByText('익명 순례자 연결됨')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('1회성 D3 복구키')).toBeVisible();

    const firstKeyCode = page.locator('code', { hasText: /^PLG-/ }).first();
    const firstRecoveryKey = (await firstKeyCode.innerText()).trim();
    expect(firstRecoveryKey).toMatch(/^PLG-[0-9A-F]{8}-/);

    // 2. Word Reader -> Real KRV1961 Highlight + Live Server Chapter Completion (POST /v1/chapter-completions)
    await page.getByRole('link', { name: '말씀' }).click();
    await expect(page).toHaveURL(/\/word$/);
    await expect(page.getByRole('heading', { name: '창세기 1장' })).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-verse="1"]')).toContainText('태초에 하나님이 천지를 창조하시니라');
    expect(await page.locator('canvas').count()).toBe(0);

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
      document.querySelector('article')?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });

    await expect(page.getByRole('region', { name: '선택한 말씀 하이라이트 저장' })).toBeVisible();
    await page.getByRole('button', { name: '황토' }).click();
    await expect(page.getByText('선택한 말씀이 하이라이트에 저장되었습니다.')).toBeVisible();

    await page.evaluate(() => {
      window.scrollTo(0, document.body.scrollHeight);
    });
    await expect(page.getByRole('button', { name: '이 장 완료 기록' })).toBeVisible({
      timeout: 10_000,
    });
    await page.getByRole('button', { name: '이 장 완료 기록' }).click();
    await expect(page.getByText('서버 순례 원장에 이 장의 완료가 확정되었습니다.')).toBeVisible({
      timeout: 15_000,
    });

    // 3. Reload Home -> Verify real session restoration & server progress hydration from Firestore Emulator
    await page.getByRole('link', { name: '홈' }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.reload();
    await expect(page.getByText('1 / 1189장')).toBeVisible({ timeout: 15_000 });

    // 4. Sign out, clear local beta storage, and recover account via D3 recovery key
    await page.getByRole('link', { name: '나' }).click();
    await expect(page).toHaveURL(/\/me$/);
    await page.getByRole('button', { name: '안전한 로그아웃' }).click();
    await expect(page.getByText('로컬 프리뷰 모드')).toBeVisible({ timeout: 10_000 });

    await page.evaluate(() => {
      window.localStorage.clear();
    });

    const recoveryDetails = page
      .locator('details')
      .filter({ hasText: '다른 기기에서 D3 복구키로 계정 복구' });
    if ((await recoveryDetails.getAttribute('open')) === null) {
      await recoveryDetails.locator('summary').click();
    }

    await page.locator('#d3-recovery-input').fill(firstRecoveryKey);
    await page.getByRole('button', { name: '복구키로 계정 복구' }).click();
    await expect(page.getByText('D3 계정 복구가 완료되어 새 복구키가 즉시 발급되었습니다.')).toBeVisible({
      timeout: 15_000,
    });

    const rotatedKeyCode = page.locator('code', { hasText: /^PLG-/ }).first();
    const rotatedRecoveryKey = (await rotatedKeyCode.innerText()).trim();
    expect(rotatedRecoveryKey).not.toBe(firstRecoveryKey);

    // 5. Navigate back to Home -> Recovered Firestore session must reflect 1 / 1189장 without localStorage
    await page.getByRole('link', { name: '홈' }).click();
    await expect(page.getByText('1 / 1189장')).toBeVisible({ timeout: 15_000 });

    // 6. Request Account Deletion -> Verify Receipt Token Population & Status Lookup (/v1/deletion-status)
    await page.getByRole('link', { name: '나' }).click();
    await page.getByRole('button', { name: '탈퇴 요청' }).click();
    await page.getByRole('button', { name: '탈퇴 및 영구 파기 확정' }).click();
    await expect(page.getByText('탈퇴 및 익명화 파기 요청이 접수되었습니다.')).toBeVisible({
      timeout: 15_000,
    });

    if ((await recoveryDetails.getAttribute('open')) === null) {
      await recoveryDetails.locator('summary').click();
    }
    const receiptVal = await page.locator('#deletion-receipt-input').inputValue();
    expect(receiptVal.length).toBeGreaterThan(10);

    await page.getByRole('button', { name: '탈퇴 처리 상태 조회' }).click();
    await expect(page.getByText(/최근 탈퇴 상태:/)).toBeVisible({ timeout: 10_000 });

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
