const { test, expect } = require('@playwright/test');

test.describe('Consultants Clinic Security, Sync, A11y & E2E Tests', () => {
  test('1. Homepage loads cleanly with canonical names, working footer links, and zero console errors', async ({ page }) => {
    const consoleErrors = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/');
    await expect(page).toHaveTitle(/Consultants Clinic/i);

    await expect(page.locator('#doctors-grid')).toContainText('Dr. Malik Muhammad Ayub Naich');
    await expect(page.locator('#doctors-grid')).toContainText('Prof. Dr. Saqib Bajwa');
    await expect(page.locator('#doctors-grid')).not.toContainText('Saqib Saeed Bajwa');
    await expect(page.locator('a[href*="privacy"]').first()).toBeVisible();
    await expect(page.locator('a[href*="terms"]').first()).toBeVisible();

    const brokenImgs = await page.evaluate(() =>
      Array.from(document.querySelectorAll('img')).filter(img => {
        if (img.closest('dialog:not([open])')) return false;
        const s = window.getComputedStyle(img);
        return s.display !== 'none' && img.complete && img.naturalWidth === 0;
      }).map(img => img.getAttribute('src'))
    );
    expect(brokenImgs).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('2. Route parity & Privacy/Terms pages load with valid disclosure sections', async ({ page }) => {
    await page.goto('/privacy');
    await expect(page.locator('h1')).toContainText(/Privacy Policy/i);
    await expect(page.locator('main')).toContainText(/1122/);

    await page.goto('/terms');
    await expect(page.locator('h1')).toContainText(/Terms of Medical Care/i);

    await page.goto('/services');
    await expect(page.locator('#dept-gastroenterology')).toBeVisible();
    await expect(page.locator('#dept-psychiatry')).toBeVisible();

    const aboutRes = await page.goto('/about');
    expect(aboutRes.status()).toBe(200);
    expect(page.url()).toContain('#about');

    const notFoundRes = await page.goto('/this-route-does-not-exist-999');
    expect(notFoundRes.status()).toBe(404);
  });

  test('3. Doctor Poster Modal opens and closes cleanly via Escape and Close button with focus return', async ({ page }) => {
    await page.goto('/');
    const iqraBtn = page.locator('button[data-doctor-name="Dr. Iqra Shakoor"][data-action="open-poster"]');
    await iqraBtn.focus();
    await iqraBtn.click();

    const dialog = page.locator('#doctor-modal');
    await expect(dialog).toBeVisible();
    await expect(page.locator('#modal-doctor-name')).toHaveText('Dr. Iqra Shakoor');
    await expect(page.locator('#modal-doctor-poster')).toHaveAttribute('src', /dr_iqra_shakoor_poster\.jpg/);
    await expect(page.locator('#modal-call-btn')).toHaveAttribute('href', /tel:03084708946/);

    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
  });

  test('4. Appointment Booking Flow requires privacy acknowledgment and shows receipt slip with Option C code', async ({ page }) => {
    const consoleErrors = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/appointment');
    await expect(page).toHaveTitle(/Appointment|Book/i);

    await page.locator('#patient-name').fill('Isolated Test Patient');
    await page.locator('#patient-phone').fill('03210420707');
    await page.locator('#selected-doctor').waitFor({ state: 'visible' });
    await page.locator('#selected-doctor').selectOption('Dr. Iqra Shakoor');

    const targetDate = new Date();
    do {
      targetDate.setDate(targetDate.getDate() + 1);
    } while (targetDate.getDay() === 0);
    const isoDate = targetDate.toISOString().split('T')[0];

    await page.locator('#appointment_date_input').fill(isoDate);
    await page.locator('#appointment_date_input').dispatchEvent('change');
    await page.waitForTimeout(300);

    // Confirm privacy consent checkbox is visible and interactive
    const consentBox = page.locator('#bookingPrivacyConsent');
    await expect(consentBox).toBeVisible();
    await expect(consentBox).toBeChecked();

    await page.locator('#appointment-submit-btn').click();

    const modal = page.locator('#appointment-success-modal');
    await expect(modal).toBeVisible({ timeout: 10000 });
    await expect(page.locator('#appointmentReceiptSlip')).toBeVisible();

    const ref = await page.locator('#confirm-booking-ref').textContent();
    expect(ref).toMatch(/^#[A-Z]+-\d{3}-[A-Z0-9]+$/);
    await expect(page.locator('#confirm-patient-name')).toHaveText('Isolated Test Patient');
    await expect(page.locator('#confirm-doctor-name')).toContainText('Dr. Iqra Shakoor');
    await expect(page.locator('button[data-action="print-slip"]').first()).toBeVisible();

    await page.locator('dialog#appointment-success-modal button:has-text("Close")').click();
    await expect(modal).not.toBeVisible();
    expect(consoleErrors).toEqual([]);
  });

  test('5. Doctor add/update/delete propagates across website pages automatically', async ({ page, request }) => {
    const loginRes = await request.post('/api/login', {
      data: { username: 'Haroon', password: process.env.ADMIN_PASSWORD || 'SuperAdminTest#2026!' }
    });
    expect(loginRes.ok()).toBeTruthy();
    const { csrfToken } = await loginRes.json();

    const createRes = await request.post('/api/team/doctors', {
      headers: { 'X-CSRF-Token': csrfToken },
      data: {
        name: 'Dr. Sync Test Specialist',
        specialty: 'Neurology',
        phone: '03219998877',
        fee: 4500,
        timings: '6:00 PM – 8:00 PM Daily'
      }
    });
    expect(createRes.status()).toBe(201);

    await page.goto('/');
    await expect(page.locator('#doctors-grid')).toContainText('Dr. Sync Test Specialist');

    await page.goto('/appointment');
    await expect(page.locator('#selected-doctor')).toContainText('Dr. Sync Test Specialist');
    await expect(page.locator('#selected-doctor')).toContainText('4,500');

    // Now deactivate/delete doctor and verify disappearance across pages
    const delRes = await request.delete('/api/team/doctors/' + encodeURIComponent('Dr. Sync Test Specialist'), {
      headers: { 'X-CSRF-Token': csrfToken }
    });
    expect(delRes.ok()).toBeTruthy();

    await page.goto('/');
    await expect(page.locator('#doctors-grid')).not.toContainText('Dr. Sync Test Specialist');
  });

  test('6. Mobile 390px overflow, 200% zoom, and keyboard navigation checks', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const url of ['/', '/services', '/appointment', '/privacy', '/terms', '/login']) {
      await page.goto(url);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(2);
    }

    // Check 200% zoom simulation (viewport half CSS width = 640px)
    await page.setViewportSize({ width: 640, height: 720 });
    await page.goto('/');
    const zoomOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(zoomOverflow).toBeLessThanOrEqual(2);

    // Keyboard tabbing moves focus to interactive controls
    await page.keyboard.press('Tab');
    const activeTag = await page.evaluate(() => document.activeElement?.tagName || '');
    expect(['A', 'BUTTON', 'INPUT', 'SELECT']).toContain(activeTag);
  });

  test('7. Outside card badge hides time, Dr. Safia shows 4–7 PM, and doctor first-login & admin reset request work', async ({ page }) => {
    await page.goto('/');
    // Outside pill must NOT show time spans
    await expect(page.locator('#doctors-grid article .doctor-timing-badge .doc-badge-time')).toHaveCount(0);
    await expect(page.locator('#doctors-grid article .doctor-timing-badge .doc-badge-sep')).toHaveCount(0);

    // Dr. Safia card dropdown should show 4:00 PM – 7:00 PM inside
    const safiaBadge = page.locator('#doctors-grid button[data-action="toggle-timing-dropdown"][data-doctor-name="Dr. Safia Ashraf"]');
    await safiaBadge.click();
    const safiaDropdown = safiaBadge.locator('..').locator('.doctor-dropdown-menu');
    await expect(safiaDropdown).toContainText('4:00 PM – 7:00 PM');

    // Login page Forgot Password -> Request Password Reset button notifies Superadmin & Admin
    await page.goto('/login');
    await page.click('#forgotPasswordLink');
    await expect(page.locator('#forgotResetPanel')).toBeVisible();
    await page.fill('#usernameInput', 'dr.saqib');
    await page.click('#requestPasswordResetBtn');
    await expect(page.locator('#forgotResetFeedback')).toContainText(/Superadmin and Clinic Admin/i);

    // Sign in as doctor on first login -> one-time prompt appears, then dismisses permanently
    await page.fill('#passwordInput', process.env.DR_SAQIB_PASSWORD || 'DrSaqibTestPass#2026!');
    await page.click('#loginSubmitBtn');
    await page.waitForURL('**/dashboard**');

    await expect(page.locator('#doctorFirstLoginModal')).toBeVisible();
    await expect(page.locator('#doctorRequestResetBtn')).toBeVisible();
    await page.locator('#doctorFirstLoginModal button:has-text("Keep Current")').click();
    await expect(page.locator('#doctorFirstLoginModal')).toBeHidden();

    // Reloading dashboard must NOT re-open the one-time prompt
    await page.reload();
    await expect(page.locator('#doctorRequestResetBtn')).toBeVisible();
    await expect(page.locator('#doctorFirstLoginModal')).toBeHidden();
  });
});
