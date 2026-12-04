import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import fallback from '@/data/autoDiscounts.json';

// Shopify 자동 할인(상품 할인)은 Storefront 상품 가격에 반영되지 않아 결제 단계에서만 붙는다.
// 서버(/api/product-feed?type=auto-discounts)가 Shopify에서 진행 중·예약된 자동 할인을 읽어 주고,
// 화면은 그 목록으로 할인가·배지를 표시한다. 할인을 만들거나 끝내면 몇 분 안에 자동 반영된다.
// 서버가 응답하지 못하면(할인봇 앱 키 미등록, 로컬 개발) src/data/autoDiscounts.json 을 쓴다.

export interface AutoDiscount {
  title: string;
  /** 배지 문구 — 할인 이름에서 숫자 앞부분 (Christmas 20% OFF → CHRISTMAS) */
  badge: string;
  /** 0~1 */
  rate: number;
  startsAt: string;
  endsAt: string | null;
  variantIds: string[];
  productIds: string[];
  variantProductIds: string[];
}

const FALLBACK = (fallback as { discounts: AutoDiscount[] }).discounts;

const useAutoDiscountStore = create<{ discounts: AutoDiscount[] }>(() => ({ discounts: FALLBACK }));

let requested = false;
function loadAutoDiscounts() {
  if (requested) return;
  requested = true;
  fetch('/api/product-feed?type=auto-discounts')
    .then((res) => (res.ok ? res.json() : null))
    .then((data: { discounts?: AutoDiscount[] } | null) => {
      if (Array.isArray(data?.discounts)) useAutoDiscountStore.setState({ discounts: data.discounts });
    })
    .catch(() => {});
}

const numericId = (gid?: string) => gid?.split('/').pop() ?? '';

export interface AutoDiscountLookup {
  /** 옵션(없으면 상품)에 걸린 가장 큰 진행 중 자동 할인 */
  find: (variantId?: string, productId?: string) => AutoDiscount | null;
  /** 자동 할인율 0~1 */
  rate: (variantId?: string, productId?: string) => number;
  /** 화면 표시 할인율: 도매 고객은 도매 할인과 겹친 합산 (정가 × (1−도매) × (1−자동)) */
  displayRate: (isB2B: boolean, b2bRate: number, variantId?: string, productId?: string) => number;
  /** 할인 중인 상품 ID(숫자), 번들 먼저 · 할인율 큰 순 */
  saleProductIds: string[];
  /** 할인 상품이 가장 많은 행사의 배지 (홈 SALE 칸 제목) */
  mainBadge: string | null;
}

function buildLookup(discounts: AutoDiscount[], now: number): AutoDiscountLookup {
  const live = discounts.filter((d) => Date.parse(d.startsAt) <= now && (!d.endsAt || now <= Date.parse(d.endsAt)));
  const byVariant = new Map<string, AutoDiscount>();
  const byProduct = new Map<string, AutoDiscount>();
  const put = (map: Map<string, AutoDiscount>, id: string, d: AutoDiscount) => {
    const cur = map.get(id);
    if (!cur || d.rate > cur.rate) map.set(id, d);
  };
  for (const d of live) {
    d.variantIds.forEach((id) => put(byVariant, id, d));
    d.productIds.forEach((id) => put(byProduct, id, d));
  }

  const find = (variantId?: string, productId?: string) =>
    byVariant.get(numericId(variantId)) ?? byProduct.get(numericId(productId)) ?? null;
  const rate = (variantId?: string, productId?: string) => find(variantId, productId)?.rate ?? 0;

  const productRate = new Map<string, number>();
  for (const d of live) {
    [...d.productIds, ...d.variantProductIds].forEach((id) => productRate.set(id, Math.max(productRate.get(id) ?? 0, d.rate)));
  }
  // 번들(할인 이름에 Bundle) 상품을 맨 앞에, 그 안에서는 할인율 큰 순
  const bundleIds = new Set(live.filter((d) => /bundle/i.test(d.title)).flatMap((d) => [...d.productIds, ...d.variantProductIds]));
  const saleProductIds = [...productRate.entries()]
    .sort((a, b) => Number(bundleIds.has(b[0])) - Number(bundleIds.has(a[0])) || b[1] - a[1])
    .map(([id]) => id);

  const badgeCount = new Map<string, number>();
  for (const d of live) {
    badgeCount.set(d.badge, (badgeCount.get(d.badge) ?? 0) + d.productIds.length + d.variantProductIds.length);
  }
  const mainBadge = [...badgeCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  return {
    find,
    rate,
    displayRate: (isB2B, b2bRate, variantId, productId) => {
      const auto = rate(variantId, productId);
      return isB2B ? 1 - (1 - b2bRate) * (1 - auto) : auto;
    },
    saleProductIds,
    mainBadge,
  };
}

export function useAutoDiscounts(): AutoDiscountLookup {
  const discounts = useAutoDiscountStore((s) => s.discounts);
  useEffect(loadAutoDiscounts, []);
  return useMemo(() => buildLookup(discounts, Date.now()), [discounts]);
}
