import type { ComponentType } from "react";
import { CHRISTMAS_ICONS } from "./christmasIcons";

// 홈 Our Categories 시즌 아이콘 설정.
// 기간 밖이면 null → categoryData.ts의 기본 아이콘으로 저절로 돌아간다 (기본 아이콘은 삭제하지 않음).
// 다음 시즌에 다시 쓰려면 기간만 바꾸거나 항목을 추가하면 된다.

export interface CategorySeason {
  /** handle → 시즌 아이콘 */
  icons: Record<string, ComponentType<{ className?: string }>>;
  /** 배경색을 순서대로 번갈아 적용 */
  bgColors: string[];
}

interface ScheduledSeason extends CategorySeason {
  startsAt: number;
  endsAt: number;
}

const SEASONS: ScheduledSeason[] = [
  {
    // 2026 크리스마스 프로모션 12/4 00:00 ~ 12/20 23:59:59 (KST)
    startsAt: Date.parse("2026-12-04T00:00:00+09:00"),
    endsAt: Date.parse("2026-12-20T23:59:59+09:00"),
    icons: CHRISTMAS_ICONS,
    bgColors: ["#B1D8BF", "#F1D5A0"], // 민트 / 옐로우
  },
];

export function getActiveCategorySeason(now: number = Date.now()): CategorySeason | null {
  return SEASONS.find((s) => now >= s.startsAt && now <= s.endsAt) ?? null;
}
