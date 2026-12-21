import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FlaskConical,
  Menu,
  MessageSquare,
  Package,
  ShieldCheck,
  ShoppingCart,
  Store,
  UserCircle,
  X,
} from 'lucide-react';
import type { CartView, UserProfile } from '@shared/trustshield';
import { api, ApiClientError, getStoredToken, setStoredToken, type DemoAccountSummary } from './lib/api';
import { HERO_IMAGE } from './lib/foodMedia';
import { AccountView } from './components/AccountView';
import { BlockedBanner, type BlockedAlertState } from './components/BlockedBanner';
import { FoodImage } from './components/FoodImage';
import { GenieChatView } from './components/GenieChatView';
import { LiveCartPanel } from './components/LiveCartPanel';
import { OrdersView } from './components/OrdersView';
import { PageBackground } from './components/PageBackground';
import { RestaurantsView } from './components/RestaurantsView';
import { SecurityLabView } from './components/SecurityLabView';
import { TrustShieldPanel } from './components/TrustShieldPanel';
import { TrustShieldView } from './components/TrustShieldView';

type NavTab = 'chat' | 'restaurants' | 'cart' | 'orders' | 'trustshield' | 'lab' | 'account';

const NAV_ITEMS: Array<{ id: NavTab; label: string; Icon: typeof MessageSquare }> = [
  { id: 'chat', label: 'Genie Chat', Icon: MessageSquare },
  { id: 'restaurants', label: 'Restaurants', Icon: Store },
  { id: 'cart', label: 'My Cart', Icon: ShoppingCart },
  { id: 'orders', label: 'My Orders', Icon: Package },
  { id: 'trustshield', label: 'TrustShield', Icon: ShieldCheck },
  { id: 'lab', label: 'Security Lab', Icon: FlaskConical },
  { id: 'account', label: 'Account / Profile', Icon: UserCircle },
];

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccountSummary[]>([]);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [email, setEmail] = useState('ananya@twiggy.demo');
  const [password, setPassword] = useState('DemoUser@123');
  const [isRegister, setIsRegister] = useState(false);
  const [regName, setRegName] = useState('');

  const [activeTab, setActiveTab] = useState<NavTab>('chat');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cart, setCart] = useState<CartView | null>(null);
  const [busy, setBusy] = useState(false);
  const [blockedAlert, setBlockedAlert] = useState<BlockedAlertState | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [activeTab]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 4500);
  };

  const refreshCart = useCallback(async () => {
    try {
      const nextCart = await api.getCart();
      setCart(nextCart);
    } catch {
      // ignore if logged out
    }
  }, []);

  useEffect(() => {
    api.demoAccounts().then((r) => setDemoAccounts(r.accounts)).catch(() => undefined);
    const token = getStoredToken();
    if (!token) {
      setAuthLoading(false);
      return;
    }
    api
      .me()
      .then((res) => {
        setUser(res.user);
        return refreshCart();
      })
      .catch(() => {
        setStoredToken(null);
      })
      .finally(() => setAuthLoading(false));
  }, [refreshCart]);

  const handleApiError = (err: unknown, fallbackTitle: string) => {
    if (err instanceof ApiClientError) {
      setBlockedAlert({
        code: err.code,
        title: err.isSafetyBlock ? `TrustShield blocked: ${fallbackTitle}` : fallbackTitle,
        message: err.message,
        cartChanged: err.cartChanged,
        nextAction: err.nextAction,
      });
      refreshCart();
    } else {
      setBlockedAlert({
        code: 'UNKNOWN_ERROR',
        title: fallbackTitle,
        message: err instanceof Error ? err.message : 'Unexpected error.',
      });
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    try {
      const res = isRegister
        ? await api.register({
            email,
            name: regName || email.split('@')[0],
            password,
            diet: 'veg',
            allergens: [],
            city: 'Bengaluru',
            budgetRupees: 800,
          })
        : await api.login(email, password);
      setStoredToken(res.token);
      setUser(res.user);
      setBlockedAlert(null);
      await refreshCart();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    }
  };

  const handleDemoLogin = async (demoEmail: string) => {
    setAuthError(null);
    try {
      const res = await api.login(demoEmail, 'DemoUser@123');
      setStoredToken(res.token);
      setUser(res.user);
      setBlockedAlert(null);
      setActiveTab('chat');
      await refreshCart();
      showToast(`Signed in as ${res.user.name} (${res.user.diet})`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Login failed.');
    }
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setStoredToken(null);
    setUser(null);
    setCart(null);
    setBlockedAlert(null);
  };

  const handleAddDish = async (dishId: string, qty = 1): Promise<boolean> => {
    setBusy(true);
    setBlockedAlert(null);
    try {
      const nextCart = await api.addToCart(dishId, qty);
      setCart(nextCart);
      showToast(`Added item to cart (${nextCart.itemCount} item(s))`);
      return true;
    } catch (err) {
      handleApiError(err, 'Add to cart');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateQty = async (dishId: string, qty: number) => {
    setBusy(true);
    setBlockedAlert(null);
    try {
      const nextCart = await api.updateCartItem(dishId, qty);
      setCart(nextCart);
    } catch (err) {
      handleApiError(err, 'Update cart');
    } finally {
      setBusy(false);
    }
  };

  const handleClearCart = async () => {
    setBusy(true);
    setBlockedAlert(null);
    try {
      const nextCart = await api.clearCart();
      setCart(nextCart);
      showToast('Cart cleared');
    } catch (err) {
      handleApiError(err, 'Clear cart');
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    setBusy(true);
    setBlockedAlert(null);
    try {
      const res = await api.previewOrder();
      setCart(res.cart);
      showToast(
        res.requiresAdditionalApproval
          ? 'Preview ready — explicit ₹2,000+ approval required.'
          : 'Order preview locked with server confirmation ID.'
      );
    } catch (err) {
      handleApiError(err, 'Order preview');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveHighValue = async (confirmationId: string) => {
    setBusy(true);
    setBlockedAlert(null);
    try {
      const nextCart = await api.approveHighValue(confirmationId);
      setCart(nextCart);
      showToast('Explicit ₹2,000+ approval recorded for this snapshot.');
    } catch (err) {
      handleApiError(err, 'High-value approval');
    } finally {
      setBusy(false);
    }
  };

  const handlePlaceOrder = async (confirmationId: string, additionalApproval?: boolean) => {
    setBusy(true);
    setBlockedAlert(null);
    try {
      const idempotencyKey = `ui_${confirmationId.slice(-16)}`;
      const res = await api.placeOrder(confirmationId, additionalApproval, idempotencyKey);
      await refreshCart();
      setActiveTab('orders');
      showToast(`Order ${res.order.orderId} placed successfully!`);
    } catch (err) {
      handleApiError(err, 'Place order');
    } finally {
      setBusy(false);
    }
  };

  if (authLoading) {
    return (
      <div className="relative flex h-screen items-center justify-center">
        <PageBackground variant="auth" />
        <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-navy-900/80 px-5 py-3 text-sm text-slate-200 backdrop-blur-md">
          <ShieldCheck className="h-5 w-5 text-teal-400" />
          Loading Twiggy Genie + TrustShield…
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="relative flex min-h-screen items-center justify-center p-4">
        <PageBackground variant="auth" />
        <div className="animate-page-enter grid w-full max-w-5xl grid-cols-1 overflow-hidden rounded-3xl border border-white/10 bg-white shadow-2xl md:grid-cols-12">
          {/* Culinary + TrustShield hero panel */}
          <div className="relative flex min-h-[300px] flex-col justify-between overflow-hidden bg-navy-900 p-8 text-white md:col-span-6">
            <FoodImage
              src={HERO_IMAGE}
              alt="Fresh Indian culinary feast"
              eager
              className="!absolute inset-0 h-full w-full"
            />
            <div className="absolute inset-0 bg-gradient-to-br from-navy-950/90 via-navy-900/75 to-amber-950/65" />

            <div className="relative z-10">
              <div className="inline-flex items-center gap-2 rounded-full border border-teal-400/30 bg-navy-950/60 px-3 py-1 text-xs font-semibold text-teal-300 backdrop-blur-sm">
                <ShieldCheck className="h-4 w-4" />
                TrustShield Server-Enforced Safety
              </div>
              <h1 className="mt-5 text-3xl font-bold tracking-tight">Twiggy Genie</h1>
              <p className="mt-2.5 max-w-md text-xs leading-relaxed text-slate-200">
                Order food from any AI assistant over MCP. Every dietary restriction, allergen check, budget cap, ₹2,000+ approval, restaurant status, and single-use confirmation is enforced server-side across REST and <code className="rounded bg-white/15 px-1 py-0.5 font-mono">/mcp</code>.
              </p>
            </div>

            <div className="relative z-10 mt-8 grid grid-cols-3 gap-2.5 border-t border-white/15 pt-5 text-[11px]">
              <div className="rounded-xl bg-white/10 p-2.5 backdrop-blur-sm">
                <p className="text-base font-bold text-white tabular-nums">120</p>
                <p className="text-[10px] text-slate-300">Restaurants</p>
              </div>
              <div className="rounded-xl bg-white/10 p-2.5 backdrop-blur-sm">
                <p className="text-base font-bold text-white tabular-nums">3,000</p>
                <p className="text-[10px] text-slate-300">Real Dishes</p>
              </div>
              <div className="rounded-xl bg-white/10 p-2.5 backdrop-blur-sm">
                <p className="text-base font-bold text-teal-300 tabular-nums">8 MCP</p>
                <p className="text-[10px] text-slate-300">Protected Tools</p>
              </div>
            </div>
          </div>

          <div className="space-y-5 p-8 md:col-span-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900">
                {isRegister ? 'Create account' : 'Sign in to Twiggy Genie'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Choose a demo persona below or sign in with credentials.
              </p>
            </div>

            {authError && (
              <div className="animate-alert-shake rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                {authError}
              </div>
            )}

            <form onSubmit={handleAuthSubmit} className="space-y-3">
              {isRegister && (
                <input
                  type="text"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="Full name"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs focus:border-navy-900 focus:outline-none focus:ring-2 focus:ring-navy-900/10"
                  required
                />
              )}
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs focus:border-navy-900 focus:outline-none focus:ring-2 focus:ring-navy-900/10"
                required
              />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs focus:border-navy-900 focus:outline-none focus:ring-2 focus:ring-navy-900/10"
                required
              />
              <button
                type="submit"
                className="w-full rounded-xl bg-gradient-to-r from-navy-900 to-navy-800 py-2.5 text-xs font-semibold text-white shadow-sm transition-all hover:from-navy-800 hover:to-navy-700"
              >
                {isRegister ? 'Create account' : 'Sign in'}
              </button>
            </form>

            <button
              type="button"
              onClick={() => setIsRegister((v) => !v)}
              className="text-xs font-semibold text-teal-700 hover:underline"
            >
              {isRegister ? 'Already have an account? Sign in' : 'New here? Create an account'}
            </button>

            {demoAccounts.length > 0 && (
              <div className="space-y-2 border-t border-slate-100 pt-4">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  Quick demo login
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {demoAccounts.map((acc) => (
                    <button
                      key={acc.email}
                      type="button"
                      onClick={() => handleDemoLogin(acc.email)}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left text-[11px] transition-all hover:-translate-y-0.5 hover:border-navy-900 hover:bg-white hover:shadow-sm"
                    >
                      <p className="font-semibold text-slate-900">{acc.name}</p>
                      <p className="text-[10px] uppercase text-slate-500">
                        {acc.diet} · {acc.city}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-screen overflow-hidden">
      <PageBackground variant={activeTab} />

      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col bg-navy-900/95 text-slate-200 shadow-xl backdrop-blur-md lg:flex">
        <div className="flex items-center gap-3 border-b border-navy-800 px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-teal-500 to-teal-700 text-white shadow-sm">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-bold leading-none text-white">Twiggy Genie</p>
            <p className="mt-1 text-[10px] font-semibold text-teal-300">TrustShield Active</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Primary navigation">
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-medium transition-all ${
                  active
                    ? 'bg-gradient-to-r from-white/15 to-white/5 text-white shadow-inner'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {label}
                </span>
                {id === 'cart' && cart && cart.itemCount > 0 && (
                  <span
                    key={cart.itemCount}
                    className="animate-pulse-bump rounded-full bg-spice-500 px-2 py-0.5 text-[10px] font-bold text-white tabular-nums"
                  >
                    {cart.itemCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-navy-800 p-4 text-[11px]">
          <p className="font-semibold text-white">{user.name}</p>
          <p className="mt-0.5 text-slate-400">
            <span className="uppercase">{user.diet}</span> · {user.city}
          </p>
          {user.allergens.length > 0 && (
            <p className="mt-1 truncate text-[10px] text-amber-300">
              Allergies: {user.allergens.join(', ')}
            </p>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="flex w-64 flex-col bg-navy-900 text-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-navy-800 px-4 py-3.5">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-teal-400" />
                <span className="text-sm font-bold">Twiggy Genie</span>
              </div>
              <button type="button" onClick={() => setMobileMenuOpen(false)} aria-label="Close menu">
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {NAV_ITEMS.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setActiveTab(id);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-medium ${
                    activeTab === id ? 'bg-white/15 text-white' : 'text-slate-300'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </button>
              ))}
            </nav>
          </div>
          <div className="flex-1 bg-black/45 backdrop-blur-xs" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-slate-200/80 bg-white/85 px-4 py-3 backdrop-blur-md lg:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="text-base font-bold tracking-tight text-slate-900">
              {NAV_ITEMS.find((n) => n.id === activeTab)?.label}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 text-xs">
            {cart && (
              <button
                type="button"
                onClick={() => setActiveTab('trustshield')}
                className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                  cart.assessment.overallStatus === 'PASS'
                    ? 'border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100'
                    : cart.assessment.overallStatus === 'BLOCKED'
                      ? 'border-red-200 bg-red-50 text-red-800 hover:bg-red-100'
                      : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                }`}
              >
                TrustShield: {cart.assessment.overallStatus}
              </button>
            )}
          </div>
        </header>

        <main ref={mainRef} className="flex-1 overflow-y-auto p-4 lg:p-6">
          {toast && (
            <div
              role="status"
              className="animate-toast-in fixed bottom-5 right-5 z-40 rounded-xl border border-white/10 bg-navy-900 px-4 py-2.5 text-xs font-medium text-white shadow-xl"
            >
              {toast}
            </div>
          )}

          <div key={activeTab} className="animate-page-enter">
            {activeTab === 'chat' && (
              <GenieChatView
                user={user}
                cart={cart}
                busy={busy}
                blockedAlert={blockedAlert}
                onDismissAlert={() => setBlockedAlert(null)}
                onAddDish={handleAddDish}
                onUpdateQty={handleUpdateQty}
                onClearCart={handleClearCart}
                onPreview={handlePreview}
                onApproveHighValue={handleApproveHighValue}
                onPlaceOrder={handlePlaceOrder}
                onCartRefresh={refreshCart}
                onNavigate={(t) => setActiveTab(t as NavTab)}
              />
            )}

            {activeTab === 'restaurants' && (
              <RestaurantsView
                user={user}
                busy={busy}
                blockedAlert={blockedAlert}
                onDismissAlert={() => setBlockedAlert(null)}
                onAddDish={handleAddDish}
              />
            )}

            {activeTab === 'cart' && (
              <div className="mx-auto max-w-5xl space-y-4">
                {blockedAlert && (
                  <BlockedBanner alert={blockedAlert} onDismiss={() => setBlockedAlert(null)} />
                )}
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  <div className="lg:col-span-6">
                    <LiveCartPanel
                      cart={cart}
                      busy={busy}
                      onUpdateQty={handleUpdateQty}
                      onClear={handleClearCart}
                      onPreview={handlePreview}
                      onApproveHighValue={handleApproveHighValue}
                      onPlaceOrder={handlePlaceOrder}
                      onNavigateBudget={() => setActiveTab('account')}
                    />
                  </div>
                  <div className="lg:col-span-6">
                    <TrustShieldPanel
                      assessment={cart?.assessment ?? null}
                      preview={cart?.preview ?? null}
                      onNavigateAudit={() => setActiveTab('trustshield')}
                    />
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'orders' && <OrdersView onChanged={refreshCart} />}

            {activeTab === 'trustshield' && (
              <TrustShieldView cart={cart} onRefreshCart={refreshCart} />
            )}

            {activeTab === 'lab' && <SecurityLabView />}

            {activeTab === 'account' && (
              <AccountView
                user={user}
                demoAccounts={demoAccounts}
                onProfileUpdated={(u, msg) => {
                  setUser(u);
                  refreshCart();
                  showToast(msg);
                }}
                onSwitchAccount={handleDemoLogin}
                onLogout={handleLogout}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
