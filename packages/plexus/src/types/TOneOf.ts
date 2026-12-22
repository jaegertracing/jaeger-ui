// Copyright (c) 2019 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

// The keys of every member of a union. `keyof` of a union gives only the keys that all members share.
type TKeysOfUnionMembers<T> = T extends unknown ? keyof T : never;

export type TOneOfTwo<A, B> =
  | ({ [P in Exclude<keyof B, keyof A>]?: undefined } & A)
  | ({ [P in Exclude<keyof A, keyof B>]?: undefined } & B);

export type TOneOfFour<A, B, C, D> =
  | ({ [P in Exclude<TKeysOfUnionMembers<B | C | D>, TKeysOfUnionMembers<A>>]?: undefined } & A)
  | ({ [P in Exclude<TKeysOfUnionMembers<A | C | D>, TKeysOfUnionMembers<B>>]?: undefined } & B)
  | ({ [P in Exclude<TKeysOfUnionMembers<A | B | D>, TKeysOfUnionMembers<C>>]?: undefined } & C)
  | ({ [P in Exclude<TKeysOfUnionMembers<A | B | C>, TKeysOfUnionMembers<D>>]?: undefined } & D);
