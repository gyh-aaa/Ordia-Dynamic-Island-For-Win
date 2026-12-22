<div align="center">
  <img src="assets/ordia-cover.png" width="96" alt="序屿 Ordia">
  <h1>序屿 Ordia</h1>
  <p>Windows 桌面灵动岛 · Dynamic Island for Windows</p>
  <p><a href="#中文">中文</a> · <a href="#english">English</a> · <a href="#build">构建 / Build</a></p>
  <p><img src="docs/images/shortcuts.png" width="420" alt="悬停打开暂存、剪贴板、日报和设置 / Hover shortcuts"></p>
</div>

## 中文

序屿把文件暂存、剪贴板历史、任务进度和工作日报放在 Windows 屏幕顶部。写报告时，可以找回上午截的图，查看归档进度，再把今天的工作记录一次复制出来。

| 归档进度与音乐控制 | 复制作品名后选择平台 |
| :---: | :---: |
| <img src="docs/images/tasks.png" width="370" alt="下载进度与音乐 / Download progress and music"> | <img src="docs/images/report.png" width="370" alt="日报平台选择 / Report platform picker"> |

### 第一次使用

1. **打开灵动岛**。单击顶部时钟进入暂存，悬停可切换功能。关闭主窗口后，应用默认留在系统托盘。右键托盘图标，选择「彻底退出」即可结束运行。
2. **暂存文件**。把文件或文件夹拖到岛上。默认保留原路径，按住 `Ctrl` 投放可保存独立副本。支持预览、拖出、固定和打包为 ZIP。
3. **找回截图**。按 `Alt + V`，点击「开启记录」。继续使用企业微信等应用原有的截图快捷键，只要把截图复制到 Windows 剪贴板，就能在历史里找到它。开启前的内容不会补录。
4. **汇总日报**。在「日报」手动添加记录，切到「今日」或「本周」即可复制，也可以导出 Excel 或 JSON。重复记录按原样保留。

### 快捷键

| 默认按键 | 操作 |
| --- | --- |
| `Alt + V` | 打开快速粘贴 |
| `Alt + Z` | 打开文件暂存 |
| `Alt + Q` | 暂存当前剪贴板内容 |
| `Alt + Shift + S` | 保存剪贴板图片 |
| `Enter` / `Shift + Enter` / `Ctrl + Enter` | 在快速粘贴中粘贴 / 粘贴纯文本 / 仅复制 |

全局快捷键可在桌面设置中修改。微信和企业微信提醒依赖任务栏闪烁信号，不读取消息正文。

### 连接工作台（可选）

文件暂存、剪贴板和手动日报可以独立使用。作品同步、自动识别作品名和下载归档需要兼容的工作台服务，仓库只包含 Windows 客户端。

- 在「设置 → 工作台服务」填写服务地址，选择归档根目录并刷新列表。源码默认连接 `http://127.0.0.1:59294`。
- 在「桌面设置 → 工作日报」打开**复制作品名时提示日报**，确认已同步作品名数量大于零。复制列表中的完整作品名，例如「灵感光影」，再选「小米小部件」，即可记下 `灵感光影-小米小部件`。此开关与剪贴板历史分开控制。
- 最多同时下载两项。「暂停队列」可暂停下载、解压和后续排队任务。已开始的华为上传与最终归档写入会继续完成。退出程序后，未完成的下载下次从头开始。
- 华为导入需要兼容的 Chromium 浏览器和已登录的 Theme Studio 账号。详见[工作台操作指南](docs/workbench.md)。

### 本地数据

剪贴板历史默认关闭。开启后，历史条目和日报标题使用 Electron `safeStorage` 加密。截图、ZIP 与独立文件副本以普通文件存放在 `media/` 中。开发版数据位于 `desktop-data/<用户名>/`，打包版位于可执行文件所在目录的上一级 `DesktopData/<用户名>/`。作品归档另存于用户选择的根目录。

## English

Ordia is a Windows desktop utility that keeps files, clipboard history, background tasks and work reports within reach at the top of your screen. The current interface is in Simplified Chinese.

