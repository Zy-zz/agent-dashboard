# Agent Dashboard

协作画布按机器、集群和角色显示 VASP 与可选的 Altium、ENVI 运行时。顶部「总流程」按机器选择阶段依赖图。选中阶段后，固定详情区显示验收条件、前置阶段、已分配任务和证据引用。

## Mac 实时运行

由操作员在 Mac 执行。将 `dashboard-review.bundle` 放在 `$HOME/Downloads/`。以下命令使用一个新的 `$HOME/agent-dashboard-p0` 检出目录。

```sh
dashboard_bundle="$HOME/Downloads/dashboard-review.bundle"
dashboard_checkout="$HOME/agent-dashboard-p0"
git clone --branch p0-runtime-dashboard "$dashboard_bundle" "$dashboard_checkout"
git -C "$dashboard_checkout" bundle verify "$dashboard_bundle"
git -C "$dashboard_checkout" rev-parse HEAD
cd "$dashboard_checkout"
cargo build --release --locked
python3 -B "$dashboard_checkout/runtime_collector_check.py" -v
npm run check
```

采集器连接 Mac 的 `127.0.0.1:47820`。如果尚未建立转发，使用已配置的 Windows SSH 主机别名。以下示例将该别名设为 `zy-windows-02`。

```sh
dashboard_ssh_host=zy-windows-02
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:47820:127.0.0.1:47820 "$dashboard_ssh_host"
```

在第二个终端启动 Python 3.9+ 标准库采集器。`--flowline-prices` 指向操作员指定的本机 Flowline 价表。

```sh
dashboard_checkout="$HOME/agent-dashboard-p0"
dashboard_data="$HOME/.local/state/agent-dashboard"
mkdir -p "$dashboard_data"
dashboard_prices="/Users/zy/Library/Caches/local.zy.flowline/prices.plist"
python3 -B "$dashboard_checkout/runtime_collector.py" \
  --state "$dashboard_data/runtime-state.json" --flowline-prices "$dashboard_prices"
```

在第三个终端启动实时看板。监听地址为 `127.0.0.1:8767`。

```sh
dashboard_checkout="$HOME/agent-dashboard-p0"
dashboard_data="$HOME/.local/state/agent-dashboard"
"$dashboard_checkout/target/release/agent-dashboard" --runtime-state "$dashboard_data/runtime-state.json"
```

打开 <http://127.0.0.1:8767/>。检查源状态和 UTC 快照时间、`zy-windows-02` 的 Governor 与四个 Worker、调用回执、任务与回调。点击「总流程」并选择 P0、P5、P7、P12，检查 13 个阶段、12 条依赖线、五个计划中阶段及固定详情区。核对 P4 → P5 → P6 → P7 的依赖。将浏览器中的验收决定与 CLI 任务状态核对。

### 接入 Altium

在原 Altium 看板 <http://127.0.0.1:8765/> 可用的 Mac 上，另开终端采集 `zy-windows-01` 的角色、任务和用量摘要。启动看板时加入两份状态文件。

```sh
python3 -B "$dashboard_checkout/altium_collector.py" --state "$dashboard_data/altium-state.json"
```

```sh
"$dashboard_checkout/target/release/agent-dashboard" \
  --runtime-state "$dashboard_data/runtime-state.json" \
  --altium-state "$dashboard_data/altium-state.json"
```

两个来源独立显示状态。「总流程」按机器切换，Altium 显示源看板的阶段状态和验收决定。用量图也可以按机器、角色和时间范围切换。Altium 曲线使用可归因的 A2A 已完成响应，按分钟累计已计价费用，响应缺少匹配计时时显示 TPS「未知」。角色卡使用源看板的当前角色汇总，曲线涵盖同一机器可归因的历史响应。顶部的 Altium 链接打开项目进度及请求明细。

Windows 的 Altium 源看板串行重建快照。Mac 转发多个读者的请求时可共享一次抓取，避免排队。Altium 的源时间和采集文件的过期阈值为 180 秒，以容纳完整快照生成、传输与下一轮抓取的耗时；明确连接失败仍显示「失联」。VASP 的过期阈值为 30 秒。

