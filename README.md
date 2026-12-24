<div align="center">
  <img src="assets/ordia-cover.png" width="96" alt="序屿 Ordia">
  <h1>序屿 Ordia</h1>
  <p>Windows 桌面灵动岛 · Dynamic Island for Windows · <strong>v5.3.0</strong></p>
  <p><a href="#中文">中文</a> · <a href="#english">English</a> · <a href="#build">构建 / Build</a></p>
  <p><img src="docs/images/shortcuts.png" width="420" alt="悬停打开暂存、剪贴板、日报和设置 / Hover shortcuts"></p>
</div>

## 中文

> **5.3.0 新功能**
>
> - **智能吸顶**　下载和音乐在普通窗口显示两行，窗口最大化后收为单行。悬停可看详情。浏览器标签占用顶部空间时可自动收成细条。
> - **消息中心**　点「消息」可按来源查看本次运行的最近 50 条提醒。连续闪烁会合并，切回微信或企业微信后，对应提醒会自动清除。
> - **动效与节能**　可选自然、轻快、极简三种动效。节能模式会降低空闲检测频率，缩略图缓存可单独释放。

**首次启动说明**　5.3 正式版使用独立数据目录，不导入 5.2 或预览版的剪贴板、日报、偏好及工作台任务。旧文件保留在原处。需要剪贴板历史时请重新开启记录，使用工作台时请重新配置服务和归档目录。

序屿把文件暂存、剪贴板历史、任务进度和工作日报放在 Windows 屏幕顶部。写报告时，可以找回上午截的图，查看归档进度，再把今天的工作记录一次复制出来。

| 归档进度与音乐控制 | 复制作品名后选择平台 |
| :---: | :---: |
| <img src="docs/images/tasks.png" width="370" alt="下载进度与音乐 / Download progress and music"> | <img src="docs/images/report.png" width="370" alt="日报平台选择 / Report platform picker"> |

### 智能吸顶与消息

| 普通窗口 · 双行详情 | 最大化窗口 · 单行进度 |
| :---: | :---: |
| <img src="docs/images/dock-detail.png" width="365" alt="双行下载任务"> | <img src="docs/images/dock-compact.png" width="365" alt="单行进度环"> |

右击时钟进入「桌面设置」。在「场景」里调整最大化显示和浏览器避让，在「动效」里预览消息，或选择让进度环与主岛分离。切换状态时，顶部圆角和岛身沿同一条曲线变化。

在「消息」里设置停留时间和免打扰。消息中心支持按来源筛选、单条移除和全部清除。退出程序后列表清空，日报与复测记录会保留。企业微信和微信只显示应用级提示，无法获取任务栏闪烁信号时可能漏报。

### 第一次使用

1. **打开灵动岛**。单击顶部时钟进入暂存，悬停可切换功能。关闭主窗口后，应用默认留在系统托盘。右键托盘图标，选择「彻底退出」即可结束运行。
2. **暂存文件**。把文件或文件夹拖到岛上。默认保留原路径，按住 `Ctrl` 投放可保存独立副本。支持预览、拖出、固定和打包为 ZIP。
3. **找回截图**。按 `Alt + V`，点击「开启记录」。继续使用企业微信等应用原有的截图快捷键，只要把截图复制到 Windows 剪贴板，就能在历史里找到它。开启前的内容不会补录。
4. **汇总日报**。在「日报」手动添加记录，切到「今日」或「本周」即可复制，也可以导出 Excel 或 JSON。重复记录按原样保留。

### 桌面贴图

