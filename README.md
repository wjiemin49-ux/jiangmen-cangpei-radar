# 江门仓配商机雷达 — 复现与运行说明

**最快体验**　双击「打开试用.cmd」，点「公开采购 → 免费同步详情并入池」。如果自动同步已完成，直接打开「待核查」。选有正文的公告，点「认领核查 → 考虑中」，确认跟进日，再从「负责人」选择销售 B。「跟进表格 → 到期提醒」可以点回同一条记录。结案会清除活动提醒。只在本机做演示记录，不联系采购单位。
  
来源覆盖、测试次数和版本限制以「本轮改动说明.md」及 evidence/报告数据 下的新报告为准。01 至 14 号截图为前版演示，15、16 号截图与演示录像（68 秒，五路同步 → 认领核查 → 考虑中 → 交接销售 B → 结案）为本轮实测；录像录制时为五路来源，当前包已扩为十七路，详见第 8 节。

适用赛道：黑客松赛道七（仓配商机雷达）。
本包为白名单干净包：**不含**任何运行数据库（`runtime/*.sqlite`）、历史测试日志、个人临时目录或 DeepSeek 密钥文件。

## 1. 环境要求

- 操作系统：Windows（本作品实测于 Windows 11 专业版 `10.0.26200`，Windows 10/11 均可运行）。
- Node.js：需要支持 `node:sqlite` 和权限模型的 **Node 24 / 26 及以上**。
  - 本机实测版本：`D:\app\node.exe`，`v26.11.1`。
  - 注意：本机 PATH 默认 `node` 若为 v22，不支持 `node:sqlite`，不要直接用 `node server.mjs`。
- PowerShell：Windows PowerShell 5.1（`powershell.exe`）和 PowerShell 7（`pwsh`）均已实测兼容（包内两个 `.ps1` 已保存为 UTF-8 with BOM，5.1 可直接执行）。
- 浏览器：Chrome / Edge（Chrome 实测版本 `159.0.8154.113`）。
- 依赖：运行时只需本地已随包附带的 `node_modules/papaparse`（无需 `npm install`，无需联网装依赖）。

## 2. 一键启动（推荐）

在解压后的目录（解压结构见《打包步骤.md》）中，任选一种方式：

- 双击 `打开试用.cmd`；或
- 在 PowerShell 中运行：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\open.ps1
```

`open.ps1` 的行为：

1. 自动探测可用 Node（优先级：`$env:RADAR_NODE` → `D:\app\node.exe` → PATH 中的 `node.exe`），通过 `require('node:sqlite')` 实测确认可用。
2. 启动子进程参数为 `--permission --allow-fs-read=. --allow-fs-write=runtime --allow-net server.mjs`（最小写权限，只能写 `runtime/`）。
3. 仅当本机存在桌面密钥文件 `$HOME\Desktop\黑客松deepseekAPI.txt` 时，才额外追加该文件的只读权限 `--allow-fs-read=<密钥路径>`。
4. 最多等待 20 秒确认 `runtime/session.json` 和 `/state` 就绪后，自动用默认浏览器打开 `http://127.0.0.1:<随机端口>/<32位随机令牌>/` 工作台地址。

如果本机 Node 装在其他位置，先设置环境变量再运行：

```powershell
$env:RADAR_NODE = 'D:\app\node.exe'
.\open.ps1
```

## 3. 手动启动（命令行）

在包根目录执行：

```powershell
& 'D:\app\node.exe' --permission --allow-fs-read=. --allow-fs-write=runtime --allow-net server.mjs
```

启动后地址与 PID 会写入 `runtime/session.json`（字段 `url`、`pid`）。浏览器打开 `session.json` 里的 `url` 即可。

首次启动初始现场说明（如实说明）：

