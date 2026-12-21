// Shopify 맞춤 픽셀: 결제 화면 이벤트 → B2B GA4(G-H7171JQ75N) 또는 D2C GA4(G-LKM994B6GS)
//
// 넣는 곳: Shopify 관리자 → 설정 → 고객 이벤트 → 기존 맞춤 픽셀(B2C GA4) 열기 → 내용을 이 파일로 통째로 바꿔 저장
// (이 파일은 사이트 코드에서 쓰이지 않는다. Shopify 관리자에 넣을 코드의 원본 보관용)
//
// 보내는 이벤트 (begin_checkout은 사이트의 장바구니 Checkout / Buy Now 버튼에서 보낸다)
//   Shopify 신호                         → GA4 이벤트
//   checkout_shipping_info_submitted     → add_shipping_info (배송 방법 이름 = shipping_tier)
//   payment_info_submitted               → add_payment_info
//   checkout_completed                   → purchase (transaction_id = Shopify 주문 ID, value = 할인 후 상품 금액)
//
// 어느 GA4로 보내는지 (주문 속성은 사이트가 장바구니를 만들 때 붙임: src/lib/checkout-tracking.ts)
//   1) _test=1      고객 태그에 test → 아무 데도 보내지 않음 (test 계정은 B2B 태그도 있어서 가장 먼저 본다)
//   2) _site=b2b    biteme.one에서 로그인한 B2B 태그 고객 → B2B GA4
//   3) 그 외 전부    _site=b2c(biteme-us.com) 주문 + 표시 없는 biteme.one 주문 → D2C GA4
//
// 동작
// - 위 3개 이벤트만 보낸다. page_view, scroll, session_start 같은 자동 이벤트는 보내지 않는다.
//   (gtag.js를 불러오지 않고, gtag.js가 쓰는 것과 같은 GA4 수집 주소로 이 3개 이벤트만 직접 보낸다.
//    gtag.js를 픽셀 안에서 불러오면 픽셀의 격리된 틀(sandbox)에서 페이지 조회·스크롤을 자동으로 보내고,
//    쿠키를 읽지 못해 매번 새 세션을 시작한다.)
// - 사이트 방문과 같은 사람·같은 세션으로 이어 붙인다:
//   · D2C: 결제 화면(shop.biteme-us.com)에서 읽히는 biteme-us.com 공용 쿠키
//          _ga → 방문자 ID(cid), _ga_LKM994B6GS → 세션 ID(sid)·세션 횟수(sct)
//          쿠키를 못 읽으면(Shop Pay 등) _site=b2c 주문 속성 _ga_client, _ga_session 값을 쓴다.
//   · B2B: biteme.one 쿠키는 결제 화면 도메인과 달라 읽히지 않는다.
//          그래서 사이트가 결제 직전 biteme.one의 _ga, _ga_H7171JQ75N 값을
//          주문 속성 _ga_client, _ga_session으로 넘기고, 픽셀은 그 값을 쓴다.
//   세션 정보가 없거나 끝난 세션일 때만(사이트를 거치지 않고 결제 화면에 바로 온 경우, biteme.one에서 산 D2C 고객,
//   마지막 활동이 30분 넘게 지난 세션, 방문자 ID 없이 세션 값만 있는 경우 등) 새 세션으로 보낸다. 이때 주문 속성 _landing(첫 페이지 경로 + gclid·utm), _landing_ref(외부 리퍼러)를
//   페이지 주소(dl)·리퍼러(dr)로 보내 GA4가 유입 경로(google / cpc 등)를 분류하게 한다.
//   (_landing이 없는 주문은 예전처럼 (direct)/(not set)으로 잡힐 수 있다)
// - 주문 ID를 transaction_id로 보내므로, 완료 화면 새로고침 등으로 다시 실행돼도 GA4가 중복 구매로 세지 않는다.
// - 배송·결제 정보는 같은 결제 화면에서 고객이 고쳐 다시 제출해도 한 번만 보낸다.
// - Shop Pay·Apple Pay 같은 간편결제는 배송·결제 입력 단계를 건너뛰므로 그 두 이벤트가 없는 구매도 정상이다.

const DEBUG = false; // true: 브라우저 콘솔에 [GA4 pixel] 로그 + GA4 DebugView 표시. 테스트 끝나면 false로 바꿔 저장

const DESTINATIONS = {
  b2b: { label: 'B2B', ga4Id: 'G-H7171JQ75N', fallbackKey: 'bm_b2b_ga4_fallback' },
  d2c: { label: 'D2C', ga4Id: 'G-LKM994B6GS', fallbackKey: 'bm_b2c_ga4_fallback' },
};