- 把截图缩略图拖到桌面或岛下方的贴图区域，按住 `Shift` 可在任意窗口上贴图。也可双击缩略图、点击图钉，或在剪贴板历史中右键点「贴到桌面」。在应用的文件接收区松手时按普通文件拖放处理。
- 鼠标移到贴图的任意边或角，出现双向箭头后按住左键拖动，即可等比缩放。拖动时按 `Esc` 取消本次调整。
- 也可用滚轮缩放，双击恢复原始尺寸，`Ctrl + 滚轮` 调节不透明度。`Alt + 拖动` 平移放大后的画面，按住空格暂时隐藏当前贴图。右键可选择穿透、无边框、锁定位置或取消置顶。
- 单张贴图按 `C` 框选后回车裁剪，`R` 旋转，`Ctrl + Z` 撤销。按 `I` 移动放大镜并点击复制颜色。右键可切换 HEX、RGB 和 ARGB。按 `Ctrl + C` 复制画面，`Ctrl + S` 另存 PNG。编辑不修改源文件。
- 选中两张图片点「双图对比」，在左右、上下、滑动和叠加之间切换。两张图片按相同倍率显示，导出不含操作控件。多张图片点「贴图」会分别打开，可在「贴图」页统一排列。
- 拖回顶部灵动岛可将当前画面存入暂存。按 `Esc` 取消当前工具或关闭贴图，关闭前请另存需要的修改。清空历史不会关闭贴图。可在设置中开启下次启动恢复，默认关闭。穿透状态不会跨重启保留。
- 最多同时打开 12 个贴图窗口。单张图片或合成后的对比画布上限为 3600 万像素，单边不超过 16000 像素。

### 快捷键

| 默认按键 | 操作 |
| --- | --- |
| `Alt + V` | 打开快速粘贴 |
| `Alt + Z` | 打开文件暂存 |
| `Alt + Q` | 暂存当前剪贴板内容 |
| `Alt + Shift + S` | 保存剪贴板图片 |
| `Alt + Shift + H` | 隐藏或显示全部贴图 |
| `Alt + Shift + U` | 解除所有贴图的鼠标穿透 |
| `Enter` / `Shift + Enter` / `Ctrl + Enter` | 在快速粘贴中粘贴 / 粘贴纯文本 / 仅复制 |

全局快捷键可在桌面设置中修改。微信和企业微信提醒依赖任务栏闪烁信号，不读取消息正文。

### 连接工作台（可选）

文件暂存、剪贴板和手动日报可以独立使用。作品同步、自动识别作品名和下载归档需要兼容的工作台服务，仓库只包含 Windows 客户端。

- 在「设置 → 工作台服务」填写服务地址，选择归档根目录并刷新列表。源码默认连接 `http://127.0.0.1:59294`。
- 在「桌面设置 → 工作 → 工作日报」打开**复制作品名时提示日报**，确认已同步作品名数量大于零。复制列表中的完整作品名，例如「灵感光影」，再选「vivo小组件」，即可记下 `灵感光影-vivo小组件`。此开关与剪贴板历史分开控制。
- 最多同时下载两项。「暂停队列」可暂停下载、解压和后续排队任务。已开始的华为上传与最终归档写入会继续完成。退出程序后，未完成的下载下次从头开始。
- 华为导入需要兼容的 Chromium 浏览器和已登录的 Theme Studio 账号。详见[工作台操作指南](docs/workbench.md)。

### 反馈复测

先在「桌面设置 → 工作 → 工作台反馈」点击「预览提醒」，即可查看演示。演示不会写入复测记录。

1. **同步反馈**。连接工作台后，首次同步只记录当前状态。灵动岛的「复测」和托盘的「反馈复测」都能打开列表，「待处理」列出仍有未解决问题的作品。
2. **查看提醒**。默认每分钟检查一次。当某个作品在某个平台的已解决数增加时，灵动岛会提醒你。多条变化会合并显示，点击「查看」打开列表。绿点代表有未读反馈。
3. **定位作品**。点击「去复测」按作品 ID 和平台打开对应作品，同名作品也能区分。点击「返回全部作品」退出定位。
4. **完成复测**。「全部已读」只清除未读标记。检查完成后，点击该行右侧的勾，将记录移入「已复测」。这些操作只影响本机记录，工作台上的问题状态保持不变。

在「工作台反馈」中可将检查间隔设为 1、2、5 或 10 分钟，也可以只在全部解决时弹出。免打扰期间仍会记录变化。关闭后台自动检查后，可在复测页点刷新按钮手动检查。

