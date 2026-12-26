/* Behind the headline: the fine engraving of cheques and share certificates, and papers on their way in. */
const curve = (points: number, at: (n: number) => [number, number]) =>
  "M" + Array.from({ length: points + 1 }, (_, n) => at(n / points).map((v) => v.toFixed(1)).join(" ")).join("L");

const WAVES = Array.from({ length: 26 }, (_, line) =>
  curve(180, (t) => {
    const angle = t * 6 * Math.PI;
    const spread = (line - 12.5) / 12.5;
    return [t * 2160, 250 + 90 * Math.sin(angle) + spread * (70 + 55 * Math.cos(2 * angle)) + 26 * Math.sin(3 * angle + line / 4)];
  }),
);
const ROSETTE = Array.from({ length: 9 }, (_, ring) =>
  curve(420, (t) => {
    const angle = t * 2 * Math.PI;
    const radius = 330 + ring * 13 + 58 * Math.sin(12 * angle + (ring * Math.PI) / 9);
    return [radius * Math.cos(angle), radius * Math.sin(angle)];
  }),
);
const tint = (n: number) => (n % 9 === 4 ? "stroke-canary/45" : n % 9 === 8 ? "stroke-pink/45" : "stroke-white/20");

/* Farther papers are smaller and fainter. Those behind the text stay faint. */
const PAPERS = [
  { picture: "scan", look: "top-[9%] left-[18%] w-16 rotate-18 opacity-15 blur-[2px]" },
  { picture: "pdf", look: "top-[42%] left-[1%] w-20 -rotate-14 opacity-25 blur-[2px]" },
  { picture: "challan", look: "top-[5%] left-[34%] w-28 rotate-11 opacity-25 blur-[1px]" },
  { picture: "bundle", look: "top-[79%] left-[29%] w-28 -rotate-9 opacity-35 blur-[1px]" },
  { picture: "scan", look: "top-[2%] left-[78%] w-20 -rotate-12 opacity-40 blur-[1px]" },
  { picture: "bundle", look: "top-[33%] left-[41%] w-32 -rotate-9 opacity-50" },
  { picture: "pdf", look: "top-[26%] left-[91%] w-40 rotate-13 opacity-60" },
];

export const Backdrop = ({ papers = true }: { papers?: boolean }) => (
  <div aria-hidden className="absolute inset-x-0 top-0 -z-10 h-[max(100dvh,62rem)] overflow-hidden mask-b-from-75% lg:h-[max(100dvh,44rem)]">
    <svg viewBox="0 0 2160 500" className="absolute bottom-0 left-0 w-[150%] min-w-[96rem] fill-none">
      {WAVES.map((d, n) => <path key={n} d={d} className={tint(n)} />)}
    </svg>
    <svg viewBox="-500 -500 1000 1000" className="absolute top-1/2 left-[72%] w-[64rem] max-w-none -translate-1/2 fill-none">
      {ROSETTE.map((d, n) => <path key={n} d={d} className={tint(n)} />)}
    </svg>
    {papers && PAPERS.map(({ picture, look }) => (
      <img key={look} src={`/sample-${picture}.webp`} alt="" className={`absolute shadow-paper max-lg:opacity-15! ${look}`} />
    ))}
  </div>
);
