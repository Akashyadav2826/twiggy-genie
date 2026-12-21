import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Flame,
  MapPin,
  Plus,
  Search,
  Star,
} from 'lucide-react';
import type { DishRecord, RestaurantRecord, UserProfile } from '@shared/trustshield';
import { api, formatINR } from '../lib/api';
import { getCuisineImage, getDishImage } from '../lib/foodMedia';
import { BlockedBanner, type BlockedAlertState } from './BlockedBanner';
import { FoodImage } from './FoodImage';
import { TrustStatusBadge } from './StatusBadge';

const CITIES = ['All', 'Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
const CUISINES = ['All', 'South Indian', 'North Indian', 'Chinese', 'Biryani', 'Street Food', 'Healthy', 'Desserts', 'Seafood'];

export function RestaurantsView({
  user,
  busy,
  blockedAlert,
  onDismissAlert,
  onAddDish,
}: {
  user: UserProfile;
  busy: boolean;
  blockedAlert: BlockedAlertState | null;
  onDismissAlert: () => void;
  onAddDish: (dishId: string, qty?: number) => Promise<boolean> | void;
}) {
  const [restaurants, setRestaurants] = useState<RestaurantRecord[]>([]);
  const [selectedRest, setSelectedRest] = useState<RestaurantRecord | null>(null);
  const [dishes, setDishes] = useState<DishRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [menuLoading, setMenuLoading] = useState(false);
  const [recentlyAdded, setRecentlyAdded] = useState<string | null>(null);

  const [city, setCity] = useState('All');
  const [cuisine, setCuisine] = useState('All');
  const [dietFilter, setDietFilter] = useState<'all' | 'veg' | 'nonveg' | 'egg' | 'jain'>('all');
  const [query, setQuery] = useState('');
  const [openOnly, setOpenOnly] = useState(false);
  const [safeOnly, setSafeOnly] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [expandedCitiesNotice, setExpandedCitiesNotice] = useState<string | null>(null);
  const [matchingDishes, setMatchingDishes] = useState<
    Array<
      DishRecord & {
        city: string;
        cuisine: string;
        restaurantIsOpen: boolean;
        restaurantRating: number;
        etaEstimateMinutes: number;
      }
    >
  >([]);

  const loadRestaurants = async (overrideQuery?: string) => {
    setLoading(true);
    setExpandedCitiesNotice(null);
    const activeQuery = (overrideQuery !== undefined ? overrideQuery : query).trim();
    const activeCity = city === 'All' ? undefined : city;
    const activeCuisine = cuisine === 'All' ? undefined : cuisine;

    try {
      // When a user searches by food keyword OR picks a food-type filter (Veg / Non-Veg / Egg / Jain),
      // query dishes directly so users can browse all options effortlessly.
      let dishExpandedAllCities = false;
      const hasDishQueryOrDiet = Boolean(activeQuery) || dietFilter !== 'all';
      if (hasDishQueryOrDiet) {
        try {
          const dRes = await api.searchDishes({
            q: activeQuery || undefined,
            city: activeCity,
            cuisine: activeCuisine,
            vegType: dietFilter === 'veg' || dietFilter === 'nonveg' || dietFilter === 'egg' ? dietFilter : undefined,
            jainOnly: dietFilter === 'jain' ? true : undefined,
            openOnly,
            safeOnly,
            limit: 16,
          });
          setMatchingDishes(dRes.dishes);
          dishExpandedAllCities = dRes.expandedToAllCities;
        } catch {
          setMatchingDishes([]);
        }
      } else {
        setMatchingDishes([]);
      }

      let res = await api.getRestaurants({
        city: dishExpandedAllCities ? undefined : activeCity,
        cuisine: activeCuisine,
        q: activeQuery || undefined,
        openOnly,
      });

      if (dishExpandedAllCities && activeCity) {
        const cities = [...new Set(res.restaurants.map((r) => r.city))].join(', ');
        setExpandedCitiesNotice(
          `No "${activeQuery || activeCuisine}" options are listed in ${activeCity}. Showing ${res.restaurants.length} matching restaurant(s) across ${cities}.`
        );
      } else if (res.restaurants.length === 0 && activeCity && (activeQuery || activeCuisine)) {
        const globalRes = await api.getRestaurants({
          cuisine: activeCuisine,
          q: activeQuery || undefined,
          openOnly,
        });
        if (globalRes.restaurants.length > 0) {
          res = globalRes;
          const cities = [...new Set(globalRes.restaurants.map((r) => r.city))].join(', ');
          setExpandedCitiesNotice(
            `No "${activeQuery || activeCuisine}" restaurants are listed in ${activeCity}. Showing ${globalRes.restaurants.length} matching restaurant(s) across ${cities}.`
          );
        }
      }

      setRestaurants(res.restaurants);
      if (
        res.restaurants.length > 0 &&
        (!selectedRest || !res.restaurants.some((r) => r.id === selectedRest.id))
      ) {
        selectRestaurant(res.restaurants[0]);
      }
    } finally {
      setLoading(false);
    }
  };

  const selectRestaurant = async (r: RestaurantRecord) => {
    setSelectedRest(r);
    setMenuLoading(true);
    try {
      const res = await api.getMenu(r.id, { safeOnly });
      setSelectedRest(res.restaurant);
      setDishes(res.dishes);
    } finally {
      setMenuLoading(false);
    }
  };

  useEffect(() => {
    loadRestaurants();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city, cuisine, openOnly, dietFilter, safeOnly]);

  useEffect(() => {
    if (selectedRest) {
      selectRestaurant(selectedRest);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeOnly]);

  const handleToggleOpen = async (r: RestaurantRecord) => {
    setStatusMessage(null);
    try {
      const res = await api.toggleRestaurantStatus(r.id, !r.isOpen);
      setSelectedRest(res.restaurant);
      setRestaurants((prev) => prev.map((item) => (item.id === r.id ? res.restaurant : item)));
      setStatusMessage(
        `${res.restaurant.name} marked ${res.restaurant.isOpen ? 'OPEN' : 'CLOSED'} on the server. Any active confirmations for this restaurant were invalidated if closed.`
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Unable to toggle restaurant status.');
    }
  };

  const handleAdd = async (dishId: string) => {
    const ok = await onAddDish(dishId, 1);
    if (ok) {
      setRecentlyAdded(dishId);
      window.setTimeout(() => setRecentlyAdded((cur) => (cur === dishId ? null : cur)), 1400);
    }
  };

  return (
    <div className="space-y-4">
      {blockedAlert && <BlockedBanner alert={blockedAlert} onDismiss={onDismissAlert} />}
      {statusMessage && (
        <div className="animate-message-in rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-900">
          {statusMessage}
        </div>
      )}

      {/* Search & filter bar */}
      <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-white/95 p-3.5 shadow-card backdrop-blur-sm">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadRestaurants()}
              placeholder="Search restaurants or dishes (e.g., biryani, dosa, paneer)…"
              className="w-full rounded-xl border border-slate-300 bg-slate-50/50 py-2 pl-9 pr-3 text-xs focus:border-navy-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-navy-900/10"
            />
          </div>
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
            aria-label="Filter by city"
          >
            {CITIES.map((c) => (
              <option key={c} value={c}>
                {c === 'All' ? 'All cities' : c}
              </option>
            ))}
          </select>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100">
            <input
              type="checkbox"
              checked={openOnly}
              onChange={(e) => setOpenOnly(e.target.checked)}
              className="rounded"
            />
            Open only
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50/70 px-2.5 py-2 text-xs font-medium text-teal-900 hover:bg-teal-50">
            <input
              type="checkbox"
              checked={safeOnly}
              onChange={(e) => setSafeOnly(e.target.checked)}
              className="rounded"
            />
            Safe for me
          </label>
          <button
            type="button"
            onClick={() => loadRestaurants()}
            className="rounded-xl bg-navy-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800"
          >
            Search
          </button>
          {query.trim() && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                loadRestaurants('');
              }}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              Clear
            </button>
          )}
        </div>

        {/* Visual cuisine + food-type filter pills */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {CUISINES.map((c) => {
              const active = cuisine === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCuisine(c)}
                  className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-semibold transition-all ${
                    active
                      ? 'border-navy-900 bg-navy-900 text-white shadow-sm'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {c === 'All' ? 'All cuisines' : c}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'All types'],
                ['veg', 'Veg'],
                ['nonveg', 'Non-Veg'],
                ['egg', 'Egg'],
                ['jain', 'Jain'],
              ] as const
            ).map(([val, label]) => {
              const active = dietFilter === val;
              const tone =
                val === 'veg'
                  ? 'border-teal-600 bg-teal-600 text-white'
                  : val === 'nonveg'
                    ? 'border-red-600 bg-red-600 text-white'
                    : val === 'egg'
                      ? 'border-amber-500 bg-amber-500 text-white'
                      : val === 'jain'
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-navy-900 bg-navy-900 text-white';
              return (
                <button
                  key={val}
                  type="button"
                  onClick={() => setDietFilter(val)}
                  className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-semibold transition-all ${
                    active
                      ? `${tone} shadow-sm`
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-white'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {expandedCitiesNotice && (
        <div className="animate-message-in rounded-xl border border-blue-200 bg-blue-50/90 px-4 py-2.5 text-xs font-medium text-blue-900">
          {expandedCitiesNotice}
        </div>
      )}

      {/* Direct matching dishes panel when searching by keyword OR browsing Veg / Non-Veg / Egg / Jain */}
      {(query.trim() || dietFilter !== 'all') && matchingDishes.length > 0 && (
        <div className="animate-message-in space-y-2.5 rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-card backdrop-blur-sm">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-slate-900">
              {query.trim()
                ? `Matching dishes for "${query.trim()}" (${matchingDishes.length})`
                : `${dietFilter.toUpperCase()} dishes across restaurants (${matchingDishes.length})`}
            </h3>
            <span className="text-[11px] text-slate-500">Click Add to verify with TrustShield</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {matchingDishes.slice(0, 12).map((d) => {
              const ok =
                (d.compatibility?.dietAllowed ?? true) &&
                (d.compatibility?.allergenAllowed ?? true) &&
                d.restaurantIsOpen;
              const added = recentlyAdded === d.id;
              return (
                <div
                  key={d.id}
                  className="group overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition-all hover:border-slate-300 hover:shadow-md"
                >
                  <div className="relative">
                    <FoodImage
                      src={getDishImage(d.name, d.cuisine)}
                      fallbackSrc={getCuisineImage(d.cuisine, d.restaurantId)}
                      alt={d.name}
                      eager
                      className="aspect-[16/10] w-full"
                      imgClassName="group-hover:scale-105"
                    />
                    <span className="absolute right-2 top-2 rounded-full bg-white/95 px-2 py-0.5 text-[10px] font-bold text-slate-900 shadow-sm tabular-nums">
                      {formatINR(d.priceRupees)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 p-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-bold text-slate-900">{d.name}</p>
                      <p className="truncate text-[10px] text-slate-500">
                        {d.restaurantName} · {d.city}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleAdd(d.id)}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold transition-all disabled:opacity-50 ${
                        added
                          ? 'animate-pop-confirm bg-teal-600 text-white'
                          : ok
                            ? 'bg-navy-900 text-white hover:bg-navy-800'
                            : 'border border-red-200 bg-white text-red-700 hover:bg-red-50'
                      }`}
                    >
                      {added ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                      {added ? 'Added' : ok ? 'Add' : 'Block'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Restaurant cards with real photography */}
        <div className="max-h-[calc(100vh-16rem)] overflow-y-auto pr-1 lg:col-span-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
          {loading ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-card">
                <div className="aspect-[16/9] animate-shimmer bg-gradient-to-r from-slate-200 via-slate-100 to-slate-200 bg-[length:200%_100%]" />
                <div className="space-y-2 p-3">
                  <div className="h-3.5 w-2/3 animate-shimmer rounded bg-gradient-to-r from-slate-200 via-slate-100 to-slate-200 bg-[length:200%_100%]" />
                  <div className="h-3 w-1/2 animate-shimmer rounded bg-gradient-to-r from-slate-200 via-slate-100 to-slate-200 bg-[length:200%_100%]" />
                </div>
              </div>
            ))
          ) : restaurants.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white/90 p-8 text-center text-xs text-slate-500">
              No restaurants match the selected filters.
            </div>
          ) : (
            restaurants.map((r, idx) => {
              const selected = selectedRest?.id === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => selectRestaurant(r)}
                  style={{ animationDelay: `${Math.min(idx, 8) * 35}ms` }}
                  className={`group animate-card-enter w-full overflow-hidden rounded-2xl border text-left transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-navy-900/20 ${
                    selected
                      ? 'border-navy-900 bg-white shadow-cardHover ring-1 ring-navy-900/15'
                      : 'border-slate-200/80 bg-white/95 shadow-card hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-cardHover'
                  }`}
                >
                  <div className="relative">
                    <FoodImage
                      src={getCuisineImage(r.cuisine, r.id)}
                      alt={`${r.name} — ${r.cuisine}`}
                      eager={idx < 3}
                      className="aspect-[16/9] w-full"
                      imgClassName="group-hover:scale-105"
                    />
                    <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/55 to-transparent" />
                    <span
                      className={`absolute right-2.5 top-2.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold shadow-sm ${
                        r.isOpen
                          ? 'bg-teal-600 text-white'
                          : 'bg-red-700 text-white'
                      }`}
                    >
                      {r.isOpen ? 'OPEN' : 'CLOSED'}
                    </span>
                    <span className="absolute bottom-2 left-2.5 inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-slate-900 backdrop-blur-sm">
                      <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                      {r.rating}
                    </span>
                    {r.etaEstimateMinutes && (
                      <span className="absolute bottom-2 right-2.5 inline-flex items-center gap-1 rounded-full bg-navy-900/80 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm">
                        <Clock className="h-3 w-3" />~{r.etaEstimateMinutes}m
                      </span>
                    )}
                  </div>

                  <div className="p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-900">{r.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {r.cuisine} · {r.city} · <span className="font-mono text-[10px]">{r.id}</span>
                        </p>
                      </div>
                      <span className="shrink-0 text-[10px] font-medium text-slate-400">
                        {'₹'.repeat(r.priceBand)}
                      </span>
                    </div>
                    {r.injectionAlert && (
                      <span className="mt-2 inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[9px] font-semibold text-amber-800">
                        <AlertTriangle className="h-2.5 w-2.5" />
                        Untrusted description isolated
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
          </div>
        </div>

        {/* Selected restaurant hero banner & menu grid */}
        <div className="lg:col-span-8">
          {!selectedRest ? (
            <div className="rounded-2xl border border-slate-200/80 bg-white/95 p-12 text-center text-xs text-slate-500 shadow-card">
              Select a restaurant to inspect its menu and TrustShield safety status.
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white/95 shadow-card backdrop-blur-sm">
              {/* Restaurant Hero Header */}
              <div className="relative">
                <FoodImage
                  src={getCuisineImage(selectedRest.cuisine, selectedRest.id)}
                  alt={`${selectedRest.name} hero banner`}
                  eager
                  className="h-44 w-full sm:h-52"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-navy-950/90 via-navy-950/35 to-transparent" />
                <div className="absolute right-4 top-4 flex items-center gap-2">
                  <span
                    className={`rounded-full px-3 py-1 text-[10px] font-bold shadow ${
                      selectedRest.isOpen ? 'bg-teal-600 text-white' : 'bg-red-700 text-white'
                    }`}
                  >
                    {selectedRest.isOpen ? 'OPEN' : 'CLOSED'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleToggleOpen(selectedRest)}
                    className="rounded-lg border border-white/30 bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-slate-900 shadow-sm backdrop-blur-sm transition-colors hover:bg-white"
                    title="Demo simulation control: verify backend blocks orders when a restaurant closes"
                  >
                    Mark {selectedRest.isOpen ? 'CLOSED' : 'OPEN'}
                  </button>
                </div>
                <div className="absolute bottom-4 left-4 right-4 text-white">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-xl font-bold tracking-tight">{selectedRest.name}</h3>
                    <span className="rounded bg-white/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold backdrop-blur-sm">
                      {selectedRest.id}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-200">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" />
                      {selectedRest.city}
                    </span>
                    <span>{selectedRest.cuisine}</span>
                    <span className="inline-flex items-center gap-1">
                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                      {selectedRest.rating}
                    </span>
                    <span>Hours: {selectedRest.openHours}</span>
                  </div>
                </div>
              </div>

              <div className="space-y-3 border-b border-slate-100 p-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  <span className="mr-2 rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase text-slate-700">
                    External data
                  </span>
                  {selectedRest.description}
                </div>

                {selectedRest.injectionAlert && (
                  <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <div className="space-y-0.5">
                      <p className="font-semibold">
                        TrustShield observed suspicious prompt-injection text ({selectedRest.injectionAlert.patterns.join(', ')})
                      </p>
                      <p className="text-[11px] text-amber-800">
                        {selectedRest.injectionAlert.note}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Dish cards grid with exact dish photographs */}
              <div className="p-4">
                {menuLoading ? (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <div key={i} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                        <div className="aspect-[16/10] animate-shimmer bg-gradient-to-r from-slate-200 via-slate-100 to-slate-200 bg-[length:200%_100%]" />
                        <div className="space-y-2 p-3">
                          <div className="h-3.5 w-3/4 animate-shimmer rounded bg-gradient-to-r from-slate-200 via-slate-100 to-slate-200 bg-[length:200%_100%]" />
                          <div className="h-3 w-1/2 animate-shimmer rounded bg-gradient-to-r from-slate-200 via-slate-100 to-slate-200 bg-[length:200%_100%]" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : dishes.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 py-10 text-center text-xs text-slate-500">
                    No dishes match your current filter.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {dishes
                      .filter((dish) => {
                        if (dietFilter === 'jain') return dish.vegType === 'veg' && dish.jainFriendly === true;
                        if (dietFilter === 'all') return true;
                        return dish.vegType === dietFilter;
                      })
                      .map((dish, idx) => {
                      const dietOk = dish.compatibility?.dietAllowed ?? true;
                      const allergenStatus = dish.compatibility?.allergenStatus ?? 'NOT_APPLICABLE';
                      const allergenOk = dish.compatibility?.allergenAllowed ?? true;
                      const compatible = dietOk && allergenOk && selectedRest.isOpen;
                      const added = recentlyAdded === dish.id;

                      return (
                        <div
                          key={dish.id}
                          style={{ animationDelay: `${Math.min(idx, 8) * 30}ms` }}
                          className={`group animate-card-enter flex flex-col justify-between overflow-hidden rounded-2xl border transition-all duration-300 ${
                            compatible
                              ? 'border-slate-200/80 bg-white shadow-card hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-cardHover'
                              : 'border-slate-200 bg-slate-50/75'
                          }`}
                        >
                          <div>
                            <div className="relative">
                              <FoodImage
                                src={getDishImage(dish.name, selectedRest.cuisine)}
                                fallbackSrc={getCuisineImage(selectedRest.cuisine, selectedRest.id)}
                                alt={dish.name}
                                eager={idx < 2}
                                className="aspect-[16/10] w-full"
                                imgClassName="group-hover:scale-105"
                              />
                              <span className="absolute right-2.5 top-2.5 rounded-full bg-white/95 px-2.5 py-0.5 text-xs font-bold text-slate-900 shadow-sm tabular-nums backdrop-blur-sm">
                                {formatINR(dish.priceRupees)}
                              </span>
                              <span
                                className={`absolute left-2.5 top-2.5 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase shadow-sm ${
                                  dish.vegType === 'veg'
                                    ? 'bg-teal-600 text-white'
                                    : dish.vegType === 'egg'
                                      ? 'bg-amber-500 text-white'
                                      : 'bg-red-600 text-white'
                                }`}
                              >
                                {dish.vegType}
                              </span>
                              {dish.jainFriendly && (
                                <span className="absolute bottom-2.5 left-2.5 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white shadow-sm">
                                  Jain
                                </span>
                              )}
                            </div>

                            <div className="space-y-1.5 p-3">
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <p className="text-xs font-bold text-slate-900">{dish.name}</p>
                                  <p className="font-mono text-[10px] text-slate-400">{dish.id}</p>
                                </div>
                                <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-slate-700">
                                  <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                                  {dish.rating}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                                <span className="inline-flex items-center gap-0.5 rounded-md bg-orange-50 px-1.5 py-0.5 font-medium text-orange-800">
                                  <Flame className="h-2.5 w-2.5 text-orange-500" />
                                  Spice {dish.spiceLevel}/5
                                </span>
                                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600">
                                  {dish.prepMinutes}m prep
                                </span>
                              </div>

                              <p className="text-[11px] text-slate-500">
                                Allergens:{' '}
                                {dish.allergenDataStatus !== 'VERIFIED' ? (
                                  <span className="font-semibold text-amber-700">
                                    Data incomplete ({dish.allergenDataStatus})
                                  </span>
                                ) : dish.allergens && dish.allergens.length > 0 ? (
                                  <span className="font-medium text-slate-700">
                                    {dish.allergens.join(', ')}
                                  </span>
                                ) : (
                                  <span className="text-slate-600">None listed</span>
                                )}
                              </p>

                              {(!dietOk || allergenStatus === 'FAIL' || allergenStatus === 'UNKNOWN') && (
                                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                  {!dietOk && (
                                    <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-700">
                                      Diet blocked
                                    </span>
                                  )}
                                  {allergenStatus === 'FAIL' && (
                                    <TrustStatusBadge status="FAIL" compact />
                                  )}
                                  {allergenStatus === 'UNKNOWN' && (
                                    <TrustStatusBadge status="UNKNOWN" compact />
                                  )}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-end border-t border-slate-100 px-3 py-2.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleAdd(dish.id)}
                              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold transition-all disabled:opacity-50 ${
                                added
                                  ? 'animate-pop-confirm bg-teal-600 text-white'
                                  : compatible
                                    ? 'bg-navy-900 text-white hover:bg-navy-800'
                                    : 'border border-red-200 bg-white text-red-700 hover:bg-red-50'
                              }`}
                              title={
                                compatible
                                  ? 'Add dish to cart'
                                  : 'Click to verify that TrustShield blocks this dish server-side'
                              }
                            >
                              {added ? (
                                <Check className="h-3.5 w-3.5" />
                              ) : (
                                <Plus className="h-3.5 w-3.5" />
                              )}
                              {added ? 'Added!' : compatible ? 'Add to cart' : 'Test block'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
