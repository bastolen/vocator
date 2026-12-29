/** What the server refuses, and what the screen already says before someone chooses a file. */
export const pictureLimits = {
  bytes: 10 * 1024 * 1024,
  /** Enough for the largest photo of a phone. All frames of an animation count together. */
  pixels: 50_000_000,
  frames: 1000,
  /** Wider pictures become this wide. */
  width: 1800,
};

/** The same picture with a play button in it, for a video. */
export const playPath = (path: string) => path.replace(/\.\w+$/, '-play.jpg');

/** How many pictures are on one page of the list. */
export const picturesPerPage = 20;
