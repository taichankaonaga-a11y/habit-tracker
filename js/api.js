// データアクセス層。
// CONFIG.WORKER_URL が設定されていれば Cloudflare Worker（→ Notion）に読み書きし、
// 空の場合は localStorage に保存するモックモードで動く（デプロイ前のローカル確認用）。
//
// データ形式:
//   habit  = { id, name, order, featured }
//   record = { id, date: "YYYY-MM-DD", habitId|null, done, durationSec, note, type: "habit"|"journal" }
(function (global) {
  "use strict";

  var PASS_KEY = "ht_owner_pass";
  var MOCK_KEY = "ht_mock_data";

  function workerUrl() {
    // ローカルでの動作確認用: localStorage に ht_force_mock があれば常にモックモード
    try { if (localStorage.getItem("ht_force_mock")) return ""; } catch (e) {}
    return (global.CONFIG && global.CONFIG.WORKER_URL || "").replace(/\/+$/, "");
  }

  function isMock() {
    return !workerUrl();
  }

  // ---- 合言葉（Workerモードの書き込みに必要。localStorage にのみ保存） ----

  function getPass() {
    try { return localStorage.getItem(PASS_KEY) || ""; } catch (e) { return ""; }
  }
  function setPass(pass) {
    try { localStorage.setItem(PASS_KEY, pass); } catch (e) { /* 保存できない環境では毎回入力 */ }
  }
  function clearPass() {
    try { localStorage.removeItem(PASS_KEY); } catch (e) {}
  }

  // ---- Worker モード ----

  async function call(path, options) {
    options = options || {};
    var headers = { "Content-Type": "application/json" };
    if (options.auth) headers["X-Owner-Pass"] = getPass();
    var res;
    try {
      res = await fetch(workerUrl() + path, {
        method: options.method || "GET",
        headers: headers,
        body: options.body ? JSON.stringify(options.body) : undefined
      });
    } catch (e) {
      throw new Error("サーバーに接続できません。ネットワークか Worker URL を確認してください。");
    }
    if (!res.ok) {
      var msg = "";
      try { msg = (await res.json()).error || ""; } catch (e) {}
      if (res.status === 401) {
        clearPass();
        throw new Error("合言葉が違います。ページを再読み込みして入力し直してください。");
      }
      throw new Error(msg || "サーバーエラー（" + res.status + "）");
    }
    return res.json();
  }

  // ---- モックモード（localStorage） ----

  function mockLoad() {
    var data = { habits: [], records: [], settings: {} };
    try {
      var raw = localStorage.getItem(MOCK_KEY);
      if (raw) data = JSON.parse(raw);
    } catch (e) {}
    if (!data.settings) data.settings = {};
    return data;
  }

  function mockSave(data) {
    try { localStorage.setItem(MOCK_KEY, JSON.stringify(data)); } catch (e) {}
  }

  function newId() {
    return "mock-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  }

  // record の検索キー: journal は日付ごとに1件、habit は (日付, habitId) ごとに1件
  function findRecord(records, payload) {
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.date !== payload.date) continue;
      if (payload.type === "journal" && r.type === "journal") return r;
      if (payload.type === "habit" && r.type === "habit" && r.habitId === payload.habitId) return r;
    }
    return null;
  }

  // ---- 公開インターフェース ----

  var API = {
    get isMock() { return isMock(); },
    getPass: getPass,
    setPass: setPass,
    hasPass: function () { return !!getPass(); },

    // { habits, records, settings } を返す。habits は表示順、records は日付降順
    fetchData: async function () {
      if (isMock()) {
        var data = mockLoad();
        data.habits.sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
        data.records.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
        return data;
      }
      var res = await call("/api/data?days=" + (global.CONFIG.HISTORY_DAYS || 60));
      if (!res.settings) res.settings = {}; // 旧バージョンのWorker対策
      return res;
    },

    // 部分更新。payload = { date, type: "habit"|"journal", habitId?, done?, durationSec?, note? }
    // 指定したフィールドだけが更新される（同じ日・同じ習慣の既存レコードがあれば上書き）
    saveRecord: async function (payload) {
      if (isMock()) {
        var data = mockLoad();
        var rec = findRecord(data.records, payload);
        if (!rec) {
          rec = {
            id: newId(),
            date: payload.date,
            habitId: payload.type === "habit" ? payload.habitId : null,
            done: false,
            durationSec: 0,
            note: "",
            type: payload.type
          };
          data.records.push(rec);
        }
        if (payload.done !== undefined) rec.done = !!payload.done;
        if (payload.durationSec !== undefined) rec.durationSec = payload.durationSec;
        if (payload.note !== undefined) rec.note = payload.note;
        mockSave(data);
        return rec;
      }
      return call("/api/record", { method: "POST", body: payload, auth: true });
    },

    addHabit: async function (name) {
      if (isMock()) {
        var data = mockLoad();
        var habit = { id: newId(), name: name, order: Date.now(), featured: data.habits.length === 0 };
        data.habits.push(habit);
        mockSave(data);
        return habit;
      }
      return call("/api/habit", { method: "POST", body: { name: name }, auth: true });
    },

    archiveHabit: async function (id) {
      if (isMock()) {
        var data = mockLoad();
        data.habits = data.habits.filter(function (h) { return h.id !== id; });
        mockSave(data);
        return { ok: true };
      }
      return call("/api/habit/archive", { method: "POST", body: { id: id }, auth: true });
    },

    setFeatured: async function (id) {
      if (isMock()) {
        var data = mockLoad();
        data.habits.forEach(function (h) { h.featured = (h.id === id); });
        mockSave(data);
        return { ok: true };
      }
      return call("/api/habit/featured", { method: "POST", body: { id: id }, auth: true });
    },

    // 設定の保存（現状は appTitle のみ）。空文字で「未設定」に戻す
    saveSetting: async function (key, value) {
      if (isMock()) {
        var data = mockLoad();
        data.settings[key] = value;
        mockSave(data);
        return { key: key, value: value };
      }
      return call("/api/setting", { method: "POST", body: { key: key, value: value }, auth: true });
    }
  };

  global.API = API;
})(window);
