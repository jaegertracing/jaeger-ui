// Copyright (c) 2020 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

// Mutable object so individual tests can control the location without re-creating the mock.
const mockLocation = { search: '' };

vi.mock('../../../hooks/usePathAgnosticDecoration', async () => ({
  default: jest.fn(() => ({})),
}));

vi.mock('react-router-dom', () => ({
  useLocation: () => mockLocation,
}));

import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import _set from 'lodash/set';

import usePathAgnosticDecoration from '../../../hooks/usePathAgnosticDecoration';
import stringSupplant from '../../../utils/stringSupplant';
import { jaegerClient } from '../../../api/v3/client';
import { UnconnectedDetailsPanel as DetailsPanel } from './DetailsPanel';
import DefaultDetailsPanel from './DetailsPanel';

vi.mock('../../common/VerticalResizer', async () => {
  return mockDefault(({ onChange, position }) => (
    <button
      type="button"
      data-testid="vertical-resizer"
      data-position={position}
      onClick={() => onChange(0.6)}
    >
      Mock Resizer
    </button>
  ));
});

vi.mock('../../common/DetailsCard', async () => {
  return mockDefault(({ className, details, columnDefs }) => (
    <div data-testid="details-card" data-columns={JSON.stringify(columnDefs)} className={className}>
      {typeof details === 'string' ? details : JSON.stringify(details)}
    </div>
  ));
});

