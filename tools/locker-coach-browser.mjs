// 可选真实浏览器验收（已有 Playwright 的开发环境）；仅访问本地游戏，不接生产站或排行榜。
// LOCAL_GAME=http://127.0.0.1:5178 CHROMIUM_EXECUTABLE=/path/to/chromium node tools/locker-coach-browser.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = new URL(process.env.LOCAL_GAME || 'http://127.0.0.1:5178');
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), '只允许本机测试站');
const screenshots = process.env.DRILL_SCREENSHOTS;
if (screenshots) mkdirSync(screenshots, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE || undefined });
try {
  for (const [width, height] of [[1440, 1000], [390, 844], [320, 700]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1,
      isMobile: width < 500, hasTouch: width < 500, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    page.setDefaultTimeout(7000);
    const errors = [], api = [];
    page.on('pageerror', e => errors.push(e.message));
    await ctx.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.origin !== url.origin) return r.abort();
      if (u.pathname.startsWith('/api/')) { api.push(r.request().method() + ' ' + u.pathname); return r.fulfill({ status: 200, json: { entries: [] } }); }
      return r.continue();
    });
    const open = () => page.locator('[data-act="onboard"]').click();
    const button = (name) => page.getByRole('button', { name, exact: true });
    const store = () => page.evaluate(() => Object.fromEntries(Object.keys(localStorage).sort().map(k => [k, localStorage.getItem(k)])));
    const shot = async (name) => { if (screenshots) await page.screenshot({ path: resolve(screenshots, `${width}-${name}.png`) }); };
    const noOverflow = async (sel) => {
      const dims = await page.locator(sel).evaluate(n => ({
        body: document.documentElement.scrollWidth - innerWidth,
        node: n.scrollWidth - n.clientWidth,
        off: [...n.querySelectorAll('button')].filter(x => x.getBoundingClientRect().width > 0).some(x => {
          const r = x.getBoundingClientRect(); return r.x < -1 || r.right > innerWidth + 1;
        }),
      }));
      assert.ok(dims.body <= 1 && dims.node <= 1 && !dims.off, `${width}px ${sel} 溢出：${JSON.stringify(dims)}`);
    };
    const ready = async () => {
      await page.waitForFunction(() => Boolean(window.APP));
      await page.evaluate(() => document.fonts.ready);
    };
    const trial = async () => {
      const before = await store(), beforeAPI = api.length;
      await open();
      assert.equal(await button('执行这一球').isDisabled(), true);
      await noOverflow('#modalRoot .ob-body'); await shot('decision');
      await button('抢三分').click();
      assert.equal(await button('抢三分').getAttribute('aria-pressed'), 'true');
      await button('斯蒂芬·库里').click(); await button('执行这一球').click();
      const first = await page.locator('.ob-card').innerText();
      assert.match(first, /这一攻反超/); assert.match(first, /101 : 100/); await noOverflow('#modalRoot .ob-body');
      await button('换打法再试').click();
      await button('抢三分').click(); await button('斯蒂芬·库里').click(); await button('执行这一球').click();
      assert.equal(await page.locator('.ob-card').innerText(), first);
      await button('换打法再试').click();
      await button('强攻篮下').click(); await button('哈基姆·奥拉朱旺').click(); await button('执行这一球').click();
      assert.match(await page.locator('.ob-card').innerText(), /100 : 100/); await shot('result');
      await button('回首页').click();
      await open(); await button('跳过练习，回首页').click();
      await open(); await page.keyboard.press('Escape');
      assert.equal(await page.locator('#modalRoot.is-open').count(), 0);
      assert.equal(await page.locator('[data-act="onboard"]').evaluate(n => n === document.activeElement), true);
      assert.deepEqual(await store(), before, '练习、重试、跳过、Esc 不写存档/记录/成就等任何键');
      assert.equal(api.length, beforeAPI, '教学不能触发榜单、每日或任何接口');
    };
    await page.goto(url.href); await ready(); await trial();
    // 用真实存档 API 准备一个 S2 伤员档。日常入口继续这一档，不能依赖开发模式。
    await page.evaluate(async () => {
      const { newRun, autoLineup, buildSchedule, saveState } = await import('/js/state.js');
      const { saveNick } = await import('/js/ui/player.js'); saveNick('训练经理');
      const { initLeague, recomputeCap } = await import('/js/dynasty.js');
      const { POOL } = await import('/js/data/players.js');
      const r = newRun({ seed: 2424 }); r.phase = 'season'; r.system = 'twin-towers'; r.seasonNo = 2;
      r.roster = POOL.slice(0, 8).map(p => ({ ...structuredClone(p), price: 12 }));
      autoLineup(r); initLeague(r); buildSchedule(r); recomputeCap(r);
      r.season.idx = 1; r.season.games[0].result = { us: 107, them: 99, win: true }; r.season.record = { w: 1, l: 0 };
      r.season.goal = { id: 'wins' }; r.roster[0].injury = 3;
      r.storyPending = { key: '2:1', id: 'owner', idx: 1, seasonNo: 2 };
      if (!saveState(r)) throw Error('测试档准备失败');
      localStorage.setItem('r2r.ach', JSON.stringify(['first-win']));
    });
    await page.reload(); await ready(); await trial();
    await page.locator('[data-act="resume"]').click();
    await page.locator('.story .story-opt').first().waitFor();
    const heal = page.locator('.story button').filter({ hasText: '借医疗组' });
    assert.match(await heal.innerText(), /3 → 1 场/);
    await heal.scrollIntoViewIfNeeded(); await noOverflow('#screen-season .story'); await shot('story');
    await heal.evaluate(n => { window.__staleTrainingStoryButton = n; });
    await heal.click();
    await page.evaluate(() => { window.__staleTrainingStoryButton.click(); delete window.__staleTrainingStoryButton; });
    const verify = async () => page.evaluate(() => ({
      health: APP.state.roster[0].injury, receipts: APP.state.storyLog.length, pending: APP.state.storyPending,
    }));
    assert.deepEqual(await verify(), { health: 1, receipts: 1, pending: null });
    await page.locator('details.story-notes summary').click();
    assert.match(await page.locator('details.story-notes').innerText(), /3 → 1 场/);
    await page.reload(); await ready(); await page.locator('[data-act="resume"]').click();
    await page.locator('details.story-notes summary').waitFor();
    assert.deepEqual(await verify(), { health: 1, receipts: 1, pending: null });
    assert.equal(await page.locator('#screen-season .story-opt').count(), 0);
    await page.evaluate(async () => {
      const r = APP.state; r.roster[0].injury = 0; r.season.idx = 4;
      r.season.games[3].result = { us: 103, them: 98, win: true };
      r.storyPending = { key: '2:4', id: 'locker', idx: 4, seasonNo: 2 };
      APP.go('season');
    });
    assert.equal(await page.locator('.story').getByText('更衣室的灯还亮着').count(), 0);
    assert.equal(await page.locator('.story button').filter({ hasText: '借医疗组' }).count(), 0);
    assert.equal(await page.locator('.story').getByText('球迷开放日').count(), 1);
    await page.locator('.story button').filter({ hasText: '办一场球迷活动' }).click();
    const moneyOk = await page.evaluate(async () => {
      const r = APP.state, before = r.cap;
      const { recomputeCap } = await import('/js/dynasty.js'); return [r.season.storyCapBonus, recomputeCap(r) === before];
    });
    assert.deepEqual(moneyOk, [2, true]);
    await page.evaluate(() => APP.go('title'));
    await open(); await button('看建队指南').click();
    assert.match(await page.locator('.ob-card').innerText(), /先建队/);
    await button('下一步').click(); assert.match(await page.locator('.ob-card').innerText(), /选人看什么/);
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
    console.log(`✓ Chromium ${width}×${height}：空档/已有档、双战术/重复、跳过/Esc、原指南、真结算/两次点击/刷新、无横向溢出`);
    await ctx.close();
  }
} finally { await browser.close(); }
