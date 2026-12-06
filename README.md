# Codex Dashboard

[简体中文](README.md) | [English](README.en.md)

这是一个适配 Windows Codex 桌面版和 Codex Dream Skin 的本地用量插件。它把速度、缓存、上下文和 Token 用量放在输入框操作栏，支持悬停、点击固定以及 Esc 关闭详情。完整面板可查看配额、日周月统计、模型用量和近期本地会话。界面支持简体中文、繁體中文与 English。

## 简易安装

适用于 Windows 10/11。先安装并打开一次 Codex 桌面版，再准备 Node.js 22 或更新版本，已有 Codex Dream Skin 时可使用其自带的 Node.js。

1. [下载 Codex Dashboard 0.1.7 安装包](https://github.com/Nobody0803102/codex-dashboard/raw/refs/heads/main/Codex-Dashboard-0.1.7.zip)，右键选择“全部解压缩”。也可以在仓库页面选择 **Code → Download ZIP**。
2. 把解压后的完整目录放到长期保留的位置，例如 `D:\Apps\CodexDashboard`。打开包含 `install.cmd`、`install.ps1` 和 `manage.ps1` 的目录。
3. 双击 **install.cmd**。安装器会检查运行环境并注册 Codex 插件。
4. 出现自动启动询问时，输入 **Y** 开启随 Windows 登录启动，输入 **N** 或直接回车则手动启动。
5. 安装完成后，浏览器会打开完整仪表盘。通过 **Codex Dream Skin** 打开 Codex 后，输入框旁会显示指标条。

后续会从该目录读取启动文件及本地更新，请保留完整目录。安装窗口会显示错误信息，遇到问题可以先按文末说明检查。

如果未安装 Node.js，可从 [Node.js 官网](https://nodejs.org/)下载安装 22 或更新版本，安装后重新运行 `install.cmd`。

## 日常使用

在上述目录的空白处右键打开终端，运行下列命令可手动打开面板：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\manage.ps1 Open
```

如果 Codex 已通过 Dream Skin 启动，输入框会出现指标条。也可以先启动本插件，之后再打开 Dream Skin 版 Codex。未连接 Dream Skin 时，完整面板仍可在浏览器中使用。

Codex 写入新的本地用量事件后，指标条和完整面板会自动刷新。Token 数、速度和配额按 Codex 实际写入的样本更新。

| 参数 | 操作 |
| --- | --- |
| `Open` | 启动服务并打开完整面板 |
| `Start` | 启动服务和指标条 |
| `Open -PanelOnly` | 服务停止时，仅启动完整面板 |
| `Status` | 查看运行状态、Dream Skin 识别情况和指标条挂载情况 |
| `Stop` | 停止服务并移除指标条 |
| `EnableAutoStart` | 为当前 Windows 用户开启自动启动 |
| `DisableAutoStart` | 取消自动启动 |
| `Install` | 注册本地插件目录并安装聊天入口 |
| `Uninstall` | 停止服务，移除聊天入口及本地插件目录登记 |

例如运行 `powershell -NoProfile -ExecutionPolicy Bypass -File .\manage.ps1 Install` 后，可在新聊天中调用 `$codex-usage-dashboard`，例如说“打开 Codex 用量仪表盘”。脚本也可直接使用。

启用自动启动后，Windows 登录时无窗口运行后台服务。服务等到 Dream Skin 版 Codex 打开再挂载指标条，同一次登录中重启 Codex 后会自动重新挂载。服务异常退出后，Windows 任务会每分钟检查并恢复。手动 `Stop` 会暂停自动运行，直到下次 Windows 登录或再次运行 `EnableAutoStart`。

后台服务检测到 Codex 版本变化时，会从当前工作区的插件目录刷新已启用的 Dashboard。该目录出现新版 Dashboard 时，服务会安装新版并重新加载。

Dashboard 会识别 Codex 的输入区，依次尝试原有位置、可识别的工具栏和输入框旁的独立一行。四个指标按钮通过可见性和点击位置检查后，适配结果会随 Codex 和 Dashboard 版本记入本地更新记录。运行 `Status` 可查看当前挂载状态和最近一次更新记录。如果新版布局无法可靠识别，仍可使用浏览器面板。

## 更新与卸载

更新项目时，先运行 `powershell -NoProfile -ExecutionPolicy Bypass -File .\manage.ps1 DisableAutoStart`，再运行 `powershell -NoProfile -ExecutionPolicy Bypass -File .\manage.ps1 Stop`。将新版文件解压到原目录后，重新双击 `install.cmd`。

卸载时，在安装目录运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\manage.ps1 Uninstall
```

卸载完成后即可删除解压目录。服务数据保存在 `%LOCALAPPDATA%\CodexUsageDashboard`。

## 常见问题

- **提示找不到 Codex**。先安装并打开 Codex 桌面版，再重新运行安装器。
- **提示需要 Node.js**。安装 Node.js 22 或更新版本，或完成 Codex Dream Skin 安装，然后重试。
- **Codex 里没有指标条**。确认通过 Dream Skin 启动 Codex，再运行 `powershell -NoProfile -ExecutionPolicy Bypass -File .\manage.ps1 Status`。其中 `mounted: true` 表示指标条已挂载。
- **自动启动失败**。安装器会继续打开面板。可使用 `Open` 手动启动，之后按安装窗口给出的命令重试自动启动。
- **下载后双击没有运行**。先完整解压 ZIP，再运行 `install.cmd`。如果 Windows 显示下载文件提示，请先核对文件来自本仓库。

## 数据口径

- **速度**按输出 Token 数和本地日志时间估算。面板显示会话加权速度、最近一次响应、模型区间耗时、最近一轮工具耗时和首 Token 延迟。模型区间包含请求延迟，部分旧日志缺少计时。
- **缓存**取缓存输入占总输入的比例。**上下文**使用当前会话的最近一次有效日志。**用量**显示输入、输出、主会话、日志中可关联的子代理，以及按模型统计的结果。
- **配额**使用 Codex 最近记录的账户样本，通常包含 5 小时和 7 天窗口。样本过期后显示“等待新采样”。API Key、部分中转或尚未产生配额事件的账户可能没有样本。
- **历史**按 UTC+8 统计日、周、月，以周一为每周起点，并对重复日志和响应去重。重启时从仍可读取的会话和归档重算，其他设备和已经删除的历史可能缺失。
- **Dream Skin**适配复用 Windows 版 Dream Skin 已开启的本地界面连接，沿用 Codex 颜色变量和可用的主题背景变量。Codex 更新输入框布局后，适配器可能需要更新。面板和指标条分别记忆语言。
- **本地数据**仅用于生成指标。服务只监听本机，浏览器面板使用每次运行生成的随机地址。面板只接收指标、时间和会话标识。

功能参考 [Antigrative Dashboard](https://github.com/YOU-SHOULD-KNOW-ME/antigrative-dashboard)，主题兼容参考 [Codex Dream Skin](https://github.com/Fei-Away/Codex-Dream-Skin)。安装格式参考 [OpenAI 本地插件文档](https://developers.openai.com/plugins/build/plugins)。

## 贡献者

- [Nobody0803102](https://github.com/Nobody0803102) — 项目发起、需求定义与功能验证。
- [Codex](https://github.com/codex) — AI 编程助手，参与功能实现、问题修复、测试与打包。
