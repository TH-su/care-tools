/* ワークスケジュールの空だった catch に、正本の道具（tools/catch-note.mjs・2026-12-05）が足した記録の1文を取り除き、置き換える前の文字に戻す。
 * 正本の tests/strip-catch-note.js と同じ取り除き方（取り除いた結果が置き換える前の src と1字も違わないことは正本の試験が確かめる）。
 * 使う所: 置き換える前と後を比べる通しの試験（check/ws_catch_note_e2e.mjs）と、文字で配線を照らす試験（照らす前に外す）。 */
'use strict';
const CALL = " ?if \\(typeof wsCatchNote_ === 'function'\\) wsCatchNote_\\('c\\.[A-Za-z0-9_$]+\\.[0-9]+'(?:, (?:[A-Za-z_$][A-Za-z0-9_$]*|arguments\\[0\\]))?\\);";
function stripCatchNote(src) {
  return String(src)
    .replace(new RegExp('\\{ ' + CALL.slice(2) + ' \\}', 'g'), '{}')
    .replace(new RegExp(CALL + '(\\s*)\\}', 'g'), '$1}');
}
module.exports = { stripCatchNote };
