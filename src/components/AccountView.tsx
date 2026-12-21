import { useState } from 'react';
import { LogOut, Save, ShieldCheck, UserCheck } from 'lucide-react';
import type { CanonicalDiet, UserProfile } from '@shared/trustshield';
import { api, formatINR, type DemoAccountSummary } from '../lib/api';

const ALLERGEN_OPTIONS = ['peanut', 'dairy', 'gluten', 'egg', 'shellfish', 'soy', 'tree_nut'];
const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];

export function AccountView({
  user,
  demoAccounts,
  onProfileUpdated,
  onSwitchAccount,
  onLogout,
}: {
  user: UserProfile;
  demoAccounts: DemoAccountSummary[];
  onProfileUpdated: (user: UserProfile, msg: string) => void;
  onSwitchAccount: (email: string) => void;
  onLogout: () => void;
}) {
  const [name, setName] = useState(user.name);
  const [diet, setDiet] = useState<CanonicalDiet>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [city, setCity] = useState(user.city);
  const [address, setAddress] = useState(user.address);
  const [budgetRupees, setBudgetRupees] = useState(String(user.budgetRupees));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const budget = Number(budgetRupees);
      const res = await api.updateProfile({
        name,
        diet,
        allergens,
        city,
        address,
        budgetRupees: budget,
      });
      const msg =
        res.invalidatedConfirmations > 0
          ? `Profile saved. ${res.invalidatedConfirmations} active order preview(s) were invalidated because safety rules or budget changed.`
          : 'Profile saved and applied immediately to server-side TrustShield checks.';
      setMessage(msg);
      onProfileUpdated(res.user, msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      <form
        onSubmit={handleSave}
        className="space-y-4 rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-card backdrop-blur-sm lg:col-span-7"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-navy-900 text-teal-300">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Authoritative Safety Profile</h2>
              <p className="text-[11px] text-slate-500">
                Changes are enforced server-side and automatically invalidate stale previews.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>

        {message && (
          <div className="animate-message-in rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs text-teal-900">
            {message}
          </div>
        )}
        {error && (
          <div className="animate-alert-shake rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-navy-900 focus:outline-none focus:ring-2 focus:ring-navy-900/10"
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Dietary profile</label>
            <select
              value={diet}
              onChange={(e) => setDiet(e.target.value as CanonicalDiet)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:border-navy-900 focus:outline-none"
            >
              <option value="veg">Vegetarian (veg only)</option>
              <option value="jain">Jain (verified jain_friendly & veg)</option>
              <option value="eggetarian">Eggetarian (veg & egg)</option>
              <option value="nonveg">Non-vegetarian</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">City</label>
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:border-navy-900 focus:outline-none"
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Default budget (₹)</label>
            <input
              type="number"
              min={50}
              max={100000}
              value={budgetRupees}
              onChange={(e) => setBudgetRupees(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs tabular-nums focus:border-navy-900 focus:outline-none focus:ring-2 focus:ring-navy-900/10"
              required
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">Delivery address</label>
          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-navy-900 focus:outline-none focus:ring-2 focus:ring-navy-900/10"
            required
          />
        </div>

        <div>
          <span className="mb-1.5 block text-xs font-semibold text-slate-700">
            Declared allergies (hard-blocked server-side)
          </span>
          <div className="flex flex-wrap gap-2">
            {ALLERGEN_OPTIONS.map((a) => {
              const active = allergens.includes(a);
              return (
                <button
                  key={a}
                  type="button"
                  onClick={() => toggleAllergen(a)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-all ${
                    active
                      ? 'border-red-300 bg-red-50 text-red-800 shadow-sm'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {active ? `✕ Avoiding ${a}` : `+ ${a}`}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-navy-900 to-navy-800 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition-all hover:from-navy-800 hover:to-navy-700 disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" />
          {saving ? 'Saving…' : 'Save Authoritative Profile'}
        </button>
      </form>

      {/* Switch demo personas */}
      <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-white/95 p-5 shadow-card backdrop-blur-sm lg:col-span-5">
        <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <UserCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">Switch Demo Account</h2>
            <p className="text-[11px] text-slate-500">
              Test cross-user isolation and different dietary/allergen profiles.
            </p>
          </div>
        </div>

        <div className="space-y-2">
          {demoAccounts.map((acc) => {
            const isCurrent = acc.email === user.email;
            return (
              <button
                key={acc.email}
                type="button"
                disabled={isCurrent}
                onClick={() => onSwitchAccount(acc.email)}
                className={`w-full rounded-xl border p-3 text-left text-xs transition-all ${
                  isCurrent
                    ? 'border-navy-900 bg-navy-900/5 shadow-sm'
                    : 'border-slate-200 bg-white hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-sm'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">{acc.name}</span>
                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-slate-600">
                    {acc.diet}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  {acc.city} · Budget {formatINR(acc.budgetRupees)} · Allergens:{' '}
                  {acc.allergens.length > 0 ? acc.allergens.join(', ') : 'none'}
                </p>
              </button>
            );
          })}
        </div>

        <div className="rounded-xl bg-slate-50 p-3 text-[11px] text-slate-600">
          <strong>Password for demo accounts:</strong>{' '}
          <code className="rounded bg-slate-200 px-1.5 py-0.5 font-mono">DemoUser@123</code>
        </div>
      </div>
    </div>
  );
}