const COLLECT_URL = 'https://www.google-analytics.com/g/collect';

function log(...args) {
  if (DEBUG) console.log('[GA4 pixel]', ...args);
}

function toNumber(money) {
  const n = parseFloat(money && money.amount);
  return Number.isFinite(n) ? n : undefined;
}

// 앞 금액이 없으면 다음 금액
function firstNumber(...moneys) {
  for (const m of moneys) {
    const n = toNumber(m);
    if (n !== undefined) return n;
  }
  return undefined;
}

// 사이트의 item_id(상품 GID: gid://shopify/Product/123)와 같은 형식으로 맞춘다
function toProductGid(id) {
  if (!id) return undefined;
  const s = String(id);
  return s.startsWith('gid://') ? s : `gid://shopify/Product/${s}`;
}

async function readCookie(name) {
  try {
    return (await browser.cookie.get(name)) || '';
  } catch (e) {
    return '';
  }
}

// _ga "GA1.1.123456789.1700000000" → 방문자 ID "123456789.1700000000"
function parseClientId(ga) {
  if (!ga) return undefined;
  const parts = ga.split('.');
  return parts.length >= 4 ? parts.slice(2).join('.') : undefined;
}

// _ga_XXXX → { sid: 세션 ID, sct: 세션 횟수 }
//   새 형식 "GS2.1.s1700000000$o3$g1$t1700000100$j0$l0$h0"
//   옛 형식 "GS1.1.1700000000.3.1.1700000100.0.0.0"
// 세션 쿠키 값 → { sid, sct, t(마지막 활동 시각, 초) }
//   GS2.1.s<sid>$o<sct>$g<참여>$t<시각>...   /   GS1.1.<sid>.<sct>.<참여>.<시각>...
function parseSession(value) {
  if (!value) return null;
  if (value.startsWith('GS2.')) {
    const fields = {};
    value.split('.').slice(2).join('.').split('$').forEach((f) => {
      if (f) fields[f[0]] = f.slice(1);
    });
    return fields.s ? { sid: fields.s, sct: fields.o || '1', t: Number(fields.t) || 0 } : null;
  }
  const parts = value.split('.');
  return parts.length >= 4 && parts[2] ? { sid: parts[2], sct: parts[3] || '1', t: Number(parts[5]) || 0 } : null;
}

// GA4 세션은 30분 동안 활동이 없으면 끝난다. 마지막 활동 시각이 그보다 오래된 세션 값은 쓰지 않는다
// (예: 장바구니를 만든 뒤 이탈 → 다음 날 Shop Pay로 결제하면 주문 속성의 어제 세션에 구매가 붙는다)
const SESSION_TIMEOUT_SEC = 30 * 60;
function liveSession(value) {
  const s = parseSession(value);
  if (!s) return null;
  if (s.t && Math.floor(Date.now() / 1000) - s.t > SESSION_TIMEOUT_SEC) return null;
  return s;
}

function getAttributes(checkout) {
  const map = {};
  (checkout.attributes || []).forEach((a) => {
    if (a && a.key) map[a.key] = a.value;
  });
  return map;
}

// 결제를 어디로 보낼지: 'b2b' | 'd2c' | null(보내지 않음)
function classify(checkout) {
  const attrs = getAttributes(checkout);
  if (attrs._test === '1') return null;
  return attrs._site === 'b2b' ? 'b2b' : 'd2c';
}

