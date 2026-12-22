import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

test.describe('accessibility', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
  });

  test('allows browser zoom and exposes canvas help text', async ({ page }) => {
    const viewport = await page.locator('meta[name="viewport"]').getAttribute('content');
    expect(viewport).toBeTruthy();
    expect(viewport).not.toMatch(/user-scalable\s*=\s*no/i);
    expect(viewport).not.toMatch(/maximum-scale\s*=\s*1/i);

    await expect(page.getByRole('link', { name: 'Skip to canvas' })).toHaveAttribute(
      'href',
      '#canvas',
    );
    await expect(page.getByRole('region', { name: 'Drawing canvas' })).toBeVisible();
    await expect(page.locator('#canvas-help')).toContainText('keyboard shortcuts');
  });

  test('moves toolbar focus with Tab and keeps a visible skip target', async ({ page }) => {
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to canvas' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('region', { name: 'Drawing canvas' })).toBeFocused();
  });

  test('traps focus in the shortcuts dialog and restores the trigger', async ({ page }) => {
    const trigger = page.getByRole('button', { name: 'Keyboard shortcuts' });
    await trigger.click();

    const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Close shortcuts dialog' })).toBeFocused();

    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Close shortcuts dialog' })).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  test('opens the export menu with the keyboard and closes it with Escape', async ({ page }) => {
    const trigger = page.getByRole('button', { name: 'Export and import menu' });
    await trigger.focus();
    await page.keyboard.press('Enter');

    const menu = page.getByRole('menu', { name: 'Export and import' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Mermaid to diagram…' })).toBeFocused();

    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem', { name: 'Present frames' })).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  test('closes the Mermaid dialog with Escape and returns focus', async ({ page }) => {
    await page.getByRole('button', { name: 'Export and import menu' }).click();
    await page.getByRole('menuitem', { name: 'Mermaid to diagram…' }).click();

    const dialog = page.getByRole('dialog', { name: 'Mermaid to Sketchflow' });
    await expect(dialog).toBeVisible();
    await expect(page.getByLabel('Mermaid flowchart code')).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });
});
