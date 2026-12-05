// Calls `onFrame` for new video frames, at most every `minIntervalMs`, until `alive()` turns false.

export function runFrameLoop(video: HTMLVideoElement, alive: () => boolean, onFrame: () => void, minIntervalMs: number): void {
  let last = -Infinity;
  const tick = (now: number) => {
    if (now - last < minIntervalMs) return;
    last = now;
    onFrame();
  };
  if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
    const step = (now: number) => {
      if (!alive()) return;
      tick(now);
      video.requestVideoFrameCallback(step);
    };
    video.requestVideoFrameCallback(step);
  } else {
    const step = (now: number) => {
      if (!alive()) return;
      tick(now);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}
