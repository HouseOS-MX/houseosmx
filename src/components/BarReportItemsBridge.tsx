"use client";

// Reports now render first-class range-aware Bar / Financial detail directly in
// /tools/reports. Keep this bridge as a no-op so older layout imports remain safe
// while avoiding legacy DOM hiding and single-date injections.
export function BarReportItemsBridge(){return null;}
