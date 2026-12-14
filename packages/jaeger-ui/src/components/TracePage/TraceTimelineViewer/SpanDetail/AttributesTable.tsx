// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Dropdown } from 'antd';
import { IoOpenOutline, IoList, IoCopyOutline } from 'react-icons/io5';

import CopyIcon from '../../../common/CopyIcon';

import { TNil } from '../../../../types';
import { Hyperlink } from '../../../../types/hyperlink';
import { AttributeValue, IAttribute, IAttributes } from '../../../../types/otel';
import { defaultValueRenderer, RenderedValue, ValueRenderer } from './valueRenderer';

import './AttributesTable.css';

// This sits well above the 200-character collapsed-summary limit, preserving
// normal attributes while deferring JSON.parse and JsonView for large GenAI
// payloads until the user asks to see them.
const LARGE_VALUE_THRESHOLD_CHARS = 10_000;

export const LinkValue = (props: { href: string; title?: string; children: React.ReactNode }) => (
  <a href={props.href} title={props.title || ''} target="_blank" rel="noopener noreferrer">
    {props.children} <IoOpenOutline className="KeyValueTable--linkIcon" />
  </a>
);

const linkValueList = (links: Hyperlink[]) => {
  return links.map(({ text, url }, index) => ({
    label: <LinkValue href={url}>{text}</LinkValue>,
    key: `${url}-${index}`,
  }));
};

// The filter only appears once a table is long enough to be hard to scan.
export const FILTER_THRESHOLD = 10;

