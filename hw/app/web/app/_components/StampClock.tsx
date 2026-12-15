'use client';

import { useEffect, useState } from 'react';

function fmt(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 19).replace('T', ' ')} UTC`;
}

/** server UTC time, kept ticking in the browser from the server's clock (offset fixed at page load) */
export function StampClock({ serverMs, initial }: { serverMs: number; initial: string }) {
  const [text, setText] = useState(initial);
  useEffect(() => {
    const offset = serverMs - Date.now();
    const tick = () => setText(fmt(Date.now() + offset));
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [serverMs]);
  return <span suppressHydrationWarning>{text}</span>;
}
