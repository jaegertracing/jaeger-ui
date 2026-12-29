// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Button, Dropdown, Select } from 'antd';
import type { MenuProps } from 'antd';
import { IoSettingsOutline, IoCheckmark } from 'react-icons/io5';

import { useConfig } from '../../../hooks/useConfig';
import type { IOtelSpan } from '../../../types/otel';
import {
  discoverTraceAttributeKeys,
  type IAvailableAttributeKey,
} from '../TraceTimelineViewer/attributeColumns';
import KeyboardShortcutsHelp from './KeyboardShortcutsHelp';
import { useDisplayedLayoutStore } from '../TraceTimelineViewer/store';

import './TraceViewSettings.css';

const EMPTY_COLUMNS: readonly string[] = [];
const EMPTY_AVAILABLE_KEYS: IAvailableAttributeKey[] = [];

type Props = {
  attributeColumns?: readonly string[];
  className?: string;
  detailPanelMode: 'inline' | 'sidepanel';
  enableSidePanel: boolean;
  onAttributeColumnsChange?: (columns: readonly string[]) => void;
  onDetailPanelModeToggle: () => void;
  onTimelineToggle: () => void;
  spans?: ReadonlyArray<IOtelSpan>;
  timelineBarsVisible: boolean;
  useOtelTerms?: boolean;
};

type ColumnOption = {
  value: string;
  label: string;
  spanCount?: number;
};

const CHECK_STYLE = { marginRight: 8, fontSize: 14 };
const CHECK_PLACEHOLDER = <span style={{ display: 'inline-block', width: 22 }} />;

// A menu item that turns a setting on and off. The checkmark shows its state, and the role and
// aria-checked tell it to screen readers.
function toggleItem(checked: boolean) {
  return {
    icon: checked ? <IoCheckmark style={CHECK_STYLE} aria-hidden /> : CHECK_PLACEHOLDER,
    role: 'menuitemcheckbox',
    'aria-checked': checked,
  };
}

export default function TraceViewSettings(props: Props) {
  const {
    attributeColumns = EMPTY_COLUMNS,
    className,
    detailPanelMode,
    enableSidePanel,
    onAttributeColumnsChange,
    onDetailPanelModeToggle,
    onTimelineToggle,
    spans,
    timelineBarsVisible,
    useOtelTerms = true,
  } = props;

  const config = useConfig();
  const attributeColumnsEnabled = config.traceTimeline?.attributeColumnsEnabled !== false;
  const showAttributeColumns = attributeColumnsEnabled && Boolean(onAttributeColumnsChange);
  const collapseGapsEnabled = useDisplayedLayoutStore(s => s.collapseGapsEnabled);
  const toggleCollapseGaps = useDisplayedLayoutStore(s => s.toggleCollapseGaps);

  const [kbdModalVisible, setKbdModalVisible] = React.useState(false);
  const [hasOpened, setHasOpened] = React.useState(false);

  const availableKeys = React.useMemo(() => {
    if (!showAttributeColumns || !hasOpened || !spans) {
      return EMPTY_AVAILABLE_KEYS;
    }
    return discoverTraceAttributeKeys(spans, config.topTagPrefixes);
  }, [showAttributeColumns, hasOpened, spans, config.topTagPrefixes]);

  const selectOptions: ColumnOption[] = React.useMemo(
    () =>
      availableKeys.map(item => ({
        value: item.key,
        label: item.key,
        spanCount: item.spanCount,
      })),
    [availableKeys]
  );

  const items: MenuProps['items'] = [
    {
      key: 'timeline',
      ...toggleItem(timelineBarsVisible),
      label: 'Show Timeline',
      onClick: onTimelineToggle,
    },
    {
      key: 'collapse-gaps',
      ...toggleItem(collapseGapsEnabled),
      label: 'Collapse Empty Gaps',
      onClick: toggleCollapseGaps,
    },
  ];

  if (enableSidePanel) {
    const isSidePanel = detailPanelMode === 'sidepanel';
    items.push({
      key: 'detail-panel-mode',
      ...toggleItem(isSidePanel),
      label: 'Show Span in Sidebar',
      onClick: onDetailPanelModeToggle,
    });
  }

  items.push(
    { type: 'divider' },
    {
      key: 'keyboard-shortcuts',
      icon: CHECK_PLACEHOLDER,
      label: 'Keyboard Shortcuts',
      onClick: () => setKbdModalVisible(true),
    }
  );

  const columnSectionLabel = useOtelTerms ? 'Attribute Columns' : 'Tag Columns';

  return (
    <>
      <Dropdown
        menu={{ items }}
        trigger={['click']}
        onOpenChange={open => {
          if (open) setHasOpened(true);
        }}
        popupRender={
          showAttributeColumns
            ? originNode => (
                <div className="TraceViewSettings--popup">
                  {originNode}
                  <div
                    className="TraceViewSettings--columnsSection"
                    onClick={e => e.stopPropagation()}
                    onKeyDown={e => e.stopPropagation()}
                  >
                    <div className="TraceViewSettings--columnsHeader">
                      <span className="TraceViewSettings--columnsLabel">{columnSectionLabel}</span>
                      {attributeColumns.length > 0 && (
                        <button
                          type="button"
                          aria-label="Clear all columns"
                          className="TraceViewSettings--columnsClear"
                          onClick={() => onAttributeColumnsChange?.([])}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <Select<string[], ColumnOption>
                      allowClear
                      aria-label={columnSectionLabel}
                      className="TraceViewSettings--columnsSelect"
                      data-testid="attribute-columns-select"
                      getPopupContainer={triggerNode => triggerNode.parentElement ?? document.body}
                      maxTagCount="responsive"
                      mode="tags"
                      onChange={nextValues => onAttributeColumnsChange?.(nextValues)}
                      optionRender={option => (
                        <span className="TraceViewSettings--columnOption">
                          <span className="TraceViewSettings--columnOptionKey">
                            {option.data.label ?? option.data.value}
                          </span>
                          {typeof option.data.spanCount === 'number' && (
                            <span className="TraceViewSettings--columnOptionCount">
                              {option.data.spanCount}
                            </span>
                          )}
                        </span>
                      )}
                      options={selectOptions}
                      placeholder={useOtelTerms ? 'Add attribute column…' : 'Add tag column…'}
                      popupMatchSelectWidth={false}
                      showSearch={{ optionFilterProp: 'value' }}
                      size="small"
                      tokenSeparators={[',']}
                      value={attributeColumns as string[]}
                      virtual
                    />
                  </div>
                </div>
              )
            : undefined
        }
      >
        <Button
          className={`TraceViewSettings ${className || ''}`}
          htmlType="button"
          aria-label="Trace view settings"
          title="Trace view settings"
        >
          <IoSettingsOutline className="TraceViewSettings--icon" />
        </Button>
      </Dropdown>
      <KeyboardShortcutsHelp open={kbdModalVisible} onClose={() => setKbdModalVisible(false)} />
    </>
  );
}
