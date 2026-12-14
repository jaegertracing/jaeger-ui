<!--
Copyright (c) 2026 The Jaeger Authors.
SPDX-License-Identifier: Apache-2.0
-->

# Manual UI sanity checks

Use this checklist to verify core Jaeger UI workflows
before a release or after significant UI changes.

## Prerequisites

- A running Jaeger backend.
- A running Jaeger UI instance.
- At least two recent traces from the same service.
- A known span attribute for verification.

For local development, follow [CONTRIBUTING.md](CONTRIBUTING.md).

The examples below assume two traces from
demo-service with the span name demo-operation,
a duration of 100ms, and the attribute
`test.scenario=sanity-check`.

## Search for traces

- [ ] Open the Search page.
- [ ] Verify that the service dropdown loads.
- [ ] Select demo-service.
- [ ] Verify that demo-operation is available.
- [ ] Select a lookback period containing the traces.
- [ ] Click Find Traces.

Expected: Matching traces appear in the results
with their durations, span counts, and start times.
The duration scatter plot displays the matching traces.

## Inspect a trace

- [ ] Open a trace from the search results.
- [ ] Verify that the trace timeline is displayed.
- [ ] Check the duration and total span count.
- [ ] Select a span to inspect its details.
- [ ] Verify the span attributes and resource information.

Expected: The selected trace displays its timeline
and the span details contain the expected attributes.

## Compare traces

- [ ] Return to the Search page.
- [ ] Select two traces using the result checkboxes.
- [ ] Click Compare Traces.

Expected: The comparison page opens and displays
the selected traces as A and B, including their
durations and span counts.

For graph rendering checks, use traces with multiple
related spans. The single-span sample traces are
not sufficient to verify comparison graph rendering.

## Validate duration input

- [ ] Return to the Search page.
- [ ] Enter 10 in the Min Duration field.

Expected: A validation message requests a duration
unit, and the search button is disabled.

- [ ] Replace the value with 10s.

Expected: The input is accepted and the search
button becomes available.

## Verify empty search results

- [ ] Select demo-service and demo-operation.
- [ ] Set Min Duration to 10s.
- [ ] Click Find Traces.

Expected: No matching traces are displayed when
all sample traces are shorter than 10 seconds.
The UI displays a no-results message.

## Record test results

Record the UI revision, backend version, browser,
and operating system used for each test run.

Mark each scenario as passed, failed, or not tested.
For failures, record the reproduction steps,
actual behavior, and relevant browser console errors.
