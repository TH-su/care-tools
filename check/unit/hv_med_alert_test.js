/* 受診の結果の薬の「知らせの印」（hv-med-alert.js・2026-12-07 本人指示）の試験
   実行: node check/unit/hv_med_alert_test.js
   守ること:
     1. 表のどの決まりにも元（添付文書（PMDA）か施設の表）と確かめた日がある。PMDA の決まりは確かめた画面の住所を持つ
     2. 成分の見分けは薬価基準のコード（先頭7桁）と名前の両方。コードが引けない行・一覧が無い時は名前だけで見る
     3. 印は新しく入る行にだけ付ける。同じ薬の量の変更は重なりにしない。今の定期薬どうしの組み合わせには付けない
     4. 印は知らせだけ: 入力を変えない（直し案の計算 hv-med-calc.js には触らない）
   ★データはすべて架空の行（一般の薬の名前だけ・入居者の処方ではない）。出力に console を使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
global.window = global;
require(path.join(ROOT, 'meds-yakka-yj.js'));
const AL = require(path.join(ROOT, 'hv-med-alert.js'));
const Y = require(path.join(ROOT, 'yakujo-calc.js'));
const YJ = global.MedsYakkaYJ.text;
const yjOf = Y.yjLookup(YJ);
const OPT = { yjOf, yjText: YJ };

let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) {
  if (ok) { pass++; say('  ✓ ' + name); }
  else { fail++; say('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}
function group(n) { say('\n— ' + n + ' —'); }
const ids = (r) => r.marks.map((m) => m.id).sort();

group('1. 表: 元と確かめた日');
{
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);   // 日本時間の今日
  const all = AL.RULES.concat([AL.SAME]);
  all.forEach((r) => {
    const s = r.src || {};
    const ok = (s.kind === 'pmda' || s.kind === 'facility') && String(s.ref || '').length >= 4 &&
      /^\d{4}-\d{2}-\d{2}$/.test(s.checked || '') && s.checked <= today &&
      (s.kind !== 'pmda' || /^https:\/\/www\.pmda\.go\.jp\/PmdaSearch\/iyakuDetail\//.test(s.url || ''));
    t(r.id + ' は元の種類・名前と欄・確かめた日' + (s.kind === 'pmda' ? '・確かめた住所' : '') + 'を持つ', ok, s);
  });
  t('飲み合わせ・腎機能の決まりは、すべて添付文書（PMDA）が元', AL.RULES.filter((r) => r.kind !== 'dup').every((r) => r.src.kind === 'pmda'));
  t('決まりの番号は重ならない', new Set(all.map((r) => r.id)).size === all.length);
  t('決まりが使うまとまりはすべてある', AL.RULES.every((r) => AL.GROUPS[r.a] && (r.kind !== 'ix' || AL.GROUPS[r.b])));
  t('決まりの文は空でない', all.every((r) => String(r.text || '').length >= 6));
  const codes = AL.groupCodes(YJ);
  Object.keys(AL.GROUPS).forEach((g) => t('まとまり ' + g + ' は薬価基準の一覧で1つ以上の成分に当たる', Object.keys(codes[g]).length >= 1));
  t('別のまとまりの成分を取り込まない（胃酸を抑える薬に痛み止めが入らない）', !Object.keys(codes.acid).some((k) => codes.nsaid[k]));
  t('元の1行は種類・欄・確かめた日を出す', /^元：添付文書（PMDA）・.+・確かめた日 \d{4}-\d{2}-\d{2}$/.test(AL.srcLine(AL.RULES.find((r) => r.kind === 'ix').src)));
}

group('2. 重なり');
{
  let r = AL.alerts('ファモチジン錠20mg 1錠 朝食後', 'ファモチジン錠20mg 1錠 朝食後\nランソプラゾールOD錠15mg 1錠 朝食後', [], OPT);
  t('胃酸を抑える薬が2つになると印', ids(r).join() === 'dup-acid' && r.marks[0].line.indexOf('ランソプラゾール') === 0 && r.marks[0].other.indexOf('ファモチジン') === 0, r.marks);
  r = AL.alerts('タケプロンOD錠15 1錠 朝食後', 'タケプロンOD錠15 1錠 朝食後\nランソプラゾールOD錠15mg 1錠 朝食後', [], OPT);
  t('商品名と後発品の同じ成分は「同じ成分」の印（同じ働きの印は重ねない）', ids(r).join() === 'dup-same', ids(r));
  /* 量の変更（受診前の行が今の定期薬と文が違い、直し案に入らなかった行）。前の行が直し案に残っていても重なりにしない */
  r = AL.alerts('ワーファリン錠1mg 1錠 朝食後', 'ワーファリン錠1mg 1錠 朝食後', ['ワーファリン錠0.5mg 3錠 朝'], OPT);
  t('同じ薬の量の変更は重なり・同じ成分の印にしない（一覧あり）', r.marks.length === 0 && r.newLines.length === 1, r.marks);
  r = AL.alerts('ワーファリン錠1mg 1錠 朝食後', 'ワーファリン錠1mg 1錠 朝食後', ['ワーファリン錠0.5mg 3錠 朝'], {});
  t('同じ薬の量の変更は重なりにしない（一覧が無く名前だけの時も）', r.marks.length === 0, r.marks);
  r = AL.alerts('', 'ワルファリン1mg 1錠\nワルファリン0.5mg 1錠', [], {});
  t('規格だけ違う同じ名前の2行は重なりにしない（直し案の ⚠ が知らせる）', r.marks.length === 0, r.marks);
  r = AL.alerts('ファモチジン錠10mg 1錠 夕食後', 'ファモチジン錠10mg 1錠 夕食後', ['ファモチジン錠20mg 1錠 夕食後'], {});
  t('ファモチジンの量の変更は胃酸の薬の重なりにしない（腎機能の印は出す）', ids(r).join() === 'renal-famo', ids(r));
  r = AL.alerts('ゾルピデム酒石酸塩錠5mg 1錠 寝る前\nブロチゾラム錠0.25mg 1錠 寝る前', 'ゾルピデム酒石酸塩錠5mg 1錠 寝る前\nブロチゾラム錠0.25mg 1錠 寝る前\n見本A錠5mg 1錠 朝食後', [], OPT);
  t('今の定期薬どうしの重なりには印を付けない（新しく入る行だけ）', r.marks.length === 0, r.marks);
  r = AL.alerts('', 'ロキソプロフェンナトリウム錠60mg 1錠 頓用\nセレコキシブ錠100mg 2錠 朝夕食後', [], OPT);
  t('新しく入る2行どうしの重なりも1件だけ出す', ids(r).join() === 'dup-nsaid' && r.marks.length === 1, r.marks);
}

