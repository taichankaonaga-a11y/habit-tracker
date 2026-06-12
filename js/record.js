// record.html（本人用・記録ページ）のページロジック。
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

  var state = { habits: [], records: [], settings: {} };
  var today = Streak.todayJST();
  var timer = HabitTimer.create("ht_timer_start");
  var TIMER_HABIT_KEY = "ht_timer_habit"; // どの習慣のタイマーかをリロード越しに覚える
  var expandedNotes = {}; // habitId -> メモ欄をひらいているか（再描画後も維持）

  function showError(message) {
    var box = $("error");
    box.textContent = message;
    box.classList.remove("hidden");
    setTimeout(function () { box.classList.add("hidden"); }, 6000);
  }

  // ---- データ加工 ----

  function doneDatesByHabit(records) {
    var map = {};
    records.forEach(function (r) {
      if (r.type === "habit" && r.done && r.habitId) {
        (map[r.habitId] = map[r.habitId] || []).push(r.date);
      }
    });
    return map;
  }

  function featuredHabit() {
    return state.habits.find(function (h) { return h.featured; }) || state.habits[0] || null;
  }

  function todayRecord(habitId) {
    return state.records.find(function (r) {
      return r.type === "habit" && r.date === today && r.habitId === habitId;
    }) || null;
  }

  // 保存結果をローカルの state に反映する（id一致 or 同日同習慣で置き換え）
  function upsertLocal(rec) {
    for (var i = 0; i < state.records.length; i++) {
      var r = state.records[i];
      if (r.id === rec.id || (r.date === rec.date && r.type === rec.type && r.habitId === rec.habitId)) {
        state.records[i] = rec;
        return;
      }
    }
    state.records.push(rec);
  }

  // ---- 描画 ----

  // 上部の大タイトル: カスタムタイトル > メイン習慣名 の優先で表示
  function heroTitle() {
    var f = featuredHabit();
    return (state.settings && state.settings.appTitle) || (f ? f.name : "") || "習慣を登録しよう";
  }

  function renderHero() {
    var f = featuredHabit();
    var dates = f ? (doneDatesByHabit(state.records)[f.id] || []) : [];
    $("hero-habit-name").textContent = heroTitle();
    $("hero-day-count").textContent = f ? Streak.calcStreak(dates, today) : 0;
    $("hero-date").textContent = Streak.formatDateLabel(today);
  }

  function renderHabits() {
    var list = $("habit-list");
    list.textContent = "";
    var byHabit = doneDatesByHabit(state.records);

    state.habits.forEach(function (h) {
      var rec = todayRecord(h.id);
      var done = !!(rec && rec.done);
      var li = el("li", "habit-row expandable" + (h.featured ? " featured" : "") + (expandedNotes[h.id] ? " note-open" : ""));

      var label = el("label", "habit-check-label");
      var cb = document.createElement("input");
      cb.type = "checkbox";
      cb.className = "habit-check";
      cb.checked = done;
      cb.addEventListener("change", function () { onToggle(h, cb); });
      label.appendChild(cb);
      li.appendChild(label);

      // 名前部分（チェックボックス・ボタン以外の行タップでメモ欄が開閉する）
      li.appendChild(el("span", "habit-name", h.name));
      if (rec && rec.note) li.appendChild(el("span", "habit-note-indicator", "📝"));
      li.addEventListener("click", function (e) {
        if (e.target.closest("button, input, label")) return;
        toggleNote(h.id);
      });

      li.appendChild(el("span", "habit-streak", "🔥 " + Streak.calcStreak(byHabit[h.id] || [], today) + "日"));
      if (rec && rec.durationSec) {
        li.appendChild(el("span", "habit-duration", Streak.formatDuration(rec.durationSec)));
      }

      var timerBtn = el("button", "habit-timer-btn", "⏱");
      timerBtn.title = "タイマー";
      timerBtn.addEventListener("click", function () { onStartTimer(h); });
      li.appendChild(timerBtn);

      var featBtn = el("button", "habit-featured-btn", h.featured ? "★" : "☆");
      featBtn.title = "メイン表示にする";
      featBtn.addEventListener("click", function () { onFeature(h); });
      li.appendChild(featBtn);

      var delBtn = el("button", "habit-delete-btn", "✕");
      delBtn.title = "削除";
      delBtn.addEventListener("click", function () { onDelete(h); });
      li.appendChild(delBtn);

      list.appendChild(li);

      // 習慣ごとのメモ欄（行タップで開閉。Records の Note に保存）
      var noteLi = el("li", "habit-note-row" + (expandedNotes[h.id] ? "" : " hidden"));
      noteLi.setAttribute("data-habit-id", h.id);
      var ta = document.createElement("textarea");
      ta.className = "habit-note-input";
      ta.rows = 2;
      ta.placeholder = "「" + h.name + "」の今日のメモ…";
      ta.value = (rec && rec.note) || "";
      noteLi.appendChild(ta);
      var actions = el("div", "habit-note-actions");
      var noteSave = el("button", "habit-note-save", "メモを保存");
      var noteStatus = el("span", "habit-note-status", "");
      noteSave.addEventListener("click", function () { onSaveHabitNote(h, ta, noteStatus); });
      actions.appendChild(noteSave);
      actions.appendChild(noteStatus);
      noteLi.appendChild(actions);
      list.appendChild(noteLi);
    });

    $("preset-section").classList.toggle("hidden", state.habits.length > 0);
  }

  function renderHistory() {
    var list = $("history-list");
    list.textContent = "";
    var names = {};
    state.habits.forEach(function (h) { names[h.id] = h.name; });

    var byDate = {};
    var dates = [];
    state.records.forEach(function (r) {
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

  function renderPresets() {
    var box = $("preset-buttons");
    box.textContent = "";
    (CONFIG.PRESET_HABITS || []).forEach(function (name) {
      var b = el("button", "preset-btn", "＋ " + name);
      b.addEventListener("click", function () { onAddHabit(name); });
      box.appendChild(b);
    });
  }

  function renderAll() {
    renderHero();
    renderHabits();
    renderHistory();
  }

  // ---- 操作 ----

  function toggleNote(id) {
    expandedNotes[id] = !expandedNotes[id];
    var noteRow = document.querySelector('.habit-note-row[data-habit-id="' + id + '"]');
    if (!noteRow) return;
    noteRow.classList.toggle("hidden", !expandedNotes[id]);
    if (noteRow.previousElementSibling) {
      noteRow.previousElementSibling.classList.toggle("note-open", !!expandedNotes[id]);
    }
    if (expandedNotes[id]) noteRow.querySelector("textarea").focus();
  }

  async function onSaveHabitNote(h, ta, status) {
    status.textContent = "保存中…";
    try {
      var rec = await API.saveRecord({ date: today, type: "habit", habitId: h.id, note: ta.value });
      upsertLocal(rec);
      renderHistory(); // 全再描画すると入力中の他のメモが消えるため、履歴のみ更新
      status.textContent = "保存しました ✓";
      setTimeout(function () { status.textContent = ""; }, 3000);
    } catch (e) {
      status.textContent = "";
      showError(e.message);
    }
  }

  async function onSaveTitle() {
    var value = $("title-input").value.trim();
    try {
      await API.saveSetting("appTitle", value);
      state.settings.appTitle = value;
      $("title-edit-row").classList.add("hidden");
      renderHero();
    } catch (e) {
      showError(e.message);
    }
  }

  async function onToggle(h, cb) {
    var checked = cb.checked;
    cb.disabled = true;
    try {
      var rec = await API.saveRecord({ date: today, type: "habit", habitId: h.id, done: checked });
      upsertLocal(rec);
      renderAll();
    } catch (e) {
      cb.checked = !checked;
      cb.disabled = false;
      showError(e.message);
    }
  }

  function timerHabitInfo() {
    try { return JSON.parse(localStorage.getItem(TIMER_HABIT_KEY)); } catch (e) { return null; }
  }

  function onStartTimer(h) {
    if (timer.isRunning()) {
      showError("タイマーは既に動作中です。先に停止してください。");
      return;
    }
    try { localStorage.setItem(TIMER_HABIT_KEY, JSON.stringify({ id: h.id, name: h.name })); } catch (e) {}
    timer.start();
    showTimerPanel(h.name);
  }

  function showTimerPanel(name) {
    $("timer-habit-name").textContent = name || "";
    $("timer-display").textContent = HabitTimer.format(timer.getElapsedSec());
    timer.onTick(function (sec) {
      $("timer-display").textContent = HabitTimer.format(sec);
    });
    $("timer-panel").classList.remove("hidden");
  }

  function hideTimerPanel() {
    $("timer-panel").classList.add("hidden");
    try { localStorage.removeItem(TIMER_HABIT_KEY); } catch (e) {}
  }

  async function onStopTimer() {
    var info = timerHabitInfo();
    var sec = timer.stop();
    hideTimerPanel();
    if (!info) return;
    var existing = todayRecord(info.id);
    var total = ((existing && existing.durationSec) || 0) + sec;
    try {
      var rec = await API.saveRecord({
        date: today, type: "habit", habitId: info.id, done: true, durationSec: total
      });
      upsertLocal(rec);
      renderAll();
    } catch (e) {
      showError(e.message);
    }
  }

  async function onFeature(h) {
    try {
      await API.setFeatured(h.id);
      state.habits.forEach(function (x) { x.featured = (x.id === h.id); });
      renderAll();
    } catch (e) {
      showError(e.message);
    }
  }

  async function onDelete(h) {
    if (!confirm("「" + h.name + "」を削除しますか？（過去の記録は残ります）")) return;
    try {
      await API.archiveHabit(h.id);
      state.habits = state.habits.filter(function (x) { return x.id !== h.id; });
      renderAll();
    } catch (e) {
      showError(e.message);
    }
  }

  async function onAddHabit(name) {
    name = (name || "").trim();
    if (!name) return;
    try {
      var habit = await API.addHabit(name);
      state.habits.push(habit);
      $("add-habit-input").value = "";
      renderAll();
    } catch (e) {
      showError(e.message);
    }
  }

  async function onSaveJournal() {
    var status = $("journal-status");
    status.textContent = "保存中…";
    try {
      var rec = await API.saveRecord({ date: today, type: "journal", note: $("journal-text").value });
      upsertLocal(rec);
      renderHistory();
      status.textContent = "保存しました ✓";
      setTimeout(function () { status.textContent = ""; }, 3000);
    } catch (e) {
      status.textContent = "";
      showError(e.message);
    }
  }

  function onShare() {
    var f = featuredHabit();
    var byHabit = doneDatesByHabit(state.records);
    var canvas = ShareImage.generate({
      dayCount: f ? Streak.calcStreak(byHabit[f.id] || [], today) : 0,
      habitName: heroTitle(),
      dateLabel: Streak.formatDateDot(today),
      items: state.habits.map(function (h) {
        var rec = todayRecord(h.id);
        return { name: h.name, done: !!(rec && rec.done) };
      }),
      ownerName: CONFIG.OWNER_NAME
    });
    ShareImage.download(canvas, "habit-" + today + ".png");
  }

  // ---- 起動 ----

  async function start() {
    $("loading").classList.remove("hidden");
    try {
      var data = await API.fetchData();
      state.habits = data.habits;
      state.records = data.records;
      state.settings = data.settings || {};
      renderAll();
      var j = state.records.find(function (r) { return r.type === "journal" && r.date === today; });
      if (j) $("journal-text").value = j.note || "";

      // 動作中タイマーの復帰（リロードしても継続）
      if (timer.isRunning()) {
        var info = timerHabitInfo();
        showTimerPanel(info ? info.name : "");
        timer.resume();
      }
    } catch (e) {
      showError(e.message || String(e));
    } finally {
      $("loading").classList.add("hidden");
    }
  }

  function main() {
    renderPresets();

    $("pass-save-btn").addEventListener("click", function () {
      var v = $("pass-input").value.trim();
      if (!v) return;
      API.setPass(v);
      $("pass-section").classList.add("hidden");
      start();
    });
    $("add-habit-btn").addEventListener("click", function () { onAddHabit($("add-habit-input").value); });
    $("add-habit-input").addEventListener("keydown", function (e) {
      if (e.key === "Enter") onAddHabit($("add-habit-input").value);
    });
    $("timer-stop-btn").addEventListener("click", onStopTimer);
    $("timer-cancel-btn").addEventListener("click", function () {
      timer.cancel();
      hideTimerPanel();
    });
    $("journal-save-btn").addEventListener("click", onSaveJournal);
    $("share-btn").addEventListener("click", onShare);
    $("title-edit-btn").addEventListener("click", function () {
      var row = $("title-edit-row");
      row.classList.toggle("hidden");
      if (!row.classList.contains("hidden")) {
        $("title-input").value = (state.settings && state.settings.appTitle) || "";
        $("title-input").focus();
      }
    });
    $("title-save-btn").addEventListener("click", onSaveTitle);
    $("title-input").addEventListener("keydown", function (e) {
      if (e.key === "Enter") onSaveTitle();
    });

    // Workerモードで合言葉が未設定なら、まず入力してもらう
    if (!API.isMock && !API.hasPass()) {
      $("loading").classList.add("hidden");
      $("pass-section").classList.remove("hidden");
      return;
    }
    start();
  }

  main();
})();
