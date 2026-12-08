# 測定機器台帳

測定機器・標準器・試験機器の台帳を管理するツール。HTML・CSS・JavaScript だけで動き、データはブラウザの IndexedDB に保存する。

## 使い方

1. `index.html` をダブルクリックし、Edge で開く（サーバー・ビルドは不要）
2. 左のアイコン列の <b>サンプルデータ</b>（フラスコ）を開き、サンプルを読み込んで動きを確かめる
3. 試し終わったら同じパネルの「サンプルだけを消す」で消す（自分で登録したデータは残る）

詳しい操作は画面左下の <b>?</b>（取扱説明書、F1）を参照。

> **注意**：データはその PC のそのブラウザの中だけに保存されます。ほかの PC とは共有されず、ブラウザの閲覧データを消すと台帳も消えます。バックアップ（フロッピーのアイコン）から定期的に JSON に書き出してください。

## 画面の構成（レイアウト案 B「設置先ナビ」を採用）

| 領域 | 内容 |
|---|---|
| 上部バー | 検索（範囲：この設置先／すべて）、主ボタン「〇〇 に登録する」 |
| アイコン列 | 絞り込み・表示・分類と設置先・サンプルデータ・バックアップ・取扱説明書。パネルは最初は閉じている |
| 設置先 | 部 › 課 › ライン の木。配下を含む個体数、期限切れ・期限間近の件数 |
| 台帳 | 状態の件数ボタン（押すと絞り込み）、構成を開閉できる表 |
| 詳細 | 表に重ねて開く（1600px 以上の画面では並べる）。期限・項目・構成・写真・記録 |

レイアウト 5 案の比較と採用理由は `mockups/評価.md`、各案のモックは `mockups/index.html`。

## データの考え方

- **個体は内部 ID で識別**する。業務上の番号・名称は大分類ごとの「見分け方」で重複を調べる（`js/domain/kindfields.js`）
  - 大分類の共通項目（設定 `kindDefs`）：`{ [大分類]: { fields: [項目], identity: 項目id, scope: 'location'|'global' } }`
    - 組み込み項目 `{ id, builtin: true, label?, format? }`（管理番号・製造番号・型式・メーカー・測定範囲・単位・最小表示量・校正区分・校正会社）。型式〜校正会社は外せない（`KK.kindFields.LOCKED`）
    - 追加した項目 `{ id(=key), label, type, place, format, unit, digits, options }`。値は機器・型式の `props[key]`（分類の項目と同じ）。`KK.catFields(cat)` が「共通の追加項目（使うもの）＋分類の項目」を返す
    - 書式 `format`：`alnum`（半角英数字と記号。全角は保存時・欄を出るときに半角に直す）／`free`
  - 既定：測定機器＝管理番号・設置先ごと、標準器＝標準器名（`props.stdName`）・全社、試験機器＝製造番号・全社
  - 見分け方の判定は `KK.rules.idSpec(a)`（`{ fid, label, scope: 'location'|'global'|'category', storage }`）。重複は同じ大分類の中で調べる（廃棄は除く）
  - 見分ける項目が空の機器は `KK.rules.missingIdentity` で「〇〇 未入力」の札・件数ボタンを出し、表では製造番号・管理番号を代わりに出す。編集の保存では必須
  - 保管庫では、設置先ごとの大分類に限り、分類の「保管庫での見分け方」（`categories.storageKey`＝共通項目の id）に従う。見分け方と違う項目なら、ラインで見分ける項目は空欄でよく、その項目は同じ分類の中で重複不可（scope `category`）
  - 次の番号の候補：`KK.nextNumber(既存の値, 入力, 前置き)`。末尾の数字・丸数字（①〜㊿）を読み、同じ前置きの最大＋1
