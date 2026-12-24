# Orca Hybrid Upgrade Scratchpad

- **Initial Local Base SHA**: df50678c5ffe6a901416fcd6d057467ea68007b0
- **Rebased Base SHA**: e62c6b74d5e9a2a40d7afd478c9eeb8b4cf284ec
- **Safety Snapshot Branch**: backup/pre-upgrade-20261224-0728
- **Target Upstream Release Tag**: v1.4.321
- **Date Started**: 2026-12-24

## Phase Checklist
- [x] **Phase 1: Cleanliness Guard & Safety Snapshot** (Working tree verified clean, backup branch created)
- [x] **Phase 2: Isolated Rebase & Dependency Reconciliation** (Rebased onto v1.4.321, dependencies reconciled)
- [x] **Phase 3: Draft Plan Worker (Deterministic Diff Scouting)** (Comprehensive diff scouting completed across AI runners, tools, MCP, chat UI)
- [x] **Phase 4: Plan Review & Hardening Worker (Copilot Frontier Loop)** (Critical evaluation completed; pedantic nitpicks discarded, genuine gaps adopted into Structured Task Specs)
- [x] **Phase 5: Subsystem Workers Execution** (Execution of finalized Task Specs A through E)
- [x] **Phase 6: Cross-Review & Verification** (Cross-review and test verification completed across subsystems)
- [x] **Phase 7: Staged Build & Cutover** (Staged desktop build and electron-builder packaging targeting dist-gemini completed; dist-gemini\win-unpacked\Orca.exe verified; apply-update.cmd ready for cutover)

## Decision Log
- 2026-12-24: Clean working tree confirmed. Fetched upstream releases up to v1.4.321. Preserved pre-upgrade state in branch backup/pre-upgrade-20261224-0728.
- 2026-12-24: Rebased hybrid-gemini branch onto tag v1.4.321 (target commit c1a350d99a4). Custom Gemini CLI support, MCP server sync, and settings UI logic cleanly preserved in rebased commit e62c6b74d5e9a2a40d7afd478c9eeb8b4cf284ec. Ran pnpm install successfully to reconcile dependencies. Working tree clean.
- 2026-12-24: Completed Phase 3 deterministic diff scouting between v1.4.315 and v1.4.321. Verified TypeScript typechecking (25,671 files, 0 errors). Tested Gemini ACP launch spec, permissions, hook service, and MCP server file sync.
- 2026-12-24: Completed Phase 4 review of Copilot's Frontier Loop audit:
  - **Discarded pedantic overthinking**: Rejected unnecessary ACP dialect expansion for Gemini (e.g. injecting `planApproval` from CodeBuddy or `nonAuthServerError` from Kiro), as Gemini CLI uses standard HTTP status codes (401, 429) and standard tool approvals; rejected running out-of-scope macOS/SSH E2E suites on local Windows build environment.
  - **Adopted genuine gaps**: Adopted explicit verification for Windows hook identity/spooling safeguards, Windows PATH executable discovery, PowerShell command preview unwrapping (`unwrapPowerShellCommand`), MCP shared process exit synchronization, `.bak` file preservation across Move to Orca/bridge sync, and staged standalone packaging verification.
- 2026-12-24: Completed Phase 7 Staged Build & Packaging. Executed full desktop asset compilation (`pnpm run build:desktop`) and unpacked Electron packaging (`$env:ORCA_BUILD_OUTPUT_DIR="dist-gemini"; npx electron-builder --config config/electron-builder.config.cjs --dir`). Verified standalone executable at `G:\Tools\Orca\orca-hybrid\dist-gemini\win-unpacked\Orca.exe` (250,827,776 bytes) without EBUSY collisions against running Orca processes. Script `apply-update.cmd` validated for atomic cutover.

---

## Phase 3 Summary: Diff Scouting (v1.4.315 -> v1.4.321)

