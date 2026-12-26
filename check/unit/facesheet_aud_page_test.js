/* フェイスシート（facesheet.html）の「渡す相手」と「渡した控え」の画面の守りの試験（本人指示 2026-12-20・ケアマネ用は代表者の決定 2026-12-20）
   守ること:
     A 置き場所: 「全体を印刷」の後ろに label つきの select（3つの選択肢・既定は社内用）・その下に role=status の一言・控えの行。入力の欄（input・textarea）を足していない
     B 事務所の端末だけ: 現場用では選びを隠し、社内用へ戻す（applyRoleBadge）。別の方・一覧へ戻る時も社内用へ戻す
     C 端末に残さない: 選び・控えを localStorage・sessionStorage・URL に書く行が無い
     D 入居者マスタと逐語同一の部品（PRINT_SECS・printHideSet・applyPrintHide）は呼ぶだけで書き換えない（逐語同一の確かめは master_support_free_test）。
       印刷の間だけ付ける（beforeprint・afterprint・印刷メディアの保険）・社内用では何もしない・余白の印は左上の箱（右上は施設情報の印のまま1つ）
     E 渡した控え: 呼ぶ関数は契約の3つだけ・送るのは番号と種類（取り消しは番号だけ）・日付は送らない・ログインしていない端末と現場の端末では呼ばない・遅れて届いた答えを捨てる・取り消しは確かめてから
     F 部品の読み込み: fs-aud-calc.js は3つの部品より前・版は 2026-12-20・3つの部品は 2026-12-26・印刷に出さない・console.log・空の catch を足していない
     G 印: 精神疾患の既往・服薬管理の行・移行前の記載に効かない属性 data-fs-aud-part を付け、家族情報（ケアマネ用は伏せない）には付けない
   実行: node check/unit/facesheet_aud_page_test.js（FACESHEET_HTML で別の facesheet.html を当てられる） */
