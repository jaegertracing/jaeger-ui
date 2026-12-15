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
- At least two recent traces from the same service with the same span name.
- A known span attribute and its expected value on a span you will inspect.

For local development, follow [CONTRIBUTING.md](CONTRIBUTING.md).

The examples below use `demo-service`, the span name `demo-operation`,
two traces that last about `100ms` each, and the span attribute
`test.scenario=sanity-check`. If these samples are not available,
substitute your own service, span name, and span attribute and value
throughout the checklist. Choose a lookback period that includes both
of your traces.

## Search for traces

- [ ] Open the Search page.
- [ ] Verify that the Service dropdown loads.
- [ ] In Service, select `demo-service` or your chosen service.
- [ ] In Span Name, select `demo-operation` or your chosen span name.
- [ ] Select a lookback period containing the traces.
- [ ] Leave Attributes, Min Duration, and Max Duration empty.
- [ ] Click Find Traces.

Expected: Matching traces appear in the results with their durations,
span counts, and start times. The duration scatter plot displays the
matching traces.

## Inspect a trace

- [ ] Open a trace from the search results.
- [ ] Verify that the trace timeline is displayed.
- [ ] Check the duration and total span count.
- [ ] Select the span with the known attribute.
- [ ] Verify the attribute and its expected value, and check the resource information.

Expected: The selected trace displays its timeline and the span details
contain the expected attribute and value.

## Compare traces

- [ ] Return to the Search page.
- [ ] Select two traces using the result checkboxes.
- [ ] Click Compare Traces.

Expected: The comparison page opens and displays the selected traces
as A and B, including their durations and span counts.

For graph rendering checks, use traces with multiple related spans.
The single-span sample traces are not sufficient to verify comparison
graph rendering.

## Validate duration input

- [ ] Return to the Search page.
- [ ] Enter `10` in the Min Duration field.

Expected: A validation message requests a duration unit, and the search
button is disabled.

- [ ] Replace the value with `10s`.

Expected: The input is accepted and the search button becomes available.

## Verify empty search results

- [ ] Return to the Search page. Clear Attributes, Min Duration, and Max Duration.
- [ ] Select the same service, span name, and lookback as in the trace search.
- [ ] Click Find Traces and confirm that matching traces appear.
- [ ] In Attributes, enter an attribute filter that matches none of the traces
  in your test dataset and lookback. For the sample data, use
  `test.scenario=sanity-check-no-match` if that value was not used when
  producing the traces.
- [ ] Click Find Traces again.

Expected: The UI displays “No trace results. Try another query.”

## Record test results

Record the UI revision, backend version, browser, and operating system
used for each test run.

Mark each scenario as passed, failed, or not tested. For failures,
record the reproduction steps, actual behavior, and relevant browser
console errors.
