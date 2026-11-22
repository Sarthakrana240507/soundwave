import { z } from 'zod';

/**
 * Zod 4 probes whether `new Function` is allowed (to compile faster validators) and falls back if it is not. Under our
 * Content-Security-Policy (no 'unsafe-eval') that probe is a reported violation on every page load. Forms are tiny, so opt out of the
 * code generation up front: same results, no probe, no violation noise.
 */
z.config({ jitless: true });
