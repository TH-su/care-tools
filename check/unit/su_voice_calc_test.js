/* 「話して残す」の純関数（su-voice-calc.js）と、画面の決まりの試験（2026-12-23 本人指示）。
   守りたいこと:
     1 日数は施設情報で決まり、崩れた欄だけ既定（録音7日・下書き14日）。0日は 0 のまま（既定に戻さない）
     2 話した時刻から、申し送りの日と勤務帯の既定が決まる（日本時間・夜中は前の日の夜勤）
     3 「誰」が決まっていない時は空（選ばないと確定できない）。候補が先
     4 直した字の数・直した率の数え方
     5 外部の AI へ送らない・端末に残さない・まとめて確定を作らない（部品のコードの見張り）
   実行: node check/unit/su_voice_calc_test.js ／架空データのみ */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'su-voice-calc.js'));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log('— 1. 保管の日数 —');
t('書いていない時は録音7日・下書き14日', eq(C.policyOf(null), { audioDays: 7, draftDays: 14 }));
t('0日（文字にしたらすぐ消す）はそのまま', C.policyOf({ audioDays: 0, draftDays: 30 }).audioDays === 0 && C.policyOf({ audioDays: 0, draftDays: 30 }).draftDays === 30);
t('崩れた欄だけ既定に戻す', eq(C.policyOf({ audioDays: '3', draftDays: 20 }), { audioDays: 7, draftDays: 20 }) && eq(C.policyOf({ audioDays: 31, draftDays: 0 }), { audioDays: 7, draftDays: 14 }));
t('公開の前の確かめは、崩れた欄・知らない欄・塊でない物を止める', eq(C.checkSection({ audioDays: 31, x: 1 }), ['audioDays', 'x']) && eq(C.checkSection([1]), ['voiceNote']) && eq(C.checkSection({ audioDays: 3, draftDays: 7 }), []) && eq(C.checkSection(null), []));

console.log('— 2. 日と勤務帯 —');
const S = (iso) => { const s = C.slot(iso); return [s.date, s.shift, s.after16, s.time]; };
t('13:20 は日勤', eq(S('2026-03-10T13:20:00+09:00'), ['2026-03-10', 'day', false, '13:20']));
t('16:00 は日勤の16時以降・17:59 も', eq(S('2026-03-10T16:00:00+09:00'), ['2026-03-10', 'day', true, '16:00']) && S('2026-03-10T17:59:00+09:00')[2] === true);
t('18:00 と 23:59 はその日の夜勤', eq(S('2026-03-10T18:00:00+09:00').slice(0, 3), ['2026-03-10', 'night', false]) && S('2026-03-10T23:59:00+09:00')[0] === '2026-03-10');
t('0:10 と 7:59 は前の日の夜勤（月をまたぐ）', eq(S('2026-03-01T00:10:00+09:00').slice(0, 2), ['2026-02-28', 'night']) && S('2026-03-01T07:59:00+09:00')[0] === '2026-02-28');
t('選べる日は話した日と前の日だけ', eq(C.slot('2026-03-01T00:10:00+09:00').days, ['2026-03-01', '2026-02-28']));
t('読めない時刻は null・日の書き方', C.slot('x') === null && C.dayText('2026-03-10') === '3月10日（火）');

console.log('— 3. 誰 —');
const P = [{ id: 1, name: '青空', room: '101' }, { id: 5, name: '見本', room: '105' }, { id: 6, name: '見本', room: '' }];
let w = C.whoOptions({ resident: null, cands: [6, 5] }, P);
t('決まっていない時は空・候補が先', w.value === '' && eq(w.first.map((p) => p.id), [6, 5]) && eq(w.rest.map((p) => p.id), [1]));
w = C.whoOptions({ resident: 1, cands: [] }, P);
t('決まっている時はその方', w.value === '1' && w.first.length === 1);
t('名簿に居ない番号は空に戻す', C.whoOptions({ resident: 99, cands: [98] }, P).value === '' && C.whoOptions({ resident: 99, cands: [98] }, P).first.length === 0);
{
  const T = [{ id: 1, name: '見本', room: '101' }, { id: 2, name: '見本', room: '101' }, { id: 3, name: '見本', room: '102' }], x = C.whoOptions({ resident: 1, cands: [] }, T), y = C.whoOptions({ resident: 3, cands: [] }, T);
  t('出す文字が同じ方は見分けられないので、初めから入れず選べなくする', x.value === '' && x.blocked && x.twins[1] && x.twins[2] && !x.twins[3] && y.value === '3' && !y.blocked);
}
t('同じ姓は居室で見分ける', C.personText(P[1]) === '見本（105）' && C.personText(P[2]) === '見本');

