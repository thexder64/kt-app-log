import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInContext, runInNewContext } from "node:vm";
import { setImmediate as flush } from "node:timers/promises";

const source = readFileSync(new URL("../dist/plugin/js/plugin.js", import.meta.url), "utf8");
const start = Date.parse("2026-01-01T10:00:00Z");

function setup(storage = new Map()) {
  const state = {
    now: start, guest: "", code: "alice", appId: 7,
    config: { logAppId: "42", intervalMinutes: "1" },
    posts: [], warnings: [],
    get: async () => ({ name: "案件" }),
    post: async () => ({}),
  };
  let handler;
  const api = (...args) => {
    state.posts.push(structuredClone(args));
    return state.post();
  };
  api.url = (path, detectGuest) => {
    const prefix = detectGuest && state.guest ? "/k/guest/" + state.guest : "/k";
    return "https://test.cybozu.com" + path.replace("/k", prefix);
  };
  const kintone = {
    $PLUGIN_ID: "access",
    plugin: { app: { getConfig(id) {
      assert.equal(id, "access");
      return state.config;
    } } },
    events: { on(name, callback) {
      assert.equal(name, "app.record.index.show");
      handler = callback;
    } },
    app: { get: () => state.get() },
    getLoginUser: () => ({ code: state.code, name: "山田" }),
    api,
  };
  runInNewContext(source, {
    kintone,
    Date: class extends Date { static now() { return state.now; } },
    localStorage: { getItem: key => storage.get(key), setItem: (k, v) => storage.set(k, v) },
    console: { warn: message => state.warnings.push(message) },
  });
  delete kintone.$PLUGIN_ID;
  state.show = () => {
    const event = { appId: state.appId };
    assert.equal(handler(event), event);
    return flush();
  };
  return state;
}

for (const guest of ["", "15"]) {
  test("records list view with session authentication in " + (guest || "normal space"), async () => {
    const s = setup();
    s.guest = guest;
    if (guest) s.code = "guest/user@example.com";
    await s.show();
    const path = guest ? "/k/guest/15/v1/record.json" : "/k/v1/record.json";
    assert.deepEqual(s.posts, [["https://test.cybozu.com" + path, "POST", {
      app: "42",
      record: {
        accessed_at: { value: "2026-01-01T10:00:00Z" },
        user_code: { value: s.code }, user_name: { value: "山田" },
        app_id: { value: "7" }, app_name: { value: "案件" },
        guest_space_id: { value: guest },
      },
    }]]);
    assert.deepEqual(s.warnings, []);
  });
}

test("blocks overlapping lookups and posts, measuring from POST success", async () => {
  const s = setup();
  let resolveInfo, resolvePost;
  s.get = () => new Promise(resolve => { resolveInfo = resolve; });
  s.post = () => new Promise(resolve => { resolvePost = resolve; });
  await s.show();
  await s.show();
  s.now += 5000;
  resolveInfo({ name: "案件" });
  await flush();
  await s.show();
  assert.equal(s.posts.length, 1);
  assert.equal(s.posts[0][2].record.accessed_at.value, "2026-01-01T10:00:00Z");
  s.now += 10000;
  resolvePost();
  await flush();
  s.get = async () => ({ name: "更新後" });
  s.post = async () => ({});
  s.now += 60000;
  await s.show();
  assert.equal(s.posts.length, 1);
  s.now++;
  await s.show();
  assert.equal(s.posts.length, 2);
  assert.equal(s.posts[1][2].record.app_name.value, "更新後");
});

test("open tabs share the latest successful write across the interval boundary", async () => {
  const storage = new Map();
  const first = setup(storage);
  const second = setup(storage);
  await first.show();
  assert.equal(first.posts.length, 1);
  second.now += 60000;
  await second.show();
  assert.equal(second.posts.length, 0);
  second.now++;
  await second.show();
  assert.equal(second.posts.length, 1);
  first.now = second.now + 1;
  await first.show();
  assert.equal(first.posts.length, 1);
});

test("persists across reloads and separates browser profiles, users, apps and guest spaces", async () => {
  const storage = new Map();
  await setup(storage).show();
  const s = setup(storage);
  await s.show();
  assert.equal(s.posts.length, 0);
  s.code = "bob";
  await s.show();
  s.appId++;
  await s.show();
  s.guest = "11";
  await s.show();
  s.guest = "12";
  await s.show();
  await s.show();
  assert.equal(s.posts.length, 4);
  const other = setup();
  await other.show();
  assert.equal(other.posts.length, 1);
});

for (const step of ["get", "post"]) {
  test("retries on next view after failed " + step, async () => {
    const storage = new Map();
    const s = setup(storage);
    const initial = new Map(storage);
    const original = s[step];
    s[step] = async () => { throw Error("failed"); };
    await s.show();
    assert.deepEqual(storage, initial);
    assert.equal(s.warnings.length, 1);
    s[step] = original;
    await s.show();
    await s.show();
    assert.equal(storage.size, initial.size + 1);
    assert.equal(s.posts.length, step === "post" ? 2 : 1);
  });
}

test("ignores missing or invalid settings", async () => {
  const s = setup();
  for (const config of [{}, { logAppId: "1", intervalMinutes: "0" },
    { logAppId: "-1", intervalMinutes: "30" }]) {
    s.config = config;
    await s.show();
  }
  assert.equal(s.posts.length, 0);
  assert.deepEqual(s.warnings, []);
});

for (const otherFirst of [true, false]) {
  test("coexists with another classic script, otherFirst=" + otherFirst, () => {
    const events = [];
    const context = createContext({
      kintone: { $PLUGIN_ID: "access", events: { on(name) { events.push(name); } } },
    });
    const other = 'const d = kintone.$PLUGIN_ID, a = "plugin-message-" + d;';
    for (const script of otherFirst ? [other, source] : [source, other]) {
      runInContext(script, context);
    }
    assert.deepEqual(events, ["app.record.index.show"]);
    assert.equal(runInContext("a", context), "plugin-message-access");
    assert.deepEqual(Object.keys(context), ["kintone"]);
  });
}