- **保管庫**（`js/domain/storage.js`）：全社で 1 か所の固定の設置先（id `loc-storage`、`storage: true`）。削除・付け替え・下への追加はできない。起動時・バックアップの読み込み後に無ければ作る
  - 保管庫に置く機器は保管中。ラインへの割り当てはまとめて行い（`KK.storage.assign`、items は `{ id, value }`）、ラインで見分ける項目（管理番号など）を入れて使用中にする。番号が重なる機器だけを止める
  - 保管庫へ戻すと保管中になり、保管庫では別の項目で見分ける分類はラインで見分ける項目の値を外す
- **校正の記録**（`js/domain/calrec.js`）：校正区分・校正会社・結果は記録ごとに持つ（機器の校正区分は定期校正の区分のまま）
  - 目的 `purpose`：`periodic` 定期校正／`verify` 精度確認（社内校正の機器を突発的に外部へ出すなど）
  - `updatesDue`：期限の起点にするか。定期校正は常に true、精度確認は既定 false（記録ごとに選ぶ）。false の記録は前回校正日・次回期限・標準器の有効性の判定に使わない（`KK.trace.dueCalibrations`）
  - 最新の校正記録が不合格なら札を出す（`KK.calRecord.failOf`）。直前の社内校正と使用標準器を調査の起点として示す
  - 成績書は `attachments.eventId` で記録に結び付ける。記録の入力で作った記録（`source: 'record'`）は消せ、前回校正日を動かしていれば戻す
- **構成（親・子・孫）は一緒に持ち運ぶ単位**（ブロックゲージセットと中のゲージ、試験機と力計など）。校正する側・される側の関係とは別に扱う
  - 子の校正日が空欄なら親の校正日を引き継ぐ。親の状態には構成の中で最も悪い状態を出す
  - 親を移動すると子も一緒に移動する
- **記録は追記していく**（登録・移動・校正・状態変更）。設置先の変更は「移動」として残る
- **分類ごとに項目を定義**する（文字・数値＋単位・選択肢・日付・長い文章）
- **単位と最小表示量（表示桁）**は分類で既定を決め、機器ごとに上書きできる（`null` は分類に従う）
  - 数値は打ったとおりの文字で保存し、表示桁に足りない 0 だけを補う（1 → 1.000）。桁を超えた値は丸めずに残して警告する
  - 単位の選択肢は meta の `units`（'' は単位なし）。利用者が追加できる
  - データの形を変えたときは `js/data/migrate.js` に手順を足す（起動時に 1 回、`schemaVersion` で管理）
- **型式**（`models`）：型番（空欄可）・名称・メーカー・測定範囲（下限・上限の数値）・単位・最小表示量・分類の項目。値は **分類 → 型式 → 機器** の順に決まる（`js/domain/inherit.js`）。今後、校正の測定点も型式ごとに持たせる予定
- **会社**（`companies`）：1 社 1 件。担当者（複数）・電話・URL・認定・追加の項目（meta の `companyFields`）。役割の印は持たず、機器の「メーカー」「校正会社」のどちらの欄に入れたかで役割が決まる
- **共通項目**（`KK.builtinFields`：管理番号・製造番号・型式・メーカー・測定範囲・単位・最小表示量・校正区分・校正会社）は分類ごとに 使う／使わない・表示名を変えられる（`categories.builtins`）。分類の項目と同じ表に並べ、共通項目と同じ名前の項目は足せない
- **分類の項目の「値を決める場所」**（`fields[].place`）：`model` 型式で決める（型式の画面に出し、機器に引き継ぐ）／`asset` 機器ごと
- **引き継ぎ**：メーカーは 機器 → 型式 → 親、校正区分（社内／外部）・校正会社は 機器 → 親 → 分類。外部校正では標準器を記録しない
- **校正に使った標準器（トレーサビリティ）は校正の記録に持たせる**（`events.standards`）。構成（親子）とは別の関係
  - 同じ校正で別のセット（セット全体・中のゲージとも）は使えない
  - 標準器が校正日の時点で有効だったかを、標準器自身の校正記録から判定する（期限切れでも登録はでき、警告を出す）
  - 標準器の詳細から「この標準器で校正した機器」を逆引きできる（標準器に問題が見つかったときの影響確認）
  - 標準器を削除しても、記録には名前の写し（`standardLabels`）が残る

