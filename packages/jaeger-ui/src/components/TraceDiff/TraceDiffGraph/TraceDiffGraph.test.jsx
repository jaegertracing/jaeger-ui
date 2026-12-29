// Copyright (c) 2019 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@testing-library/jest-dom';

import TraceDiffGraphDefault from './TraceDiffGraph';
import { UnconnectedTraceDiffGraph as TraceDiffGraph } from './TraceDiffGraph';
import { fetchedState } from '../../../constants';
import { specToTrace } from '../../../model/test/materializer-otlp';
import * as getConfig from '../../../utils/config/get-config';

// jsdom has no Worker, and the real LayoutManager starts one to lay out the vertices of the fixtures.
vi.mock('@jaegertracing/plexus', async () => ({
  ...(await vi.importActual('@jaegertracing/plexus')),
  LayoutManager: class {
    getLayout() {
      return { layout: new Promise(() => {}), positions: new Promise(() => {}) };
    }

    stopAndRelease() {}
  },
}));

vi.mock('../../common/UiFindInput', async () => ({
  ...(await vi.importActual('../../common/UiFindInput')),
  default: props => (
    <div data-testid="ui-find-input" {...props.inputProps}>
      UiFindInput {props.inputProps?.suffix}
    </div>
  ),
}));
vi.mock('../../common/ErrorMessage', async () =>
  mockDefault(props => <div data-testid="error-message">{props.error}</div>)
);
vi.mock('../../common/LoadingIndicator', async () =>
  mockDefault(() => <div data-testid="loading-indicator">Loading...</div>)
);

afterEach(cleanup);

const renderWithRouter = component => {
  return render(<MemoryRouter>{component}</MemoryRouter>);
};