- 首次建库会自动载入合成回放样本 A（共 10 条）并推进第 1 条（`pos=1, count=10`）。想从头看评委流程：点左侧「补录导入」→「复位 A」再从 0 逐条看，或直接点「处理全部」。
- 公开采购目录种子在 `seed/live-seed.json`（57 条目录，其中 14 条自带正文摘要，6 条历史付费复核缓存来自开发期留档，只读展示、不新增调用）。
- 真实规则下，这批公开种子正文会分流到「待核查」和「其他记录（拒标）」，不会为了演示好看而伪造 `review` 可报价项；可报价（`review`）演示线索来自合成回放 A/B、勾选「授权导出」的 CSV 或手动补录。
- 默认开启后台免费自动同步与 09:00 简报定时器：启动后约 3 秒开始后台联网拉取公开来源列表与正文，并把符合仓储物流条件或本地配送核查条件且规则为 `review`/`verify` 的公告自动加入工作台（不调用 DeepSeek）；当前北京时间已过 09:00 且今日尚未投递时，会自动在应用内补投当日真实日报。

## 4. 一键全量自动自检

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\自检全部.ps1
```

该脚本自动探测支持 `node:sqlite` 的 Node，依次运行 9 套离线自检脚本，输出汇总到 `logs\自检输出.log`，全部通过时退出码为 `0`。脚本默认设置 `RADAR_AUTO_SYNC=0`、`RADAR_BRIEF_TIMER=0`，确保定时器不会干扰离线断言。

也可单独运行任意一套（示例为 `verify-acceptance.mjs`）：

```powershell
& 'D:\app\node.exe' --no-warnings --permission --allow-fs-read=. --allow-fs-write=logs --allow-fs-write=runtime --allow-child-process --allow-net verify-acceptance.mjs
```

注意：Node 26 的 `--allow-fs-write` 必须重复书写多个参数，不能用逗号分隔（`--allow-fs-write=logs,runtime` 在新版本里无效或报错）。自检结果 JSON 写入 `logs/acceptance-report.json`。

如需联网实测「免费同步十七个国内来源并加入工作台（0 次 DeepSeek）」，加 `--live`：

```powershell
& 'D:\app\node.exe' --no-warnings --permission --allow-fs-read=. --allow-fs-write=logs --allow-fs-write=runtime --allow-child-process --allow-net verify-acceptance.mjs --live
```

## 5. 免费规则与付费 DeepSeek 复核的边界

完全免费、不调用 DeepSeek 的功能：

- 公开采购列表刷新（「刷新公告列表（免费）」）与「免费同步详情并入池」：联网读取官方公开网页，用本机统一规则评分并加入工作台。
- 后台自动定时同步（默认每 10 分钟一次，失败指数退避封顶 2 小时，全程 0 次 DeepSeek 调用）。可通过环境变量 `RADAR_AUTO_SYNC=0` 关闭。
- 消息回放、CSV 导入、手动粘贴补录、统一评分、认领/核查认领、跟进提醒、每日 09:00 简报与演示日切、变更冻结与撤回停办回执。
- 其中「每日简报」抽屉内的「立即免费同步来源」按钮同样免费，单次最多额外放入 10 条 `review` 或可「认领核查」的 `verify` 公开项目。

检查模型列表只查询模型访问权限。下列操作会提交内容给 DeepSeek 进行付费生成。

- 左侧「公开采购」→「付费筛选复核入池」按钮（有明确付费字样，手动触发）。
- 主卡/抽屉中的「DeepSeek 复核」手动按钮（需弹窗二次确认后才发送）。

密钥配置方式（任选其一，推荐第 1 种）：

1. 打开工作台后，点左侧「接入设置 → AI密钥」，把 `sk-…` 密钥粘贴进去，点「保存密钥」，再点「测试连接」确认可用。密钥只写入本机 `runtime/deepseek-key.txt`，**不进打包包、不上传云端**；「移除密钥」即可清除。
2. 把密钥文本放在默认路径 `C:\Users\<你的用户名>\Desktop\黑客松deepseekAPI.txt`；`open.ps1` 检测到该文件才放行只读权限。
3. 或在启动前设置环境变量 `$env:RADAR_DEEPSEEK_KEY_FILE = 'D:\路径\key.txt'`（若同时用 `--permission`，需在启动参数中追加 `--allow-fs-read=该文件路径`）。

**无密钥 / 断网情况下的可用范围**：

- 无密钥（但联网）：全部免费功能、公开网页同步、规则评分、日报、认领、提醒、停办回执均正常；只有手动付费复核不可用（界面如实提示，不报错崩溃）。
- 完全断网：合成回放 A/B、CSV 导入、手动粘贴补录、评分、认领、跟进、提醒清理、撤回两确认停办、简报演示日切与定位全部可用（公开自动同步失败只记 `sourceStatus` 错误与退避，不影响主流程，来源异常时按规则只保留必要的停办通知）。

## 6. 如何彻底重置数据

1. 先停掉你自己启动的服务进程（可在任务管理器结束对应 `node.exe`，或 `Get-Content runtime\session.json` 查看 PID 后 `Stop-Process -Id <PID>`；注意不要误停其他正在运行的项目进程）。
2. 删除 `runtime\demo.sqlite`（以及相关 `runtime\team.sqlite` 等 `.sqlite*` 文件）。只删库文件即可，`seed/`、`input/` 种子和样本文件都在包内。
3. 重新运行 `open.ps1`，会重新生成干净的 `runtime/demo.sqlite` 并从 `seed/` 灌入公开目录种子。
4. 若只想在页面内恢复回放空白状态而不清公开项目：左侧「补录导入」→「复位 A / 复位 B」（会保留已加入工作台的公开项目）。

## 7. 证据文件位置

包内 `evidence/` 目录包含：

- `screenshots/01-...png` 至 `16-...png`：真实 Chrome 浏览器截图；01–14 为前版 13 步评委流程与解包实测，15、16 为本轮五路公开采购与销售交接实测。
- `评委演示录像.mp4`：68 秒、1280×800、H.264（`yuv420p`）、10fps 的本轮实测演示视频（带步骤字幕，无配音）：五路免费同步 → 待核查认领 → 登记考虑中与跟进日 → 交接销售 B → 跟进表格 → 结案未成交 → 简报抽屉。
- `报告数据/`：`acceptance-offline.json`、`acceptance-live.json`、`ui-verify-report.json`、`自检全部运行日志.log`、`解包自检日志.log`、`解包浏览器冒烟.json`。

## 8. 当前边界（如实说明，不夸大）

本作品定位为「销售本机单点聚合 + 跟进台账」的可运行原型，以下边界在界面与本文档均已如实标注：

- **单机本机运行**：跟进状态、备注、认领、审计均存本机 SQLite，换机/关机不跨设备保留；默认负责人为「销售一组」，可在本机转交销售 A 或销售 B，主台未接真实账号体系。
- **提醒触达在应用内**：到期提醒、09:00 简报、增量提醒只在本页面可见，无邮件/IM/桌面推送；本机服务关闭即不再投递。
- **停办第二确认（负责人）为演示身份**：主台无登录校验，同一人可先后点完销售回执与负责人确认，标签分得出但无真实权限把关。
- **公开来源覆盖**：自动同步的是国内十七路——中盐指定页；中国政府采购网中央/地方的招标、竞争性磋商、询价、成交、中标十个栏目；广东省政府采购中心采购信息公告；江门市交通运输局采购信息，以及江门市商务局、司法局、农业农村局、教育局的通知公告栏目（本地食材配送/仓配线索密集）。12 月 25 日 23 时联网实测收到目录 501 条、解析正文 13 条、入池 11 条、来源异常 0 条，离线 39 项与联网 42 项验收全过。成交/中标栏目主要用于历史与竞品参照，规则会自动分流，不冒充可报价。欧洲 TED、英国 Find a Tender 为开发期离线快照，仅标题浏览、不参与同步评分；各渠道的最新状态可在公开采购面板查看，省采购中心与广东政府采购智慧云平台是不同渠道。
- **成交为人工登记**：标成交/未成交是手动选择，无订单号或回款核销。
- 以上是「诚实交付、不冒充生产系统」的取舍；若需销售日常替代自找信息，仍需补上服务端共享库、外部推送、账号权限并扩大本地渠道覆盖。

