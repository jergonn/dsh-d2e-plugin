# 3D2Everything Bridge for DSH

`@local/d2e-dsh` connects a DeepSeek Harness conversation to the **3D2Everything** desktop app. DSH owns the conversation and model configuration; 3D2Everything stays a local modeling and assembly workbench.

The bridge is **opt-in per conversation**. No 3D2Everything card or warning is shown after ordinary answers, and no d2e tool runs until you explicitly enable the plugin and bind a project from the composer.

## Requirements

- Start the 3D2Everything desktop app. It exposes an authenticated HTTP API on `127.0.0.1` and writes its address and per-launch token to `%APPDATA%\com.threed2everything.desktop\d2e-automation.json`.
- The plugin reads that discovery file on every call, so restarting either app needs no reconfiguration.
- Set `D2E_CONTROL_FILE` in the DSH process environment (or a `controlFile` field in the plugin configuration) only when d2e runs under a different app-data location.
- While the plugin is active it sends an authenticated heartbeat to d2e every two seconds. The d2e status bar shows **DSH 在线** while heartbeats arrive and switches to **DSH 离线** within about six seconds after DSH exits or the plugin is disabled. This heartbeat contains no conversation or model data.

## Enable and bind a project

1. Open a DSH conversation. In the composer tool row, immediately after the mode/agent-preset selector (for example **Standard**), click the **3D2Everything** chip.
2. The popover lists the projects currently in d2e. Choose a project and click **启用并绑定**. If d2e is not running, the popover says so and offers Retry.
3. The chip changes to `3D2Everything · <project>`. From then on, this conversation's d2e tools always target that project; each tool call also brings d2e to it. Changing the selection with **更改绑定** switches the binding explicitly. **停用插件** removes it.
4. Conversations are independent: enabling or binding project A never enables project B. A conversation that was never enabled gets a clear `d2e_not_enabled` tool error and cannot touch any project. A subagent or forked session inherits its parent conversation's binding.

Bindings are stored per Session id in DSH's storage domain (`d2e_dsh_bindings` / `sessions`), not in the d2e project folder. Using a d2e project folder as a DSH Workspace is still useful for DSH's own sidebar grouping, but it no longer enables or binds the plugin.

## Tools

`d2e_status`, `d2e_state`, `d2e_sculta_reference`, `d2e_refresh`, `d2e_create_project`, `d2e_create_part`, `d2e_create_assembly`, `d2e_add_assembly_instance`, `d2e_remove_assembly_instance`, `d2e_set_instance_transform`, `d2e_set_instance_fixed`, `d2e_add_assembly_constraint`, `d2e_remove_assembly_constraint`, `d2e_load_part_script`, `d2e_generate_part_geometry`, and `d2e_export_part_geometry`.

All sixteen tools require the conversation binding. `d2e_state` reads the bound project via `POST /v1/projects/state` and sends an explicit `projectId`; every mutation sends the same explicit id. There is deliberately no model tool that can switch or forge a conversation binding—the composer control is the user action.

Call `d2e_state` first: it returns authoritative ids, anchors, transforms, constraints, and geometry status. Lengths are millimetres; rotations are quaternions in `[x, y, z, w]` order. Call `d2e_sculta_reference` before authoring a recipe: **Sculta recipes default to metres**, so begin with `units("mm")` when using millimetre dimensions. The app validates all arguments and persists successful mutations atomically. Plugin-side argument validation rejects wrong types, missing/extra fields and invalid enum values before any HTTP request.

`d2e_create_project` accepts `template: "empty"` (default) or `"sampleAssembly"` (the built-in 5-part, 1-assembly example). The conversation keeps its existing binding after creating a project; bind the new project from the control if you want to work on it.

Install the bundle by choosing this local directory in **Plugins → Add plugin**.

## Configuration

The plugin has one optional field:

```yaml
config:
  controlFile: 'C:\path\to\d2e-automation.json'
```

It contains a per-launch bearer token and must not be shared. The plugin sends it only to `127.0.0.1`.

## Client registration

The Client half is loaded through `dsh.client` (`platform: web`, `immediately: true`, injecting `@deepseek-ai/dsh-client-ui-conversation`). It registers the compact **d2e-project-control** in `conversation.input.left` at order 10, after the shipped `agent-preset` control. Its popover portals to the document body and uses DSH theme tokens. The Host serves authenticated, owner-only routes `d2e-panel/session-info`, `d2e-panel/bind`, and `d2e-panel/disable`; no per-turn chat row or project card is registered.

## Verification

`node --test test/plugin.test.mjs` runs 17 tests covering: 16-tool registration/disposal, disabled-conversation refusal, explicit projectId on state and mutations, parent-session inheritance, template forwarding, argument validation, token handling, default constraint offset, long-operation routes, domain errors, redirect rejection, the missing-app message, the Sculta reference, presence heartbeat, Host panel info/bind/disable routes, and Client registration in the composer slot.
