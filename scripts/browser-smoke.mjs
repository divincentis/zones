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
  const basis = page.getByLabel('Calculation basis');
  assert.equal(await basis.inputValue(), 'asce7-22');
  await page.locator('canvas').waitFor();
  await page.getByLabel('Roof type', { exact: true }).selectOption('gable');
  await button('Switch to FM 1-28').click();
  assert.equal(await basis.inputValue(), 'fm1-28');
  assert.equal(await page.getByLabel('Roof type', { exact: true }).inputValue(), 'gable');
  await page.getByLabel('Roof type', { exact: true }).selectOption('flat');
  await basis.selectOption('asce7-22');
  await page.getByLabel('Compare whole-board takeoff').check();
  await page.getByLabel('Drawing and export').selectOption('exact');
  await length.fill('999');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('zones.autosave'))?.form.length === 999);
  await open('#v=1');
  assert.equal(await basis.inputValue(), 'fm1-28');
  assert.equal(await length.inputValue(), '120');
  const savedLength = () => page.evaluate(() => JSON.parse(localStorage.getItem('zones.autosave'))?.form.length);
  await page.waitForTimeout(500);
  assert.equal(await savedLength(), 999);
  await length.fill('125');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('zones.autosave')).form.length === 125);
  await button('History').click();
  await page.getByRole('button', { name: /Restore .*999/ }).click();
  // The editable text follows the restored project in a React effect.
  await length.and(page.locator('input[value="999"]')).waitFor();
  assert.equal(await length.inputValue(), '999');
  assert.equal(await basis.inputValue(), 'asce7-22');
  assert.equal(await page.getByLabel('Drawing and export').inputValue(), 'exact');

  // A link followed within the open page changes only the fragment, so the page does not reload.
  // open() goes through about:blank and would hide that; follow() changes the fragment alone.
  const follow = (hash) => page.evaluate((h) => (location.hash = h), hash);
  const savedForm = () => page.evaluate(() => JSON.parse(localStorage.getItem('zones.autosave'))?.form);
  const projectName = page.getByLabel('Project name');
  const showing = (input, value) => input.and(page.locator(`input[value="${value}"]`)).waitFor();
  const alpha = '#v=2&basis=fm1-28&layout=exact&engineVersion=2.0.0&projectName=Alpha&length=150';
  const bravo =
    '#v=2&basis=fm1-28&layout=rounded&engineVersion=2.0.0&boardSize=8&projectName=Bravo&roofType=gable&pitchDegrees=20&length=90&width=60';
  await open(alpha);
  await length.fill('151');
  // Within the 300 ms autosave delay: the edit to Alpha must be saved, not lost, as Bravo opens.
  await follow(bravo);
  await showing(projectName, 'Bravo');
  await showing(length, '90');
  assert.equal(await page.getByLabel('Roof type', { exact: true }).inputValue(), 'gable');
  assert.equal(await basis.inputValue(), 'fm1-28');
  assert.equal(await page.getByLabel('Drawing and export').inputValue(), 'rounded');
  assert.ok((await page.locator('.results-figures').innerText()).includes('Ridge band per side'));
  assert.deepEqual([(await savedForm()).projectName, (await savedForm()).length], ['Alpha', 151]);
  assert.ok(page.url().includes('projectName=Bravo'), 'the followed link stays on the address');
  // An untouched preview saves nothing.
  await page.waitForTimeout(500);
  assert.equal((await savedForm()).length, 151);
  await page.goBack();
  await showing(projectName, 'Alpha');
  await showing(length, '150');
  await page.goForward();
  await showing(projectName, 'Bravo');
  // An unreadable link says so and leaves the open building; somebody else's anchor changes nothing.
  await follow('#v=9');
  await page.getByText(/could not be read/).waitFor();
  await follow('#top');
  await page.waitForTimeout(400);
  assert.equal(await projectName.inputValue(), 'Bravo');
  // Bravo's first edit saves it and keeps Alpha in History.
  await length.fill('91');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('zones.autosave')).form.length === 91);
  await page.reload();
  await button('I Understand').click();
  await showing(projectName, 'Bravo');
  await button('History').click();
  await page.getByRole('button', { name: /Restore Alpha .*151/ }).click();
  await showing(length, '151');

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
  for (const [l, w, h] of [
    [81, 14.8, 45.9],
    [59, 15.8, 9.8],
  ]) {
    await open(
      '#v=1&roofType=monoslope&pitchDegrees=5&boardSize=8&length=' + l + '&width=' + w + '&eaveHeight=' + h
    );
    assert.equal(await basis.inputValue(), 'fm1-28');
    assert.equal(await page.getByLabel('Drawing and export').inputValue(), 'rounded');
    const pending = page.waitForEvent('download');
    await button('DXF').click();
    const file = await pending;
    assert.equal(file.suggestedFilename(), 'wind-zones.dxf');
    const text = await readFile(await file.path(), 'utf8');
    assert.match(text, /LWPOLYLINE/);
    assert.match(text, /ROOF_ZONE_3/);
    console.log('Rounded FM monoslope DXF', l, w, text.length);
  }
  await open('#v=1&roofType=monoslope&pitchDegrees=5&boardSize=8&length=81&width=14.8&eaveHeight=45.9');
  await page.getByLabel('Show lengths in').selectOption('decimal');
  const bandTable = page.locator('.results table').filter({ hasText: 'Nominal high side' });
  const bandRows = await bandTable.locator('tbody tr').allInnerTexts();
  const high = bandRows.findIndex((row) => row.includes('Nominal high side'));
  const lowCorner = bandRows.findIndex((row) => row.includes('Nominal low corner'));
  assert.ok(high >= 0 && lowCorner >= 0);
  assert.match(bandRows[high + 1], /Applied\s+7\.40 ft/);
  assert.match(bandRows[lowCorner + 1], /8\.00 ft × 7\.40 ft/);
  console.log('Applied monoslope dimensions', bandRows[high + 1], bandRows[lowCorner + 1]);
  await open(
    '#v=1&roofType=monoslope&pitchDegrees=5&length=40&width=10&eaveHeight=12&monoslopeHighSide=lengthFar'
  );
  assert.equal(await basis.inputValue(), 'fm1-28');
  assert.match(await page.locator('.basis-stamp').innerText(), /Exact/);
  const leanToDownload = page.waitForEvent('download');
  await button('DXF').click();
  const leanTo = await leanToDownload;
  assert.equal(leanTo.suggestedFilename(), 'wind-zones.dxf');
  const leanToDxf = await readFile(await leanTo.path(), 'utf8');
  assert.match(leanToDxf, /ROOF_ZONE_3/);
  console.log('Exact FM lean-to DXF', leanToDxf.length);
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
  assert.equal(await basis.inputValue(), 'asce7-22');
  assert.doesNotMatch(await page.locator('.results').innerText(), /Wall total|FM Global/);
  // Simulate browser download failures and verify each handler reports the error.
  await page.evaluate(() => {
    URL.createObjectURL = () => {
      throw Error('Download blocked');
    };
  });
  for (const name of ['CSV', 'DXF', 'Export PDF']) {
    await button(name).click();
    const format = name === 'Export PDF' ? 'PDF' : name;
    await page
      .getByRole('alert')
      .filter({ hasText: format + ' export failed. Download blocked' })
      .waitFor();
  }
  await page.reload();
  await button('I Understand').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await button('Building').click();
  await length.fill('100');
  await button('Zones').click();
  await button('CSV').waitFor();
  for (const mobile of [true, false]) {
    if (!mobile) await page.setViewportSize({ width: 1510, height: 940 });
    for (const asce of [true, false]) {
      await open(
        asce ? '#v=2&basis=asce7-22&layout=exact&engineVersion=2.0.0&length=600&width=1000&eaveHeight=30' : '#v=1'
      );
      if (mobile) await button('Zones').click();
      await page.getByRole('heading', { name: 'Key figures' }).waitFor();
      const text = await page.locator('.results-figures').innerText();
      assert.ok(text.includes(asce ? 'Fig 30.3-2A' : 'Fig. 3.2.2a'), text);
      if (asce) assert.ok(text.includes('0.6h'));
    }
  }
  assert.deepEqual(errors, []);
  console.log('Browser smoke checks passed');
} finally {
  await browser.close();
}