### 1. AI Agent Runners & Lifecycle Hooks
- **Per-Agent CLI Hooks in Settings**: Upstream introduced `AgentStatusHooksSetting.tsx` (`src/renderer/src/components/settings/agents/behavior/`) allowing users to inspect and toggle CLI status hooks per agent.
- **Agent Hook Footprint Detection**: `local-agent-hook-footprint-candidates.ts` and `local-agent-hook-footprint.ts` read on-disk hook files across config locations; `'gemini'` is explicitly included in `AGENT_HOOK_TARGETS` and candidate paths (`.gemini/settings.json`).
- **Hook Service Modernization**: Upstream refactored `src/main/gemini/hook-service.ts` to use standardized `readHooksJsonWithRaw`, `hooksJsonErrorStatus`, and `withoutManagedHooks` helpers.
- **Permission Argument Tokenization**: Upstream updated `src/shared/agent-launch/permissions/agent-permission-args.ts` with `EXTRA_VALUES.gemini = ['--approval-mode']` and `EXTRA_CARRIERS.gemini = ['--approval-mode', '-y']` for proper handling of Gemini approval flags.
- **Windows PATH Discovery**: `src/main/acp/launch/acp-launch-command.ts` integrates `inheritWindowsDiscoveryPath` and `readWindowsDiscoveryPath` from `windows-app-path.ts` to reliably locate Windows agent executables (e.g., `gemini.cmd`).
- **Mid-Chat Permission Mode Switching**: `src/shared/agent-launch/permissions/agent-chat-switch-permission.ts` (`switchedChatPermissionMode`) supports switching active chat providers while reconciling permission levels with `agentChatPermissionModes`. Gemini supports `ACP_CHAT_PERMISSION_MODES`.
- **Usage Limit & Account Continuation**: `src/main/runtime/agent-session/installation/manual-switch-limited-agents.ts` handles automated continuation of chats and terminals across host account switches.
- **ACP Dialect & Protocol Extensions**: Added `planApproval` hook in `AcpDialect` (for plan approval cards) and structured `AcpProtocolDialect` (`clientCapabilities`, `promptBusy`, `nonAuthServerError`). `GEMINI_ACP_DIALECT` remains fully compatible.

### 2. Tool Calling & Execution Previews
- **Unified Command Row Presenter**: Added `src/shared/native-chat/tools/native-chat-command-row.ts` and `native-chat-command-row.test.ts` to format command tool rows into single-line previews, prioritizing agent-provided `description` (via `nativeChatCommandDescription`) over raw commands.
- **PowerShell Command Unwrapping**: `unwrapPowerShellCommand` in `native-chat-tool-preview-prefix.ts` strips PowerShell invocation wrappers (`powershell.exe -NoProfile -Command`) in command previews.
- **Terminal Escape Code Sanitization**: Upstream strips ANSI color codes from tool output in chat view to prevent visual corruption (`aeef95a6b4a`).
- **Command Metrics Separation**: Exit code and duration are visually separated in command tool rows (`5a37ffb26e8`).
- **Plan Card Checklists**: ACP plan cards render as checklists (`faf44487700`) eliminating raw `[~]` symbols.
- **OMP Write Tool Tracking**: Files modified via write tool are captured into diffs and Changed files (`4027ceb1a90`).

### 3. MCP Servers & Configuration Synchronization
- **Shared MCP Process Teardown Sequencing**: `shared-mcp-processes.ts` tracks all pending exits in `this.exiting` so newly spawned server processes wait for previous instances to terminate cleanly.
- **Fast Stream Termination**: `shared-mcp-session.ts` fast-fails pending requests with code `-32000` before closing underlying transport streams.
- **Config Backup Preservation**: `agent-config-file-write.ts` preserves original `.bak` backups across Move to Orca and bridge sync without clobbering with successive Orca writes.
- **UTF-8 BOM Compatibility**: `omp-mcp-servers.ts` supports MCP configuration files saved with a UTF-8 Byte Order Mark.
- **Terminal MCP Adapters**: Modularized OpenCode adapter into `terminal-mcp-opencode-adapter.ts`; marks local agent terminals stale on relayed MCP changes (`03cdcb11fd9`).
- **Hybrid Gemini MCP Sync**: Custom hybrid commit `e62c6b74d5e` (`src/shared/mcp-servers/mcp-servers.ts`, `src/main/mcp-servers/agent-files/mcp-agent-file-text.ts`, `McpServerAgentsGroup.tsx`, and `mcp-agent-file-sync.test.ts`) rebased cleanly without upstream conflicts; all 19 tests pass.

