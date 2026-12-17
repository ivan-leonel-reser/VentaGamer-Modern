import { useQuery } from "@tanstack/react-query";
import { Suspense, lazy, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { getCart } from "../features/cart/cart.api";
import { useAuthStore } from "../features/auth/auth.store";
import { hasSessionHint, signOut } from "../features/auth/session";
import { queryKeys } from "../lib/queryKeys";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { NotificationBell } from "../features/notifications/NotificationBell";
import { Spinner } from "./ui/Spinner";

// El widget de chat arrastra react-markdown + remark-gfm + signalr:
// solo se descarga si el usuario tiene `chat.use`.
const AiChatWidget = lazy(() =>
  import("../features/ai/AiChatWidget").then((m) => ({ default: m.AiChatWidget }))
);

type NavItem = {
  to: string;
  label: string;
  show: boolean;
  badge?: number;
  end?: boolean;
};

const MOBILE_NAV_ID = "mobile-nav";

export function Layout() {
  const user = useAuthStore((s) => s.user);
  const status = useAuthStore((s) => s.status);
  const hasPermission = useAuthStore((s) => s.hasPermission);

  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useTranslation();

  // El menu guarda la ruta en la que se abrio: al navegar deja de coincidir y
  // se cierra solo, sin efectos ni setState en cascada.
  const [menu, setMenu] = useState({ open: false, path: location.pathname });
  const menuOpen = menu.open && menu.path === location.pathname;
  const setMenuOpen = (open: boolean) => setMenu({ open, path: location.pathname });

  const canUseCart = !!user && hasPermission("cart.use");
  const canChat = !!user && hasPermission("chat.use");

  const cartQ = useQuery({
    queryKey: queryKeys.cart(),
    queryFn: getCart,
    enabled: canUseCart,
  });

  const cartCount = cartQ.data?.items.reduce((s, i) => s + i.quantity, 0) ?? 0;

  // Menu mobile: cierra con ESC (al navegar se cierra por la regla de arriba).
  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu((m) => ({ ...m, open: false }));
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  const logout = async () => {
    setMenuOpen(false);
    await signOut();
    navigate("/login");
  };

  const items: NavItem[] = [
    { to: "/", label: t("nav.catalog"), show: true, end: true },
    // Los endpoints del motor de compatibilidad son publicos.
    { to: "/build", label: t("nav.build"), show: true },
    { to: "/cart", label: t("nav.cart"), show: canUseCart, badge: cartCount },
    { to: "/orders", label: t("nav.myOrders"), show: canUseCart },
    { to: "/wishlist", label: t("nav.wishlist"), show: !!user && hasPermission("wishlist.use") },
    { to: "/builds", label: t("nav.builds"), show: !!user && hasPermission("wishlist.use") },
    { to: "/admin/products", label: t("nav.products"), show: !!user && hasPermission("products.write") },
    { to: "/admin/orders", label: t("nav.sales"), show: !!user && hasPermission("orders.read.all") },
    {
      to: "/admin",
      label: t("nav.admin"),
      show: !!user && (hasPermission("roles.read") || hasPermission("users.register")),
      end: true,
    },
    { to: "/audit", label: t("nav.audit"), show: !!user && hasPermission("audit.read") },
    {
      to: "/maintenance",
      label: t("nav.maintenance"),
      show: !!user && (hasPermission("backup.manage") || hasPermission("integrity.check")),
    },
    { to: "/admin/ai", label: t("nav.ai"), show: !!user && hasPermission("roles.write") },
    {
      to: "/config",
      label: t("nav.config"),
      show: !!user && (hasPermission("profile.read") || hasPermission("config.read")),
    },
    { to: "/help", label: t("nav.help"), show: true },
  ];

  const visible = items.filter((i) => i.show);

  const badgeLabel = (count: number) => t("nav.cartBadge", { count });

  // Sin sesion son 3 items y entran al lado del logo. Con sesion son de 8 a 12: van en una
  // segunda fila a todo el ancho (en una sola fila quedaban secciones cortadas, sin pista).
  const desktopNav = (className: string) => (
    <nav
      className={`hidden xl:flex items-center gap-0.5 2xl:gap-1 min-w-0 overflow-x-auto no-scrollbar ${className}`}
      aria-label={t("layout.mainNav")}
    >
      {visible.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          className={({ isActive }) =>
            `relative shrink-0 whitespace-nowrap px-2 2xl:px-2.5 py-2 font-display text-[0.72rem] tracking-widest2 uppercase transition-colors ${
              isActive ? "text-neon-cyan" : "text-fg-muted hover:text-fg"
            }`
          }
        >
          {({ isActive }) => (
            <>
              <span className="relative">
                {item.label}
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="ml-1.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[0.6rem] font-mono font-bold bg-neon-magenta text-ink-900 rounded-full">
                    <span aria-hidden>{item.badge}</span>
                    <span className="sr-only">{badgeLabel(item.badge)}</span>
                  </span>
                )}
              </span>
              {isActive && (
                <span className="absolute left-2 right-2 -bottom-px h-px bg-neon-cyan shadow-[0_0_8px_rgba(0,240,255,0.8)]" />
              )}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="min-h-full flex flex-col">
      <a href="#main" className="skip-link">
        {t("layout.skipToContent")}
      </a>

      <header className="sticky top-0 z-40 backdrop-blur-md bg-ink-900/85 border-b border-line">
        <div className="absolute inset-x-0 -bottom-px h-px bg-gradient-to-r from-transparent via-neon-cyan/60 to-transparent" />
        <div className="max-w-[1400px] mx-auto px-4 lg:px-6 h-16 flex items-center gap-6">
          {/* Nombre desde el contenido (no aria-label): asi el texto visible y el
              nombre accesible no se contradicen (WCAG 2.5.3). */}
          <Link to="/" className="flex items-center gap-3 group shrink-0">
            <span className="sr-only">{t("layout.home")}</span>
            <span
              aria-hidden
              className="relative inline-flex items-center justify-center w-9 h-9 border border-neon-cyan text-neon-cyan font-display font-bold text-sm group-hover:shadow-glow-cyan transition-shadow"
              style={{ clipPath: "polygon(20% 0, 100% 0, 100% 80%, 80% 100%, 0 100%, 0 20%)" }}
            >
              VG
              <span className="absolute -top-1 -right-1 w-1.5 h-1.5 bg-neon-magenta animate-glow-pulse" />
            </span>
            <span aria-hidden className="hidden sm:flex flex-col leading-none">
              <span className="font-display font-bold tracking-widest2 text-sm">
                VENTA<span className="text-neon-cyan">.</span>GAMER
              </span>
              <span className="text-[0.6rem] font-mono uppercase tracking-widest2 text-fg-muted mt-0.5">
                {t("layout.tagline")}
              </span>
            </span>
          </Link>

          {!user && desktopNav("ml-2 flex-1")}

          <div className="ml-auto flex items-center gap-3">
            <NotificationBell />
            <LanguageSwitcher className="hidden sm:flex" />
            {user ? (
              <div className="hidden md:flex items-center gap-3">
                <div className="text-right leading-tight">
                  <div className="font-display text-sm font-semibold tracking-wider">{user.username}</div>
                  <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-cyan">
                    <span className="sr-only">{t("layout.role")}: </span>[{user.roleName}]
                  </div>
                </div>
                <button type="button" onClick={() => void logout()} className="btn btn-ghost btn-sm">
                  {t("nav.logout")}
                </button>
              </div>
            ) : status === "checking" && hasSessionHint() ? (
              <span className="hidden md:inline font-mono text-[0.65rem] uppercase tracking-widest2 text-fg-muted">
                {t("session.restoring")}
              </span>
            ) : (
              <Link to="/login" className="btn btn-primary btn-sm">
                {t("nav.login")}
              </Link>
            )}
            <button
              type="button"
              className="xl:hidden btn btn-ghost btn-sm"
              onClick={() => setMenuOpen(!menuOpen)}
              aria-label={menuOpen ? t("layout.closeMenu") : t("layout.openMenu")}
              aria-expanded={menuOpen}
              aria-controls={MOBILE_NAV_ID}
            >
              <span aria-hidden>{menuOpen ? "✕" : "☰"}</span>
            </button>
          </div>
        </div>

        {user && (
          <div className="hidden xl:block border-t border-line/60">
            <div className="max-w-[1400px] mx-auto px-4">{desktopNav("h-10")}</div>
          </div>
        )}

        {menuOpen && (
          <div id={MOBILE_NAV_ID} className="xl:hidden border-t border-line bg-ink-900/95 backdrop-blur-md">
            <nav className="px-4 py-3 grid grid-cols-2 gap-1" aria-label={t("layout.mobileNav")}>
              {visible.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={() => setMenuOpen(false)}
                  className={({ isActive }) =>
                    `px-3 py-2.5 font-display text-xs tracking-widest2 uppercase border ${
                      isActive ? "border-neon-cyan text-neon-cyan bg-neon-cyan/5" : "border-line text-fg-muted"
                    }`
                  }
                >
                  {item.label}
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="ml-2 text-neon-magenta">
                      <span aria-hidden>[{item.badge}]</span>
                      <span className="sr-only">{badgeLabel(item.badge)}</span>
                    </span>
                  )}
                </NavLink>
              ))}
            </nav>

            {/* Idioma + sesion: en mobile el switcher del header esta oculto */}
            <div className="px-4 pb-3 pt-1 flex items-center justify-between gap-3 border-t border-line/60">
              <LanguageSwitcher className="flex" />
              {user ? (
                <button type="button" onClick={() => void logout()} className="btn btn-ghost btn-sm">
                  {t("nav.logoutAs", { username: user.username })}
                </button>
              ) : (
                <Link to="/login" onClick={() => setMenuOpen(false)} className="btn btn-primary btn-sm">
                  {t("nav.login")}
                </Link>
              )}
            </div>
          </div>
        )}
      </header>

      <main id="main" tabIndex={-1} className="flex-1 w-full outline-none">
        <div className="max-w-[1400px] mx-auto px-4 lg:px-6 py-8">
          <Suspense
            fallback={
              <div className="py-24 flex justify-center">
                <Spinner label={t("layout.loadingSection")} />
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </div>
      </main>

      {canChat && (
        <Suspense fallback={null}>
          <AiChatWidget />
        </Suspense>
      )}

      <footer className="relative mt-16 border-t border-line">
        <div className="absolute inset-x-0 -top-px h-px bg-gradient-to-r from-transparent via-neon-magenta/60 to-transparent" />
        <div className="max-w-[1400px] mx-auto px-4 lg:px-6 py-8 grid md:grid-cols-3 gap-6">
          <div>
            <div className="font-display font-bold tracking-widest2 text-sm">
              VENTA<span className="text-neon-cyan">.</span>GAMER
            </div>
            <p className="text-fg-muted text-xs font-mono mt-2 leading-relaxed">
              {t("layout.footerTagline")}
              <br />
              {t("layout.footerProject")}
            </p>
          </div>
          <div>
            <h2 className="label">{t("layout.support")}</h2>
            <ul className="space-y-1 text-sm">
              <li>
                <Link to="/help" className="inline-block py-0.5 hover:text-neon-cyan">
                  {t("nav.help")}
                </Link>
              </li>
              <li>
                <Link to="/help#faq" className="inline-block py-0.5 hover:text-neon-cyan">
                  {t("layout.faq")}
                </Link>
              </li>
              <li>
                <a href="mailto:soporte@ventagamer.dev" className="inline-block py-0.5 hover:text-neon-cyan">
                  soporte@ventagamer.dev
                </a>
              </li>
            </ul>
          </div>
          <div className="md:text-right">
            <h2 className="label">{t("layout.install")}</h2>
            <p className="text-xs text-fg-muted">{t("layout.installHint")}</p>
          </div>
        </div>
        <div className="border-t border-line/60 py-3 text-center text-[0.65rem] font-mono tracking-widest2 uppercase text-fg-dim">
          © 2026 VENTA.GAMER — {t("layout.copyright")}
        </div>
      </footer>
    </div>
  );
}
