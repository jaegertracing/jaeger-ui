// Copyright (c) 2019 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

// The keys of every member of a union. `keyof` of a union gives only the keys that all members share.
type TKeysOfEach<T> = T extends unknown ? keyof T : never;

export type TOneOfTwo<A, B> =
  | ({ [P in Exclude<keyof B, keyof A>]?: undefined } & A)
  | ({ [P in Exclude<keyof A, keyof B>]?: undefined } & B);

export type TOneOfFour<A, B, C, D> =
  | ({ [P in Exclude<TKeysOfEach<B | C | D>, TKeysOfEach<A>>]?: undefined } & A)
  | ({ [P in Exclude<TKeysOfEach<A | C | D>, TKeysOfEach<B>>]?: undefined } & B)
  | ({ [P in Exclude<TKeysOfEach<A | B | D>, TKeysOfEach<C>>]?: undefined } & C)
  | ({ [P in Exclude<TKeysOfEach<A | B | C>, TKeysOfEach<D>>]?: undefined } & D);
