// 日付・継続日数の計算（すべて日本時間 Asia/Tokyo 基準の "YYYY-MM-DD" 文字列で扱う）
// 純粋関数のみ。Node でも読み込めるようにしてあり、単体テストできる。
(function (global) {
  "use strict";

  var WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

  // 今日の日付を日本時間で "YYYY-MM-DD" として返す
  // （sv-SE ロケールは ISO 形式 YYYY-MM-DD で日付を出力する）
  function todayJST(now) {
    return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(now || new Date());
  }

  // "YYYY-MM-DD" に n 日（負も可）足した日付文字列を返す。UTC計算なのでDSTの影響を受けない
  function addDays(dateStr, n) {
    var p = dateStr.split("-").map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + n));
    return d.toISOString().slice(0, 10);
  }

  // doneDates: チェック済み日付("YYYY-MM-DD")の配列（重複・順不同OK）
  // today までの連続日数を返す。今日が未チェックの場合は昨日までの連続を返す
  // （= 今日まだ記録していなくても継続は途切れていない扱い）
  function calcStreak(doneDates, today) {
    var set = new Set(doneDates);
    var d = set.has(today) ? today : addDays(today, -1);
    var count = 0;
    while (set.has(d)) {
      count += 1;
      d = addDays(d, -1);
    }
    return count;
  }

  function weekdayJa(dateStr) {
    var p = dateStr.split("-").map(Number);
    return WEEKDAYS[new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay()];
  }

  // "2026-06-10" -> "2026-06-10（水）"
  function formatDateLabel(dateStr) {
    return dateStr + "（" + weekdayJa(dateStr) + "）";
  }

  // "2026-06-10" -> "2026.06.10"（シェア画像用）
  function formatDateDot(dateStr) {
    return dateStr.replace(/-/g, ".");
  }

  // 秒数 -> "25分" / "1時間5分" / "1分未満"
  function formatDuration(sec) {
    if (!sec || sec < 0) return "";
    if (sec < 60) return "1分未満";
    var min = Math.round(sec / 60);
    if (min < 60) return min + "分";
    return Math.floor(min / 60) + "時間" + (min % 60 ? (min % 60) + "分" : "");
  }

  var Streak = {
    todayJST: todayJST,
    addDays: addDays,
    calcStreak: calcStreak,
    weekdayJa: weekdayJa,
    formatDateLabel: formatDateLabel,
    formatDateDot: formatDateDot,
    formatDuration: formatDuration
  };

  if (typeof module !== "undefined" && module.exports) module.exports = Streak;
  global.Streak = Streak;
})(typeof window !== "undefined" ? window : globalThis);