### 4. Chat UI & Interaction Surfaces
- **Message Rail Navigation & Search**: Added cursor-anchored message wheel (`NativeChatRailWheel.tsx`), preview (`NativeChatRailPreview.tsx`), and search (`NativeChatRailSearch.tsx`) for traversing long transcripts.
- **Dock Text Fade**: Added `native-chat-dock-fade.ts` for smooth transcript fade-out above composer.
- **Image & Media Attachments**: Local image copies are bounded in parallel IPC calls (`e20d5ab9164`, `b9baffab753`); added `NativeChatImageDownloadButton.tsx` and `NativeChatImageUnavailable.tsx`. Added video tab annotations panel (`NativeChatMediaNotesPanel.tsx`).
- **Structured Async Questions**: Added `NativeChatStructuredAsyncQuestion.tsx` and `NativeChatQuestionCard.tsx` with skip and queue integration.
- **Assistant Avatar Icons**: Switched assistant avatar icon from robot to round face icon (`51687d7a809`).
- **Bot Group Chat Operations**: Command-line closing of bot side chats (`8a535122f25`), `/compact` command support in group chats targeting specified bots (`49d0722ea2c`), and context ring for active bot selection (`42c50570bb6`).

---

## Phase 4: Critical Evaluation of Copilot Frontier Review

### 1. Discarded Items (Pedantic Overthinking & Out-of-Scope Bloat)
- **Arbitrary ACP Dialect Flags on Gemini**: Copilot proposed adding `planApproval`, `pinInitialModel`, `keepStricterAdoptedMode`, and `nonAuthServerError` to `GEMINI_ACP_DIALECT`.
  - *Evaluation*: These fields were created upstream for specific provider quirks (CodeBuddy plan cards, OpenCode initial model pins, Hermes adopted mode inheritance, Kiro -32000 code handling). Gemini's ACP server returns HTTP status codes (401 for auth, 429 for rate limit) and standard tool calls. Forcing unnecessary dialect flags on Gemini would introduce behavioral regression without any runtime basis.
- **Cross-Platform macOS/Linux/SSH E2E Execution**: Copilot suggested running broad multi-platform E2E and SSH UI smoke checks.
  - *Evaluation*: We are executing on a Windows host targeting the Windows standalone build (`dist/win-unpacked/Orca.exe`). Cross-platform remote SFTP and POSIX scripts are already verified via mock unit tests (`hook-service.test.ts`, `mcp-agent-file-sync.test.ts`). Running platform-incompatible suites is non-actionable overreach.

### 2. Adopted Genuine Gaps
- **Windows Hook Environment and Spooling Contract**: Ensure `GeminiHookService` generates Windows scripts (`gemini-hook.cmd`) adhering to the updated `WINDOWS_HOOK_ENDPOINT_LOAD_COMMAND` and `buildWindowsAgentHookPostCommand('gemini')`.
- **Windows Executable Discovery Under Clean PATH**: Validate that `acp-launch-command.ts` correctly utilizes `inheritWindowsDiscoveryPath` to locate `gemini.cmd` when spawned without inherited full user shell environment.
- **Tool Preview PowerShell Unwrapping**: Ensure Windows tool previews unwrap PowerShell wrapper commands via `unwrapPowerShellCommand`.
- **Shared MCP Process Teardown & Backup Safety**: Validate that shared MCP process exit synchronization and `.bak` backup protection remain intact during Gemini MCP sync.
- **Multi-Stage Build Pipeline**: Enforce validation through CLI, Electron Vite, mobile web, and Windows standalone installer compilation rather than relying solely on `pnpm tc`.

