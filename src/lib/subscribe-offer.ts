// B2C 구독 쿠폰 — 어떤 쿠폰을 제안할지 정하고 Klaviyo 구독 요청을 보낸다 (팝업·회원가입·마이페이지·체크아웃 공용).
// 코드는 화면에 보여주지 않는다. Klaviyo 확인 메일을 승인한 고객에게만 쿠폰 메일이 나간다.
//
// 제안 종류
// - xmas5: 세일 기간(메타객체 email_popup에서 offer=xmas5 항목이 노출 중일 때) — 새로 구독하는 모든 고객
// - welcome10: 주문 0건(또는 비로그인)
// - next10: 주문이 있는 로그인 고객

import { fetchEmailPopupConfig } from '@/lib/shopify';
import { klaviyoSubscribe, type SignupOffer, type SignupSource } from '@/lib/klaviyo';

const REQUESTED_KEY = 'bm_coupon_subscribe_v1';

// 이 브라우저에서 구독 요청을 보낸 적 있는지 — 체크아웃·마이페이지 유도 창을 다시 띄우지 않는 데 쓴다
export function wasSubscribeRequested(): boolean {
  try {
    return !!localStorage.getItem(REQUESTED_KEY);
  } catch {
    return false;
  }
}

function markSubscribeRequested() {
  try {
    localStorage.setItem(REQUESTED_KEY, String(Date.now()));
  } catch {
    // 저장이 막힌 브라우저 — 이번 방문 동안만 유도 창이 다시 뜰 수 있음
  }
}

let saleOfferPromise: Promise<boolean> | null = null;

// 세일 기간 여부 — 노출 중인 팝업 항목의 offer가 xmas5인지로 판단한다 (방문당 1회 조회)
export function isSaleOfferActive(): Promise<boolean> {
  if (!saleOfferPromise) {
    saleOfferPromise = fetchEmailPopupConfig()
      .then((c) => c?.offer === 'xmas5')
      .catch(() => false);
  }
  return saleOfferPromise;
}

export async function resolveOffer(hasOrders: boolean): Promise<SignupOffer> {
  if (await isSaleOfferActive()) return 'xmas5';
  return hasOrders ? 'next10' : 'welcome10';
}

// 혜택 표시 — 유도 창 문구용
export function offerLabel(offer: SignupOffer): { pct: string; headline: string } {
  if (offer === 'xmas5') return { pct: '5%', headline: 'Get an extra 5% off holiday sale prices' };
  if (offer === 'next10') return { pct: '10%', headline: 'Get 10% off your next order' };
  return { pct: '10%', headline: 'Get 10% off your first order' };
}

export async function requestCouponSubscription(email: string, offer: SignupOffer, source: SignupSource): Promise<void> {
  await klaviyoSubscribe(email, offer, source);
  markSubscribeRequested();
  if (typeof window !== 'undefined' && window.gtag) {
    window.gtag('event', 'coupon_subscribe_request', { offer, source });
  }
}
