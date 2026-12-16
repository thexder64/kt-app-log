# Repository Guidance

## Project

- This is a React 19, TypeScript, and Vite project for a kintone plugin.
- The settings UI is in `src/config/`; the kintone runtime handler is in `src/plugin/plugin.ts`; plugin metadata is in `src/manifest.json`.
- Tests use Node's built-in test runner and live in `tests/*.test.mjs`. Follow the existing mocking and assertion patterns.

## Verification

- Run `npm test` for the standard check. It runs the TypeScript/Vite build and the test suite.
- Run `npm run build` when only the build/type check is needed.
- There is no lint script configured in `package.json`.

## Safety and Artifacts

- Do not run upload commands unless the user explicitly requests an upload. In particular, `npm run dev` uploads changes to the configured test environment; use `npm run dev:local` for local build/pack watching without upload.
- `npm run upload:prod` changes a production kintone environment and requires explicit user authorization.
- Do not expose or commit credentials, `.env` files, or private signing keys. Avoid changing generated `dist/` artifacts unless the task specifically concerns generated output.
- `npm run pack` signs the built plugin and may generate a private key on first use; do not invoke it unless signing or packaging is part of the task.