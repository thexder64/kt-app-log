import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { inspect, schema, type Result } from "./destination";

function prefix() {
  return window.location.pathname.match(/^\/k(?:\/guest\/\d+)?/)?.[0] ?? "/k";
}

function FieldGuide({ result, id }: { result?: Result; id: string }) {
  const [notice, setNotice] = useState("");
  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setNotice(`${code} をコピーしました。`);
    } catch {
      setNotice("コードを選択して手動でコピーしてください。");
    }
  }
  return (
    <section className="my-5 rounded-lg border border-slate-200 p-4 text-sm">
      <h2 className="text-base font-bold">ログアプリのフィールド構成</h2>
      <p className="my-2">テーブル外に作成し、重複禁止は解除してください。表示名は変更できます。ゲストスペースIDは任意入力です。</p>
      {result?.name && <a className="text-blue-700 underline" href={`${prefix()}/${id}/`} target="_blank" rel="noopener noreferrer">{result.name} を開く ↗</a>}
      <table className="my-3 w-full text-left">
        <thead className="bg-slate-100"><tr>{["フィールド名", "コード", "種類", "確認結果"].map(title => <th key={title} className="p-2">{title}</th>)}</tr></thead>
        <tbody>{Object.entries(schema).map(([code, [label, type]]) => {
          const issue = result?.rows?.[code];
          return <tr key={code} className="border-b border-slate-200">
            <td className="p-2">{label}</td>
            <td className="p-2 whitespace-nowrap"><code>{code}</code>
              <button type="button" aria-label={`${code} をコピー`} className="ml-2 text-xs text-blue-700 underline" onClick={() => copy(code)}>コピー</button>
            </td>
            <td className="p-2">{type === "DATETIME" ? "日時" : "文字列（1行）"}</td>
            <td className={issue ? "p-2 text-red-700" : "p-2"}>{issue || (result?.rows ? "正常" : "未確認")}</td>
          </tr>;
        })}</tbody>
      </table>
      <p role="status">{notice}</p>
      {result?.warnings.map(message => <p key={message} className="text-amber-800">警告　{message}</p>)}
      {!!result?.warnings.length && <p>保存は可能ですが、ログの追加に失敗する場合があります。</p>}
      <p className="mt-2 text-slate-600">接続確認では書き込みません。利用者にはログアプリのレコード追加権限が必要です。</p>
    </section>
  );
}

const fields = [
  {
    key: "logAppId",
    label: "ログ保存先アプリID",
    help: "正の整数を入力してください。ゲストスペース内では同じゲストスペース内に、通常スペースでは通常スペース内にログアプリを作成してください。",
  },
  {
    key: "intervalMinutes",
    label: "記録間隔（分）",
    help: "1以上の整数を入力してください（初期値30）。同じブラウザーの同じユーザー・アクセス元アプリでは、別タブでも記録間隔を共有します。前回の保存成功から指定時間を超えた後の最初の一覧表示を記録します。",
  },
] as const;

function App({ pluginId }: { pluginId: string }) {
  const [values, setValues] = useState(() => {
    const config = kintone.plugin.app.getConfig(pluginId);
    return {
      logAppId: config.logAppId ?? "",
      intervalMinutes: config.intervalMinutes ?? "30",
    };
  });
  const [busy, setBusy] = useState("");
  const saving = Boolean(busy);
  const [result, setResult] = useState<Result | undefined>(undefined);
  const [initialId] = useState(values.logAppId);

  useEffect(() => {
    if (!/^[1-9]\d*$/.test(initialId)) return;
    let active = true;
    setBusy("確認中…");
    inspect(initialId).then(report => {
      if (active) {
        setResult(report);
        setError(report.error ?? "");
      }
    }).catch(() => {
      if (active) setError("接続確認に失敗しました。");
    }).finally(() => {
      if (active) setBusy("");
    });
    return () => { active = false; };
  }, [initialId]);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  function backToAppSettings() {
    window.location.assign(`${prefix()}/admin/app/flow?app=${kintone.app.getId()}`);
  }

  async function check(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    setStatus("");
    const config = { ...values };
    for (const { key, label } of fields) {
      if (!event && key === "intervalMinutes") continue;
      const value = config[key].trim();
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1) {
        setError(`${label}は1以上の整数で入力してください。`);
        return;
      }
      config[key] = String(Number(value));
    }
    setBusy("確認中…");
    setResult(undefined);
    setError("");
    setStatus("");
    try {
      const report = await inspect(config.logAppId);
      setResult(report);
      if (report.error || !event) {
        setError(report.error ?? "");
        setBusy("");
        return;
      }
      setBusy("保存中…");
      kintone.plugin.app.setConfig(config, () => {
        setValues(config);
        setBusy("");
        setStatus("保存しました。アプリ設定に戻り「アプリを更新」を実行してください。");
      });
    } catch {
      setBusy("");
      setError("確認または保存に失敗しました。画面を再読み込みして、もう一度お試しください。");
    }
  }

  return (
    <main className="mx-auto max-w-4xl p-8 text-slate-800">
      <h1 className="mb-3 text-2xl font-bold">アクセスログの設定</h1>
      <p className="mb-6">PC版の一覧表示をログインユーザーの権限で記録します。両項目とも必須です。</p>
      <form onSubmit={check} noValidate>
        {fields.map(({ key, label, help }) => (
          <div key={key} className="mb-6">
            <label htmlFor={key} className="mb-2 block font-semibold">{label}</label>
            <input
              id={key}
              inputMode="numeric"
              required
              value={values[key]}
              onChange={(event) => {
                if (key === "logAppId") setResult(undefined);
                setValues({ ...values, [key]: event.target.value });
                setStatus("");
                setError("");
              }}
              disabled={saving}
              aria-describedby={`${key}-help`}
              className="w-48 rounded border border-slate-400 p-2 focus:outline-2 focus:outline-blue-600"
            />
            {key === "logAppId" && <button type="button" disabled={saving} onClick={() => check()}
              className="ml-3 rounded border border-blue-700 px-4 py-2 text-blue-700 disabled:opacity-50">接続確認</button>}
            <p id={`${key}-help`} className="mt-1 text-sm leading-6 text-slate-600">{help}</p>
            {key === "logAppId" && <FieldGuide result={result} id={values.logAppId.trim()} />}
          </div>
        ))}
        {error && <p role="alert" className="mb-4 text-sm text-red-700">{error}</p>}
        <button type="submit" disabled={saving} className="cursor-pointer rounded bg-blue-700 px-6 py-2 text-white disabled:opacity-50">
          {busy || "保存する"}
        </button>
        <button type="button" onClick={backToAppSettings} disabled={saving}
          className="ml-4 cursor-pointer rounded border border-slate-400 px-6 py-2 disabled:opacity-50">
          アプリ設定に戻る
        </button>
        <p className="mt-3 text-sm text-slate-600">戻る操作では変更は保存されません。</p>
        <p role="status" className="mt-4 text-sm text-green-800">{status}</p>
      </form>
    </main>
  );
}

export default App;
