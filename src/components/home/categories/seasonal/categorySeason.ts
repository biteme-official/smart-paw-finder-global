import { useEffect, useState } from "react";
import { fetchCategorySeason, type CategorySeasonConfig } from "@/lib/shopify";

// 홈 Our Categories 시즌 아이콘 — Shopify 어드민 메타객체(category_season)에서 관리한다.
// 기간 밖이거나 항목이 없으면 season=null → categoryData.ts의 기본 아이콘.
// loading 동안은 아이콘 자리를 비워 두어, 기본 아이콘이 잠깐 보였다가 바뀌는 깜빡임을 막는다.
export function useCategorySeason(enabled: boolean): { loading: boolean; season: CategorySeasonConfig | null } {
  const [state, setState] = useState<{ loading: boolean; season: CategorySeasonConfig | null }>({
    loading: enabled,
    season: null,
  });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetchCategorySeason()
      .then((season) => {
        if (!cancelled) setState({ loading: false, season });
      })
      .catch((error) => {
        console.error(error);
        if (!cancelled) setState({ loading: false, season: null });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return state;
}
