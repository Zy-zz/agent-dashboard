# Agent Dashboard

协作画布按机器、集群和角色显示 VASP 运行时。顶部「总流程」打开 P0–P12 的阶段依赖图。选中阶段后，固定详情区显示验收条件、前置阶段、已分配任务和证据引用。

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

在第二个终端启动 Python 3.9+ 标准库采集器。

```sh
dashboard_checkout="$HOME/agent-dashboard-p0"
dashboard_data="$HOME/.local/state/agent-dashboard"
mkdir -p "$dashboard_data"
python3 -B "$dashboard_checkout/runtime_collector.py" --state "$dashboard_data/runtime-state.json"
```

在第三个终端启动实时看板。监听地址为 `127.0.0.1:8767`。

```sh
dashboard_checkout="$HOME/agent-dashboard-p0"
dashboard_data="$HOME/.local/state/agent-dashboard"
"$dashboard_checkout/target/release/agent-dashboard" --runtime-state "$dashboard_data/runtime-state.json"
```

打开 <http://127.0.0.1:8767/>。检查源状态和 UTC 快照时间、`zy-windows-02` 的 Governor 与四个 Worker、调用回执、任务与回调。点击「总流程」并选择 P0、P12，检查 13 个阶段、12 条依赖线、九个计划中阶段及固定详情区。将浏览器中的验收决定与 CLI 任务状态核对。

另一个终端可用以下命令核对运行时接口的状态和来源。

```sh
curl -sS http://127.0.0.1:8767/api/runtime | python3 -c 'import json,sys; d=json.load(sys.stdin); s=d.get("snapshot") or {}; print(d["status"], d.get("error"), s.get("source_id"), s.get("at"))'
```

启动新的采集器需要现有状态目录。可用 `--once` 执行一次采集。采集器每五秒从 Windows 来源读取一次，并原子替换状态文件。快照或采集文件老于 30 秒时显示过期。来源不可用或采集失败时，界面标记最近成功的快照为历史数据。空状态时保留完整流程定义，授权阶段的验收状态为未知。

## 读数和证据

- `GET /api/runtime` 在显式指定 `--runtime-state FILE` 后启用，并只读取启动参数指定的采集文件。实时模式限定为回环地址。运行时响应禁止缓存。
- `vasp-dashboard-runtime-v1` 包含源和采集时间、带命名空间的机器与运行、角色标识、任务摘要、验收决定以及调用回执中的模型与令牌计数。采集器核对流程定义和授权范围。P4–P12 为计划中。
- 证据区展示制品 ID、标准调用回执路径以及允许的阶段证据引用。文本输出、消息内容、访问配置和凭据由 Windows 运行时保管。证据引用以纯文本显示。
- 模型与推理力度根据调用回执标注为已请求或已验证。回调接收任务关联原任务 ID。仅有目标时展示目标和观测状态。
- CLI 提交、执行、完成和验收决定分别显示。验收状态来自 Governor 的阶段 gate。运行时提供令牌计数，TPS 与美元费用显示为未知。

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

Windows 运行了 Node 语法和状态检查、Python 采集器测试和本地真实快照验证。Mac 的 Rust 构建、HTTP 测试和浏览器验证待操作员提供证据。`verification.json` 记录既有示例的验证。
