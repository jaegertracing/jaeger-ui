# RFC 0007: Layout Settings Priority Stack

* **Status**: Partially Implemented. PR 1's URL utilities are implemented in [#4759](https://github.com/jaegertracing/jaeger-ui/pull/4759), PR 2's persistence controls in [#4777](https://github.com/jaegertracing/jaeger-ui/pull/4777), and PR 4's resolver and wiring in [#4805](https://github.com/jaegertracing/jaeger-ui/pull/4805); PRs 3 and 5 remain outstanding.
* **Created**: 2026-05-10
* **Last Updated**: 2026-12-02

> Originally filed as ADR-0010. It is a proposal, and an unimplemented one, so it now lives here; [ADR-0010](../adr/0010-layout-settings-priority-stack.md) is a pointer at this document.

**Where this stands.** [#4759](https://github.com/jaegertracing/jaeger-ui/pull/4759) implements PR 1's layout URL utilities, adapting closed, unmerged [#3852](https://github.com/jaegertracing/jaeger-ui/pull/3852). The helpers parse and serialize layout settings, remove all overrides or only one, and include settings in trace links. [#4112](https://github.com/jaegertracing/jaeger-ui/pull/4112) has migrated the layout preferences to Zustand's `persist` middleware with the `jaeger.layout` storage key. PR 2's `persist` flag is implemented by keeping the saved preferences in their own persisted store, `useSavedLayoutPrefsStore`, apart from the displayed layout in `useDisplayedLayoutStore`. The flag adapts closed, unmerged [#3853](https://github.com/jaegertracing/jaeger-ui/pull/3853). [#4805](https://github.com/jaegertracing/jaeger-ui/pull/4805) adds `useLayoutSettings`, which resolves each setting from the URL, optional heuristic inputs, and saved preferences, and applies the result through `persist: false`. No trace heuristics are supplied yet. A toggle writes its URL parameter and, until "Set as my default" lands in PR 5, also saves its setting. `TraceViewSettings` remains an antd `Dropdown`.

PR 2 overlaps with [#3981](https://github.com/jaegertracing/jaeger-ui/issues/3981) / [#4112](https://github.com/jaegertracing/jaeger-ui/pull/4112), which move `store.layout.ts` onto Zustand's `persist` middleware. Sequence the middleware migration first: the `persist` flag PR 2 needs is a property of whatever persistence mechanism the store ends up with, and adding it to the manual `localStorage.setItem` calls only to move them again is wasted work — so the flag belonged on top of #4112 rather than the reverse. That order held: #4112 merged first, and #3853's flag was adapted onto it.

## Context

The Jaeger UI trace view has layout settings (`timelineBarsVisible`, `detailPanelMode`) that can come from multiple competing sources:

1. **URL parameters** — a shared link (e.g. `?timeline=off&sidebar=sidepanel`) where Alice has configured the view and wants Bob to see exactly what she saw.
2. **Trace heuristics** — automatic adjustments the UI makes based on trace characteristics (e.g. detecting an agentic trace and hiding the timeline by default).
3. **localStorage** — the user's stored personal preferences (e.g. Bob always prefers the sidebar).

Prior to this decision, URL-driven updates wrote directly to localStorage. This meant that simply opening a shared link could silently corrupt the recipient's stored defaults — they would see the sender's settings on every future trace even though they never chose them.

Consider Alice and Bob:

- **Alice** always prefers the sidebar layout (stored in her localStorage). While investigating an incident she hides the timeline and shares the URL with Bob.
- **Bob** opens the link. Without this fix, his localStorage is immediately overwritten — from now on Bob's timeline is hidden on every trace, even though he never asked for that.
- **With this fix**, Bob sees exactly what Alice saw. The settings panel shows *"Set by shared link"* next to the timeline toggle, and Bob can click *"Set as my default"* if he wants to keep it, or simply ignore the indicator and his own defaults are preserved on the next trace he opens.

The three sources need to be reconciled into a single effective value for each setting, with clear priority ordering and without side effects between them.

### Goals

1. **URL parameters** should reproduce the sender's exact view for the recipient.
2. **Heuristics** should optimize the UI per-trace without becoming permanent defaults.
3. **localStorage** should only change when the user explicitly opts in.
4. The recipient should be able to see *why* a setting differs from their default, and adopt it with a single click.

## Decision

Resolve layout settings using a cascading priority stack, highest first:

```
URL parameters  >  heuristics  >  localStorage
```

If a higher-priority source provides a value, lower-priority sources are ignored for rendering. localStorage is never overwritten unless the user explicitly opts in via "Set as my default".

### Priority rules

- **URL parameters** win unconditionally. They represent intent from whoever created the link.
- **Heuristics** override localStorage but not URLs. They represent automatic optimizations based on trace characteristics.
- **localStorage** is the baseline. It represents the user's deliberate saved preferences.

### A toggle writes its value to the URL

When a user flips a toggle, the new value takes effect immediately and is written to the URL as that setting's parameter (`?timeline=off`), whether or not the URL carried the parameter before. A refresh or a copied link therefore keeps the value. Once PR 5 lands, a toggle only writes the URL. See PR 4 below for the interim save behavior.

To make a value permanent, the user must explicitly click "Set as my default", which writes to localStorage.

### UX: source transparency

The settings panel indicates when a value is being overridden by a higher-priority source:

| Setting | Control | Status |
| :--- | :--- | :--- |
| Timeline View | `[ Toggle: OFF ]` | *Set by shared link* — [Set as my default] |
| Span Details | `[ Toggle: SIDEBAR ]` | *Optimized for this trace* — [Set as my default] |

"Set as my default" appears only when the effective value differs from the localStorage default. Clicking it writes the current value to localStorage and hides the indicator.

## Implementation

The implementation is delivered in five independent PRs. PRs 1, 2, and 3 have no dependencies on each other and can be reviewed in parallel.

### PR 1 — URL utilities (`url/index.ts`)

Implemented in [#4759](https://github.com/jaegertracing/jaeger-ui/pull/4759). The original sketch names below are retained. The implementation uses `parseLayoutSettingsFromUrl` for `parseSettingsFromUrl` and `stringifyLayoutSettings` for `stringifySettings`. Instead of `rebaseSettings`, it provides `stripLayoutSettings` to remove all layout overrides and `stripLayoutSettingParam` to remove a single layout parameter, preserving the other override and unrelated parameters. `getUrl` and `getTracePageLink` accept an optional layout-settings argument.

Pure functions with no React dependency:

- `parseSettingsFromUrl(search)` — parses `?timeline=on|off` and `?sidebar=inline|sidepanel` into typed values, returning `null` for absent or unrecognized params.
- `stringifySettings(settings)` — converts typed settings back into query params.
- `rebaseSettings(search)` — strips layout params from a URL while preserving others (e.g. `uiFind`).

### PR 2 ✅ — `persist` flag on Zustand setters (`store.layout.ts`, `store.ts`)

Implemented in [#4777](https://github.com/jaegertracing/jaeger-ui/pull/4777) and [#4798](https://github.com/jaegertracing/jaeger-ui/pull/4798) on top of #4112's `persist` middleware. The Zustand setters (`setTimelineBarsVisible`, `applyDetailPanelModeToLayout`) accept an optional options object with `persist?: boolean`, defaulting to `true`. The `setDetailPanelMode` coordinator in `store.ts` forwards the options. With `{ persist: false }`, a setter changes the displayed layout in `useDisplayedLayoutStore` and leaves the saved preferences in `useSavedLayoutPrefsStore` alone. Nothing is written to `localStorage`, so a temporary change does not overwrite defaults saved by another tab.

Existing callers omit the options and still save their changes. `useLayoutSettings` passes `{ persist: false }` when it applies the resolved layout. Moving toggles to temporary updates waits for "Set as my default".

A manual switch to the side panel narrows the span name column to fit. Switching back to inline keeps that narrower width until the next load. Leaving a temporary side panel restores the name-column width that was shown before it, without writing to storage.

### PR 3 — `TraceViewSettings` UI redesign

Redesigns the settings control from a `Dropdown` to a `Popover` panel with `Switch` controls. This is a self-contained UX improvement with no dependency on the URL or priority stack logic.

### PR 4 ✅ — `useLayoutSettings` hook + wiring

Implemented in [#4805](https://github.com/jaegertracing/jaeger-ui/pull/4805).

The central hook. Returns a `ResolvedSetting<T>` for each setting:

```ts
type ResolvedSetting<T> = {
  value: T;
  source: 'url' | 'heuristic' | 'localstorage';
  isOverridden: boolean;  // true when value differs from the localStorage default
}
```

Resolution order per setting:

1. If a URL param is present and valid → `source: 'url'`, `isOverridden: urlValue !== savedDefault`.
2. Else if a heuristic override is present → `source: 'heuristic'`, `isOverridden: heuristicValue !== savedDefault`.
3. Else → `source: 'localstorage'`, `isOverridden: false`.

The hook also keeps the displayed Zustand store in sync with the resolved values via a `useLayoutEffect`, before paint and with `{ persist: false }`, so that components reading Zustand directly (e.g. `TraceTimelineViewer`) see the correct values without going through the hook.

When a trace page opens, the hook sets the store from that page's URL: a setting with a parameter takes the parameter's value, and a setting without one takes the heuristic value, or else the localStorage default. A value shown on a trace that was open before does not carry over.

`TracePage` calls `useLayoutSettings(location, enableSidePanel)` and uses `resolvedSetting.value` for rendering instead of raw Zustand store values. The hook ignores URL and heuristic requests for the side panel when `enableSidePanel` is off.

A toggle replaces only its own URL parameter and keeps the other parameters, the hash, and the router state. Until PR 5, the toggle also saves its setting to `useSavedLayoutPrefsStore`, as toggles did before the URL took part, and leaves the displayed layout to the effect. A user can then still make a mode or visibility permanent. The toggle does not save the other setting, so a value displayed from a shared link stays unsaved.

### PR 5 — Source badges + "Set as my default"

Adds the override indicator UI to `TraceViewSettings`: a source badge (*Set by shared link*, *Optimized for this trace*) and a "Set as my default" button. Tracked in [#4730](https://github.com/jaegertracing/jaeger-ui/issues/4730).

The same PR removes the save from the toggles, so a toggle writes only the URL as described in "A toggle writes its value to the URL". Every release therefore gives the user a way to save a toggled value.

## Consequences

### Positive

- Opening a shared link never corrupts the recipient's stored preferences. Alice can share a URL and Bob's localStorage stays intact.
- Bob sees exactly what Alice saw, and knows why (the source indicator). He can adopt her settings as his own defaults with one click, or keep them as a one-time override.
- Heuristics can tune the UI per-trace without becoming permanent.

### Negative

- A toggled value lives in the URL and is not saved as a default. Users who want permanence must use "Set as my default" — this is a new interaction pattern that may not be immediately obvious.
- Components deep in the tree continue to read from Zustand directly; the hook keeps the store in sync so this remains correct, but the indirection is non-obvious.

### Future work

- `useLayoutSettings` accepts heuristic overrides, but no caller supplies them yet. Heuristics will be implemented when trace-type detection is added.
- Additional settings (e.g. zoom level, collapsed state) could be added to the priority stack using the same pattern.
