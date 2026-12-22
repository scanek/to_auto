import React from 'react';

interface ParsedPlate {
  isStandard: boolean;
  prefix?: string;
  digits?: string;
  suffix?: string;
  region?: string;
  raw: string;
}

const LATIN_TO_CYR: Record<string, string> = {
  A: 'А',
  B: 'В',
  E: 'Е',
  K: 'К',
  M: 'М',
  H: 'Н',
  O: 'О',
  P: 'Р',
  C: 'С',
  T: 'Т',
  Y: 'У',
  X: 'Х',
};

function normalizePlateChars(input: string): string {
  return input
    .toUpperCase()
    .replace(/[\s-]+/g, '')
    .split('')
    .map((ch) => LATIN_TO_CYR[ch] || ch)
    .join('');
}

export function parseRussianPlate(raw: string): ParsedPlate {
  const cleaned = (raw || '').trim();
  const norm = normalizePlateChars(cleaned);

  // Standard passenger car plate (Type 1): А123ВС77 or А123ВС777
  const carMatch = /^([АВЕКМНОРСТУХ])(\d{3})([АВЕКМНОРСТУХ]{2})(\d{2,3})$/.exec(norm);
  if (carMatch) {
    return {
      isStandard: true,
      prefix: carMatch[1],
      digits: carMatch[2],
      suffix: carMatch[3],
      region: carMatch[4],
      raw: cleaned.toUpperCase(),
    };
  }

  // Trailer / special plate (Type 2): АВ123477
  const trailerMatch = /^([АВЕКМНОРСТУХ]{2})(\d{4})(\d{2,3})$/.exec(norm);
  if (trailerMatch) {
    return {
      isStandard: true,
      prefix: trailerMatch[1],
      digits: trailerMatch[2],
      suffix: '',
      region: trailerMatch[3],
      raw: cleaned.toUpperCase(),
    };
  }

  return {
    isStandard: false,
    raw: cleaned.toUpperCase(),
  };
}

export type PlateSize = 'xs' | 'sm' | 'md';

interface RussianLicensePlateProps {
  plate: string;
  size?: PlateSize;
  monochrome?: boolean;
  className?: string;
}

const SIZE_STYLES: Record<
  PlateSize,
  {
    outer: string;
    main: string;
    letter: string;
    digit: string;
    regionBox: string;
    regionNum: string;
    rusRow: string;
    rusText: string;
    flag: string;
  }
> = {
  xs: {
    outer: 'rounded-[4px] border-[1.25px] h-[20px]',
    main: 'px-1.5 gap-[1px]',
    letter: 'text-[9.5px]',
    digit: 'text-[11px]',
    regionBox: 'px-1 min-w-[20px]',
    regionNum: 'text-[8.5px] leading-[1]',
    rusRow: 'gap-[2px] mt-[1px]',
    rusText: 'text-[5.5px] leading-none',
    flag: 'w-[8px] h-[5px]',
  },
  sm: {
    outer: 'rounded-[5px] border-[1.5px] h-[24px]',
    main: 'px-2 gap-[1.5px]',
    letter: 'text-[11.5px]',
    digit: 'text-[13.5px]',
    regionBox: 'px-1.5 min-w-[26px]',
    regionNum: 'text-[10px] leading-[1]',
    rusRow: 'gap-[2px] mt-[1px]',
    rusText: 'text-[6.5px] leading-none',
    flag: 'w-[10px] h-[6.5px]',
  },
  md: {
    outer: 'rounded-[6px] border-[1.75px] h-[28px]',
    main: 'px-2.5 gap-[2px]',
    letter: 'text-[13.5px]',
    digit: 'text-[16px]',
    regionBox: 'px-1.5 min-w-[30px]',
    regionNum: 'text-[11.5px] leading-[1]',
    rusRow: 'gap-[2.5px] mt-[1.5px]',
    rusText: 'text-[7px] leading-none',
    flag: 'w-[11px] h-[7px]',
  },
};

export const RussianLicensePlate: React.FC<RussianLicensePlateProps> = ({
  plate,
  size = 'sm',
  monochrome = false,
  className = '',
}) => {
  const parsed = parseRussianPlate(plate);
  const s = SIZE_STYLES[size];

  const FlagIcon = (
    <svg
      viewBox="0 0 12 8"
      aria-hidden="true"
      className={`${s.flag} flex-shrink-0 rounded-[0.75px] border border-slate-400/70`}
    >
      <rect width="12" height="2.67" y="0" fill="#ffffff" />
      <rect width="12" height="2.67" y="2.66" fill={monochrome ? '#64748b' : '#1d4ed8'} />
      <rect width="12" height="2.67" y="5.33" fill={monochrome ? '#0f172a' : '#dc2626'} />
    </svg>
  );

  return (
    <span
      className={`inline-flex items-stretch bg-gradient-to-b from-white via-[#fafafa] to-[#ebebeb] text-slate-950 border-slate-900 shadow-sm select-none overflow-hidden flex-shrink-0 leading-none ${s.outer} ${className}`}
      title={parsed.raw}
      style={{
        fontFamily: "'DIN Alternate', 'Bahnschrift', 'Arial Narrow', 'Roboto Condensed', ui-monospace, sans-serif",
      }}
    >
      {/* Left main section */}
      <span className={`inline-flex items-baseline justify-center self-center font-black tracking-[0.04em] tabular-nums ${s.main}`}>
        {parsed.isStandard ? (
          <>
            <span className={s.letter}>{parsed.prefix}</span>
            <span className={s.digit}>{parsed.digits}</span>
            {parsed.suffix && <span className={s.letter}>{parsed.suffix}</span>}
          </>
        ) : (
          <span className={`${s.letter} tracking-wider`}>{parsed.raw}</span>
        )}
      </span>

      {/* Right region + RUS + flag section (only shown with divider for standard Russian plates) */}
      {parsed.isStandard && parsed.region && (
        <span
          className={`inline-flex flex-col items-center justify-center border-l-[1.25px] border-slate-900 ${s.regionBox}`}
        >
          <span className={`font-black tabular-nums tracking-tight ${s.regionNum}`}>
            {parsed.region}
          </span>
          <span className={`inline-flex items-center ${s.rusRow}`}>
            <span className={`font-extrabold tracking-[0.02em] ${s.rusText}`}>RUS</span>
            {FlagIcon}
          </span>
        </span>
      )}
    </span>
  );
};
