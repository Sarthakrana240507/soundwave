/** Minimal fetch shape so tests can inject a fake payment provider; production uses the global fetch. Shared by every provider. */
export type Http = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ status: number; json: () => Promise<unknown> }>;
const real: Http = (url, init) => fetch(url, init);
let current: Http = real;
export const setPaymentHttp = (h: Http | null) => { current = h ?? real; };
export const paymentHttp: Http = (url, init) => current(url, init);
