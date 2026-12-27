// Copyright (c) 2025 The Jaeger Authors
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Select, InputNumber, Popover, Button } from 'antd';
import { IoHelp } from 'react-icons/io5';
import SearchableSelect from '../common/SearchableSelect';
import UiFindInput from '../common/UiFindInput';
import './DAGOptions.css';
import { getAppEnvironment } from '../../utils/constants';
import type { DataSource } from '../../hooks/useDependenciesQuery';

const { Option } = Select;

interface IDependency {
  parent: string;
  child: string;
  callCount: number;
}

interface IDAGOptionsProps {
  dependencies: IDependency[];
  onServiceSelect: (service: string) => void;
  onLayoutSelect: (layout: string) => void;
  onDepthChange: (value: number | null) => void;
  selectedService?: string;
  selectedLayout?: string;
  selectedDepth: number | null;
  onReset: () => void;
  isHierarchicalDisabled: boolean;
  selectedDataSource: DataSource;
  onDataSourceChange: (source: DataSource) => void;
  dataSources: readonly DataSource[];
  uiFind?: string;
  matchCount?: number;
}

const LAYOUT_OPTIONS = [
  { label: 'Hierarchical Layout', value: 'dot' },
  { label: 'Force Directed Layout', value: 'sfdp' },
];

const DAGOptions: React.FC<IDAGOptionsProps> = ({
  dependencies,
  onServiceSelect,
  onLayoutSelect,
  onDepthChange,
  selectedService,
  selectedLayout = 'dot',
  selectedDepth,
  onReset,
  isHierarchicalDisabled,
  selectedDataSource,
  onDataSourceChange,
  dataSources,
  uiFind,
  matchCount,
}) => {
  const services = React.useMemo(() => {
    const uniqueServices = new Set<string>();
    if (dependencies) {
      dependencies.forEach(dep => {
        uniqueServices.add(dep.parent);
        uniqueServices.add(dep.child);
      });
    }
    return Array.from(uniqueServices).sort((a, b) => a.localeCompare(b));
  }, [dependencies]);

  return (
    <div className="dag-options" data-testid="dag-options">
      <div className="selector-container">
        <div className="selector-label-container">
          <span className="selector-label">Layout</span>
          <Popover
            placement="topLeft"
            trigger="click"
            content={
              <div>
                <h3 className="hint-title">Layout Options</h3>
                <ul className="hint-info">
                  <li>Hierarchical Layout: Displays nodes in a top-down tree structure</li>
                  <li>Force Directed Layout: Uses physics simulation to position nodes</li>
                </ul>
              </div>
            }
          >
            <IoHelp className="hint-trigger" data-testid="layout-help-icon" />
          </Popover>
        </div>
        <Select
          className="layout-selector-input"
          value={selectedLayout}
          onChange={onLayoutSelect}
          placeholder="Select Layout"
          data-testid="layout-select"
        >
          {LAYOUT_OPTIONS.map(option => (
            <Option
              key={option.value}
              value={option.value}
              disabled={option.value === 'dot' && isHierarchicalDisabled}
              data-testid={`layout-option-${option.value}`}
            >
              {option.label}
            </Option>
          ))}
        </Select>
      </div>
      <div className="selector-container">
        <div className="selector-label-container">
          <span className="selector-label">Focal Service</span>
          <Popover
            placement="topLeft"
            trigger="click"
            content={
              <div>
                <ul className="hint-info">
                  <li>Select a service to focus on its dependencies</li>
                  <li>Shows direct connections to other services up to the nearest neighbors</li>
                </ul>
              </div>
            }
          >
            <IoHelp className="hint-trigger" data-testid="service-help-icon" />
          </Popover>
        </div>
        <SearchableSelect
          value={selectedService}
          onChange={onServiceSelect}
          placeholder="Select A Service"
          className="select-a-service-input"
          data-testid="service-select"
        >
          {services.map(service => (
            <Option key={service} value={service} data-testid={`service-option-${service}`}>
              {service}
            </Option>
          ))}
        </SearchableSelect>
      </div>
      <div className="selector-container depth-column">
        <div className="selector-label-container">
          <span className="selector-label">Depth</span>
          <Popover
            placement="topLeft"
            trigger="click"
            content={
              <div>
                <ul className="hint-info">
                  <li>Number of hops from Focal Service to display</li>
                  <li>
                    Higher values show more dependencies but may be less readable and take longer to render
                  </li>
                </ul>
              </div>
            }
          >
            <IoHelp className="hint-trigger" data-testid="depth-help-icon" />
          </Popover>
        </div>
        <InputNumber
          className="number-input"
          value={selectedDepth}
          onChange={onDepthChange}
          min={0}
          placeholder="Enter number"
          disabled={!selectedService}
          data-testid="depth-input"
        />
      </div>
      <div className="selector-container reset-column">
        <Button
          onClick={onReset}
          data-testid="reset-button"
          type="default"
          className="reset-button"
          size="small"
          disabled={!selectedService}
        >
          Reset
        </Button>
      </div>
      <div className="selector-container search-column">
        <div className="selector-label-container">
          <span className="selector-label">Search</span>
          <Popover
            placement="topLeft"
            trigger="click"
            content={
              <div>
                <ul className="hint-info">
                  <li>Search for nodes in the graph</li>
                  <li>Matching nodes will be highlighted</li>
                </ul>
              </div>
            }
          >
            <IoHelp className="hint-trigger" data-testid="search-help-icon" />
          </Popover>
        </div>
        <div className="search-input-container">
          <div className="search-input-wrapper">
            <UiFindInput allowClear inputProps={{ className: 'search-input' }} />
            {uiFind && (
              <div className="search-match-count">
                {matchCount} match{matchCount !== 1 ? 'es' : ''}
              </div>
            )}
          </div>
        </div>
      </div>
      {getAppEnvironment() === 'development' && (
        <div className="selector-container data-selector">
          <div className="selector-label-container">
            <span className="selector-label">Dataset Source</span>
          </div>
          <SearchableSelect
            value={selectedDataSource}
            onChange={onDataSourceChange}
            placeholder="Select dataset source"
            className="select-data-source-input"
            data-testid="data-source-select"
          >
            {dataSources.map(source => (
              <Option key={source} value={source} data-testid={`data-source-option-${source}`}>
                {source}
              </Option>
            ))}
          </SearchableSelect>
        </div>
      )}
    </div>
  );
};

export default DAGOptions;
