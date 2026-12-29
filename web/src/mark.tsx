const letter = 'M4 10H35L53.75 60 61 40H82L64 90H34Z';

/** The V with its dot, for the menu at the top. */
export function Mark() {
  return (
    <svg aria-hidden viewBox="4 7 88.5 83" className="h-[26px]">
      <path className="fill-plaster" d={letter} />
      <circle className="fill-call" cx="78.5" cy="21" r="14" />
    </svg>
  );
}

/** The same V, so large that it runs off the edge. `plain` is for behind text: softer, without the dot. */
export function LargeMark({ plain, className }: { plain?: boolean; className?: string }) {
  return (
    <svg aria-hidden viewBox="4 7 88.5 83.2" className={className}>
      <path className={plain ? 'fill-[#571735]' : 'fill-[#6b1a40]'} d={letter} />
      {!plain && <circle className="fill-call" cx="78.5" cy="21" r="14" />}
    </svg>
  );
}