console.log('— 4. 直した字・直した率 —');
t('字の数', C.dist('', '') === 0 && C.dist('昼食は善良です', '昼食は全量です') === 2 && C.dist('あ', '') === 1 && C.dist('かきくけこ', 'かくけここ') === 2 && C.dist('同じ', '同じ') === 0);
const st = { confirmed: 8, asis: 5, bodyFixed: 2, whoFixed: 2, chars: 200, charsFixed: 7, rejected: 1, expired: 0, failedClips: 1 };
t('直した率は確定した件数で割る', eq([C.rates(st).fixed, C.rates(st).fixedPct, C.rates(st).charPct], [3, 37.5, 3.5]));
t('1件も無い時は率を出さない', C.rates({ confirmed: 0 }) === null && /まだ/.test(C.ratesText({ confirmed: 0 })) && C.rates(null) === null);
t('文に件数と率', /確定 8件のうち、直した 3件（37.5％）/.test(C.ratesText(st)), C.ratesText(st));

console.log('— 5. 答えの形 —');
t('形の違う答えは null・崩れた行は捨てる', C.normList({ ok: true }) === null && C.normList(null) === null
  && C.normList({ ok: true, waiting: 1, items: [{ id: 1, rev: 1, body: 'x', resident: '1' }, { id: 2 }, null], people: [{ id: 1 }], failed: [{}] }).items.length === 1);
t('録音の形は共通 DB が受ける3つだけ', C.pickMime((m) => m === 'audio/mp4') === 'audio/mp4' && C.pickMime(() => false) === '' && C.pickMime(() => { throw new Error('x'); }) === ''
  && C.baseMime('audio/webm;codecs=opus') === 'audio/webm');

console.log('— 5a. 文字にならなかった録音・30分超え・Mac の最後の時刻（2026-12-31） —');
{
  const L = (o) => C.normList(Object.assign({ ok: true, waiting: 0, items: [], people: [], failed: [] }, o)), NOW = Date.parse('2026-03-10T10:00:00+09:00'), ago = (m) => new Date(NOW - m * 60000).toISOString();
  const f = L({ failed: [{ clip: 'a', err: 'empty', again: true }, { clip: 'b', err: 'silent', again: false }, { clip: 'c', err: 'whisper' }, { clip: 'd', err: 'empty' }] }).failed;
  t('やり直せるかは共通 DB の答えで決める（答えに無い間は、声の無い録音だけ出さない）', eq(f.map((x) => x.again), [true, false, true, false]));
  t('失敗の文は本人の指示の文で始まり、分かる時だけ訳を足す', ['silent', 'empty', 'decode', 'whisper', 'tries', 'x', ''].every((c) => C.clipNg(c).indexOf('文字にできませんでした。もう一度話してください。') === 0) && /声が入っていませんでした/.test(C.clipNg('silent')) && C.clipNg('tries') === C.CLIP_FAIL);
  t('30分超えは共通 DB の数・数が無い間はいちばん古い録音で見る', C.lateOf(L({ late: 3 }), NOW) === 3 && C.lateOf(L({ late: 0, waiting: 1, oldest: ago(99) }), NOW) === 0 && C.lateOf(L({ waiting: 2, oldest: ago(31) }), NOW) === 1 && C.lateOf(L({ waiting: 2, oldest: ago(29) }), NOW) === 0);
  t('最後の時刻: 5分までは時刻だけ・過ぎたら電源の案内・記録なし・答えに無い間は出さない', C.seenText(ago(4), NOW) === '文字にする Mac が最後に見に来た時刻: 3月10日（火） 9:56' && /9:54。5分より長く来ていません。.*電源/.test(C.seenText(ago(6), NOW))
    && /まだ記録がありません/.test(C.seenText(L({ macSeen: null }).macSeen, NOW)) && C.seenText(L({}).macSeen, NOW) === '', C.seenText(ago(4), NOW));
  t('30分超えの文: Mac が来ている間は電源と言わない・来ていなければ事務所は電源、現場は事務所へ', /間を置いてやり直しています/.test(C.lateText({ macSeen: ago(1) }, 1, NOW, false)) && /電源/.test(C.lateText({ macSeen: ago(9) }, 1, NOW, false)) && /電源/.test(C.lateText({ macSeen: null }, 1, NOW, false)) && /事務所の人に伝えて/.test(C.lateText({ macSeen: ago(9) }, 1, NOW, true)));
  t('帯の文: 届いた分があっても、30分超えと失敗を隠さない・全部0なら空', C.bandText(2, 1, 1) === '仕上げ番から 2件の申し送りが届いています。30分を超えても文字になっていない録音が 1本あります。文字にできなかった録音が 1本あります' && C.bandText(0, 0, 0) === '');
}

