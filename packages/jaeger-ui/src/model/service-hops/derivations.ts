// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import derivationsFile from './synced/derivations.json';
import type { IVisit } from './visits';

// Each key field has the name of the field of IVisit that holds the value of the key field.
const KEY_FIELDS = ['service', 'instance', 'endpoint'] as const;

const OUTPUT_SHAPES = ['nodes', 'graph', 'paths', 'links'] as const;

export type TKeyField = (typeof KEY_FIELDS)[number];

export type TOutputShape = (typeof OUTPUT_SHAPES)[number];

// A derivation is one way to turn the visits of a trace into an output: a node key and the
// shape of the output (RFC 0023 of the jaeger repository, section 5.2). derivations.json is
// a copy of the file in that repository and is the only place that states the names and the
// keys.
export interface IDerivation {
  name: string;
  key: ReadonlyArray<TKeyField>;
  output: TOutputShape;
}

// The node key of a visit: the values of the key fields of a derivation, in their order.
export type TNodeKey = ReadonlyArray<string>;

function isKeyField(field: string): field is TKeyField {
  return (KEY_FIELDS as ReadonlyArray<string>).includes(field);
}

function isOutputShape(output: string): output is TOutputShape {
  return (OUTPUT_SHAPES as ReadonlyArray<string>).includes(output);
}

// parseDerivations throws on a key field or an output shape that this module does not know,
// which a newer derivations.json can hold.
function parseDerivations(file: unknown): ReadonlyArray<IDerivation> {
  const { derivations: entries } = file as {
    derivations: ReadonlyArray<{ name: string; key?: ReadonlyArray<string>; output: string }>;
  };
  return entries.map(({ name, key = [], output }) => {
    if (!key.every(isKeyField)) {
      throw new Error(`derivations.json: ${name} has an unknown key field in ${JSON.stringify(key)}`);
    }
    if (!isOutputShape(output)) {
      throw new Error(`derivations.json: ${name} has the unknown output "${output}"`);
    }
    return { name, key, output };
  });
}

export const derivations: ReadonlyArray<IDerivation> = parseDerivations(derivationsFile);

// derivationByName throws when derivations.json has no derivation named `name`.
export function derivationByName(name: string): IDerivation {
  const derivation = derivations.find(candidate => candidate.name === name);
  if (!derivation) {
    throw new Error(`derivations.json: no derivation "${name}"`);
  }
  return derivation;
}

// graphDerivationOfKey returns the derivation of derivations.json whose output is a graph and whose key has
// the endpoint and the instance exactly where `keyHas` says so. It throws when derivations.json does not
// hold exactly one such derivation, because the caller has no rule to choose between two.
export function graphDerivationOfKey(keyHas: { endpoint: boolean; instance: boolean }): IDerivation {
  const matches = derivations.filter(
    ({ key, output }) =>
      output === 'graph' &&
      key.includes('endpoint') === keyHas.endpoint &&
      key.includes('instance') === keyHas.instance
  );
  if (matches.length !== 1) {
    throw new Error(
      `derivations.json: ${matches.length} graph derivations have a key for ${JSON.stringify(keyHas)}`
    );
  }
  return matches[0];
}

export function nodeKey(visit: IVisit, derivation: IDerivation): TNodeKey {
  return derivation.key.map(field => visit[field]);
}
