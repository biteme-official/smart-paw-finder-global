// Detect if running in an in-app browser (TikTok, Instagram, Facebook, etc.)
export function isInAppBrowser(): boolean {
  const ua = navigator.userAgent || navigator.vendor || '';
  
  // Common in-app browser patterns
  const inAppPatterns = [
    /FBAN|FBAV/i,           // Facebook
    /Instagram/i,            // Instagram
    /Twitter/i,              // Twitter/X
    /Line\//i,               // LINE
    /KAKAOTALK/i,            // KakaoTalk
    /NAVER/i,                // Naver
    /WhatsApp/i,             // WhatsApp
    /Snapchat/i,             // Snapchat
    /TikTok/i,               // TikTok
    /BytedanceWebview/i,     // TikTok (alternative)
    /musical_ly/i,           // TikTok (old name)
    /WeChat|MicroMessenger/i, // WeChat
    /Pinterest/i,            // Pinterest
    /LinkedIn/i,             // LinkedIn
  ];
  
  return inAppPatterns.some(pattern => pattern.test(ua));
}

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id'] as const;
// 광고 클릭 식별자 — Google(gclid · gbraid · wbraid) · Meta(fbclid) · TikTok(ttclid)
const CLICK_ID_KEYS = ['gclid', 'gbraid', 'wbraid', 'fbclid', 'ttclid'] as const;
const UTM_STORAGE_KEY = 'bm_utm';

// Save UTM params from current URL to sessionStorage (call once on app init)
export function saveUtmParams(): void {
  try {
    const params = new URLSearchParams(window.location.search);
    const utm: Record<string, string> = {};
    UTM_KEYS.forEach((k) => {
      const v = params.get(k);
      if (v) utm[k] = v;
    });
    if (Object.keys(utm).length > 0) {
      sessionStorage.setItem(UTM_STORAGE_KEY, JSON.stringify(utm));
    }
  } catch {
    // silent
  }
  // 첫 유입 정보 · 광고 유입 기록도 같은 시점에 저장 (App.tsx의 기존 호출 한 곳으로 처리)
  saveLanding();
  saveTouches();
}

// ── 첫 유입 정보 (GA4 구매 유입 경로용) ──
// 세션의 첫 페이지 경로 + 광고·캠페인 값(gclid 등)과 외부 리퍼러를 저장해 두었다가,
// 결제 때 주문 속성(_landing, _landing_ref)으로 넘긴다 (src/lib/checkout-tracking.ts).
// Shopify 맞춤 픽셀이 사이트 세션을 이어 붙이지 못해 구매 이벤트로 새 세션을 시작할 때
// 이 값을 페이지 주소·리퍼러로 보내 GA4가 유입 경로(google / cpc 등)를 분류하게 한다.
const LANDING_KEYS = [...CLICK_ID_KEYS, ...UTM_KEYS] as const;
const LANDING_STORAGE_KEY = 'bm_landing';
const OWN_HOST_PATTERN = /(^|\.)(biteme\.one|biteme-us\.com)$/i;
// 결제 · 결제 수단 화면에서 돌아온 이동은 새 유입이 아니다 (Shopify 결제 · Shop Pay · PayPal 등)
const CHECKOUT_HOST_PATTERN = /(^|\.)(shopify\.com|myshopify\.com|shop\.app|paypal\.com|stripe\.com|klarna\.com|afterpay\.com|affirm\.com)$/i;

/** 외부 사이트에서 들어온 경우만 리퍼러 도메인(https://host/) — 우리 사이트 · 결제 화면에서 온 이동은 null */
function externalReferrer(): string | null {
  if (!document.referrer) return null;
  const ref = new URL(document.referrer);
  if (OWN_HOST_PATTERN.test(ref.hostname) || CHECKOUT_HOST_PATTERN.test(ref.hostname)) return null;
  return `${ref.origin}/`;
}

export type Landing = { path: string; ref?: string };

export function saveLanding(): void {
  try {
    const current = new URLSearchParams(window.location.search);
    const kept = new URLSearchParams();
    LANDING_KEYS.forEach((k) => {
      const v = current.get(k);
      if (v) kept.set(k, v);
    });
    const query = kept.toString();
    // 외부 사이트에서 들어온 경우만 리퍼러 저장 (주소 뒤 경로·검색어는 빼고 도메인만)
    const ref = externalReferrer();

    // 이 탭의 첫 페이지는 저장하고, 이후에는 새 유입(광고 클릭 ID·UTM 또는 외부 리퍼러)일 때만 덮어쓴다.
    // sessionStorage는 탭이 살아 있는 동안 유지되므로, 같은 탭에서 나중에 광고를 클릭해 다시 들어온 경우
    // 처음 직접 방문 값이 남아 구매가 (direct)로 잡히지 않게 한다 (saveTouches의 last와 같은 기준)
    if (sessionStorage.getItem(LANDING_STORAGE_KEY) && !query && !ref) return;

    const landing: Landing = { path: window.location.pathname + (query ? `?${query}` : '') };
    if (ref) landing.ref = ref;
    sessionStorage.setItem(LANDING_STORAGE_KEY, JSON.stringify(landing));
  } catch {
    // silent
  }
}

