# dsh-prompt-scatter

[![license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**English** · [简体中文](README.zh-CN.md)

A prompt optimizer for the [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) composer.

> **Not on npm yet.** Install from a local checkout (see [Install](#install)).

> Renamed from `dsh-prompt-optimizer` in 0.2.0. Package name, plugin id, routes
> (`/api/dsh-prompt-scatter`), style prefix (`dsh-ps-*`) and storage keys all
> moved together, so the two cannot be installed side by side.

A small sparkle button appears in the composer. Click it and the session's
**current model** rewrites your draft into a better prompt. The result lands in
a preview card first — nothing touches your input until you accept it. Turn on
multi-round mode and each round also proposes three directions for what to
improve next, plus a box to write your own.

## Features

- **Preview before replace** — the rewrite streams into a card; the composer is
  only written when you press Replace, and never before.
- **Uses your current model** — no separate API key, no second provider config.
  Whatever provider/model the session has selected is what optimizes.
- **Multi-round with a version chain** — each round builds on the previous one.
  Every version is kept; you can roll back to any of them and continue from
  there, which forks the chain without deleting anything.
- **Three directions per round, from different dimensions** — constraints,
  output format, role, success criteria, input handling, edge cases. Directions
  already used in earlier rounds are excluded, so consecutive rounds do not
  repeat the same advice. Write your own if none fit.
- **Editable result** — the result area is a real textarea. What gets written
  back is what you edited, not what the model produced.
- **Session-aware** — the optimization reads the session's recent conversation
  as background, so the rewrite fits what you are working on instead of judging
  the draft in isolation. Default: last 3 turns, ~2000 characters, configurable.
- **Optional interaction tuning** — a switch folds five interaction rules
  (narrate while working, speak up when you need a human, how to ask, budget
  your verification, plain speech) into the rewritten prompt. Off by default,
  and when on it applies to that one optimization only.
- **Optional output discipline** — a second switch folds four rules against
  over-detailing and looping (no detail for detail's sake, a depth budget, no
  restating, an explicit exit condition) into the rewritten prompt. It states
  where thoroughness is still required, so it does not teach the model to skimp.
- **Output-quality probe** — before optimizing, the draft is checked for
  repetition loops, useless-detail padding and filler phrasing; each detected
  issue appends one corrective rule to the system prompt.
- **Stops cleanly** — a real abort path; stopping restores your original draft.
- **Local only** — the HTTP routes reject anything that is not a loopback
  request, are POST-only, and are capped on body and prompt size.

## Install

Supports DSH `>= 0.2.0-rc.2 < 0.4.0-0` (declared in `engines.dsh`, including `0.3.0-rc.2` / `0.3.0-rc.3`; note that DSH `0.3.0` itself requires Node.js `>= 24.22.3` or `>= 26.13.1`).

After cloning this repository, install the checkout into a DSH profile:
```sh
dsh plugin --profile web add file:/absolute/path/to/dsh-scatter
```

Or open **Settings → Plugins → Add plugin** and enter the absolute checkout path.

### Package contents

The package carries both halves and the bundle patch. Use the DSH plugin
installer to load it into a profile; ordinary `npm install` does not enable
the bundle. The host provides these dependencies at runtime:

- `@deepseek-ai/dsh-llm`, `@deepseek-ai/cordis` — declared as peers, resolved
  from the kernel's own `node_modules` (which is how official DSH plugins do it
  too)
- `react`, `react-dom`, `@deepseek-ai/dsh-client-ui-primitives` — browser-side
  shell modules handed to every bundle by the host

So installing into a profile with a working DSH kernel needs no extra steps.
Only `@deepseek-ai/schemastery` comes along as a real dependency, for config
validation.

## Usage

| Action | Result |
| --- | --- |
| Click the sparkle button | Optimizes the current draft and shows the result in a preview card |
| **Replace input** | Writes the preview (or your edits) into the composer |
| **Multi-round** on | Opens the multi-round panel; each round keeps a version |
| Pick a direction | Starts the next round on top of the current version |
| **Write your own direction** | Same, with a direction you type |
| **History** | Lists every version; roll back to any of them |
| **Replace input** in multi-round | Collapses the editor, keeps the direction list |
| **Expand** | Brings the editor back after accepting |
| **End multi-round** | Clears the chain and the session cache |

Multi-round state is kept in `sessionStorage` per session, so a page reload
keeps the chain. It is cleared once the prompt is actually sent — detected as
"the session transitions from idle to running while the draft is empty" —
because the chain belongs to the prompt that was just consumed.

## How it works

Two halves, both plain modules:

**Host** (`lib/index.js`) registers two exact routes on the local web server:

| Route | Purpose |
| --- | --- |
| `POST /api/dsh-prompt-scatter` | SSE stream; `mode` selects `optimize`, `continue` or `directions` |
| `POST /api/dsh-prompt-scatter/stop` | Aborts all in-flight optimizations for the requested session in this route scope |

It calls `ctx.llm.stream({ provider, model, messages, system, maxTokens })`
through the kernel's provider-neutral LLM seam, so it works with every adapter
the deployment has configured.

**Client** (`lib/client.js`) registers into the `conversation.input.right` slot
with `order: 5`, reads the draft through the session standard kit's `useInput`
hook, and writes back only through `inputActions.setDraft` — the single public
write path. It never touches the editor DOM.

Guardrails: loopback-only (non-loopback callers get 403), POST-only (405),
4 MB JSON-object request bodies (other JSON values get 400), 200 000 character
prompts, and a configurable timeout. Closing the SSE response cancels its model
call; finishing the POST body does not. Disposing the routes cancels their
in-flight calls, without affecting another route scope or session.

### Where the session context comes from

The `conversation.input.right` slot receives a `SessionSnapshot` that carries
only lifecycle state (`running`, `openState`, `blank`, …) — no message bodies.
The browser half therefore cannot assemble the conversation, so the context is
read on the host through `sessions.deriveMessages()`, keeping the last N turns,
dropping system messages and tool calls, and truncating by character budget from
the most recent turn backwards.

## Interaction tuning (prompt-level, not system-level)

`dsh-chatterbox` injects a similar protocol into the **system prompt** of every
turn through `systemPrompt.section` — it is always on, and you cannot choose per
message. This plugin takes the other position: the same idea becomes an **opt-in
prompt fragment** behind a switch in the panel, applied only to the one
optimization you are running.

The two are deliberately not interchangeable:

| | `dsh-chatterbox` | this switch |
| --- | --- | --- |
| Where it lands | system prompt section, every turn | the rewritten prompt text, once |
| Who chooses | whoever edits the profile | whoever flips the switch |
| Scope | all conversation | one optimization |
| Text shape | five standing rules | five rules, each with *when it applies / what to do / how far to go* |

Because it is prompt-level, it composes with whatever the draft is asking for
instead of competing with it — and it survives being copied out of DSH.

Rule ids: `narrate`, `ask`, `question`, `verify`, `speech`. Configure which ones
the switch inserts with `habits.sections` (empty = all), and append free text
with `habits.extra`.

## Output discipline (the other opt-in switch)

A second switch covers the opposite failure: output that buries the answer in
detail, or keeps circling the same point. Its four rules are `no-overdetail`,
`depth-budget`, `no-loop`, `escape-hatch` — each written as *what to aim for /
how to self-check / what to do when you overshoot*.

It is not a "be brief" instruction. Both ends are spelled out: the text says
what must still be kept (evidence, risks, tradeoffs) and when thoroughness is
still required (the user asked for it, or comparison is the deliverable). It
also tells the model to say why a section needs depth, rather than silently
compressing.

Relationship to the probe: the probe is **automatic** — it inspects the draft
and appends a corrective rule only when it finds a repetition or padding
pattern. This switch is **manual** — it applies whether or not the draft looks
bad, because the complaint is about the output's shape, not the input's. They
can both fire in one request. Configure with `discipline.sections` and
`discipline.extra`.

## Output-quality probe

Detection is pure text analysis — it never spends a second model call.

| Issue | What it looks for |
| --- | --- |
| `repetition` | the same substring repeated, or the same line repeated (leading numbering stripped, so `1. x` / `2. x` / `3. x` still trips) |
| `useless-detail` | density of incidental detail: timestamps, IPs, absolute paths, long digit runs, version numbers, URLs, quoted blobs |
| `filler` | density of padding phrases ("please note", "it is important to", "in conclusion", and their Chinese equivalents) |

Reported issue ids are surfaced in the preview card so you can see which rules
were added.

## Configuration

The bundle patch carries a `config` block, validated against the plugin's
exported `Config` (schemastery) at activation:

```yaml
- insert:
    - id: dsh-prompt-scatter
      name: dsh-prompt-scatter
      config:
        probe:
          enabled: true          # false = fixed instruction set, no probing
          detailDensity: 0.55    # 0..1, lower = stricter
          fillerDensity: 0.5     # 0..1, lower = stricter
          repetitionRepeats: 4   # 2..20, lower = stricter
        context:
          enabled: true          # false = draft only, no session background
          maxTurns: 3            # 1..10 recent turns
          maxChars: 2000         # 200..20000 background budget
        habits:
          sections: []           # empty = all five rule ids
          extra: ""              # appended verbatim
        discipline:
          sections: []           # empty = all four rule ids
          extra: ""              # appended verbatim
        maxTokens: 4096          # 256..32768
        timeoutMs: 90000         # 5000..600000
```

Every key is optional. Out-of-range values are clamped, and unknown shapes fall
back to the defaults above rather than failing the plugin.

How to read the densities: each is "hits per 1000 characters" normalized to
0..1, saturating at 8 hits/1000 chars for detail and 12 for filler. A short
prompt with one stray "please note" lands near 0.05, not near the threshold.

### Overriding without touching the package

Don't edit the patch inside `node_modules` — a reinstall overwrites it. Put an
override in the profile's own patch layer (`<profile>/cordis.patch.yml`), which
is applied after every bundle layer and wins by `id`:

```yaml
- id: dsh-prompt-scatter
  name: dsh-prompt-scatter
  config:
    probe:
      enabled: true
      detailDensity: 0.55
      fillerDensity: 0.5
      repetitionRepeats: 6   # only this changed
    context:
      enabled: true
      maxTurns: 3
      maxChars: 2000
    habits:
      sections: []
      extra: ""
    discipline:
      sections: []
      extra: ""
    maxTokens: 4096
    timeoutMs: 90000
```

Two behaviours worth knowing:

- **A config block replaces, it does not merge.** Writing only
  `config: { probe: { repetitionRepeats: 6 } }` drops `detailDensity` and
  `fillerDensity` entirely. The plugin's `normalizeConfig` then fills them from
  the defaults above, so nothing breaks — but you are silently back at the
  default values rather than inheriting whatever the bundle declared. Restate
  every key you care about, as in the example.
- **Restart is required.** The generated `cordis.yml` is rebuilt at startup, so
  an edited patch layer changes nothing until the app is restarted.

## Compatibility

Originally built and verified live against DSH `0.2.0-rc.2` on Windows, and
updated against upstream `deepseek-ai/deepseek-harness` `dsh-v0.3.0-rc.2`
contracts:

- **Manifest & peers (`package.json`)**: declares `engines.dsh: ">=0.2.0-rc.2 <0.4.0-0"`,
  adds `@deepseek-ai/dsh-client-ui-renderer` to `dsh.client.inject`, accepts
  React 18 and React 19 (`^18.2.0 || ^19.0.0`), Cordis `^4.0.4` (`4.2.x`),
  `dsh-llm >=0.1.7-rc.2 <0.4.0-0`, and `@deepseek-ai/schemastery ^3.18.4` (`3.20.x`).
- **Client bundle & isolation (`lib/client.js`)**: exports `meta.stylesheets`
  for `ui-renderer`'s `DocumentStyles` (clean HMR/unload removal and native CSS
  `@scope` isolation, with a legacy `<style>` fallback for `< 0.2.2-rc.2`),
  requires `@deepseek-ai/dsh-client-ui-primitives/client` with a bare-specifier
  fallback, portals all fixed overlays (hover panel, preview card, multi-round
  panel) through `useDocumentPortal()`, reads layout bounds via
  `useDocumentViewport()`, resolves `/api/*` requests through the mounted host
  window for script-isolated realms, and fixes the missing `--dsw-alias-bg-l2`
  token to `--dsw-alias-bg-layer-2`.
- **Sessions & model selection**: enables continuable subagent sessions to match
  `0.3.0` `ui-model-selection`, resolves display names by `(provider, model)`
  pair, and guards `ModelDirectoryState.routable === false`. `useSession`
  (`SessionSnapshot.running`) stays on `@deepseek-ai/dsh-client-ui-session` in
  `0.3.0-rc.2`, so `@deepseek-ai/dsh-client-ui-session-status` is not required.

Note: DSH `0.3.0-rc.2` compatibility is verified via upstream source/manifest
inspection and automated unit/harness tests; end-to-end visual smoke testing
inside a live DSH `0.3.0-rc.2` desktop/web runtime still requires a running
`0.3.0-rc.2` host.

This plugin implements a feature that previously existed only as a
string-patch on a third-party WebUI bundle. It is written against the official
DSH plugin contract instead, so it installs, upgrades and uninstalls like any
other bundle. The interesting API differences it had to bridge:

| Third-party bundle | Here | Why |
| --- | --- | --- |
| `PromptOptimizeButton({ input, … })` reading `input.draft` | `useInput((state) => state.draft)` | the session standard kit exposes `useInput` + `inputActions`, not an `input` object |
| `source: { kind: "plugin", … }` | `source: { kind: "user" }` | `MessageSourceMap` has no catch-all `plugin` kind |
| `IconSparkle16` / `IconLoadingOutline16` | `IconSparkleRegular` / `IconLoadingOutlineRegular` | the primitives package exports the `Regular`/`Medium` variants |
| `webui-po-*` classes, `/api/dsh-webui-prompt-optimizer` | `dsh-ps-*`, `/api/dsh-prompt-scatter` | drops the third-party namespace |

The prompt-engineering system prompts, the SSE protocol, the abort path and the
`<<< >>>` injection guard are carried over unchanged.

## Layout

```
lib/index.js           host half — routes, SSE, llm.stream, guardrails
lib/directions.js      direction dimensions: classify, audit, diversify
lib/probe.js           output-quality detector (repetition / detail / filler)
lib/habits.js          interaction-tuning prompt fragment (opt-in)
lib/discipline.js      output-discipline fragment (opt-in)
lib/config.js          Config schema + normalization
lib/versions.js        version-chain model (append-only, rollback by cursor)
lib/client.js          browser half — composer button, panels, version chain
cordis.patch.yml       bundle patch (one insert row)
icon.png               plugin icon shown by the plugin list
package.json           dsh.bundle / dsh.client declarations
```

## Development

```sh
node scripts/sync-profile.mjs <profile-dir>          # copy into a profile
node scripts/sync-profile.mjs <profile-dir> --check  # verify both copies match
npm test                                             # run host & 0.3.0 compat tests
```

The regression tests (`scripts/requests.test.mjs` and `scripts/compat.test.mjs`)
exercise the host routes with in-memory requests and a deterministic model
double, the append-only version rollback model, and the client bundle under a
simulated `window.__ModuleLoader__` / `useDocumentPortal` / `useDocumentViewport`
harness. They need no installed DSH packages, network listener, or model API
credentials. The CI workflow runs these tests and previews the npm package
without publishing.

The client half inlines a copy of the version model because
`window.__ModuleLoader__` only resolves modules registered in the boot graph —
it cannot `import "./versions.js"`. Keep the two in sync; the model is small and
`lib/versions.js` stays the reference for the host and tests.

## Author

says693 — <https://github.com/says693>

## License

MIT.
