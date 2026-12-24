# Origin メッセージ端末承認（初回限定試用）

本手順は管理者だけが実行する。ボード全体のログイン導入とは別の暫定手段。患者情報・機密情報を保存しない。

## 前提

- 最新の開発PRの検査・独立レビューが完了していること。候補Rulesを実際の本番Rulesと合成し、既存業務への影響もEmulatorで確認する。
- 管理用端末の作業ディレクトリで `npm ci` を実行する。
- Firebase Admin SDKが対象プロジェクトで認証管理とRTDBを操作できるADC（Application Default Credentials）を使用する。必要な資格情報はOSのローカル環境または安全な秘密管理機構から参照し、Git・Chat・ブラウザに貼り付けない。Firebase CLIへのログインだけでAdmin SDKの資格情報が利用可能とは限らない。
- 管理操作は一人ずつ実施する。別の管理者が同時に名簿や端末紐付けを手動変更しない。
- この管理ツールの本番対象は task-kanri-2ad16 に固定。検証用は demo-task-kanri-messaging とローカルEmulatorの組み合わせに限定する。

## 操作

1. 管理者が本人と現在の表示利用者名を別経路で確認する。端末承認情報はメッセージ画面の未承認時に表示される。UIDを知るだけでは本人確認にはならない。
2. 新規利用者の初回だけ `node security/messaging-device-admin.mjs new-person-id` で不変personIdを作る。同一人物の別端末には同じpersonIdを使う。
3. 下記のコマンドを **--apply を付けずに** 実行し、対象プロジェクト・状態と変更予定を確認する。問題がなければ同じコマンドに --apply を追加する。例の ROOM、PERSON、NAME、UID は確認済みの値へ置換する。

```powershell
node security/messaging-device-admin.mjs register-person --project task-kanri-2ad16 --room "ROOM" --person "PERSON" --name "NAME"
node security/messaging-device-admin.mjs approve-device --project task-kanri-2ad16 --room "ROOM" --person "PERSON" --name "NAME" --uid "UID"
node security/messaging-device-admin.mjs revoke-device --project task-kanri-2ad16 --room "ROOM" --person "PERSON" --uid "UID"
```

登録済みの表示名・personIdの変更、別人への端末付け替えは拒否する。失効した同一端末を再承認する場合だけ --reactivate を明示する。失効は端末紐付けを残して approved/active を false にする。他の端末・既存会話・旧roomsは変更しない。取得済みメッセージや画面キャプチャを回収することはできない。

## 検証・残工程

実際の本番Rules、秘密情報、Edge Functionの配備と外部JWT検証、二端末間の送受信確認が必要。未読の監視は初回のメッセージ起動・承認後、業務管理ボードを開いている間、最大100会話・同時4リクエスト。招待の発見はボード表示中60秒間隔の一覧更新で行う。メッセージ画面を閉じると本文・履歴の取得を停止し、未読通知だけを継続する。ブラウザを閉じた状態のプッシュ通知・上限超過会話の全数集計は未対応。機能無効のVer.676候補の段階では、実運用者の承認・配備・公開を行っていない。

## 正式ログイン移行時の既存 personId 引継ぎ

既存利用者を正式ログインへ移す場合、**新しい personId は発行しない**。メッセージ履歴、会話所属、個人設定、既読、添付台帳は personId を基準に保持されているため、既存の personId を正式アカウントの UID に対応付ける。

1. 管理者が別経路で本人、正式アカウントの Firebase UID、対象ルームの承認済み boardAccess、既存の personId を確認する。UID や表示名が一致するだけでは本人確認としない。
2. 既存の personId と roster の表示名を使い、新しい正式アカウント UID に対して `approve-device` を実行する。最初は必ず dry-run とし、対象ルーム・personId・UID・表示名を読み戻してから `--apply` する。
3. boardAccess、messagingAccess、messagingRoster の表示名が完全一致しない場合は作業を止める。移行の総合照合（messagingIdentity）は、引き継ぎ漏れ・別人への対応付け・既存の登録、名簿、履歴の変更を検出する。表示名の自動変更、personId の再発行、履歴のコピーで合わせない。
4. 正式ログインで会話一覧・過去履歴・添付参照を確認してから、旧匿名 UID を使う端末が残っていないか確認する。必要な端末の移行・確認が終わった後に限り、旧 UID を個別に `revoke-device` する。
5. 正式ログイン候補の Rules/API は匿名 UID を拒否する。旧匿名 binding が残っていても正式ログイン候補で利用可能になるわけではない。旧 binding はロールバック判断が終わるまで保持し、削除・別人への再割当てはしない。

この手順は候補環境向けの運用設計であり、本番 UID の登録・失効や Rules/API の配備を許可するものではない。実データのバックアップ、隔離環境での復元確認、正式な切替承認が完了するまでは本番作業を行わない。

## 緊急停止

管理者が停止・復元を行う場合は、先に [メッセージ運用手順](messaging-operations.md#4-緊急停止バックアップ復元) の中央停止と処理終了確認を行う。通常の端末失効は対象UIDだけに適用する。