### Getting started

1. **Open the island.** Click the clock to open the file shelf or hover to see shortcuts. Closing the main window leaves Ordia in the system tray by default. Choose **彻底退出** in the tray menu to quit.
2. **Stage files.** Drag files or folders onto the island. Ordia keeps references by default. Hold `Ctrl` while dropping to keep a separate copy. Preview, pin, drag out or bundle items into a ZIP.
3. **Find a screenshot.** Press `Alt + V` and select **开启记录** to enable history. Keep using your usual screenshot shortcut, including WeCom. New images copied to the Windows clipboard appear in the history.
4. **Prepare a report.** Add entries manually under **日报**. Copy the day or week, or export to Excel or JSON. Repeated entries are preserved.

| Default shortcut | Action |
| --- | --- |
| `Alt + V` | Open Quick Paste |
| `Alt + Z` | Open the file shelf |
| `Alt + Q` | Stage the current clipboard contents |
| `Alt + Shift + S` | Save the current clipboard image |
| `Enter` / `Shift + Enter` / `Ctrl + Enter` | Paste / paste plain text / copy only in Quick Paste |

Global shortcuts are configurable. WeChat and WeCom alerts depend on taskbar flashes and do not read message bodies.

### Optional workbench integration

The shelf, clipboard and manual reports work independently. This repository includes the Windows client only. Catalog sync, title matching and archive downloads require a compatible workbench service.

- Set the service URL under **设置 → 工作台服务**, choose an archive folder and refresh the catalog. The source default is `http://127.0.0.1:59294`.
- Turn on **复制作品名时提示日报** in desktop settings and check the synced title count. Copy a complete title and pick a platform to save a report entry. Title matching and clipboard history have separate switches.
- Up to two downloads run concurrently. Pausing holds active downloads, extraction and queued tasks. Final archive writes and active Huawei uploads finish normally. Incomplete downloads restart from the beginning after quitting.
- Huawei imports require a compatible Chromium browser and a signed-in Theme Studio account. See the [workbench guide in Chinese](docs/workbench.md).

### Local data

Clipboard history is off by default. Ordia uses Electron `safeStorage` for saved clipboard entries and report titles. Screenshots, ZIP files and independent copies remain ordinary files in `media/`. Development data lives in `desktop-data/<username>/`. Packaged builds use `../DesktopData/<username>/` relative to the executable directory. Work archives live in the folder you select.

## Build

**Windows 10/11 x64** · **Node.js 22.13+** · **npm** · **.NET Framework 4.x** · **Windows 10/11 SDK**

原生辅助程序需要 64 位 C# 编译器和 Windows SDK 的 `Windows.winmd`。构建脚本见 [native/build.ps1](native/build.ps1)。

The native helper requires the 64-bit .NET Framework C# compiler and Windows SDK metadata. Run these commands in PowerShell.

```powershell
git clone https://github.com/gyh-aaa/Ordia-Dynamic-Island-For-Win.git
cd Ordia-Dynamic-Island-For-Win
npm ci
npm run dev
```

| Command | 用途 / Purpose |
| --- | --- |
| `npm test` | 运行测试，未检测到兼容浏览器时跳过浏览器用例 / Run tests. Browser tests skip when no supported browser is detected. |
| `npm run build` | 编译界面、主进程与原生辅助程序 / Compile the UI, main process and native helper |
| `npm run pack:desktop` | 生成免安装目录 / Build the unpacked app in `release/v5.0.0/win-unpacked/` |
| `npm run dist` | 生成 Windows 安装包 / Build the NSIS installer in `release/` |

打包产物沿用原程序名「AI 组件测试归档工具」。免安装版需要保留整个目录。

Packaged builds retain the original executable name, `AI 组件测试归档工具.exe`. Keep the entire directory when using the unpacked build.

## 致谢 / Credits

灵动岛的弹簧动画使用了 [IslandCN](https://github.com/opencoredev/islandcn) 的部分代码。  
The island's spring animation incorporates code from IslandCN under its [MIT license](src/renderer/islandcn/LICENSE.txt).
