import { lazy, Suspense, useEffect } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation, useParams } from "react-router-dom";
import { trackPageView } from "@/lib/ga4-pageview";
import { saveUtmParams, saveFbclid } from "@/lib/browser-utils";
import { useAuthStore, fetchB2BDiscountRate } from "@/stores/authStore";
import { isLoggedIn as isCustomerSessionValid } from "@/lib/customer-auth";
import { IS_B2C_SITE } from "@/lib/site";
import { rememberWholesale } from "@/lib/food-region";
import Index from "./pages/Index";
import ProductDetail from "./pages/ProductDetail";
import CheckoutReturn from "./pages/CheckoutReturn";
import ContactUs from "./pages/ContactUs";
import Affiliate from "./pages/Affiliate";
import NotFound from "./pages/NotFound";
import PrivacyPolicy from "./pages/PrivacyPolicy";
import TermsOfUse from "./pages/TermsOfUse";
import AffiliateTerms from "./pages/AffiliateTerms";
import MyPage from "./pages/MyPage";
import OrderHistory from "./pages/OrderHistory";
import StoreCreditHistory from "./pages/StoreCreditHistory";
import FavoritesPage from "./pages/FavoritesPage";
import WishlistPage from "./pages/WishlistPage";
import Checkout from "./pages/Checkout";
import AuthCallback from "./pages/AuthCallback";
import GuestOrderLookup from "./pages/GuestOrderLookup";
import B2BApply from "./pages/B2BApply";
import AdminDashboard from "./pages/AdminDashboard";
import DiscountRedirect from "./pages/DiscountRedirect";
import PopupOffline from "./pages/PopupOffline";
import BlogList from "./pages/BlogList";
import BlogPost from "./pages/BlogPost";
import NewProductsPage from "./pages/NewProducts";
import RefundPolicy from "./pages/RefundPolicy";
import About from "./pages/About";
import AffiliateLink from "./pages/AffiliateLink";
import MyAffiliate from "./pages/MyAffiliate";
// 왓츠앱 버튼은 첫구매 쿠폰 팝업 라이브 후 정리 예정 — 파일은 남겨두고 Chat 버튼으로 교체
import { ChatButton } from "./components/layout/ChatButton";
import { AnnouncementBar } from "./components/layout/AnnouncementBar";
import { PetProfilePrompt } from "./components/account/PetProfile";
import { EmailPopup } from "./components/email-popup/EmailPopup";

// Admin screens load on demand so their code (and fixed sender details) stays out of the store bundle.
const ManageLayout = lazy(() => import("./components/admin/ManageLayout"));
const B2BAdmin = lazy(() => import("./pages/B2BAdmin"));
const AffiliateAdmin = lazy(() => import("./pages/AffiliateAdmin"));

const queryClient = new QueryClient();

function ShopifyProductRedirect() {
  const { handle } = useParams();
  return <Navigate to={`/product/${handle}`} replace />;
}

function ShopifyCollectionRedirect() {
  const { handle } = useParams();
  return <Navigate to={`/?collection=${handle}`} replace />;
}

function GA4PageViewTracker() {
  const location = useLocation();
  useEffect(() => {
    trackPageView(location.pathname + location.search);
  }, [location.pathname, location.search]);
  return null;
}

function UtmCapture() {
  useEffect(() => {
    saveUtmParams();
    saveFbclid();
  }, []);
  return null;
}

