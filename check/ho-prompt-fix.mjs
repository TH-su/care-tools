/* check/ho-prompt-fix.mjs — 毎月1日の定期タスク（check/routine/monthly-ho-prompt.md）が、申送ビューアの「AI要約（1人ずつ）」で
 * 前の月に「違う所がある」と言われた文の多い種類の上位3つについて、今の指示文・直した指示文の案・直す前後で同じ架空の申し送りの要約がどう変わるかと、
 * 「役に立った」の割合の月ごとの表（直した月の前後の比べ）を並べた下書きを作る道具（2026-12-12 本人指示・形と記号は仮置き）。
 *
 *   node check/ho-prompt-fix.mjs --rows <回数のJSON> --month YYYY-MM [--fixed YYYY-MM,YYYY-MM]
 *        … 下書き（Markdown）を標準出力へ。前の月に違うと言われた文が0なら「0件」の1行だけ
 *   node check/ho-prompt-fix.mjs --check <下書き.md> --rows … --month … [--fixed …] [--out <できあがり.md>]
 *        … 書く所が埋まり、決まりに合い、書く所のほかが同じ回数から作り直した下書きと同じかを確かめる（合わなければ終了コード 1）。
 *          合えば、要約を本物の照合（ho-sum-calc.js の verify・その種類を厳しくした形）にかけた結果を入れたできあがりを --out へ書く
 *   node check/ho-prompt-fix.mjs --apply <下書き.md> --rows … --month … [--fixed …] [--today YYYY-MM-DD]
 *        … 確かめた上で、案の指示文を ho-sum-calc.js のその種類の指示（STRICT_RULE）へ入れ、申送ビューアの ho-sum-calc.js の ?v= を上げる
 *
 *   <回数のJSON>: [{"month":"YYYY-MM","verdict":"good"|"wrong","kind":"none"|"date"|"num"|"drug"|"person"|"other","n":回数}, …]
 *     （共通 DB の ho_sum_fb（統合 0196）を月・返事・種類ごとに足したもの）。形の違う行が1つでもあれば終了コード 2（「取得できず」・0件と書かない）。
 *   --fixed: 指示文を直した PR（ブランチ ho-prompt/）を取り込んだ月（日本時間）。割合の表で、いちばん新しい直した月の前の月々と後の月々を比べる。
 *
 * ★実際の申し送りの文は読まない・書かない。回数の記録（統合 0196）に文・入居者・押した人は無い。要約に使う申し送りは、この道具の中の架空の記録（FIXTURE）だけ。
 * 外へは通信しない。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CALC_FILE = path.join(ROOT, 'ho-sum-calc.js');
const PAGE_FILE = path.join(ROOT, 'moushiokuri-viewer.html');
const require = createRequire(import.meta.url);
const loadCalc = () => { delete require.cache[CALC_FILE]; return require(CALC_FILE); };

export const TODO = '〔ここに書く〕';
export const AUTO = '〔確かめで入る〕';
export const ZERO = '0件';
export const KINDS = ['date', 'num', 'drug', 'person', 'other'];
export const LABEL = { date: '日時', num: '数値', drug: '薬名', person: '人名', other: 'その他' };
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const REASON_LABEL = { shape: '答えの形', ref: '記録の番号', name: '氏名', date: '日付', time: '時刻', num: '数値', word: '記録に無い語', other: '言い回し' };

/* 架空の申し送り（種類ごとに、その種類の間違いが起きやすい記録）。氏名・記録はすべて架空 */
export const FIXTURE = {
  person: { name: '甲野 花子', kana: 'こうの はなこ' },
  others: [{ name: '乙川 次郎', kana: 'おとかわ じろう' }],
  staff: ['丙山 三郎'],
  rows: {
    date: [
      { date: '2026-11-03', time: '09:10', shift: 'day', body: '朝食後 37.8℃。昨日の夕方から咳あり。看護師へ報告。' },
      { date: '2026-11-04', time: '08:30', shift: 'day', body: '体温 36.9℃。咳は軽くなった。翌日に受診の予定。' },
      { date: '2026-11-05', time: '14:05', shift: 'day', body: '14:05 協力医療機関を受診。経過を見るよう指示あり。' }
    ],
    num: [
      { date: '2026-11-10', time: '12:40', shift: 'day', body: '昼食 主食5 副食7 摂取。水分 200ml。' },
      { date: '2026-11-11', time: '07:50', shift: 'day', body: '朝食 主食8割 副食全量。体重 41.2kg。' },
      { date: '2026-11-11', time: '21:00', shift: 'night', body: '排尿 3 回。夜間 2 回 起きる。' }
    ],
    drug: [
      { date: '2026-11-15', time: '10:00', shift: 'day', body: '往診にて ロキソプロフェン 中止。カロナール 200mg 頓用へ変更。' },
      { date: '2026-11-16', time: '20:30', shift: 'night', body: '腰の痛みの訴えあり カロナール 頓用を服用。' },
      { date: '2026-11-17', time: '09:00', shift: 'day', body: '湿布 貼り替え。皮膚の赤みなし。' }
    ],
    person: [
      { date: '2026-11-20', time: '15:00', shift: 'day', body: 'ご家族 来訪。居間で 乙川 次郎 と談笑。' },
      { date: '2026-11-21', time: '11:00', shift: 'day', body: '職員 丙山 と散歩。転倒なし。' },
      { date: '2026-11-21', time: '19:30', shift: 'night', body: '夕食 全量。乙川 の部屋の前で立ち止まる様子あり。' }
    ],
    other: [
      { date: '2026-11-25', time: '06:30', shift: 'night', body: '夜間 3 回 トイレ誘導。ふらつきなし。' },
      { date: '2026-11-25', time: '10:20', shift: 'day', body: '入浴 拒否あり。午後に声掛けし 清拭 実施。' },
      { date: '2026-11-26', time: '13:00', shift: 'day', body: '午後 レクリエーション 参加。笑顔あり。' }
    ]
  }
};

