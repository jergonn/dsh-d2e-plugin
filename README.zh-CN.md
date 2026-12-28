<p align="center">
  <img src="icon.svg" width="76" alt="dsh-d2e-plugin 图标">
</p>

<h1 align="center">dsh-d2e-plugin</h1>

<p align="center"><strong>让 DeepSeek Harness 在 3D2Everything 里建模与装配。</strong></p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/jergonn/dsh-d2e-plugin/actions/workflows/test.yml"><img alt="test" src="https://github.com/jergonn/dsh-d2e-plugin/actions/workflows/test.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="License: MITNC-1.0" src="https://img.shields.io/badge/License-MITNC--1.0-orange.svg"></a>
  <img alt="为 DeepSeek Harness 构建" src="https://img.shields.io/badge/Built%20for-DeepSeek%20Harness-4c6ef5">
  <img alt="Node 22+" src="https://img.shields.io/badge/Node-22%2B-339933">
  <img alt="17 项测试通过" src="https://img.shields.io/badge/tests-17%20passing-2ea44f">
</p>

`dsh-d2e-plugin`（包名 `@local/d2e-dsh`）是 DeepSeek Harness（DSH）的 Host + Client 插件，用来把一个 DSH 对话连接到正在运行的 **3D2Everything** 桌面应用，让智能体获得绑定到项目的三维建模工具。桌面应用主工程位于 [jergonn/d2e](https://github.com/jergonn/d2e)。

DSH 继续负责对话、模型和凭据；3D2Everything 继续负责项目、装配求解、Sculta 几何和导出。插件只做两边的桥接。

<p align="center">
  <img src="docs/assets/workbench.png" width="880" alt="3D2Everything 工作台：真实 Sculta 装配与 DSH 在线状态">
</p>

## 目录

- [为什么是 dsh-d2e-plugin](#为什么是-dsh-d2e-plugin)
- [工作原理](#工作原理)
- [安装](#安装)
- [启用并绑定项目](#启用并绑定项目)
- [工具](#工具)
- [配置](#配置)
- [开发](#开发)
- [安全模型](#安全模型)
- [许可证](#许可证)

## 为什么是 dsh-d2e-plugin

- **按对话显式启用。** DSH 输入框里、模式选择后面有一个紧凑的 `3D2Everything` 控件。打开它、选择项目并绑定之前，这个对话里不会执行任何 d2e 操作。
- **项目隔离优先。** 每个对话只绑定一个 d2e 项目。所有状态读取和修改都携带明确的 `projectId`，不存在“回退到当前打开项目”的行为。
- **真正的三维能力。** 智能体可以创建零件和装配体、放置和约束实例、生成 Sculta 几何，并通过应用校验过的命令导出 STL / 3MF。
- **DSH 原生界面。** 只有一个很小的输入框控件和按需弹出的项目选择面板。不复制聊天窗口，不在每条回答下塞提示卡，不在 d2e 里配置模型。

## 工作原理

```mermaid
flowchart LR
    A["DSH 对话"] --> B["d2e 输入框控件"]
    B -->|"启用并绑定一次"| C["DSH Host 插件"]
    C -->|"带令牌的 127.0.0.1 API"| D["3D2Everything 桌面应用"]
    D --> E["项目 / 求解器 / Sculta"]
```

- **Client 半部分**渲染输入框小控件和项目选择面板，再通过 DSH 同源、需要认证的 Host 路由执行绑定或停用。
- **Host 半部分**用 DSH 的 storage domain 按 DSH Session id 保存 `{ projectId, projectName }`，为所有工具做启用门禁，并调用 3D2Everything 的本机回环 API。
- **3D2Everything** 在 `127.0.0.1` 暴露自己校验过的项目操作，并使用每次启动随机生成的令牌。它没有聊天界面、模型客户端或 API Key 存储。

## 安装

要求：

- DeepSeek Harness **0.4.x**（已在 `0.4.0-rc.1` 验证）
- Windows，并且 [**3D2Everything**](https://github.com/jergonn/d2e/releases/latest) 正在运行
- Node.js 22+（只用于运行插件测试）

在 DSH 里打开 **插件（Plugins）→ 添加插件**，选择本仓库目录，或者用插件管理器选择本地检出目录：

```powershell
git clone https://github.com/jergonn/dsh-d2e-plugin.git dsh-d2e-plugin
```

安装后会注册 16 个 `d2e_*` 工具、一个输入框控件和一个在线心跳。安装后实时生效，不需要重启 DSH。

## 启用并绑定项目

1. 启动 **3D2Everything**。
2. 在 DSH 对话输入框里找到模式/预设选择（例如 **Standard**）后面的 **3D2Everything** 小控件。
3. 点击它，选择项目，然后点 **启用并绑定**。
4. 控件会变成 `3D2Everything · 项目名`。从这时起，智能体才能操作这个项目。
5. 用 **更改绑定** 可以把该对话改绑到另一个项目，用 **停用插件** 可以解除绑定。未启用的对话无法调用任何 d2e 工具。

绑定按对话独立保存；子智能体和分叉会话会继承最近的父会话绑定。把 d2e 项目文件夹添加为 DSH 工作区只对 DSH 侧边栏分组有用，不会启用或绑定本插件。

## 工具

| 分组 | 工具 |
| --- | --- |
| 查看 | `d2e_status`、`d2e_state`、`d2e_refresh`、`d2e_sculta_reference` |
| 项目 | `d2e_create_project`（`empty` 或 `sampleAssembly` 模板） |
| 零件与几何 | `d2e_create_part`、`d2e_load_part_script`、`d2e_generate_part_geometry`、`d2e_export_part_geometry` |
| 装配 | `d2e_create_assembly`、`d2e_add_assembly_instance`、`d2e_remove_assembly_instance`、`d2e_set_instance_transform`、`d2e_set_instance_fixed`、`d2e_add_assembly_constraint`、`d2e_remove_assembly_constraint` |

先调用 `d2e_state`。它返回权威的 id、锚点、变换、约束和几何状态。长度单位是毫米；旋转是四元数 `[x, y, z, w]`。

写 Sculta 配方前先调用 `d2e_sculta_reference`。配方**默认单位是米**，用毫米建模时请以 `units("mm")` 开头。只接受一个闭合、水密实体。评估失败时配方可能已经保存，重试前先重新读取状态。

## 配置

插件只有一个可选字段，用于 3D2Everything 使用非默认应用数据位置时指定发现文件：

```yaml
config:
  controlFile: 'C:\Users\user\AppData\Roaming\com.threed2everything.desktop\d2e-automation.json'
```

环境变量 `D2E_CONTROL_FILE` 作用相同。该文件包含回环端口和本次启动的 bearer token，不要分享。

默认发现文件位置是 `%APPDATA%\com.threed2everything.desktop\d2e-automation.json`。插件每次调用都会重新读取，重启任意一个应用都不需要改配置。插件启用期间 DSH 每两秒发送一次心跳，d2e 状态栏据此显示 **DSH 在线** / **DSH 离线**。

## 开发

插件没有 npm 依赖，测试使用 Node 内置测试运行器和本地 mock API：

```powershell
node --test test/plugin.test.mjs
```

测试覆盖 16 个工具的注册与释放、启用门禁、显式项目 id、父子会话绑定继承、模板参数、参数校验、bind/disable Host 路由、令牌处理、重定向拒绝、心跳和 Client 插槽注册。

CI 会在每次 push 和 pull request 时通过 [`.github/workflows/test.yml`](.github/workflows/test.yml) 执行同一命令。

仓库结构：

```text
index.js            Host 插件：工具、绑定存储、回环 API 客户端、Host 路由
client.js           Client 半部分：输入框控件、项目选择、绑定/停用
cordis.patch.yml    DSH bundle 补丁
locale/             中英文插件元数据
test/               Node 测试套件
docs/assets/        本 README 使用的截图
icon.svg            插件图标
```

## 安全模型

- 所有 `d2e_*` 工具都受按对话绑定的门禁保护。没有绑定的会话在发出任何 HTTP 请求前就会收到 `d2e_not_enabled`。
- 模型没有更改或伪造绑定的工具。绑定只能由用户通过输入框控件完成。
- 每次已绑定的调用都会发送明确的 `projectId`。桌面应用在一个工作区互斥锁内完成目标选择和修改，因此 UI 切换项目无法把写入重定向到别的项目。
- 3D2Everything 自动接口只监听 `127.0.0.1`，所有请求都必须携带本次启动随机生成的令牌。插件拒绝重定向，也不会把令牌写入日志。
- 项目文件、Sculta 配方和导出结果都保留在本地 3D2Everything 项目中。

## 许可证

[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE) © 2026 jergonn

这是 source-available 许可，不是 OSI 认可的开源许可。它向除 Anthropic, PBC 及其关联方以外的所有人提供 MIT 式授权，并保留针对这些排除方的文本与数据挖掘权利。完整文本见 [LICENSE](LICENSE)。许可文本改编自 [The Shop 的 MITNC-1.0](https://github.com/the-shop/mitnc/blob/v1.1/versions/MITNC-1.0/LICENSE)。