function B2BDiscountSync() {
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn);
  const isB2B = useAuthStore((s) => s.isB2B);
  const user = useAuthStore((s) => s.user);
  useEffect(() => {
    if (!isLoggedIn || !user) return;
    if (!isCustomerSessionValid()) {
      useAuthStore.getState().logout();
      return;
    }
    const email = user.shopifyEmail || user.email;
    if (!email) return;
    fetch('/api/customer-tags', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    })
      .then(r => r.json())
      .then(data => {
        const tags: string[] = data.tags || [];
        const b2b = tags.some(t => t.toUpperCase() === 'B2B');
        useAuthStore.getState().setB2B(b2b);
        if (rememberWholesale(b2b)) {
          window.location.reload();
          return;
        }
        if (b2b) fetchB2BDiscountRate();
      })
      .catch(() => {});
  }, [isLoggedIn, user]);
  useEffect(() => {
    if (isB2B) fetchB2BDiscountRate();
  }, [isB2B]);
  return null;
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <BrowserRouter>
        <GA4PageViewTracker />
        <UtmCapture />
        <B2BDiscountSync />
        <Toaster />
        <Sonner closeButton />
        <AnnouncementBar />
        <Routes>
          <Route path="/" element={<Index />} />
          <Route path="/product/:id" element={<ProductDetail />} />
          <Route path="/checkout" element={<Checkout />} />
          <Route path="/checkout-return" element={<CheckoutReturn />} />
          <Route path="/contact" element={<ContactUs />} />
          {/* B2C는 예전 어필리에이트 신청서 대신 마이페이지 Affiliate로 */}
          <Route path="/affiliate" element={IS_B2C_SITE ? <Navigate to="/mypage/affiliate" replace /> : <Affiliate />} />
          <Route path="/about" element={<About />} />
          <Route path="/privacy" element={<PrivacyPolicy />} />
          <Route path="/terms" element={<TermsOfUse />} />
          <Route path="/affiliate-terms" element={<AffiliateTerms />} />
          <Route path="/refund-policy" element={<RefundPolicy />} />
          <Route path="/mypage" element={<MyPage />} />
          <Route path="/mypage/order-history" element={<OrderHistory />} />
          <Route path="/mypage/store-credit" element={<StoreCreditHistory />} />
          <Route path="/mypage/favorites" element={<FavoritesPage />} />
          {/* B2C 어필리에이트 — 파트너 대시보드, 파트너 링크 /a/{코드} */}
          {IS_B2C_SITE && <Route path="/mypage/affiliate" element={<MyAffiliate />} />}
          {IS_B2C_SITE && <Route path="/a/:code" element={<AffiliateLink />} />}
          <Route path="/favorites" element={<FavoritesPage />} />
          <Route path="/auth/callback" element={<AuthCallback />} />
          <Route path="/guest-order" element={<GuestOrderLookup />} />
          <Route path="/wishlist" element={<WishlistPage />} />
          {/* B2C 사이트에는 도매 신청 페이지가 없다 (없는 주소로 처리) */}
          {!IS_B2C_SITE && <Route path="/mypage/b2b-apply" element={<B2BApply />} />}
          <Route path="/manage" element={<Suspense fallback={null}><ManageLayout /></Suspense>}>
            <Route index element={<Navigate to="b2b" replace />} />
            <Route path="b2b" element={<B2BAdmin />} />
            <Route path="affiliate" element={<AffiliateAdmin />} />
          </Route>
          <Route path="/admin" element={<AdminDashboard />} />
          <Route path="/popup-offline-stores" element={<PopupOffline />} />
          <Route path="/blog" element={<BlogList />} />
          <Route path="/blog/:slug" element={<BlogPost />} />
          <Route path="/new-products" element={<NewProductsPage />} />
          <Route path="/discount/:code" element={<DiscountRedirect />} />
          <Route path="/products/:handle" element={<ShopifyProductRedirect />} />
          <Route path="/collections/:handle" element={<ShopifyCollectionRedirect />} />
          <Route path="/collections" element={<Navigate to="/" replace />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
        {/* 고객 문의 채팅(Shopify Inbox) — B2C 사이트 전용. B2B는 이메일 문의만 */}
        {IS_B2C_SITE && <ChatButton />}
        <PetProfilePrompt />
        {/* 첫구매 쿠폰 · 이메일 수집 팝업 — B2C 사이트 전용 */}
        {IS_B2C_SITE && <EmailPopup />}
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
