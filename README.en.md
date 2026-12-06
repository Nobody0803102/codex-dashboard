# Codex Dashboard

[简体中文](README.md) | [English](README.en.md)

A local usage dashboard for Codex Desktop on Windows, with Codex Dream Skin integration. It places speed, cache hits, context usage and token usage beside the composer. Hover to view details, click to keep them open, or press Esc to close them. The full dashboard shows quotas, daily/weekly/monthly usage, usage by model and recent local sessions. The interface supports English, Simplified Chinese and Traditional Chinese.

## Easy installation

Requires Windows 10/11. Install and open Codex Desktop at least once. You also need Node.js 22 or later, or the Node.js runtime bundled with Codex Dream Skin.

1. [Download Codex Dashboard 0.1.7](https://github.com/Nobody0803102/codex-dashboard/releases/download/v0.1.7/Codex-Dashboard-0.1.7.zip), then right-click the ZIP and select **Extract All**. You can also select **Code → Download ZIP** on the repository page.
2. Move the complete extracted folder to a permanent location, such as `D:\Apps\CodexDashboard`. Open the folder containing `install.cmd`, `install.ps1` and `manage.ps1`.
3. Double-click **install.cmd**. The installer checks your environment and registers the Codex plugin.
4. At the automatic startup prompt, enter **Y** to start the dashboard at Windows sign-in. Enter **N**, or press Enter, to start it manually.
5. The full dashboard opens in your browser when setup finishes. Open Codex through **Codex Dream Skin** to display the inline metrics beside the composer.

Keep the complete extracted folder. The startup task and local update process read files from it. If installation fails, the setup window displays an error.

If Node.js is missing, install version 22 or later from the [Node.js website](https://nodejs.org/), then run `install.cmd` again.

## Everyday use

Open a terminal in the installation folder and run this command to open the dashboard manually.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\manage.ps1 Open
```

If Codex is already running through Dream Skin, the inline metrics appear beside the composer. You can also start the dashboard before opening Codex through Dream Skin. The full browser dashboard works when Dream Skin is unavailable.

The inline metrics and full dashboard refresh when Codex writes new local usage events. Token counts, speed and quotas update as their samples become available.

| Argument | Action |
| --- | --- |
| `Open` | Start the service and open the full dashboard |
| `Start` | Start the service and inline metrics |
| `Open -PanelOnly` | Start only the full dashboard when the service is stopped |
| `Status` | Check service status, Dream Skin detection and inline attachment |
| `Stop` | Stop the service and remove the inline metrics |
| `EnableAutoStart` | Enable automatic startup for the current Windows user |
| `DisableAutoStart` | Remove automatic startup |
| `Install` | Register the local marketplace and install the chat entry point |
| `Uninstall` | Stop the service and remove the plugin and its marketplace registration |

For example, after running `powershell -NoProfile -ExecutionPolicy Bypass -File .\manage.ps1 Install`, use `$codex-usage-dashboard` in a new chat and ask it to open the Codex usage dashboard. You can also use the scripts directly.

With automatic startup enabled, the service starts without a window when you sign in to Windows. It waits for Codex Dream Skin before attaching the metrics and reattaches after Codex restarts during the same Windows session. A scheduled task checks every minute to recover from unexpected exits. A manual `Stop` pauses automatic operation until your next Windows sign-in or until you run `EnableAutoStart` again.

When the service detects a new Codex version, it refreshes the enabled Dashboard plugin from the local source folder. When a newer Dashboard package becomes available in that folder, the service installs and reloads it.

The dashboard detects the composer and tries the original position, a recognized toolbar, and a separate row beside the composer. After all four metric buttons pass visibility and hit-position checks, the result is recorded with the Codex and Dashboard versions. Run `Status` to inspect the current attachment and latest update record. If a new layout cannot be identified reliably, the browser dashboard remains available.

## Updating and uninstalling

Before replacing the project files, run `powershell -NoProfile -ExecutionPolicy Bypass -File .\manage.ps1 DisableAutoStart`, followed by `powershell -NoProfile -ExecutionPolicy Bypass -File .\manage.ps1 Stop`. Extract the updated files into the same folder, then double-click `install.cmd` again.

To uninstall, run the following command in the installation folder.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\manage.ps1 Uninstall
```

You can delete the extracted folder after uninstalling. Service data is stored in `%LOCALAPPDATA%\CodexUsageDashboard`.

## Troubleshooting

- **Codex cannot be found.** Install and open Codex Desktop, then run the installer again.
- **Node.js is required.** Install Node.js 22 or later, or finish installing Codex Dream Skin, then retry.
- **Inline metrics are missing.** Open Codex through Dream Skin, then run `powershell -NoProfile -ExecutionPolicy Bypass -File .\manage.ps1 Status`. A result of `mounted: true` indicates that the metrics are attached.
- **Automatic startup fails.** The installer continues by opening the dashboard. Use `Open` to start it manually, or retry the automatic startup command shown in the setup window.
- **Double-clicking the download does not run setup.** Extract the complete ZIP before running `install.cmd`. If Windows displays a downloaded-file prompt, check that the files came from this repository.

## How the metrics are calculated

- **Speed** is estimated from output token counts and local log timestamps. The dashboard shows weighted session throughput, the latest response, model elapsed time, tool time for the last turn and time to first token. Model timing includes request latency. Some older logs lack timing data.
- **Cache hits** are cached input tokens divided by total input tokens. **Context usage** comes from the latest valid sample for the selected session. **Usage** includes input, output, the main session, delegated agents linked by the logs and totals by model.
- **Quotas** use the latest account samples recorded by Codex, typically covering five-hour and seven-day windows. Expired samples show “Refresh pending.” API-key accounts, some relay configurations, and accounts without quota events may have no samples.
- **History** uses UTC+8 days, weeks and months, with Monday as the first day of the week. Duplicate logs and responses are deduplicated. On restart, history is rebuilt from readable sessions and archives. Usage from other devices or deleted history may be missing.
- **Dream Skin integration** reuses the local renderer connection opened by Dream Skin on Windows and inherits available Codex colors and theme background variables. Changes to the Codex composer may require an adapter update. The browser dashboard and inline metrics save their language preferences separately.
- **Local data** is used to generate metrics. The service listens on the local computer and generates a random browser address for each run. The dashboard receives metrics, timestamps and session identifiers.

Features are inspired by [Antigrative Dashboard](https://github.com/YOU-SHOULD-KNOW-ME/antigrative-dashboard). Theme integration follows [Codex Dream Skin](https://github.com/Fei-Away/Codex-Dream-Skin), and plugin packaging follows the [OpenAI local plugin documentation](https://developers.openai.com/plugins/build/plugins).

## Contributors

- [Nobody0803102](https://github.com/Nobody0803102) — Project direction, requirements and feature validation.
- [Codex](https://github.com/codex) — AI coding assistant involved in implementation, fixes, testing and packaging.