工作台提供每个作品在各平台的汇总数，包含所有反馈人。若两次检查之间解决和重新打开的问题数量相抵，序屿无法识别这次变化。复测记录按工作台地址分开保存在本机，并使用 Electron `safeStorage` 加密。

### 本地数据

剪贴板历史默认关闭。开启后，历史条目和日报标题使用 Electron `safeStorage` 加密。截图、ZIP 与独立文件副本以普通文件存放在 `media/` 中。开发版数据位于 `desktop-data/<用户名>/`，打包版位于可执行文件所在目录的上一级 `DesktopData/Ordia/<用户名>/`。作品归档另存于用户选择的根目录。

## English

> **New in 5.3.0**
>
> - **Adaptive island.** Downloads and music use two lines on the desktop and one line in maximized windows. Hover for details. The island can shrink to a strip when browser tabs need the space.
> - **Notification center.** Open **消息** to filter the latest 50 alerts by source. Repeated taskbar flashes are grouped. Returning to WeChat or WeCom clears its alert.
> - **Motion and power saving.** Choose Natural, Fast or Minimal motion. Power saving reduces idle polling. You can clear the thumbnail cache separately.

**First launch.** The 5.3 release starts with a separate profile. It leaves older files in place and skips importing clipboard history, reports, preferences and workbench jobs from 5.2 and preview builds. Enable clipboard history again if needed and reconnect your workbench and archive folder.

Ordia is a Windows desktop utility that keeps files, clipboard history, background tasks and work reports within reach at the top of your screen. The current interface is in Simplified Chinese.

### Adaptive island and notifications

| Windowed · full details | Maximized · compact progress |
| :---: | :---: |
| <img src="docs/images/dock-detail.png" width="365" alt="Two-line download details"> | <img src="docs/images/dock-compact.png" width="365" alt="Compact download with progress ring"> |

Right-click the clock to open desktop settings. Use **场景** (Scenes) to configure maximized windows and browser tab avoidance. Under **动效** (Motion), preview a notification or detach the progress ring. The island uses one continuous outline during transitions.

Set the banner duration and quiet hours under **消息** (Notifications). You can dismiss one item or clear all. Quitting the app clears this list while keeping reports and retest records. WeChat and WeCom notifications identify the app only and require a taskbar flash.

### Getting started

1. **Open the island.** Click the clock to open the file shelf or hover to see shortcuts. Closing the main window leaves Ordia in the system tray by default. Choose **彻底退出** in the tray menu to quit.
2. **Stage files.** Drag files or folders onto the island. Ordia keeps references by default. Hold `Ctrl` while dropping to keep a separate copy. Preview, pin, drag out or bundle items into a ZIP.
3. **Find a screenshot.** Press `Alt + V` and select **开启记录** to enable history. Keep using your usual screenshot shortcut, including WeCom. New images copied to the Windows clipboard appear in the history.
4. **Prepare a report.** Add entries manually under **日报**. Copy the day or week, or export to Excel or JSON. Repeated entries are preserved.

### Floating images

Drag a screenshot to the desktop or the pin target below the island. Hold `Shift` to pin over an application, or use the pin button in the clipboard. Select two images for side-by-side, stacked, wipe or overlay comparison.

Drag any edge or corner to resize the pin proportionally. Press `Esc` during the drag to cancel. Scroll to zoom, double-click for actual size, use `Ctrl + scroll` for opacity and `Alt + drag` to pan. Hold Space to peek underneath. Right-click for click-through, position locking, borderless display and color formats. On a single image use `C` then Enter to crop, `R` to rotate and `Ctrl + Z` to undo. Press `I` and click to pick a pixel. Use `Ctrl + C` to copy, `Ctrl + S` to save as PNG or drag a pin back to the island to stage the result.

Pins survive clearing the clipboard. Session restore is opt-in and resets click-through. Up to 12 windows can be pinned. Each image or comparison canvas is limited to 36 megapixels and 16,000 pixels per side.

