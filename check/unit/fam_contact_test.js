/* 家族の連絡の順番（1〜3）・つながりやすい時間帯・連絡の方法の試験（2026-12-13 本人指示）
   実行: node check/unit/fam_contact_test.js
   守ること:
     1. 純関数（fam-contact-calc.js）: 順番は 1〜3 のほかは空・候補は 1→2→3→順番なしの順・順番が決まっていない方の数え方・
        保存前の確かめ（同じ順番が2人・氏名の無い人の順番・長さ）・保存する文に電話番号を入れない・メニューの札の文
     2. 候補の箱（fam-contact-pick.js）: 押すまで読まない・現場の端末では読まない・方を選んでいない時は読まない・
        読む口は getSection の family だけ・電話番号は箱の中だけで、選んだ時に渡す値と文に入れない・遅れた答えと別の方の答えは捨てる
     3. 画面: 入居者マスタの家族の欄に3つの欄・事故報告書と受診連絡に候補の箱・受診連絡の「家族への連絡」は保存する項目で
        手紙の紙には出さない・箱は印刷に出さない・メニューの札は管理者だけで人数だけの口を読む
   ★データはすべて架空（氏名は「架空」・電話は 000 で始まる架空の番号）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const C = require(path.join(ROOT, 'fam-contact-calc.js'));
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) {
  if (ok) { pass++; say('  ✓ ' + name); }
  else { fail++; say('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}
const tick = (n) => new Promise((r) => { let i = 0; (function f() { if (++i >= (n || 4)) r(); else setImmediate(f); })(); });

const FAM = () => ([
  { name: '架空 丁', relation: '長男', phone: '000-0000-0002', contactOrder: '2', contactTime: '土日', contactMethod: '電話' },
  { name: '架空 丙', relation: '長女', phone: '000-0000-0001', kp: true, contactOrder: '1', contactTime: '平日の夕方', contactMethod: '携帯電話' },
  { name: '架空 戊', relation: '次男', phone: '', contactOrder: '' },
  { name: '', relation: '', phone: '', address: '' }   // 空の行（数えない）
]);

say('■ 1. 純関数');
{
  const cs = C.cands(FAM());
  t('候補は 1番→2番→順番なしの順・空の行は数えない', cs.map((c) => c.order || '-').join() === '1,2,-' && cs[0].name === '架空 丙', cs);
  t('候補には電話番号を持つ（箱の中に出すため）', cs[0].phone === '000-0000-0001');
  t('保存する文に電話番号を入れない', C.pickText(cs[0]) === '1番 長女 架空 丙（携帯電話・平日の夕方）' && !/000-/.test(C.pickText(cs[0])), C.pickText(cs[0]));
  t('順番の無い方の文', C.pickText(cs[2]) === '次男 架空 戊', C.pickText(cs[2]));
  t('1番がいれば決まっている', C.undecided(FAM()) === false);
  t('1番がいなければ決まっていない', C.undecided([{ name: '架空 一', contactOrder: '2' }]) === true);
  t('家族の欄が空の方は「決まっていない」に数えない（別に数える）', C.undecided([]) === false && C.undecided([{ name: '' }]) === false);
  t('順番は 1〜3 のほかは空', C.orderOf({ contactOrder: '4' }) === '' && C.orderOf({ contactOrder: ' 2 ' }) === '2' && C.orderOf({ contactOrder: 1 }) === '1');
  t('正しい家族の欄は確かめを通る', C.check(FAM()).length === 0, C.check(FAM()));
  const dup = C.check([{ name: '架空 一', contactOrder: '1' }, { name: '架空 二', contactOrder: '1' }]);
  t('同じ順番が2人にあると止める', dup.length === 1 && /2人/.test(dup[0]), dup);
  t('氏名の無い人に順番があると止める', C.check([{ phone: '000-0000-0003', contactOrder: '1' }]).some((e) => /氏名が空/.test(e)));
  t('時間帯41字・方法21字は止める', C.check([{ name: 'x', contactTime: 'あ'.repeat(41), contactMethod: 'い'.repeat(21) }]).length === 2);
  t('norm は GAS の _famNorm と同じ切り方', JSON.stringify(C.norm({ contactOrder: '9', contactTime: ' ' + 'あ'.repeat(45), contactMethod: 'LINE' })) === JSON.stringify({ contactOrder: '', contactTime: 'あ'.repeat(40), contactMethod: 'LINE' }));
  t('続柄の振り分け', C.relKind('長女') === 'child' && C.relKind('妻') === 'spouse' && C.relKind('長男の妻') === 'childSpouse' && C.relKind('姪') === 'other' && C.relKind('') === 'other');
  /* メニューの札 */
  const ok = { ok: true, ver: 1, today: '2026-12-13', total: 30, none: 3, nofam: 1 };
  t('札の文', C.badgeText(C.normCount(ok)) === '連絡の順番なし3人・家族の欄が空1人（12/13時点）', C.badgeText(C.normCount(ok)));
  t('0人の時は出さない', C.badgeText(C.normCount(Object.assign({}, ok, { none: 0, nofam: 0 }))) === '');
  t('片方だけ', C.badgeText(C.normCount(Object.assign({}, ok, { nofam: 0 }))) === '連絡の順番なし3人（12/13時点）');
  t('形の違う答えは出さない', [null, {}, Object.assign({}, ok, { ver: 2 }), Object.assign({}, ok, { none: -1 }), Object.assign({}, ok, { none: 1.5 }),
    Object.assign({}, ok, { today: '12/13' }), Object.assign({}, ok, { none: 40 }), Object.assign({}, ok, { ok: false })].every((r) => C.badgeText(C.normCount(r)) === ''));
  t('答えに氏名が入っていても札には出ない', !/架空/.test(C.badgeText(C.normCount(Object.assign({}, ok, { names: ['架空 丙'] })))));
}