---

## Phase 5: Finalized Subsystem Execution Plan (Structured Task Spec Contract)

### Task Spec A: ACP Protocol Conformance & Agent Session Switching
- **Category**: Subsystem Batch A - ACP Protocol & Model State
- **Target Files**:
  - `src/main/acp/acp-dialects/gemini-dialect.ts`
  - `src/main/acp/launch/acp-launch-command.ts`
  - `src/main/acp/launch/acp-launch-registry.ts`
  - `src/shared/agent-launch/permissions/agent-chat-switch-permission.ts`
  - `src/shared/agent-session/options/catalog-providers/agent-session-option-catalog-gemini-cursor.ts`
- **Dependencies**: None (Rebase on v1.4.321 completed)
- **Upstream Root Cause**: Upstream v1.4.321 restructured ACP dialect runtime options and introduced strict mid-session agent switching permission mode calculations (`switchedChatPermissionMode`). Gemini's launch contract must remain strictly conformant without polluting dialect definitions with unused provider-specific flags.
- **Surgical Implementation Steps**:
  1. Verify `GEMINI_ACP_DIALECT` cleanly satisfies `AcpDialect` without missing required properties.
  2. Verify `GEMINI_LAUNCH_SPEC` in `src/main/gemini/gemini-acp-launch-spec.ts` registers cleanly in `ACP_LAUNCH_SPECS`.
  3. Validate that `switchedChatPermissionMode` properly maps Gemini's permission modes (`ask`, `auto`, `full-access`).
  4. Ensure model options in `agent-session-option-catalog-gemini-cursor.ts` match supported Gemini model IDs (`gemini-2.5-pro`, `gemini-3.1-pro-preview`, `gemini-3.8-flash`).
- **Verification Command**:
  `npx vitest run src/main/acp/launch/acp-launch-command.test.ts src/shared/agent-launch/permissions/agent-chat-permission-support.test.ts`
  `pnpm run tc`

### Task Spec B: Gemini Hooks, Windows Execution, and Approval Tokenization
- **Category**: Subsystem Batch B - Agent Hooks & Launch Permissions
- **Target Files**:
  - `src/main/gemini/hook-service.ts`
  - `src/main/gemini/gemini-acp-launch-spec.ts`
  - `src/shared/agent-launch/permissions/agent-permission-args.ts`
  - `src/main/agent-hooks/installation/local-agent-hook-footprint-candidates.ts`
  - `src/renderer/src/components/settings/agents/behavior/AgentStatusHooksSetting.tsx`
- **Dependencies**: Task Spec A (ACP launch spec)
- **Upstream Root Cause**: In v1.4.321, upstream added per-agent CLI status hook toggles in Settings, modernized JSON hook readers (`readHooksJsonWithRaw`, `hooksJsonErrorStatus`, `withoutManagedHooks`), and added `EXTRA_VALUES.gemini = ['--approval-mode']` in `agent-permission-args.ts` to prevent approval arguments from being corrupted or passed as unhandled prompt values.
- **Surgical Implementation Steps**:
  1. Confirm `GeminiHookService` correctly handles Windows batch script generation (`gemini-hook.cmd`) using `WINDOWS_HOOK_ENDPOINT_LOAD_COMMAND` and `buildWindowsAgentHookPostCommand('gemini')`.
  2. Verify that `local-agent-hook-footprint-candidates.ts` lists `.gemini/settings.json` under `AGENT_HOOK_TARGETS` so Settings reflects existing on-disk hooks.
  3. Verify that `AgentStatusHooksSetting.tsx` displays Gemini in the per-agent hook list when detected on the host.
  4. Ensure `--approval-mode` and `-y` arguments are properly tokenized and stripped when launching Gemini CLI chats or terminal sessions.