// Objects and arrays stringify to "[object Object]" or comma-joined text via
// String(), so they go through JSON.stringify to preserve valid JSON for both
// search and clipboard copy. Uint8Array stays on String() because
// JSON.stringify turns a typed array into an index map.
function stringifyAttributeValue(value: AttributeValue): string {
  if (value !== null && typeof value === 'object' && !(value instanceof Uint8Array)) {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

function toSearchText(row: IAttribute): string {
  return `${row.key}\n${stringifyAttributeValue(row.value)}`.toLowerCase();
}

type AttributesTableProps = {
  data: IAttributes;
  // The renderer of a value, by attribute key. A key that is not in the map gets
  // defaultValueRenderer.
  valueRenderers?: ReadonlyMap<string, ValueRenderer>;
  linksGetter: ((pairs: IAttributes, index: number) => Hyperlink[]) | TNil;
};

// AttributesTable is displayed as a menu at span level.
// Example: https://github.com/jaegertracing/jaeger-ui/assets/94157520/b518cad9-cb37-4775-a3d6-b667a1235f89
export default function AttributesTable(props: AttributesTableProps) {
  const { data, valueRenderers, linksGetter } = props;
  // Attribute entries are stable for a given IAttributes collection. Keeping
  // them in the set means a replacement entry starts collapsed automatically.
  const [expandedRows, setExpandedRows] = React.useState<Set<object>>(() => new Set());
  // The expansion renders as a transition so the click stays responsive while
  // JSON.parse and JsonView run. The rows being expanded are tracked outside
  // the transition so their buttons can show that the click was received.
  const [pendingRows, setPendingRows] = React.useState<Set<object>>(() => new Set());
  const [isPending, startTransition] = React.useTransition();

  const expandRow = React.useCallback(
    (row: object) => {
      setPendingRows(currentRows => new Set(currentRows).add(row));
      startTransition(() => {
        setExpandedRows(currentRows => new Set(currentRows).add(row));
      });
    },
    [startTransition]
  );

  const [query, setQuery] = React.useState('');
  // A different collection means a different span, so the old filter no longer applies.
  const [queryData, setQueryData] = React.useState(data);
  if (queryData !== data) {
    setQueryData(data);
    setQuery('');
  }
  // Filtering runs against the deferred query so typing stays responsive on
  // spans with many or very large attributes. An empty query applies right away,
  // so a cleared filter or a span swap never paints rows under the old text.
  const deferredQuery = React.useDeferredValue(query);
  const effectiveQuery = query.trim() === '' ? '' : deferredQuery;
  const showFilter = data.size > FILTER_THRESHOLD;
  const normalizedQuery = showFilter ? effectiveQuery.trim().toLowerCase() : '';

  // Search text is built lazily, at most once per row, instead of re-stringifying
  // every value on each keystroke. Keyed on the stable entry objects, like expandedRows.
  const [searchTextCache] = React.useState(() => new WeakMap<IAttribute, string>());
  const visibleRows = React.useMemo(() => {
    const rows = data.entries().map((row, index) => ({ row, index }));
    if (!normalizedQuery) return rows;
    return rows.filter(({ row }) => {
      let text = searchTextCache.get(row);
      if (text === undefined) {
        text = toSearchText(row);
        searchTextCache.set(row, text);
      }
      return text.includes(normalizedQuery);
    });
  }, [data, normalizedQuery, searchTextCache]);

  return (
    <div className="KeyValueTable u-simple-scrollbars">
      {showFilter && (
        <div className="KeyValueTable--filterRow">
          <input
            className="KeyValueTable--filter"
            type="text"
            placeholder="Filter attributes…"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => e.key === 'Escape' && setQuery('')}
            aria-label="Filter span attributes"
          />
          {normalizedQuery && (
            <>
              <span className="KeyValueTable--filterCount" aria-live="polite">
                {visibleRows.length} of {data.size}
              </span>
              <button
                type="button"
                className="KeyValueTable--clearButton"
                aria-label="Clear filter"
                onClick={() => setQuery('')}
              >
                ×
              </button>
            </>
          )}
        </div>
      )}
      <table className="u-width-100">
        <tbody className="KeyValueTable--body">
          {normalizedQuery && visibleRows.length === 0 && (
            <tr className="KeyValueTable--row">
              <td className="KeyValueTable--emptyState" colSpan={2}>
                No attributes match &ldquo;{effectiveQuery.trim()}&rdquo;
              </td>
            </tr>
          )}
          {visibleRows.map(({ row, index: i }) => {
            const isLarge = typeof row.value === 'string' && row.value.length >= LARGE_VALUE_THRESHOLD_CHARS;
            const shouldDeferValue = isLarge && !expandedRows.has(row);
            const renderValue = valueRenderers?.get(row.key) ?? defaultValueRenderer;
            const { node: valueNode, needsOwnRow = false }: RenderedValue = shouldDeferValue
              ? { node: null }
              : renderValue(row.value, { mode: 'full', attributeKey: row.key });
            const links = !shouldDeferValue && linksGetter ? linksGetter(data, i) : null;

            let valueMarkup;
            if (shouldDeferValue) {
              const isExpanding = isPending && pendingRows.has(row);
              valueMarkup = (
                <button
                  type="button"
                  className="KeyValueTable--largeValuePlaceholder"
                  disabled={isExpanding}
                  onClick={() => expandRow(row)}
                >
                  {(row.value as string).length.toLocaleString()} chars —{' '}
                  {isExpanding ? 'expanding…' : 'click to expand'}
                </button>
              );
            } else if (links?.length === 1) {
              valueMarkup = (
                <div>
                  <LinkValue href={links[0].url} title={links[0].text}>
                    {valueNode}
                  </LinkValue>
                </div>
              );
            } else if (links && links.length > 1) {
              valueMarkup = (
                <div>
                  <Dropdown
                    menu={{ items: linkValueList(links) }}
                    placement="bottomRight"
                    trigger={['click']}
                  >
                    <a>
                      {valueNode} <IoList className="KeyValueTable--linkIcon" />
                    </a>
                  </Dropdown>
                </div>
              );
            } else {
              valueMarkup = valueNode;
            }
            const copyButtons = !shouldDeferValue && (
              <div className="KeyValueTable--copyContainer">
                <CopyIcon
                  className="KeyValueTable--copyIcon CopyIcon--compact"
                  copyText={stringifyAttributeValue(row.value)}
                  tooltipTitle="Copy value"
                  buttonText="Copy"
                />
                <CopyIcon
                  className="KeyValueTable--copyIcon CopyIcon--compact"
                  icon={<IoCopyOutline />}
                  copyText={JSON.stringify(row, null, 2)}
                  tooltipTitle="Copy JSON"
                  buttonText="JSON"
                />
              </div>
            );

            // `i` is necessary in the key because row.key can repeat
            const rowKey = `${row.key}-${i}`;

            // A wide value, such as a JsonView tree, needs real width to be readable -
            // squeezed into the key:value column split, deep/wide objects force horizontal
            // scrolling inside a narrow cell. Give it the key on its own row and the value a
            // full-width row below, instead of sharing one row with the key column.
            if (needsOwnRow) {
              return (
                <React.Fragment key={rowKey}>
                  <tr className="KeyValueTable--row KeyValueTable--row-jsonKey">
                    <td className="KeyValueTable--keyColumn" colSpan={2}>
                      {row.key}
                    </td>
                  </tr>
                  <tr className="KeyValueTable--row KeyValueTable--row-jsonValue">
                    <td className="KeyValueTable--valueColumn KeyValueTable--valueColumn-full" colSpan={2}>
                      {copyButtons}
                      {valueMarkup}
                    </td>
                  </tr>
                </React.Fragment>
              );
            }

            return (
              <tr className="KeyValueTable--row" key={rowKey}>
                <td className="KeyValueTable--keyColumn">{row.key}</td>
                <td className="KeyValueTable--valueColumn">
                  {copyButtons}
                  {valueMarkup}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
