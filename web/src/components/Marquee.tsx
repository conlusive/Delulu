/** A slow ticker of words under the first screen; the second copy is hidden from assistive tech. */
export function Marquee({ words }: { words: string[] }) {
  const track = (hidden: boolean) => (
    <ul aria-hidden={hidden || undefined} className="flex shrink-0 items-center">
      {words.map((word, index) => (
        <li
          key={index}
          className={`display shrink-0 whitespace-nowrap px-6 text-4xl sm:text-6xl ${index % 2 ? "outline" : ""}`}
        >
          {word}
          <span aria-hidden className="pl-12 text-accent">
            ✦
          </span>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="overflow-hidden border-y border-line py-5">
      <div className="marquee">
        {track(false)}
        {track(true)}
      </div>
    </div>
  );
}
