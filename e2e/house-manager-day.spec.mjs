import { test, expect } from '@playwright/test';
import { signInGuestPanelPreview } from './helpers/front-desk-guest-panels.mjs';

test('managers can save the full daily checklist, return to its date and share the same record', async ({ page, browser, baseURL }) => {
  const api = '/api/house-manager';
  expect((await page.request.get(api)).status()).toBe(401);
  await signInGuestPanelPreview(page, baseURL);
  await page.goto('/operations/staff-overview');
  await expect(page).toHaveURL(/\/operations\/overview$/);
  await page.getByRole('link', { name: /House Manager/i }).first().click();
  await expect(page.getByRole('heading', { name: 'House Manager', exact: true })).toBeVisible();
  const date = page.getByLabel('Operating date');
  const today = await date.inputValue();
  const prior = new Date(Date.parse(today + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
  // Simulate an entry saved by the previous version before opening it in the new one.
  const legacy = await page.request.put(api, { data: { date: prior, changes: [
    { id: 'bar-activity-1', before: '', after: 'yes' },
    { id: 'closing', before: '', after: 'Existing closing note' },
  ] } });
  expect(legacy.ok()).toBe(true);
  await date.fill(prior);
  await expect(page.getByRole('textbox', { name: /Closing observations/ })).toHaveValue('Existing closing note');
  await expect(page.getByText('Confirmed Event Lead arrived on time')).toHaveCount(0);
  await expect(page.getByText('How was participation in activities?')).toHaveCount(0);
  await expect(page.getByText('Verified activity setup and materials are ready')).toHaveCount(1);
  await expect(page.getByText('Were upcoming activities actively promoted?')).toHaveCount(1);
  const box = page.getByLabel('Completed full property walkthrough');
  const morning = page.getByRole('textbox', { name: /Morning observations/ });
  await expect(page.locator('fieldset input[type=checkbox]')).toHaveCount(70);
  await page.getByRole('button', { name: 'Remaining (70)' }).click();
  await box.click();
  await expect(page.getByRole('button', { name: 'Remaining (69)' })).toBeVisible();
  await expect(box).toHaveCount(0);
  await expect(page.getByText('Unsaved edits · 1')).toBeVisible();
  await page.getByRole('button', { name: 'All checks' }).click();
  await expect(box).toBeChecked();
  for (const section of await page.locator('fieldset > details').all()) {
    if (await section.getAttribute('open') === null) await section.locator('summary').click();
    for (const check of await section.getByRole('checkbox').all()) await check.check();
  }
  await expect(page.getByText('70 / 70 checks')).toBeVisible();
  await page.getByRole('textbox', { name: /Afternoon observations/ }).fill('Beds were ready at check-in.');
  await page.getByRole('textbox', { name: /Closing observations/ }).fill('Guests joined trivia.');
  await morning.fill('Guests asked about buses to Puebla.');
  await page.reload();
  await expect(date).toHaveValue(prior);
  await expect(box).toBeChecked();
  await expect(morning).toHaveValue('Guests asked about buses to Puebla.');
  await page.getByRole('button', { name: 'Save daily entry' }).click();
  await expect(page.getByText('Daily entry saved.', { exact: true })).toBeVisible();
  await date.fill(today);
  await expect(box).not.toBeChecked();
  await date.fill(prior);
  await expect(morning).toHaveValue('Guests asked about buses to Puebla.');

  const userCode = (await (await page.request.get('/api/auth/users')).json()).nextUserCode;
  const manager = await page.request.post('/api/auth/users', { data: {
    displayName: 'Synthetic House Manager', userCode, pin: '7755', role: 'Operations Manager',
    permissions: 'ROLE_DEFAULT', properties: ['8335835769864192'],
  }});
  expect(manager.ok()).toBe(true);
  const other = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  try {
    const mobile = await other.newPage();
    const login = await mobile.request.post('/api/auth/login', { data: { userCode, pin: '7755' } });
    expect(login.ok()).toBe(true);
    const token = login.headers()['set-cookie']?.match(/houseos_session=([^;]+)/)?.[1];
    if (!token) throw Error('Synthetic manager session missing');
    await other.addCookies([{ name: 'houseos_session', value: token, url: baseURL, httpOnly: true, sameSite: 'Lax' }]);
    await mobile.goto('/operations/house-manager');
    await mobile.getByLabel('Operating date').fill(prior);
    await expect(mobile.getByLabel('Completed full property walkthrough')).toBeChecked();
    const note = mobile.getByRole('textbox', { name: /Morning observations/ });
    await expect(note).toHaveValue('Guests asked about buses to Puebla.');
    await expect(mobile.getByText('70 / 70 checks')).toBeVisible();
    await expect(mobile.getByRole('textbox', { name: /Afternoon observations/ })).toHaveValue('Beds were ready at check-in.');
    await expect(mobile.getByRole('textbox', { name: /Closing observations/ })).toHaveValue('Guests joined trivia.');
    await note.fill('Reception shared the bus schedule.');
    await mobile.getByRole('button', { name: 'Save daily entry' }).click();
    await expect(mobile.getByText('Daily entry saved.', { exact: true })).toBeVisible();
    await mobile.reload();
    await expect(mobile.getByLabel('Operating date')).toHaveValue(prior);
    await expect(note).toHaveValue('Reception shared the bus schedule.');
    expect(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await morning.fill('A different observation');
    await page.getByRole('button', { name: 'Save daily entry' }).click();
    await page.getByRole('button', { name: 'Use saved value' }).click();
    await expect(morning).toHaveValue('Reception shared the bus schedule.');
    const previous = await mobile.request.get(api + '?date=' + prior);
    expect(previous.status()).toBe(200);
    const latest = await previous.json();
    expect(latest.fields['bar-activity-1']).toBe('yes');
    const repeat = await mobile.request.put(api, { data: { date: prior, changes: [
      { id: 'morning', before: 'Guests asked about buses to Puebla.', after: 'Reception shared the bus schedule.' },
    ] } });
    expect(repeat.status()).toBe(200);
    expect(await repeat.json()).toEqual({ fields: latest.fields, updatedBy: latest.updatedBy, updatedAt: latest.updatedAt });
    await signInGuestPanelPreview(mobile, baseURL, 'Reception');
    expect((await mobile.request.get(api + '?date=' + prior)).status()).toBe(403);
    expect((await mobile.request.put(api, { data: { date: prior, changes: [] } })).status()).toBe(403);
  } finally { await other.close(); }
});
