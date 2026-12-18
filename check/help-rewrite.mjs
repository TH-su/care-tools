/* check/help-rewrite.mjs — 毎月1日の定期タスク（check/routine/monthly-help-stuck.md）が、使い方の「最初の30分で覚える5つ」で
 * 「ここで分からなかった」が多かった手順の上位3つについて、今の文・短く言い換えた文・画面の絵の差し替え案を並べた書き直しの下書きを作る道具
 * （2026-12-12 本人指示・形と記号は仮置き）。
 *
 *   node check/help-rewrite.mjs --rows <回数のJSON> --month YYYY-MM          … 下書き（Markdown）を標準出力へ。押された数が0なら「0件」の1行だけ
 *   node check/help-rewrite.mjs --check <下書き.md> --rows <回数のJSON> --month YYYY-MM  … 書く所が埋まっていて、言い換えが決まりに合い、
 *        書く所のほか（手順・今の文・絵の行）が同じ回数から作り直した下書きと同じかを確かめる（合わなければ終了コード 1）
 *   node check/help-rewrite.mjs --apply <下書き.md> --rows <回数のJSON> --month YYYY-MM  … 確かめた上で、言い換えた文を help.html のその手順の説明の段へ入れる
 *
 *   node check/help-rewrite.mjs --line "<1行>" [--log] [--check <md> | --apply <md>]   … 通してもらう日の1行（2026-12-15 本人指示）から、
 *        押された手順の回数を読み戻して同じ下書きを作る（--rows・--month の代わり・年月は1行の頭）。--log を付けると、その1行を help.html の
 *        運用の節の一覧（id="ops-log"）の末に足す（同じ1行が既にある時は足さない）。1行の形が違う時は終了コード 2（1行の作り方は help-start.js の dayLines・読み方は parseDayLine）。
 *   node check/help-rewrite.mjs --compare   … 運用の節の一覧の1行から、役割ごとの1人目・2人目…の比べる表（id="ops-cmp"）を作り直す（2026-12-19 本人指示）。
 *        --line … --log で1行を足した時も同じ表を作り直す。1行に2人分以上が入った行は比べない。
 *   <回数のJSON>: [{"kind":"hit","topic":"s30q-<役割>-<番号>-<端末>","n":回数}, …]（共通 DB の help_counts を印ごとに足したもの）。
 *     配列でない・読めない・その形でない行が1つでもある時は終了コード 2（「取得できず」。0件とは書かない＝読めなかった月・形の違う答えを0件と記録しない）。
 *     「0件」は空の配列の時だけ。
 *   上位3つの選び方・並び・知らない印を捨てるのは help-start.js の stuckTable・stuckTop（二重に持たない）。
 *   今の文・絵は本物の help.html の id="first-<役割>" の箱の n 番目の手順から取る（文を二重に持たない）。
 *
 * 言い換えた文の書き方: 画面のボタン・タブの名前は［名前］と書く（help.html では <span class="key">名前</span> になる）。
 *   決まり: 今の文より短い（［］を除いた字数）・［］の名前は今の文にある名前だけ（無いボタンを作らない）・<>&"| と http・連続する数字7桁以上を入れない。
 * 回数・役割・番号・端末の種類のほかは何も読まない・書かない（氏名・端末の印・時刻は回数の記録に無い）。外へは通信しない。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/* help-start.js は画面の部品（window.HelpStart）なので、document の無い箱で読んで純関数だけを使う */
const HS = (() => { const box = {}; vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'help-start.js'), 'utf8'), box); return box.HelpStart; })();

export const TODO = '〔ここに書く〕';
export const ZERO = '0件';
const ROLE_LABEL = { care: '介護職', nurse: '看護職', office: '事務所', admin: '管理者' };
const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
const decode = (s) => String(s).replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENT[m]);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* 手順の説明の段（html）→ ［名前］つきの平文と、名前の一覧 */
export function bodyToPlain(html) {
  const keys = [];
  const plain = decode(String(html)
    .replace(/<span class="key">([^<]*)<\/span>/g, (m, k) => { keys.push(decode(k)); return '［' + decode(k) + '］'; })
    .replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
  return { plain, keys };
}
const lenOf = (plain) => plain.replace(/[［］]/g, '').length;

/* 本物の help.html から、役割ごと5つの手順（見出し・説明の段・絵）を取る。{ 'care-1': { r, s, title, body, plain, keys, img, alt } } */
export function stepsOf(html) {
  const out = {};
  for (const r of HS.ROLES) {
    const a = html.indexOf('id="first-' + r + '"');
    if (a < 0) continue;
    const b = html.indexOf('</ol>', a);
    const box = html.slice(a, b < 0 ? undefined : b);
    const lis = box.split('<li>').slice(1);
    lis.forEach((li) => {
      const h = /<p class="fs-h" tabindex="-1"><span class="fs-n">([1-5])<\/span>([^<]*)<\/p>\s*<p>([\s\S]*?)<\/p>/.exec(li);
      if (!h) return;
      const img = /<img src="(help-img\/[a-z0-9-]+\.webp)"[^>]*alt="([^"]*)"/.exec(li);
      const s = Number(h[1]);
      const { plain, keys } = bodyToPlain(h[3]);
      out[r + '-' + s] = { r, s, title: decode(h[2]).trim(), body: h[3], plain, keys, img: img ? img[1] : '', alt: img ? decode(img[2]) : '' };
    });
  }
  return out;
}

