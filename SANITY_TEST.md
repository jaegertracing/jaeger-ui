<!--
Copyright (c) 2026 The Jaeger Authors.
SPDX-License-Identifier: Apache-2.0
-->

# Manual UI sanity checks

Use this checklist to verify core Jaeger UI workflows before a release or after significant UI changes.

## Prerequisites

- A running Jaeger backend and UI instance.
- At least two recent multi-span traces from the same service with the same span name.
- A known span attribute and its expected value.

The HotROD setup below provides the backend and sample traces.

For local development, follow [CONTRIBUTING.md](CONTRIBUTING.md).

## Generate sample traces with HotROD

HotROD is a demo application that generates distributed traces across multiple services.

To start a local Jaeger backend and HotROD using Docker, run the following commands. Ensure ports 16686 and 8080 are available before starting the containers.

```sh
docker network create jaeger-sanity-net

docker run -d --name jaeger-sanity-backend \
  --network jaeger-sanity-net \
  -p 127.0.0.1:16686:16686 \
  jaegertracing/jaeger:2.22.0

docker run -d --name jaeger-sanity-hotrod \
  --network jaeger-sanity-net \
  -e OTEL_EXPORTER_OTLP_ENDPOINT=http://jaeger-sanity-backend:4318 \
  -p 127.0.0.1:8080:8080 \
  jaegertracing/example-hotrod@sha256:950552a68d6522d951a62bc06d6c1756a0c49adbfe7287937f7704ce2aa77d1e all
```

Wait for both containers to start.

Open http://localhost:8080 and click a customer button at least twice, waiting for each request to complete. Allow a few seconds for the traces to reach Jaeger.

Start the local UI using the instructions in [CONTRIBUTING.md](CONTRIBUTING.md).

The checks below use the `frontend` service, the `GET /dispatch` span name, and the span attribute `http.route=/dispatch`.

HotROD may generate spans containing errors as part of its simulated application behavior.

## Search for traces

- [ ] Open the Search page.
- [ ] Verify that the Service dropdown loads.
- [ ] In Service, select `frontend`.
- [ ] In Span Name, select `GET /dispatch`.
- [ ] Select a lookback period containing the traces.
- [ ] Leave Attributes, Min Duration, and Max Duration empty.
- [ ] Click Find Traces.

Expected: At least two multi-span traces appear in the results with their durations, span counts, and start times. The duration scatter plot displays the matching traces.

## Inspect a trace

- [ ] Open a trace from the search results.
- [ ] Verify that the trace timeline is displayed.
- [ ] Check the duration and total span count.
- [ ] Select the root `GET /dispatch` span.
- [ ] Verify that the span attributes include `http.route=/dispatch`.
- [ ] Verify that the resource includes `service.name=frontend`.

Expected: The selected trace displays its timeline and the span details contain the expected attributes.

## Compare traces

- [ ] Return to the Search page.
- [ ] Select two traces using the result checkboxes.
- [ ] Click Compare Traces.

- [ ] Verify that the comparison graph displays nodes and connecting edges for the related spans.
- [ ] If the traces differ in span counts, verify that the graph displays the differences.

Expected: The comparison page opens and displays the selected traces as A and B, including their durations and span counts.

## Validate duration input

- [ ] Return to the Search page.
- [ ] Enter `10` in the Min Duration field.

Expected: A validation message requests a duration unit, and the search button is disabled.

- [ ] Replace the value with `10s`.

Expected: The input is accepted and the search button becomes available.

## Verify empty search results

- [ ] Return to the Search page.
- [ ] Clear Attributes, Min Duration, and Max Duration.
- [ ] Select `frontend`, `GET /dispatch`, and the same lookback period used earlier.
- [ ] Click Find Traces and confirm that matching traces appear.
- [ ] In Attributes, enter `http.route=/sanity-check-no-match`, provided no matching trace contains that value.
- [ ] Click Find Traces again.

Expected: The UI displays "No trace results. Try another query."

## Record test results

Record the UI revision, backend version, browser, and operating system used for each test run.

Mark each scenario as passed, failed, or not tested. For failures, record the reproduction steps, actual behavior, and relevant browser console errors.

## Clean up

If you started the Docker containers for this runbook, remove them after testing:

```sh
docker rm -f jaeger-sanity-hotrod jaeger-sanity-backend
docker network rm jaeger-sanity-net
```