describe('<SidePanel>', () => {
  const service = 'test svc';
  const opString = 'test op';
  const props = {
    decorationSchema: {
      detailUrl: 'http://test.detail.url?someParam=#{service}',
      detailPath: 'test.detail.path',
      opDetailUrl: 'http://test.opDetail.url?someParam=#{service}&otherParam=#{operation}',
      opDetailPath: 'test.opDetail.path',
      name: 'Decorating #{service}',
    },
    decorationValue: 'test decorationValue',
    service,
  };
  // Service and operation names are URL-encoded where they are substituted.
  const supplantedUrl = 'http://test.detail.url?someParam=test%20svc';
  const supplantedOpUrl = 'http://test.opDetail.url?someParam=test%20svc&otherParam=test%20op';
  let fetchDecorationSpy;
  let promise;
  let res;
  let rej;

  beforeAll(() => {
    fetchDecorationSpy = jest.spyOn(jaegerClient, 'fetchDecoration').mockImplementation(() => {
      promise = new Promise((resolve, reject) => {
        res = resolve;
        rej = reject;
      });
      return promise;
    });
  });

  beforeEach(() => {
    fetchDecorationSpy.mockClear();
    jest.clearAllMocks();
  });

  describe('fetchDetails', () => {
    it('fetches correct details url, perferring op-scoped details, or does not fetch at all', () => {
      const component1 = render(<DetailsPanel {...props} operation={opString} />);
      expect(fetchDecorationSpy).toHaveBeenCalledWith(supplantedOpUrl, expect.any(AbortSignal));
      component1.unmount();
      fetchDecorationSpy.mockClear();

      const component2 = render(<DetailsPanel {...props} />);
      expect(fetchDecorationSpy).toHaveBeenCalledWith(supplantedUrl, expect.any(AbortSignal));
      component2.unmount();
      fetchDecorationSpy.mockClear();

      const component3 = render(
        <DetailsPanel
          service={service}
          decorationSchema={{
            name: 'Test without URLs',
          }}
        />
      );
      expect(fetchDecorationSpy).not.toHaveBeenCalled();
      component3.unmount();
    });
  });

  describe('render', () => {
    it('renders', () => {
      const { container } = render(<DetailsPanel {...props} />);

      expect(container.textContent).toContain(service);

      expect(container.textContent).toContain(`Decorating ${service}`);

      expect(container.textContent).toContain(props.decorationValue);
    });

    it('renders with operation', () => {
      const { container } = render(<DetailsPanel {...props} operation={opString} />);

      expect(container.textContent).toContain(service);
      expect(container.textContent).toContain(opString);
    });

    it('renders omitted array of operations', () => {
      const { container } = render(<DetailsPanel {...props} operation={['op0', 'op1']} />);

      expect(container.textContent).toContain(service);

      expect(container.textContent).not.toContain('op0');
      expect(container.textContent).not.toContain('op1');
    });

    it('renders with progressbar', () => {
      const progressbarText = 'stand-in progressbar';
      const progressbar = <div data-testid="test-progressbar">{progressbarText}</div>;
      const { container } = render(<DetailsPanel {...props} decorationProgressbar={progressbar} />);

      expect(screen.getByTestId('test-progressbar')).toBeInTheDocument();
      expect(screen.getByText(progressbarText)).toBeInTheDocument();

      expect(container.textContent).not.toContain(props.decorationValue);
    });

    it('renders while loading', () => {
      const { container } = render(<DetailsPanel {...props} />);
      expect(container.querySelector('.Ddg--DetailsPanel--LoadingWrapper')).toBeInTheDocument();
    });

    it('renders details', async () => {
      render(<DetailsPanel {...props} />);

      const detailsData = 'details string';
      const response = {};
      _set(response, props.decorationSchema.detailPath, detailsData);

      res(response);

      const detailsCard = await screen.findByTestId('details-card');
      expect(detailsCard).toBeInTheDocument();
      expect(detailsCard.textContent).toBe(detailsData);
    });

    it.each([undefined, opString])('passes configured columns for operation %s', async operation => {
      const decorationSchema = {
        ...props.decorationSchema,
        detailColumnDefPath: 'columns.#{service}',
        opDetailColumnDefPath: 'opColumns.#{service}.#{operation}',
      };
      const serviceColumns = [{ key: 'latency', label: 'Service latency' }];
      const operationColumns = [{ key: 'latency', label: 'Operation latency' }];
      const response = {};
      _set(response, decorationSchema.detailPath, [{ latency: 42 }]);
      _set(response, decorationSchema.opDetailPath, [{ latency: 17 }]);
      _set(response, stringSupplant(decorationSchema.detailColumnDefPath, { service }), serviceColumns);
      _set(
        response,
        stringSupplant(decorationSchema.opDetailColumnDefPath, { service, operation }),
        operationColumns
      );
      render(<DetailsPanel {...props} decorationSchema={decorationSchema} operation={operation} />);
      res(response);

      const detailsCard = await screen.findByTestId('details-card');
      expect(detailsCard).toHaveAttribute(
        'data-columns',
        JSON.stringify(operation ? operationColumns : serviceColumns)
      );
      expect(detailsCard).toHaveTextContent(JSON.stringify([{ latency: operation ? 17 : 42 }]));
      expect(detailsCard).not.toHaveClass('is-error');
    });

    it('uses default columns when the configured column path is absent', async () => {
      const decorationSchema = { ...props.decorationSchema, detailColumnDefPath: 'missing.columns' };
      render(<DetailsPanel {...props} decorationSchema={decorationSchema} />);
      res(_set({}, decorationSchema.detailPath, [{ latency: 42 }]));

      const detailsCard = await screen.findByTestId('details-card');
      expect(detailsCard).toHaveAttribute('data-columns', '[]');
      expect(detailsCard).toHaveTextContent(JSON.stringify([{ latency: 42 }]));
      expect(detailsCard).not.toHaveClass('is-error');
    });

    it('renders a detail request rejected with a plain string', async () => {
      render(<DetailsPanel {...props} />);
      rej('Connection closed');

      const detailsCard = await screen.findByTestId('details-card');
      expect(detailsCard).toHaveClass('is-error');
      expect(detailsCard).toHaveTextContent('Unable to fetch decoration: Connection closed');
    });

    it('renders details error', async () => {
      render(<DetailsPanel {...props} />);

      rej(new Error('fetch error'));

      const detailsCard = await screen.findByTestId('details-card');
      expect(detailsCard).toBeInTheDocument();
      expect(detailsCard).toHaveClass('is-error');
      expect(detailsCard.textContent).toContain('Unable to fetch decoration: fetch error');
    });

    it('renders detailLink', () => {
      const schemaWithLink = {
        ...props.decorationSchema,
        detailLink: 'test details link',
      };
      render(<DetailsPanel {...props} decorationSchema={schemaWithLink} />);

      const link = screen.getByRole('link', { name: 'More info in a new window' });
      expect(link).toHaveAttribute('href', schemaWithLink.detailLink);
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noreferrer noopener');
    });

    it('encodes the service and operation in detailLink (#4768)', () => {
      const schemaWithLink = {
        ...props.decorationSchema,
        detailLink: 'http://test.link?service=#{service}&operation=#{operation}',
      };
      render(<DetailsPanel {...props} decorationSchema={schemaWithLink} operation="GET /a?b=1&c=2" />);

      expect(screen.getByRole('link')).toHaveAttribute(
        'href',
        'http://test.link?service=test%20svc&operation=GET%20%2Fa%3Fb%3D1%26c%3D2'
      );
    });

    it('reads details and columns for a service whose name contains dots (#4768)', async () => {
      const dottedService = 'payment.svc';
      const decorationSchema = {
        ...props.decorationSchema,
        detailPath: 'details.#{service}',
        detailColumnDefPath: 'columns.#{service}',
      };
      const columns = [{ key: 'latency', label: 'Latency' }];
      render(<DetailsPanel {...props} service={dottedService} decorationSchema={decorationSchema} />);
      res({ details: { [dottedService]: [{ latency: 42 }] }, columns: { [dottedService]: columns } });

      const detailsCard = await screen.findByTestId('details-card');
      expect(detailsCard).not.toHaveClass('is-error');
      expect(detailsCard).toHaveTextContent(JSON.stringify([{ latency: 42 }]));
      expect(detailsCard).toHaveAttribute('data-columns', JSON.stringify(columns));
    });

    it.each([
      ['a key named by the whole path', { 'details.all': [{ latency: 42 }] }],
      ['nested keys', { details: { all: [{ latency: 42 }] } }],
    ])('reads a dotted detailPath from %s', async (_, response) => {
      const decorationSchema = { ...props.decorationSchema, detailPath: 'details.all' };
      render(<DetailsPanel {...props} decorationSchema={decorationSchema} />);
      res(response);

      const detailsCard = await screen.findByTestId('details-card');
      expect(detailsCard).not.toHaveClass('is-error');
      expect(detailsCard).toHaveTextContent(JSON.stringify([{ latency: 42 }]));
    });

    it('renders details path not found error', async () => {
      render(<DetailsPanel {...props} />);

      const response = { someOtherData: 'value' };

      res(response);

      const detailsCard = await screen.findByTestId('details-card');
      expect(detailsCard).toBeInTheDocument();
      expect(detailsCard).toHaveClass('is-error');
      expect(detailsCard.textContent).toContain(
        `\`${props.decorationSchema.detailPath}\` not found in response`
      );
    });
  });

  describe('componentDidMount', () => {
    it('fetches details', () => {
      expect(fetchDecorationSpy).not.toHaveBeenCalled();

      render(<DetailsPanel {...props} />);
      expect(fetchDecorationSpy).toHaveBeenCalled();
      expect(fetchDecorationSpy).toHaveBeenLastCalledWith(supplantedUrl, expect.any(AbortSignal));
    });
  });

  describe('componentDidUpdate', () => {
    it('fetches details and clears relevant state if decorationSchema changes', async () => {
      const { rerender } = render(<DetailsPanel {...props} />);
      expect(fetchDecorationSpy).toHaveBeenCalledTimes(1);

      fetchDecorationSpy.mockClear();

      const detailUrl = 'http://new.schema.detailsUrl?service=#{service}';
      const newSchema = {
        ...props.decorationSchema,
        detailUrl,
      };

      rerender(<DetailsPanel {...props} decorationSchema={newSchema} />);

      expect(fetchDecorationSpy).toHaveBeenCalledTimes(1);
      expect(fetchDecorationSpy).toHaveBeenLastCalledWith(
        'http://new.schema.detailsUrl?service=test%20svc',
        expect.any(AbortSignal)
      );
    });

    it('fetches details and clears relevant state if operation changes', () => {
      const { rerender } = render(<DetailsPanel {...props} />);
      expect(fetchDecorationSpy).toHaveBeenCalledTimes(1);

      fetchDecorationSpy.mockClear();

      rerender(<DetailsPanel {...props} operation={opString} />);

      expect(fetchDecorationSpy).toHaveBeenCalledTimes(1);
      expect(fetchDecorationSpy).toHaveBeenLastCalledWith(supplantedOpUrl, expect.any(AbortSignal));
    });

    it('fetches details and clears relevant state if service changes', () => {
      const { rerender } = render(<DetailsPanel {...props} />);
      expect(fetchDecorationSpy).toHaveBeenCalledTimes(1);

      fetchDecorationSpy.mockClear();

      const newService = 'different test service';
      rerender(<DetailsPanel {...props} service={newService} />);

      expect(fetchDecorationSpy).toHaveBeenCalledTimes(1);
      expect(fetchDecorationSpy).toHaveBeenLastCalledWith(
        'http://test.detail.url?someParam=different%20test%20service',
        expect.any(AbortSignal)
      );
    });

    it('does nothing if decorationSchema, operation, and service are unchanged', () => {
      const { rerender } = render(<DetailsPanel {...props} />);
      expect(fetchDecorationSpy).toHaveBeenCalledTimes(1);

      fetchDecorationSpy.mockClear();

      rerender(<DetailsPanel {...props} decorationValue={`not_${props.decorationValue}`} />);

      expect(fetchDecorationSpy).not.toHaveBeenCalled();
    });

    it('ignores stale detail responses when service changes before the earlier request resolves', async () => {
      const createDeferred = () => {
        let resolve;
        let reject;
        const p = new Promise((r, rj) => {
          resolve = r;
          reject = rj;
        });
        return { promise: p, resolve, reject };
      };
      const reqA = createDeferred();
      const reqB = createDeferred();
      fetchDecorationSpy
        .mockImplementationOnce(() => reqA.promise)
        .mockImplementationOnce(() => reqB.promise);

      const { rerender, container } = render(<DetailsPanel {...props} service="service-a" />);
      const signalA = fetchDecorationSpy.mock.calls[0][1];
      expect(signalA.aborted).toBe(false);

      rerender(<DetailsPanel {...props} service="service-b" />);
      const signalB = fetchDecorationSpy.mock.calls[1][1];
      expect(signalA.aborted).toBe(true);
      expect(signalB.aborted).toBe(false);

      await act(async () => {
        reqB.resolve(_set({}, props.decorationSchema.detailPath, 'details-for-b'));
      });
      expect(screen.getByTestId('details-card')).toHaveTextContent('details-for-b');
      expect(container.querySelector('.Ddg--DetailsPanel--LoadingWrapper')).not.toBeInTheDocument();

      await act(async () => {
        reqA.resolve(_set({}, props.decorationSchema.detailPath, 'stale-details-for-a'));
      });

      expect(screen.getByTestId('details-card')).toHaveTextContent('details-for-b');
      expect(screen.queryByText('stale-details-for-a')).not.toBeInTheDocument();
      expect(container.querySelector('.Ddg--DetailsPanel--LoadingWrapper')).not.toBeInTheDocument();
    });

    it('ignores stale detail errors when service changes before the earlier request rejects', async () => {
      const createDeferred = () => {
        let resolve;
        let reject;
        const p = new Promise((r, rj) => {
          resolve = r;
          reject = rj;
        });
        return { promise: p, resolve, reject };
      };
      const reqA = createDeferred();
      const reqB = createDeferred();
      fetchDecorationSpy
        .mockImplementationOnce(() => reqA.promise)
        .mockImplementationOnce(() => reqB.promise);

      const { rerender } = render(<DetailsPanel {...props} service="service-a" />);
      rerender(<DetailsPanel {...props} service="service-b" />);

      await act(async () => {
        reqB.resolve(_set({}, props.decorationSchema.detailPath, 'details-for-b'));
      });
      expect(screen.getByTestId('details-card')).toHaveTextContent('details-for-b');

      await act(async () => {
        reqA.reject(new Error('stale network failure'));
      });

      expect(screen.getByTestId('details-card')).toHaveTextContent('details-for-b');
      expect(screen.getByTestId('details-card')).not.toHaveClass('is-error');
    });

    it('ignores stale detail responses when operation changes within the same service', async () => {
      const createDeferred = () => {
        let resolve;
        let reject;
        const p = new Promise((r, rj) => {
          resolve = r;
          reject = rj;
        });
        return { promise: p, resolve, reject };
      };
      const reqOp1 = createDeferred();
      const reqOp2 = createDeferred();
      fetchDecorationSpy
        .mockImplementationOnce(() => reqOp1.promise)
        .mockImplementationOnce(() => reqOp2.promise);

      const { rerender } = render(<DetailsPanel {...props} operation="op-1" />);
      rerender(<DetailsPanel {...props} operation="op-2" />);

      await act(async () => {
        reqOp2.resolve(_set({}, props.decorationSchema.opDetailPath, 'details-for-op-2'));
      });
      await act(async () => {
        reqOp1.resolve(_set({}, props.decorationSchema.opDetailPath, 'stale-details-for-op-1'));
      });

      expect(screen.getByTestId('details-card')).toHaveTextContent('details-for-op-2');
      expect(screen.queryByText('stale-details-for-op-1')).not.toBeInTheDocument();
    });

    it('ignores stale responses when decorationSchema changes or detailUrl is removed', async () => {
      const createDeferred = () => {
        let resolve;
        let reject;
        const p = new Promise((r, rj) => {
          resolve = r;
          reject = rj;
        });
        return { promise: p, resolve, reject };
      };
      const reqOld = createDeferred();
      const reqNew = createDeferred();
      fetchDecorationSpy
        .mockImplementationOnce(() => reqOld.promise)
        .mockImplementationOnce(() => reqNew.promise);

      const { rerender } = render(<DetailsPanel {...props} />);
      const newSchema = {
        ...props.decorationSchema,
        detailUrl: 'http://new.schema.url?service=#{service}',
      };
      rerender(<DetailsPanel {...props} decorationSchema={newSchema} />);

      await act(async () => {
        reqNew.resolve(_set({}, newSchema.detailPath, 'details-for-new-schema'));
      });
      await act(async () => {
        reqOld.resolve(_set({}, props.decorationSchema.detailPath, 'stale-old-schema'));
      });

      expect(screen.getByTestId('details-card')).toHaveTextContent('details-for-new-schema');

      const reqBeforeDisable = createDeferred();
      fetchDecorationSpy.mockImplementationOnce(() => reqBeforeDisable.promise);
      rerender(
        <DetailsPanel {...props} decorationSchema={{ ...props.decorationSchema, detailUrl: undefined }} />
      );
      rerender(<DetailsPanel {...props} />);
      const signalBeforeDisable = fetchDecorationSpy.mock.calls[2][1];
      rerender(<DetailsPanel {...props} decorationSchema={{ name: 'Disabled details' }} />);
      expect(signalBeforeDisable.aborted).toBe(true);

      await act(async () => {
        reqBeforeDisable.resolve(_set({}, props.decorationSchema.detailPath, 'should-not-appear'));
      });
      expect(screen.queryByTestId('details-card')).not.toBeInTheDocument();
    });

    it('handles rapid A -> B -> A selection changes and displays active request errors', async () => {
      const createDeferred = () => {
        let resolve;
        let reject;
        const p = new Promise((r, rj) => {
          resolve = r;
          reject = rj;
        });
        return { promise: p, resolve, reject };
      };
      const reqA1 = createDeferred();
      const reqB = createDeferred();
      const reqA2 = createDeferred();
      fetchDecorationSpy
        .mockImplementationOnce(() => reqA1.promise)
        .mockImplementationOnce(() => reqB.promise)
        .mockImplementationOnce(() => reqA2.promise);

      const { rerender } = render(<DetailsPanel {...props} service="service-a" />);
      rerender(<DetailsPanel {...props} service="service-b" />);
      rerender(<DetailsPanel {...props} service="service-a" />);

      await act(async () => {
        reqA2.resolve(_set({}, props.decorationSchema.detailPath, 'fresh-details-for-a'));
      });
      await act(async () => {
        reqB.resolve(_set({}, props.decorationSchema.detailPath, 'stale-details-for-b'));
        reqA1.reject(new Error('stale failure from first A'));
      });

      expect(screen.getByTestId('details-card')).toHaveTextContent('fresh-details-for-a');
      expect(screen.getByTestId('details-card')).not.toHaveClass('is-error');

      // Legitimate failure on a new active selection is still displayed
      const reqC = createDeferred();
      fetchDecorationSpy.mockImplementationOnce(() => reqC.promise);
      rerender(<DetailsPanel {...props} service="service-c" />);
      await act(async () => {
        reqC.reject(new Error('active failure'));
      });
      expect(screen.getByTestId('details-card')).toHaveClass('is-error');
      expect(screen.getByTestId('details-card')).toHaveTextContent(
        'Unable to fetch decoration: active failure'
      );
    });

    it('aborts in-flight decoration request on unmount', async () => {
      const createDeferred = () => {
        let resolve;
        let reject;
        const p = new Promise((r, rj) => {
          resolve = r;
          reject = rj;
        });
        return { promise: p, resolve, reject };
      };
      const req = createDeferred();
      fetchDecorationSpy.mockImplementationOnce(() => req.promise);

      const { unmount } = render(<DetailsPanel {...props} service="service-a" />);
      const signal = fetchDecorationSpy.mock.calls[0][1];
      expect(signal.aborted).toBe(false);

      unmount();
      expect(signal.aborted).toBe(true);

      await act(async () => {
        req.resolve(_set({}, props.decorationSchema.detailPath, 'after-unmount'));
      });
    });
  });

  describe('onResize', () => {
    it('updates state', () => {
      const { container } = render(<DetailsPanel {...props} />);

      // Assert the declared width rather than the computed one: jsdom resolves vw units
      // against its own window width, which would make the assertion depend on that width.
      expect(container.querySelector('.Ddg--DetailsPanel').style.width).toBe('30vw');

      const resizer = screen.getByTestId('vertical-resizer');
      fireEvent.click(resizer);

      expect(container.querySelector('.Ddg--DetailsPanel').style.width).toBe('60vw');
    });
  });

  describe('DetailsPanelWithLocation (default export)', () => {
    const wrapperProps = {
      decorationSchema: { name: 'Wrapper Test Schema' },
      service: 'wrapper-test-svc',
      operation: 'wrapper-op',
    };

    beforeEach(() => {
      usePathAgnosticDecoration.mockClear();
      usePathAgnosticDecoration.mockReturnValue({});
    });

    it.each([17, 'Unable to fetch decoration: offline'])(
      'renders the query decoration: %s',
      decorationValue => {
        usePathAgnosticDecoration.mockReturnValue({
          decorationID: 'some-id',
          decorationValue,
          decorationProgressbar:
            typeof decorationValue === 'number' ? (
              <span data-testid="circular-progress-bar">{decorationValue}</span>
            ) : undefined,
        });
        render(<DefaultDetailsPanel {...wrapperProps} />);
        if (typeof decorationValue === 'number') {
          expect(screen.getByTestId('circular-progress-bar')).toHaveTextContent('17');
        } else {
          expect(screen.getByText(decorationValue)).toBeInTheDocument();
        }
      }
    );

    it('injects search from useLocation() into the decoration hook', () => {
      mockLocation.search = '?decoration=my-decoration-id';
      render(<DefaultDetailsPanel {...wrapperProps} />);
      expect(usePathAgnosticDecoration).toHaveBeenCalledWith(
        expect.objectContaining({
          service: wrapperProps.service,
          operation: wrapperProps.operation,
          search: '?decoration=my-decoration-id',
        })
      );
    });
  });
});
