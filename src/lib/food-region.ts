import { create } from 'zustand';
import { IS_B2C_SITE } from '@/lib/site';
import { isLoggedIn } from '@/lib/customer-auth';

// 북미·유럽 푸드 숨김 — 국가 판단은 서버(api/shopify.ts)가 하고, 화면은 그 결과(X-Food-Restricted)만 따른다.
// 미국몰(B2C)은 항상 숨긴다.

const WHOLESALE_KEY = 'wholesale_customer';
const RESTRICTED_KEY = 'food_restricted';

function read(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function write(key: string, on: boolean): void {
  try {
    if (on) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
  } catch {
    // 저장이 막힌 브라우저 — 이번 화면에서만 적용
  }
}

export const useFoodRegionStore = create<{ restricted: boolean }>()(() => ({
  restricted: IS_B2C_SITE || read(RESTRICTED_KEY),
}));

export function syncFoodRestriction(header: string | null): void {
  if (IS_B2C_SITE || header === null) return;
  const restricted = header === '1';
  if (useFoodRegionStore.getState().restricted === restricted) return;
  write(RESTRICTED_KEY, restricted);
  useFoodRegionStore.setState({ restricted });
}

/** 도매 고객이면 서버에 알려 푸드를 숨기지 않게 한다 */
export function wholesaleHeader(): Record<string, string> {
  return !IS_B2C_SITE && read(WHOLESALE_KEY) && isLoggedIn() ? { 'X-Wholesale': '1' } : {};
}

/**
 * 도매 여부를 저장한다. 도매 확인 전에 푸드가 숨겨진 채로 상품을 불러왔다면 true — 화면을 다시 불러와야 한다.
 * 한 번 저장되면 다음 방문부터는 처음부터 보이므로 다시 불러오지 않는다.
 */
export function rememberWholesale(isWholesale: boolean): boolean {
  if (IS_B2C_SITE) return false;
  const known = read(WHOLESALE_KEY);
  write(WHOLESALE_KEY, isWholesale);
  return isWholesale && !known && read(WHOLESALE_KEY) && useFoodRegionStore.getState().restricted;
}
