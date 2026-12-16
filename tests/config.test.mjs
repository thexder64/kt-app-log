import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createRequire } from "node:module";
import ts from "typescript";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";

const require = createRequire(import.meta.url);
function load(file, mocks, kintone) {
  if (file.endsWith("App.tsx")) mocks["./destination"] = load("../src/config/destination.ts", {}, kintone);
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require: (id) => id in mocks ? mocks[id] : require(id),
    kintone,
    document: { getElementById: () => ({}) },
  });
  return exports;
}

test("config entry captures ID before React renders, and App uses it after global ID disappears", () => {
  const kintone = {
    $PLUGIN_ID: "demo-plugin",
    plugin: { app: { getConfig(id) {
      assert.equal(id, "demo-plugin");
      return { logAppId: "123", intervalMinutes: "45" };
    } } },
  };
  const App = load("../src/config/App.tsx", {}, kintone).default;
  let tree;
  load("../src/config/config.tsx", {
    "./config.css": {},
    "./App.tsx": { default: App },
    "react-dom/client": { createRoot: () => ({ render(value) { tree = value; } }) },
  }, kintone);
  delete kintone.$PLUGIN_ID;
  const appElement = tree.props.children;
  assert.equal(appElement.props.pluginId, "demo-plugin");
  const html = renderToStaticMarkup(createElement(App, appElement.props));
  assert.match(html, /value="123"/);
  assert.match(html, /value="45"/);
});

const { schema, validate } = load("../src/config/destination.ts", {}, {});

// React の状態を保持しながら入力・再描画・送信を再現する。
function settings(config = {}, properties = validFields()) {
  const saved = [];
  const kintone = { plugin: { app: {
    getConfig: () => config,
    setConfig(value, done) {
      saved.push({ ...value });
      done();
    },
  } } };
  const calls = [];
  kintone.app = { getId: () => 99 };
  kintone.api = async (url, method, params) => {
    calls.push(url);
    assert.equal(method, "GET");
    if (properties.status) throw properties;
    return params.id ? { name: "ログ" } : { properties };
  };
  kintone.api.url = (path, guest) => guest ? path.replace("/k/", "/k/guest/8/") : path;
  const states = [];
  let index;
  const App = load("../src/config/App.tsx", {
    react: { useEffect() {}, useState(initial) {
      const i = index++;
      if (!(i in states)) states[i] = typeof initial === "function" ? initial() : initial;
      return [states[i], value => { states[i] = value; }];
    } },
  }, kintone).default;
  function render() {
    index = 0;
    const form = App({ pluginId: "access" }).props.children.find(child => child.type === "form");
    const inputs = form.props.children[0].map(group => group.props.children[1].props);
    return { form, inputs };
  }
  return {
    saved, calls,
    check: () => render().form.props.children[0][0].props.children[2].props.onClick(),
    values: () => render().inputs.map(input => input.value),
    input(...values) {
      values.forEach((value, i) => render().inputs[i].onChange({ target: { value } }));
    },
    async submit(...values) {
      this.input(...values);
      await render().form.props.onSubmit({ preventDefault() {} });
      return render().form.props.children.find(child => child?.props?.role === "alert")?.props.children;
    },
  };
}

test("defaults to 30 minutes, saves normalized strings and allows changes", async () => {
  const app = settings();
  assert.deepEqual([...app.values()], ["", "30"]);
  assert.equal(await app.submit(" 0042 "), undefined);
  assert.deepEqual(app.saved, [{ logAppId: "42", intervalMinutes: "30" }]);
  const reopened = settings(app.saved[0]);
  assert.deepEqual([...reopened.values()], ["42", "30"]);
  await reopened.submit("8", "1");
  assert.deepEqual(reopened.saved, [{ logAppId: "8", intervalMinutes: "1" }]);
});

test("rejects missing, non-positive, fractional and unsafe inputs in either field", async () => {
  const app = settings();
  for (const value of ["", " ", "0", "-1", "1.5", "1e2", "abc", "9007199254740992"]) {
    assert.match(await app.submit(value, "30"), /ログ保存先アプリID/);
    assert.match(await app.submit("1", value), /記録間隔/);
  }
  assert.deepEqual(app.saved, []);
});

function validFields() {
  return Object.fromEntries(Object.entries(schema).map(([code, [, type]]) => [code, { type }]));
}

test("checks guest endpoints again on save, blocks errors and allows warnings", async () => {
  const fields = validFields();
  const app = settings({}, fields);
  await app.input("42", "30");
  await app.check();
  assert.equal(app.saved.length, 0);
  assert.equal(app.calls.length, 2);
  assert.equal(app.calls[0], "/k/guest/8/v1/app.json");
  assert.equal(app.calls[1], "/k/guest/8/v1/app/form/fields.json");
  delete fields.user_name;
  assert.match(await app.submit(), /1項目/);
  assert.equal(app.calls.length, 4);
  assert.equal(app.saved.length, 0);
  fields.user_name = { type: "SINGLE_LINE_TEXT", maxLength: "10" };
  await app.submit();
  assert.equal(app.saved.length, 1);
});

test("rejects same app and distinguishes missing app from unavailable metadata", async () => {
  const same = settings();
  assert.match(await same.submit("99", "30"), /別のアプリ/);
  assert.equal(same.calls.length, 0);
  const missing = settings({}, { status: 404 });
  assert.match(await missing.submit("42", "30"), /見つかりません/);
  assert.equal(missing.saved.length, 0);
  const denied = settings({}, { status: 403 });
  await denied.submit("42", "30");
  assert.equal(denied.saved.length, 1);
});

test("reports actionable field errors separately from warnings", () => {
  const fields = validFields();
  fields.app_id.type = "NUMBER";
  fields.user_code.unique = true;
  fields.guest_space_id.required = true;
  fields.extra = { required: true };
  fields.user_name.minLength = "3";
  fields.table = { type: "SUBTABLE", fields: { app_name: fields.app_name } };
  delete fields.app_name;
  const report = validate(fields);
  assert.match(report.error, /4項目/);
  assert.match(report.rows.app_name, /テーブル外/);
  assert.match(report.rows.app_id, /NUMBER/);
  assert.match(report.rows.user_code, /重複禁止/);
  assert.match(report.rows.guest_space_id, /必須/);
  assert.equal(report.warnings.length, 2);
});
