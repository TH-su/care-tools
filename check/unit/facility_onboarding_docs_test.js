/* 施設の導入手順書・チェック表と、架空の2施設目の通しの試験の手順が一致していることを確かめる（2026-12-09 新設・本人指示）。
   正は通しの試験の段の一覧（check/facility-boot-steps.mjs の BOOT_STEPS）。手順書・チェック表はそれに合わせる。
     A 手順書・チェック表・この試験が公開の許可に入っている
     B 手順書の印（boot-step）・チェック表の印（boot-check）が、段の一覧と同じ id・同じ順（両方向・重複なし）
     C 各手順の「試験:」の行とチェック表の「試験」の列が、段の一覧の段（組み立て／A／B／C／試験の外）と同じ
     D 段は 組み立て → A → B → C → 試験の外 の順に進む（戻らない）。試験の段は通しの試験に実在する
     E 各手順に書くべきコマンド・画面が、その手順の節に書いてあり、ファイルが実在する。画面の確かめの画面は全画面の表にある
     F 導入の後の端末に入れる控えは段の一覧から取る（一覧に無い控えを試験が入れていない・通しの試験は seededStorage だけで入れる）
     G 手順書が見本の施設の名前を書いていない
     H 各手順の時間の目安（段の一覧の time）が、手順書の「目安:」の行とチェック表の「目安」の列に同じ文で書いてある（2026-12-13）
   Chrome は使わない。実行: node check/unit/facility_onboarding_docs_test.js */
'use strict';
const fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', '..');
const HAND = 'docs/施設の導入手順書.md', LIST = 'docs/施設の導入チェック表.md';
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

/* 手順書を印ごとの節に分ける（印から次の印の前まで） */
function sections(md) {
  const re = /<!-- boot-step: ([a-z]+) -->/g, marks = [];
  let m; while ((m = re.exec(md))) marks.push({ id: m[1], at: m.index });
  return marks.map((x, i) => ({ id: x.id, body: md.slice(x.at, i + 1 < marks.length ? marks[i + 1].at : md.length) }));
}
/* チェック表の行（印のある表の行） */
function rows(md) {
  return md.split('\n').filter((l) => /<!-- boot-check: [a-z]+ -->/.test(l)).map((l) => {
    const id = l.match(/<!-- boot-check: ([a-z]+) -->/)[1];
    const cells = l.split('|').map((c) => c.trim());
    return { id, test: cells[cells.length - 2], time: cells[cells.length - 3] };
  });
}
const STAGE_HAND = { pre: '組み立ての確かめ', A: '段 (A)', B: '段 (B)', C: '段 (C)' };
const STAGE_LIST = { pre: '組み立ての確かめ', A: '(A)', B: '(B)', C: '(C)' };
const RANK = { pre: 0, A: 1, B: 2, C: 3 };
const rank = (s) => (s === null ? 4 : RANK[s]);

/* 印と段の一覧を比べる（壊した写しでも落ちることを E2 で確かめるため関数にする） */
function compare(steps, hand, list) {
  const errs = [];
  const want = steps.map((s) => s.id);
  const got = sections(hand).map((s) => s.id), gotL = rows(list).map((r) => r.id);
  if (JSON.stringify(got) !== JSON.stringify(want)) errs.push('手順書の印 ' + got.join(',') + ' ≠ 段の一覧 ' + want.join(','));
  if (JSON.stringify(gotL) !== JSON.stringify(want)) errs.push('チェック表の印 ' + gotL.join(',') + ' ≠ 段の一覧 ' + want.join(','));
  return errs;
}