/* ── 回数 ─────────────────────────────────── */
export function rowsOk(rows) {
  return Array.isArray(rows) && rows.every((x) => x && typeof x === 'object' && !Array.isArray(x) &&
    typeof x.month === 'string' && MONTH.test(x.month) &&
    (x.verdict === 'good' ? x.kind === 'none' : x.verdict === 'wrong' && (x.kind === 'none' || KINDS.includes(x.kind))) &&
    /^\d+$/.test(String(x.n)) && Number(x.n) >= 1);
}
export function fixedOk(list) { return Array.isArray(list) && list.every((m) => MONTH.test(m)); }

/* 前の月に違うと言われた文の多い種類の上位 n つ（同じ数は KINDS の順）。[{kind, n}] */
export function topKinds(rows, month, n = 3) {
  const c = {};
  KINDS.forEach((k) => { c[k] = 0; });
  rows.forEach((x) => { if (x.month === month && x.verdict === 'wrong' && x.kind !== 'none') c[x.kind] += Number(x.n); });
  return KINDS.map((k) => ({ kind: k, n: c[k] })).filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind)).slice(0, n);
}

/* 月ごとの「役に立った」の割合（返事の回数＝kind none の行で数える）。month 以前の月だけ・古い順 */
export function rateTable(rows, month) {
  const by = {};
  rows.forEach((x) => {
    if (x.kind !== 'none' || x.month > month) return;
    by[x.month] = by[x.month] || { month: x.month, good: 0, wrong: 0 };
    by[x.month][x.verdict] += Number(x.n);
  });
  return Object.keys(by).sort().map((m) => {
    const o = by[m]; const all = o.good + o.wrong;
    return { month: m, good: o.good, wrong: o.wrong, rate: all ? o.good / all : null };
  });
}
const pct = (r) => (r == null ? '—' : (Math.round(r * 1000) / 10).toFixed(1) + '%');

