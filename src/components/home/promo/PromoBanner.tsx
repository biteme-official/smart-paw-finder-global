import { PromoBannerDesktop } from "./PromoBannerDesktop";
import { PromoBannerMobile } from "./PromoBannerMobile";
import { usePromoBanners } from "./promoData";

export function PromoBanner() {
  const promos = usePromoBanners("하단 캐러셀");
  return (
    <>
      <PromoBannerDesktop promos={promos} />
      <PromoBannerMobile promos={promos} />
    </>
  );
}