(async () => {
  const boot = await import(pathToFileURL(path.join(ROOT, 'check', 'facility_boot_e2e.mjs')).href);
  const swap = await import(pathToFileURL(path.join(ROOT, 'check', 'facility-swap.mjs')).href);
  const F = await import(pathToFileURL(path.join(ROOT, 'check', 'fixtures', 'flow.mjs')).href);
  const STEPS = boot.BOOT_STEPS;
  const hand = fs.readFileSync(path.join(ROOT, HAND), 'utf8');
  const list = fs.readFileSync(path.join(ROOT, LIST), 'utf8');
  const e2eSrc = fs.readFileSync(path.join(ROOT, 'check', 'facility_boot_e2e.mjs'), 'utf8');

  console.log('\n— A. 公開の許可 —');
  for (const f of [HAND, LIST, 'check/unit/facility_onboarding_docs_test.js', 'check/facility-boot-steps.mjs']) {
    let ignored = true;
    try { execFileSync('git', ['check-ignore', '-q', '--no-index', f], { cwd: ROOT, stdio: 'ignore' }); } catch (e) { ignored = e.status !== 1; }
    t(f + ' は公開の許可に入っている', !ignored);
  }
  /* docs の中は1ファイルずつの許可（docs を丸ごと公開に入れない） */
  let otherIgnored = false;
  try { execFileSync('git', ['check-ignore', '-q', '--no-index', 'docs/許可していない文書.md'], { cwd: ROOT, stdio: 'ignore' }); otherIgnored = true; } catch (e) { otherIgnored = false; }
  t('docs の中の許可していないファイルは公開に入らない', otherIgnored);

  console.log('\n— B. 印が段の一覧と同じ id・同じ順 —');
  t('段の一覧は空でなく id に重複が無い', STEPS.length >= 5 && new Set(STEPS.map((s) => s.id)).size === STEPS.length);
  const errs = compare(STEPS, hand, list);
  t('手順書・チェック表の印が段の一覧と同じ id・同じ順', errs.length === 0, errs);

  console.log('\n— C. 段の書き方がそろっている —');
  const secs = sections(hand), rs = rows(list);
  for (const s of STEPS) {
    const sec = secs.find((x) => x.id === s.id), row = rs.find((x) => x.id === s.id);
    if (!sec || !row) { t(s.id + ' の節と行がある', false); continue; }
    const line = (sec.body.match(/^試験: .*$/m) || [''])[0];
    const wantH = s.stage === null ? '試験: 試験の外' : '試験: ' + STAGE_HAND[s.stage];
    t(s.id + ' 手順書の「試験:」の行が段 ' + s.stage + ' と同じ', line.startsWith(wantH), line);
    const wantL = s.stage === null ? '試験の外' : STAGE_LIST[s.stage];
    t(s.id + ' チェック表の「試験」の列が段 ' + s.stage + ' と同じ', row.test.startsWith(wantL), row.test);
    t(s.id + ' 手順書の見出しとチェック表の行が同じ題', sec.body.includes(s.title) && list.includes(s.title + ' <!-- boot-check: ' + s.id), s.title);
  }

  console.log('\n— D. 段の順と実在 —');
  const ranks = STEPS.map((s) => rank(s.stage));
  t('段は 組み立て → A → B → C → 試験の外 の順（戻らない）', ranks.every((r, i) => r !== undefined && (i === 0 || r >= ranks[i - 1])), STEPS.map((s) => s.stage));
  for (const st of ['A', 'B', 'C']) {
    if (!STEPS.some((s) => s.stage === st)) continue;
    t('段 (' + st + ') は通しの試験に実在する', e2eSrc.includes("want('" + st + "')"));
  }
  t('組み立ての確かめ（check/unit/facility_boot_test.js）が実在する', fs.existsSync(path.join(ROOT, 'check', 'unit', 'facility_boot_test.js')));

  console.log('\n— E. コマンドと画面 —');
  const pages = new Set([...swap.PAGES, ...swap.EXTRA_PAGES].map((p) => p.file));
  for (const s of STEPS) {
    const sec = (secs.find((x) => x.id === s.id) || { body: '' }).body;
    for (const c of s.cmds) {
      t(s.id + ' の節にコマンド「' + c + '」がある', sec.includes(c));
      const script = (c.match(/^node (\S+)/) || [])[1];
      t(s.id + ' のコマンドの道具 ' + script + ' が実在する', !!script && fs.existsSync(path.join(ROOT, script)));
    }
    for (const f of s.files) {
      t(s.id + ' の節に ' + f + ' がある', sec.includes(f));
      t(s.id + ' の ' + f + ' が実在する', fs.existsSync(path.join(ROOT, f)));
    }
    if (s.stage === 'C') for (const f of s.files.filter((x) => x.endsWith('.html'))) t('画面の確かめの ' + f + ' は全画面の表にある', pages.has(f));
  }
  /* 段 (C) の手順に書いた画面は、通しの試験の (C) が実際に開く画面と同じ（手順書だけに足した画面・試験だけが開く画面が無い） */
  {
    const cSrc = e2eSrc.slice(e2eSrc.indexOf("if (want('C'))"));
    const opened = [...new Set([...cSrc.matchAll(/page\.goto\(srv\.url \+ '\/([a-z-]+\.html)'/g)].map((m) => m[1]))];
    const written = STEPS.filter((s) => s.stage === 'C').flatMap((s) => s.files.filter((x) => x.endsWith('.html')));
    t('段 (C) の手順の画面と通しの試験の (C) が開く画面が同じ', opened.length > 0 && JSON.stringify([...new Set(written)].sort()) === JSON.stringify(opened.sort()), { opened, written });
  }

  console.log('\n— F. 導入の後の端末に入れる控えは段の一覧から取る —');
  let seeded = null, seedErr = '';
  try { seeded = boot.seededStorage(); } catch (e) { seedErr = String(e.message || e); }
  t('段の一覧の控えと端末に入れる控えがちょうど同じ', !!seeded, seedErr);
  t('控えを入れる手順は段 (B)・(C) だけ', STEPS.every((s) => !s.keys.length || s.stage === 'B' || s.stage === 'C'));
  t('通しの試験は控えを seededStorage だけで入れる（F.storage を直に入れない）', /\}, seededStorage\(\)\);/.test(e2eSrc) && !/F\.storage\(/.test(e2eSrc.replace(/export function seededStorage\(\)[\s\S]*?\n\}/, '')));
  /* 端末の用途の控えは手順書にそのまま書く（人が確かめる名前） */
  t('端末の用途の控え su_device_role は手順書の端末の用途の節にある', ((secs.find((x) => x.id === 'device') || {}).body || '').includes('su_device_role') && F.storage('office').su_device_role === 'office');
  /* 壊れた一覧を渡すと止まる（一覧に無い控え） */
  const saved = STEPS.find((s) => s.keys.length); const k = saved.keys.pop();
  let threw = false; try { boot.seededStorage(); } catch (e) { threw = true; }
  saved.keys.push(k);
  t('一覧から控えを1つ外すと seededStorage が止まる', threw);

  console.log('\n— E2. 壊した写しで落ちる —');
  const dropped = hand.replace('<!-- boot-step: roster -->', '');
  t('手順を1つ抜いた手順書は合わない', compare(STEPS, dropped, list).length > 0);
  const swapped = list.replace('<!-- boot-check: login -->', '<!-- boot-check: TMP -->').replace('<!-- boot-check: device -->', '<!-- boot-check: login -->').replace('<!-- boot-check: TMP -->', '<!-- boot-check: device -->');
  t('行の順を入れ替えたチェック表は合わない', compare(STEPS, hand, swapped).length > 0);

  console.log('\n— H. 時間の目安 —');
  for (const s of STEPS) {
    const sec = (secs.find((x) => x.id === s.id) || { body: '' }).body, row = rs.find((x) => x.id === s.id) || {};
    t(s.id + ' 段の一覧に時間の目安がある', typeof s.time === 'string' && s.time.length >= 3, s.time);
    t(s.id + ' 手順書の「目安:」の行が段の一覧と同じ', ((sec.match(/^目安: .*$/m) || [''])[0]) === '目安: ' + s.time, (sec.match(/^目安: .*$/m) || [''])[0]);
    t(s.id + ' チェック表の「目安」の列が段の一覧と同じ', row.time === s.time, row.time);
  }

  console.log('\n— G. 見本の施設の名前を書かない —');
  const sample = JSON.parse(fs.readFileSync(path.join(ROOT, 'facility-profile.sample.json'), 'utf8'));
  const names = [sample.corpName, sample.facilityName, ...(sample.offices || []).flatMap((o) => [o.name, o.formalName, o.tel, o.address])].filter((x) => typeof x === 'string' && x.length >= 3);
  const hit = names.filter((n) => hand.includes(n) || list.includes(n));
  t('手順書・チェック表に見本の施設の名前・電話・住所が無い', hit.length === 0, hit.length + '件');

  console.log(`\n${pass} 合格 / ${fail} 不合格`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('✗ 例外: ' + (e && e.stack || e)); process.exit(1); });
