// Paperwork has a separate cutoff from checkout and the inspection handoff.
export const TURNOVER_SHEET_MINUTE = 11 * 60 + 30;
export function turnoverSheetTime(minute = TURNOVER_SHEET_MINUTE) {
    return Math.floor(minute / 60) + ':' + String(minute % 60).padStart(2, '0');
}