/* 回数の行の形を確かめる（SQL は印 s30q- の hit だけを返すので、ほかの形が混じるのは答えの形が違う時＝取得できず） */
export function rowsOk(rows) {
  return Array.isArray(rows) && rows.every((x) => x && typeof x === 'object' && !Array.isArray(x) && x.kind === 'hit' &&
    HS.parseStuck(x.topic) && /^\d+$/.test(String(x.n)) && Number(x.n) >= 1);
}

/* 下書き。回数の形が違う時は null（取得できず）。空の配列（押された数が0）なら「0件」だけ */
export function draftOf(rows, month, steps, day) {
  if (!rowsOk(rows)) return null;
  const table = HS.stuckTable(rows);
  const total = table.reduce((a, x) => a + x.n, 0);
  if (!total) return { total: 0, keys: [], md: ZERO + '\n' };
  const titles = {};
  Object.keys(steps).forEach((k) => { titles[k] = steps[k].title; });
  const top = HS.stuckTop(rows, 3, titles);
  const L = [];
  L.push('# 使い方「最初の30分で覚える5つ」の書き直しの下書き（' + month + '）', '');
  L.push('「ここで分からなかった」が押された数 ' + total + '回（手順 ' + table.length + ' 個）。押された数の多い手順の上位3つについて、今の文と、短く言い換えた文・画面の絵の差し替え案を並べます。');
  L.push(day ? '最初の30分を通してもらった日の1行（運用の節の一覧）から数えました。その日に1人が押した数なので、月の集計より少なく出ます。押した人の名前は記録にありません。'
    : '毎月1日に前の月の分を数えるので、月の終わりの数日に押されて、まだ送られていない端末の分（ログインしてメニューを開くと送られる）は入っていません。押した人の名前は記録にありません。', '');
  top.forEach((x) => {
    const k = x.r + '-' + x.s;
    const st = steps[k] || { title: '', plain: '（今の文が使い方の頁に見つかりません）', img: '', alt: '' };
    L.push('## ' + x.text.replace(/\|/g, '｜') + ' <!-- step:' + k + ' -->', '');
    L.push('| | 中身 |', '|---|---|');
    L.push('| 今の文 | ' + st.plain.replace(/\|/g, '｜') + ' |');
    L.push('| 短く言い換えた文 | ' + TODO + ' |');
    L.push('| 画面の絵（今） | ' + (st.img ? '`' + st.img + '`（' + st.alt.replace(/\|/g, '｜') + '）' : '（絵が見つかりません）') + ' |');
    L.push('| 画面の絵の差し替え案 | ' + TODO + ' |', '');
  });
  L.push('取り込むかは代表者が決めます（人のいない時間に作った下書きのため）。絵の差し替えは、取り込むと決めた後に架空のデータで撮り直します（`node check/help-shots.mjs --pages <絵の名前>`）。');
  return { total, keys: top.map((x) => x.r + '-' + x.s), md: L.join('\n') + '\n' };
}

/* 下書きの各手順の行を読む → [{ key, rewrite, imgPlan }] */
export function parseDraft(md) {
  const out = [];
  let cur = null;
  String(md).split('\n').forEach((line) => {
    const h = /^## .*<!-- step:([a-z]+-[1-5]) -->\s*$/.exec(line);
    if (h) { cur = { key: h[1], rewrite: null, imgPlan: null }; out.push(cur); return; }
    if (!cur) return;
    const m = /^\| (短く言い換えた文|画面の絵の差し替え案) \| (.*) \|\s*$/.exec(line);
    if (m) cur[m[1] === '短く言い換えた文' ? 'rewrite' : 'imgPlan'] = m[2].trim();
  });
  return out;
}

