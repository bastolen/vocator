/** What the server refuses, and what the screen already says before someone chooses a file. */
export const pictureLimits = {
  bytes: 10 * 1024 * 1024,
  /** Enough for the largest photo of a phone. All frames of an animation count together. */
  pixels: 50_000_000,
  frames: 1000,
  /** Wider pictures become this wide. */
  width: 1800,
};

/** A PDF stays as it is, so it only has a size. In bytes. */
export const pdfBytes = 20 * 1024 * 1024;

/** How many files are on one page of the library, and of the window to choose one. */
export const filesPerPage = 20;
