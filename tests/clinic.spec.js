const { test, expect } = require('@playwright/test');

test.describe('Consultants Clinic E2E Regression Suite', () => {

  test('1. Homepage loads without JS console errors and contains all 7 doctors', async ({ page }) => {
    const consoleErrors = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/');
    await expect(page).toHaveTitle(/Consultants Clinic/i);

    // Verify all doctors are visible on page
    const doctors = [
      'Dr. M. Ayub Naich',
      'Prof. Dr. Saqib Bajwa',
      'Dr. Safia Ashraf',
      'Dr. Rashid Mehmood',
      'Dr. Amina Inayat',
      'Dr. Suleman Amin',
      'Dr. Iqra Shakoor'
    ];

    for (const doc of doctors) {
      await expect(page.locator(`text=${doc}`).first()).toBeVisible();
    }

    // Verify no unhandled console errors
    expect(consoleErrors).toHaveLength(0);
  });

  test('2. Navigation links and anchor targets exist and function smoothly', async ({ page }) => {
    await page.goto('/');
    
    // Check main section anchors
    await expect(page.locator('#about')).toBeAttached();
    await expect(page.locator('#services')).toBeAttached();
    await expect(page.locator('#doctors')).toBeAttached();
    await expect(page.locator('#contact')).toBeAttached();

    // Verify mobile menu toggle
    const toggle = page.locator('[data-menu-toggle]').first();
    if (await toggle.isVisible()) {
      await toggle.click();
      const mobileMenu = page.locator('#mobile-menu');
      await expect(mobileMenu).toBeVisible();
      await toggle.click();
      await expect(mobileMenu).not.toBeVisible();
    }
  });

  test('3. Doctor Modal opens with full poster, phone, and closes properly', async ({ page }) => {
    await page.goto('/');
    
    // Click on Dr. Iqra Shakoor modal button
    const iqraBtn = page.locator('button[data-doctor-name="Dr. Iqra Shakoor"]');
    await iqraBtn.click();

    const dialog = page.locator('#doctor-modal');
    await expect(dialog).toBeVisible();

    // Verify modal elements
    await expect(page.locator('#modal-doctor-name')).toHaveText('Dr. Iqra Shakoor');
    await expect(page.locator('#modal-doctor-poster')).toHaveAttribute('src', /dr_iqra_shakoor_poster\.jpg/);
    await expect(page.locator('#modal-call-btn')).toHaveAttribute('href', /tel:03084708946/);

    // Close modal
    await page.locator('#close-doctor-modal').click();
    await expect(dialog).not.toBeVisible();
  });

  test('4. Appointment Booking Flow displays Thermal Receipt Slip with Option C Code', async ({ page }) => {
    const consoleErrors = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/appointment.html');
    await expect(page).toHaveTitle(/Appointment|Booking/i);

    // Fill appointment form
    await page.locator('input[name="patient_name"]').fill('Automated Test Patient');
    await page.locator('input[name="patient_phone"]').fill('03210420707');
    await page.locator('select[name="selected_doctor"]').selectOption('Dr. Iqra Shakoor (Psychiatrist)');

    // Ensure selected consultation date is a regular weekday (Monday-Saturday)
    const targetDate = new Date();
    while (targetDate.getDay() === 0) {
      targetDate.setDate(targetDate.getDate() + 1);
    }
    const yyyy = targetDate.getFullYear();
    const mm = String(targetDate.getMonth() + 1).padStart(2, '0');
    const dd = String(targetDate.getDate()).padStart(2, '0');
    const isoDate = `${yyyy}-${mm}-${dd}`;
    await page.locator('input[name="appointment_date"]').fill(isoDate);
    await page.locator('input[name="appointment_date"]').dispatchEvent('change');
    await page.waitForTimeout(600);

    // Submit form
    await page.locator('#appointment-submit-btn').click();

    // The thermal receipt modal should open
    const modal = page.locator('#appointment-success-modal');
    await expect(modal).toBeVisible({ timeout: 10000 });

    // Verify Thermal Receipt Slip Elements
    const slip = page.locator('#appointmentReceiptSlip');
    await expect(slip).toBeVisible();

    // Verify Booking Ref format
    const ref = await page.locator('#confirm-booking-ref').textContent();
    expect(ref).toBeTruthy();
    expect(ref).toMatch(/^#[A-Z]+-\d{3}-[A-Z0-9]+$/); // Option C format: #IQRA-001-18NOV

    // Verify Patient Name & Doctor Name in slip
    await expect(page.locator('#confirm-patient-name')).toHaveText('Automated Test Patient');
    await expect(page.locator('#confirm-doctor-name')).toContainText('Dr. Iqra Shakoor');

    // Verify Action buttons in receipt dialog
    await expect(page.locator('#send-wa-confirm-btn')).toBeVisible();
    await expect(page.locator('button[onclick="window.print()"]')).toBeVisible();

    // Close receipt
    await page.locator('dialog#appointment-success-modal button:has-text("Close")').click();
    await expect(modal).not.toBeVisible();

    expect(consoleErrors).toHaveLength(0);
  });

  test('5. Static pages redirects properly to single-page anchors in vercel.json', async ({ page }) => {
    // Check that /about redirects to /#about
    const response = await page.goto('/about');
    expect(response.status()).toBe(200);
    expect(page.url()).toContain('#about');
  });

});
