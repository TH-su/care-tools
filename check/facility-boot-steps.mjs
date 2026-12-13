/* check/facility-boot-steps.mjs — 施設の導入の段の一覧（2026-12-09 新設・本人指示「手順書と通しの試験の手順を一致させる」）
 * 読むのは 架空の2施設目の通しの試験（check/facility_boot_e2e.mjs）と、手順書・チェック表と比べる試験（check/unit/facility_onboarding_docs_test.js）。
 * 画面を開く表ではない（全画面の表は facility-swap.mjs の PAGES・EXTRA_PAGES）。files は手順書のその手順に書いてあるべき画面・ファイル。
 */
import * as F from './fixtures/flow.mjs';

/* 導入の段の一覧
   docs/施設の導入手順書.md の手順の印（<!-- boot-step: id -->）と docs/施設の導入チェック表.md の行の印（<!-- boot-check: id -->）は、
   この一覧と同じ id・同じ順に並ぶ（check/unit/facility_onboarding_docs_test.js が両方向で比べる）。
   stage は通しの試験のどの段で通すか（'pre'＝組み立ての確かめ check/unit/facility_boot_test.js・A/B/C＝この試験の段・null＝試験の外で人が確かめる）。
   keys は導入の後の端末（B・C）に入れる端末の控えのうち、その手順で入る物。全部の手順の keys を合わせると、入れる控え（F.storage）とちょうど同じになる
   （seededStorage が確かめる。手順書に無い控えを試験だけが黙って入れないため）。
   cmds・files は手順書のその手順に書いてあるべきコマンドと画面（実在も試験が確かめる）。
   time はその手順にかかる時間の目安（2026-12-13 の架空の3施設目の演習で測った・人の作業は概算）。手順書の「目安:」の行とチェック表の「目安」の列に同じ文で書く。 */
export const BOOT_STEPS = [
  { id: 'profile', title: '施設情報を作る', stage: 'pre', keys: [], cmds: [], time: '30〜60分（概算・値を集めて書く時間）', files: ['facility-profile.sample.json'] },
  { id: 'shape', title: '施設情報の形を確かめる', stage: 'pre', keys: [], cmds: ['node check/facility-secret-check.mjs ~/施設の導入/facility-profile.json', 'node check/facility_boot_e2e.mjs --profile ~/施設の導入/facility-profile.json'], time: '約5分（実測: 形の確かめ 1秒未満・通しの試験 約2分20秒・初めての Mac の準備 約1分10秒）', files: [] },
  { id: 'deploy', title: '施設情報を配る', stage: 'A', keys: [], cmds: [], time: '1〜2時間（概算・当社の作業を待つ時間を含まない）', files: ['.github/workflows/pages.yml', 'check/facility-site/pages.yml'] },
  { id: 'blank', title: '何も入っていない端末で開く', stage: 'A', keys: [], cmds: [], time: '約10分（概算）', files: ['index.html', 'help.html'] },
  { id: 'login', title: 'ログインと使える人', stage: 'B', keys: ['sb-jhbernqawjrzqwrmqrih-auth-token'], cmds: [], time: '約30分（概算・当社が SQL を流すのを待つ時間を含まない）', files: ['login.html', 'accounts.html', 'app-access.html'] },
  { id: 'device', title: '端末の用途を決めて端末を配る', stage: 'B', keys: ['su_device_role'], cmds: [], time: '1台につき約5分（概算）', files: ['app-access.html', 'enroll.html'] },
  { id: 'connect', title: '接続先をつなぐ', stage: 'B', keys: ['rmaster_cfg', 'su_sync_common', 'ws_settings', 'su_backend_flags', 'su_facility_profile_v1'], cmds: [], time: '約30分（概算・接続先の値を当社から受け取った後）', files: ['connection-settings.html', 'su-backend.json', 'shift-app.html'] },
  { id: 'roster', title: '入居者と職員を入れる', stage: 'B', keys: [], cmds: [], time: '入居者1人につき約5分＋職員の CSV に約30分（概算・入居者20名なら約2時間10分）', files: ['resident-master.html', 'staff-master.html', 'care-schedule.html'] },
  { id: 'screens', title: '施設情報が画面に効いているか確かめる', stage: 'C', keys: [], cmds: [], time: '約20分（概算）', files: ['daycare-roster.html', 'care-schedule.html', 'facesheet.html', 'resident-master.html', 'index.html'] },
  { id: 'week', title: '最初の1週間の見張り', stage: null, keys: [], cmds: [], time: '1日約15分×7日（概算）', files: ['shadow-check.html', 'unsent.html', 'perf-report.html', 'accounts.html'] },
];
/* 導入の後の端末に入れる控え。手順の keys に無い控えがあれば止める（試験だけが黙って前提を足さないため） */
export function seededStorage() {
  const s = F.storage('office');
  const listed = new Set(BOOT_STEPS.flatMap((x) => x.keys));
  const extra = Object.keys(s).filter((k) => !listed.has(k));
  const missing = [...listed].filter((k) => !Object.prototype.hasOwnProperty.call(s, k));
  if (extra.length || missing.length) throw new Error('導入の段の一覧（BOOT_STEPS の keys）と端末に入れる控えが合いません: 一覧に無い ' + extra.join(',') + ' ／ 入れていない ' + missing.join(','));
  return s;
}
