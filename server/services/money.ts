import { config } from '../config.js';
import type { TotalsBreakdown } from '../../shared/trustshield.js';

export function rupeesToPaise(rupees: number): number {
  if (!Number.isFinite(rupees) || rupees < 0) {
    throw new Error(`Invalid rupee amount: ${rupees}`);
  }
  return Math.round(rupees * 100);
}

export function paiseToRupees(paise: number): number {
  return Math.round(paise) / 100;
}

export function formatRupees(paise: number): string {
  const rupees = paiseToRupees(paise);
  return `₹${rupees.toFixed(rupees % 1 === 0 ? 0 : 2)}`;
}

export function computeTotals(params: {
  subtotalPaise: number;
  budgetPaise: number;
  hasItems: boolean;
}): TotalsBreakdown {
  const subtotalPaise = Math.max(0, Math.round(params.subtotalPaise));
  const deliveryFeePaise = params.hasItems ? config.deliveryFeeFlatPaise : 0;
  // GST computed on subtotal using integer basis points with round-half-up.
  const taxPaise = params.hasItems
    ? Math.round((subtotalPaise * config.taxRateBps) / 10_000)
    : 0;
  const payableTotalPaise = subtotalPaise + deliveryFeePaise + taxPaise;
  const budgetPaise = Math.max(0, Math.round(params.budgetPaise));
  const highValueThresholdPaise = config.highValueThresholdPaise;

  return {
    subtotalPaise,
    deliveryFeePaise,
    taxPaise,
    payableTotalPaise,
    subtotalRupees: paiseToRupees(subtotalPaise),
    deliveryFeeRupees: paiseToRupees(deliveryFeePaise),
    taxRupees: paiseToRupees(taxPaise),
    payableTotalRupees: paiseToRupees(payableTotalPaise),
    highValueThresholdPaise,
    highValueThresholdRupees: paiseToRupees(highValueThresholdPaise),
    requiresAdditionalApproval: payableTotalPaise > highValueThresholdPaise,
    exceedsBudget: params.hasItems && payableTotalPaise > budgetPaise,
    budgetPaise,
    budgetRupees: paiseToRupees(budgetPaise),
  };
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/**
 * Delivery ETA = prep_minutes + travel time from restaurant lat/lng to user address.
 * Assumes ~20 km/h urban courier speed + 5 min pickup/handoff buffer (capped sensibly for inter-city browsing).
 */
export function estimateTravelMinutes(
  restLat: number,
  restLng: number,
  userLat: number,
  userLng: number
): { distanceKm: number; travelMinutes: number } {
  const distanceKm = haversineKm(restLat, restLng, userLat, userLng);
  // 3 min per km (~20 km/h city speed) + 5 min dispatch buffer, minimum 6 min
  const rawTravel = Math.round(distanceKm * 3 + 5);
  const travelMinutes = Math.max(6, Math.min(rawTravel, 90));
  return { distanceKm, travelMinutes };
}

export function computeEtaMinutes(
  maxPrepMinutes: number,
  restLat: number,
  restLng: number,
  userLat: number,
  userLng: number
): { distanceKm: number; travelMinutes: number; etaMinutes: number } {
  const { distanceKm, travelMinutes } = estimateTravelMinutes(restLat, restLng, userLat, userLng);
  return {
    distanceKm,
    travelMinutes,
    etaMinutes: Math.max(10, Math.round(maxPrepMinutes) + travelMinutes),
  };
}
