# 会话转教程 · dsh-session-tutorial

把一次**真实成功过的 DSH 会话**整理成一篇可以直接发布的教程。教程里的每个步骤都带着它来自的事件序号，可以在轨迹里复查；整篇内容是会话日志的确定性投影，**不调用模型**。

## 它解决什么问题

一次顺利的会话里其实已经有一条完整、跑通过的流程：命令、改动、报错、重试、最终验证。但这些只留在聊天记录里。想把它变成对别人有用的教程，只能人工重写、重新截图、重新核对步骤——而且很容易写成「看起来像」的步骤。

这个插件把「一次成功的会话」直接变成可复述的教程草稿：先看结论和验证结果，再逐章逐步骤核对证据。

## 怎么用

1. 侧栏点「会话转教程」，或任意会话标题栏点「教程」图标（会自动带上当前会话并立即生成）。
2. 选择会话（最近的在最上面，也可以直接粘贴会话 id），选择范围：全部轮次 / 仅最后一轮。
3. 点「生成教程」，得到：
   - **目标**：这次会话第一条人类消息；
   - **验证**：一组确定性检查，逐项说明教程能不能信；
   - **章节**：按你的每次提问分章，章节里是可复述的步骤（命令、文件改动、有副作用的工具调用），每条都带 `seq`、时间、耗时、退出码；
   - **坑与解决**：失败的工具调用，以及之后是否重试成功；
   - **参考来源**：会话里抓取过的网页与状态码。
4. 复制 Markdown、下载 `.md`、保存到教程库，或导出到 `$DSH_HOME/session-tutorial/exports/`。

模型也能用：`tutorial_draft`（生成并保存草稿）、`tutorial_markdown`（取 Markdown 正文，交给 `write` 落盘）、`tutorial_list`（列出已保存教程）。

## 验证检查

教程是否可信，由这九项确定性检查回答（不调用模型）：

| 检查 | 通过意味着 |
| --- | --- |
| 记录了目标 | 会话里有真实的人类消息 |
| 至少有一个可复述的步骤 | 不是纯聊天记录 |
| 每个步骤都有事件证据 | 每个步骤都能按 `seq` 回溯 |
| 命令都有执行结果 | 命令步骤能配到对应的工具结果 |
| 失败的步骤都已说明 | 失败要么已重试成功，要么被明确标成未解决 |
| 会话正常结束 | 最后一轮以 completed 结束，而不是中断或报错 |
| 参考来源可访问 | 抓取过的网页状态码正常 |
| 链接都来自会话 | 教程里的外链都在会话里出现过，没有编造 |
| 文件路径已核对 | 工作目录内的路径确实存在；目录外标为未核验 |

## 边界

- **不生成内容，只整理证据。** 不会替你写「为什么这样做」的论述；那需要人（或另一个模型）来做。
- **不调用模型。** 同一份会话日志得到同一篇教程（除 `generatedAt` 时间戳外内容完全确定；传入 `options.now` 可固定它，便于逐字节 diff）。
- **步骤有预算。** 每章最多保留 8 个步骤（可调），超出的部分会显式写「省略 N 个步骤」，不会静默丢弃。
- **会话范围。** 只列顶层会话（不含子代理、侧聊）。已归档会话仍可生成。
- **路径核验只在本机。** 会话工作目录在当前磁盘上才核验存在性，其它情况标为「未核验」。

## 权限与数据

- 读取：通过 `ctx.sessionQuery` 读会话日志（`readSession`、`listSessions`、`readTitleSnapshots`）。
- 写入：只写 `$DSH_HOME/session-tutorial/`（教程库与导出目录），不碰工作区文件。
- 网络：不联网；教程里的链接只来自会话记录。
- HTTP 路由：`/api/session-tutorial/*` 全部声明 `auth: 'required'`，并要求请求来自 owner principal；不接受匿名调用。

## 兼容性

在 DSH `0.3.0-rc.5`（desktop profile）上开发与验证。宿主侧使用 `sessionQuery`、`tools`、`webServer`，浏览器侧使用 `slots`、`locale`、`layout` 四个公开接缝；没有依赖任何宿主私有 API。

`engines.dsh` 同时放行 0.3.x 与 0.4.0 预发行线（`>=0.3.0-rc.5 <0.4.0 || >=0.4.0-rc.1 <0.5.0`）。0.4.0-rc.1 宿主的对外契约已按其随附源码核对：`webServer.register` 的 `{ kind, path, auth, handler(req, res, peer) }`、`tools.register` 的 `name/parameters/output.schema/output.render/execute`（合法 JSON Schema 子集）、`sessionQuery` 的 `readSession/listSessions/readTitleSnapshots` 返回结构，以及浏览器侧 `sidebar.panellist`、`main`、`conversation.session.header.actions` 三个插槽与 `locale.register/bind`、`layout.selectPanel`。

---

## English summary

Turns one successful DeepSeek Harness session into an evidence-backed tutorial. Every step is a deterministic projection of the session log — commands, edits and tool calls with their `seq`, timestamp, duration and exit code — plus nine deterministic checks that say whether the tutorial can be trusted. No model call, no invented steps, no invented links. Tools: `tutorial_draft`, `tutorial_markdown`, `tutorial_list`. Everything is stored under `$DSH_HOME/session-tutorial`; HTTP routes require an authenticated owner principal.
