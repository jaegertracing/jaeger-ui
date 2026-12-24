// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { derivationByName, graphDerivationOfKey } from './derivations';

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

describe('graphDerivationOfKey', () => {
  it.each([
    [{ endpoint: false, instance: false }, 'graph-by-service', ['service']],
    [{ endpoint: false, instance: true }, 'graph-by-service-and-instance', ['service', 'instance']],
    [{ endpoint: true, instance: false }, 'graph-by-endpoint', ['service', 'endpoint']],
    [
      { endpoint: true, instance: true },
      'graph-by-endpoint-and-instance',
      ['service', 'instance', 'endpoint'],
    ],
  ])('returns for %o the graph derivation %s', (keyHas, name, key) => {
    expect(graphDerivationOfKey(keyHas)).toEqual({ name, key, output: 'graph' });
  });

  it('returns the same object for the same key', () => {
    const keyHas = { endpoint: true, instance: false };

    expect(graphDerivationOfKey(keyHas)).toBe(graphDerivationOfKey(keyHas));
  });
});

describe('a derivations.json that this module cannot read', () => {
  afterEach(() => {
    vi.doUnmock('./synced/derivations.json');
    vi.resetModules();
  });

  async function importWithDerivations(...derivations: object[]) {
    vi.resetModules();
    vi.doMock('./synced/derivations.json', () => ({ default: { derivations } }));
    return import('./derivations');
  }

  it('has no graph derivation for a key when only another output shape has the key', async () => {
    const { graphDerivationOfKey: select } = await importWithDerivations(
      { name: 'graph-by-service', key: ['service'], output: 'graph' },
      { name: 'paths', key: ['service', 'endpoint'], output: 'paths' }
    );

    expect(() => select({ endpoint: true, instance: false })).toThrow(
      '0 graph derivations have a key for {"endpoint":true,"instance":false}'
    );
  });

  it('does not choose between two graph derivations whose keys have the same fields', async () => {
    const { graphDerivationOfKey: select } = await importWithDerivations(
      { name: 'graph-by-endpoint', key: ['service', 'endpoint'], output: 'graph' },
      { name: 'graph-by-operation', key: ['endpoint', 'service'], output: 'graph' }
    );

    expect(() => select({ endpoint: true, instance: false })).toThrow(
      '2 graph derivations have a key for {"endpoint":true,"instance":false}'
    );
  });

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
