# Windows: Router appears in the CLI but not in Desktop

A successful Install & start verifies the local catalog and listener. A successful launcher command does **not** verify what the Codex Desktop picker displays. Do not reinstall repeatedly, reset your Codex profile, or replace application files.

1. In Codex Desktop, use Settings to open the Codex configuration for the **local Windows** environment. Compare its path to the Codex config path shown in CodexRouter Setup, and check that its top-level `model_catalog_json` points to CodexRouter's catalog. A WSL or remote thread is a different runtime. A selected Codex profile can override the catalog.
2. Fully quit Codex Desktop (including its tray icon if present), not just its window. Reopen via CodexRouter and inspect the model picker on a **new local thread**. Keep the native default model as-is.
3. If the picker still omits Router, capture the Desktop version (About), whether the Desktop configuration matches, and whether the model is missing in **new local** threads. A CLI check using a different executable or home cannot show what Desktop received. On an authorized test machine, a second check can run the bundled, unmodified Codex executable with the same home using the official App Server `model/list` API; this still does not replace inspecting the visible picker.
4. Acceptance: Router is visibly selectable in Windows Desktop, a new local thread selects and uses it, and the Router Activity view shows that same test request. Only run this last test when authorized for the test account.

Official references: [Windows desktop](https://learn.chatgpt.com/docs/windows/windows-app), [configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference), [App Server model list](https://learn.chatgpt.com/docs/app-server#list-models-modellist). [OpenAI Codex #19694](https://github.com/openai/codex/issues/19694) is a historical report of a related symptom, not a diagnosis for every build.
