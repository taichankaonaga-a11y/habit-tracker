// アプリ設定。トークンや合言葉は絶対にこのファイル（リポジトリ）に書かないこと。
window.CONFIG = {
  // Cloudflare Worker のURL（例: "https://habit-tracker.xxxx.workers.dev"）
  // 空文字のままだと localStorage に保存するモックモードで動作する（デプロイ前の動作確認用）
  WORKER_URL: "https://winter-mountain-8898.taichankaonaga.workers.dev",

  OWNER_NAME: "Taichiro",

  // 習慣が1つもないときに record.html に表示されるプリセット
  PRESET_HABITS: ["英語日記", "単語学習", "シャドーイング", "筋トレ", "ギター練習"],

  // 公開ページで遡って表示する日数
  HISTORY_DAYS: 60
};