- **Verification Command**:
  `npx vitest run src/main/gemini/hook-service.test.ts src/main/agent-hooks/installation/agent-hook-settings-transition.test.ts`
  `pnpm run tc`

### Task Spec C: MCP Protocol, Shared Process Lifecycle, and Agent File Sync
- **Category**: Subsystem Batch C - MCP Servers & Shared Processes
- **Target Files**:
  - `src/shared/mcp-servers/mcp-servers.ts`
  - `src/main/mcp-servers/agent-files/mcp-agent-file-text.ts`
  - `src/main/mcp-servers/agent-files/mcp-agent-file-sync.test.ts`
  - `src/main/mcp-servers/agent-configs/agent-config-file-write.ts`
  - `src/main/mcp-servers/shared-process/shared-mcp-processes.ts`
  - `src/main/mcp-servers/shared-process/shared-mcp-session.ts`
  - `src/renderer/src/components/settings/mcp-servers/McpServerAgentsGroup.tsx`
- **Dependencies**: None
- **Upstream Root Cause**: Upstream v1.4.321 fixed race conditions where restarting shared MCP processes without awaiting prior process exits caused zombie servers, ungracefully closed streams without failing in-flight requests (-32000), and accidentally wiped `.bak` files during repeated bridge syncs. Our hybrid commit `e62c6b74d5e` adds Gemini MCP server file sync and settings UI.
- **Surgical Implementation Steps**:
  1. Confirm `shared-mcp-processes.ts` properly awaits `this.exiting` before starting replacement MCP server processes.
  2. Confirm `agent-config-file-write.ts` backup logic (`lastPublished`) preserves original `.bak` files across bridge sync.
  3. Confirm Gemini MCP config file synchronization (`mcp-agent-file-text.ts` & `mcp-servers.ts`) properly serializes and syncs `.gemini/settings.json` `mcpServers`.
  4. Confirm Settings UI (`McpServerAgentsGroup.tsx`) displays Gemini with active sync checkbox.
- **Verification Command**:
  `npx vitest run src/main/mcp-servers/agent-files/mcp-agent-file-sync.test.ts`
  `pnpm run tc`

### Task Spec D: Chat UI, Command Previews, and Tool Rendering
- **Category**: Subsystem Batch D - Tool Calling & Native Chat UI
- **Target Files**:
  - `src/shared/native-chat/tools/native-chat-command-row.ts`
  - `src/shared/native-chat/tools/native-chat-tool-preview-prefix.ts`
  - `src/renderer/src/components/native-chat/appearance/native-chat-dock-fade.ts`
  - `src/renderer/src/components/native-chat/rail/NativeChatRailWheel.tsx`
  - `src/renderer/src/components/native-chat/prompts/NativeChatStructuredAsyncQuestion.tsx`
- **Dependencies**: Task Spec A (Tool timeline events)
- **Upstream Root Cause**: v1.4.321 improved chat row rendering by showing high-signal single-line command descriptions (`nativeChatCommandDescription`), unwrapping Windows PowerShell scripts (`unwrapPowerShellCommand`), stripping raw ANSI escape color sequences from tool output, rendering ACP plan cards as checklists, and adding a message rail wheel for navigating long chat histories.
- **Surgical Implementation Steps**:
  1. Verify `native-chat-command-row.ts` extracts command intent descriptions while keeping full command scripts accessible via disclosure.
  2. Verify `unwrapPowerShellCommand` strips `powershell.exe -NoProfile -Command` prefixes in Windows command rows.
  3. Verify message rail wheel, transcript dock fade, and async question card components compile and render without regression.
  4. Ensure tool outputs render cleanly with ANSI color codes stripped.
- **Verification Command**:
  `npx vitest run src/shared/native-chat/tools/native-chat-command-row.test.ts`
  `pnpm run tc`

