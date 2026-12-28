import { useId } from "react";

/** A lightweight, resolution-independent illustration for the companion. */
export function CircleArtwork() {
  const id = useId().replace(/:/g, "");
  const paint = (name: string) => `url(#${id}-${name})`;
  return (
    <svg className="circle-artwork" viewBox="0 0 420 260" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-halo`}>
          <stop stopColor="#438cff" stopOpacity=".48" />
          <stop offset="1" stopColor="#438cff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-rim`} x1="0" y1="1" x2="1" y2="0">
          <stop stopColor="#1972ff" /><stop offset=".32" stopColor="#76c8ff" />
          <stop offset=".55" stopColor="#34395c" /><stop offset=".78" stopColor="#ff843e" />
          <stop offset="1" stopColor="#ffe1a1" />
        </linearGradient>
        <radialGradient id={`${id}-core`} cx=".72" cy=".18" r=".85">
          <stop stopColor="#a75025" /><stop offset=".28" stopColor="#422826" />
          <stop offset=".58" stopColor="#111c34" /><stop offset=".86" stopColor="#102b62" />
          <stop offset="1" stopColor="#398dff" />
        </radialGradient>
      </defs>
      <ellipse cx="205" cy="140" rx="200" ry="120" fill={paint("halo")} />
      <g stroke="#a0bcff" strokeOpacity=".24">
        <ellipse cx="210" cy="132" rx="185" ry="80" transform="rotate(-15 210 132)" />
        <ellipse cx="210" cy="132" rx="166" ry="66" transform="rotate(-15 210 132)" />
      </g>
      <circle cx="210" cy="130" r="92" fill={paint("rim")} />
      <circle cx="210" cy="130" r="88" fill="#10172a" />
      <circle cx="210" cy="130" r="84" fill={paint("core")} />
      <path d="M129 151a84 84 0 0 0 150 31" stroke="#398dff" strokeWidth="2" strokeOpacity=".75" />
      <path d="M155 65a85 85 0 0 1 132 33" stroke="#ffb673" strokeWidth="2" strokeOpacity=".9" />
      <circle cx="58" cy="108" r="3" fill="#87b9ff" />
      <circle cx="355" cy="157" r="3" fill="#ffad6b" />
    </svg>
  );
}
