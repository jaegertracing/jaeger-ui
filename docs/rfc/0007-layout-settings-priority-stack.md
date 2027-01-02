# RFC 0007: Layout Settings Priority Stack

* **Status**: Partially Implemented; URL utilities, persistence controls, the initial resolver, and cross-tab persistence (PR 5a) delivered. The settings popover, per-setting actions, and Automatic choices remain proposed.
* **Created**: 2026-05-10
* **Last Updated**: 2027-01-03

> Originally filed as ADR-0010. This RFC carries the implementation plan; [ADR-0010](../adr/0010-layout-settings-priority-stack.md) is a pointer at this document.

**Where this stands.** [#4759](https://github.com/jaegertracing/jaeger-ui/pull/4759) implements PR 1's layout URL utilities, adapting closed, unmerged [#3852](https://github.com/jaegertracing/jaeger-ui/pull/3852). The helpers parse and serialize layout settings, remove all overrides or only one, and include settings in trace links. [#4112](https://github.com/jaegertracing/jaeger-ui/pull/4112) has migrated the layout preferences to Zustand's `persist` middleware with the `jaeger.layout` storage key. PR 2's `persist` flag is implemented by keeping the saved preferences in their own persisted store, `useSavedLayoutPrefsStore`, apart from the displayed layout in `useDisplayedLayoutStore`. The flag adapts closed, unmerged [#3853](https://github.com/jaegertracing/jaeger-ui/pull/3853). [#4805](https://github.com/jaegertracing/jaeger-ui/pull/4805) adds `useLayoutSettings`, which resolves each setting from the URL, optional heuristic inputs, and saved preferences, and applies the result through `persist: false`. No trace heuristics are supplied yet. A toggle writes its URL parameter and, until the per-setting disk action lands in PR 5b, also saves its setting. `TraceViewSettings` remains an antd `Dropdown`.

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
- **With the proposed controls**, Bob sees Alice's explicit timeline choice. He can save that choice with the disk button beside it, or use the undo button to return to his own default. Other settings in his preferences stay unchanged.

Automatic behavior introduces another distinction. A trace can open with inline span details because an automatic rule chose Inline, or because the user chose Inline. Saving the displayed value in both cases would turn an automatic result for one trace into a fixed preference for other traces. The control must therefore distinguish Automatic from a fixed value, even when both produce the same layout.

### Goals

1. A shared link must carry the sender's explicit choices without changing the recipient's preferences.
2. Automatic behavior must adapt to each trace without becoming a fixed default when saved.
3. Only an explicit save action may change a saved preference for an option in these popovers after migration. Other interactions, such as dragging a column width, will keep their existing persistence behavior without overwriting those options.
4. Each setting must have a direct action to save its choice and one to return to the user's default.

## Decision

### A choice and its effective value

A **choice** will be either a fixed value, such as Inline, or Automatic for a setting that supports adaptive behavior. The **effective value** will be the value used to render the trace. Automatic will compute that value from the trace and the other settings of the view. Its fallback will be the deployment's configured value, where one exists, or the application's built-in fixed value otherwise. The built-in choice will use the same configured value before falling back to the application's default; an adaptive setting without a configured choice will default to Automatic.

For each setting, the resolver will first select a choice:

```
explicit choice in this trace's URL > saved choice > built-in choice
```

It will then evaluate Automatic, if selected. On a trace with no explicit choice, a saved fixed choice must therefore win over a heuristic suggestion. A user who saves Inline will get Inline on another trace where that control is available, unless that trace's link explicitly selects another choice. A user who saves Automatic will let the next trace compute its own effective value.

This changes the delivered resolver's order of URL, heuristics, and saved preferences. PR 5c must change that order before the graph's Automatic controls are complete. The timeline supplies no heuristics, so its fixed-choice controls do not depend on that change.

### Per-setting controls

Each row will keep its value control and two visible icon buttons beside it:

| Control | Action | Unavailable state |
| --- | --- | --- |
| Value control | Apply a choice to this trace | Disabled when the setting does not apply to this trace or view |
| Disk | Save only this setting's selected choice as the user's default | Disabled when that exact choice is already explicitly saved |
| Undo | Remove this trace's explicit choice and use the user's default | Disabled when this trace has no explicit choice for the setting |

Both icon buttons will stay in place when disabled. The disk will show a saved check when the selected choice matches an explicitly saved preference. The undo tooltip will say "Use my default". The disk tooltip will name the choice, such as "Save Inline as my default" or "Save Auto as my default". Each button must have an accessible name, keyboard focus, and a tooltip available on focus. Unavailable actions will use `aria-disabled` so their explanations remain reachable. A disabled action must not write preferences or change the trace.

The popover will have no bulk-save button or three-dot action menus. The cost is a repeated pair of icons on each row. In return, the user can save one setting without also saving choices received through a shared link for other settings.

An adaptive setting will offer Automatic beside its fixed values. That option will show a sparkle icon and the value Automatic would produce, such as **Auto (Services)**, **Auto (Spans)**, or **Auto (Inline)**, even while a fixed option is selected. When Automatic is selected, the parenthesized value is the effective value. The label will update when Automatic produces a different result. Saving Automatic must preserve that behavior; it must not replace the choice with the parenthesized value.

The sparkle and the disk have separate meanings. A saved Automatic choice will retain its sparkle and have a disabled disk with the saved check. A fixed value that happens to equal Automatic's result will remain a different, saveable choice. To pin an automatically chosen Inline layout, the user will select Inline directly, then save it; no temporary switch to another value will be required.

There will be no "Set by shared link" badge. Both opening a link and changing a control can supply a choice for this trace, and the user need not distinguish them to save it or return to a default. Ordinary settings without automatic behavior will keep their existing fixed choices.

### Saving, undoing, and navigation

Changing a control will apply immediately and write only that setting's choice to the URL, including when it equals a saved or built-in choice. The other parameters, hash, and router state must survive the update. A refresh or copied link will therefore retain the explicit choice. Merely opening a link must not save any choice.

Saving will update only that setting's preference. Each write to the same preference store, including a column-width write, must merge only the fields that interaction intentionally changes with the latest stored values. Otherwise a later width drag in a stale tab could overwrite an earlier disk save without another save action. The existing persistence adapter will own this merge for all its writers. Loading the page, receiving a storage event, and returning focus to the page will refresh the saved choices and disk states. Refreshing preferences must not remove this trace's explicit choices. Saving must leave the current URL choice intact so that a subsequently copied link still carries it. Two tabs writing at the same instant can still race between reading and writing localStorage; this proposal does not add transactional storage.

Undo will remove only that setting's URL parameter. It will not erase its saved preference or restore the setting's previous on-screen value. The setting will then use its saved choice, or its built-in choice when none is saved. For example, with no saved detail mode and a deployment configured for Inline, undo will use Inline. When the selected choice is Automatic, the resolver will evaluate it for the current trace.

Entering a different trace ID in the navigation bar will open that trace without the previous trace's explicit choices. The new trace will use the saved choices and evaluate Automatic for itself. Opening a shared link will instead apply the choices that the link carries. Settings absent from the link will use the recipient's saved choices, so a link does not promise to reproduce choices that the sender never included.

The actions belong to one setting of one view. Saving a timeline setting must not save graph options, and saving a graph option must not save timeline settings. When a setting is unavailable, such as graph direction at the Span level, its control and row actions will be disabled without discarding the saved choice.

### State transitions

| Starting state | User action | Current trace | Saved preference |
| --- | --- | --- | --- |
| Automatic produces Inline | Select Inline | Fixed Inline, even though the layout looks unchanged | Unchanged |
| Fixed Inline selected for this trace | Click its disk | Inline; the link keeps the explicit choice | Fixed Inline |
| Auto (Inline) selected for this trace | Click its disk | Automatic still produces Inline | Automatic |
| Automatic saved | Open another trace without explicit choices | Automatic computes a value for the new trace | Automatic |
| Fixed Inline saved | Open another trace without explicit choices | Inline, where the control is available | Fixed Inline |
| Fixed Services saved; a single-service trace's link explicitly selects Automatic | Open the link | Auto (Spans) | Fixed Services, unchanged |
| Any explicit choice for this trace | Click its undo | The saved choice, or the built-in choice if none is saved | Unchanged |

### Ownership and compatibility

Each view's existing settings resolver will own choice selection and Automatic evaluation. Its existing URL helpers will parse and serialize choices, and its existing preference store and persistence adapter will persist saved choices and merge updates. The shared popover will arrange controls and actions; it will not learn the trace heuristics of individual views. The implementation must extend these mechanisms rather than introduce a second resolver or preference store for a view.

For adaptive settings, the URL and saved-preference formats will accept `auto` in addition to the existing fixed values. Existing fixed links and stored fixed values will keep their fixed meaning, including values saved by the interim toggle behavior. A stored Automatic value must remain Automatic whenever it is present. Graph direction's `auto` value is part of the proposed RFC 0010 implementation, not the current timeline format. Missing preferences will remain absent; a built-in choice will not count as explicitly saved until the user presses its disk. Unsupported values will be ignored at their source so that the resolver can try the next source.

A setting will retain its deployment's configured choice where one exists. Otherwise an adaptive setting's built-in choice will be Automatic, and a setting without automatic behavior will keep its existing built-in fixed choice. Automatic must be represented explicitly; an absent URL parameter means "use my default", not "ignore my fixed default and choose automatically".

### Binding decisions

1. The resolver must select this trace's explicit choice, then the saved choice, then the built-in choice, and evaluate Automatic only after selecting a choice.
2. An explicit save must persist the selected choice for only its setting. Automatic and a fixed value equal to its current result must remain distinct.
3. Changing a control in these popovers, opening a link, and using Undo must not write a saved preference for a popover option.
4. A save must preserve the current trace's explicit choice in its link, and an undo must remove only that setting's explicit choice.
5. Each setting must expose disk and undo actions directly. The popover must not replace them with bulk saving or an action menu.
6. An Automatic label must include its effective value, and saving Automatic must not remove its sparkle.
7. Existing fixed values must remain fixed, existing Automatic values must remain Automatic, and missing preferences must not be recorded as explicit saves.
8. Each view's existing resolver, URL helpers, preference store, and persistence adapter must own its behavior; the shared popover must own only its presentation.

## Implementation

PRs 1, 2, and 4 delivered the URL helpers, persistence controls, and initial resolver. The remaining work will ship as persistence fixes, timeline controls, and Automatic support with the trace graph, in the deliveries under PR 5 below. The timeline controls will depend on the persistence fixes; they will not depend on Automatic support.

### PR 1 — URL utilities (`url/index.ts`)

Implemented in [#4759](https://github.com/jaegertracing/jaeger-ui/pull/4759). The original sketch names below are retained. The implementation uses `parseLayoutSettingsFromUrl` for `parseSettingsFromUrl` and `stringifyLayoutSettings` for `stringifySettings`. Instead of `rebaseSettings`, it provides `stripLayoutSettings` to remove all layout overrides and `stripLayoutSettingParam` to remove a single layout parameter, preserving the other override and unrelated parameters. `getUrl` and `getTracePageLink` accept an optional layout-settings argument.

Pure functions with no React dependency:

- `parseSettingsFromUrl(search)` — parses `?timeline=on|off` and `?sidebar=inline|sidepanel` into typed values, returning `null` for absent or unrecognized params.
- `stringifySettings(settings)` — converts typed settings back into query params.
- `rebaseSettings(search)` — strips layout params from a URL while preserving others (e.g. `uiFind`).

### PR 2 ✅ — `persist` flag on Zustand setters (`store.layout.ts`, `store.ts`)

Implemented in [#4777](https://github.com/jaegertracing/jaeger-ui/pull/4777) and [#4798](https://github.com/jaegertracing/jaeger-ui/pull/4798) on top of #4112's `persist` middleware. The Zustand setters (`setTimelineBarsVisible`, `applyDetailPanelModeToLayout`) accept an optional options object with `persist?: boolean`, defaulting to `true`. The `setDetailPanelMode` coordinator in `store.ts` forwards the options. With `{ persist: false }`, a setter changes the displayed layout in `useDisplayedLayoutStore` and leaves the saved preferences in `useSavedLayoutPrefsStore` alone. Nothing is written to `localStorage`, so a temporary change does not overwrite defaults saved by another tab.

Existing callers omit the options and still save their changes. `useLayoutSettings` passes `{ persist: false }` when it applies the resolved layout. Moving toggles to temporary updates waits for the per-setting disk action.

A manual switch to the side panel narrows the span name column to fit. Switching back to inline keeps that narrower width until the next load. Leaving a temporary side panel restores the name-column width that was shown before it, without writing to storage.

### PR 3 — Shared settings popover, included in PR 5b

The timeline settings will use the shared options popover introduced by [RFC 0010](./0010-trace-graph-readability.md#display-options), with a control and reserved disk/undo action positions for each setting. The timeline has no heuristic inputs today, so that delivery will keep its fixed choices. Automatic will be added to a view only when it has automatic behavior to expose.

### PR 4 ✅ — `useLayoutSettings` hook + wiring

Implemented in [#4805](https://github.com/jaegertracing/jaeger-ui/pull/4805).

The delivered central hook returns a `ResolvedSetting<T>` for each setting:

```ts
type ResolvedSetting<T> = {
  value: T;
  source: 'url' | 'heuristic' | 'localstorage';
  isOverridden: boolean;  // true when value differs from the localStorage default
}
```

Its delivered resolution order per setting is:

1. If a URL param is present and valid → `source: 'url'`, `isOverridden: urlValue !== savedDefault`.
2. Else if a heuristic override is present → `source: 'heuristic'`, `isOverridden: heuristicValue !== savedDefault`.
3. Else → `source: 'localstorage'`, `isOverridden: false`.

The hook also keeps the displayed Zustand store in sync with the resolved values via a `useLayoutEffect`, before paint and with `{ persist: false }`, so that components reading Zustand directly (e.g. `TraceTimelineViewer`) see the correct values without going through the hook.

When a trace page opens, the hook sets the store from that page's URL: a setting with a parameter takes the parameter's value, and a setting without one takes the heuristic value, or else the localStorage default. A value shown on a trace that was open before does not carry over.

`TracePage` calls `useLayoutSettings(location, enableSidePanel)` and uses `resolvedSetting.value` for rendering instead of raw Zustand store values. The hook ignores URL and heuristic requests for the side panel when `enableSidePanel` is off.

A toggle replaces only its own URL parameter and keeps the other parameters, the hash, and the router state. Until PR 5b, the toggle also saves its setting to `useSavedLayoutPrefsStore`, as toggles did before the URL took part, and leaves the displayed layout to the effect. A user can then still make a mode or visibility permanent. The toggle does not save the other setting, so a value displayed from a shared link stays unsaved.

### PR 5 — Remaining deliveries

The persistence and timeline-control deliveries are tracked in [#4730](https://github.com/jaegertracing/jaeger-ui/issues/4730). Automatic support will ship with the trace graph, the first view to use it, under [RFC 0010](./0010-trace-graph-readability.md#implementation-plan). Each delivery below lists the part of the binding decisions that it implements.

#### PR 5a ✅ — Persistence

Implemented in [#5220](https://github.com/jaegertracing/jaeger-ui/pull/5220).

This delivery will add reusable merge-on-write and refresh behavior to the existing preference persistence mechanism and integrate it with the timeline preference adapter and all its writers. A later column-width change in another tab must not overwrite an earlier setting save. It will refresh saved choices on storage events and focus changes, so the disk states introduced in PR 5b can reflect another tab's saves. Width drags will keep their existing persistence behavior. Existing toggles will continue saving until PR 5b introduces their disk actions.

For a setting with an explicit choice in the current trace, refreshing preferences must leave that choice both in the URL and on screen. Without an explicit choice, the refreshed saved preference will apply, including a layout toggle changed in another tab. Column widths held in this store will refresh from the latest saved widths as well. Collapse Empty Gaps is stored as `collapseGapsEnabled` in `useSavedLayoutPrefsStore`; rehydrating that store also updates its displayed value. PR 5a will include this field in its merge-on-write and refresh behavior.

Tests must cover sequential writes from stale tabs, preservation of unrelated preferences, refreshing the in-memory saved choices, and preserving displayed explicit choices. For example, after opening `?timeline=off` with a saved value of On, another tab's column-width write and the resulting refresh must leave the bars hidden. Tests must also cover a Collapse Empty Gaps change in another tab: without an explicit choice for the current trace, the refreshed saved and displayed values must agree. The simultaneous-write limitation still applies.

#### PR 5b — Timeline controls

After PR 5a, this delivery will move `TraceViewSettings` into the shared popover with per-setting disk and undo actions. Collapse Empty Gaps will gain a URL choice and the same actions, reusing the saved-state refresh from PR 5a while preserving an explicit choice for the current trace. The same delivery must stop saving ordinary control changes: no release may remove a control's existing save behavior before it gives the user the explicit disk action.

The first of PR 5b and PR 5c to land will add generic action positions to `common/DisplayOptions/DisplayOption`. The other delivery must reuse that row component. Each view will supply its own save and undo callbacks; the shared row will not contain timeline- or graph-specific behavior.

The timeline will keep fixed choices and use its existing resolver and URL helpers. With no heuristic inputs, its effective order is this trace's explicit choice, then the saved choice, then the configured or built-in default. This delivery will not add Automatic options, `auto` values, or a second resolver for the timeline.

Tests must cover per-setting saves, preserving a current choice in a copied link after saving, undo, navigation, configured defaults, invalid and missing preferences, unavailable controls, and the cross-tab saved states supplied by PR 5a. They must also cover preserving an explicit Collapse Empty Gaps choice when saved preferences refresh.

#### PR 5c — Automatic with the trace graph

After PR 5a, this delivery will extend `resolveSetting`, the selection function extracted from `useLayoutSettings` for use by both views in the open graph options work ([#5190](https://github.com/jaegertracing/jaeger-ui/pull/5190)). That work also introduces the graph's URL helpers and preference store. PR 5c will extend those formats and the shared function to distinguish Automatic from fixed choices, with the graph as the first Automatic consumer. The timeline will keep using `useLayoutSettings`, and its fixed-choice behavior must remain unchanged.

The graph controls will expose Automatic with labels such as `Auto (Services)` and will save the choice rather than its computed result. Tests must cover Automatic adapting on another trace, an explicit Automatic choice winning over a saved fixed choice, a fixed value equal to Automatic's result remaining saveable, and migration that preserves fixed, Automatic, and missing preferences. The graph's adapter will reuse PR 5a's merge-and-refresh mechanism, and its controls will use the shared row described in PR 5b.

PR 5c will ship with RFC 0010's settings milestone and will not depend on the timeline-control delivery. The mocks in the PR description illustrate that graph interaction.

## Alternatives considered

| Criterion | Per-setting disk and undo | One save action | Per-setting action menu |
| --- | --- | --- | --- |
| Save one setting without saving another | 🟢 Direct | 🟨 Requires choosing a subset¹ | 🟢 Direct after opening the menu |
| Reach a row's save and reset actions | 🟢 Both visible | 🟨 Needs separate per-setting reset controls | 🟨 Requires opening the menu |
| Keep repeated controls to a minimum | ❌ Two icons per row | 🟢 One save action | 🟨 One menu button per row |

🟢 meets the criterion; 🟨 requires extra interaction or controls; ❌ accepts a cost.

- ¹ A review checklist would allow selecting a subset, but adds a dialog to a one-setting save.

This RFC recommends per-setting disk and undo because the scope of each save and reset is visible at the setting itself. It accepts repeated icons instead of a second dialog or an action menu. No action-tracking data establishes how many options users usually change; the recommendation does not depend on a claim about that frequency.

## Consequences

### Positive

- Opening a shared link will leave the recipient's saved preferences intact.
- Each save will affect only the setting beside its disk, and undo will return that setting to the recipient's own default.
- A saved Automatic choice will adapt across traces; an explicitly saved fixed choice will stay fixed where that setting is available.

### Negative

- Each row will have two action icons, with accessible labels and tooltips needed to explain them.
- Saving several settings will require several disk presses; there will be no bulk-save shortcut.
- Existing stored fixed values will remain fixed after migration, so users who want adaptive behavior will need to choose and save Automatic for those settings.
- Components deep in the tree will continue to read displayed values from Zustand; the resolver must keep those values synchronized with the selected choices.

## Limitations

- The PR description's graph mocks simulate per-setting saves, Automatic and fixed choices, new-trace navigation, undo, and unavailable controls. They do not exercise production links, reload, migration, missing preferences, or multiple tabs. No observed-user study or usage-frequency data is available. A task-based review can ask users to save one option, leave another automatic, open a new trace, and explain the result.
- localStorage does not provide an atomic merge across tabs. A simultaneous save can overwrite another tab's save even though sequential saves preserve unrelated preferences.
- Undo will not delete a saved preference. The proposed controls do not return a saved setting to the "never saved" state, so saving a fixed built-in value will pin it across later changes to that default.
- Automatic will be offered only for settings with automatic behavior; the timeline has no delivered heuristic inputs yet.

### Future work

- Timeline heuristics will be implemented when trace-type detection is added.
- Additional settings (e.g. zoom level, collapsed state) could be added to the priority stack using the same pattern.