Altium 原始响应上限为 128 MiB，其他来源为 64 MiB；投影后的看板状态仍限 8 MiB。超过原始响应上限时明确显示「原始快照超过采集大小上限」，保留最近的有效快照。

生产采集使用增量 SSH，避免反复下载上述旧接口的全量历史：在 Windows `altium-control/dashboard-sync/` 部署 `altium_sync.py`、`altium_collector.py`、`runtime_collector.py` 和 `codex_quota.py`，Mac 启动采集器时增加 `--ssh-config SSH_CONFIG --ssh-host zy-windows-01-operator`。开发机只原子覆盖一份 `latest.json.gz`：请求、任务、调用按稳定 ID 去重，丢弃看板不用的字段；不生成按时间滚存的全量副本。Mac 内存中合并变更，只覆盖现有看板状态文件。首次连接或游标不匹配时取精简全量，此后仅同步增删改与小型状态元数据；gzip 传输，校验版本及完整记录集哈希后发布。模型、分组、验收、累计费用及历史曲线保留。

2026-11-30 实测：同一批数据旧响应 68,289,875 字节，精简后 9,727,290 字节，投影结果一致；首次 gzip 同步包 939,805 字节，随后两次增量包分别为 2,191 和 2,021 字节。单份完整缓存仍随新增唯一记录增长，传输不再重复携带旧记录。同步回归检查：`python3 -m unittest altium_sync_check runtime_collector_check`。

### 接入 ENVI

将 CRUCIBLE-WIN-17 的 ENVI dashboard bridge 转发到本机 `127.0.0.1:47930` 后，启动独立采集器。

```sh
python3 -B "$dashboard_checkout/envi_collector.py" --state "$dashboard_data/envi-state.json"
```

保留现有状态文件参数，增加 `--envi-state "$dashboard_data/envi-state.json"`。`GET /api/runtime/envi` 只读返回该状态。在「总流程」和用量图选择 ENVI，M0、M1 定义来自 ENVI 运行时，M1 依赖 M0 的验收通过。任务完成不等于验收。角色卡区分已请求配置与回执验证值，未提供可归因用量时 TPS 和费用显示未知。ENVI 快照和采集文件的过期阈值是 30 秒。

### 接入 Tecplot

将同一台 CRUCIBLE-WIN-17 的 Tecplot bridge 转发到本机 `127.0.0.1:47950`，运行独立采集器，并在看板启动参数中增加 `--tecplot-state FILE`。

```sh
python3 -B "$dashboard_checkout/tecplot_collector.py" --state "$dashboard_data/tecplot-state.json"
```

`GET /api/runtime/tecplot` 返回 `tecplot-dashboard-runtime-v1`。Tecplot 与 ENVI 共用物理机器 ID，项目、角色、任务、回执和费用按各自 source/run 隔离；界面可分别选择两个项目。M0–M4 定义及授权范围来自 Tecplot 运行时，未授权阶段保持计划中。采集间隔五秒，过期阈值 30 秒。

明确停止 ENVI 时先停止其采集器，将已保存状态的 `status` 设为 `stale`、`error` 设为 `source_stopped`，保留 `snapshot.at` 与 `checked_at`，界面显示「已停止」。历史验收和用量继续可查，停止状态不生成新的实时观测。

失联或快照过期时，顶部常驻提示项目、原因和最后观测时间，项目选择器及集群显示「失联」「快照超时」或「采集失联」。旧快照保留；未结束任务和实例标为「状态未确认」，工作组及协作链路停止活跃动画。历史完成记录、验收和用量保留，恢复实时观测后自动恢复执行状态。显式停止的项目显示「已停止」，不作为失联告警。

另一个终端可用以下命令核对运行时接口的状态和来源。

```sh
curl -sS http://127.0.0.1:8767/api/runtime | python3 -c 'import json,sys; d=json.load(sys.stdin); s=d.get("snapshot") or {}; print(d["status"], d.get("error"), s.get("source_id"), s.get("at"))'
```

