// index.html（公開ビュー）のページロジック。読み取り専用。
// ユーザー入力由来のテキストはすべて textContent で描画する（XSS対策）。
(function () {
  "use strict";

  function $(id) { return document.getElementById(id); }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function showError(message) {
    var box = $("error");
    box.textContent = message;
    box.classList.remove("hidden");
  }

  // ---- データ加工 ----

  // habitId -> チェック済み日付の配列
  function doneDatesByHabit(records) {
    var map = {};
    records.forEach(function (r) {
      if (r.type === "habit" && r.done && r.habitId) {
        (map[r.habitId] = map[r.habitId] || []).push(r.date);
      }
    });
    return map;
  }

  function featuredHabit(habits) {
    return habits.find(function (h) { return h.featured; }) || habits[0] || null;
  }

  function todayRecord(records, habitId, today) {
    return records.find(function (r) {
      return r.type === "habit" && r.date === today && r.habitId === habitId;
    }) || null;
  }

  // ---- 描画 ----

  // 上部の大タイトル: カスタムタイトル > メイン習慣名 の優先で表示
  function heroTitle(habits, settings) {
    var f = featuredHabit(habits);
    return (settings && settings.appTitle) || (f ? f.name : "") || "Habit Tracker";
  }

  function renderHero(habits, records, settings, today) {
    var f = featuredHabit(habits);
    var dates = f ? (doneDatesByHabit(records)[f.id] || []) : [];
    $("hero-habit-name").textContent = heroTitle(habits, settings);
    $("hero-day-count").textContent = f ? Streak.calcStreak(dates, today) : 0;
    $("hero-date").textContent = Streak.formatDateLabel(today);
  }

  function renderToday(habits, records, today) {
    var list = $("habit-list");
    list.textContent = "";
    if (habits.length === 0) {
      list.appendChild(el("li", "empty", "まだ習慣がありません"));
      return;
    }
    var byHabit = doneDatesByHabit(records);
    habits.forEach(function (h) {
      var rec = todayRecord(records, h.id, today);
      var done = !!(rec && rec.done);
      var li = el("li", "habit-row" + (done ? "" : " not-done"));
      li.appendChild(el("span", "habit-status", done ? "✅" : "⬜"));
      li.appendChild(el("span", "habit-name", h.name));
      li.appendChild(el("span", "habit-streak", "🔥 " + Streak.calcStreak(byHabit[h.id] || [], today) + "日"));
      if (rec && rec.durationSec) {
        li.appendChild(el("span", "habit-duration", Streak.formatDuration(rec.durationSec)));
      }
      if (rec && rec.note) {
        var memo = el("span", "habit-note-indicator", "📝");
        memo.title = rec.note;
        li.appendChild(memo);
      }
      list.appendChild(li);
    });
  }

  function renderHistory(habits, records) {
    var list = $("history-list");
    list.textContent = "";
    var names = {};
    habits.forEach(function (h) { names[h.id] = h.name; });

    var byDate = {};
    var dates = [];
    records.forEach(function (r) {
      if (!byDate[r.date]) { byDate[r.date] = []; dates.push(r.date); }
      byDate[r.date].push(r);
    });
    dates.sort().reverse();

    if (dates.length === 0) {
      list.appendChild(el("li", "empty", "まだ記録がありません"));
      return;
    }

    dates.forEach(function (date) {
      var li = el("li", "history-day");
      li.appendChild(el("div", "history-date", Streak.formatDateLabel(date)));
      var items = el("ul", "history-items");
      var note = "";
      byDate[date].forEach(function (r) {
        if (r.type === "journal") {
          if (r.note) note = r.note;
          return;
        }
        var item = el("li", "history-item" + (r.done ? " done" : ""),
          (r.done ? "✅ " : "⬜ ") + (names[r.habitId] || "（削除した習慣）"));
        if (r.durationSec) {
          item.appendChild(document.createTextNode(" "));
          item.appendChild(el("span", "history-dur", Streak.formatDuration(r.durationSec)));
        }
        if (r.note) item.appendChild(el("div", "history-item-note", r.note));
        items.appendChild(item);
      });
      if (items.children.length) li.appendChild(items);
      if (note) li.appendChild(el("p", "history-note", note));
      list.appendChild(li);
    });
  }

  function setupShare(habits, records, settings, today) {
    $("share-btn").addEventListener("click", function () {
      var f = featuredHabit(habits);
      var byHabit = doneDatesByHabit(records);
      var canvas = ShareImage.generate({
        dayCount: f ? Streak.calcStreak(byHabit[f.id] || [], today) : 0,
        habitName: heroTitle(habits, settings),
        dateLabel: Streak.formatDateDot(today),
        items: habits.map(function (h) {
          var rec = todayRecord(records, h.id, today);
          return { name: h.name, done: !!(rec && rec.done) };
        }),
        ownerName: CONFIG.OWNER_NAME
      });
      ShareImage.download(canvas, "habit-" + today + ".png");
    });
  }

  async function main() {
    var today = Streak.todayJST();
    try {
      var data = await API.fetchData();
      var settings = data.settings || {};
      renderHero(data.habits, data.records, settings, today);
      renderToday(data.habits, data.records, today);
      renderHistory(data.habits, data.records);
      setupShare(data.habits, data.records, settings, today);
    } catch (e) {
      showError(e.message || String(e));
    } finally {
      $("loading").classList.add("hidden");
    }
  }

  main();
})();