export function getLanding(): Landing | null {
  try {
    const raw = sessionStorage.getItem(LANDING_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const { path, ref } = parsed as { path?: unknown; ref?: unknown };
    if (typeof path !== 'string' || !path.startsWith('/')) return null;
    return typeof ref === 'string' ? { path, ref } : { path };
  } catch {
    return null;
  }
}

// ── 광고 유입 기록 (최초 유입 / 최근 유효 유입) ──
// 탭을 닫거나 며칠 뒤 다시 와도 남도록 localStorage 에 30일 보관한다 (어필리에이트 귀속 30일과 같은 기간).
// - 최초 유입(first): 보관 기간 안에서 처음 기록된 유효 유입. 덮어쓰지 않는다.
// - 최근 유효 유입(last): 광고 · 캠페인 값이 있거나 외부 사이트에서 들어온 방문만 덮어쓴다.
//   주소창 직접 입력 · 북마크 · 사이트 안 이동 · 결제 화면에서 돌아온 방문(= Direct)은 기록을 덮어쓰지 않는다.
// 결제 때 주문 속성 _touch_first / _touch_last 로 넘겨 Shopify 주문에서 GA4 유입과 대조할 수 있게 한다
// (src/lib/checkout-tracking.ts). GA4 · Shopify 귀속 방식은 바꾸지 않는다 — 결제 주소에 붙는 UTM 은 지금처럼 이 세션 값만.
const TOUCH_KEYS = [...UTM_KEYS, ...CLICK_ID_KEYS] as const;
const TOUCH_FIRST_KEY = 'bm_touch_first';
const TOUCH_LAST_KEY = 'bm_touch_last';
export const TOUCH_TTL_DAYS = 30;
const TOUCH_TTL_MS = TOUCH_TTL_DAYS * 24 * 60 * 60 * 1000;
const TOUCH_VALUE_MAX = 200;

export type Touch = {
  /** 광고 · 캠페인 값 (utm_* · gclid · gbraid · wbraid · fbclid · ttclid) */
  params: Record<string, string>;
  /** 들어온 페이지 경로 (쿼리 제외) */
  path: string;
  /** 외부 리퍼러 도메인 (https://host/) */
  ref?: string;
  /** 기록 시각 ISO */
  at: string;
};

/** 지금 방문이 유효한 유입이면 그 기록, Direct · 사이트 안 이동이면 null */
function currentTouch(): Touch | null {
  const current = new URLSearchParams(window.location.search);
  const params: Record<string, string> = {};
  TOUCH_KEYS.forEach((k) => {
    const v = current.get(k);
    if (v) params[k] = v.slice(0, TOUCH_VALUE_MAX);
  });
  const ref = externalReferrer();
  if (Object.keys(params).length === 0 && !ref) return null;
  const touch: Touch = { params, path: window.location.pathname, at: new Date().toISOString() };
  if (ref) touch.ref = ref;
  return touch;
}

function readTouch(key: string): Touch | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<Touch>;
    const at = typeof v.at === 'string' ? Date.parse(v.at) : NaN;
    if (!v.params || typeof v.params !== 'object' || typeof v.path !== 'string' || Number.isNaN(at) || Date.now() - at > TOUCH_TTL_MS) {
      localStorage.removeItem(key);
      return null;
    }
    const params: Record<string, string> = {};
    for (const k of TOUCH_KEYS) {
      const val = (v.params as Record<string, unknown>)[k];
      if (typeof val === 'string' && val) params[k] = val;
    }
    return { params, path: v.path, at: v.at as string, ...(typeof v.ref === 'string' ? { ref: v.ref } : {}) };
  } catch {
    return null;
  }
}

export function saveTouches(): void {
  try {
    const touch = currentTouch();
    if (!touch) return; // Direct 재방문 · 새로고침(리퍼러 = 우리 사이트) — 기존 기록 유지
    const value = JSON.stringify(touch);
    if (!readTouch(TOUCH_FIRST_KEY)) localStorage.setItem(TOUCH_FIRST_KEY, value);
    localStorage.setItem(TOUCH_LAST_KEY, value);
  } catch {
    // 저장 불가(사생활 보호 모드 등) — 기록 없이 진행
  }
}

export function getTouches(): { first: Touch | null; last: Touch | null } {
  return { first: readTouch(TOUCH_FIRST_KEY), last: readTouch(TOUCH_LAST_KEY) };
}

// Append saved UTM params to a destination URL (Shopify checkout URL)
export function appendUtmToUrl(url: string): string {
  try {
    const stored = sessionStorage.getItem(UTM_STORAGE_KEY);
    const utm: Record<string, string> = stored ? JSON.parse(stored) : {};
    // Current page URL params take precedence over stored
    const currentParams = new URLSearchParams(window.location.search);
    UTM_KEYS.forEach((k) => {
      const v = currentParams.get(k);
      if (v) utm[k] = v;
    });
    if (Object.keys(utm).length === 0) return url;
    const u = new URL(url);
    Object.entries(utm).forEach(([k, v]) => u.searchParams.set(k, v));
    return u.toString();
  } catch {
    return url;
  }
}

