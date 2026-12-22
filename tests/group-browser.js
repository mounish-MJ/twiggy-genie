import { chromium } from 'playwright'
import { start } from './http.js'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const { base, close } = await start()
async function page() {
  const p = await browser.newPage()
  p.on('pageerror', (e) => console.error(e.message))
  p.on('response', async (r) => {
    if (r.url().includes('/api/'))
      console.log(r.status(), new URL(r.url()).pathname, r.ok() ? '' : (await r.text()).slice(0, 200))
  })
  return p
}
try {
  const p = await page()
  await p.goto(base)
  await p.waitForSelector('#settings b')
  await p.fill('textarea', 'order dessert under 150')
  await p.press('textarea', 'Enter')
  await p.click('#share', { timeout: 12000 })
  await p.waitForSelector('#copy', { timeout: 14000 })
  const invite = await p.evaluate(() => sessionStorage.invite)
  const f = await page()
  await f.goto(base + '/#join=' + invite)
  await f.click('[data-group]', { timeout: 16000 })
  await f.waitForFunction(() => document.querySelector('[data-group]').textContent !== 'Add to group')
  console.log(await f.locator('[data-group]').first().innerText())
  await p.click('#close')
  await p.getByText('2 items', { exact: true }).waitFor({ timeout: 18000 })
  console.log('Group host updated')
} finally {
  await browser.close()
  close()
}
