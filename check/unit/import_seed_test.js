/* 戻しの試験（check/import_e2e.mjs）で、今ある全部の表へ架空の行を作る部品（check/import-seed.mjs）の純関数の試験
   （2026-12-24 新設・本人指示「戻しの試験を広げる」）。データベースは使わない（通しは手元で node check/import_e2e.mjs）。
     A 正規表現の決まりに合う文字を作れる・読めない書き方は作らずに null
     B 決まりの文から、語・数・形を取り出せる（「この形でない」は候補にしない）
     C 列ごとの候補（決まりの語が先・知らない型は null・種が同じなら同じ値・種は表ごと）
     D 親の表を先に並べる（自分を指す表・輪になった表でも止まらない）
     E 部品に表の名前を書かない・戻しの試験がこの部品を使っている
   実行: node check/unit/import_seed_test.js */
'use strict';
const fs = require('fs'), path = require('path');
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

(async () => {
  const S = await import(pathToFileURL(path.join(ROOT, 'check', 'import-seed.mjs')).href);

  console.log('\n— A. 正規表現に合う文字を作る —');
  const RES = ['^[A-Za-z0-9_.:-]{1,80}$', '^[0-9]{4}-(0[1-9]|1[0-2])$', '^\\d{4}-\\d{2}-\\d{2}(\\.\\d{1,3})?$', '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$', '^([01][0-9]|2[0-3]):[0-5][0-9]$',
    '^(x:)?[A-Za-z]{2,32}$', '^(box|typed|(row|grp)-(day|dose|none))$', '^A\\|[0-9A-Za-z_-]{1,40}\\|\\d{4}$', '^https://example\\.com/[A-Za-z0-9_-]{20,200}/exec$', '^v-[0-9a-z]{1,7}$', '^sys_', '^a[bc]*d?.$', '^[0-9a-f]{64}$', '^(?:ab){2,}$'];
  const rnd = S.makeRnd(1), ng = [];
  for (const r of RES) for (let i = 0; i < 200; i++) { const s = S.sampleRe(r, rnd); if (s === null || !new RegExp(r).test(s)) { ng.push([r, s]); break; } }
  t(RES.length + ' 通りの形で 200 回ずつ作った文字が、全部その形に合う', ng.length === 0, ng);
  t('読めない書き方（先読み・文字の種類の名前・後ろの参照・閉じていないかっこ）は null', ['^(?=a)b$', '^[[:alpha:]]+$', '^(a)\\1$', '^(ab', '^[ab', '*a'].every((r) => S.sampleRe(r, rnd) === null), ['^(?=a)b$', '^[[:alpha:]]+$', '^(a)\\1$', '^(ab', '^[ab', '*a'].map((r) => S.sampleRe(r, rnd)));
  t('LIKE の形（% は何でも・\\_ はそのままの _）', /^m_k\d+$/.test(S.sampleLike('m\\_%', rnd)) && S.sampleLike('a_c', rnd) === 'akc');

  console.log('\n— B. 決まりの文から候補を取り出す —');
  const D = "((kind = ANY (ARRAY['in'::text, 'out''s'::text])) AND (n >= 2) AND (n <= 40.5) AND (code ~ '^[a-z]{3}$'::text) AND (note !~ '[<>]'::text) AND (id ~~ 'm\\_%'::text) AND (d2_by > 0))";
  t('語（引用符の重ね書きも戻す）', S.litStrings(D).includes('in') && S.litStrings(D).includes("out's"), S.litStrings(D));
  t('数（語の中の数・列の名前の中の数は数えない）', JSON.stringify(S.litNumbers(D)) === '[2,40.5,0]', S.litNumbers(D));
  t('形は「この形である」だけ（「この形でない」は除く・LIKE は別の形）', JSON.stringify(S.litPatterns(D)) === JSON.stringify([{ re: '^[a-z]{3}$' }, { like: 'm\\_%' }]), S.litPatterns(D));

  console.log('\n— C. 列ごとの候補 —');
  const pool = (type, defs, seed) => S.basePool({ name: 'x', type }, defs || [], S.makeRnd(seed || 7));
  t('決まりの語があれば先に置く', pool('text', ["(kind = ANY (ARRAY['in'::text, 'out'::text]))"]).slice(0, 2).join() === 'in,out');
  t('決まりが無い文字の列は、崩れやすい文（先頭の =・引用符・改行・絵文字）が先', /^=.*"[^]*\n[^]*😀/.test(pool('text')[0]), pool('text')[0]);
  t('数の列は、決まりの数とその前後を含む・型の範囲を超えない', [59, 60, 61].every((n) => pool('integer', ['(n >= 60)']).includes(n)) && !pool('smallint', ['(n <= 40000)']).includes(40000));
  t('日時は百万分の1秒まで入れる', /\.\d{6}/.test(pool('timestamp with time zone')[0]));
  t('長さの決まった配列（JSON）を作れる', pool('jsonb', ['(jsonb_array_length(r) = 6)']).some((v) => Array.isArray(v) && v.length === 6));
  t('今使っている型は全部作れる', ['text', 'character varying(20)', 'uuid', 'boolean', 'smallint', 'integer', 'bigint', 'numeric(4,1)', 'date', 'timestamp with time zone', 'time without time zone', 'jsonb', 'json', 'text[]', 'integer[]', 'bytea'].every((x) => (pool(x) || []).length > 0));
  t('知らない型は null（黙って飛ばさず、試験で名前が出る）', pool('tsvector') === null && pool('point') === null);
  t('候補に重なりが無い', ['text', 'integer', 'jsonb'].every((x) => { const p = pool(x, ["(k = 'a'::text)"]).map((v) => JSON.stringify(v)); return new Set(p).size === p.length; }));
  t('種が同じなら同じ値（回すたびに変わらない）', JSON.stringify(pool('uuid', [], 5)) === JSON.stringify(pool('uuid', [], 5)) && JSON.stringify(pool('uuid', [], 5)) !== JSON.stringify(pool('uuid', [], 6)));

  t('乱数の種は表の名前ごと（ある表に列を足しても、ほかの表の行は変わらない）', S.seedOf('a_table', 7) === S.seedOf('a_table', 7) && new Set(['a_table', 'b_table', 'ab_table'].flatMap((n) => [7, 8].map((x) => S.seedOf(n, x)))).size === 6
    && /t\.rnd = makeRnd\(seedOf\(t\.name, /.test(fs.readFileSync(path.join(ROOT, 'check/import-seed.mjs'), 'utf8')));

  console.log('\n— D. 親の表を先にする —');
  const T = (name, ...refs) => ({ name, fks: refs.map((r) => ({ ref: 'public.' + r })) });
  t('親・祖父の順', S.parentsFirst([T('c', 'b'), T('b', 'a'), T('a')]).map((x) => x.name).join() === 'a,b,c');
  t('自分を指す表・輪になった表・別の箱を指す表でも止まらず、全部1回ずつ並ぶ', S.parentsFirst([T('a', 'a', 'b'), T('b', 'a'), { name: 'c', fks: [{ ref: 'private.k' }] }]).map((x) => x.name).sort().join() === 'a,b,c');

  console.log('\n— E. 部品の作り —');
  const src = fs.readFileSync(path.join(ROOT, 'check/import-seed.mjs'), 'utf8'), e2e = fs.readFileSync(path.join(ROOT, 'check/import_e2e.mjs'), 'utf8');
  t('部品に表の名前を書いていない（表が増えても直さずに追いつくため）', !/(?:into|from|table|update)\s+public\.[a-z]/.test(src) && !/public\.[a-z]+_[a-z]+/.test(src), (src.match(/public\.[a-z_]+/g) || []));
  t('戻しの試験が、書き出しに入る全部の表をこの部品へ渡している', /only: tenTables/.test(e2e) && /private\.export_scope\(t\.table_name::text\) = 'tenant'/.test(e2e));
  t('戻しの試験は、作れない列・入らない表・空のままの列・理由の無い表と箱と列・手元に無い本番の列・元と違う答えがあれば落ちる',
    ['seeded.failed.length === 0', 'seeded.noValue.length === 0', 'seeded.blank.length === 0', 'seeded.dropped.length === 0', 'unknown.length === 0', 'oddBox.length === 0', 'oddPlat.length === 0', 'hiddenCols.every(outCol)', 'odd.length === 0', 'ansBad.length === 0'].every((x) => e2e.includes(x)));
  t('元の DB と戻した DB を直接比べている', /marks\('postgres', A\), hB = marks\('restore', B\)/.test(e2e));
  const gi = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split('\n');
  t('公開の許可の行がある', gi.includes('!/check/import-seed.mjs'));

  console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