/* 言い換えた文が決まりに合うか。合わない理由の一覧（空なら合う） */
export function checkRewrite(text, step) {
  const why = [];
  const t = String(text || '').trim();
  if (!t || t === TODO) { why.push('書かれていない'); return why; }
  if (/[<>&"|@]/.test(t)) why.push('使えない記号（<>&"|@）がある');
  if (/https?:/i.test(t)) why.push('住所（http）がある');
  if (/\d{7,}/.test(t.replace(/[\s-]/g, ''))) why.push('7桁以上の数字がある');
  if (!step) { why.push('今の手順が使い方の頁に見つからない'); return why; }
  if (lenOf(t) >= lenOf(step.plain)) why.push('今の文より短くない（今 ' + lenOf(step.plain) + '字・言い換え ' + lenOf(t) + '字）');
  const used = (t.match(/［[^［］]*］/g) || []).map((x) => x.slice(1, -1));
  used.filter((k) => step.keys.indexOf(k) < 0).forEach((k) => why.push('今の文に無いボタンの名前［' + k + '］がある'));
  if (/[［］]/.test(t.replace(/［[^［］]+］/g, ''))) why.push('［］の組が合っていない');
  return why;
}

/* 書く所（短く言い換えた文・画面の絵の差し替え案）を元に戻した形 */
function skeleton(md) {
  return String(md).split('\n').map((l) => l.replace(/^\| (短く言い換えた文|画面の絵の差し替え案) \| .* \|\s*$/, '| $1 | ' + TODO + ' |')).join('\n').trim();
}
const planBad = (t) => /[<>&"|@]/.test(t) || /https?:/i.test(t) || /\d{7,}/.test(t.replace(/[\s-]/g, ''));

/* 下書き全体の確かめ。base は同じ回数から作り直した下書き（draftOf の md）で、書く所のほかが同じであることを確かめる。{ ok, errors: ['care-2: …'] } */
export function checkDraft(md, steps, base) {
  const errors = [];
  if (typeof base !== 'string') return { ok: false, errors: ['同じ回数から作り直した下書きが無い（--rows と --month を渡す）'] };
  if (base.trim() === ZERO || String(md).trim() === ZERO) {
    return String(md).trim() === base.trim() ? { ok: true, errors, zero: true } : { ok: false, errors: ['回数と「0件」が合わない'] };
  }
  if (skeleton(md) !== skeleton(base)) errors.push('書く所のほか（手順・今の文・絵の行・見出し）が、同じ回数から作った下書きと違う');
  if (String(md).indexOf(TODO) >= 0) errors.push('書く所（' + TODO + '）が残っている');
  const items = parseDraft(md);
  if (!items.length || items.length > 3) errors.push('手順の数が1〜3でない（' + items.length + '）');
  items.forEach((it) => {
    checkRewrite(it.rewrite, steps[it.key]).forEach((w) => errors.push(it.key + ': ' + w));
    if (!it.imgPlan || it.imgPlan === TODO) errors.push(it.key + ': 画面の絵の差し替え案が書かれていない');
    else if (planBad(it.imgPlan)) errors.push(it.key + ': 絵の差し替え案に使えない記号（<>&"|@）・住所・7桁以上の数字がある');
  });
  return { ok: !errors.length, errors };
}

/* 言い換えた文を help.html のその手順の説明の段へ入れる（見出し・絵・リンクは変えない） */
export function applyDraft(html, md, base) {
  const steps = stepsOf(html);
  const c = checkDraft(md, steps, base);
  if (!c.ok) throw new Error(c.errors.join(' / '));
  if (c.zero) return html;
  let out = html;
  parseDraft(md).forEach((it) => {
    const st = steps[it.key];
    const body = esc(it.rewrite).replace(/［([^［］]+)］/g, '<span class="key">$1</span>');
    const a = out.indexOf('id="first-' + st.r + '"');
    const i = out.indexOf('<span class="fs-n">' + st.s + '</span>', a);
    if (a < 0 || i < 0) throw new Error(it.key + ': 手順が見つからない');
    const p0 = out.indexOf('<p>', i), p1 = out.indexOf('</p>', p0);
    if (out.slice(p0 + 3, p1) !== st.body) throw new Error(it.key + ': 説明の段が読んだ時と違う');
    out = out.slice(0, p0 + 3) + body + out.slice(p1);
  });
  return out;
}

/* 運用の節の一覧（id="ops-log"）の末に1行を足す。形の違う1行・一覧が無い時は null（頁を変えない）。
   日も名前も入れない1行なので、同じ月・同じ役割・同じ結果の2人目は同じ文字列になる。同じ1行があっても人ごとに足す（反証レビュー 2026-12-15） */
export function logLine(html, line) {
  const t = String(line || '').trim();
  if (!HS.parseDayLine(t)) return null;
  const a = html.indexOf('<ul id="ops-log"');
  if (a < 0) return null;
  const b = html.indexOf('</ul>', a);
  if (b < 0) return null;
  let box = html.slice(a, b);
  const li = '<li>' + esc(t) + '</li>';
  box = box.replace(/\n\s*<li class="muted">まだありません。<\/li>/, '');
  return html.slice(0, a) + box.replace(/\s*$/, '') + '\n      ' + li + '\n    ' + html.slice(b);
}

/* ---- 1人目と2人目の比べ（2026-12-19 本人指示・表の形と文は仮置き） ----
   運用の節の一覧（id="ops-log"）の1行を役割ごとに上から並べ、1人目・2人目…の「最後まで見たか・かかった時間・分からなかった回数と手順」と、
   1人目からの増減を表にして、一覧のすぐ下の箱（id="ops-cmp"）に書く。読むのは一覧の1行だけ（名前・日・時刻は1行に無い）。
   1行に2人分以上が入った行（見た（2人）・時間 2人）は1人ずつに分けられないので比べない（数だけ断りに出す）。 */
const ROLE_ORDER = ['care', 'nurse', 'office', 'admin'];
export function personOf(line) {
  const t = String(line || '').trim();
  const p = HS.parseDayLine(t);
  if (!p) return null;
  const f = t.split('｜');
  const done = f[2].replace(/^最後まで：/, ''), time = f[3].replace(/^時間：/, '');
  if (/人/.test(done) || /人/.test(time) || time.indexOf('・') >= 0) return { ym: p.ym, r: p.r, multi: true };
  const ti = HS.TBUCKETS.map((b) => HS.TLABEL[b]).indexOf(time);
  const steps = {};
  p.rows.forEach((x) => { const s = HS.parseStuck(x.topic); if (s) steps[s.s] = (steps[s.s] || 0) + Number(x.n); });
  const total = p.rows.reduce((a, x) => a + Number(x.n), 0);
  return { ym: p.ym, r: p.r, multi: false, done: done === '見た', time: ti >= 0 ? time : '記録なし', ti, total, steps };
}
/* 一覧の1行（<li> の中）を上から取る */
export function logLinesOf(html) {
  const a = html.indexOf('<ul id="ops-log"');
  if (a < 0) return [];
  const b = html.indexOf('</ul>', a);
  const out = [];
  html.slice(a, b).replace(/<li>([^<]*)<\/li>/g, (m, x) => { out.push(decode(x)); return m; });
  return out;
}
const stepsText = (st) => Object.keys(st).sort((a, b) => a - b).map((s) => s + '番 ' + st[s] + '回').join('、') || 'なし';
/* 1人目からの増減の文 */
export function diffText(p0, p) {
  const out = [];
  const d = p.total - p0.total;
  out.push('分からなかった ' + p0.total + '回→' + p.total + '回（' + (d < 0 ? (-d) + '回減った' : d > 0 ? d + '回増えた' : '同じ') + '）');
  if (p0.ti >= 0 && p.ti >= 0) out.push('時間 ' + p0.time + '→' + p.time + '（' + (p.ti < p0.ti ? '短くなった' : p.ti > p0.ti ? '長くなった' : '同じ区切り') + '）');
  else out.push('時間 ' + p0.time + '→' + p.time + '（比べられない）');
  if (p0.done !== p.done) out.push(p.done ? '最後まで見た（1人目は見ていない）' : '最後まで見ていない（1人目は見た）');
  return out.join('・');
}
/* 比べる表の HTML（箱 id="ops-cmp" の中身） */
export function cmpHtml(lines) {
  const by = {}; let multi = 0, bad = 0;
  lines.forEach((l) => { const p = personOf(l); if (!p) { bad++; return; } if (p.multi) { multi++; return; } (by[p.r] = by[p.r] || []).push(p); });
  const rows = [];
  ROLE_ORDER.forEach((r) => {
    const ps = by[r];
    if (!ps || ps.length < 2) return;
    ps.forEach((p, i) => {
      rows.push('<tr><th scope="row">' + esc(ROLE_LABEL[r]) + '・' + (i + 1) + '人目</th><td>' + esc(p.ym) + '</td><td>' + (p.done ? '見た' : '見ていない') + '</td><td>' + esc(p.time) +
        '</td><td>' + p.total + '回（' + esc(stepsText(p.steps)) + '）</td><td>' + (i ? esc(diffText(ps[0], p)) : '（比べるもと）') + '</td></tr>');
    });
  });
  const note = multi ? '\n      <p class="muted">2人分以上が1行に入った ' + multi + '行は、1人ずつに分けられないので比べていません。</p>' : '';
  const note2 = bad ? '\n      <p class="muted">形の違う ' + bad + '行（メモなどを足した行）は比べていません。</p>' : '';
  if (!rows.length) return '\n      <p class="muted">まだありません（同じ役割の1行が2つそろうと出ます）。</p>' + note + note2 + '\n    ';
  return '\n      <table class="ops-cmp-t">\n        <thead><tr><th scope="col">役割・順</th><th scope="col">年月</th><th scope="col">最後まで</th><th scope="col">かかった時間</th><th scope="col">分からなかった</th><th scope="col">1人目からの増減</th></tr></thead>\n        <tbody>\n          ' +
    rows.join('\n          ') + '\n        </tbody>\n      </table>' + note + note2 + '\n    ';
}
/* 頁の比べる表を一覧から作り直す。箱が無い時は null */
export function renderCmp(html) {
  const a = html.indexOf('<div id="ops-cmp"');
  if (a < 0) return null;
  const s = html.indexOf('>', a) + 1, e = html.indexOf('<!-- /ops-cmp -->', s);
  if (e < 0) return null;
  const c = html.lastIndexOf('</div>', e);
  if (c < s) return null;
  return html.slice(0, s) + cmpHtml(logLinesOf(html)) + html.slice(c);
}

function main(argv) {
  const arg = (n) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : undefined; };
  const HTML = path.join(ROOT, 'help.html');
  let html = fs.readFileSync(HTML, 'utf8');
  const steps = stepsOf(html);
  let rows, month, day = false;
  if (argv.includes('--compare') && arg('line') === undefined) {
    const next = renderCmp(html);
    if (next === null) { console.error('運用の節の比べる表の箱（id="ops-cmp"）が見つかりません'); return 2; }
    if (next !== html) fs.writeFileSync(HTML, next);
    console.error('一覧から1人目と2人目の比べる表を作り直しました');
    return 0;
  }
  if (argv.includes('--compare') && !argv.includes('--log')) { console.error('--compare は1つだけで使うか、--line と --log と一緒に使ってください（表を作り直していません）'); return 2; }
  if (arg('line') !== undefined) {
    const p = HS.parseDayLine(arg('line'));
    if (!p) { console.error('1行の形が違います（写しの見比べの「終わった後の1行を作る」で作った1行をそのまま渡してください）'); return 2; }
    rows = p.rows; month = p.ym; day = true;
    if (argv.includes('--log') && logLine(html, arg('line')) === null) { console.error('運用の節の一覧（id="ops-log"）が見つかりません'); return 2; }
    if (argv.includes('--log') && renderCmp(html) === null) { console.error('運用の節の比べる表の箱（id="ops-cmp"）が見つかりません'); return 2; }
  } else {
    if (!arg('rows')) { console.error('使い方: --rows <JSON> --month YYYY-MM [--check <md> | --apply <md>]  または  --line "<1行>" [--log]  または  --compare'); return 2; }
    month = arg('month') || '';
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) { console.error('--month は YYYY-MM で渡してください'); return 2; }
    try { rows = JSON.parse(fs.readFileSync(arg('rows'), 'utf8')); } catch (e) { rows = undefined; }
  }
  const d = draftOf(rows, month, steps, day);
  if (!d) { console.error('取得できず（回数の答えの形が違います。0件とは書かないでください）'); return 2; }
  /* 一覧へ足すのは、下書きの確かめが要る時は通った後だけ（NG で終わった時に頁を変えない・反証レビュー 2026-12-15） */
  const doLog = () => {
    if (!(day && argv.includes('--log'))) return;
    html = logLine(html, arg('line'));
    html = renderCmp(html) || html;
    fs.writeFileSync(HTML, html);
    console.error('運用の節の一覧に1行を足しました');
  };
  const f = arg('check') || arg('apply');
  if (!f) { doLog(); process.stdout.write(d.md); return 0; }
  {
    const md = fs.readFileSync(f, 'utf8');
    const c = checkDraft(md, steps, d.md);
    if (!c.ok) { c.errors.forEach((e) => console.error('NG ' + e)); return 1; }
    doLog();
    if (arg('apply')) {
      const next = applyDraft(html, md, d.md);
      if (next !== html) fs.writeFileSync(HTML, next);
      console.error(c.zero ? '0件のため変えていません' : '言い換えを help.html に入れました（' + parseDraft(md).map((x) => x.key).join('・') + '）');
    } else console.error('形はOK');
    return 0;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
