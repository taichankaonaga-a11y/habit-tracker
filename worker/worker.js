// Cloudflare Worker: 静的サイト(GitHub Pages)と Notion API の中継サーバ。
//
// このファイルを Cloudflare Workers にデプロイし、以下を設定する:
//   [シークレット]
//     NOTION_TOKEN   … Notion インテグレーションのトークン（ntn_... / secret_...）
//     OWNER_PASS     … 記録ページで使う合言葉（自分で決めた文字列）
//   [変数（任意）]
//     ALLOWED_ORIGIN … 許可するオリジン。例 "https://username.github.io"
//                      未設定なら "*"（全許可）。localhost は常に許可される
//     HABITS_DB_ID / RECORDS_DB_ID … Notion のDB ID。未設定なら下記 DEFAULTS を使う
//
// エンドポイント:
//   GET  /api/data?days=60        認証不要。習慣一覧・記録一覧・設定を返す（公開ページ用）
//   POST /api/record              要合言葉。記録の作成・部分更新（同日同習慣は上書き）
//   POST /api/habit               要合言葉。習慣の追加 { name }
//   POST /api/habit/archive       要合言葉。習慣の削除（Active=false） { id }
//   POST /api/habit/featured      要合言葉。メイン表示の習慣を切替 { id }
//   POST /api/setting             要合言葉。設定の保存 { key, value }（keyはホワイトリスト制）
//
// 書き込みはリクエストヘッダ X-Owner-Pass が OWNER_PASS と一致した場合のみ。
// Notion API への操作は上記に列挙したものだけ（生のAPI中継はしない）。

const DEFAULTS = {
  HABITS_DB_ID: "106b8f1521ba4b25ba5873d4f9f31398",
  RECORDS_DB_ID: "f3a0edc271c046f89703599deaa8309d",
  SETTINGS_DB_ID: "df70e4aaaba9497bad02613791fb074c"
};

// /api/setting で保存を許可するキー
const SETTING_KEYS = ["appTitle"];

const NOTION_VERSION = "2022-06-28";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(request.headers.get("Origin") || "", env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    try {
      const route = request.method + " " + url.pathname;

      if (route === "GET /api/data") {
        const days = clampInt(url.searchParams.get("days"), 1, 365, 60);
        return json(await getData(env, days), 200, cors);
      }

      // ここから先はすべて書き込み系 → 合言葉必須
      requireAuth(request, env);
      const body = await request.json().catch(() => ({}));

      if (route === "POST /api/record") return json(await saveRecord(env, body), 200, cors);
      if (route === "POST /api/habit") return json(await addHabit(env, body), 200, cors);
      if (route === "POST /api/habit/archive") return json(await archiveHabit(env, body), 200, cors);
      if (route === "POST /api/habit/featured") return json(await setFeatured(env, body), 200, cors);
      if (route === "POST /api/setting") return json(await saveSetting(env, body), 200, cors);

      return json({ error: "not found" }, 404, cors);
    } catch (e) {
      return json({ error: e.message || "internal error" }, e.status || 500, cors);
    }
  }
};

// ---------- 認証・CORS ----------

function requireAuth(request, env) {
  if (!env.OWNER_PASS) throw fail("Worker に OWNER_PASS が設定されていません", 500);
  const pass = request.headers.get("X-Owner-Pass") || "";
  if (pass !== env.OWNER_PASS) throw fail("unauthorized", 401);
}

