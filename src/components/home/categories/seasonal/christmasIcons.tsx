import { useId, type ComponentType, type ReactNode } from "react";

// 2026 크리스마스 프로모션용 Our Categories 아이콘 (플랫 SVG, viewBox 64×64 통일).
// 원래 아이콘(categoryData.ts의 lucide 아이콘)은 그대로 두고, 기간 중에만 이 아이콘으로 바꿔 그린다.

const RED = "#D62F3A";
const DARK_RED = "#B3202C";
const GREEN = "#1F7A45";
const GOLD = "#E2A93B";
const GINGER = "#D9963F";
const IVORY = "#FBF1DF";
const INK = "#3A2A20";

type IconProps = { className?: string };

function Svg({ className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

/** Shop All — 크리스마스 선물 상자 */
function GiftBoxIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M32 19c-4-9-15-10-15-3 0 4 7 4 15 3Z" fill="none" stroke={GREEN} strokeWidth="4" strokeLinejoin="round" />
      <path d="M32 19c4-9 15-10 15-3 0 4-7 4-15 3Z" fill="none" stroke={GREEN} strokeWidth="4" strokeLinejoin="round" />
      <rect x="12" y="30" width="40" height="26" rx="2" fill={RED} />
      <rect x="8" y="19" width="48" height="12" rx="2" fill={RED} />
      <rect x="8" y="29" width="48" height="3" fill={DARK_RED} opacity="0.35" />
      <rect x="28" y="19" width="8" height="37" fill={IVORY} />
      <rect x="12" y="38" width="40" height="5" fill={IVORY} />
    </Svg>
  );
}

/** Toys — 진저브레드 쿠키 */
function GingerbreadIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <g fill={GINGER}>
        <circle cx="32" cy="15" r="9" />
        <rect x="9" y="25" width="46" height="10" rx="5" />
        <rect x="21" y="22" width="22" height="24" rx="8" />
        <rect x="18" y="38" width="11" height="20" rx="5.5" transform="rotate(18 23.5 48)" />
        <rect x="35" y="38" width="11" height="20" rx="5.5" transform="rotate(-18 40.5 48)" />
      </g>
      <circle cx="28.5" cy="13" r="1.6" fill={IVORY} />
      <circle cx="35.5" cy="13" r="1.6" fill={IVORY} />
      <path d="M28 18q4 3.2 8 0" fill="none" stroke={IVORY} strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="32" cy="29" r="2.2" fill={IVORY} />
      <circle cx="32" cy="37" r="2.2" fill={IVORY} />
    </Svg>
  );
}

/** Food — 캔디케인 패턴 뼈다귀 */
function CandyBoneIcon({ className }: IconProps) {
  const clipId = useId();
  const bone = (
    <>
      <rect x="15" y="26" width="34" height="12" />
      <circle cx="15" cy="25" r="7.5" />
      <circle cx="15" cy="39" r="7.5" />
      <circle cx="49" cy="25" r="7.5" />
      <circle cx="49" cy="39" r="7.5" />
    </>
  );
  return (
    <Svg className={className}>
      <defs>
        <clipPath id={clipId}>{bone}</clipPath>
      </defs>
      <g transform="rotate(-20 32 32)">
        <g fill={IVORY}>{bone}</g>
        <g clipPath={`url(#${clipId})`} fill={RED}>
          {[-8, 4, 16, 28, 40, 52].map((x) => (
            <rect key={x} x={x} y="8" width="6" height="48" transform={`rotate(35 ${x + 3} 32)`} />
          ))}
        </g>
      </g>
    </Svg>
  );
}

/** Clothes — 크리스마스 니트 */
function SweaterIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M22 12h20l14 8 4 24-9 2-3-14v24H16V32l-3 14-9-2 4-24Z" fill={GREEN} strokeLinejoin="round" />
      <path d="M24 11q8 7 16 0" fill="none" stroke={RED} strokeWidth="4" strokeLinecap="round" />
      <rect x="16" y="51" width="32" height="6" rx="1.5" fill={RED} />
      <path d="M4 44l9 2-.8 4.2-9-2Z" fill={RED} />
      <path d="M60 44l-9 2 .8 4.2 9-2Z" fill={RED} />
      <path d="M32 26l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L32 40.8l-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9Z" fill={GOLD} />
    </Svg>
  );
}

