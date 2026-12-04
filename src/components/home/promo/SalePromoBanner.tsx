import { usePromoBanners } from "./promoData";
import { PromoLink } from "./PromoLink";

// SALE 칸 바로 아래 배너 — Shopify promo_banner 중 위치 '세일 아래'의 첫 번째(순서 가장 앞) 1장
export function SalePromoBanner() {
  const [promo] = usePromoBanners("세일 아래");
  if (!promo) return null;

  return (
    <section className="px-4 md:px-0 md:mt-16">
      <PromoLink href={promo.href} className="block">
        <picture>
          <source media="(min-width: 768px)" srcSet={promo.pcImage} />
          <img src={promo.mobileImage} alt={promo.title} className="w-full aspect-[2/1] md:aspect-[5/1] object-cover" />
        </picture>
      </PromoLink>
    </section>
  );
}