| ストア | 内容 |
|---|---|
| `locations` | 設置先（id, name, parentId, order。保管庫は storage: true） |
| `categories` | 分類（kind, intervalMonths, storageKey, unit, resolution, builtins{項目id: {use, label}}, fields[]。数値の項目は unit・digits を持つ） |
| `assets` | 個体（categoryId, locationId, parentId, mgmtNo, serial, model, maker, lastCalDate, intervalMonths, unit, resolution, modelId, makerId, calType, calibratorId, range, state, props{}, note。null は引き継ぎ） |
| `events` | 記録（assetId, type, date, text, by。校正なら standards[], standardLabels[]。記録の入力で作ったものは source:'record', purpose, calType, calibratorId, calibratorLabel, result, certNo, note, updatesDue, prevLastCalDate） |
| `attachments` | 写真・書類（assetId, name, type, blob。成績書は eventId） |
| `models` | 型式（categoryId, modelNo, name, makerId, range{min,max}, unit, resolution, props{}） |
| `companies` | 会社（name, short, phone, address, url, accreditation, contacts[], props{}） |
| `meta` | 設定（画面の状態、前回の書き出し日、単位の選択肢 `units`、大分類の共通項目 `kindDefs` など） |

サンプルの記録には `sample: true` が付き、これを手がかりにサンプルだけを消す。

## ファイル構成

```
index.html
css/tokens.css       色・余白・文字サイズなどの値（生の値はここだけ）。表示密度 3 段階
css/base.css         骨組み・ボタン・入力・札
css/components.css   設置先・台帳・詳細・窓・メニュー・通知など
js/core/kk.js        名前空間・EventBus・登録簿・小さな道具
js/core/state.js     画面の状態（1 か所で管理、一部はブラウザに保存）
js/data/db.js        IndexedDB の薄い包み（保存先を触るのはここだけ）
js/data/repo.js      保存係。全件をメモリに持ち、書き込みを IndexedDB に反映
js/data/samples.js   サンプルの登録簿と、読み込み・サンプルだけを消す処理
js/data/backup.js    JSON の書き出し・読み込み
js/domain/units.js   単位の選択肢と、数値の表示桁（桁をそろえる・超えたら警告）
js/domain/catalog.js 大分類・項目の型・既定の分類・分類での共通項目の使い方
js/domain/kindfields.js 大分類の共通項目・見分け方・書式・次の番号の候補
js/domain/inherit.js 値の引き継ぎ（分類 → 型式 → 機器、親 → 子）と出どころの札
js/domain/directory.js 会社・型式の候補・その場での登録・使用数・旧い文字の読み取り
js/data/migrate.js   データの移し替え（起動時に 1 回）
js/domain/rules.js   期限・状態・入力検査・保存の手続き（記録の作成）
js/domain/trace.js   トレーサビリティ（選べる標準器・同時に使えない組合せ・校正時点の有効性・逆引き）
js/domain/storage.js 保管庫（固定の設置先・まとめての割り当て・保管庫へ戻す）
js/domain/calrec.js  校正の記録（定期校正・精度確認、期限の扱い、不合格の札）
js/ui/assign.js      ラインに割り当てる窓（割り当て先・機器ごとの番号・止めた理由）
js/ui/kind-editor.js 大分類の共通項目の編集（「分類と項目」の窓の右側）
js/ui/cal-form.js    校正を記録する窓
js/ui/combo.js       打ちながら探せる選択欄（型式・会社。一覧にない名前はその場で登録）
js/ui/master-directory.js 会社・型式の画面と、会社の小窓
js/ui/*.js           画面部品（設置先・台帳・詳細・登録フォーム・マスタ編集・パネル・説明書・共通部品）
js/app.js            起動と組み立て
tests/e2e.js         動作確認スクリプト（本体とは別）
mockups/             レイアウト案 5 案と評価
```