group('3. 飲み合わせ・腎機能');
{
  let r = AL.alerts('ワーファリン錠1mg 1錠 朝食後', 'ワーファリン錠1mg 1錠 朝食後\nロキソニン錠60mg 3錠 毎食後', [], OPT);
  t('ワルファリン＋痛み止め（新しい方に印）', ids(r).join() === 'ix-warf-nsaid' && r.marks[0].src.kind === 'pmda', r.marks);
  r = AL.alerts('ロキソニン錠60mg 3錠 毎食後', 'ロキソニン錠60mg 3錠 毎食後\nワーファリン錠1mg 1錠 朝食後', [], OPT);
  t('逆の順（ワルファリンが新しい）でも印', ids(r).join() === 'ix-warf-nsaid');
  r = AL.alerts('ワーファリン錠1mg 1錠 朝食後\nロキソニン錠60mg 3錠 毎食後', 'ワーファリン錠1mg 1錠 朝食後\nロキソニン錠60mg 3錠 毎食後\n見本A錠5mg 1錠', [], OPT);
  t('今の定期薬どうしの飲み合わせには付けない', r.marks.length === 0);
  r = AL.alerts('ベルソムラ錠15mg 1錠 寝る前', 'ベルソムラ錠15mg 1錠 寝る前\nクラリスロマイシン錠200mg 2錠 朝夕食後', [], OPT);
  t('スボレキサント＋クラリスロマイシン（併用禁忌）', ids(r).join() === 'ix-suvo-clari');
  r = AL.alerts('テルネリン錠1mg 3錠 毎食後', 'テルネリン錠1mg 3錠 毎食後\nシプロキサン錠200mg 2錠', [], OPT);
  t('チザニジン＋シプロフロキサシン（併用禁忌）', ids(r).join() === 'ix-tiza-cipro');
  r = AL.alerts('カンデサルタン錠4mg 1錠 朝食後', 'カンデサルタン錠4mg 1錠 朝食後\nスピロノラクトン錠25mg 1錠 朝食後', [], OPT);
  t('スピロノラクトン＋ARB（高カリウム）', ids(r).join() === 'ix-spiro-raas');
  r = AL.alerts('', 'リリカOD錠25mg 2錠 朝夕食後', [], OPT);
  t('腎機能で量を決める薬に印（相手は要らない）', ids(r).join() === 'renal-prega' && r.marks[0].other === '');
  r = AL.alerts('', 'ガスター錠20mg 1錠 朝食後\nファモチジン錠10mg 1錠 夕食後', [], OPT);
  t('腎機能の印は行ごと（同じ成分の2行は同じ成分の印も出す）', ids(r).join() === 'dup-same,renal-famo,renal-famo', ids(r));
  r = AL.alerts('', 'プラザキサカプセル75mg 2カプセル 朝夕食後', [], {});
  t('薬価基準の一覧が無くても名前で見る', ids(r).join() === 'renal-dabi' && r.byCode === false);
  r = AL.alerts('ワーファリン錠1mg 1錠 朝食後', 'ワーファリン錠1mg 1錠 朝食後\nロキソニンテープ100mg 1日1回 腰', [], OPT);
  t('貼り薬（一覧に無い外用）も名前で見る', ids(r).join() === 'ix-warf-nsaid');
  r = AL.alerts('ワーファリン錠1mg 1錠 朝食後', 'ワーファリン錠1mg 1錠 朝食後', [], Object.assign({}, OPT, { yjOf: () => { throw new Error('x'); } }));
  t('コードを引く関数が壊れていても止まらない', r.marks.length === 0);
  const W = 'ワーファリン錠1mg 1錠 朝食後';
  r = AL.alerts(W, W + '\n見本B錠 1錠 ※ロキソニン併用中のため', [], OPT);
  t('用法・注記の語（行の名前の後ろ）には当てない（相手のワルファリンがいても）', r.marks.length === 0, r.marks);
  r = AL.alerts(W, W + '\nレバミピド錠100mg（ロキソニン服用時） 3錠 毎食後\nカロナール錠200mg(ロキソニン中止のため) 1錠', [], OPT);
  t('括弧書きの語には当てない（括弧の前が名前）', ids(r).join() === 'ix-warf-apap', ids(r));
  r = AL.alerts('ロキソニン錠60mg 3錠 毎食後', 'ロキソニン錠60mg 3錠 毎食後\n※ワーファリンは12/1受診で中止', [], OPT);
  t('※ で始まる注記の行は薬にしない', r.marks.length === 0 && r.newLines.length === 0, r);
  r = AL.alerts(W, W + '\n2. ロキソニン錠60mg 1錠', [], OPT);
  t('行の頭の番号は外して名前を見る', ids(r).join() === 'ix-warf-nsaid', ids(r));
  r = AL.alerts(W + '\nロキソニン錠60mg 3錠 毎食後', W + '\nロキソニン錠60mg 2錠 朝夕食後', [], OPT);
  t('前から一緒に飲んでいる組の量だけの変更には飲み合わせの印を付けない', r.marks.length === 0, r.marks);
  r = AL.alerts(W, W + '\nカロナール錠200mg 2錠 頓用', [], OPT);
  t('ワルファリン＋アセトアミノフェン（同じ欄の先頭）', ids(r).join() === 'ix-warf-apap' && r.marks[0].src.kind === 'pmda', ids(r));
  r = AL.alerts('ユニシア配合錠HD 1錠 朝食後', 'ユニシア配合錠HD 1錠 朝食後\nカンデサルタン錠8mg 1錠 朝食後', [], OPT);
  t('配合剤（品名に成分名が無い）も同じ働きの組に入る', ids(r).join() === 'dup-raas', ids(r));
  r = AL.alerts('ベルソムラ錠15mg 1錠 寝る前', 'ベルソムラ錠15mg 1錠 寝る前\nボノサップパック400 1シート', [], OPT);
  t('元の添付文書が名指しするパック（クラリスロマイシンを含む）も見る', ids(r).join() === 'ix-suvo-clari', ids(r));
}