/* 直した月の前後の比べ。いちばん新しい直した月 F の前の月々と後の月々を、回数を足して比べる（F の月は途中で変わるので入れない） */
export function compareFix(table, fixed, month) {
  const fs_ = (fixed || []).filter((m) => m <= month).sort();
  if (!fs_.length) return { fixed: null, text: 'まだ指示文を直した月がありません（直す前の割合として上の表を残します）。' };
  const F = fs_[fs_.length - 1];
  const sum = (list) => list.reduce((a, x) => ({ good: a.good + x.good, all: a.all + x.good + x.wrong }), { good: 0, all: 0 });
  const b = sum(table.filter((x) => x.month < F)), a = sum(table.filter((x) => x.month > F));
  const br = b.all ? b.good / b.all : null, ar = a.all ? a.good / a.all : null;
  let text = 'いちばん新しく指示文を直した月 ' + F + ' の前: ' + pct(br) + '（返事 ' + b.all + '回）・後: ' + pct(ar) + '（返事 ' + a.all + '回）';
  if (br == null || ar == null) text += '。' + (ar == null ? '直した後の月の返事がまだありません' : '直す前の月の返事がありません') + '（比べられません）。';
  else {
    const d = Math.round((ar - br) * 1000) / 10;
    text += '。差 ' + (d > 0 ? '+' : '') + d.toFixed(1) + 'ポイント' + (a.all < 20 || b.all < 20 ? '（返事が20回に満たない側があり、まだ目安です）' : '') + '。';
  }
  return { fixed: F, before: br, after: ar, text };
}

/* ── 指示文 ─────────────────────────────────── */
/* 今の指示文（ho-sum-calc.js の systemFor から、その種類だけを厳しくした時に足される1行を取る＝文を二重に持たない） */
export function ruleOf(C, kind) {
  const strict = {}; strict[kind] = true;
  const s = C.systemFor({ strict });
  const m = /\n7\. ([^\n]*)$/.exec(s);
  return m ? m[1] : null;
}
function systemWith(C, kind, rule) {
  const base = C.systemFor({});
  return base + '\n次の点は特に厳しく確かめるので守ること:\n7. ' + rule;
}

/* 架空の申し送りを、画面と同じ伏せ方で組む（buildRequest をそのまま使う）。{ refs, dict, lines } */
export function fixtureRequest(C, kind) {
  const P = FIXTURE.person;
  const rows = FIXTURE.rows[kind].map((r) => Object.assign({ kind: 'resident', name: P.name }, r));
  const req = C.buildRequest({ key: C.normName(P.name), name: P.name, kana: P.kana, alias: [], dup: 1 }, rows, FIXTURE.others, FIXTURE.staff, { strict: { [kind]: true } });
  if (!req.ok) throw new Error('架空の申し送りを組めない: ' + req.error);
  return { refs: req.refs, dict: req.dict, lines: req.body.messages[0].content.replace(/^次の記録を要約してください。\n\n/, '').split('\n\n').map((b) => b.replace(/\n/g, ' ')) };
}

const cell = (s) => String(s).replace(/\|/g, '｜').replace(/\n/g, ' ');

