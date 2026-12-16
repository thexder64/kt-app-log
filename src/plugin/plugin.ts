const pluginId = kintone.$PLUGIN_ID;
const pending = new Set<string>();
const lastSuccess = new Map<string, number>();

// window.open で opener の sessionStorage がコピーされた場合は、別のキーで記録する。
function getTabId() {
  const key = `access-log:${pluginId}:tab`;
  try {
    const id = sessionStorage.getItem(key);
    if (id && (!window.opener || window.opener.sessionStorage.getItem(key) !== id)) return id;
    const newId = crypto.randomUUID();
    sessionStorage.setItem(key, newId);
    return newId;
  } catch {
    // ストレージ無効時や別オリジンの opener にはアクセスできない。
    return "";
  }
}

const tabId = getTabId();

function readSuccess(key: string) {
  try {
    const saved = Number(sessionStorage.getItem(key));
    if (Number.isFinite(saved) && saved > 0) return Math.max(saved, lastSuccess.get(key) ?? 0);
  } catch {
    // ストレージが無効でも同じページ内の連続送信は抑える。
  }
  return lastSuccess.get(key);
}

async function logAccess(appId: number) {
  const accessedAt = Date.now();
  const { logAppId, intervalMinutes } = kintone.plugin.app.getConfig(pluginId);
  if (![logAppId, intervalMinutes].every((value) =>
    /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value))
  )) return;

  const { code, name } = kintone.getLoginUser();
  const url = kintone.api.url("/k/v1/record.json", true);
  const guestId = url.match(/\/k\/guest\/(\d+)\//)?.[1] ?? "";
  const key = JSON.stringify([pluginId, tabId, guestId, appId, code]);
  if (pending.has(key)) return;
  const previous = readSuccess(key);
  if (previous !== undefined && accessedAt - previous <= Number(intervalMinutes) * 60_000) return;

  pending.add(key);
  try {
    const app = await kintone.app.get();
    await kintone.api(url, "POST", {
      app: logAppId,
      record: {
        accessed_at: { value: new Date(accessedAt).toISOString().replace(/\.\d{3}Z$/, "Z") },
        user_code: { value: code },
        user_name: { value: name },
        app_id: { value: String(appId) },
        app_name: { value: app.name },
        guest_space_id: { value: guestId },
      } satisfies import("../config/destination").LogRecord,
    });
    const completedAt = Date.now();
    lastSuccess.set(key, completedAt);
    sessionStorage.setItem(key, String(completedAt));
  } finally {
    pending.delete(key);
  }
}

kintone.events.on("app.record.index.show", (event) => {
  // イベントには Promise を返さず、一覧の操作を継続できるようにする。
  void logAccess(event.appId).catch(() => {
    console.warn("アクセスログの送信または記録時刻の保存に失敗しました。");
  });
  return event;
});
