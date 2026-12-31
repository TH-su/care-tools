/* check/self-menu-open.mjs — 自分の勤怠の「今は出していない物」を、試験の中だけで出す形にする（本人指示 2026-12-31）
 * ・メニュー … 公開の画面は kintai-self-calc.js の MENU_OPEN が false の間、受け口が view:true と答えた人（統合 0294）にだけ出す。
 *   メニューの中の試験は、偽の受け口の punch_state に view:true を入れて、本番の3台と同じ道で開く（置き換えは要らない）。
 * ・有給の残り … LEAVE_OPEN が false の間は誰にも出さない。画面の試験は続けたいので、openLeave が試験の通信の横取りの中だけで true に置き換えて渡す（画面の側に抜け道は作らない）。
 *   使う側は、ほかの context.route の後・ページを開く前に呼ぶ。
 * 準備中と、メニューを出す人の本当の見え方の試験は check/kintai_self_prep_e2e.mjs。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const menuIsOpen = () => /\bvar MENU_OPEN = true;/.test(fs.readFileSync(path.join(ROOT, 'kintai-self-calc.js'), 'utf8'));
export async function openLeave(context) {
  const src = fs.readFileSync(path.join(ROOT, 'kintai-self-calc.js'), 'utf8');
  const body = src.replace(/\bvar LEAVE_OPEN = false;/, 'var LEAVE_OPEN = true;');
  if (!/\bvar LEAVE_OPEN = true;/.test(body)) throw new Error('kintai-self-calc.js に LEAVE_OPEN がありません');
  await context.route('**/kintai-self-calc.js*', (r) => r.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body }));
}