function corsHeaders(origin, env) {
  const allowed = (env.ALLOWED_ORIGIN || "*").split(",").map(s => s.trim()).filter(Boolean);
  let allow;
  if (allowed.includes("*")) {
    allow = "*";
  } else if (allowed.includes(origin) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
    allow = origin; // 設定済みオリジンとローカル開発は許可
  } else {
    allow = allowed[0];
  }
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Owner-Pass",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

// ---------- 操作の実装 ----------

async function getData(env, days) {
  const since = addDays(todayJST(), -days);

  const [habitPages, recordPages, settings] = await Promise.all([
    queryAll(env, habitsDb(env), {
      filter: { property: "Active", checkbox: { equals: true } },
      sorts: [{ property: "Order", direction: "ascending" }]
    }),
    queryAll(env, recordsDb(env), {
      filter: { property: "Date", date: { on_or_after: since } },
      sorts: [{ property: "Date", direction: "descending" }]
    }),
    // 設定はなくても本体は動くので、取得失敗時は空にして続行する
    getSettings(env).catch(() => ({}))
  ]);

  return {
    habits: habitPages.map(mapHabit),
    records: recordPages.map(mapRecord).filter(r => r.date),
    settings
  };
}

async function getSettings(env) {
  const pages = await queryAll(env, settingsDb(env), {});
  const settings = {};
  for (const page of pages) {
    const key = titleOf(page.properties.Key);
    if (SETTING_KEYS.includes(key)) settings[key] = richOf(page.properties.Value);
  }
  return settings;
}

async function saveSetting(env, body) {
  const key = String(body.key || "");
  if (!SETTING_KEYS.includes(key)) throw fail("このキーは保存できません: " + key, 400);
  const value = String(body.value == null ? "" : body.value).slice(0, 100);

  const existing = await queryAll(env, settingsDb(env), {
    filter: { property: "Key", title: { equals: key } },
    page_size: 1
  });
  const props = { "Value": { rich_text: [{ text: { content: value } }] } };
  if (existing.length > 0) {
    await notion(env, `/pages/${existing[0].id}`, "PATCH", { properties: props });
  } else {
    props["Key"] = { title: [{ text: { content: key } }] };
    await notion(env, "/pages", "POST", {
      parent: { database_id: settingsDb(env) },
      properties: props
    });
  }
  return { key, value };
}

// 部分更新: 渡されたフィールド（done / durationSec / note）だけを書き込む。
// 同じ日付・同じ習慣（journal は日付のみ）の既存レコードがあればそれを更新する。
async function saveRecord(env, body) {
  const date = String(body.date || "");
  const type = body.type === "journal" ? "journal" : "habit";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw fail("date は YYYY-MM-DD 形式で指定してください", 400);
  if (type === "habit" && !isId(body.habitId)) throw fail("habitId が不正です", 400);

  const props = {};
  if (body.done !== undefined) props["Done"] = { checkbox: !!body.done };
  if (body.durationSec !== undefined) {
    props["Duration"] = { number: clampInt(body.durationSec, 0, 604800, 0) };
  }
  if (body.note !== undefined) {
    props["Note"] = { rich_text: [{ text: { content: String(body.note).slice(0, 2000) } }] };
  }

  const filter = {
    and: [
      { property: "Date", date: { equals: date } },
      type === "journal"
        ? { property: "Type", select: { equals: "journal" } }
        : { property: "Habit", relation: { contains: body.habitId } }
    ]
  };
  const existing = await queryAll(env, recordsDb(env), { filter, page_size: 1 });

  let page;
  if (existing.length > 0) {
    page = await notion(env, `/pages/${existing[0].id}`, "PATCH", { properties: props });
  } else {
    let title = date + " 日記";
    if (type === "habit") {
      const habitPage = await notion(env, `/pages/${body.habitId}`, "GET");
      title = date + " " + titleOf(habitPage.properties.Name);
      props["Habit"] = { relation: [{ id: body.habitId }] };
    }
    props["Title"] = { title: [{ text: { content: title } }] };
    props["Date"] = { date: { start: date } };
    props["Type"] = { select: { name: type } };
    page = await notion(env, "/pages", "POST", {
      parent: { database_id: recordsDb(env) },
      properties: props
    });
  }
  return mapRecord(page);
}

async function addHabit(env, body) {
  const name = String(body.name || "").trim();
  if (!name || name.length > 100) throw fail("習慣名は1〜100文字で指定してください", 400);

  const page = await notion(env, "/pages", "POST", {
    parent: { database_id: habitsDb(env) },
    properties: {
      "Name": { title: [{ text: { content: name } }] },
      "Order": { number: Date.now() },
      "Active": { checkbox: true },
      "Featured": { checkbox: false }
    }
  });
  return mapHabit(page);
}

async function archiveHabit(env, body) {
  if (!isId(body.id)) throw fail("id が不正です", 400);
  await notion(env, `/pages/${body.id}`, "PATCH", {
    properties: { "Active": { checkbox: false }, "Featured": { checkbox: false } }
  });
  return { ok: true };
}

async function setFeatured(env, body) {
  if (!isId(body.id)) throw fail("id が不正です", 400);
  const habits = await queryAll(env, habitsDb(env), {
    filter: { property: "Active", checkbox: { equals: true } }
  });
  // Notion のレート制限（3req/秒）を考慮して直列で更新する
  for (const h of habits) {
    const shouldBe = h.id === body.id;
    const current = !!(h.properties.Featured && h.properties.Featured.checkbox);
    if (current !== shouldBe) {
      await notion(env, `/pages/${h.id}`, "PATCH", {
        properties: { "Featured": { checkbox: shouldBe } }
      });
    }
  }
  return { ok: true };
}

// ---------- Notion API ヘルパー ----------

function habitsDb(env) { return env.HABITS_DB_ID || DEFAULTS.HABITS_DB_ID; }
function recordsDb(env) { return env.RECORDS_DB_ID || DEFAULTS.RECORDS_DB_ID; }
function settingsDb(env) { return env.SETTINGS_DB_ID || DEFAULTS.SETTINGS_DB_ID; }

async function notion(env, path, method, body) {
  if (!env.NOTION_TOKEN) throw fail("Worker に NOTION_TOKEN が設定されていません", 500);
  const res = await fetch("https://api.notion.com/v1" + path, {
    method,
    headers: {
      "Authorization": "Bearer " + env.NOTION_TOKEN,
      "Notion-Version": NOTION_VERSION,
      "Content-Type": "application/json"
    },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!res.ok) {
    let detail = "";
    try { detail = (await res.json()).message || ""; } catch (e) {}
    throw fail("Notion APIエラー: " + (detail || res.status), 502);
  }
  return res.json();
}

async function queryAll(env, dbId, body) {
  const results = [];
  let cursor = undefined;
  for (let i = 0; i < 10; i++) { // 最大1000件で打ち切り
    const page = await notion(env, `/databases/${dbId}/query`, "POST", {
      ...body,
      page_size: body.page_size || 100,
      start_cursor: cursor
    });
    results.push(...page.results);
    if (!page.has_more || body.page_size) break;
    cursor = page.next_cursor;
  }
  return results;
}

function mapHabit(page) {
  const p = page.properties;
  return {
    id: page.id,
    name: titleOf(p.Name),
    order: (p.Order && p.Order.number) || 0,
    featured: !!(p.Featured && p.Featured.checkbox)
  };
}

function mapRecord(page) {
  const p = page.properties;
  return {
    id: page.id,
    date: (p.Date && p.Date.date && p.Date.date.start) ? p.Date.date.start.slice(0, 10) : null,
    habitId: (p.Habit && p.Habit.relation && p.Habit.relation[0]) ? p.Habit.relation[0].id : null,
    done: !!(p.Done && p.Done.checkbox),
    durationSec: (p.Duration && p.Duration.number) || 0,
    note: richOf(p.Note),
    type: (p.Type && p.Type.select && p.Type.select.name) || "habit"
  };
}

function titleOf(prop) {
  return (prop && prop.title || []).map(t => t.plain_text).join("");
}

function richOf(prop) {
  return (prop && prop.rich_text || []).map(t => t.plain_text).join("");
}

// ---------- 汎用ヘルパー ----------

function todayJST() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date());
}

function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function clampInt(value, min, max, fallback) {
  const n = parseInt(value, 10);
  if (isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function isId(value) {
  return typeof value === "string" && /^[0-9a-f]{32}$|^[0-9a-f-]{36}$/i.test(value);
}

function fail(message, status) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function json(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers }
  });
}
