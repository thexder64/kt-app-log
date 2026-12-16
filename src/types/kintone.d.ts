type FormFields = Record<string, {
  type: string;
  unique?: boolean;
  required?: boolean;
  minLength?: string;
  maxLength?: string;
  fields?: FormFields;
}>;

declare const kintone: {
  $PLUGIN_ID: string;
  plugin: {
    app: {
      getConfig(pluginId: string): Record<string, string>;
      setConfig(config: Record<string, string>, callback: () => void): void;
    };
  };
  events: {
    on(event: "app.record.index.show", handler: (event: { appId: number }) => unknown): void;
  };
  getLoginUser(): { code: string; name: string };
  app: {
    getId(): number | null;
    get(): Promise<{ name: string }>;
  };
  api: {
    url(path: string, isGuestSpace: boolean): string;
    (url: string, method: "GET", params: { id: string }): Promise<{ name: string }>;
    (url: string, method: "GET", params: { app: string }): Promise<{ properties: FormFields }>;
    (url: string, method: "POST", params: {
      app: string;
      record: Record<string, { value: string }>;
    }): Promise<unknown>;
  };
};
