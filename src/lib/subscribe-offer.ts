// B2C 구독 쿠폰 — 어떤 쿠폰을 제안할지 정하고 Klaviyo 구독 요청을 보낸다 (팝업·회원가입·마이페이지·결제 직전 공용).
// 코드는 화면에 보여주지 않는다. 싱글 옵트인이라 구독 즉시 Klaviyo 쿠폰 메일이 나간다.
// 운영값(유도 창 켜기/끄기·문구·숨김 일수·Klaviyo 리스트 ID·세일 기간)은 Shopify 메타객체 email_popup에서 온다.
//
// 제안 종류
// - xmas5: 세일 기간(offer=xmas5 항목이 기간 안) — 새로 구독하는 모든 고객
// - welcome10: 주문 0건(또는 비로그인)
// - next10: 주문이 있는 로그인 고객

import { fetchEmailPopupConfig, EMAIL_POPUP_DEFAULTS, type EmailPopupConfig } from '@/lib/shopify';
import { klaviyoSetSignupOffer, klaviyoSubscribe, type SignupOffer, type SignupSource } from '@/lib/klaviyo';
import { updateEmailMarketingConsent } from '@/lib/customer-account';
import { useAuthStore } from '@/stores/authStore';

const REQUESTED_KEY = 'bm_coupon_subscribe_v1';

// 이 브라우저에서 구독 요청을 보낸 적 있는지 — 결제 직전·마이페이지 유도 창을 다시 띄우지 않는 데 쓴다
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

let settingsPromise: Promise<EmailPopupConfig> | null = null;

// 지금 기간의 설정 (방문당 1회 조회). 항목이 없거나 못 읽으면 기본값
export function getSubscribeSettings(): Promise<EmailPopupConfig> {
  if (!settingsPromise) {
    settingsPromise = fetchEmailPopupConfig()
      .then((c) => c ?? EMAIL_POPUP_DEFAULTS)
      .catch(() => EMAIL_POPUP_DEFAULTS);
  }
  return settingsPromise;
}

export function resolveOffer(settings: EmailPopupConfig, hasOrders: boolean): SignupOffer {
  if (settings.offer === 'xmas5') return 'xmas5';
  return hasOrders ? 'next10' : 'welcome10';
}

// 유도 창 문구 — {pct}는 항목의 할인 표시(10%, 세일 항목은 5%)
export function nudgeCopy(settings: EmailPopupConfig, offer: SignupOffer) {
  const fill = (text: string) => text.split('{pct}').join(settings.discountLabel);
  return {
    pct: settings.discountLabel,
    title: fill(offer === 'next10' ? settings.nudgeTitleNext : settings.nudgeTitleFirst),
    subtitle: fill(settings.nudgeSubtitle),
    button: fill(settings.nudgeButton),
  };
}

// 로그인한 계정 이메일과 같은 주소인지 — 같으면 Shopify 수신 동의를 직접 켤 수 있다
function isLoggedInEmail(email: string): boolean {
  const { isLoggedIn, user } = useAuthStore.getState();
  return !!(isLoggedIn && user?.email && user.email.trim().toLowerCase() === email.trim().toLowerCase());
}

// 로그인 고객: 속성(signup_offer) 남기고 Shopify 수신 동의 켜기 → Shopify→Klaviyo 동기화로 쿠폰 리스트 가입 → 쿠폰 메일.
// 비로그인(또는 다른 이메일 입력): Klaviyo 쿠폰 리스트 직접 신청(싱글 옵트인, 구독 즉시 쿠폰 메일).
export async function requestCouponSubscription(
  email: string,
  offer: SignupOffer,
  source: SignupSource,
  listId: string,
): Promise<void> {
  if (isLoggedInEmail(email)) {
    await klaviyoSetSignupOffer(email, offer, source);
    await updateEmailMarketingConsent(true);
  } else {
    await klaviyoSubscribe(email, offer, source, listId);
  }
  markSubscribeRequested();
  if (typeof window !== 'undefined' && window.gtag) {
    window.gtag('event', 'coupon_subscribe_request', { offer, source });
  }
}
