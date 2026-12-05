/** Show a short message to the user. Features report through this instead of touching the UI. */
export type Notify = (message: string, durationMs?: number) => void;