## 機能の足し方

仲間を足すものはすべて登録簿になっており、`register()` を呼ぶだけで追加できる。

| 足したいもの | 登録簿 |
|---|---|
| 表の列 | `KK.columns` |
| 項目の型 | `KK.fieldTypes` |
| 大分類 | `KK.kinds` |
| 共通項目・見分け方 | 画面（分類と項目 › 大分類の「共通項目」）。既定は `KK.kindFields.DEFAULTS` |
| 記録の種類 | `KK.eventTypes` |
| 脇パネル | `KK.panelRegistry` |
| サンプルのパターン | `KK.samplePatterns` |
| 取扱説明書の章 | `KK.helpChapters` |

保存先を IndexedDB からサーバーに変える場合は、`js/data/db.js` と同じ形の関数を用意して差し替える。

## 動作確認

Node.js と Playwright がある環境で次を実行する（主要な作業経路 175 項目を確認）。

```bash
node tests/e2e.js
```

CDN に届かない環境では、`FA_DIR` に `@fortawesome/fontawesome-free` の展開先を指定するとアイコンを差し替えて確認できる。

## 残件

| 内容 | 状態 | 理由・再検討の条件 |
|---|---|---|
| 校正記録の入力画面（測定点ごとの値・許容差・合否、ラインまとめての校正日更新） | separate | 結果・校正会社・成績書の記録（精度確認を含む）は対応済み。測定点ごとの値と、社内校正・外部校正の値の比較はこの画面で作る |
| 保管庫の置き場所 | accepted | 全社で 1 か所（測定機器は 1 人で管理し、ラインに予備を持たせない運用）。課ごとの保管が必要になったら、設置先に保管庫の印を付けられるようにする |
| 見分け方は大分類ごと（分類ごとには変えられない） | accepted | 依頼どおり。分類ごとに変える必要が出たら、分類に見分け方の上書きを持たせる |
| 表の列に追加した共通項目（標準器名以外）を出す | separate | 標準器名は「番号・名称」に出る。ほかの項目を列で見たい要望が出たら、列の登録簿に共通項目から足す |
| 分類の「保管庫での見分け方」の既定 | accepted | 既定の分類のうちマイクロメータ・ノギスだけ製造番号。ほかは分類の画面で変える |
| 帳票（印刷様式） | separate | 様式を受け取ってから作る |
| 標準器と被校正機器の関係（トレーサビリティ） | resolved | 台帳の「前回校正日」の校正に使った標準器として記録。校正記録の入力画面を作るときは同じ events.standards を使う |
| 実施者・承認者 | separate | 後で決める |
| 複数 PC での共有 | separate | 当面は 1 台＋JSON のバックアップ。共有が必要になったら保存先を差し替える |
| 列幅の手動変更 | resolved | 見出しの右端をドラッグ、ダブルクリックで自動に戻す。幅は保存。キーボードでの幅変更は未対応（低頻度のため） |
| 設置先の付け替え（ある課を別の部の下へ移す） | resolved | 設置先の編集の ⇄ から。置いてある機器は一緒に移る（移動の記録は残さない：物の場所は変わらないため） |
| 標準器として選べるのは大分類「標準器」の分類だけ | accepted | 力計などを標準器として使う運用が出てきたら、分類ごとに「標準器として使える」を持たせる |
| 1366px で絞り込みパネル・設置先・詳細を同時に開くと表が約 350px になる | accepted | 状態と番号は見え、詳細に全項目が出る。設置先は ≪ で畳める |
| Edge の実機確認 | blocked | 開発環境は Chromium。Edge も同じエンジンだが、file:// での IndexedDB を実機で確かめてほしい |