describe('TraceDiffGraph', () => {
  const baseTraceAId = '0000000000000000000000000000000a';
  const baseTraceBId = '0000000000000000000000000000000b';

  const makeOneSpanTrace = (traceID, serviceName, spanID) =>
    specToTrace({
      traceID,
      serviceName,
      spans: [
        {
          spanID,
          name: 'op',
          startTime: 1542666452979000,
          duration: 10000,
        },
      ],
    });

  const baseProps = {
    a: {
      data: makeOneSpanTrace(baseTraceAId, 'service-a', '0000000000000001'),
      error: null,
      id: baseTraceAId,
      state: fetchedState.DONE,
    },
    b: {
      data: makeOneSpanTrace(baseTraceBId, 'service-b', '0000000000000002'),
      error: null,
      id: baseTraceBId,
      state: fetchedState.DONE,
    },
    uiFind: '',
  };

  let getConfigValueSpy;
  let windowOpenSpy;

  beforeEach(() => {
    getConfigValueSpy = jest.spyOn(getConfig, 'default');
    windowOpenSpy = jest.spyOn(window, 'open').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders warning when a or b are not provided', () => {
    const { rerender } = renderWithRouter(<TraceDiffGraph {...baseProps} />);
    expect(screen.queryByText('At least two Traces are needed')).not.toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <TraceDiffGraph {...baseProps} a={undefined} />
      </MemoryRouter>
    );
    expect(screen.getByText('At least two Traces are needed')).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <TraceDiffGraph {...baseProps} b={undefined} />
      </MemoryRouter>
    );
    expect(screen.getByText('At least two Traces are needed')).toBeInTheDocument();
  });

  it('renders error message when a or b have errors', () => {
    const { rerender } = renderWithRouter(<TraceDiffGraph {...baseProps} />);

    expect(screen.queryAllByTestId('error-message')).toHaveLength(0);

    const errorA = 'trace a error';
    rerender(
      <MemoryRouter>
        <TraceDiffGraph {...baseProps} a={{ ...baseProps.a, error: errorA }} />
      </MemoryRouter>
    );
    expect(screen.getAllByTestId('error-message')).toHaveLength(1);
    expect(screen.getByText(errorA)).toBeInTheDocument();

    const errorB = 'trace b error';
    rerender(
      <MemoryRouter>
        <TraceDiffGraph
          {...baseProps}
          a={{ ...baseProps.a, error: errorA }}
          b={{ ...baseProps.b, error: errorB }}
        />
      </MemoryRouter>
    );
    expect(screen.getAllByTestId('error-message')).toHaveLength(2);
    expect(screen.getByText(errorB)).toBeInTheDocument();
  });

  it('shows loading when a or b are loading', () => {
    const { rerender } = renderWithRouter(
      <TraceDiffGraph {...baseProps} a={{ ...baseProps.a, state: fetchedState.LOADING }} />
    );
    expect(screen.getByTestId('loading-indicator')).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <TraceDiffGraph {...baseProps} b={{ ...baseProps.b, state: fetchedState.LOADING }} />
      </MemoryRouter>
    );
    expect(screen.getByTestId('loading-indicator')).toBeInTheDocument();
  });

  it('renders an empty graph wrapper when data is missing', () => {
    const { container, rerender } = renderWithRouter(
      <TraceDiffGraph {...baseProps} a={{ ...baseProps.a, data: undefined }} />
    );
    expect(container.querySelector('.TraceDiffGraph--graphWrapper').innerHTML).toBe('');

    rerender(
      <MemoryRouter>
        <TraceDiffGraph {...baseProps} b={{ ...baseProps.b, data: undefined }} />
      </MemoryRouter>
    );
    expect(container.querySelector('.TraceDiffGraph--graphWrapper').innerHTML).toBe('');
  });

  it('renders graph when data is present', () => {
    const { container } = renderWithRouter(<TraceDiffGraph {...baseProps} />);
    const graphWrapper = container.querySelector('.TraceDiffGraph--graphWrapper');
    const dag = container.querySelector('.TraceDiffGraph--dag');
    const minimap = container.querySelector('.u-miniMap');

    expect(graphWrapper).toBeInTheDocument();
    expect(dag).toBeInTheDocument();
    expect(minimap).toBeInTheDocument();
  });

  it('renders uiFind input with count suffix', () => {
    const { getByTestId, rerender } = renderWithRouter(<TraceDiffGraph {...baseProps} />);
    expect(getByTestId('ui-find-input')).not.toHaveAttribute('suffix');

    rerender(
      <MemoryRouter>
        <TraceDiffGraph {...baseProps} uiFind="test uiFind" />
      </MemoryRouter>
    );
    expect(getByTestId('ui-find-input')).toHaveAttribute('suffix', '0');
  });

  it('shows match count when uiFind matches span data', () => {
    const traceID = '0123456789abcdef0123456789abcdef';
    const matchedTrace = {
      data: specToTrace({
        traceID,
        serviceName: 'svc',
        spans: [
          {
            spanID: '1111111111111111',
            name: 'GET /api',
            startTime: 1542666452979000,
            duration: 10000,
          },
        ],
      }),
      error: null,
      id: traceID,
      state: fetchedState.DONE,
    };

    renderWithRouter(<TraceDiffGraph a={matchedTrace} b={matchedTrace} uiFind="GET" />);
    expect(screen.getByTestId('ui-find-input')).toHaveAttribute('suffix', '1');
  });

  describe('default export (TraceDiffGraph wrapper)', () => {
    it('derives uiFind from the URL search params and passes it to the graph', () => {
      render(
        <MemoryRouter initialEntries={['/?uiFind=no-matching-span']}>
          <TraceDiffGraphDefault a={baseProps.a} b={baseProps.b} />
        </MemoryRouter>
      );
      // suffix is '0' (match count string) because uiFind is non-empty and matches no spans in the fixture
      expect(screen.getByTestId('ui-find-input')).toHaveAttribute('suffix', '0');
    });

    it('does not set suffix when URL has no uiFind param', () => {
      render(
        <MemoryRouter initialEntries={['/']}>
          <TraceDiffGraphDefault a={baseProps.a} b={baseProps.b} />
        </MemoryRouter>
      );
      expect(screen.getByTestId('ui-find-input')).not.toHaveAttribute('suffix');
    });
  });

  describe('empty state help button', () => {
    it('opens help link when config value exists', () => {
      const helpLink = 'https://example.com/help';

      getConfigValueSpy.mockReturnValue({ traceDiff: { helpLink } });

      const { getByTestId } = renderWithRouter(<TraceDiffGraph {...baseProps} a={undefined} b={undefined} />);
      const helpButton = getByTestId('learn-how-button');
      helpButton.click();

      expect(windowOpenSpy).toHaveBeenCalledWith(helpLink, expect.any(String));
    });

    it('does not open window when help link config is not set', () => {
      getConfigValueSpy.mockReturnValue({});

      const { getByTestId } = renderWithRouter(<TraceDiffGraph {...baseProps} a={undefined} b={undefined} />);
      const helpButton = getByTestId('learn-how-button');
      helpButton.click();

      expect(windowOpenSpy).not.toHaveBeenCalled();
    });
  });
});
