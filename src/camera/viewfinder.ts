// Where the on-screen target box falls in the camera picture, and reading its pixels.

import type { Pixels, Rect } from '../analysis';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ViewGeometry {
  /** The video element on screen. */
  view: DOMRect;
  /** The part of the video frame that's visible (object-fit: cover crops it). */
  visible: Box;
  /** The area analysed: the target box, inset to stay inside its corner brackets. */
  roi: Box;
  /** The whole target box. */
  target: Rect;
}

/** Map the on-screen target into video pixel coordinates (the video is object-fit: cover). */
export function viewGeometry(video: HTMLVideoElement, target: Element): ViewGeometry {
  const vw = video.videoWidth, vh = video.videoHeight;
  const view = video.getBoundingClientRect();
  const scale = Math.max(view.width / vw, view.height / vh);
  const visW = view.width / scale, visH = view.height / scale;
  const visible = { x: (vw - visW) / 2, y: (vh - visH) / 2, w: visW, h: visH };
  const rr = target.getBoundingClientRect();
  const inset = 0.1 * rr.width;
  const toVideo = (px: number, py: number) => ({ x: visible.x + (px - view.left) / scale, y: visible.y + (py - view.top) / scale });
  const a = toVideo(rr.left + inset, rr.top + inset);
  const b = toVideo(rr.right - inset, rr.bottom - inset);
  const t0 = toVideo(rr.left, rr.top);
  const t1 = toVideo(rr.right, rr.bottom);
  return { view, visible, roi: { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y }, target: { x0: t0.x, y0: t0.y, x1: t1.x, y1: t1.y } };
}

// The box is analysed at (up to) camera resolution: downsampling first would
// blend denim's white weft into every pixel before it can be set aside.
const BOX_MAX = 240;
const BOX_MIN = 48;
/** The surroundings only need a rough look. */
const SCENE_W = 96;

export interface BoxFrame {
  pixels: Pixels;
  /** The box is square: side × side pixels. */
  side: number;
  geometry: ViewGeometry;
}

export interface SceneFrame {
  pixels: Pixels;
  w: number;
  h: number;
  /** The target and a margin around it, to leave out. */
  exclude: Rect;
}

function canvas2d(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas unavailable');
  return [c, ctx];
}

/** Grabs pixels from the live video: the target box, and the scene around it. */
export class FrameSampler {
  private readonly video: HTMLVideoElement;
  private readonly target: Element;
  private readonly box = canvas2d();
  private readonly scene = canvas2d();

  constructor(video: HTMLVideoElement, target: Element) {
    this.video = video;
    this.target = target;
  }

  /** The target box's pixels, or null if the video isn't showing yet. */
  sampleBox(): BoxFrame | null {
    const v = this.video;
    if (v.readyState < 2 || !v.videoWidth) return null;
    const geometry = viewGeometry(v, this.target);
    const { roi } = geometry;
    if (roi.w < 4 || roi.h < 4) return null;
    const side = Math.round(Math.min(BOX_MAX, Math.max(BOX_MIN, Math.min(roi.w, roi.h))));
    const [c, ctx] = this.box;
    if (c.width !== side) {
      c.width = c.height = side;
      ctx.imageSmoothingQuality = 'high';
    }
    ctx.drawImage(v, roi.x, roi.y, roi.w, roi.h, 0, 0, side, side);
    return { pixels: ctx.getImageData(0, 0, side, side).data, side, geometry };
  }

  /** A small copy of the visible picture, with the target (plus a margin) marked to leave out. */
  sampleScene(g: ViewGeometry): SceneFrame {
    const h = Math.max(8, Math.round((SCENE_W * g.visible.h) / g.visible.w));
    const [c, ctx] = this.scene;
    if (c.width !== SCENE_W || c.height !== h) {
      c.width = SCENE_W;
      c.height = h;
    }
    ctx.drawImage(this.video, g.visible.x, g.visible.y, g.visible.w, g.visible.h, 0, 0, SCENE_W, h);
    const k = SCENE_W / g.visible.w;
    const pad = 0.25 * (g.target.x1 - g.target.x0);
    const exclude = {
      x0: Math.floor((g.target.x0 - pad - g.visible.x) * k), x1: Math.ceil((g.target.x1 + pad - g.visible.x) * k),
      y0: Math.floor((g.target.y0 - pad - g.visible.y) * k), y1: Math.ceil((g.target.y1 + pad - g.visible.y) * k),
    };
    return { pixels: ctx.getImageData(0, 0, SCENE_W, h).data, w: SCENE_W, h, exclude };
  }
}
