export async function editProfileFields(page, group, values) {
  await page.locator(`[data-social-action="profile-field"][data-field="${group}"]`).click();
  const form = page.locator('[data-social-form="profile-field"]');
  for (const [field, value] of Object.entries(values)) {
    const control = form.locator(`[name="${field}"]`);
    if (typeof value === 'boolean') await control.setChecked(value);
    else if (field === 'gender' || field.startsWith('visibility_')) await control.selectOption(value);
    else await control.fill(value);
  }
  await page.locator('.profile-field-save').click();
  await page.locator('[data-social-form="profile"]').waitFor();
}
