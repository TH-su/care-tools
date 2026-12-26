#!/usr/bin/env node
/* 公開（pages.yml）が、試験に合格した版を配ってよいかを決める（2026-12-26 本人指示「公開の順番待ちの直し」）。
 *
 *   取り込みが続くと、試験が終わる頃には main が先へ進んでいて、「今の main の先頭の版だけ配る」守りで
 *   公開が見送られ続けていた（2026-12-26 に3回続けて見送り・約35分）。
 *   守りの目的は「古い版で上書きしない」なので、比べる相手を main の先頭から「今配っている版」に変える。
 *
 *   配る: 試験した版が main の先頭 ／ 試験した版が main の先頭より前の版（main の上の版）で、今配っている版より後
 *   配らない: 今配っている版と同じ・それより前・枝が分かれている ／ 今配っている版が分からない ／ main の上に無い版 ／
 *             main の先頭が読めない（手動の配信の時だけは、今までどおり配る）
 *
 *   今配っている版は、「公開」の実行の題（run-name の「公開 <コミットの番号>」）で知る: 「配る」の段が成功した
 *   いちばん新しい実行の題の番号（pages.yml が GitHub の実行の記録から読む。公開サイトの控えには頼らない）。
 *   前後は GitHub の比べる口（compare）の status で知る:
 *     cmp = 今配っている版...試験した版（ahead＝試験した版が後）
 *     anc = 試験した版...main の先頭（ahead＝試験した版は main の先頭より前の、main の上の版）
 *
 *   使い方（pages.yml から）: node check/pages-go.mjs --got <sha> --head <sha か空> --deployed <sha か空> --cmp <status か空> --anc <status か空> --manual <1 か空>
 *   出力: 1行目が go=1 か go=0、2行目が理由（人が読む文）。 */
const SHA = /^[0-9a-f]{40}$/;

export function decide(o) {
  const got = String(o.got || ''), head = String(o.head || '').trim(), dep = String(o.deployed || '').trim();
  const cmp = String(o.cmp || '').trim(), anc = String(o.anc || '').trim(), manual = String(o.manual || '') === '1';
  if (!SHA.test(got)) return { go: false, why: '試験した版が分からないので配りません' };
  if (!head) return manual ? { go: true, why: 'main の先頭が読めませんが、手動の配信なので配ります' }
    : { go: false, why: 'main の先頭が読めないので配りません（後の版の試験が成功した時に配られます）' };
  if (head === got) return { go: true, why: '試験した版は main の先頭です' };
  if (anc !== 'ahead') return { go: false, why: '試験した版は main の上の版ではないので配りません' };
  if (!SHA.test(dep)) return { go: false, why: '今配っている版が分からないので、main の先頭でない版は配りません（後の版の試験が成功した時に配られます）' };
  if (dep === got) return { go: false, why: 'この版はもう配っています' };
  if (cmp === 'ahead') return { go: true, why: '試験した版は main の先頭ではありませんが、今配っている版より後なので配ります' };
  return { go: false, why: '試験した版は今配っている版より後ではないので配りません（古い版で上書きしない）' };
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const a = {}; for (let i = 2; i < process.argv.length; i += 2) a[String(process.argv[i]).replace(/^--/, '')] = process.argv[i + 1] || '';
  const r = decide(a);
  process.stdout.write('go=' + (r.go ? '1' : '0') + '\n' + r.why + '\n');
}
