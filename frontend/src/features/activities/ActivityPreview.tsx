import type { ActivityCategory } from "../../lib/api";
import "./activity-preview.css";

export function ActivityPreview({ category }: { category: ActivityCategory }) {
  const outdoors = ["outing", "trip", "picnic"].includes(category);
  const food = category === "dinner" || category === "birthday" || category === "celebration";
  const id = `preview-${category}`;
  return <div className={`activity-preview activity-preview-${category}`} aria-hidden="true">
    <svg viewBox="0 0 320 120" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={`${id}-sky`} x2="0" y2="1">
          <stop stopColor={outdoors ? "#3b6f9d" : "#263f67"} />
          <stop offset="1" stopColor={outdoors ? "#a8c9c1" : "#b6744d"} />
        </linearGradient>
        <linearGradient id={`${id}-ground`} x2="0" y2="1">
          <stop stopColor="#426b61" /><stop offset="1" stopColor="#193e40" />
        </linearGradient>
      </defs>
      <rect width="320" height="120" fill={`url(#${id}-sky)`} />
      {outdoors ? <>
        <circle cx="249" cy="28" r="15" fill="#ffe4a4" opacity=".9" />
        <path d="M0 83 L55 30 109 76 165 19 237 77 280 44 320 77 V120 H0Z" fill="#547a90" />
        <path d="M121 65 165 19 190 43 168 38 156 47 148 44Z" fill="#d8e5df" />
        <path d="M0 83 Q56 65 112 87 T230 79 T320 75 V120 H0Z" fill={`url(#${id}-ground)`} />
        <path d="M0 105 Q80 91 146 111 T320 95 V120 H0Z" fill="#244d48" />
        {[22, 39, 273, 293].map((x, i) => <g key={x} transform={`translate(${x} ${73 + i % 2 * 7})`}>
          <path d="M0 -22 -10 3 H-5 L-13 13 H13 L5 3 H10Z" fill="#204a46" /><path d="M0 10 V19" stroke="#503f31" strokeWidth="3" />
        </g>)}
      </> : <>
        <path d="M0 0 Q160 59 320 0" fill="none" stroke="#e3c093" opacity=".6" />
        {[30, 70, 111, 155, 199, 243, 288].map(x => <circle key={x} cx={x} cy={22 - Math.pow((x - 160) / 30, 2)} r="3" fill="#ffd99a" />)}
        <path d="M0 88 Q160 68 320 88 V120 H0Z" fill="#25354c" />
        <ellipse cx="160" cy="99" rx="89" ry="15" fill="#111f33" opacity=".45" />
        {food ? <g>
          <path d="M91 82 L112 101 H208 L229 82Z" fill="#79513f" />
          <ellipse cx="160" cy="81" rx="69" ry="15" fill="#d8ae7e" />
          <ellipse cx="160" cy="79" rx="23" ry="6" fill="#f2dbb7" />
          <path d="M143 65 H177 V78 Q160 86 143 78Z" fill="#e7c194" />
          <ellipse cx="160" cy="65" rx="17" ry="5" fill="#ffe1b1" />
          <path d="M112 75 V59 M207 75 V58" stroke="#f0cc8f" strokeWidth="3" />
          <circle cx="112" cy="56" r="4" fill="#ffdb87" /><circle cx="207" cy="55" r="4" fill="#ffdb87" />
        </g> : <g>
          <path d="M99 76 L115 101 H206 L222 76Z" fill="#785847" />
          <ellipse cx="160" cy="75" rx="62" ry="15" fill="#b99871" />
          <circle cx="137" cy="65" r="10" fill="#e5bd94" /><circle cx="184" cy="65" r="10" fill="#c98b65" />
          <path d="M121 79 Q137 62 153 79 M168 79 Q184 62 200 79" fill="#567c9d" />
        </g>}
      </>}
    </svg>
  </div>;
}
