import { useNavigate } from "react-router-dom";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { PageHeader } from "@/components/layout/PageHeader";
import { ShieldCheck, Sparkles, BadgePercent, Heart } from "lucide-react";
import { IS_B2C_SITE } from "@/lib/site";

const SOCIAL_LINKS = [
  { label: "Official",  platform: "Instagram", href: "https://www.instagram.com/biteme.co.kr/" },
  { label: "Japan",     platform: "Instagram", href: "https://www.instagram.com/biteme_jp/"    },
  { label: "Global",    platform: "Instagram", href: "https://www.instagram.com/biteme_global/" },
  { label: "TikTok",   platform: "TikTok",    href: "https://www.tiktok.com/@biteme.co.kr"    },
  { label: "YouTube",  platform: "YouTube",   href: "https://www.youtube.com/@biteme.official" },
];

function SocialIcon({ platform }: { platform: string }) {
  if (platform === "Instagram") return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
  if (platform === "TikTok") return (
    <svg viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5">
      <path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-2.88 2.5 2.89 2.89 0 01-2.89-2.89 2.89 2.89 0 012.89-2.89c.28 0 .54.04.79.1V9.01a6.27 6.27 0 00-.79-.05 6.34 6.34 0 00-6.34 6.34 6.34 6.34 0 006.34 6.34 6.34 6.34 0 006.33-6.34V8.69a8.18 8.18 0 004.78 1.52V6.76a4.85 4.85 0 01-1.01-.07z" />
    </svg>
  );
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className="h-6 w-6">
      <polygon points="6,3 6,21 20,12" />
    </svg>
  );
}

const MISSIONS = [
  {
    icon: ShieldCheck,
    title: "Trustworthy Products",
    desc: "We carefully select every brand and product we carry — only recommending what we would confidently give to our own pets. Transparent processes and quality ingredients, always.",
  },
  {
    icon: Sparkles,
    title: "Personalized Curation",
    desc: "Every pet is unique. From hypoallergenic treats to size-varied accessories, BITE ME offers solutions tailored to each pet's individual needs.",
  },
  {
    icon: BadgePercent,
    title: "Fair Pricing",
    desc: "We believe great quality shouldn't come at an unreasonable price. Every product is priced so you can feel good about what you're getting.",
  },
  {
    icon: Heart,
    title: "Better Future for Animals",
    desc: "Through volunteer programs and adoption campaigns, we work to improve conditions for animals and help normalize pet adoption culture.",
  },
];

export default function About() {
  const navigate = useNavigate();

  const handleSearch = (query: string) => {
    navigate(query ? `/?q=${encodeURIComponent(query)}` : "/");
  };

  return (
    <div className="bg-background min-h-screen flex flex-col">
      <Header onSearch={handleSearch} />

      <main className="flex-1">

        <PageHeader
          title={<>Making every day<br />meaningful — together.</>}
          description={
            <>
              Pets age six times faster than we do. BITE ME exists to make every one of those days count —
              with products designed to bring joy, health, and comfort to dogs and their people around the world.
            </>
          }
        />

        <div className="border-t border-zinc-200 max-w-5xl mx-auto" />

        {/* Mission */}
        <section className="bg-zinc-50 py-10 md:py-14">
          <div className="max-w-4xl mx-auto px-6">
            <h2 className="text-2xl md:text-3xl font-bold text-foreground text-center mb-2">Our Missions</h2>
            <p className="text-muted-foreground text-center text-sm mb-10">The four values that guide everything we do.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              {MISSIONS.map(({ icon: Icon, title, desc }) => (
                <div key={title} className="bg-card border border-border p-6 flex gap-4">
                  <span className="shrink-0 w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center mt-0.5">
                    <Icon className="h-5 w-5 text-primary" />
                  </span>
                  <div>
                    <p className="font-semibold text-foreground mb-1">{title}</p>
                    <p className="text-sm text-muted-foreground leading-relaxed">{desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <div className="border-t border-zinc-200 max-w-5xl mx-auto" />

        {/* Policies */}
        <section className="max-w-4xl mx-auto px-6 py-10 md:py-14 text-center">
          <h2 className="text-2xl font-bold text-foreground mb-8">Our Policies</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm text-left">
            <a href="/refund-policy" className="border border-border p-5 hover:border-primary/50 transition-colors group">
              <p className="font-semibold text-foreground mb-1 group-hover:text-primary transition-colors">Shipping & Returns</p>
              <p className="text-muted-foreground">International shipping, return & refund policy.</p>
            </a>
            <a href="/privacy" className="border border-border p-5 hover:border-primary/50 transition-colors group">
              <p className="font-semibold text-foreground mb-1 group-hover:text-primary transition-colors">Privacy Policy</p>
              <p className="text-muted-foreground">How we collect, use, and protect your data.</p>
            </a>
            <a href="/terms" className="border border-border p-5 hover:border-primary/50 transition-colors group">
              <p className="font-semibold text-foreground mb-1 group-hover:text-primary transition-colors">Terms of Use</p>
              <p className="text-muted-foreground">Terms governing the use of our service.</p>
            </a>
          </div>
        </section>

        <div className="border-t border-zinc-200 max-w-5xl mx-auto" />

        {/* Social Media */}
        <section className="max-w-4xl mx-auto px-6 pt-6 pb-10 md:pt-8 md:pb-14 text-center">
          <h2 className="text-2xl font-bold text-foreground mb-2">Social Media</h2>
          <p className="text-sm text-muted-foreground mb-4">Check out more about our brand</p>
          <div className="flex justify-center items-start gap-5">
            {SOCIAL_LINKS.map(({ label, platform, href }) => (
              <a
                key={label}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center gap-2 group"
              >
                <span className="w-10 h-10 rounded-full bg-zinc-400 group-hover:bg-zinc-500 transition-colors flex items-center justify-center text-white">
                  <SocialIcon platform={platform} />
                </span>
                <span className="text-xs text-muted-foreground">{label}</span>
              </a>
            ))}
          </div>
        </section>

        {/* 미국몰 전용: 회사 정보 — Merchant Center 허위 표시 정책 대응(브랜드–운영 법인 관계·주소·문의처 명시) */}
        {IS_B2C_SITE && (
          <>
            <div className="border-t border-zinc-200 max-w-5xl mx-auto" />
            <section className="max-w-4xl mx-auto px-6 pt-6 pb-10 md:pt-8 md:pb-14 text-center">
              <h2 className="text-2xl font-bold text-foreground mb-4">Company Information</h2>
              <div className="text-sm text-muted-foreground leading-relaxed space-y-1">
                <p className="text-foreground font-medium">Bite Me is a brand operated by BITE ME INC.</p>
                <p>8F, 10 Teheran-ro 20-gil, Gangnam-gu, Seoul 06235, Republic of Korea</p>
                <p>
                  Customer inquiries:{" "}
                  <a href="mailto:mates@biteme.co.kr" className="text-primary hover:underline">
                    mates@biteme.co.kr
                  </a>
                </p>
              </div>
            </section>
          </>
        )}

      </main>

      <Footer />
    </div>
  );
}
