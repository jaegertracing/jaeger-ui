// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

// Generates a synthetic OTLP trace of an invented online shop, for public screenshots.
// Usage: node gen-trace.cjs > shop-trace.json
const TRACE_ID = '5b8aa5a2d2c872e8321cf37308d69df2';
const T0 = 1767268800000000n; // 2026-01-01T12:00:00Z in microseconds
const KIND = { internal: 1, server: 2, client: 3 };
const spans = [];
let seq = 0;

// Adds one span and its subtree at `start` (microseconds from T0); returns its duration.
function add(svc, name, kind, parent, start, self, children = [], error = false) {
  const id = (++seq).toString(16).padStart(16, '0');
  const span = { svc, name, kind, id, parent, start, dur: 0, error };
  spans.push(span);
  let cursor = start + Math.round(self / 2);
  children.forEach(child => {
    cursor += child(id, cursor) + 20;
  });
  span.dur = cursor - start + Math.round(self / 2);
  return span.dur;
}

// A call from the current span to an operation of another service: a client span with one server child.
const call = (svc, op, self, children = [], error = false) => (parent, start) =>
  add(parent.svc, `${svc}.${op}`, KIND.client, parent.id, start, 40, [
    (p, s) => add(svc, op, KIND.server, p, s, self, children.map(bind(svc)), error),
  ], error);
const local = (name, self, children = []) => (parent, start) =>
  add(parent.svc, name, KIND.internal, parent.id, start, self, children.map(bind(parent.svc)));
const bind = svc => child => (id, start) => child({ svc, id }, start);
const times = (n, make) => Array.from({ length: n }, (_, i) => make(i));

const cacheGet = key => call('cache', `GET ${key}`, 60);
const dbQuery = table => call('db-proxy', `SELECT ${table}`, 400);
const config = key => call('config', `Get ${key}`, 50);
const tax = () => call('tax', 'Compute', 120, [config('tax-rules')]);
const session = () => call('session-cache', 'Lookup', 70);
const price = sku => call('pricing', 'GetPrice', 150, [cacheGet(`price:${sku}`), tax()]);

const resolvers = [
  local('resolve.product', 80, [
    call('catalog', 'GetProduct', 200, [dbQuery('products'), dbQuery('variants'), ...times(3, i => cacheGet(`product:${i}`))]),
  ]),
  local('resolve.price', 60, times(3, i => price(`sku-${i}`))),
  local('resolve.stock', 60, times(4, i => call('inventory', 'Check', 110, [dbQuery(`stock_${i % 2}`)]))),
  local('resolve.reviews', 70, [
    call('reviews', 'List', 180, [
      dbQuery('reviews'),
      dbQuery('ratings'),
      call('user-profile', 'BatchGet', 140, times(5, i => cacheGet(`user:${i}`))),
    ]),
  ]),
  local('resolve.recommendations', 90, [
    call('recommendations', 'ForProduct', 260, [
      ...times(2, () => call('catalog', 'BatchGet', 170, [cacheGet('batch:a'), cacheGet('batch:b'), dbQuery('products')])),
      call('search', 'Similar', 210, times(3, i => call('search-index', `Query shard-${i}`, 300))),
      ...times(2, i => call('feature-flags', 'Eval', 60, [config(`flag-${i}`)])),
    ]),
  ]),
  local('resolve.cart', 60, [call('cart', 'Get', 130, [session(), session(), price('cart-1'), price('cart-2')])]),
  local('resolve.viewer', 50, [call('auth', 'Verify', 90, [session()])]),
  local('resolve.shipping', 70, [
    call('shipping', 'Estimate', 160, [tax(), config('carriers')]),
    call('shipping', 'Estimate', 160, [tax(), config('carriers')], true),
  ]),
  local('resolve.images', 50, times(6, i => call('images', 'Resolve', 80, [call('cdn-origin', `HEAD /img/${i}`, 90)]))),
  ...times(24, i => local(`resolve.field${i}`, 30)),
];

add('frontend', 'GET /product', KIND.server, '', 0, 300, [
  local('render.shell', 200),
  call('auth', 'Verify', 90, [session()]),
  ...times(3, i => call('feature-flags', 'Eval', 60, [config(`ui-flag-${i}`)])),
  call('gateway', 'POST /graphql', 250, resolvers),
  local('render.page', 400),
  local('render.hydrate', 150),
].map(bind('frontend')), true);

const bySvc = {};
spans.forEach(s => (bySvc[s.svc] = bySvc[s.svc] || []).push(s));
const nanos = us => `${T0 + BigInt(us)}000`;
const resourceSpans = Object.entries(bySvc).map(([svc, list]) => ({
  resource: { attributes: [{ key: 'service.name', value: { stringValue: svc } }] },
  scopeSpans: [
    {
      scope: { name: 'synthetic' },
      spans: list.map(s => ({
        traceId: TRACE_ID,
        spanId: s.id,
        ...(s.parent ? { parentSpanId: s.parent } : {}),
        name: s.name,
        kind: s.kind,
        startTimeUnixNano: nanos(s.start),
        endTimeUnixNano: nanos(s.start + s.dur),
        attributes: [{ key: 'synthetic', value: { boolValue: true } }],
        status: s.error ? { code: 2 } : {},
      })),
    },
  ],
}));
process.stdout.write(JSON.stringify({ result: { resourceSpans } }));
