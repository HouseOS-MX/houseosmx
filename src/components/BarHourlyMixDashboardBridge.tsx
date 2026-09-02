"use client";

/**
 * Drinks/hour now renders from the same stable Bar truth payload as profitability
 * inside BarAlcoholDashboardBridge. Keeping this component as a no-op avoids a
 * second DOM portal, MutationObserver and duplicate Parrot request while older
 * layout imports are removed safely in a later consolidation pass.
 */
export function BarHourlyMixDashboardBridge(){return null;}