/* 下書き。回数の形が違う時は null（取得できず）。前の月に違うと言われた文が0なら「0件」だけ */
export function draftOf(rows, month, fixed, C = loadCalc()) {
  if (!rowsOk(rows) || !MONTH.test(String(month)) || !fixedOk(fixed || [])) return null;
  const top = topKinds(rows, month);
  if (!top.length) return { kinds: [], md: ZERO + '\n' };
  const table = rateTable(rows, month);
  const cmp = compareFix(table, fixed, month);
  const total = top.reduce((a, x) => a + x.n, 0);
  const L = [];
  L.push('# 申送ビューアの AI要約の指示文の直しの下書き（' + month + '）', '');
  L.push(month + ' に「違う所がある」と言われた文の多い種類の上位 ' + top.length + ' つ（合わせて ' + total + '文）について、今の指示文・直した指示文の案と、直す前後で同じ架空の申し送りの要約がどう変わるかを並べます。');
  L.push('実際の申し送りの文は使っていません（回数の記録に文は残っていません）。要約は架空の記録から、定期タスクの Claude が今の指示文と案の指示文でそれぞれ作ったもので、本番の AI の答えではありません。照合は画面と同じ確かめ（その種類を厳しくした形）にかけた結果です。', '');
  L.push('## 「役に立った」の割合（月ごと）', '');
  L.push('| 月 | 役に立った | 違う所がある | 役に立ったの割合 | 印 |', '|---|---|---|---|---|');
  table.forEach((x) => L.push('| ' + x.month + ' | ' + x.good + ' | ' + x.wrong + ' | ' + pct(x.rate) + ' | ' + ((fixed || []).includes(x.month) ? '指示文を直した月' : '') + ' |'));
  if (!table.length) L.push('| （返事なし） | 0 | 0 | — | |');
  L.push('', cmp.text, '');
  top.forEach((x) => {
    const fx = fixtureRequest(C, x.kind);
    L.push('## ' + LABEL[x.kind] + '（違うと言われた文 ' + x.n + '） <!-- kind:' + x.kind + ' -->', '');
    L.push('| | 中身 |', '|---|---|');
    L.push('| 今の指示文 | ' + cell(ruleOf(C, x.kind) || '（今の指示文が見つかりません）') + ' |');
    L.push('| 直した指示文の案 | ' + TODO + ' |');
    L.push('| 架空の申し送り | ' + cell(fx.lines.join(' ／ ')) + ' |');
    L.push('| 要約（今の指示文） | ' + TODO + ' |');
    L.push('| 要約（直した指示文） | ' + TODO + ' |');
    L.push('| 照合（今の指示文） | ' + AUTO + ' |');
    L.push('| 照合（直した指示文） | ' + AUTO + ' |', '');
  });
  L.push('取り込むかは代表者が決めます（人のいない時間に作った下書きのため）。取り込んだ月は、次の月からの表で「指示文を直した月」として前後を比べます。');
  return { kinds: top.map((x) => x.kind), md: L.join('\n') + '\n' };
}

