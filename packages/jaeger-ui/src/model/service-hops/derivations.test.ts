// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { derivationByName } from './derivations';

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

describe('a derivations.json that this module cannot read', () => {
  afterEach(() => {
    vi.doUnmock('./synced/derivations.json');
    vi.resetModules();
  });

  async function importWithDerivation(derivation: object) {
    vi.resetModules();
    vi.doMock('./synced/derivations.json', () => ({ default: { derivations: [derivation] } }));
    return import('./derivations');
  }

  it('fails to load on an unknown key field', async () => {
    const derivation = { name: 'graph-by-region', key: ['service', 'region'], output: 'graph' };
    await expect(importWithDerivation(derivation)).rejects.toThrow(
      'graph-by-region has an unknown key field in ["service","region"]'
    );
  });

  it('fails to load on an unknown output shape', async () => {
    const derivation = { name: 'matrix', key: ['service'], output: 'matrix' };
    await expect(importWithDerivation(derivation)).rejects.toThrow('matrix has the unknown output "matrix"');
  });
});
