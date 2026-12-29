// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

/**
 * A branded type representing time values in microseconds.
 * This provides type safety to ensure time values are not confused with other numeric values.
 */
export type Microseconds = number & { readonly __brand: unique symbol };

/**
 * A branded type representing time values in nanoseconds.
 */
export type Nanoseconds = number & { readonly __brand: unique symbol };

/**
 * A branded type representing time values in milliseconds.
 */
export type Milliseconds = number & { readonly __brand: unique symbol };