say('■ 2. 候補の箱');
function harness(opt) {
  const box = { innerHTML: '', classList: { add() {} }, _h: null, addEventListener(k, f) { if (k === 'click') this._h = f; }, contains() { return true; } };
  const win = { FamContactCalc: C };
  vm.runInNewContext(read('fam-contact-pick.js'), { window: win, Promise, setTimeout });
  const calls = [], picks = [];
  const o = Object.assign({
    residentId: () => 'R001', field: () => false, pickLabel: 'この方に連絡した',
    read: (b) => { calls.push(b); return Promise.resolve({ section: { id: 'R001', family: FAM() } }); },
    onPick: (c, text) => picks.push({ c, text })
  }, opt || {});
  const api = win.FamContactPick.mount(box, o);
  const click = (attrs) => box._h({ target: { closest: () => ({ getAttribute: (k) => attrs[k] }) } });
  return { box, api, calls, picks, click, o };
}
(async () => {
  let h = harness();
  t('押すまで読まない', h.calls.length === 0 && /家族の連絡の順番を見る/.test(h.box.innerHTML));
  h.click({ 'data-fcp': 'load' }); await tick();
  t('読む口は getSection の family だけ', h.calls.length === 1 && h.calls[0].action === 'getSection' && h.calls[0].section === 'family' && h.calls[0].id === 'R001', h.calls);
  t('電話番号は箱の中に出す（電話のリンク）', /href="tel:00000000001"/.test(h.box.innerHTML) && /000-0000-0001/.test(h.box.innerHTML) && /1番/.test(h.box.innerHTML));
  t('1番があれば「決まっていません」を出さない', !/決まっていません/.test(h.box.innerHTML));
  h.click({ 'data-fcp': 'pick', 'data-i': '0' });
  const p = h.picks[0];
  t('選ぶと1番の方を渡す・渡す値と文に電話番号を入れない', p && p.c.order === '1' && !('phone' in p.c) && !/000-/.test(JSON.stringify(p)), p);

  h = harness({ field: () => true });
  h.click({ 'data-fcp': 'load' }); await tick();
  t('現場の端末では読まない', h.calls.length === 0 && /事務所のパソコン/.test(h.box.innerHTML));

  h = harness({ residentId: () => '' });
  h.click({ 'data-fcp': 'load' }); await tick();
  t('方を選んでいない時は読まない', h.calls.length === 0 && /入居者を選んで/.test(h.box.innerHTML));

  h = harness({ read: () => Promise.resolve({ section: { id: 'R999', family: FAM() } }) });
  h.click({ 'data-fcp': 'load' }); await tick();
  t('別の方の答えは捨てる', /読めませんでした/.test(h.box.innerHTML) && !/000-/.test(h.box.innerHTML));

  h = harness({ read: () => Promise.resolve({ section: { id: 'R001', family: [{ name: '架空 一', contactOrder: '2', phone: '000-0000-0004' }] } }) });
  h.click({ 'data-fcp': 'load' }); await tick();
  t('1番がいない時は「決まっていません」を出す', /連絡の順番（1番）が決まっていません/.test(h.box.innerHTML));

  let rel;
  h = harness({ read: () => new Promise((r) => { rel = r; }) });
  h.click({ 'data-fcp': 'load' }); await tick();
  h.api.reset();
  rel({ section: { id: 'R001', family: FAM() } }); await tick();
  t('閉じた・方が変わった後に届いた答えは捨てる', !/000-/.test(h.box.innerHTML));

  let rid = 'R001';
  h = harness({ residentId: () => rid });
  h.click({ 'data-fcp': 'load' }); await tick();
  rid = 'R002';
  h.click({ 'data-fcp': 'pick', 'data-i': '0' });
  t('方が変わった後の「選ぶ」は渡さない', h.picks.length === 0);

  h = harness({ read: () => Promise.reject(Object.assign(new Error('x'), { hvText: '架空の断りの文' })) });
  h.click({ 'data-fcp': 'load' }); await tick();
  t('読めない時は画面の断りの文を出す', /架空の断りの文/.test(h.box.innerHTML));

  h = harness({ read: () => Promise.resolve({ section: { id: 'R001', family: [{ name: '<img src=x onerror=1>', contactOrder: '1', phone: '"><b>' }] } }) });
  h.click({ 'data-fcp': 'load' }); await tick();
  t('値はエスケープする', !/<img/.test(h.box.innerHTML) && !/"><b>/.test(h.box.innerHTML));

  say('■ 3. 画面');
  const css = read('fam-contact-pick.css');
  t('候補の箱は印刷に出さない', /@media print\s*\{[^}]*\.fcp\s*\{\s*display:\s*none\s*!important/.test(css));
  const RM = read('resident-master-edit.js');
  t('入居者マスタの家族の欄に3つの欄（順番・方法・時間帯）', /famCo/.test(RM) && /famCm/.test(RM) && /famCt/.test(RM) && /maxlength="'\+C\.MAX\.contactTime/.test(RM));
  t('入居者マスタの保存の前に確かめる', /window\.FamContactCalc:null;\n  if\(FCC&&Array\.isArray\(rec\.family\)\)\{\n    var fcErr=FCC\.check\(rec\.family\)/.test(RM));
  const AR = read('accident-report.html');
  t('事故報告書に候補の箱', /id="a-famc"/.test(AR) && /FamContactPick\.mount/.test(AR) && /fam-contact-pick\.js/.test(AR));
  t('事故報告書は続柄の丸だけを入れ、電話番号を報告に入れない', /function famPick_\(c\)/.test(AR) && !/function famPick_[\s\S]{0,800}phone/.test(AR));
  const HV = read('hospital-visit.html');
  const HC = require(path.join(ROOT, 'hospital-visit-calc.js'));
  t('受診連絡に「家族への連絡」の欄と候補の箱', /id="f-family_contact"/.test(HV) && /id="rp-famc"/.test(HV) && /FamContactPick\.mount/.test(HV));
  t('「家族への連絡」は保存する項目（400字まで）', HC.toSave({ family_contact: '1番 長女 架空 丙' }).family_contact === '1番 長女 架空 丙'
    && HC.checkVisit({ resident_id: 'R1', family_contact: 'あ'.repeat(401) }).some((e) => /家族への連絡/.test(e)));
  t('手紙の紙には「家族への連絡」を出さない', !/架空 丙/.test(HC.letterHtml(Object.assign(HC.blankVisit({ id: 'R1', name: '架空 甲' }, '2026-12-13'), { family_contact: '1番 長女 架空 丙' }), {}, '')));
  const IX = read('index.html'), FB = read('su-fam-order-badge.js'), TB = read('su-tile-badge.js');
  t('メニューが札の部品を読む', /su-fam-order-badge\.js/.test(IX) && /SUFamOrderBadge\.start\(main\)/.test(IX) && /foApply\(\);/.test(IX));
  t('札は管理者だけ・人数だけの口・現場の端末では読まない', /roles: \['admin'\],/.test(FB) && /rpc: 'res_fam_order_count',/.test(FB) && !/fieldOk/.test(FB)
    && /roles\.indexOf\(st\.role\) >= 0/.test(TB) && /su_device_role'\) === 'field'/.test(TB) && /function blocked\(\) \{ return !o\.fieldOk && isField\(\); \}/.test(TB)
    && !/localStorage\.setItem|sessionStorage/.test(FB + TB));
  const G = read('genogram.html');
  t('家族構成図の人の欄に3つの欄（図には保存しない）', /id="pCtOrder"/.test(G) && /id="pCtMethod"/.test(G) && /id="pCtTime"/.test(G) && /fam-contact-calc\.js/.test(G));
  t('家族構成図は連絡の3つをメモリ（contacts）だけに持ち、図の人に書かない', !/n\.contact(Order|Time|Method)\s*=/.test(read('geno-fam.js')));


  /* 反証レビュー（2026-12-13）の指摘の直しを確かめる */
  say('■ 反証レビューの直し');
  t('続柄の振り分けは語の全体で見る（孫の嫁・甥の嫁は子の配偶者にしない）',
    C.relKind('孫の嫁') === 'other' && C.relKind('甥の嫁') === 'other' && C.relKind('孫の婿') === 'other'
    && C.relKind('嫁') === 'childSpouse' && C.relKind('婿') === 'childSpouse' && C.relKind('次女の夫') === 'childSpouse' && C.relKind('息子の嫁') === 'childSpouse');
  {
    const GF = require(path.join(ROOT, 'geno-fam-calc.js'));
    const w0 = GF.wire({ before: { name: '架空 甲', relation: '長男', phone: '', kp: false }, after: { name: '架空 乙', relation: '長男', phone: '', kp: false } });
    const w1 = GF.wire({ before: { name: '架空 甲', relation: '長男', phone: '', kp: false }, after: { name: '架空 甲', relation: '長男', phone: '', kp: false, contactOrder: '1' } });
    t('家族構成図の候補は連絡の3つが前も後も空なら4項目で送る（0215 を戻した共通 DB でも送れる）', Object.keys(w0.after).length === 4 && Object.keys(w0.before).length === 4, w0);
    t('連絡の3つに値がある候補は7項目で送る', Object.keys(w1.after).length === 7 && w1.after.contactOrder === '1', w1);
  }
  {
    const BOOT = read('resident-master-boot.js');
    const m = BOOT.match(/function bulkFamBuild\(r, dirty\)\{[\s\S]*?\n\}\n/);
    const ctx = { BULK_FAM_SLOTS: 3, BULK_FAM_ITEMS: [['name'], ['relation'], ['phone'], ['address'], ['emergency'], ['kp']], bulkTruthy: (v) => v === true || v === 'true' || v === '1' };
    vm.createContext(ctx); vm.runInContext(m[0] + ';this.f=bulkFamBuild;', ctx);
    const r = { family: [{ name: '架空 甲', relation: '長女', phone: '', address: '', contactOrder: '1', contactTime: '夜', contactMethod: '電話' }] };
    const same = ctx.f(r, { fam0_relation: '次女' })[0];
    const other = ctx.f(r, { fam0_name: '架空 乙' })[0];
    t('一括編集は氏名が同じ時だけ連絡の3つを引き継ぐ', same.contactOrder === '1' && same.contactMethod === '電話', same);
    t('一括編集で枠の氏名を別の人に書き換えたら、前の人の順番を付けない', other.name === '架空 乙' && other.contactOrder === '' && other.contactTime === '' && other.contactMethod === '', other);
  }
  {
    const RG = read('rm-genofam.js');
    t('家族構成図からの反映は、順番が重なる時に書く前に止める', /FamContactCalc\.check\(keep\)[\s\S]{0,80}if \(fcErr\.length\) throw/.test(RG) && RG.indexOf('FamContactCalc.check(keep)') < RG.indexOf("action: 'savePartial'"));
    const IX = read('index.html');
    const FB2 = read('su-fam-order-badge.js');
    t('連絡の順番の札は .due を付けない（札の付け直しで外されず、今日やることの帯に拾われない）', /cls: 'fodue',/.test(FB2) && !/due: true/.test(FB2) && /s\.className = o\.due \? 'due ' \+ o\.cls : o\.cls;/.test(read('su-tile-badge.js')));
    t('連絡の順番の札は .due と同じ見た目', /\.tile \.fodue \{ font-size: 0\.6875rem; color: var\(--due-tx\)/.test(IX) && /\.tile \.due:not\(\.legal\), \.tile \.fodue,/.test(IX));
  }
  /* 札の作りを共通の部品（su-tile-badge.js）へ移した後も、管理者だけが聞き、現場の端末では聞かないことを動かして確かめる（2026-12-16） */
  say('■ 連絡の順番の札の動き');
  for (const [name, o, want] of [['管理者', { role: 'admin' }, true], ['事務所のアカウント', { role: 'office' }, false],
    ['現場の端末の管理者', { role: 'admin', field: true }, false], ['ログインしていない端末', { role: 'admin', login: false }, false]]) {
    const calls = [], kids = [];
    const tile = { getAttribute: (k) => (k === 'href' ? 'resident-master.html' : null), appendChild: (c) => kids.push(c) };
    const root = { querySelectorAll: (sel) => (sel === 'a.tile' ? [tile] : []) };
    const ctx = {
      setTimeout: () => 0, Date, Promise,
      localStorage: { getItem: (k) => (k === 'su_device_role' && o.field ? 'field' : null) },
      document: { readyState: 'complete', createElement: () => ({ className: '', textContent: '' }), addEventListener() {} },
      addEventListener() {}
    };
    ctx.window = ctx;
    ctx.SUMenu = { hasLogin: () => o.login !== false, loadAuth: () => Promise.resolve() };
    ctx.SUAuth = { STATUS: { OK: 'ok' }, check: () => Promise.resolve({ status: 'ok', role: o.role }),
      client: () => ({ rpc: (nm) => { calls.push(nm); return Promise.resolve({ data: { ok: true, ver: 1, today: '2026-12-16', total: 5, none: 2, nofam: 1 } }); } }) };
    vm.createContext(ctx);
    vm.runInContext(read('fam-contact-calc.js'), ctx);
    vm.runInContext(read('su-tile-badge.js'), ctx);
    vm.runInContext(read('su-fam-order-badge.js'), ctx);
    ctx.SUFamOrderBadge.start(root); await tick(8);
    const ok = want ? calls.join() === 'res_fam_order_count' && kids.length === 1 && kids[0].className === 'fodue' && /2人/.test(kids[0].textContent)
      : calls.length === 0 && kids.length === 0;
    t(name + (want ? ': 人数だけの口を1回聞き、.due の無い札を1枚出す' : ': 聞かない・出さない'), ok, { calls, kids });
  }
  say('\n合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => { say('例外: ' + (e && e.stack)); process.exit(1); });
