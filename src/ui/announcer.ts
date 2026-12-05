// Screen readers: announce an answer only once it has been stable for a moment,
// not on every frame.

const STABLE_MS = 1200;

export class Announcer {
  private readonly region: HTMLElement;
  private key: string | null = null;
  private since = 0;
  private spoken: string | null = null;

  constructor(liveRegion: HTMLElement) {
    this.region = liveRegion;
  }

  /** `key` identifies the answer (e.g. "blue:high"); `text` is what to say. */
  update(key: string, text: string, now = performance.now()): void {
    if (key !== this.key) {
      this.key = key;
      this.since = now;
    } else if (now - this.since > STABLE_MS && this.spoken !== key) {
      this.spoken = key;
      this.region.textContent = text;
    }
  }
}
