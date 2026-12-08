// Copyright (c) 2019 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import memoizeOne from 'memoize-one';
import objectHash from 'object-hash';

// oxlint-disable-next-line no-restricted-imports
import type { KeyValuePair } from '../../types/trace';

import {
  PathElem,
  TDdgModel,
  TDdgPayload,
  TDdgPayloadEntry,
  TDdgPath,
  TDdgDistanceToPathElems,
  TDdgServiceMap,
} from './types';

const stringifyEntry = ({ service, operation }: TDdgPayloadEntry) => `${service}\v${operation}`;

function group(arg: KeyValuePair[]): Record<string, any[]> {
  const result: Record<string, any[]> = {};
  arg.forEach(({ key, value }) => {
    if (!result[key]) result[key] = [];
    result[key].push(value);
  });
  return result;
}

function transformDdgData(
  { dependencies }: TDdgPayload,
  { service: focalService, operation: focalOperation }: { service: string; operation?: string }
): TDdgModel {
  const serviceMap: TDdgServiceMap = new Map();
  const distanceToPathElems: TDdgDistanceToPathElems = new Map();
  const pathCompareValues: Map<TDdgPayloadEntry[], string> = new Map();
  const hashArg: string[] = [];

  const paths = dependencies
    .sort(({ path: a }, { path: b }) => {
      let aCompareValue = pathCompareValues.get(a);
      if (!aCompareValue) {
        aCompareValue = a.map(stringifyEntry).join();
        pathCompareValues.set(a, aCompareValue);
      }
      let bCompareValue = pathCompareValues.get(b);
      if (!bCompareValue) {
        bCompareValue = b.map(stringifyEntry).join();
        pathCompareValues.set(b, bCompareValue);
      }
      if (aCompareValue > bCompareValue) return 1;
      if (aCompareValue < bCompareValue) return -1;
      return 0;
    })
    .map(({ path: payloadPath, attributes }) => {
      // Default value necessary as sort is not called if there is only one path
      hashArg.push(pathCompareValues.get(payloadPath) || payloadPath.map(stringifyEntry).join());

      const { exemplar_trace_id: traceIDs } = group(attributes);

      // Path with stand-in values is necessary for assigning PathElem.memberOf
      const path: TDdgPath = { focalIdx: -1, members: [], traceIDs };

      path.members = payloadPath.map(({ operation: operationName, service: serviceName }, i) => {
        // Ensure pathElem.service exists, else create it
        let service = serviceMap.get(serviceName);
        if (!service) {
          service = {
            name: serviceName,
            operations: new Map(),
          };
          serviceMap.set(serviceName, service);
        }

        // Ensure service has operation, else add it
        let operation = service.operations.get(operationName);
        if (!operation) {
          operation = {
            name: operationName,
            service,
            pathElems: [],
          };
          service.operations.set(operationName, operation);
        }

        // Set focalIdx to first occurrence of focalNode
        if (
          path.focalIdx === -1 &&
          serviceName === focalService &&
          (focalOperation == null || operationName === focalOperation)
        ) {
          path.focalIdx = i;
        }

        const pathElem = new PathElem({ path, operation, memberIdx: i });
        operation.pathElems.push(pathElem);
        return pathElem;
      });

      if (path.focalIdx === -1) {
        throw new Error('A payload path lacked the focalNode');
      }

      // Track all pathElems by their distance for visibilityIdx assignment and hop management
      // This needs to be a separate loop as path.focalIdx must be set before distance can be calculated
      path.members.forEach(member => {
        const elems = distanceToPathElems.get(member.distance);
        if (elems) {
          elems.push(member);
        } else {
          distanceToPathElems.set(member.distance, [member]);
        }
      });

      return path;
    });

  // Assign visibility indices such there is a positive, dependent correlation between visibilityIdx and distance
  let downstream = 0;
  let downstreamElems: PathElem[] | void;
  let upstream = 1;
  let upstreamElems: PathElem[] | void;
  const visIdxToPathElem: PathElem[] = [];
  function setIdx(pathElem: PathElem) {
    pathElem.visibilityIdx = visIdxToPathElem.length;
    visIdxToPathElem.push(pathElem);
  }
  do {
    downstreamElems = distanceToPathElems.get(downstream--);
    upstreamElems = distanceToPathElems.get(upstream++);
    if (downstreamElems) downstreamElems.forEach(setIdx);
    if (upstreamElems) upstreamElems.forEach(setIdx);
  } while (downstreamElems || upstreamElems);

  const hash = objectHash(hashArg).slice(0, 16);

  return {
    paths,
    hash,
    distanceToPathElems,
    services: serviceMap,
    visIdxToPathElem,
  };
}

export default memoizeOne(transformDdgData);
