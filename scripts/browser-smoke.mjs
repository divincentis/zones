// Run against a built site served at /zones/ with Playwright installed.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  args: ['--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1510, height: 940 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  const url = process.argv[2] || 'http://127.0.0.1:43129/zones/';
  const button = (name) => page.getByRole('button', { name, exact: true });
  const length = page.getByLabel('Length L (ft)', { exact: true });
  const open = async (hash) => {
    await page.goto('about:blank');
    await page.goto(url + hash);
    await button('I Understand').click();
  };
  await open('');
  await length.fill('999');
  await open('#v=1');
  assert.equal(await length.inputValue(), '120');
  const savedLength = () => page.evaluate(() => JSON.parse(localStorage.getItem('zones.autosave'))?.form.length);
  await page.waitForTimeout(500);
  assert.equal(await savedLength(), 999);
  await length.fill('125');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('zones.autosave')).form.length === 125);
  await button('History').click();
  await page.getByRole('button', { name: /Restore .*999/ }).click();
  assert.equal(await length.inputValue(), '999');
  await open('#v=1&roofType=hip&pitchDegrees=7');
  await page.locator('canvas').waitFor();
  await page.waitForTimeout(650);
  const frame = () => page.locator('canvas').evaluate((c) => c.toDataURL());
  const initial = await frame();
  await button('Top').click();
  await page.waitForTimeout(500);
  assert.notEqual(await frame(), initial);
  await button('Labels').click();
  await button('Front').click();
  await button('Reset').click();
  // Hold the PDF module until the user has changed the building. Both
  // the embedded canvas and the reported dimensions must predate that edit.
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route('**/pdfExport-*.js', async (route) => {
    await gate;
    await route.continue();
  });
  await page.evaluate(() => {
    const original = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      if (args[0] === 'image/jpeg') window.snapshotTaken = true;
      return original.apply(this, args);
    };
  });
  for (const name of ['Export PDF', 'CSV', 'DXF']) {
    const download = page.waitForEvent('download');
    await button(name).click();
    if (name === 'Export PDF') {
      assert.equal(await page.evaluate(() => window.snapshotTaken), true);
      await length.fill('177');
      release();
    }
    const file = await download;
    const data = await readFile(await file.path());
    assert.ok(data.length > 100);
    if (name === 'Export PDF') {
      assert.match(data.toString('latin1'), /9672[.]1|9,672[.]1/);
    }
    console.log(file.suggestedFilename(), data.length);
  }
  await button('2D').click();
  await page.locator('.app-view svg').first().waitFor();
  await page.locator('input[type=file]').setInputFiles({
    name: 'warehouse.zbCAD.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        format: 'browser-2d-draft',
        units: { drawingUnit: 'feet' },
        entities: [
          {
            type: 'PLINE',
            closed: true,
            points: [
              { x: 0, y: 0 },
              { x: 150, y: 0 },
              { x: 150, y: 70 },
              { x: 0, y: 70 },
            ],
          },
        ],
      })
    ),
  });
  await page.waitForFunction(() => document.querySelector('input[value="150"]'));
  assert.equal(await length.inputValue(), '150');
  await page.setViewportSize({ width: 390, height: 844 });
  await button('Building').click();
  await length.fill('100');
  await button('Zones').click();
  await button('CSV').waitFor();
  assert.deepEqual(errors, []);
  console.log('Browser smoke checks passed');
} finally {
  await browser.close();
}