const FBCLID_STORAGE_KEY = 'bm_fbc';

// Save Meta ad click id (fbclid) from current URL to sessionStorage (call once on app init).
// Stored as Meta's fbc format (fb.1.<capture_time_ms>.<fbclid>) so it can be forwarded to
// the Conversions API as-is. Only the first fbclid seen in a session is kept.
export function saveFbclid(): void {
  try {
    if (sessionStorage.getItem(FBCLID_STORAGE_KEY)) return;
    const fbclid = new URLSearchParams(window.location.search).get('fbclid');
    if (!fbclid) return;
    sessionStorage.setItem(FBCLID_STORAGE_KEY, `fb.1.${Date.now()}.${fbclid}`);
  } catch {
    // silent
  }
}

// Read the fbc value saved by saveFbclid(), falling back to the _fbc cookie if one exists
export function getFbc(): string | undefined {
  try {
    const stored = sessionStorage.getItem(FBCLID_STORAGE_KEY);
    if (stored) return stored;
    const cookie = document.cookie.split('; ').find((c) => c.startsWith('_fbc='));
    return cookie?.split('=')[1];
  } catch {
    return undefined;
  }
}

// Read the _fbp cookie (Meta browser id), if a client-side pixel has ever set one
export function getFbp(): string | undefined {
  try {
    const cookie = document.cookie.split('; ').find((c) => c.startsWith('_fbp='));
    return cookie?.split('=')[1];
  } catch {
    return undefined;
  }
}

// Manually decorate a URL with GA4 cross-domain linker (_gl parameter)
// GA4 auto-decorates <a> clicks but NOT programmatic navigations (window.location.href).
// We create a hidden <a>, let GA4 decorate it, then extract the _gl param.
export function decorateWithGaLinker(url: string): string {
  try {
    // Method 1: Create a temporary <a> element and let GA4 linker auto-decorate it
    const tempLink = document.createElement('a');
    tempLink.href = url;
    document.body.appendChild(tempLink);

    // GA4 linker uses MutationObserver or decorates synchronously on append.
    // Trigger a manual click event dispatch to force decoration.
    // Some GA4 implementations decorate on mousedown/click events.
    tempLink.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    tempLink.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));

    // Read the (possibly decorated) href
    const decoratedHref = tempLink.href;
    document.body.removeChild(tempLink);

    if (decoratedHref && decoratedHref !== url) {
      const decoratedUrl = new URL(decoratedHref);
      const glParam = decoratedUrl.searchParams.get('_gl');
      if (glParam) {
        const finalUrl = new URL(url);
        finalUrl.searchParams.set('_gl', glParam);
        return finalUrl.toString();
      }
    }
  } catch {
    // silent
  }

  try {
    // Method 2: Read from google_tag_data (internal GA4 state)
    // @ts-ignore
    const glBridge = window?.google_tag_data?.glBridgeState;
    if (glBridge?.generate) {
      // @ts-ignore
      const linkerParam = glBridge.generate();
      if (linkerParam) {
        const u = new URL(url);
        u.searchParams.set('_gl', linkerParam);
        return u.toString();
      }
    }
  } catch {
    // silent
  }

  try {
    // Method 3: Forward existing _gl from current page URL
    const glFromSearch = new URLSearchParams(window.location.search).get('_gl');
    if (glFromSearch) {
      const u = new URL(url);
      u.searchParams.set('_gl', glFromSearch);
      return u.toString();
    }
  } catch {
    // silent
  }

  // _gl 을 만들지 못하면 주소를 그대로 둔다.
  // (예전에는 _ga 쿠키 값으로 ?_ga=<client id> 를 붙였지만 GA4 교차 도메인 값이 아니라 GA4 가 쓰지 않는다.
  //  biteme-us.com → shop.biteme-us.com 결제는 같은 상위 도메인 쿠키로, biteme.one → 결제는 주문 속성 _ga_client 로 세션을 잇는다)
  return url;
}

// Safe navigation that works in in-app browsers
export function safeNavigate(url: string, options?: { newTab?: boolean }): void {
  const { newTab = true } = options || {};
  
  // Decorate with GA4 _gl parameter for cross-domain tracking
  const decoratedUrl = decorateWithGaLinker(url);
  
  if (isInAppBrowser()) {
    // In-app browsers often block window.open, use direct navigation
    window.location.href = decoratedUrl;
  } else if (newTab) {
    // Regular browsers - open in new tab
    const newWindow = window.open(decoratedUrl, '_blank');
    // Fallback if popup was blocked
    if (!newWindow || newWindow.closed || typeof newWindow.closed === 'undefined') {
      window.location.href = decoratedUrl;
    }
  } else {
    window.location.href = decoratedUrl;
  }
}
