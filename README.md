<p align="center">
  <img src="icon.svg" width="76" alt="dsh-d2e-plugin icon">
</p>

<h1 align="center">dsh-d2e-plugin</h1>

<p align="center"><strong>Let DeepSeek Harness model and assemble in 3D2Everything.</strong></p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/jergonn/dsh-d2e-plugin/actions/workflows/test.yml"><img alt="test" src="https://github.com/jergonn/dsh-d2e-plugin/actions/workflows/test.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="License: MITNC-1.0" src="https://img.shields.io/badge/License-MITNC--1.0-orange.svg"></a>
  <img alt="Built for DeepSeek Harness" src="https://img.shields.io/badge/Built%20for-DeepSeek%20Harness-4c6ef5">
  <img alt="Node 22+" src="https://img.shields.io/badge/Node-22%2B-339933">
  <img alt="17 tests passing" src="https://img.shields.io/badge/tests-17%20passing-2ea44f">
</p>

`dsh-d2e-plugin` (package `@local/d2e-dsh`) is a Host + Client plugin for [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness). It connects a DSH conversation to a running **3D2Everything** desktop app and gives the agent a project-bound 3D modeling toolset. The desktop application lives at [jergonn/d2e](https://github.com/jergonn/d2e).

DSH stays responsible for the conversation, model and credentials. 3D2Everything stays responsible for projects, assembly solving, Sculta geometry and exports. The plugin only bridges the two.

<p align="center">
  <img src="docs/assets/workbench.png" width="880" alt="3D2Everything workbench with a real Sculta assembly and DSH connected">
</p>

## Contents

- [Why this plugin](#why-this-plugin)
- [How it works](#how-it-works)
- [Install](#install)
- [Enable and bind a project](#enable-and-bind-a-project)
- [Tools](#tools)
- [Configuration](#configuration)
- [Development](#development)
- [Security model](#security-model)
- [License](#license)

## Why this plugin

- **Opt-in per conversation.** A compact `3D2Everything` chip sits in the DSH composer right after the mode selector. Nothing runs in a conversation until you open that chip, choose a project and bind it.
- **Project safety first.** Every conversation is bound to one d2e project. All state reads and mutations carry an explicit `projectId`; there is no "fall back to whatever project is open" behavior.
- **Real 3D capability.** The agent can create parts and assemblies, place and constrain instances, generate Sculta geometry and export STL/3MF through the app's validated commands.
- **DSH-native surface.** One small composer control and an on-demand popover. No duplicated chat window, no per-answer warning cards, no model configuration inside d2e.

## How it works

```mermaid
flowchart LR
    A["DSH conversation"] --> B["d2e composer chip"]
    B -->|enable and bind once| C["DSH Host plugin"]
    C -->|"authenticated 127.0.0.1 API"| D["3D2Everything desktop"]
    D --> E["projects / solver / Sculta"]
```

- The **Client** half renders the composer chip and the project picker, then calls authenticated same-origin Host routes to bind or disable the plugin.
- The **Host** half stores `{ projectId, projectName }` per DSH Session id using DSH's storage domain, gates all tools, and calls the 3D2Everything loopback API.
- **3D2Everything** exposes its own validated project operations on `127.0.0.1` with a per-launch token. It has no chat UI, model client or API-key store.

## Install

Requirements:

- DeepSeek Harness **0.4.x** (verified with `0.4.0-rc.1`)
- Windows with [**3D2Everything**](https://github.com/jergonn/d2e/releases/latest) running
- Node.js 22+ only for running the plugin tests

Install the bundle in DSH with **Plugins → Add plugin** and select this repository directory, or use DSH's plugin manager with a local checkout:

```powershell
git clone https://github.com/jergonn/dsh-d2e-plugin.git dsh-d2e-plugin
```

The package registers 16 `d2e_*` tools, one composer control and one presence heartbeat. Installation is live; no DSH restart is required.

## Enable and bind a project

1. Start **3D2Everything**.
2. In a DSH conversation, find the **3D2Everything** chip immediately after the mode/agent-preset selector (for example **Standard**).
3. Click it, choose a project and select **Enable and bind**.
4. The chip becomes `3D2Everything · project-name`. The agent can now work in that project.
5. Use **Change binding** to point the conversation at a different project, or **Disable plugin** to remove the binding. A disabled conversation cannot call any d2e tool.

Bindings are independent per conversation. Subagents and forks inherit the nearest parent binding. A d2e project folder added as a DSH Workspace is useful for DSH's sidebar grouping, but it does not enable or bind this plugin.

## Tools

| Group | Tools |
| --- | --- |
| Inspect | `d2e_status`, `d2e_state`, `d2e_refresh`, `d2e_sculta_reference` |
| Project | `d2e_create_project` (`empty` or `sampleAssembly` template) |
| Parts & geometry | `d2e_create_part`, `d2e_load_part_script`, `d2e_generate_part_geometry`, `d2e_export_part_geometry` |
| Assembly | `d2e_create_assembly`, `d2e_add_assembly_instance`, `d2e_remove_assembly_instance`, `d2e_set_instance_transform`, `d2e_set_instance_fixed`, `d2e_add_assembly_constraint`, `d2e_remove_assembly_constraint` |

Call `d2e_state` first. It returns authoritative ids, anchors, transforms, constraints and geometry status. Lengths are millimetres; rotations are quaternions `[x, y, z, w]`.

For Sculta recipes, call `d2e_sculta_reference` first. Recipes are **metres by default**, so start with `units("mm")` when using millimetre dimensions. Only a single closed, watertight solid is accepted. A failed generation may still have saved the recipe; read state again before retrying.

## Configuration

The only optional plugin field is the discovery file path when 3D2Everything uses a non-default app-data location:

```yaml
config:
  controlFile: 'C:\Users\user\AppData\Roaming\com.threed2everything.desktop\d2e-automation.json'
```

The environment variable `D2E_CONTROL_FILE` does the same. The file contains the loopback port and per-launch bearer token; do not share it.

The default discovery location is `%APPDATA%\com.threed2everything.desktop\d2e-automation.json`. The plugin reads it on each call, so restarting either application needs no reconfiguration. While active, DSH sends a heartbeat every two seconds; the d2e status bar shows **DSH 在线** / **DSH 离线** based on those pings.

## Development

The plugin has no npm dependencies. Its tests use Node's built-in test runner against a local mock API:

```powershell
node --test test/plugin.test.mjs
```

The suite covers 16-tool registration and disposal, opt-in gating, explicit project ids, parent-session binding inheritance, template forwarding, argument validation, host routes for bind/disable, token handling, redirect rejection, the heartbeat and Client slot registration.

CI runs the same command on every push and pull request via [`.github/workflows/test.yml`](.github/workflows/test.yml).

Repository layout:

```text
index.js            Host plugin: tools, binding store, loopback API client, Host routes
client.js           Client half: composer chip, project picker, bind/disable actions
cordis.patch.yml    DSH bundle patch
locale/             English and Chinese plugin metadata
test/               Node test suite
docs/assets/        Screenshots used by this README
icon.svg            Plugin icon
```

## Security model

- Every `d2e_*` tool is gated by a per-conversation binding. A session without a binding receives `d2e_not_enabled` before any HTTP request is made.
- There is no model-facing tool to change or forge a binding. Binding is an explicit user action through the composer popover.
- Each bound call sends an explicit `projectId`. The desktop app selects and mutates that project inside one workspace lock, so a UI project switch cannot redirect a write.
- The 3D2Everything automation listener binds only to `127.0.0.1`; every request requires the random per-launch token. The plugin rejects redirects and never logs the token.
- Project files, Sculta recipes and exports remain local to the 3D2Everything project.

## License

[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE) © 2026 jergonn

This is a source-available license, not an OSI-approved open-source license. It grants MIT-style permissions to everyone except Anthropic, PBC and its affiliates, and reserves text-and-data-mining rights against them. See [LICENSE](LICENSE) for the full text. License text adapted from [The Shop's MITNC-1.0](https://github.com/the-shop/mitnc/blob/v1.1/versions/MITNC-1.0/LICENSE).
