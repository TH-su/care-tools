/* 使い捨ての調べ（取り込まない）: フェイスシートの見出しの札の大きさを、置き場ごとに数値で書き出す */
import path from 'node:path';
import { loadPlaywright, startServer, FIXED_TIME } from './lib.mjs';
const dirs = process.argv.slice(2);
const pw = loadPlaywright();
for (const d of dirs) {
  for (let i = 0; i < 2; i++) {
    const srv = await startServer(d);
    const browser = await pw.chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
    const p = await ctx.newPage();
    await p.clock.setFixedTime(FIXED_TIME);
    await p.goto(srv.url + '/facesheet.html', { waitUntil: 'load' });
    await p.waitForTimeout(2500);
    await p.evaluate(() => document.fonts && document.fonts.ready);
    await p.waitForTimeout(200);
    const r = await p.evaluate(() => {
      const q = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); const c = getComputedStyle(e); return [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 1000) / 1000).join(',') + ' t=' + e.textContent.trim().slice(0, 12) + ' cls=' + e.className + ' f=' + c.fontFamily.slice(0, 40); };
      const fonts = []; try { document.fonts.forEach((f) => fonts.push(f.family + ':' + f.status)); } catch (e) {}
      return { h1: q('.hdr h1'), btn: q('#btnMaster'), role: q('#roleBadge'), sync: q('#syncStatus'), fonts: fonts.join(' '), theme: document.documentElement.getAttribute('data-su-theme'), ls: Object.keys(localStorage).sort().join(',') };
    });
    console.log('PROBE', path.basename(d), i, JSON.stringify(r));
    await browser.close(); await srv.close();
  }
}
