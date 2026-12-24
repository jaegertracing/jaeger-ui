// Copyright (c) 2019 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import { select, Selection } from 'd3-selection';
import {
  zoom as d3Zoom,
  zoomTransform as getTransform,
  ZoomTransform as ZoomTransform_,
  ZoomBehavior,
  zoomIdentity,
} from 'd3-zoom';

import {
  constrainZoom,
  DEFAULT_SCALE_EXTENT,
  DEFAULT_ZOOM_FIT_OPTIONS,
  getOpeningTransform,
  getScaleExtent,
  getZoomAttr,
  getZoomStyle,
  TOpeningPoint,
  TZoomFitOptions,
} from './utils';

export { zoomIdentity } from 'd3-zoom';

export type ZoomTransform = ZoomTransform_;

type TUpdateCallback = (xform: ZoomTransform) => void;

type TSize = { height: number; width: number };

type TZoomProps = {
  x: number;
  y: number;
  k: number;
  contentHeight: number;
  contentWidth: number;
  viewAll: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  viewportHeight: number;
  viewportWidth: number;
};

export default class ZoomManager {
  static getZoomAttr(zoomTransform: ZoomTransform): string {
    return getZoomAttr(zoomTransform);
  }

  static getZoomStyle(zoomTransform: ZoomTransform): React.CSSProperties {
    return getZoomStyle(zoomTransform);
  }

  private elem: Element | null = null;
  private contentSize: TSize | null = null;
  private openingPoint: TOpeningPoint | undefined;
  private selection: Selection<Element, unknown, null, undefined> | null = null;
  private readonly updateCallback: TUpdateCallback;
  private readonly fitOptions: TZoomFitOptions;
  private readonly zoom: ZoomBehavior<Element, unknown>;
  private currentTransform: ZoomTransform = zoomIdentity;

  constructor(updateCallback: TUpdateCallback, fitOptions: Partial<TZoomFitOptions> = {}) {
    this.updateCallback = updateCallback;
    this.fitOptions = { ...DEFAULT_ZOOM_FIT_OPTIONS, ...fitOptions };
    this.zoom = d3Zoom<Element, unknown>()
      .scaleExtent(DEFAULT_SCALE_EXTENT)
      .constrain(this.constrainZoom)
      .on('zoom', this.onZoomed);
  }

  public setElement(elem: Element) {
    const isSameElement = elem === this.elem;
    if (isSameElement && this.selection) {
      return;
    }
    this.elem = elem;
    this.selection = select(elem);
    this.selection.call(this.zoom);
    this.setExtent();
    if (isSameElement) {
      this.zoom.transform(this.selection, this.currentTransform);
    } else {
      this.resetZoom();
    }
  }

  // The point does not move the graph until the zoom is reset, which setContentSize() does, so a caller
  // sets the point of a new layout before its content size.
  public setOpeningPoint(openingPoint: TOpeningPoint | undefined) {
    this.openingPoint = openingPoint;
  }

  public setContentSize(size: TSize) {
    if (
      !this.contentSize ||
      this.contentSize.height !== size.height ||
      this.contentSize.width !== size.width
    ) {
      this.contentSize = size;
    }
    this.setExtent();
    this.resetZoom();
  }

  public dispose() {
    if (this.selection) {
      this.selection.on('.zoom', null);
    }
    // Retain the element, content size and transform so an effect reconnect can restore the same viewport.
    this.selection = null;
  }

  public getTransform = () => this.currentTransform;

  public zoomIn = () => {
    const selection = this.selection;
    if (!selection) {
      this.updateCallback(zoomIdentity);
      return;
    }
    this.zoom.scaleBy(selection, 1.2);
  };

  public zoomOut = () => {
    const selection = this.selection;
    if (!selection) {
      this.updateCallback(zoomIdentity);
      return;
    }
    this.zoom.scaleBy(selection, 0.8);
  };

  public resetZoom = () => {
    const elem = this.elem;
    const selection = this.selection;
    const size = this.contentSize;
    if (!elem || !selection || !size) {
      this.currentTransform = zoomIdentity;
      if (elem && selection) {
        this.zoom.transform(selection, this.currentTransform);
      } else {
        this.updateCallback(this.currentTransform);
      }
      return;
    }
    const { clientHeight: viewHeight, clientWidth: viewWidth } = elem;
    this.currentTransform = getOpeningTransform(
      size.width,
      size.height,
      viewWidth,
      viewHeight,
      this.fitOptions,
      this.openingPoint
    );
    this.zoom.transform(selection, this.currentTransform);
    this.updateCallback(this.currentTransform);
  };

  public getProps(): TZoomProps {
    const { x, y, k } = this.currentTransform;
    const { height: contentHeight = 1, width: contentWidth = 1 } = this.contentSize || {};
    const { clientHeight: viewportHeight = 1, clientWidth: viewportWidth = 1 } = this.elem || {};
    return {
      contentHeight,
      contentWidth,
      k,
      viewportHeight,
      viewportWidth,
      x,
      y,
      viewAll: this.resetZoom,
      zoomIn: this.zoomIn,
      zoomOut: this.zoomOut,
    };
  }

  private setExtent() {
    const elem = this.elem;
    const size = this.contentSize;
    if (!elem || !size) {
      return;
    }
    const { clientHeight: viewHeight, clientWidth: viewWidth } = elem;
    const scaleExtent = getScaleExtent(size.width, size.height, viewWidth, viewHeight, this.fitOptions);
    this.zoom.scaleExtent(scaleExtent);
  }

  private onZoomed = () => {
    if (!this.elem) {
      return;
    }
    this.currentTransform = getTransform(this.elem);
    this.updateCallback(this.currentTransform);
  };

  private constrainZoom = (transform: ZoomTransform, extent: [[number, number], [number, number]]) => {
    if (!this.contentSize) {
      return transform;
    }
    const { height, width } = this.contentSize;
    const [, [vw, vh]] = extent;
    return constrainZoom(transform, width, height, vw, vh, this.fitOptions);
  };
}
