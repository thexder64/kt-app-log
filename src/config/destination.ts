export const schema = {
  accessed_at: ["アクセス日時", "DATETIME"],
  user_code: ["ユーザーコード", "SINGLE_LINE_TEXT"],
  user_name: ["ユーザー名", "SINGLE_LINE_TEXT"],
  app_id: ["アプリID", "SINGLE_LINE_TEXT"],
  app_name: ["アプリ名", "SINGLE_LINE_TEXT"],
  guest_space_id: ["ゲストスペースID", "SINGLE_LINE_TEXT"],
} as const;

export type LogRecord = Record<keyof typeof schema, { value: string }>;
export type Result = {
  name?: string;
  rows?: Record<string, string>;
  error?: string;
  warnings: string[];
};

export function validate(properties: FormFields): Result {
  const rows: Record<string, string> = {};
  const warnings: string[] = [];
  const tables = Object.values(properties).filter(field => field.type === "SUBTABLE");
  let errors = 0;
  for (const [code, [, type]] of Object.entries(schema)) {
    const field = properties[code];
    const problems = [];
    if (!field) {
      problems.push(tables.some(table => table.fields?.[code]) ? "テーブル外に移動してください" : "未作成");
    } else {
      if (field.type !== type) problems.push(`種類が違います（現在 ${field.type}）`);
      if (field.unique) problems.push("重複禁止を解除してください");
      if (code === "guest_space_id" && field.required) problems.push("必須を解除してください");
      if (Number(field.maxLength) || Number(field.minLength)) {
        warnings.push(`${code} に文字数制限があります。`);
      }
    }
    if (problems.length) errors++;
    rows[code] = problems.join("、");
  }
  for (const [code, field] of Object.entries(properties)) {
    if (field.required && !Object.prototype.hasOwnProperty.call(schema, code)) {
      warnings.push(`${code} はログの送信対象外です。必須設定と初期値を確認してください。`);
    }
  }
  return { rows, warnings, error: errors ? `${errors}項目を修正してから保存してください。` : undefined };
}

export async function inspect(id: string): Promise<Result> {
  if (Number(id) === kintone.app.getId()) {
    return { error: "アクセス元とは別のアプリを指定してください。", warnings: [] };
  }
  const [app, form] = await Promise.allSettled([
    kintone.api(kintone.api.url("/k/v1/app.json", true), "GET", { id }),
    kintone.api(kintone.api.url("/k/v1/app/form/fields.json", true), "GET", { app: id }),
  ]);
  const name = app.status === "fulfilled" ? app.value.name : undefined;
  if (form.status === "fulfilled") return { name, ...validate(form.value.properties) };

  for (const response of [app, form]) {
    if (response.status !== "rejected") continue;
    const cause = response.reason;
    if (cause?.status === 404 || /指定したアプリ.*が見つかりません|app.*(?:not found|does not exist)/i.test(cause?.message)) {
      return { error: "保存先が見つかりません。アプリIDとスペースを確認してください。", warnings: [] };
    }
  }
  return { name, warnings: ["フィールドを確認できません。アプリID、スペース、アクセス権、通信状態を確認してください。"] };
}
