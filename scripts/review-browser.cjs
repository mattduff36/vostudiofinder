// Explicit allowlist prevents sending the private preview login to another host.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const branch = process.argv[2];
assert.ok(['dev-1', 'dev-2', 'dev-3'].includes(branch));
const origin = 'https://vostudiofinder-git-' + branch + '-mpdees-projects.vercel.app';
const storageState = process.env.VSF_REVIEW_STATE;
assert.ok(storageState, 'Provide a private Playwright storage state for the approved Vercel session');
async function main() {
  const challenge = await fetch(origin, {redirect:'manual'});
  assert.ok([302, 307].includes(challenge.status));
  assert.equal(new URL(challenge.headers.get('location')).origin, 'https://vercel.com');
  const browser = await chromium.launch({channel:'chromium'});
  try {
    for (const [path, width] of [['/',390], ['/studios',1440], ['/studios',390], ['/auth/signup',390], ['/auth/signin',390]]) {
      const page = await browser.newPage({viewport:{width,height:850},storageState});
      let tracked = 0;
      let maps = 0;
      const errors = [];
      page.on('pageerror', error => errors.push(error.name));
      page.on('request', r => {
        if (r.url().startsWith(origin + '/api/track')) tracked++;
        if (r.url().includes('maps.googleapis.com/maps/api/js')) maps++;
      });
      const response = await page.goto(origin + path,{waitUntil:'domcontentloaded',timeout:60000});
      assert.equal(response.status(), 200);
      await page.getByRole('button', {name:'Necessary Only'}).first().click();
      await page.waitForFunction(() => document.cookie.includes('vsf_cookie_consent=necessary'));
      if (path === '/studios') {
        await page.getByText(/^[1-9][0-9]* Studios Found$/i).first().waitFor();
        if (width === 1440) {
          await page.locator('.leaflet-marker-icon:visible').first().waitFor();
          const type = page.locator('label:visible').filter({hasText:'Podcast Studio'}).first();
          const count = (await type.innerText()).match(/\d+/)?.[0];
          await type.click();
          await page.getByRole('button',{name:/Apply Filter/i}).first().click();
          await page.getByText(count + ' Studios Found',{exact:true}).first().waitFor();
        }
      }
      if (path === '/' && branch !== 'dev-1') {
        const slider = page.getByRole('slider', {name:/radius/i}).first();
        await slider.press('ArrowRight');
        await page.waitForFunction(() => document.querySelector('input[type=range]')?.getAttribute('aria-valuetext') === '11 miles');
      }
      if (path.startsWith('/auth')) assert.equal(maps, 0);
      assert.equal(tracked, 0);
      assert.deepEqual(errors, []);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      console.log(branch, path, width, 'passed');
      await page.close();
    }
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error.message.slice(0, 450)); process.exitCode = 1; });
