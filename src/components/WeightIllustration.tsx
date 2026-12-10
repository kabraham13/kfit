// A turned-steel dumbbell, drawn in section like a plate from an equipment manual.
export function WeightIllustration() {
  const plate = (x: number, radius: number, depth: number) => {
    const width = radius * 0.46;
    return (
      <g key={x}>
        <path fill="#5f763c" d={`M${x} ${-radius}h${depth}a${width} ${radius} 0 0 1 0 ${2 * radius}h${-depth}a${width} ${radius} 0 0 1 0 ${-2 * radius}Z`} />
        <ellipse cx={x} rx={width} ry={radius} fill="#293925" />
        <ellipse cx={x} rx={width * 0.88} ry={radius * 0.93} fill="url(#plate-etch)" stroke="#bdd576" strokeWidth="1" />
        <ellipse cx={x} rx={width * 0.73} ry={radius * 0.81} fill="none" stroke="#9fb663" strokeWidth="1.4" />
      </g>
    );
  };
  return (
    <svg aria-hidden="true" className="weight-illustration" viewBox="0 0 340 200" fill="none">
      <defs>
        <pattern id="plate-etch" width="4" height="4" patternUnits="userSpaceOnUse">
          <path d="M0 0v4" stroke="#9db65f" strokeWidth="1.4" />
        </pattern>
        <pattern id="knurl" width="6" height="6" patternUnits="userSpaceOnUse">
          <path d="m0 0 6 6m0-6L0 6" stroke="#344629" strokeWidth=".7" />
        </pattern>
      </defs>
      <g transform="translate(170 98) rotate(-24)" stroke="#263522" strokeWidth="2" strokeLinejoin="round">
        {plate(97, 45, 9)}{plate(81, 55, 11)}{plate(63, 62, 12)}
        <path d="M-66-10H65q10 10 0 20H-66Z" fill="#adbf74" />
        <path d="M-65-7H56V8H-65Z" fill="url(#knurl)" stroke="none" />
        {plate(-54, 62, 12)}{plate(-76, 55, 11)}{plate(-96, 45, 9)}
        <ellipse cx="-96" rx="10" ry="21" fill="#879c56" />
        <ellipse cx="-99" rx="6" ry="13" fill="#263522" />
      </g>
    </svg>
  );
}