group('4. 新しく入る行・知らせだけ');
{
  let r = AL.alerts('ワーファリン錠1mg 1錠 朝食後', 'ワーファリン錠1mg 1錠 朝食後', ['ロキソニン錠60mg 3錠 毎食後'], OPT);
  t('直し案に入らなかった受診の結果の行も見る', ids(r).join() === 'ix-warf-nsaid' && r.newLines.length === 1);
  r = AL.alerts('', '（定期薬の記載なし）', [], OPT);
  t('「（定期薬の記載なし）」は薬にしない', r.newLines.length === 0 && r.marks.length === 0);
  const cur = 'ワーファリン錠1mg 1錠 朝食後', aft = cur + '\nロキソニン錠60mg 3錠 毎食後', inc = ['見本C錠 1錠'];
  const inc0 = inc.slice();
  AL.alerts(cur, aft, inc, OPT);
  t('入力を書き換えない', inc.join() === inc0.join());
  const code = fs.readFileSync(path.join(ROOT, 'hv-med-alert.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  t('通信・端末への保存・console を使わない', !/localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest|console\./.test(code));
  const RMH = fs.readFileSync(path.join(ROOT, 'resident-master.html'), 'utf8');
  /* 2026-12-13 から入居者マスタは窓の部品をボタンを押した時に読む（rm-lazy.js の FILES）。先に読む部品（deps）を読み終えてから窓の部品（main）を読む */
  const LZ = fs.readFileSync(path.join(ROOT, 'rm-lazy.js'), 'utf8');
  const hvLine = (/hvmed: \{ deps: \[([^\]]*)\], main: '([^']*)'/.exec(LZ) || []);
  t('入居者マスタは hv-med-alert.js を rm-hvmed.js の前に読む（rm-lazy.js の先に読む部品）', RMH.indexOf('src="rm-lazy.js') > 0 && /'hv-med-alert\.js\?v=/.test(hvLine[1] || '') && /^rm-hvmed\.js\?v=/.test(hvLine[2] || ''), hvLine[0]);
  t('公開の許可（.gitignore）', /^!\/hv-med-alert\.js$/m.test(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8')));
}

group('表の版と確かめた日・確かめた人（2026-12-09 本人指示）');
{
  const R = AL.REVIEW;
  t('表は版・確かめた日・確かめた人の欄を持ち、版は部品の版と同じ', R && R.version === AL.VERSION && 'checked' in R && 'by' in R && AL.REVIEW_DAYS === 180);
  t('確かめた日は空か YYYY-MM-DD', R.checked === '' || /^\d{4}-\d{2}-\d{2}$/.test(R.checked));
  /* 公開リポジトリ: 確かめた人は役割の名前だけ（実名を書かない） */
  t('確かめた人は空か決まった役割の名前（薬剤師・管理薬剤師）だけ（括弧書きの名前も通さない）', R.by === '' || ['薬剤師', '管理薬剤師'].indexOf(R.by) >= 0, R.by);
  t('確かめた日と確かめた人は両方そろうか両方空', (R.checked === '') === (R.by === ''));
  const all = AL.RULES.concat([AL.SAME]);
  const min = all.reduce((d, r) => (r.src.checked < d ? r.src.checked : d), R.checked || '9999-12-31');
  t('見直しの元の日は、確かめた日と各決まりの確かめた日のいちばん古い日（確かめがまだなら空）', AL.reviewBase() === (R.checked ? min : ''), AL.reviewBase());
  /* 一時に値を替えて確かめ、元に戻す */
  const keep = { checked: R.checked, by: R.by };
  R.checked = '2026-12-09'; R.by = '薬剤師';
  t('確かめた後は、各決まりの古い日が元の日になる（一部だけ確かめ直しても古い決まりを隠さない）', AL.reviewBase() === all.reduce((d, r) => (r.src.checked < d ? r.src.checked : d), '2026-12-09'));
  t('窓の1行に版・確かめた日・確かめた人を出し、数え始めの日が違う時はそれも書く', AL.reviewLine() === '注意の表：版 ' + AL.VERSION + '・確かめた日 2026-12-09・確かめた人 薬剤師'
    + (AL.reviewBase() !== '2026-12-09' ? '（見直しは決まりの古い確かめた日 ' + AL.reviewBase() + ' から数えます）' : ''), AL.reviewLine());
  R.by = '';
  t('確かめた人が空なら確かめがまだ', AL.reviewBase() === '' && /薬剤師の確かめはまだです$/.test(AL.reviewLine()));
  R.checked = keep.checked; R.by = keep.by;
  t('元の1行（srcLine）の形は変えない', /^元：施設の表・.+・確かめた日 \d{4}-\d{2}-\d{2}$/.test(AL.srcLine(AL.SAME.src)));
}

group('画面で確かめた記録（共通 DB 統合 0194・2026-12-12 本人指示）');
{
  const R = AL.REVIEW, keep = { checked: R.checked, by: R.by };
  const V = AL.VERSION;
  R.checked = ''; R.by = '';
  const db = { version: V, checked: '2026-12-12', by: '薬剤師' };
  t('★今の版の記録は確かめた日をそのまま元の日にする（決まりの古い日と比べない）', AL.reviewBase(db) === '2026-12-12', AL.reviewBase(db));
  t('★今の版の記録の1行は、確かめた日と役割だけで数え始めの注記を付けない', AL.reviewLine(db) === '注意の表：版 ' + V + '・確かめた日 2026-12-12・確かめた人 薬剤師', AL.reviewLine(db));
  t('管理薬剤師も受ける', AL.reviewBase({ version: V, checked: '2026-12-10', by: '管理薬剤師' }) === '2026-12-10');
  const old = { version: '2000-01-01', checked: '2026-12-01', by: '薬剤師' };
  t('★前の版の記録は効かず、確かめがまだ（札が出る）', AL.reviewBase(old) === '', AL.reviewBase(old));
  t('★前の版の記録だけの時は「表が新しくなりました」と出す', /表が新しくなりました。薬剤師の確かめはまだです$/.test(AL.reviewLine(old)), AL.reviewLine(old));
  for (const bad of [{ version: V, checked: '12/12', by: '薬剤師' }, { version: V, checked: '2026-12-12', by: '架空 太郎' }, { version: V, checked: '2026-12-12' }, 'x', 1, []]) {
    t('形の違う記録（' + JSON.stringify(bad) + '）は記録が無い時と同じ', AL.reviewBase(bad) === '' && AL.reviewLine(bad) === AL.reviewLine(null));
  }
  t('記録が無い（null）・渡さない時は、コードに書いた確かめのまま（まだなら空）', AL.reviewBase(null) === '' && AL.reviewBase() === '');
  R.checked = '2026-12-09'; R.by = '薬剤師';
  t('前の版の記録しか無く、コードに確かめがあればコードの確かめで数える（前の版の記録で消さない）', AL.reviewBase(old) === AL.reviewBase());
  t('今の版の記録があれば、コードの確かめより記録が先', AL.reviewBase(db) === '2026-12-12');
  t('reviewOf は from で道を返す', AL.reviewOf(db).from === 'db' && AL.reviewOf(null).from === 'code' && AL.reviewOf(old).stale === true);
  R.checked = keep.checked; R.by = keep.by;
  t('記録の欄を書き換えない（読むだけ）', JSON.stringify(db) === JSON.stringify({ version: V, checked: '2026-12-12', by: '薬剤師' }));
}

group('表の中身と版の組（2026-12-12・構造の検品）');
{
  /* 表（GROUPS・RULES・SAME）を変えたのに版（VERSION）を上げ忘れると、前の表への「表をすべて確かめた」が新しい表に効き続ける。
     表を変えたらこの試験が赤くなる。直す順番: hv-med-alert.js の VERSION を上げる → 下の PIN の版と指紋を直す（版だけ直して指紋を戻さない）。
     版を上げると、画面で確かめた記録は前の版の分になり、メニューに「確かめがまだ」の札が出る（薬剤師が表を確かめ直して押す） */
  const PIN = { version: '2026-12-07', hash: '4c0e7dfd3beec9f8' };
  const crypto = require('crypto');
  const h = crypto.createHash('sha256').update(JSON.stringify({ GROUPS: AL.GROUPS, RULES: AL.RULES, SAME: AL.SAME })).digest('hex').slice(0, 16);
  t('★表の中身の指紋と版が組のまま（表を変えたら VERSION を上げ、この試験の PIN を直す）', AL.VERSION === PIN.version && h === PIN.hash, { version: AL.VERSION, hash: h });
}

group('注意の表を全部見る（2026-12-09）');
{
  const rows = AL.tableRows();
  t('決まりを全部（同じ成分を含む）1行ずつ出す', rows.length === AL.RULES.length + 1);
  t('どの行も種類・中身・文・元の1行を持つ', rows.every((r) => r.kind && r.what && r.text && /^元：/.test(r.src)));
  t('重なりの行は組の薬の名前を並べる', rows.some((r) => r.kind === '重なり' && /ロキソプロフェン、/.test(r.what)));
  t('飲み合わせの行は2つの組を ＋ でつなぐ', rows.some((r) => r.kind === '飲み合わせ' && r.what === 'ワルファリン ＋ 痛み止め（NSAIDs）'));
}

say('\n合計: ' + pass + ' 通過 / ' + fail + ' 失敗');
process.exit(fail ? 1 : 0);