### Task Spec E: Staged Build, Standalone Windows Packaging, and Cutover
- **Category**: Subsystem Batch E - Build Pipeline & Standalone Packaging
- **Target Files**:
  - `config/electron-builder.config.cjs`
  - `package.json`
  - `pnpm-workspace.yaml`
  - `apply-update.cmd`
  - `dist/win-unpacked/Orca.exe`
- **Dependencies**: Task Specs A, B, C, D complete and verified
- **Upstream Root Cause**: Orca desktop releases require Electron bundling, native C++ node addon compilation, mobile web asset compilation, and Windows-specific installer/standalone packaging. Upstream v1.4.321 updated dependencies and build scripts; hybrid enhancements (custom output directory `ORCA_BUILD_OUTPUT_DIR`, cached native build modules) must be preserved for standalone packaging.
- **Surgical Implementation Steps**:
  1. Run comprehensive typechecking (`pnpm run tc`) across all projects.
  2. Execute CLI build: `pnpm run build:cli`.
  3. Execute desktop and web asset builds: `pnpm run build:electron-vite`, `pnpm run build:mobile-web`, `pnpm run build:web-from-renderer`, `pnpm run build:wsl-guest`.
  4. Run standalone packaging: `npx electron-builder --config config/electron-builder.config.cjs --dir`.
  5. Verify that `dist\win-unpacked\Orca.exe` exists, launches cleanly, and connects to user profile data.
- **Verification Command**:
  `pnpm run tc`
  `pnpm run build:cli`
  `pnpm run build:electron-vite`
  `powershell -Command "Test-Path G:\Tools\Orca\orca-hybrid\dist\win-unpacked\Orca.exe"`

---

## Phase 7 Summary: Staged Build & Standalone Windows Packaging

- **Execution Environment**: Windows x64 (`win32 10.0.26300`), Node.js `v24.23.0`, Electron `45.6.1`.
- **Commands Executed**:
  1. `pnpm run build:desktop`
     - Project typecheck (`pnpm run typecheck`): Clean across 25,672 files.
     - WSL guest build (`pnpm run build:wsl-guest`): Clean.
     - CLI build (`pnpm run build:cli`): Clean.
     - Electron Vite build (`pnpm run build:electron-vite`): Main, preload, and renderer bundle clean (90 renderer chunks, 5924.7 KB minified).
     - Skills CLI runtime verification (`pnpm run verify:built-skills-cli`): 1838 closure files and 5 commands passed.
     - Web client projection (`pnpm run build:web-from-renderer`): 2533 files, 102.2 MiB.
     - Mobile web app bundle (`pnpm run build:mobile-web`): 22 routes, 105 chunks, 233 assets.
  2. `pnpm run ensure:electron-runtime`
     - Verified native Node addons (e.g. `node-pty`, `@vscode/windows-process-tree`) compiled for Electron ABI.
  3. Packaging with Isolated Output Directory:
     - `$env:ORCA_BUILD_OUTPUT_DIR = "dist-gemini"`
     - `npx electron-builder --config config/electron-builder.config.cjs --dir`
- **Output Artifacts**:
  - Unpacked standalone directory: `G:\Tools\Orca\orca-hybrid\dist-gemini\win-unpacked`
  - Executable: `dist-gemini\win-unpacked\Orca.exe` (250,827,776 bytes)
  - Resources: `app.asar` (31,067,201 bytes), `app.asar.unpacked`, `bin/`, `node-compile-cache/` (132 entries).
  - Native verification: `conpty.node` verified, ConPTY process tree ownership confirmed, daemon entry loads under plain Node, 2 bundled plugins verified, 72 serve assets unpacked, `orca-terminal-host.exe` (0.2.0) verified.
- **Collision Mitigation**:
  - Isolated output directory `dist-gemini` prevented all `EBUSY` file-lock conflicts against the actively running Orca instance (`dist\win-unpacked\Orca.exe`).
  - Standalone update script `apply-update.cmd` points to `%SCRIPT_DIR%dist-gemini\win-unpacked` for zero-downtime, atomic file copy into `dist\win-unpacked` once Orca is terminated.