console.log('— 5b. 話しながら字が出る欄（2026-12-31） —');
t('出すのは Apple の端末だけ', C.canDictate('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)') && C.canDictate('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)') && !C.canDictate('Mozilla/5.0 (Windows NT 10.0; Win64; x64)') && !C.canDictate('Mozilla/5.0 (Linux; Android 14)') && !C.canDictate(null));
t('Mac と名乗る iPad は、指で触れる端末として分ける', C.isMac('Macintosh', 0) && !C.isMac('Macintosh', 5));
t('言葉の直し: 書き違い・体温の「分」・言いよどみ', C.tidy('えーと、歩行機で移動。体温は37.4分です') === '歩行器で移動。体温は37.4度です', C.tidy('えーと、歩行機で移動。体温は37.4分です'));
t('直しは余計に触らない（時刻の分・ふつうの文・空）', C.tidy('10時37.5分ごろ') === '10時37.5分ごろ' && C.tidy('座位を38.5分保持') === '座位を38.5分保持' && C.tidy('スキンシップを喜ばれる。シップを貼る') === 'スキンシップを喜ばれる。湿布を貼る' && C.tidy('うーんと唸られた') === 'うーんと唸られた' && C.tidy('うーん、痛いとのこと') === '痛いとのこと' && C.tidy('30分歩かれました。昼食は全量です') === '30分歩かれました。昼食は全量です' && C.tidy('水分は137.4分') === '水分は137.4分' && C.tidy(null) === '' && C.tidy(C.tidy('義士を外す')) === '義歯を外す');
t('見回りの間: 1分は3秒・5分までは10秒・後は30秒', eq([0, 59999, 60000, 299999, 300000].map(C.lookMs), [3000, 3000, 10000, 10000, 30000]));

console.log('— 6. 決まりの見張り —');
const SRC = { 'su-voice.js': read('su-voice.js'), 'voice-note.js': read('voice-note.js'), 'su-voice-calc.js': read('su-voice-calc.js') };
for (const f of Object.keys(SRC)) {
  const s = SRC[f].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  t(f + ': 外部の AI・ほかの送り先を呼ばない', !/su-ai|openai|anthropic|claude|functions\/v1|fetch\(|XMLHttpRequest|sendBeacon|script\.google/.test(s));
  t(f + ': 端末に書かない（localStorage・sessionStorage・IndexedDB・URL）', !/setItem|sessionStorage|indexedDB|caches\.|pushState|replaceState/.test(s));
  t(f + ': innerHTML・console を使わない', !/innerHTML|insertAdjacentHTML|document\.write|console\./.test(s));
}
const names = (SRC['su-voice.js'] + SRC['voice-note.js']).match(/'vn_[a-z]+'/g);
t('呼ぶ関数は vn_ の9つだけ', eq([...new Set(names)].sort(), ["'vn_audio'", "'vn_confirm'", "'vn_drop'", "'vn_list'", "'vn_reject'", "'vn_retry'", "'vn_send'", "'vn_stats'", "'vn_write'"]));
t('ブラウザの音声認識（音が外へ出ることがある）を使わない', !Object.keys(SRC).some((f) => /SpeechRecognition/.test(SRC[f])));
t('確定を呼ぶのは1か所（1件ずつの確定のボタン）', (SRC['su-voice.js'].match(/vn_confirm/g) || []).length === 1 && !/vn_confirm/.test(SRC['voice-note.js']));
t('申送ビューアは現場の端末で帯を出さない', /SUVoice && !applyDeviceGuard\(\)\) SUVoice\.band/.test(read('moushiokuri-viewer.html')));
t('CSP: 録音を聞く2画面だけ media-src に blob:', ['voice-note.html', 'moushiokuri-viewer.html'].every((f) => /media-src 'self' blob:/.test(read(f)))
  && fs.readdirSync(ROOT).filter((f) => /\.html$/.test(f) && /media-src/.test(read(f))).length === 2);
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
