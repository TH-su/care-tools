/* check/self-menu-open.mjs — 自分の勤怠のメニューを、試験の中だけで開いた形にする（本人指示 2026-12-31）
 * 公開の画面は kintai-self-calc.js の MENU_OPEN が false の間、登録してもメニューと中身を出さない（準備中）。
 * メニューの中の画面の試験は続けたいので、試験の通信の横取りの中だけで true に置き換えて渡す（画面の側に抜け道は作らない）。
 * 準備中の見え方の試験は check/kintai_self_prep_e2e.mjs。使う側は、ほかの context.route の後・ページを開く前に呼ぶ。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const menuIsOpen = () => /\bvar MENU_OPEN = true;/.test(fs.readFileSync(path.join(ROOT, 'kintai-self-calc.js'), 'utf8'));
export async function openMenu(context) {
  const src = fs.readFileSync(path.join(ROOT, 'kintai-self-calc.js'), 'utf8');
  const body = src.replace(/\bvar MENU_OPEN = false;/, 'var MENU_OPEN = true;');
  if (!/\bvar MENU_OPEN = true;/.test(body)) throw new Error('kintai-self-calc.js に MENU_OPEN がありません');
  await context.route('**/kintai-self-calc.js*', (r) => r.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body }));
}