/** Walk — 산타 부츠 */
function SantaBootIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M22 20h22v22c0 4-2 6-6 6H12c-5 0-8-3-8-7s3-7 8-7h10Z" fill={RED} />
      <rect x="4" y="46" width="42" height="8" rx="4" fill={GREEN} />
      <g fill={IVORY}>
        <circle cx="22" cy="15" r="6" />
        <circle cx="30" cy="13.5" r="6.5" />
        <circle cx="38" cy="14" r="6.5" />
        <circle cx="45" cy="15" r="5.5" />
        <rect x="20" y="15" width="27" height="8" rx="4" />
      </g>
    </Svg>
  );
}

/** Supplies — 크리스마스 선물 가방 */
function GiftBagIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M22 24v-6a10 10 0 0 1 20 0v6" fill="none" stroke={IVORY} strokeWidth="4" strokeLinecap="round" />
      <path d="M13 22h38l4 34H9Z" fill={GREEN} strokeLinejoin="round" />
      <rect x="23" y="34" width="18" height="15" rx="1.5" fill={IVORY} />
      <rect x="22" y="31" width="20" height="5" rx="1.5" fill={IVORY} />
      <rect x="30" y="31" width="4" height="18" fill={RED} />
      <path d="M32 31c-2-4-8-5-8-1.5 0 2 4 2 8 1.5Z" fill={RED} />
      <path d="M32 31c2-4 8-5 8-1.5 0 2-4 2-8 1.5Z" fill={RED} />
    </Svg>
  );
}

/** Cat — 산타 모자를 쓴 고양이 */
function SantaCatIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M8 34 11 18l11 8h20l11-8 3 16c0 13-11 22-24 22S8 47 8 34Z" fill={IVORY} />
      <path d="M17 22c2-12 12-17 22-15 5 1 9 3 13 7l-4 4c-3-3-6-4-9-3-4 1-6 4-6 7Z" fill={RED} />
      <circle cx="51" cy="15" r="4" fill={IVORY} />
      <rect x="14" y="21" width="34" height="7" rx="3.5" fill={IVORY} stroke="#EADCC4" strokeWidth="1" />
      <circle cx="24" cy="38" r="2" fill={INK} />
      <circle cx="40" cy="38" r="2" fill={INK} />
      <path d="M30 42h4l-2 2.5Z" fill={INK} />
      <path d="M32 44.5q-2.5 3-5 1M32 44.5q2.5 3 5 1" fill="none" stroke={INK} strokeWidth="1.5" strokeLinecap="round" />
      <path d="M13 43l7 1M13 47l7-1M51 43l-7 1M51 47l-7-1" stroke={INK} strokeWidth="1.5" strokeLinecap="round" />
    </Svg>
  );
}

/** Pet Parents — 리본이 달린 하트 */
function RibbonHeartIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M32 56C14 44 5 34 5 23 5 15 11 9 19 9c6 0 10 3 13 8 3-5 7-8 13-8 8 0 14 6 14 14 0 11-9 21-27 33Z" fill={RED} />
      <path d="M32 31c-6-8-15-9-15-3 0 5 9 5 15 3Z" fill={GOLD} />
      <path d="M32 31c6-8 15-9 15-3 0 5-9 5-15 3Z" fill={GOLD} />
      <path d="M31 32l-8 14 4 .5 3.5-5Z" fill={GOLD} />
      <path d="M33 32l8 14-4 .5-3.5-5Z" fill={GOLD} />
      <circle cx="32" cy="31" r="3.5" fill="#C98E25" />
    </Svg>
  );
}

/** handle → 크리스마스 아이콘 (categoryData.ts의 handle과 일치해야 함) */
export const CHRISTMAS_ICONS: Record<string, ComponentType<IconProps>> = {
  all: GiftBoxIcon,
  toy: GingerbreadIcon,
  food: CandyBoneIcon,
  clothes: SweaterIcon,
  walk: SantaBootIcon,
  supplies: GiftBagIcon,
  cat: SantaCatIcon,
  "for-pet-parents": RibbonHeartIcon,
};