// 사이트 세션 정보가 없을 때 만든 방문자·세션을 결제 탭 안에서 이어 쓰기 위한 저장소
// (결제 완료 화면은 새 페이지로 열리므로, 저장해 두지 않으면 완료 화면에서 세션이 또 새로 시작된다)
async function loadFallback(key) {
  try {
    const raw = await browser.sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}
async function saveFallback(key, value) {
  try {
    await browser.sessionStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    // 저장 못 해도 이벤트 전송은 계속
  }
}

// 사이트 방문자·세션 원본 값 (B2B: 주문 속성, D2C: 결제 화면 쿠키 → 없으면 _site=b2c 주문 속성)
async function readSiteIdentity(dest, checkout) {
  const attrs = getAttributes(checkout);
  if (dest === 'b2b') {
    return { ga: attrs._ga_client || '', session: attrs._ga_session || '', from: '주문 속성' };
  }
  const sessionCookie = `_ga_${DESTINATIONS.d2c.ga4Id.replace(/^G-/, '')}`; // _ga_LKM994B6GS
  const [ga, session] = await Promise.all([readCookie('_ga'), readCookie(sessionCookie)]);
  if (ga && liveSession(session)) return { ga, session, from: '쿠키' };
  // biteme.one 주문의 _ga_client/_ga_session은 다른 GA4(B2B)의 세션이라 D2C에 쓰지 않는다
  if (attrs._site === 'b2c' && attrs._ga_client && liveSession(attrs._ga_session)) {
    return { ga: attrs._ga_client, session: attrs._ga_session, from: '주문 속성' };
  }
  // 이어 쓸 세션이 없어도 방문자 ID는 살린다 (새 세션을 같은 방문자로 시작)
  if (!ga && attrs._site === 'b2c' && attrs._ga_client) {
    return { ga: attrs._ga_client, session: attrs._ga_session, from: '주문 속성' };
  }
  return { ga, session, from: '쿠키' };
}

// 새 세션을 시작할 때 GA4에 알릴 첫 유입 (주문 속성 _landing, _landing_ref)
//   _landing "/product/x?gclid=...&utm_source=..." → 주문한 사이트 주소를 앞에 붙인 전체 주소
function readLanding(checkout) {
  const attrs = getAttributes(checkout);
  const path = attrs._landing || '';
  if (!path.startsWith('/')) return null;
  const origin = attrs._site === 'b2c' ? 'https://www.biteme-us.com' : 'https://biteme.one';
  const ref = /^https:\/\/[^/?#\s]+\/$/.test(attrs._landing_ref || '') ? attrs._landing_ref : undefined;
  return { url: origin + path, ref };
}

// 방문자·세션 정보는 페이지마다, 보낼 곳마다 한 번만 정한다
const identities = {};
function getIdentity(dest, checkout) {
  if (!identities[dest]) {
    identities[dest] = (async () => {
      const { fallbackKey } = DESTINATIONS[dest];
      const site = await readSiteIdentity(dest, checkout);
      const clientId = parseClientId(site.ga);
      // 30분 넘게 활동이 없던 세션 값은 버리고 새 세션으로 보낸다
      const s = clientId ? liveSession(site.session) : null;
      let identity;
      if (clientId && s) {
        // 보통의 경우: 사이트 방문자·세션을 그대로 이어 쓴다 (유입 경로는 사이트 세션 것 그대로 — landing 보내지 않음)
        identity = { cid: clientId, sid: s.sid, sct: s.sct, newSession: false, newVisitor: false, landing: null };
      } else {
        // 이어 쓸 사이트 세션이 없는 경우: 이 결제 탭 전용 새 세션 (한 번만 시작)
        // 방문자 ID 없이 사이트 세션 ID만 쓰면 엉뚱한 세션 중간에 새 유입 경로가 끼어들므로, 세션은 항상 새로 만든다.
        const saved = await loadFallback(fallbackKey);
        if (saved && saved.cid && saved.sid) {
          // 같은 결제 탭의 다음 페이지(완료 화면 등): 앞에서 시작한 세션·방문자를 그대로 이어 쓴다.
          // 이 세션은 첫 유입 주소로 시작했으므로, 유입 경로가 중간에 바뀌지 않게 같은 주소를 계속 보낸다
          identity = {
            cid: saved.cid, sid: saved.sid, sct: saved.sct || '1',
            newSession: false, newVisitor: false, landing: readLanding(checkout),
          };
        } else {
          const now = Math.floor(Date.now() / 1000);
          const prev = parseSession(site.session); // 끝난 사이트 세션이면 세션 횟수만 이어서 +1
          identity = {
            cid: clientId || `${Math.floor(Math.random() * 2147483647)}.${now}`,
            sid: String(now),
            sct: clientId && prev ? String((Number(prev.sct) || 0) + 1) : '1',
            newSession: true,
            newVisitor: !clientId,
            // 새 세션을 시작할 때만 첫 유입 주소·리퍼러를 보낸다
            landing: readLanding(checkout),
          };
          await saveFallback(fallbackKey, { cid: identity.cid, sid: identity.sid, sct: identity.sct });
        }
      }
      log(`${DESTINATIONS[dest].label} 방문자·세션`, {
        출처: site.from,
        사이트_방문자_ID: !!clientId,
        사이트_세션_이어씀: !!(clientId && s),
        ...identity,
      });
      return identity;
    })();
  }
  return identities[dest];
}

// 보낼 곳과 checkout을 돌려준다. 보내지 않을 결제면 null
function route(event) {
  const checkout = event.data && event.data.checkout;
  if (!checkout) return null;
  const dest = classify(checkout);
  if (!dest) {
    log(`${event.name}: test 계정 주문 → 보내지 않음`);
    return null;
  }
  return { checkout, dest };
}

function buildItems(checkout) {
  return (checkout.lineItems || []).map((li) => {
    const v = li.variant || {};
    const p = v.product || {};
    return {
      item_id: toProductGid(p.id),
      item_name: p.title || li.title,
      item_brand: p.vendor || undefined,
      item_category: p.type || undefined,
      item_variant: v.title && v.title !== 'Default Title' ? v.title : undefined,
      price: toNumber(v.price),
      quantity: li.quantity,
    };
  });
}

function buildCoupon(checkout) {
  return (checkout.discountApplications || [])
    .filter((d) => d && d.type === 'DISCOUNT_CODE' && d.title)
    .map((d) => d.title)
    .join(',') || undefined;
}

// 같은 결제(checkout.token)에서 같은 이벤트는 한 번만
const sent = new Set();
function once(checkout, name) {
  const key = `${checkout.token || ''}:${name}`;
  if (sent.has(key)) {
    log(`${name}: 이미 보냄 → 건너뜀`);
    return false;
  }
  sent.add(key);
  return true;
}

// GA4 상품 형식: id…~nm…~br…~ca…~va…~pr…~qt… (값 안의 ~ 는 구분자와 겹치므로 뺀다)
function encodeItem(item) {
  const clean = (v) => String(v).replace(/~/g, ' ');
  const fields = [
    ['id', item.item_id], ['nm', item.item_name], ['br', item.item_brand],
    ['ca', item.item_category], ['va', item.item_variant], ['pr', item.price], ['qt', item.quantity],
  ];
  return fields.filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => k + clean(v)).join('~');
}

const hitCounts = { b2b: 0, d2c: 0 };
const pageId = String(Math.floor(Math.random() * 2147483647));

// 이벤트 1건을 GA4로 보낸다 (gtag.js가 보내는 것과 같은 수집 주소·형식)
async function send(dest, checkout, name, event, { currency, items, ...params }) {
  const { ga4Id, label } = DESTINATIONS[dest];
  const id = await getIdentity(dest, checkout);
  const ctx = event.context || {};
  const doc = ctx.document || {};
  const nav = ctx.navigator || {};
  const screen = (ctx.window && ctx.window.screen) || {};
  const hit = ++hitCounts[dest];

  const q = new URLSearchParams();
  q.set('v', '2');
  q.set('tid', ga4Id);
  q.set('cid', id.cid);
  q.set('sid', id.sid);
  q.set('sct', id.sct);
  q.set('seg', '1'); // 참여 세션
  q.set('_p', pageId);
  q.set('_s', String(hit));
  if (id.newSession && hit === 1) {
    q.set('_ss', '1'); // 사이트 세션이 없을 때만: 이 이벤트로 새 세션 시작
    q.set('_nsi', '1');
    if (id.newVisitor) q.set('_fv', '1');
  }
  if (id.landing) {
    // 사이트 세션을 못 이어 붙인 결제: 첫 유입 주소·리퍼러로 보내 GA4가 유입 경로를 분류하게 한다
    q.set('dl', id.landing.url);
    if (id.landing.ref) q.set('dr', id.landing.ref);
  } else if (doc.location && doc.location.href) {
    q.set('dl', doc.location.href);
  }
  if (doc.title) q.set('dt', doc.title);
  if (nav.language) q.set('ul', String(nav.language).toLowerCase());
  if (screen.width && screen.height) q.set('sr', `${screen.width}x${screen.height}`);
  // 사이트 세션을 이어 쓰는 경우: 유입 경로가 결제 화면으로 바뀌지 않도록 이전 페이지 주소(dr)는 보내지 않는다
  q.set('en', name);
  if (currency) q.set('cu', currency);
  if (DEBUG) {
    q.set('_dbg', '1'); // GA4 관리자 → DebugView에서 바로 보이게
    q.set('ep.debug_mode', 'true');
  }
  Object.entries(params).forEach(([k, v]) => {
    if (v === undefined || v === null || v === '') return;
    q.set(typeof v === 'number' ? `epn.${k}` : `ep.${k}`, String(v));
  });
  (items || []).forEach((item, i) => q.set(`pr${i + 1}`, encodeItem(item)));

  try {
    await fetch(`${COLLECT_URL}?${q.toString()}`, { method: 'POST', mode: 'no-cors', keepalive: true });
    log(`${label} GA4(${ga4Id}) ${name} 전송`, { currency, ...params, items });
  } catch (e) {
    log(`${label} GA4 ${name} 전송 실패`, e);
  }
}

// 배송 정보 입력 완료 → add_shipping_info
analytics.subscribe('checkout_shipping_info_submitted', async (event) => {
  const r = route(event);
  if (!r || !once(r.checkout, 'add_shipping_info')) return;
  const { checkout, dest } = r;

  const delivery = checkout.delivery && checkout.delivery.selectedDeliveryOptions;
  const shippingTier = (delivery && delivery[0] && delivery[0].title) || undefined;

  await send(dest, checkout, 'add_shipping_info', event, {
    currency: checkout.currencyCode,
    value: firstNumber(checkout.subtotalPrice, checkout.totalPrice), // 상품 금액 기준
    coupon: buildCoupon(checkout),
    shipping_tier: shippingTier,
    items: buildItems(checkout),
  });
});

// 결제 수단 입력 완료 → add_payment_info
analytics.subscribe('payment_info_submitted', async (event) => {
  const r = route(event);
  if (!r || !once(r.checkout, 'add_payment_info')) return;
  const { checkout, dest } = r;

  // 결제 수단 이름은 Shopify가 이 시점에 넘겨줄 때만 들어간다 (없으면 비워 둠)
  const tx = (checkout.transactions || [])[0];
  const paymentType = (tx && ((tx.paymentMethod && tx.paymentMethod.name) || tx.gateway)) || undefined;

  await send(dest, checkout, 'add_payment_info', event, {
    currency: checkout.currencyCode,
    value: firstNumber(checkout.subtotalPrice, checkout.totalPrice),
    coupon: buildCoupon(checkout),
    payment_type: paymentType,
    items: buildItems(checkout),
  });
});

// 결제 완료 → purchase
analytics.subscribe('checkout_completed', async (event) => {
  const r = route(event);
  if (!r) return;
  const { checkout, dest } = r;

  // transaction_id는 Shopify 숫자 주문 ID(예: 7022474526774)로 통일 — Google & YouTube 앱이 보내던 형식과 같다.
  // 혹시 gid://shopify/Order/7022474526774 형태로 오면 숫자만 남긴다. 없으면 다른 값으로 대신 보내지 않는다
  const rawOrderId = checkout.order && checkout.order.id;
  const orderId = rawOrderId ? String(rawOrderId).replace(/^gid:\/\/shopify\/Order\//, '') : '';
  if (!/^\d+$/.test(orderId)) {
    log(rawOrderId ? 'purchase: 숫자 주문 ID 형식 아님 → 보내지 않음' : 'purchase: 주문 ID 없음 → 보내지 않음', rawOrderId);
    return;
  }
  if (!once(checkout, 'purchase')) return;

  // value = 할인 후 상품 금액(배송비·세금 전) → Shopify 매출과 같은 기준. 배송비·세금은 shipping, tax로 따로 보낸다
  // (총액에서 배송비를 빼는 방식은 배송비 할인이 있을 때 할인 전 배송비가 빠져 매출이 적게 잡힐 수 있어 쓰지 않음)
  // 관세(Duties)는 GA4에 넣을 항목이 없어 보내지 않는다 → 총액과 value+tax+shipping의 차이 = 관세
  const payload = {
    transaction_id: String(orderId),
    currency: checkout.currencyCode,
    value: toNumber(checkout.subtotalPrice),
    tax: toNumber(checkout.totalTax) || 0,
    shipping: toNumber(checkout.shippingLine && checkout.shippingLine.price) || 0,
    coupon: buildCoupon(checkout),
    items: buildItems(checkout),
  };
  const sum = payload.value !== undefined
    ? Math.round((payload.value + payload.tax + payload.shipping) * 100) / 100
    : undefined;
  const total = toNumber(checkout.totalPrice);
  log('purchase 금액 대조용 (GA4로는 안 보냄)', {
    보낼_곳: DESTINATIONS[dest].label,
    총액_totalPrice: total,
    'value+tax+shipping': sum,
    '차이(관세 등)': total !== undefined && sum !== undefined ? Math.round((total - sum) * 100) / 100 : undefined,
  });
  await send(dest, checkout, 'purchase', event, payload);
});