/* ── 確かめ ─────────────────────────────────── */
const FILL = ['直した指示文の案', '要約（今の指示文）', '要約（直した指示文）'];
const CHECKED = ['照合（今の指示文）', '照合（直した指示文）'];
export function parseDraft(md) {
  const out = [];
  let cur = null;
  String(md).split('\n').forEach((line) => {
    const h = /^## .*<!-- kind:([a-z]+) -->\s*$/.exec(line);
    if (h) { cur = { kind: h[1] }; out.push(cur); return; }
    if (!cur) return;
    const m = /^\| ([^|]+?) \| (.*) \|\s*$/.exec(line);
    if (m && (FILL.includes(m[1]) || CHECKED.includes(m[1]))) cur[m[1]] = m[2].trim();
  });
  return out;
}
function skeleton(md) {
  return String(md).split('\n').map((l) => {
    const m = /^\| ([^|]+?) \| .* \|\s*$/.exec(l);
    return m && FILL.includes(m[1]) ? '| ' + m[1] + ' | ' + TODO + ' |' : m && CHECKED.includes(m[1]) ? '| ' + m[1] + ' | ' + AUTO + ' |' : l;
  }).join('\n').trim();
}
const BAD = /[<>&"|@'`\\]/;
/* 種類ごとに、直しても残す一文・入れてはいけない一文（試験 ho_sum_fb_test の「日時の決まりは、記録を書いた時刻へ寄せる書き方を求めない」と同じ。
   試験の段で初めて落ちて PR を作らずに止まらないよう、下書きの確かめ（--check）で先に知らせる） */
export const KEEP = {
  date: { must: ['記録を書いた時刻を出来事の時刻として書かない'], never: ['記録の「14:05」の形で書く'] }
};
/* 案の指示文が決まりに合うか。合わない理由の一覧 */
export function checkRule(text, cur, kind) {
  const why = [];
  const t = String(text || '').trim();
  if (!t || t === TODO) { why.push('書かれていない'); return why; }
  if (BAD.test(t)) why.push('使えない記号（<>&"|@\'`\\）がある');
  if (/https?:/i.test(t)) why.push('住所（http）がある');
  if (/\d{7,}/.test(t.replace(/[\s-]/g, ''))) why.push('7桁以上の数字がある');
  if (t.length > 200) why.push('200字を超える（' + t.length + '字）');
  if (!/。$/.test(t)) why.push('「。」で終わっていない');
  if (cur && t === cur) why.push('今の指示文と同じ');
  const k = KEEP[kind];
  if (k) {
    k.must.forEach((w) => { if (t.indexOf(w) < 0) why.push('「' + w + '」を残していない（照合の守りの決まり）'); });
    k.never.forEach((w) => { if (t.indexOf(w) >= 0) why.push('「' + w + '」を入れている（照合の守りの決まり）'); });
  }
  return why;
}
/* 要約の JSON を読む → items か null */
export function parseSummary(s) {
  let o = null;
  try { o = JSON.parse(String(s || '')); } catch (e) { return null; }
  if (!o || !Array.isArray(o.items) || !o.items.length || o.items.length > 6) return null;
  if (!o.items.every((it) => it && typeof it.text === 'string' && it.text.trim() && Array.isArray(it.refs))) return null;
  if (o.items.some((it) => BAD.test(it.text.replace(/["'\\]/g, '')) || /https?:/i.test(it.text))) return null;
  return o.items;
}
export function verdictOf(C, kind, items, fx) {
  const v = C.verify(items, fx.refs, fx.dict, { strict: { [kind]: true } });
  if (v.ok) return '通る（' + items.length + '文）';
  return '止まる（' + (v.at >= 0 ? (v.at + 1) + '文目・' : '') + (REASON_LABEL[v.reason] || 'その他') + (v.strict ? '・厳しい照合' : '') + '）';
}

/* 下書きの確かめ。合えば { ok, md: 照合を入れたできあがり, items } */
export function checkDraft(md, base, C = loadCalc()) {
  const errors = [];
  if (typeof base !== 'string') return { ok: false, errors: ['同じ回数から作り直した下書きが無い（--rows と --month を渡す）'] };
  if (base.trim() === ZERO || String(md).trim() === ZERO) {
    return String(md).trim() === base.trim() ? { ok: true, errors, zero: true, md: ZERO + '\n' } : { ok: false, errors: ['回数と「0件」が合わない'] };
  }
  if (skeleton(md) !== skeleton(base)) errors.push('書く所のほか（割合の表・今の指示文・架空の申し送り・見出し）が、同じ回数から作った下書きと違う');
  if (String(md).indexOf(TODO) >= 0) errors.push('書く所（' + TODO + '）が残っている');
  const items = parseDraft(md);
  if (!items.length || items.length > 3) errors.push('種類の数が1〜3でない（' + items.length + '）');
  const results = {};
  items.forEach((it) => {
    if (!KINDS.includes(it.kind)) { errors.push(it.kind + ': 知らない種類'); return; }
    checkRule(it['直した指示文の案'], ruleOf(C, it.kind), it.kind).forEach((w) => errors.push(LABEL[it.kind] + ': 案の指示文が' + w));
    const fx = fixtureRequest(C, it.kind);
    const a = parseSummary(it['要約（今の指示文）']), b = parseSummary(it['要約（直した指示文）']);
    if (!a) errors.push(LABEL[it.kind] + ': 要約（今の指示文）が {"items":[{"text":…,"refs":[…]}]} の形でない（1〜6文・使えない記号なし）');
    if (!b) errors.push(LABEL[it.kind] + ': 要約（直した指示文）が {"items":[{"text":…,"refs":[…]}]} の形でない（1〜6文・使えない記号なし）');
    if (a && b) results[it.kind] = [verdictOf(C, it.kind, a, fx), verdictOf(C, it.kind, b, fx)];
  });
  if (errors.length) return { ok: false, errors };
  let cur = null;
  const out = String(md).split('\n').map((l) => {
    const h = /<!-- kind:([a-z]+) -->/.exec(l);
    if (h) cur = h[1];
    if (cur && /^\| 照合（今の指示文） \|/.test(l)) return '| 照合（今の指示文） | ' + results[cur][0] + ' |';
    if (cur && /^\| 照合（直した指示文） \|/.test(l)) return '| 照合（直した指示文） | ' + results[cur][1] + ' |';
    return l;
  }).join('\n');
  return { ok: true, errors, items, md: out };
}

/* ── 入れる ─────────────────────────────────── */
/* ho-sum-calc.js の STRICT_RULE のその種類の文を置き換える。見つからない・2つ以上ある時は null */
export function applyRule(src, kind, oldText, newText) {
  const lit = (t) => "'" + t + "'";
  const needle = '    ' + kind + ': ' + lit(oldText);
  const at = src.indexOf(needle);
  if (at < 0 || src.indexOf(needle, at + 1) >= 0) return null;
  return src.slice(0, at) + '    ' + kind + ': ' + lit(newText) + src.slice(at + needle.length);
}
/* 申送ビューアの ho-sum-calc.js と ho-sum.js の ?v= を今日へ上げる（同じ日なら .2・.3 …）。
   2つは同じ版で読む決まり（ho_sum_fb_page_test）なので、そろえて上げる。2つの版が違う・見つからない時は null */
export function bumpVersion(html, today) {
  const re = /(ho-sum(?:-calc)?\.js)\?v=([0-9-]+(?:\.\d+)?)/g;
  const ms = [...html.matchAll(re)];
  const vs = ms.map((m) => m[2]);
  if (!ms.some((m) => m[1] === 'ho-sum-calc.js') || new Set(vs).size !== 1) return null;
  const cur = vs[0];
  let next = today;
  if (cur.slice(0, 10) === today) { const n = /\.(\d+)$/.exec(cur); next = today + '.' + (n ? Number(n[1]) + 1 : 2); }
  return { html: html.replace(re, (all, f) => f + '?v=' + next), from: cur, to: next };
}
const jstToday = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

function main(argv) {
  const arg = (n) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : undefined; };
  const month = arg('month');
  let rows = null;
  try { rows = JSON.parse(fs.readFileSync(arg('rows'), 'utf8')); } catch (e) { rows = null; }
  const fixed = arg('fixed') ? arg('fixed').split(',').map((s) => s.trim()).filter(Boolean) : [];
  const C = loadCalc();
  const d = rows ? draftOf(rows, month, fixed, C) : null;
  if (!d) { console.error('回数を読めない・形が違う（取得できず）'); return 2; }
  const draftPath = arg('check') || arg('apply');
  if (!draftPath) { process.stdout.write(d.md); return 0; }
  const md = fs.readFileSync(draftPath, 'utf8');
  const r = checkDraft(md, d.md, C);
  if (!r.ok) { r.errors.forEach((e) => console.error('NG: ' + e)); return 1; }
  if (arg('check')) {
    if (arg('out')) fs.writeFileSync(arg('out'), r.md);
    console.log('OK' + (r.zero ? '（0件）' : '（' + r.items.length + ' つ）'));
    return 0;
  }
  if (r.zero) { console.log('0件のため入れるものはありません'); return 0; }
  let src = fs.readFileSync(CALC_FILE, 'utf8');
  for (const it of r.items) {
    const next = applyRule(src, it.kind, ruleOf(C, it.kind), it['直した指示文の案']);
    if (next == null) { console.error('NG: ' + LABEL[it.kind] + ' の今の指示文を ho-sum-calc.js で1か所に決められない'); return 1; }
    src = next;
  }
  const b = bumpVersion(fs.readFileSync(PAGE_FILE, 'utf8'), arg('today') || jstToday());
  if (!b) { console.error('NG: 申送ビューアの ho-sum-calc.js と ho-sum.js の版を1つに決められない'); return 1; }
  fs.writeFileSync(CALC_FILE, src);
  fs.writeFileSync(PAGE_FILE, b.html);
  console.log('入れた: ' + r.items.map((it) => LABEL[it.kind]).join('・') + '／版 ' + b.from + ' → ' + b.to);
  return 0;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
