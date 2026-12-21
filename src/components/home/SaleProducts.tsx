import { useEffect, useState, useRef, useCallback } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { ShopifyProduct, fetchProductsByIds } from "@/lib/shopify";
import { ProductOptionDialog } from "@/components/shop/ProductOptionDialog";
import { ProductCard } from "@/components/shop/ProductCard";
import { useAutoDiscounts } from "@/lib/autoDiscount";

const MAX_PRODUCTS = 20;
// 상품이 이보다 적으면 칸을 숨긴다 — 1~3개만 걸린 소규모 할인은 홈 칸으로 보여주지 않음
const MIN_PRODUCTS = 4;

// 홈 SALE 칸 — Shopify 자동 할인이 걸린 상품을 할인율 큰 순으로 모아 보여준다.
// 할인 상품이 MIN_PRODUCTS개 미만이면 칸이 숨고, 제목은 진행 중인 행사 배지를 따른다 (CHRISTMAS → "CHRISTMAS SALE").
export function SaleProducts() {
  const navigate = useNavigate();
  const { saleProductIds, mainBadge } = useAutoDiscounts();
  const [products, setProducts] = useState<ShopifyProduct[]>([]);
  const [optionDialogOpen, setOptionDialogOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<ShopifyProduct | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const idsKey = saleProductIds.slice(0, MAX_PRODUCTS * 2).join(",");

  const updateScrollButtons = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 0);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  }, []);

  useEffect(() => {
    updateScrollButtons();
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener("scroll", updateScrollButtons, { passive: true });
    window.addEventListener("resize", updateScrollButtons);
    return () => {
      el.removeEventListener("scroll", updateScrollButtons);
      window.removeEventListener("resize", updateScrollButtons);
    };
  }, [products, updateScrollButtons]);

  useEffect(() => {
    if (!idsKey) {
      setProducts([]);
      return;
    }
    let cancelled = false;
    // 품절 상품을 빼고도 채울 수 있게 두 배수로 불러온다
    fetchProductsByIds(idsKey.split(",").map((id) => `gid://shopify/Product/${id}`))
      .then((nodes) => {
        if (cancelled) return;
        setProducts(
          nodes
            .filter((node): node is ShopifyProduct["node"] => !!node && node.variants.edges.some((v) => v.node.availableForSale))
            .slice(0, MAX_PRODUCTS)
            .map((node) => ({ node })),
        );
      })
      .catch(console.error);
    return () => {
      cancelled = true;
    };
  }, [idsKey]);

  const scroll = (direction: "left" | "right") => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({ left: direction === "left" ? -el.clientWidth : el.clientWidth, behavior: "smooth" });
  };

  if (products.length < MIN_PRODUCTS) return null;

  const title = mainBadge && mainBadge !== "SALE" ? (mainBadge.includes("SALE") ? mainBadge : `${mainBadge} SALE`) : "SALE";

  return (
    <section className="md:mt-24 md:pb-8 animate-fade-up">
      <div className="max-w-7xl mx-auto px-4 mb-8">
        <h2 className="text-base font-bold text-foreground text-center md:text-xl">{title}</h2>
      </div>

      <div className="relative group max-w-7xl mx-auto px-4">
        <div className="overflow-hidden">
          <div ref={scrollRef} className="flex gap-3 md:gap-4 overflow-x-auto pb-2 scrollbar-hide">
            {products.map((product) => (
              <div key={product.node.id} className="flex-shrink-0 w-40 md:w-[calc((100%-4rem)/5)]">
                <ProductCard
                  product={product}
                  onClick={() => navigate(`/product/${product.node.handle}`)}
                  onAddToCart={() => { setSelectedProduct(product); setOptionDialogOpen(true); }}
                />
              </div>
            ))}
          </div>
        </div>

        {canScrollLeft && (
          <button onClick={() => scroll("left")} aria-label="Previous" className="absolute left-0 top-1/2 -translate-y-1/2 -translate-x-2 md:-translate-x-4 z-10 bg-white shadow-md rounded-full p-1.5 md:p-2 opacity-0 group-hover:opacity-100 md:opacity-100 transition-opacity">
            <ChevronLeft className="h-5 w-5 text-foreground" />
          </button>
        )}
        {canScrollRight && (
          <button onClick={() => scroll("right")} aria-label="Next" className="absolute right-0 top-1/2 -translate-y-1/2 translate-x-2 md:translate-x-4 z-10 bg-white shadow-md rounded-full p-1.5 md:p-2 opacity-0 group-hover:opacity-100 md:opacity-100 transition-opacity">
            <ChevronRight className="h-5 w-5 text-foreground" />
          </button>
        )}
      </div>

      <ProductOptionDialog product={selectedProduct} open={optionDialogOpen} onOpenChange={setOptionDialogOpen} />
    </section>
  );
}
