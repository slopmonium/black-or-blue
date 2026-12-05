/** A tint in log-opponent chromaticity (see color.ts). */
export interface Tint {
  /** ln R − ln G: red ↔ green. */
  rg: number;
  /** ln B − (ln R + ln G) / 2: blue ↔ yellow; > 0 is bluer than neutral. */
  yb: number;
}

/** An 8-bit sRGB colour. */
export type Rgb8 = [r: number, g: number, b: number];

/** RGBA pixels, as from ImageData.data. */
export type Pixels = ArrayLike<number>;

/** The two answers the black/blue boundary chooses between. */
export type Label = 'black' | 'blue';

/** The final answer: black, blue, or some other colour. */
export type Verdict = Label | 'neither';