'use strict';
const fs = require('fs'), path = require('path');
const { readFacesheet } = require('../facesheet-page.cjs');
const ROOT = path.join(__dirname, '..', '..');
const HTML_FILE = process.env.FACESHEET_HTML || path.join(ROOT, 'facesheet.html');
const RAW = fs.readFileSync(HTML_FILE, 'utf8');
const SRC = readFacesheet(HTML_FILE);
const PRINT = fs.readFileSync(path.join(path.dirname(HTML_FILE), 'facesheet-print.js'), 'utf8');
const DETAIL = fs.readFileSync(path.join(path.dirname(HTML_FILE), 'facesheet-detail.js'), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
function grabFn(src, name) {
  const s = src.indexOf('function ' + name + '(');
  if (s < 0) throw new Error('関数が見つかりません: ' + name);
  let i = src.indexOf('{', s), d = 0;
  for (; i < src.length; i++) { const c = src[i]; if (c === '{') d++; else if (c === '}') { d--; if (d === 0) return src.slice(s, i + 1); } }
  throw new Error('閉じかっこが見つかりません: ' + name);
}
/* 渡す相手の部品の区間（説明の印から設定モーダルの見出しまで） */
const AUD_S = PRINT.indexOf('function fsAudCalc_(');
const AUD_E = PRINT.indexOf('/* ═══════════ 設定モーダル');
const AUD = PRINT.slice(AUD_S, AUD_E);
const noComment = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"])\/\/[^\n]*/g, '$1');

console.log('A 置き場所');
{
  const acts = (RAW.match(/<div class="detail-actions">[\s\S]*?<\/div>/) || [''])[0];
  const iAll = acts.indexOf('id="printAllBtn"'), iSel = acts.indexOf('id="fsAud"');
  t('A1 「全体を印刷」の後ろ・操作の段（.detail-actions）の中に select', iAll >= 0 && iSel > iAll);
  t('A2 label が select を指す・文言は「渡す相手」', /<label for="fsAud">渡す相手<\/label><select id="fsAud"/.test(acts));
  const opts = (acts.match(/<option value="([a-z]+)"( selected)?>([^<]*)<\/option>/g) || []);
  t('A3 選択肢は4つ（社内用が既定・ケアマネ用・ご家族用・病院・救急隊用＝2026-12-21 本人指示で足した・紙は別の部品 fs-emg.js が作る）', opts.length === 4 && /value="staff" selected>社内用/.test(opts[0]) && /value="cm">ケアマネ用/.test(opts[1]) && /value="family">ご家族用/.test(opts[2]) && /value="emg">病院・救急隊用/.test(opts[3]), opts);
  t('A4 選びの箱は初め hidden（事務所の端末だけで出す）', /<span class="fs-aud-wrap" id="fsAudWrap" hidden>/.test(acts));
  t('A5 一言は role=status・aria-live・初め hidden', /<p class="fs-aud-note" id="fsAudNote" role="status" aria-live="polite" hidden><\/p>/.test(RAW));
  t('A6 控えの行は初め hidden・記録のボタンは読み上げの名前を持つ', /<div class="fs-ho" id="fsHo" hidden>/.test(RAW) && /<button type="button" class="btn btn-sec" id="fsHoPut" hidden>[^<]+<\/button>/.test(RAW));
  const base = require('child_process').execFileSync('git', ['show', 'HEAD:facesheet.html'], { cwd: ROOT, encoding: 'utf8' });
  const count = (s, re) => (s.match(re) || []).length;
  t('A7 入力の欄（input・textarea）を足していない', count(RAW, /<input\b/g) === count(base, /<input\b/g) && count(RAW, /<textarea\b/g) === count(base, /<textarea\b/g));
  t('A8 select は押しやすい高さ（44px）と 16px の文字', /\.fs-aud-wrap select\{min-height:44px;[^}]*font-size:1rem\}/.test(RAW));
  t('A9 一言と控えの行は紙に出ない', /@media print\{\s*\.fs-aud-note,\.fs-ho\{display:none !important\}/.test(RAW));
}

console.log('B 事務所の端末だけ・社内用へ戻す');
{
  const rb = grabFn(SRC, 'applyRoleBadge');
  t('B1 現場用では選びを隠す（部品が読めない時も隠す）', /\$\('fsAudWrap'\); if\(aw\) aw\.hidden=f\|\|typeof fsAudCalc_!=='function'\|\|!fsAudCalc_\(\);/.test(rb));
  t('B2 現場用へ変わったら社内用へ戻す', /if\(f&&typeof fsAudForget_==='function'\) fsAudForget_\(\);/.test(rb));
  t('B3 一覧へ戻ると社内用へ戻す', /if\(name==='list'\) fsAudForget_\(\);/.test(grabFn(SRC, 'showScreen')));
  t('B4 別の方を開くと社内用へ戻す', /fsGenoMem_=null;[^\n]*\n\s*if\(typeof fsAudForget_==='function'\) fsAudForget_\(\);/.test(grabFn(DETAIL, 'openResident')));
  t('B5 起動の前に社内用にする（ブラウザが前の選びを戻しても）', /fsAudReset_\(\);/.test(PRINT.slice(PRINT.indexOf("addEventListener('DOMContentLoaded'"))));
}

console.log('C 端末に残さない');
{
  const code = noComment(AUD);
  t('C1 渡す相手と控えの部品は localStorage・sessionStorage に書かない・URL を変えない', !/(localStorage|sessionStorage)\.(setItem|removeItem)|history\.(push|replace)State|location\.(hash|search)\s*=/.test(code));
  t('C2 読むのはログインの印の有無だけ（sb-*-auth-token の鍵の名前）', (code.match(/localStorage/g) || []).length === 2 && /\^sb-\[a-z0-9\]\+-auth-token\$/.test(code));
  t('C3 IndexedDB・cookie を使わない', !/indexedDB|document\.cookie/.test(code));
}

console.log('D 印刷の間だけ・逐語同一の部品は呼ぶだけ');
{
  const on = grabFn(PRINT, 'fsAudOn_');
  t('D1 社内用・詳細でない・現場・開いている方なしでは何もしない', /if\(k==='staff'\) return;/.test(on) && /if\(!v\|\|!v\.classList\.contains\('on'\)\|\|isField\(\)\|\|!curRec\|\|!vb\|\|!vb\.querySelector\('\.fpanel'\)\) return;/.test(on));
  t('D2 本人の印刷しない欄と版の欄を合わせて applyPrintHide をそのまま呼ぶ', /printHide:\{secs:Object\.keys\(printHideSet\(curRec\)\)\.concat\(pl\.secs\)\}/.test(on) && /applyPrintHide\(b,tmp\)/.test(on));
  t('D3 本人の記録（curRec）を書き換えない', !/curRec(\.printHide)?\s*=[^=]/.test(on) && !/curRec\.printHide\.[a-z]+\s*=/.test(on));
  t('D4 #viewBox と #hlBand の両方に掛ける', /\[vb,\$\('hlBand'\)\]/.test(on));
  t('D5 beforeprint で付け、afterprint で外す', /addEventListener\('beforeprint',function\(\)\{ try\{ fsAudOn_\(\); \}catch\(e\)\{ fsNoteAs_\(/.test(PRINT) && /addEventListener\('afterprint',function\(\)\{ fsAudOff_\(\); \}\)/.test(PRINT));
  t('D6 印刷メディアの保険は true を一度見た後の false だけで外す', /if\(ev\.matches\)\{ fsAudMqSeen_=true; return; \} if\(!fsAudMqSeen_\) return;/.test(PRINT));
  t('D7 余白の印は左上の箱（@top-left）', /@top-left\{content:/.test(on));
  t('D8 右上の箱（施設情報が未設定の印）は1か所のまま', SRC.split('@top-right').length === 2);
  t('D9 PRINT_SECS・printHideSet・applyPrintHide の本体は印刷の部品に足していない', !/function (applyPrintHide|printHideSet)\(|var PRINT_SECS=/.test(PRINT));
  t('D10 外す時は控えに無かった印だけを外す（本人の印は残す）', /if\(s\.nop\.indexOf\(el\)<0\) el\.removeAttribute\('data-nop'\)/.test(grabFn(PRINT, 'fsAudRestore_')) && /if\(s\.tags\.indexOf\(el\)<0&&el\.parentNode\)/.test(grabFn(PRINT, 'fsAudRestore_')));
  t('D11 ケアマネ用は対応表が空＝DOM に何も付けず style だけ（if(pl.secs.length||pl.parts.length) の外で style を足す）', /if\(pl\.secs\.length\|\|pl\.parts\.length\)\{[\s\S]*?\n  \}\n  var mark=C\.pageMark\(k\);/.test(on));
  t('D12 ボタンからの印刷（印刷・全体を印刷）は版の一言の部品を通る', (PRINT.match(/fsAudPrint_\(function\(\)\{ ?fsPrintByBtn_\(/g) || []).length >= 1 && /\$\('printAllBtn'\)[\s\S]{0,200}fsAudPrint_/.test(PRINT));
  t('D13 刷った後の一言（文言どおり）', /var FS_AUD_AFTER_MSG='渡したら「渡した控え」に記録してください';/.test(PRINT));
}

console.log('H 伏せ損ねたまま刷らない（fail-closed）');
{
  const on = grabFn(PRINT, 'fsAudOn_');
  t('H1 伏せる物がある版で例外が出たら、付けた印を戻して断りの紙にする（catch で素通りさせない）',
    /\}catch\(e\)\{\s*st\.boxes\.forEach\(function\(sn\)\{ try\{ fsAudRestore_\(sn\);[\s\S]*?fsAudBlock_\(st\);\s*return;\s*\}/.test(on));
  t('H2 applyPrintHide・printHideSet が無い時も断りの紙にする', /if\(typeof applyPrintHide!=='function'\|\|typeof printHideSet!=='function'\) throw/.test(on));
  t('H3 部品の表が読めないのに社内用以外を選んでいたら断りの紙にする', /if\(!C\)\{ if\(raw&&raw!=='staff'\) fsAudBlock_\(null\); return; \}/.test(on));
  const bk = grabFn(PRINT, 'fsAudBlock_');
  t('H4 断りの紙は #hlBand・#viewBox を印刷で消し、断りの1行だけを出す', /@media print\{#hlBand,#viewBox\{display:none !important\}#sc-view::after\{content:"'\+FS_AUD_FAIL_MSG\+'"/.test(bk) &&
    /var FS_AUD_FAIL_MSG='ご家族用の紙を準備できませんでした。読み込み直して、もう一度印刷してください。';/.test(PRINT));
  t('H5 afterprint（fsAudOff_）で断りの style も必ず外す', /\['fsAudPage','fsAudBlock'\]\.forEach/.test(grabFn(PRINT, 'fsAudOff_')));
  t('H6 beforeprint の外側の catch も、伏せる版なら断りの紙にする', /addEventListener\('beforeprint',function\(\)\{ try\{ fsAudOn_\(\); \}catch\(e\)\{[^\n]*fsAudBlock_\(/.test(PRINT));
  const pr = grabFn(PRINT, 'fsAudPrint_');
  t('H7 ボタンから刷って断りの紙になった時は同じ文を知らせ、「渡したら」は出さない', /var msg=failed\?FS_AUD_FAIL_MSG:FS_AUD_AFTER_MSG;/.test(pr));
}

{
  const on = grabFn(PRINT, 'fsAudOn_');
  t('H8 必ず描かれる部品の印が刷るパネルに0件なら止める（パネル名は fs-aud-calc.js の needIn・全体を印刷は all）',
    /var pk=C\.needIn\(p,allMode\); if\(!pk\) return;/.test(on) && /if\(!pn\|\|!pn\.querySelector\('\[data-fs-aud-part="'\+p\+'"\]'\)\) throw/.test(on) &&
    on.indexOf('C.needIn(') < on.indexOf('applyPrintHide(b,tmp)'));
  {
    const lk = grabFn(PRINT, 'fsAudNightLeak_');
    t('H9 印の外に伏せる文字が残っていたら止める（夜間の睡眠薬・薬剤名・夜間の補足・安全上の注意の帯の入院中）',
      /if\(fsAudNightLeak_\(vb,curRec,pl\.parts\)\) throw/.test(on) && on.indexOf('fsAudNightLeak_(') < on.indexOf('applyPrintHide(b,tmp)') &&
      /out\.indexOf\('睡眠薬使用有'\)>=0/.test(lk) && /out\.indexOf\('（'\+nt\+'）'\)>=0/.test(lk) && /parts\.indexOf\('hosp'\)>=0&&hb&&fsAudOutText_\(hb\)\.indexOf\('入院中'\)>=0/.test(lk));
  }
  t('H11 部品の印は #viewBox と安全上の注意の帯（#hlBand）の両方で探して外す', /boxes\.forEach\(function\(b\)\{ Array\.prototype\.forEach\.call\(b\.querySelectorAll\('\[data-fs-aud-part="'\+p\+'"\]'\)/.test(on));
  t('H10 「渡したら」の一言は控えの箱が出ている時だけ', /if\(!failed\)\{ var ho=\$\('fsHo'\); if\(!ho\|\|ho\.hidden\) return; \}/.test(grabFn(PRINT, 'fsAudPrint_')));
}

console.log('E 渡した控え');
{
  const code = noComment(AUD);
  const names = [...new Set((code.match(/'fs_handout_[a-z_]+'/g) || []).map((s) => s.slice(1, -1)))].sort();
  t('E1 呼ぶ関数は契約の3つだけ', JSON.stringify(names) === JSON.stringify(['fs_handout_list', 'fs_handout_put', 'fs_handout_void']), names);
  t('E2 rpc を呼ぶのは fsHoRpc_ の1か所だけ', (code.match(/\.rpc\(/g) || []).length === 1);
  t('E3 list は番号だけ・put は番号と種類だけ・void は番号だけ（日付は送らない）',
    /fsHoRpc_\('fs_handout_list',\{p_resident_id:id\}\)/.test(code) && /fsHoRpc_\('fs_handout_put',\{p_resident_id:m\.id, p_to:to\}\)/.test(code) && /fsHoRpc_\('fs_handout_void',\{p_id:Number\(row\.id\)\}\)/.test(code));
  const ld = grabFn(PRINT, 'fsHoLoad_');
  t('E4 現場の端末では読まない・ログインしていない端末では呼ばない', /if\(isField\(\)\|\|/.test(ld) && /if\(!fsHoHasLogin_\(\)\)\{ m\.state='off';/.test(ld) && ld.indexOf('fsHoHasLogin_') < ld.indexOf("fsHoRpc_("));
  t('E5 遅れて届いた答えは捨てる（同じ控え・同じ開いた回・同じ用途・同じ方）', /fsHoMem_===m&&os===openSeq&&dg===devGen&&!isField\(\)&&duCurId_\(\)===m\.id/.test(grabFn(PRINT, 'fsHoFresh_')) &&
    ['fsHoLoad_', 'fsHoPut_', 'fsHoVoid_'].every((f) => /fsHoFresh_\(m,os,dg\)/.test(grabFn(PRINT, f))));
  t('E6 関数が無い・権限が無い時は出さない', /x\.kind==='nofunc'\|\|x\.kind==='denied'/.test(ld) && /m\.state='off'/.test(ld));
  t('E7 読めない時の文と、記録のボタンを出さない', /'控えを読めませんでした'/.test(code) && /btn\.hidden=\(m\.state!=='ok'\)/.test(code));
  t('E8 同じ日は「今日の分は記録済みです」', /'今日の分は記録済みです'/.test(code));
  t('E9 取り消しは確かめの窓の後だけ', /SUDialog\.confirm\([\s\S]*?\.then\(function\(ok\)\{\s*if\(!ok\|\|/.test(grabFn(PRINT, 'fsHoVoid_')));
  t('E10 一覧は5件まで・DOM の部品で組む（innerHTML を使わない）', /m\.rows\.slice\(0,5\)/.test(code) && !/innerHTML/.test(code));
  t('E11 断りの文にコードや英語を出さない', !/(m\.msg|textContent)=[^;]*(PGRST|42501|error|code)/.test(code));
  t('E12 開くたびに読む（描いた後に fsHoLoad_）', /fsHoLoad_\(r\);\s*(\/\*[^*]*\*\/\s*)?fsGenoCloud_\(r\);\s*\}$/.test(grabFn(SRC, 'renderOfficeView')));
}

console.log('F 部品の読み込みと守り');
{
  const iCalc = RAW.indexOf('<script src="fs-aud-calc.js?v=2026-12-20"></script>');
  const iList = RAW.indexOf('<script src="facesheet-list.js?v=');
  t('F1 fs-aud-calc.js は3つの部品より前に読む', iCalc > 0 && iCalc < iList);
  t('F2 3つの部品の版は同じ 2026-12-26', ['list', 'detail', 'print'].every((p) => RAW.indexOf('<script src="facesheet-' + p + '.js?v=2026-12-26"></script>') > 0));
  t('F3 先読みの指示にも載せる', /<link rel="preload" as="script" href="fs-aud-calc\.js\?v=2026-12-20">/.test(RAW));
  t('F4 console.log を足していない', !/console\.log/.test(AUD) && !/console\.log/.test(fs.readFileSync(path.join(ROOT, 'fs-aud-calc.js'), 'utf8')));
  t('F5 空の catch を足していない', !/catch\(e\)\{\s*\}/.test(AUD));
  t('F6 公開のホワイトリストに載せる', /^!\/fs-aud-calc\.js$/m.test(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8')));
  t('F7 外部の AI を呼ばない', !/su-ai|SUAi|anthropic|openai/i.test(AUD));
}

console.log('G 部品の印');
{
  const ov = grabFn(SRC, 'renderOfficeView');
  t('G1 移行前の記載に印（枠ごと）', /S\.legacy=fsAudMark_\(bfLegacySec\(r\),'legacy'\);/.test(ov));
  t('G2 事務所の ADL の表の服薬管理の行に印（現場の表は触らない）', /fsAudMark_\(bfMedRow\(bf,true\),'adlMed'\)/.test(ov) && !/fsAudMark_\(bfMedRow\(bf,false\)/.test(SRC));
  t('G3 精神疾患の既往のセルに印', /data-fs-aud-part="psych"/.test(ov));
  t('G6 夜間の状態の睡眠薬（□と薬剤名）は事務所の描き方の時だけ素の span で包む（bfBpsdRows は変えない・現場の表は包まない）',
    /fsAudNightMark_\(bfBpsdRows\(bf,true\)\)/.test(ov) && (SRC.match(/fsAudNightMark_\(/g) || []).length === 2 &&
    /return '<span data-fs-aud-part="nightMed">'\+m\+'<\/span>';/.test(grabFn(PRINT, 'fsAudNightMark_')));
  {
    /* 本物の描き方（facesheet-detail.js の bfCk・bfChkList・bfNote・bfWideCell と bfBpsdRows）で夜間の行を組み、本物の fsAudNightMark_ で包む */
    const vm = require('vm');
    const line = (re) => { const m = SRC.match(re); if (!m) throw new Error('見つかりません: ' + re); return m[0]; };
    const code = ['esc', 'bfStr', 'bfObj', 'bfCk', 'bfChkList', 'bfNote', 'bfWideCell', 'bfBpsdRows', 'fsAudNightMark_'].map((f) => grabFn(SRC, f)).join('\n') + '\n' +
      line(/var BF_BPSD=\[[\s\S]*?\]\];/) + '\n' + line(/var BF_NIGHT=\[[^\n]*\];/) + '\n' + line(/var FS_AUD_NIGHT_RE=[^\n]*;/) + '\n' +
      'out = fsAudNightMark_(bfBpsdRows(bf, true));';
    const box = { bf: { bpsd: {}, night: { sleepMed: true, good: true }, nightSleepMed: '架空<b>眠剤' }, out: '' };
    let html = '', err = null;
    try { vm.runInNewContext(code, box); html = box.out; } catch (e) { err = String(e && e.message); }
    const m = html.match(/<span data-fs-aud-part="nightMed">([\s\S]*?<\/span>(?:<span style[^>]*>[^<]*<\/span>)?)<\/span>/);
    const inside = m ? m[1] : '', outside = m ? html.replace(m[0], '') : html;
    t('G7 本物の描き方で、包む範囲は「睡眠薬使用有」の□と薬剤名だけ（良眠などは外に残る・名前の記号は esc 済み）',
      !err && !!m && inside.indexOf('睡眠薬使用有') > 0 && inside.indexOf('架空&lt;b&gt;眠剤') > 0 && inside.indexOf('良眠') < 0 &&
      outside.indexOf('睡眠薬使用有') < 0 && outside.indexOf('眠剤') < 0 && outside.indexOf('良眠') > 0, err || html.slice(0, 400));
    box.bf = { bpsd: {}, night: {}, nightSleepMed: '' }; box.out = '';
    try { vm.runInNewContext('out = fsAudNightMark_(bfBpsdRows(bf, true));', box); } catch (e) { err = String(e && e.message); }
    t('G7b 睡眠薬を使っていない方でも□は描かれ、印が付く（必ず描かれる部品）', !err && /<span data-fs-aud-part="nightMed"><span class="bfck"[^>]*>[\s\S]*?睡眠薬使用有<\/span><\/span>/.test(box.out), err || box.out.slice(0, 300));
    {
      let e2 = null; const b2 = { out: '' };
      try { vm.runInNewContext(['esc', 'bfStr', 'bfObj', 'bfCk', 'bfLevelCells', 'bfMedRow', 'fsAudMark_'].map((f) => grabFn(SRC, f)).join('\n') + '\n' + line(/var BF_LEVELS=[^\n]*;/) + '\nout = fsAudMark_(bfMedRow({}, true), "adlMed");', b2); } catch (e) { e2 = String(e && e.message); }
      t('G7c 記録が空の方でも服薬管理の行は描かれ、印が付く（必ず描かれる部品）', !e2 && /^<tr data-fs-aud-part="adlMed"><th class="bfrow">服薬管理<\/th>/.test(b2.out), e2 || b2.out.slice(0, 200));
    }
    {
      /* 夜間の補足（本物の bfNote）は印で包み、行動・心理症状の補足は包まない */
      const b3 = { bf: { bpsd: { note: 'ﾎｿｸA' }, night: { good: true, note: 'ﾎｿｸB<i>' }, nightSleepMed: '' }, out: '' }; let e3 = null;
      try { vm.runInNewContext(code.replace('out = fsAudNightMark_(bfBpsdRows(bf, true));', '') + '\n' + grabFn(SRC, 'fsAudNightNoteMark_') + '\n' + line(/var FS_AUD_NNOTE_RE=[^\n]*;/) +
        '\nout = fsAudNightNoteMark_(fsAudNightMark_(bfBpsdRows(bf, true)));', b3); } catch (e) { e3 = String(e && e.message); }
      const mm = b3.out.match(/<span data-fs-aud-part="nightNote">([\s\S]*?<\/span>)<\/span><\/td><\/tr>$/);
      t('G9 夜間の補足は本物の bfNote の span だけを印で包む（行動・心理症状の補足と良眠は外に残る・esc 済み）',
        !e3 && !!mm && mm[1].indexOf('ﾎｿｸB&lt;i&gt;') > 0 && (b3.out.match(/data-fs-aud-part="nightNote"/g) || []).length === 1 &&
        b3.out.replace(mm[0], '').indexOf('ﾎｿｸA') > 0 && b3.out.replace(mm[0], '').indexOf('良眠') > 0, e3 || b3.out.slice(-400));
      const b4 = { bf: { bpsd: { note: 'ﾎｿｸA' }, night: {}, nightSleepMed: '' }, out: '' };
      try { vm.runInNewContext(code.replace('out = fsAudNightMark_(bfBpsdRows(bf, true));', '') + '\n' + grabFn(SRC, 'fsAudNightNoteMark_') + '\n' + line(/var FS_AUD_NNOTE_RE=[^\n]*;/) +
        '\nout = fsAudNightNoteMark_(fsAudNightMark_(bfBpsdRows(bf, true)));', b4); } catch (e) { e3 = String(e && e.message); }
      t('G9b 夜間の補足が無い方では印を付けない（行動・心理症状の補足を誤って包まない）', !e3 && !/nightNote/.test(b4.out), e3 || b4.out.slice(-300));
    }
    t('G8 bfBpsdRows の本体には印を足していない', !/data-fs-aud-part/.test(grabFn(SRC, 'bfBpsdRows')));
  }
  t('G10 事務所の描き方で、夜間の補足・褥瘡・認知症の種類と HDS-R/MMSE・DNAR に印を付ける（本人指示 2026-12-20）',
    /fsAudNightNoteMark_\(fsAudNightMark_\(bfBpsdRows\(bf,true\)\)\)/.test(ov) && /<div class="cell" data-fs-aud-part="bedsore" style="flex:2;border-right:none"><span class="lab">褥瘡<\/span>/.test(ov) &&
    /fsAudMark_\(cell\('認知症の種類',r\.dementiaType\),'dementia'\)\+fsAudMark_\(cell\('HDS-R\/MMSE',r\.cogScore\),'dementia'\)/.test(ov) &&
    /fsAudMark_\(cell\('DNAR',r\.dnar\),'dnar'\)/.test(ov) && /cell\('認知症自立度',r\.dementia\)/.test(ov));
  t('G11 安全上の注意の帯の入院中の札に印を付ける（ほかの札には付けない）', /hl\.push\('<span class="hlchip hl-warn" data-fs-aud-part="hosp">🏥 入院中<\/span>'\)/.test(grabFn(SRC, 'renderHlBand')) &&
    (grabFn(SRC, 'renderHlBand').match(/data-fs-aud-part="/g) || []).length === 1);
  t('G4 家族情報・緊急連絡先には印を付けない（ケアマネ用は伏せない・代表者の決定 2026-12-20）', !/data-fs-aud-part="(fam|emg)/.test(SRC) && !/data-fs-aud-off/.test(SRC));
  t('G5 印を付ける部品は頭の要素の名前に属性を足すだけ', /replace\(\/\^<\(tr\|div\)\\b\/,'<\$1 data-fs-aud-part="'\+part\+'"'\)/.test(grabFn(PRINT, 'fsAudMark_')));
}

console.log(`\n合格 ${pass} ／ 不合格 ${fail}`);
process.exit(fail ? 1 : 0);
