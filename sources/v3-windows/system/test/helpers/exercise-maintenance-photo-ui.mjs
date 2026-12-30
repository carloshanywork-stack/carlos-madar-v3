import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

export async function exerciseMaintenancePhotoUi({ linkId, apiRequest }) {
  const source = await readFile(new URL('../../apps/web/assets/v2-screens.mjs', import.meta.url), 'utf8');
  const start = source.indexOf("    reviewsPanel.querySelectorAll('.sup-photo-approve");
  const end = source.indexOf('    const selectAll =', start);
  assert.ok(start >= 0 && end > start);
  const buttons = ['sup-photo-reshoot','sup-photo-approve'].map((className) => ({
    dataset: { link: linkId }, classList: { contains: (value) => value === className },
    closest: () => ({ querySelector: () => ({ value: 'صورة تجريبية' }) }),
    addEventListener(_event, handler) { this.click = handler; }
  }));
  const msg = { textContent: '' };
  runInNewContext(source.slice(start, end), {
    reviewsPanel: { querySelectorAll: () => buttons }, msg, apiRequest, loadAll: async () => {}
  });
  return { async click(approve) {
    await buttons[approve ? 1 : 0].click();
    assert.equal(msg.textContent, '');
  } };
}
