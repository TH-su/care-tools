/* 業務画面が外部の AI へ送るモデル名（2026-12-22 本人指示「業務画面も5.6へ上げて」）
   実行: node check/unit/ai_model_names_test.js
   守りたいこと:
     1. 画面が送るモデル名は claude-opus-5-6 と claude-sonnet-5-6 だけ（中継 su-ai の許可の一覧にある名前）
     2. 端末に残っている前のモデル名は、同じ段の新しいモデルとして読む（軽い方を選んでいた端末を高い方へ変えない）
     3. 途中で終わった答え（断り・出力の形に合わない・上限切れ）は、JSON として読めても使わない
   ★文はすべて架空。外へはつながない。 */
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const TP = read('training-plan.html');
const OK = ['claude-opus-5-6', 'claude-sonnet-5-6'];

console.log('1. 送るモデル名');
{
  const files = ['training-plan.html', 'ho-sum-calc.js', 'resident-master-detail.js', 'shadow-check.js'];
  const sent = [];
  files.forEach((f) => {
    const s = read(f).replace(/var AI_MODEL_OLD = \{[^}]*\};/, '').replace(/function aiModel\(\) \{[\s\S]*?\n\}/, '');
    (s.match(/'claude-[a-z0-9-]+'/g) || []).forEach((m) => sent.push(f + ' ' + m.slice(1, -1)));
  });
  t('画面のコードにあるモデル名は 5.6 の2つだけ（前の名前の読み替えの表を除く）', sent.length > 0 && sent.every((x) => OK.includes(x.split(' ')[1])), sent.filter((x) => !OK.includes(x.split(' ')[1])));
  t('計画書の選べるモデルは 5.6 の2つ・既定は Opus 5.6', /var AI_MODELS = \['claude-opus-5-6', 'claude-sonnet-5-6'\];/.test(TP));
  t('設定の窓の選択肢も同じ2つ', /<option value="claude-opus-5-6">/.test(TP) && /<option value="claude-sonnet-5-6">/.test(TP) && (TP.match(/<option value="claude-/g) || []).length === 2);
  t('一括作成は Sonnet 5.6', /var BATCH_AI_MODEL = 'claude-sonnet-5-6';/.test(TP));
  t('申送の AI要約・薬効の下書き・中継の試し送りは Sonnet 5.6', /var MODEL = 'claude-sonnet-5-6';/.test(read('ho-sum-calc.js')) && /var MD_AI_MODEL='claude-sonnet-5-6';/.test(read('resident-master-detail.js')) && /model: 'claude-sonnet-5-6', max_tokens: 16/.test(read('shadow-check.js')));
}

console.log('2. 端末に残っている前のモデル名');
{
  const pick = (re) => { const m = TP.match(re); if (!m) throw new Error('見つからない: ' + re); return m[0]; };
  const code = [pick(/function lsGet\(key, allow, def\) \{[\s\S]*?\n\}/), pick(/var AI_MODELS = [^\n]*/), pick(/var AI_MODEL_OLD = [^\n]*/), pick(/function aiModel\(\) \{[\s\S]*?\n\}/)].join('\n');
  const run = (stored) => {
    const ctx = { LS: { aiModel: 'tp_ai_model' }, localStorage: { getItem: (k) => (k === 'tp_ai_model' ? stored : null) } };
    vm.createContext(ctx); vm.runInContext(code, ctx);
    return vm.runInContext('aiModel()', ctx);
  };
  t('何も残っていない端末は既定（Opus 5.6）', run(null) === 'claude-opus-5-6');
  t('前の Opus を選んでいた端末は Opus 5.6', run('claude-opus-5') === 'claude-opus-5-6');
  t('前の軽い方（Sonnet）を選んでいた端末は Sonnet 5.6（高い方へ変えない）', run('claude-sonnet-5') === 'claude-sonnet-5-6');
  t('新しい名前はそのまま', run('claude-sonnet-5-6') === 'claude-sonnet-5-6' && run('claude-opus-5-6') === 'claude-opus-5-6');
  t('知らない名前は既定', run('claude-opus-9') === 'claude-opus-5-6' && run('') === 'claude-opus-5-6');
  const ctx2 = { LS: { aiModel: 'k' }, localStorage: { getItem() { throw new Error('x'); } } };
  vm.createContext(ctx2); vm.runInContext(code, ctx2);
  t('端末の控えを読めない時も既定で動く', vm.runInContext('aiModel()', ctx2) === 'claude-opus-5-6');
}

console.log('3. 途中で終わった答え');
{
  const m = TP.match(/function aiParse\(j\) \{[\s\S]*?\n\}/);
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext('function s_(v) { return v == null ? "" : String(v); }\n' + m[0], ctx);
  const why = (j) => { ctx.j = j; try { vm.runInContext('aiParse(j)', ctx); return 'ok'; } catch (e) { return String(e && e.message); } };
  const good = [{ type: 'text', text: '{"plan":{}}' }];
  t('ふつうの答えは読む', why({ stop_reason: 'end_turn', content: good }) === 'ok');
  t('考えた跡の塊が先にあっても本文を読む', why({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }].concat(good) }) === 'ok');
  t('断りは AI_REFUSAL', why({ stop_reason: 'refusal', content: good }) === 'AI_REFUSAL');
  t('出力の形に合わないまま終わった答えは、読めても使わない', why({ stop_reason: 'schema_enforcement_failed', content: good }) === 'AI_BAD_JSON');
  t('上限で切れた答えは、読めても使わない', why({ stop_reason: 'max_tokens', content: good }) === 'AI_BAD_JSON');
}

console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
