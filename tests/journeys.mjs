import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';

const server = await preview({ preview: { host: '127.0.0.1', port: 4194, open: false } });
const errors = [];
const exercise = 'Flat Barbell Bench Press';
let browser;

async function newPhone() {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, timezoneId: 'America/New_York' });
  page.setDefaultTimeout(5000);
  page.on('pageerror', error => errors.push(error.message));
  const button = name => page.getByRole('button', { name, exact: typeof name === 'string' });
  const click = name => button(name).click();
  await page.goto(server.resolvedUrls.local[0]);
  await button('Add Exercise').waitFor();
  return { page, button, click };
}

const rows = (page, table = 'workoutSets') => page.evaluate(async table => {
  const read = request => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const db = await read(indexedDB.open('kfit_database'));
  const values = await read(db.transaction(table).objectStore(table).getAll());
  db.close();
  return values;
}, table);

const plain = value => JSON.parse(JSON.stringify(value));

async function download(page, action) {
  const pending = page.waitForEvent('download');
  await action();
  return (await pending).path();
}

try {
  browser = await chromium.launch();
  const { page, button, click } = await newPhone();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.context().setOffline(true);
  await page.reload();
  await button('Add Exercise').waitFor();
  assert.equal((await rows(page)).length, 0);
  const date = () => page.locator('header time').getAttribute('datetime');
  const today = await date();
  await click('Previous Day');
  const yesterday = await date();
  assert.ok(yesterday < today);
  await click('Exercise Library Tab');
  const search = page.getByLabel('Search exercises');
  await search.fill(exercise);
  await click('Favorite ' + exercise);
  await page.locator('button[aria-pressed="true"]').filter({ has: page.locator('svg') }).first().waitFor();
  await click('View history for ' + exercise);
  await page.locator('#history-exercise-select').waitFor();
  await page.goBack();
  assert.equal(await search.inputValue(), exercise);
  assert.equal(await button('Favorite ' + exercise).getAttribute('aria-pressed'), 'true');
  await click(/Add Flat Barbell Bench Press for/);
  const weight = page.getByLabel('Set 1 weight in lbs', { exact: true });
  await weight.fill('100');
  await click(/Set 1: working/);
  await click('Mark set 1 as complete');
  await click('Add Set');
  await click(/Increase set 2 weight by/);
  await click('Mark set 2 as complete');
  await click('Add Set');
  await button('Mark set 3 as complete').waitFor();
  assert.equal(await button('Stop rest timer').count(), 0);
  await page.reload();
  await button('Mark set 2 as incomplete').waitFor();
  assert.equal(await date(), yesterday);
  await click('Workout Log Tab');
  await button('View summary').waitFor();
  assert.equal(await date(), yesterday);
  const original = await rows(page);
  assert.deepEqual(original.map(s => s.isCompleted), [true, true, false]);
  assert.ok(original[0].isWarmup && !original[1].isWarmup && original[1].weight > 100);
  console.log('Offline logging, search, favorites and backdated reload passed');

  await click("Go to today's workout log");
  await click('Repeat a workout');
  await click(/2 sets.*Flat Barbell Bench Press/);
  await button('Undo').waitFor();
  assert.equal(await date(), today);
  const copies = (await rows(page)).slice(3);
  assert.equal(copies.length, 2);
  assert.ok(copies[0].isWarmup && copies.every(s => !s.isCompleted));
  assert.equal((await rows(page, 'workoutLogs')).length, 1);
  await click('Undo');
  await page.getByText(exercise, { exact: true }).waitFor({ state: 'hidden' });
  assert.deepEqual(await rows(page), original);
  await click('Add Exercise');
  await click(new RegExp(exercise));
  await click('Repeat last sets');
  await button('Mark set 2 as complete').waitFor();
  await click('Undo');
  await click('Repeat last sets');
  await click('Mark set 2 as complete');
  await button('Stop rest timer').waitFor();
  await click('Mark set 2 as incomplete');
  await button('Stop rest timer').waitFor({ state: 'hidden' });
  await click('Mark set 2 as complete');
  await click('Workout Log Tab');
  await click('Finish workout');
  await page.getByRole('dialog').getByText(exercise, { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  assert.equal((await rows(page, 'workoutLogs')).length, 2);
  console.log('Repeat, undo, rest timer and summary passed');

  await click('Settings and Backup');
  const backup = await download(page, () => click('Download backup'));
  const csv = await download(page, () => click(/Download CSV/));
  const baseline = await rows(page);
  await click('kg');
  await click('Convert values');
  await page.locator('button[aria-pressed="true"]').getByText('kg', { exact: true }).or(
    page.locator('button[aria-pressed="true"]').filter({ hasText: /^kg$/ })
  ).first().waitFor();
  assert.ok(Math.abs((await rows(page))[0].weight - 45.359237) < 0.000001);
  await page.locator('input[accept*=".json"]').setInputFiles(backup);
  await button('Replace local data').waitFor();
  assert.notDeepEqual(await rows(page), baseline);
  await click('Replace local data');
  await button('Replace local data').waitFor({ state: 'hidden' });
  assert.deepEqual(plain(await rows(page)), plain(baseline));

  const fresh = await newPhone();
  await fresh.click('Settings and Backup');
  await fresh.page.locator('input[accept=".csv"]').setInputFiles(csv);
  await fresh.page.getByText('Import Successful').waitFor();
  const log = sets => sets.map(s => [s.date, s.exerciseId, s.setOrder, s.weight, s.reps, !!s.isWarmup, s.isCompleted]).sort();
  assert.deepEqual(log(await rows(fresh.page)), log(baseline));
  assert.deepEqual(errors, []);
  console.log('Unit conversion, full restore preview and CSV round trip passed');
} finally {
  await browser?.close();
  server.httpServer.closeAllConnections();
  server.httpServer.close();
}