启动新的采集器需要现有状态目录。可用 `--once` 执行一次采集。采集器每五秒从 Windows 来源读取一次，并原子替换状态文件。快照或采集文件老于 30 秒时显示过期。来源不可用或采集失败时，界面标记最近成功的快照为历史数据。空状态时保留完整流程定义，授权阶段的验收状态为未知。

本候选需要与授权至 P7 的运行时流程定义配对。同步前，采集器会拒绝仍授权至 P4 的旧快照。由操作员确认会话轮换与运行时切换，并在 Mac 核对 Rust 构建、只读 HTTP 接口和浏览器。

## 读数和证据

换号的主机应在额度采集 targets 中设置 `quota_source: "account_api"` 与该主机实际的 `codex_executable`。额度通过当前登录 profile 的 `account/rateLimits/read` 获取，不再用旧工作会话日志推断账号余额；读取失败时清除该主机的旧额度，显示未知。会话用量与 TPS 仍按原会话记录独立采集。回归检查：`python3 -m unittest codex_quota_check runtime_collector_check`。

- `GET /api/runtime` 在显式指定 `--runtime-state FILE` 后启用，并只读取启动参数指定的采集文件。实时模式限定为回环地址。运行时响应禁止缓存。
- `vasp-dashboard-runtime-v1` 包含源和采集时间、带命名空间的机器与运行、角色标识、任务摘要、验收决定以及调用回执中的模型与令牌计数。采集器核对流程定义和授权范围。P0–P7 已授权，P8–P12 为计划中。P5、P6、P7 各自等待前置阶段 P4、P5、P6 验收通过。
- 证据区显示引用数量，任务、调用和阶段技术详情提供制品 ID、回执路径与允许的证据引用。原始派单查看权限仅用于本机看板。运行结果仍通过已登记的回执状态和证据引用呈现。
- 模型与推理力度根据调用回执标注为已请求或已验证。回调接收任务关联原任务 ID。仅有目标时展示目标和观测状态。
- CLI 提交、执行、完成和验收决定分别显示。验收状态来自 Governor 的阶段 gate。

## 调用用量与手势验证

