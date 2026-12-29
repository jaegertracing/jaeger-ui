// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { derivationByName } from './derivations';

afterEach(() => {
  vi.doUnmock('./synced/derivations.json');
  vi.resetModules();
});

async function importWithDerivations(...derivations: object[]) {
  vi.resetModules();
  vi.doMock('./synced/derivations.json', () => ({ default: { derivations } }));
  return import('./derivations');
}

describe('derivationByName', () => {
  it('returns the derivation of derivations.json that has the name', () => {
    expect(derivationByName('graph-by-endpoint')).toEqual({
      name: 'graph-by-endpoint',
      key: ['service', 'endpoint'],
      output: 'graph',
    });
  });

  it('throws on a name that derivations.json does not hold', () => {
    expect(() => derivationByName('graph-by-color')).toThrow('no derivation "graph-by-color"');
  });
});

describe('graphDerivationByKeyFields', () => {
  it('selects the graph derivation whose key has the endpoint and the instance field if and only if the caller sets them', async () => {
    const { graphDerivationByKeyFields } = await importWithDerivations(
      { name: 'by-route', key: ['endpoint', 'service'], output: 'graph' },
      { name: 'by-host', key: ['instance', 'service'], output: 'graph' },
      { name: 'by-name', key: ['service'], output: 'graph' }
    );

    expect(graphDerivationByKeyFields({ endpoint: true, instance: false }).name).toBe('by-route');
    expect(graphDerivationByKeyFields({ endpoint: false, instance: true }).name).toBe('by-host');
    expect(graphDerivationByKeyFields({ endpoint: false, instance: false }).name).toBe('by-name');
  });

  it('throws when no graph derivation has a key for the fields', async () => {
    const { graphDerivationByKeyFields } = await importWithDerivations(
      { name: 'graph-by-service', key: ['service'], output: 'graph' },
      { name: 'paths', key: ['service', 'endpoint'], output: 'paths' }
    );

    expect(() => graphDerivationByKeyFields({ endpoint: true, instance: false })).toThrow(
      '0 graph derivations have a key for {"endpoint":true,"instance":false}'
    );
  });

  it('throws when two graph derivations have keys with the same fields', async () => {
    const { graphDerivationByKeyFields } = await importWithDerivations(
      { name: 'graph-by-endpoint', key: ['service', 'endpoint'], output: 'graph' },
      { name: 'graph-by-operation', key: ['endpoint', 'service'], output: 'graph' }
    );

    expect(() => graphDerivationByKeyFields({ endpoint: true, instance: false })).toThrow(
      '2 graph derivations have a key for {"endpoint":true,"instance":false}'
    );
  });
});

describe('a derivations.json that this module cannot read', () => {
  it('fails to load on an unknown key field', async () => {
    const derivation = { name: 'graph-by-region', key: ['service', 'region'], output: 'graph' };
    await expect(importWithDerivations(derivation)).rejects.toThrow(
      'graph-by-region has an unknown key field in ["service","region"]'
    );
  });

  it('fails to load on an unknown output shape', async () => {
    const derivation = { name: 'matrix', key: ['service'], output: 'matrix' };
    await expect(importWithDerivations(derivation)).rejects.toThrow('matrix has the unknown output "matrix"');
  });
});