### Shortcuts

| Default shortcut | Action |
| --- | --- |
| `Alt + V` | Open Quick Paste |
| `Alt + Z` | Open the file shelf |
| `Alt + Q` | Stage the current clipboard contents |
| `Alt + Shift + S` | Save the current clipboard image |
| `Alt + Shift + H` | Hide or show all pinned windows |
| `Alt + Shift + U` | Disable click-through on all pins |
| `Enter` / `Shift + Enter` / `Ctrl + Enter` | Paste / paste plain text / copy only in Quick Paste |

Global shortcuts are configurable. WeChat and WeCom alerts depend on taskbar flashes and do not read message bodies.

### Optional workbench integration

The shelf, clipboard and manual reports work independently. This repository includes the Windows client only. Catalog sync, title matching and archive downloads require a compatible workbench service.

- Set the service URL under **设置 → 工作台服务**, choose an archive folder and refresh the catalog. The source default is `http://127.0.0.1:59294`.
- Turn on **复制作品名时提示日报** in desktop settings and check the synced title count. Copy a complete title such as `灵感光影` and select **vivo小组件** to save `灵感光影-vivo小组件`. Title matching and clipboard history have separate switches.
- Up to two downloads run concurrently. Pausing holds active downloads, extraction and queued tasks. Final archive writes and active Huawei uploads finish normally. Incomplete downloads restart from the beginning after quitting.
- Huawei imports require a compatible Chromium browser and a signed-in Theme Studio account. See the [workbench guide in Chinese](docs/workbench.md).

### Feedback and retesting

To try an alert without adding a record, open **桌面设置 → 工作 → 工作台反馈 → 预览提醒** (Desktop settings → Work → Workbench feedback → Preview alert).

1. **Sync feedback.** The first sync establishes a baseline. Open **复测** on the island or **反馈复测** from the tray. The **待处理** tab lists works with open issues.
2. **Check alerts.** Ordia checks the workbench every minute by default. When the resolved count increases for a work and platform, the island shows an alert. If several changes arrive together, click **查看** to see the list. A green dot indicates unread feedback.
3. **Find the work.** Click **去复测** to open the work by ID and platform, even when titles match. Click **返回全部作品** to return to the full catalog.
4. **Finish retesting.** **全部已读** clears unread indicators. Click the check mark on a row to move it to **已复测** (Retested). These actions only affect local records and leave server feedback unchanged.

Under **工作台反馈**, choose a 1, 2, 5 or 10 minute interval or limit alerts to works with no outstanding issues. Quiet hours suppress popups while tracking continues. If you disable automatic checks, use the refresh button in **复测** to check manually.

The workbench provides counts by work and platform across all reporters. Ordia cannot detect changes when reopened and resolved issues cancel each other out between checks. It stores records separately for each workbench address and encrypts them locally with Electron `safeStorage`.

### Local data

Clipboard history is off by default. Ordia uses Electron `safeStorage` for saved clipboard entries and report titles. Screenshots, ZIP files and independent copies remain ordinary files in `media/`. Development data lives in `desktop-data/<username>/`. Packaged builds use `../DesktopData/Ordia/<username>/` relative to the executable directory. Work archives live in the folder you select.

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
| `npm run pack:desktop` | 生成免安装目录 / Build the unpacked app in `release/v5.3.0/win-unpacked/` |
| `npm run dist` | 生成 Windows 安装包 / Build the NSIS installer in `release/v5.3.0/` |

打包产物沿用原程序名「AI 组件测试归档工具」。免安装版需要保留整个目录。

Packaged builds retain the original executable name, `AI 组件测试归档工具.exe`. Keep the entire directory when using the unpacked build.

## 致谢 / Credits

灵动岛的弹簧动画使用了 [IslandCN](https://github.com/opencoredev/islandcn) 的部分代码。  
The island's spring animation incorporates code from IslandCN under its [MIT license](src/renderer/islandcn/LICENSE.txt).