展开角色后，卡片顶部一行显示模型、推理力度和证据状态。VASP 角色详情中还可以核对已归因的输入、缓存读取、输出和推理令牌。缓存读取属于输入，推理属于输出。收起的卡片仅显示角色、状态、TPS 和 Cost。顶部的任务计数来自 CLI 状态。当前阶段取依赖已验收的首个待验收授权阶段，验收阶段计数直接取自 gate。Windows 目前使用 Codex CLI 0.172.0，`turn.completed.usage` 取会话累计字段。采集器按调用回执路径去重，仅使用最后一条累计样本。明确的新会话使用该次回执用量。恢复会话要求同一角色、线程、模型及推理力度，以及同一个角色紧邻且已结束的可比回执。已有会话的用量用相邻累计差值逐字段计算。计数回退、缺少基线、无法确认归属或存在已知缺失回执时保留空值。CLI 版本或用量导出语义变更后应重新核对口径。[Codex 0.172.0 JSONL 导出实现](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/exec/src/event_processor_with_jsonl_output.rs#L110-L119)

TPS 用已完成回执的可归因输出除以匹配调用区间的并集时长。重叠时间只计一次，用时包含工具和等待。用量图以选择范围内的回执时间为横轴，TPS 与 Cost 累计到所选点。可切换「全部」、「各 Agent」或单个 Agent。空心点表示部分覆盖，虚线空心点表示缺少当前读数。悬停或聚焦可查看回执时间、口径与覆盖次数。

采集器每次轮询只读该 plist，随后读取文件替换后的新内容。顶层 `rates` 保存模型单价，`updated` 是价表更新的 Unix 时间（秒）。每个模型的三项单价按输入、输出、缓存输入排列，单位为 USD/token。估算使用已验证的实际模型和去重后的回执用量，计算方式为 `(输入 - 缓存输入) × 输入价 + 输出 × 输出价 + 缓存输入 × 缓存输入价`。显示值是按当前价表估算的 API 等值 USD，ChatGPT 实付未知。部分表示仅有部分回执可估算。文件缺失或无法解析时，采集继续，费用显示未知。悬停可核对价表来源、更新时刻和覆盖次数，展开调用详情可核对模型单价。缺失或无效的 `updated` 显示为价表更新时间未知。接口只发布已用于估算的单价。

任务时间在浏览器本地显示到分钟，悬停时间可看日期。源 UTC 时间保存在时间元素和只读接口中。

Mac 验证使用锁定构建和 `npm run check`。如果已克隆，可先快进同一分支。

```sh
dashboard_bundle="$HOME/Downloads/dashboard-review.bundle"
dashboard_checkout="$HOME/agent-dashboard-p0"
git -C "$dashboard_checkout" bundle verify "$dashboard_bundle"
git -C "$dashboard_checkout" switch p0-runtime-dashboard
git -C "$dashboard_checkout" fetch "$dashboard_bundle" refs/heads/p0-runtime-dashboard
git -C "$dashboard_checkout" merge --ff-only FETCH_HEAD
shasum -a 256 "$dashboard_bundle"
git -C "$dashboard_checkout" rev-parse HEAD
cd "$dashboard_checkout"
python3 -B "$dashboard_checkout/runtime_collector_check.py" -v
npm run check
```

核对交付的包哈希和完整提交号，然后用上方采集器和 release 命令启动该提交，在实际 Mac Chrome 和触控板上检查以下行为。

- 从新加载后自动适应的视图单击 worker-03「角色详情」一次。卡片应在这次点击后展开。再用 Tab 找到角色按钮和复制图标并用键盘操作，检查焦点可见。
- 在空白画布和普通卡片上用双指平移。在展开卡片滚动区试原生滚动及滚到边界时的连续手势。在卡片和滚动区捏合，检查指针下的内容保持定位及浏览器页面比例保持原值。在搜索、工具栏和「查看派单」内捏合时检查页面与画布比例都保持原值。快速交替进行平移、捏合、按钮缩放和适应画布，再等待一次采集刷新。检查浏览器导航、原生搜索与图层控件。
- 在不同缩放下拖动角色标题或握柄。节点与连线应同时跟随，抬起指针后角色详情开合状态保持原值。检查展开、收起、刷新和重新打开后的节点位置。适应画布只改变视图。单击「重置布局」后检查当前来源和运行的角色恢复自动布局并适应画布。重新加载后核对自动位置。其他来源或运行的手动位置应保留。
- 在角色详情和「总流程」中检查任务标题、执行状态、来源和回调。悬停或聚焦复制图标显示完整标识，单击或按 Enter 复制并显示结果。检查剪贴板权限允许和拒绝两种反馈。选「查看派单」核对来源任务、作者和只读正文。
- 在正常缩放和展开角色时检查委派、回调和阶段依赖箭头。按 P0 → P12 → P0 检查流程图和固定详情矩形，打开「用量」并切换全部、各 Agent 和单个 Agent，检查颜色、连线、悬停、覆盖缺口和 Flowline 估算。选择「最近 15 分钟」并固定即将到期的点，检查源时间推进后点、选择和统计一起更新。检查角色和总览 Cost 的价表时间与本机 plist 的 `updated` 一致。

画布捏合使用浏览器传入的可取消 `ctrlKey` 加 `wheel` 事件。系统或浏览器保留的手势需要实机验证。Windows 事件测试使用合成输入，Windows 验证覆盖监听路由和相机状态。

## 查看原始派单

角色详情与流程详情把「派单指令」和执行或回调状态各自标明。预览从首个非空段落取最多三行、220 个字符，并标明省略的长标识、提交哈希和精确时间戳。「查看派单」打开可滚动的纯文本，保留获准的技术引用。回调仅在原任务 ID、发送者所属角色及回调接收者都匹配时显示关联原派单。可识别的凭据及结构化环境、配置和日志块会被遮盖或过滤，正文中的普通私有路径保留。

采集器只读取已绑定到该任务及上下文的首条入站 A2A 派单文本，单份正文最多显示 16,000 个 Unicode 字符。扫描上限为 64,000 个 Unicode 字符。所有派单正文按序列化后的 UTF-8 字节共用 384 KiB 的快照配额，优先保留新派单。界面注明遮盖、截断或不可用。预览与正文由本地采集器和前端直接生成。历史派单可用当前 Windows 生产者。

## 可选 A2A 任务标题与摘要

现有 Windows 生产者可以直接供新版看板使用。历史任务按阶段、角色、任务类型与来源关系命名。新任务的 `title` 和 `summary` 需要在 Windows 激活独立补丁，浏览器以纯文本显示。字段仅限新任务，可分别省略。标题最多 72 字符，摘要最多 200 字符。采用单行中文或基于拉丁字母的简短文本，路径、网址、控制字符、凭据名称与长标识应留在技术资料中。来源和回调通过所属任务关联。A2A 旧客户端可继续只发送已有参数。

操作员可用仓库中的独立检查对照现行文件。该检查在看板检出目录的临时副本上做双向补丁验证，模拟桥接与生产者接收。

```powershell
$dashboardPython = 'C:\Users\Administrator\vasp-control\tools\python\python.exe'
$dashboardRuntimeBundle = 'C:\Users\Administrator\vasp-control\bundle'
$dashboardRuntimeSource = Join-Path $dashboardRuntimeBundle 'a2a_runtime.py'
$dashboardMetadataPatch = 'C:\Users\Administrator\agent-dashboard\patches\a2a-runtime-dashboard-metadata.patch'
& $dashboardPython -B 'C:\Users\Administrator\agent-dashboard\patches\a2a-runtime-dashboard-metadata-check.py' --source $dashboardRuntimeSource
if ($LASTEXITCODE -ne 0) { throw 'Metadata check failed' }
$dashboardSourceHash = 'C06158F000E3DD03398AB4F1389CCEE8477D53ED5B17B84A2E0271EFDB9F2910'
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $dashboardRuntimeSource).Hash -ne $dashboardSourceHash) { throw 'Runtime source differs from the reviewed base' }
git -C $dashboardRuntimeBundle -c core.autocrlf=false apply --check -- $dashboardMetadataPatch
if ($LASTEXITCODE -ne 0) { throw 'Patch applicability check failed' }
```

激活或回滚由 Windows 操作员在维护窗口执行。Windows2 使用现有的 `VASP-A2A-Governor` 按需计划任务。任务动作为 `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -File C:\Users\Administrator\vasp-control\run-runtime.ps1`，可跨 SSH 会话保持运行。初始引导会用旧包覆盖生产者源码，两种操作均通过现有计划任务重启。

先暂停派单并等待模型工作排空。下面的停止步骤核对当前运行时进程和任务状态，等待计划任务回到 `Ready` 且旧 PID 退出。若该进程留下专用锁，只清理属于该旧 PID 的锁。

```powershell
$dashboardRuntimeState = Invoke-RestMethod -TimeoutSec 5 'http://127.0.0.1:47820/runtime/snapshot'
$dashboardActive = @($dashboardRuntimeState.tasks | Where-Object { $_.status.state -notin @('completed','failed','canceled','rejected') })
if ($dashboardActive.Count) { throw 'Drain active A2A work before continuing' }
$dashboardRuntimePid = [int]$dashboardRuntimeState.pid
$dashboardRuntimeProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $dashboardRuntimePid"
if ($dashboardRuntimeProcess.ExecutablePath -ne $dashboardPython -or
    -not $dashboardRuntimeProcess.CommandLine.Contains($dashboardRuntimeSource) -or
    -not $dashboardRuntimeProcess.CommandLine.Contains('C:\Users\Administrator\.codex\a2a-stacks\vasp-personal.yaml')) {
  throw 'Runtime process identity differs'
}
$dashboardRuntimeTask = 'VASP-A2A-Governor'
Stop-ScheduledTask -TaskName $dashboardRuntimeTask -ErrorAction Stop
$dashboardStopDeadline = [DateTime]::UtcNow.AddSeconds(30)
do {
  $dashboardTaskState = (Get-ScheduledTask -TaskName $dashboardRuntimeTask -ErrorAction Stop).State
  $dashboardOldProcess = Get-Process -Id $dashboardRuntimePid -ErrorAction SilentlyContinue
  if ($dashboardTaskState -eq 'Ready' -and !$dashboardOldProcess) { break }
  if ([DateTime]::UtcNow -ge $dashboardStopDeadline) { throw 'Wait for the scheduled task and old runtime process to exit' }
  Start-Sleep -Seconds 1
} while ($true)
$dashboardRuntimeLock = 'C:\Users\Administrator\a2a-stacks\vasp-personal\runtime.lock'
if (Test-Path -LiteralPath $dashboardRuntimeLock -PathType Leaf) {
  if ((Get-Content -LiteralPath $dashboardRuntimeLock -Raw).Trim() -ne [string]$dashboardRuntimePid) { throw 'Runtime lock owner differs' }
  Remove-Item -LiteralPath $dashboardRuntimeLock -ErrorAction Stop
}
```

退出后应用已审核的补丁，再启动现有计划任务。

```powershell
git -C $dashboardRuntimeBundle -c core.autocrlf=false apply -- $dashboardMetadataPatch
if ($LASTEXITCODE -ne 0) { throw 'Metadata patch failed' }
Start-ScheduledTask -TaskName VASP-A2A-Governor -ErrorAction Stop
```

启动后，在独立的新 SSH 会话运行下面的健康检查。结束启动会话后再从独立会话重复。各次应显示同一个新 PID，且与停止前的 PID 不同。核对五个 peer、协议、后端和 P0 gate。

```powershell
$dashboardHealth = @(47820..47824 | ForEach-Object {
  Invoke-RestMethod -TimeoutSec 5 -ErrorAction Stop -Uri ("http://127.0.0.1:{0}/health" -f $_)
})
if ($dashboardHealth.Count -ne 5 -or @($dashboardHealth | Where-Object { !$_.ok }).Count) { throw 'A2A health is incomplete' }
$dashboardHealth | Select-Object peer,pid,a2aProtocolVersion,backend,@{n='P0';e={$_.gates.P0.decision}}
```

新开的 MCP 桥接进程可在 `tools/list` 中看到 `send_task` 的 `title` 与 `summary`。旧任务保留历史命名，现有桥接进程在下次启动时加载新 schema。

回滚时执行相同的排空、身份核对、停止和等待步骤，再逆向应用补丁并校验原文件哈希。启动同一计划任务并重复独立 SSH 会话健康检查。

```powershell
git -C $dashboardRuntimeBundle -c core.autocrlf=false apply --reverse --check -- $dashboardMetadataPatch
if ($LASTEXITCODE -ne 0) { throw 'Rollback check failed' }
git -C $dashboardRuntimeBundle -c core.autocrlf=false apply --reverse -- $dashboardMetadataPatch
if ($LASTEXITCODE -ne 0) { throw 'Rollback failed' }
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $dashboardRuntimeSource).Hash -ne $dashboardSourceHash) { throw 'Rollback source hash differs' }
Start-ScheduledTask -TaskName VASP-A2A-Governor -ErrorAction Stop
```
## 静态示例与开发检查

默认命令继续提供静态示例。页面、样式和示例资源在编译时内嵌，运行可执行文件所需的服务端依赖只有本机文件。

```sh
cargo run --locked
cargo run --locked -- --bind 127.0.0.1:8768
npm run build
npm run check
```

`npm run build` 导出静态示例。构建结果 `dist/index.html` 可作为本地文件直接打开。`npm run dev` 和 `npm run preview` 分别运行 debug 和 release 服务。

`npm run check` 需要 Node.js 20+ 和 Rust。它执行示例数据与布局检查、运行时数据及流程图检查、Rust CLI 测试、静态导出和真实 Rust HTTP 检查。下列独立命令可在没有 Rust 的环境中运行。

```sh
node --check src/app.js
node --check src/runtime.mjs
node --check server-check.mjs
node check.mjs
node runtime-check.mjs
python3 -B runtime_collector_check.py -v
```

`verification.json` 记录既有示例的验证。维护版本的 Mac 锁定构建、浏览器、触控板和箭头验收由操作员执行。
