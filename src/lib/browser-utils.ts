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

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const;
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
  // 첫 유입 정보도 같은 시점에 저장 (App.tsx의 기존 호출 한 곳으로 처리)
  saveLanding();
}

// ── 첫 유입 정보 (GA4 구매 유입 경로용) ──
// 세션의 첫 페이지 경로 + 광고·캠페인 값(gclid 등)과 외부 리퍼러를 저장해 두었다가,
// 결제 때 주문 속성(_landing, _landing_ref)으로 넘긴다 (src/lib/checkout-tracking.ts).
// Shopify 맞춤 픽셀이 사이트 세션을 이어 붙이지 못해 구매 이벤트로 새 세션을 시작할 때
// 이 값을 페이지 주소·리퍼러로 보내 GA4가 유입 경로(google / cpc 등)를 분류하게 한다.
const LANDING_KEYS = ['gclid', 'gbraid', 'wbraid', ...UTM_KEYS] as const;
const LANDING_STORAGE_KEY = 'bm_landing';
const OWN_HOST_PATTERN = /(^|\.)(biteme\.one|biteme-us\.com)$/i;

export type Landing = { path: string; ref?: string };

export function saveLanding(): void {
  try {
    if (sessionStorage.getItem(LANDING_STORAGE_KEY)) return; // 첫 유입만 유지
    const current = new URLSearchParams(window.location.search);
    const kept = new URLSearchParams();
    LANDING_KEYS.forEach((k) => {
      const v = current.get(k);
      if (v) kept.set(k, v);
    });
    const query = kept.toString();
    const landing: Landing = { path: window.location.pathname + (query ? `?${query}` : '') };

    // 외부 사이트에서 들어온 경우만 리퍼러 저장 (주소 뒤 경로·검색어는 빼고 도메인만)
    if (document.referrer) {
      const ref = new URL(document.referrer);
      if (!OWN_HOST_PATTERN.test(ref.hostname)) landing.ref = `${ref.origin}/`;
    }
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

  // Method 4: Build _gl from _ga cookie (client_id based)
  try {
    const gaCookie = document.cookie.split('; ').find(c => c.startsWith('_ga='));
    if (gaCookie) {
      const gaValue = gaCookie.split('=')[1]; // GA1.1.XXXXXXXXXX.XXXXXXXXXX
      const parts = gaValue?.split('.');
      if (parts && parts.length >= 4) {
        const clientId = parts.slice(2).join('.');
        // Construct a basic _gl parameter with client_id
        // Format: 1~<version>~<client_id_hash>
        const u = new URL(url);
        u.searchParams.set('_ga', clientId);
        return u.toString();
      }
    }
  } catch {
    // silent
  }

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
