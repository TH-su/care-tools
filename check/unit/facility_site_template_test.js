/* 施設ごとの公開リポジトリに写す「公開」の型（check/facility-site/pages.yml）が、care-tools の公開の手順と同じ判定・同じ中身で配ることを確かめる
   （2026-12-09 新設・代表者の決定 案1「施設ごとに別の公開リポジトリ・別の住所」）。
     A 型と試験が公開の許可に入っている。型は .github/workflows の外にある（care-tools では動かない）
     B 「本番の施設情報を置く」「配る中身をそろえる」の手順の中身が、.github/workflows/pages.yml と一字一句同じ（説明の行を除く）
     C 型は care-tools の main を取り出し、「構文と純関数の試験」が成功した版だけを配る。施設ごとに書き換える値（施設名・住所）を持たない
     D 手順書の手順3が型の置き場所を書いている
   実行: node check/unit/facility_site_template_test.js */
'use strict';
const fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..', '..');
const TPL = 'check/facility-site/pages.yml';
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

/* 名前の付いた手順の run: の中身（説明の行 # を除く） */
function runOf(yml, name) {
  const lines = yml.split('\n');
  const i = lines.findIndex((l) => l.trim() === '- name: ' + name);
  if (i < 0) return null;
  const j = lines.findIndex((l, k) => k > i && l.trim() === 'run: |');
  if (j < 0) return null;
  const ind = lines[j + 1].match(/^ */)[0].length, out = [];
  for (let k = j + 1; k < lines.length; k++) {
    const l = lines[k];
    if (l.trim() && l.match(/^ */)[0].length < ind) break;
    if (l.trim().startsWith('#')) continue;
    out.push(l.trimEnd());
  }
  return out.join('\n').trim();
}

const tpl = fs.readFileSync(path.join(ROOT, TPL), 'utf8');
const main = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'pages.yml'), 'utf8');

console.log('\n— A. 置き場所と公開の許可 —');
for (const f of [TPL, 'check/unit/facility_site_template_test.js']) {
  let ignored = true;
  try { execFileSync('git', ['check-ignore', '-q', '--no-index', f], { cwd: ROOT, stdio: 'ignore' }); } catch (e) { ignored = e.status !== 1; }
  t(f + ' は公開の許可に入っている', !ignored);
}
t('型は .github/workflows の外にある（care-tools では動かない）', !fs.existsSync(path.join(ROOT, '.github', 'workflows', 'facility-site.yml')) && !/^\.github\//.test(TPL));

console.log('\n— B. care-tools の公開の手順と同じ判定・同じ中身 —');
for (const n of ['本番の施設情報を置く（Secret FACILITY_PROFILE_JSON）', '配る中身をそろえる（git で管理しているファイル＋本番の施設情報）']) {
  const a = runOf(tpl, n), b = runOf(main, n);
  t('「' + n + '」が一字一句同じ', !!a && a === b, a === null ? '型に無い' : b === null ? 'pages.yml に無い' : '違う');
}
{
  /* この施設だけの送迎なし（2026-12-26 代表者の決定）。置く段の後・そろえる段の前にあり、足した後にもう一度判定を通す。型には入れない */
  const own = 'この施設の送迎なしを施設情報に足す（Secret に書いてあればそのまま）', r = runOf(main, own) || '';
  const at = (s) => main.indexOf('- name: ' + s);
  t('送迎なしを足す段は、置く段の後・そろえる段の前', at('本番の施設情報を置く') > 0 && at('本番の施設情報を置く') < at(own) && at(own) < at('配る中身をそろえる'));
  t('Secret に daycareTransport があればそのまま・足した後に判定を通す', /if has\("daycareTransport"\) then \. else/.test(r) && /facility-secret-check\.mjs --github facility-profile\.json$/.test(r));
  t('施設ごとの型には、この施設だけの送迎なしを入れない', !/daycareTransport/.test(tpl));
}
t('施設情報の判定は facility-secret-check.mjs --github', /node check\/facility-secret-check\.mjs --github facility-profile\.json/.test(tpl));

console.log('\n— C. 取ってくる版と施設ごとの値 —');
t('care-tools を取り出す（repository: TH-su/care-tools）', /repository: TH-su\/care-tools\b/.test(tpl));
t('取り出す版は試験の成功を確かめた sha', /ref: \$\{\{ steps\.head\.outputs\.sha \}\}/.test(tpl));
const enc = encodeURIComponent('構文と純関数の試験');
t('確かめる試験の名前は care-tools の試験の名前（構文と純関数の試験）と同じ', tpl.includes('check_name=' + enc) && /name: 構文と純関数の試験/.test(fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'unit-tests.yml'), 'utf8')));
t('試験が成功した版が無い時は配らない（go=0）・手動の実行は失敗にする', /-z "\$sha" \][\s\S]*?go=0[\s\S]*?workflow_dispatch[\s\S]*?exit 1/.test(tpl));
  /* 手順（- name:）ごとに分け、探す段の後のすべての段に go の止めがあることを1段ずつ確かめる */
  {
    const steps = tpl.split(/\n(?= {6}- name: )/).slice(1).map((b) => ({ name: (b.match(/- name: (.+)/) || [])[1], body: b }));
    const after = steps.slice(steps.findIndex((x) => /id: head/.test(x.body)) + 1);
    const ungated = after.filter((x) => !/\n {8}if: steps\.head\.outputs\.go == '1'/.test(x.body)).map((x) => x.name);
    t('探す段の後の段（取り出す・置く・そろえる・配る）はすべて go の時だけ', after.length >= 7 && ungated.length === 0, ungated);
  }
  t('施設情報の値（facilityName・電話）を型に書いていない', !/facilityName|"tel"|\d{2,4}-\d{2,4}-\d{3,4}/.test(tpl));

console.log('\n— D. 手順書 —');
const hand = fs.readFileSync(path.join(ROOT, 'docs', '施設の導入手順書.md'), 'utf8');
const sec = hand.slice(hand.indexOf('<!-- boot-step: deploy -->'), hand.indexOf('<!-- boot-step: blank -->'));
t('手順書の手順3が型の置き場所を書いている', sec.includes(TPL));
t('手順書の手順3は施設ごとの組織の住所（<組織>.github.io）と、ログインの戻り先（/** の形）・受け口の許可（ALLOWED_ORIGINS）を書いている', sec.includes('<組織>.github.io/care-tools/') && sec.includes('/care-tools/**') && sec.includes('ALLOWED_ORIGINS'));
t('型の説明は同じ持ち主の下の別リポジトリを使わないと書いている', /同じ持ち主（th-su）の下に別のリポジトリを作るだけでは住所が同じ/.test(tpl));

console.log(`\n${pass} 合格 / ${fail} 不合格`);
process.exit(fail ? 1 : 0);
