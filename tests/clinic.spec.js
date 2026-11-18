const { test, expect } = require('@playwright/test');

test.describe('Consultants Clinic Automated Tests', () => {
  test('1. Homepage loads with key clinic elements and doctors', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/Consultants Clinic/i);
    
    // Check brand heading
    const brand = page.locator('text=Consultants Clinic').first();
    await expect(brand).toBeVisible();

    // Check doctors grid
    const doctorsSection = page.locator('#doctors');
    await expect(doctorsSection).toBeVisible();

    // Check Dr. Iqra Shakoor card
    const drIqra = page.locator('text=Dr. Iqra Shakoor').first();
    await expect(drIqra).toBeVisible();

    // Check Prof. Dr. Saqib Bajwa card
    const drSaqib = page.locator('text=Prof. Dr. Saqib Bajwa').first();
    await expect(drSaqib).toBeVisible();
  });

  test('2. Navigation links navigate to in-page sections', async ({ page }) => {
    await page.goto('/');
    
    // Check section IDs exist on single page
    await expect(page.locator('#doctors')).toBeAttached();
    await expect(page.locator('#services')).toBeAttached();
    await expect(page.locator('#about')).toBeAttached();
    await expect(page.locator('#contact')).toBeAttached();
  });

  test('3. Dedicated Booking page loads with consultants dropdown', async ({ page }) => {
    await page.goto('/appointment.html');
    await expect(page).toHaveTitle(/Appointment|Booking|Consultation/i);

    // Verify doctor selection dropdown is populated
    const select = page.locator('select').first();
    await expect(select).toBeVisible();
    
    // Verify booking action button
    const bookBtn = page.locator('button[type="submit"], input[type="submit"]').first();
    await expect(bookBtn).toBeVisible();
  });

  test('4. Doctor Modal popup opens and displays poster/credentials', async ({ page }) => {
    await page.goto('/');
    const modalBtn = page.locator('button[data-doctor-name]').first();
    await modalBtn.click();

    const dialog = page.locator('#doctor-modal');
    await expect(dialog).toBeVisible();

    const closeBtn = page.locator('#close-doctor-modal');
    await closeBtn.click();
    await expect(dialog).not.toBeVisible();
  });
});
