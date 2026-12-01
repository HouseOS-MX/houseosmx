'use client';
import { useEffect, useState } from 'react';
import { nextTurnoverTrainingBoundary } from '@/domain/turnover-training';
/** Local display clock only; does not refresh, write or re-stamp source evidence. */
export function useTurnoverTrainingClock() {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout>;
        const tick = () => {
            clearTimeout(timer);
            const current = Date.now();
            setNow(current);
            const boundary = nextTurnoverTrainingBoundary(new Date(current));
            timer = setTimeout(tick, Math.max(1, Math.min(60000, (boundary ?? current + 60000) - current)));
        };
        tick();
        window.addEventListener?.('focus', tick);
        return () => { clearTimeout(timer); window.removeEventListener?.('focus', tick); };
    }, []);
    return Math.max(now, Date.now());
}
