---
name: codex-usage-dashboard
description: Open or check the local Codex Dashboard for token usage, context occupancy, cache hits, speed and account quotas, including the Windows Dream Skin composer strip.
---

On Windows, locate `manage.ps1` in the plugin root (two directories up from this file's directory). Run that exact local script with PowerShell. Use `Open` when asked to show the dashboard, `Start` to enable the composer strip, `Status` to diagnose it, and `Stop` to disable it. Use `Open -PanelOnly` if the user requests only the browser panel and the dashboard is stopped.

When asked only how it works, describe the features without starting it. If the desktop strip cannot attach, report the result of `Status` and explain that the strip needs the Windows Dream Skin renderer to be running. Do not modify Dream Skin or Codex configuration to establish a connection. The browser address is private to the running local dashboard and should not be pasted into chat.
