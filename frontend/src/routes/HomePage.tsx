import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { getCategories, getProducts } from "../features/products/product.api";
import { useAuthStore } from "../features/auth/auth.store";
import { formatPrice } from "../lib/format";
import { queryKeys } from "../lib/queryKeys";
import { Panel } from "../components/ui/Panel";
import { Chip } from "../components/ui/Chip";
import { GlitchText } from "../components/ui/GlitchText";
import { ProductImage } from "../components/ui/ProductImage";

export function HomePage() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);

  const featuredQ = useQuery({
    queryKey: queryKeys.products.featured(),
    queryFn: () => getProducts({ page: 1, pageSize: 6 }),
  });
  const categoriesQ = useQuery({
    queryKey: queryKeys.products.categories(),
    queryFn: getCategories,
    staleTime: 5 * 60 * 1000,
  });

  return (
    <div className="space-y-20">
      {/* Hero */}
      <section className="relative -mx-4 lg:-mx-6 -mt-8 px-4 lg:px-6 pt-12 pb-16 overflow-hidden border-b border-line">
        <div aria-hidden className="absolute inset-0 bg-grid-faint" style={{ backgroundSize: "48px 48px" }} />
        <div
          aria-hidden
          className="absolute -top-40 -left-32 w-[420px] h-[420px] rounded-full"
          style={{ background: "radial-gradient(circle, rgba(0,240,255,0.35) 0%, transparent 70%)", filter: "blur(60px)" }}
        />
        <div
          aria-hidden
          className="absolute -bottom-32 -right-20 w-[420px] h-[420px] rounded-full"
          style={{ background: "radial-gradient(circle, rgba(255,45,149,0.32) 0%, transparent 70%)", filter: "blur(60px)" }}
        />

        <div className="relative max-w-[1400px] mx-auto grid lg:grid-cols-[1.1fr_0.9fr] gap-10 items-center">
          <div className="stagger">
            <p className="flex items-center gap-3 font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-cyan">
              <span aria-hidden className="w-2 h-2 bg-neon-cyan animate-glow-pulse" />
              {t("home.eyebrow")}
            </p>

            <h1 className="font-display font-black uppercase leading-[0.95] mt-4 text-5xl md:text-6xl lg:text-7xl">
              <span className="block">{t("home.heroLine1")}</span>
              <span className="block">
                <GlitchText className="text-neon-magenta text-glow-magenta">{t("home.heroLine2")}</GlitchText>
              </span>
            </h1>

            <p className="mt-6 max-w-xl text-lg text-fg-muted leading-relaxed">{t("home.heroDescription")}</p>

            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/" className="btn btn-primary !py-3 !px-6 !text-sm">
                <span aria-hidden>▶</span> {t("home.browse")}
              </Link>
              <Link to="/build" className="btn btn-magenta !py-3 !px-6 !text-sm">
                {t("home.build")}
              </Link>
              <Link to="/help" className="btn btn-ghost !py-3 !px-6 !text-sm">
                {t("home.howItWorks")}
              </Link>
            </div>
          </div>

          {/* Arte decorativo */}
          <div aria-hidden className="relative animate-rise">
            <Panel corners glow padding="none" className="aspect-[4/5] max-h-[520px] mx-auto relative overflow-hidden">
              <div className="absolute inset-0 grid-overlay" />
              <div
                className="absolute inset-0"
                style={{ background: "radial-gradient(ellipse at center, rgba(0,240,255,0.18) 0%, transparent 70%)" }}
              />
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-6">
                <div className="font-display font-black text-[10rem] leading-none text-neon-cyan text-glow-cyan animate-flicker">
                  VG
                </div>
              </div>
              <div
                className="absolute inset-x-0 h-12 pointer-events-none animate-scan-move"
                style={{
                  background: "linear-gradient(180deg, transparent 0%, rgba(0,240,255,0.14) 50%, transparent 100%)",
                }}
              />
            </Panel>
          </div>
        </div>
      </section>

      {/* Categorias */}
      <section aria-labelledby="home-categories">
        <div className="flex items-end justify-between mb-6 gap-3">
          <h2 id="home-categories" className="h-display text-3xl">
            {t("home.categoriesTitle")}
          </h2>
          <Link to="/" className="font-mono text-xs uppercase tracking-widest2 text-fg-muted hover:text-neon-cyan py-1">
            {t("home.seeAll")} <span aria-hidden>→</span>
          </Link>
        </div>

        {categoriesQ.data && categoriesQ.data.length > 0 ? (
          <ul className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {categoriesQ.data.slice(0, 12).map((c) => (
              <li key={c}>
                <Link
                  to={`/?category=${encodeURIComponent(c)}`}
                  className="panel corners block px-4 py-6 text-center hover:panel-glow group transition-all"
                >
                  <span className="font-display font-bold text-lg group-hover:text-neon-cyan transition-colors">{c}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-fg-muted text-sm" role="status">
            {categoriesQ.isLoading ? t("common.loading") : t("home.noCategories")}
          </p>
        )}
      </section>

      {/* Destacados */}
      <section aria-labelledby="home-featured">
        <div className="flex items-end justify-between mb-6 gap-3">
          <h2 id="home-featured" className="h-display text-3xl">
            {t("home.featuredTitle")}
          </h2>
          <Link to="/" className="font-mono text-xs uppercase tracking-widest2 text-fg-muted hover:text-neon-cyan py-1">
            {t("nav.catalog")} <span aria-hidden>→</span>
          </Link>
        </div>

        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 stagger">
          {featuredQ.data?.items.slice(0, 6).map((p) => (
            <li key={p.id}>
              <Link to={`/product/${p.id}`} className="panel corners group overflow-hidden flex flex-col h-full" style={{ padding: 0 }}>
                <div className="aspect-[4/3] relative overflow-hidden bg-ink-800">
                  <ProductImage
                    imageUrl={p.imageUrl}
                    category={p.category}
                    alt=""
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-ink-900 via-transparent to-transparent" />
                  <Chip className="absolute top-3 left-3" tone="cyan">
                    {p.category}
                  </Chip>
                  {p.stock < 5 && p.stock > 0 && (
                    <Chip className="absolute top-3 right-3" tone="magenta">
                      {t("catalog.lowStock", { count: p.stock })}
                    </Chip>
                  )}
                </div>
                <div className="p-4 flex-1 flex flex-col">
                  <h3 className="font-display font-semibold text-base line-clamp-2 group-hover:text-neon-cyan transition-colors">
                    {p.title}
                  </h3>
                  <p className="mt-3 font-display font-bold text-2xl text-neon-cyan text-glow-cyan">
                    <span className="sr-only">{t("home.price")} </span>
                    {formatPrice(p.price)}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* Cierre */}
      <section className="relative -mx-4 lg:-mx-6 px-4 lg:px-6 py-16 border-y border-line bg-grid-strong overflow-hidden">
        <div
          aria-hidden
          className="absolute inset-0"
          style={{ background: "radial-gradient(ellipse at center, rgba(255,45,149,0.18) 0%, transparent 60%)" }}
        />
        <div className="relative max-w-3xl mx-auto text-center">
          <h2 className="font-display font-black uppercase text-4xl md:text-5xl">{t("home.ctaTitle")}</h2>
          <p className="text-fg-muted mt-4 max-w-xl mx-auto">{t("home.ctaDescription")}</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {!user ? (
              <>
                <Link to="/register" className="btn btn-primary !py-3 !px-6">
                  {t("auth.register.submit")}
                </Link>
                <Link to="/login" className="btn btn-ghost !py-3 !px-6">
                  {t("auth.login.title")}
                </Link>
              </>
            ) : (
              <Link to="/" className="btn btn-primary !py-3 !px-6">
                {t("home.browse")}
              </Link>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
