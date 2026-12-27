import { useId } from "react";

export function CircleArtwork() {
  const id = useId().replace(/:/g, "");
  const fill = (name: string) => `url(#${id}-${name})`;
  return (
    <svg className="circle-artwork" viewBox="0 0 420 260" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-mint`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#dce9bc" /><stop offset="1" stopColor="#83aa83" />
        </linearGradient>
        <linearGradient id={`${id}-peach`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#ffc59e" /><stop offset="1" stopColor="#e37c62" />
        </linearGradient>
        <linearGradient id={`${id}-gold`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#f9e1a2" /><stop offset="1" stopColor="#c69d5c" />
        </linearGradient>
        <linearGradient id={`${id}-skin`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#f7c29c" /><stop offset="1" stopColor="#b66e51" />
        </linearGradient>
      </defs>
      <g stroke="#a5c4a3" opacity=".42">
        <ellipse cx="218" cy="134" rx="198" ry="99" transform="rotate(-15 218 134)" />
        <ellipse cx="218" cy="134" rx="178" ry="84" transform="rotate(-15 218 134)" />
        <path d="M20 197C115 234 320 230 409 145" />
      </g>
      <circle cx="340" cy="35" r="4" fill="#f6cb93" />
      <path d="M54 62v16m-8-8h16M377 91v12m-6-6h12" stroke="#f5d3a2" strokeWidth="2" strokeLinecap="round" />
      <g transform="translate(40 66) rotate(-12 68 88)">
        <path d="M0 166V69a68 68 0 0 1 136 0v97z" fill={fill("peach")} />
        <path d="M9 166v-96a59 59 0 0 1 118 0v96" stroke="#ffe1c2" opacity=".65" />
        <path d="M19 165c3-37 18-52 49-52s46 15 50 52" fill="#a74f45" />
        <ellipse cx="68" cy="86" rx="24" ry="29" fill="#87503d" />
        <path d="M44 85c-4-30 15-38 26-36 24 3 28 18 23 39-7-7-13-20-17-26-8 12-19 18-32 23" fill="#52382f" />
      </g>
      <g transform="translate(139 21) rotate(3 76 105)">
        <path d="M0 209V76a76 76 0 0 1 152 0v133z" fill={fill("mint")} />
        <path d="M10 208V77a66 66 0 0 1 132 0v131" stroke="#eff5d6" opacity=".7" />
        <path d="M22 209c4-42 23-62 54-62 35 0 55 22 57 62" fill="#456b55" />
        <path d="M48 104c-7-38 9-57 30-57 25 0 39 21 32 57l-4 33H48z" fill="#493b32" />
        <ellipse cx="78" cy="105" rx="27" ry="34" fill={fill("skin")} />
        <path d="M51 99c-3-26 9-43 29-43 20 0 32 17 28 38-18-2-34-14-39-24-2 13-9 23-18 29" fill="#493b32" />
        <path d="M69 137q9 7 18 0" stroke="#8d4f40" strokeWidth="2" strokeLinecap="round" />
      </g>
      <g transform="translate(268 82) rotate(12 61 75)">
        <path d="M0 150V60a60 60 0 0 1 120 0v90z" fill={fill("gold")} />
        <path d="M9 150V60a51 51 0 0 1 102 0v90" stroke="#fff1c8" opacity=".7" />
        <path d="M14 150c4-30 20-44 47-44s43 14 47 44" fill="#9d6947" />
        <ellipse cx="61" cy="79" rx="23" ry="28" fill="#d18d65" />
        <path d="M38 77c-7-27 10-36 24-36 21 0 30 15 24 35-8-2-20-11-27-22-4 11-11 18-21 23" fill="#594032" />
      </g>
    </svg>
  );
}
