# Performance

Measured, repeatable, and honest about what it does and does not tell you.

```bash
cd backend
npm run perf                              # 30,000 songs · 2,000 users · 200,000 plays · 2,000 playlists, 8 s per scenario, 32 concurrent clients
SIZE=small npm run perf                   # quick smoke
CONCURRENCY=1 DURATION=4 npm run perf     # unloaded: true per-request latency, no queueing
```

The harness (`backend/tests/perf/perf.ts`) starts an in-memory MongoDB, fills it with a realistic catalogue, history and playlists, runs the **real API server as a separate process**, and drives it with authenticated clients. It exits non-zero if any request fails.

## Read these numbers carefully

* One laptop runs the load generator, the API **and** MongoDB at once. MongoDB is the in-memory test build. There is no network latency and logging is off. **This is for finding slow queries and catching regressions, not for capacity planning.**
* The API is a single Node process (one core). Under 32 concurrent clients, latency is mostly *queueing*: roughly `concurrency ÷ throughput`. So compare **req/s** between runs, and use the **unloaded** table for how long one request really takes.
* Data is synthetic. Search and recommendation *quality* is not measured here, only their cost.
* Machine for the figures below: Apple M3 (8 cores), 16 GB, macOS, Node 24.

## What it found, and the fix

The first run at 30,000 songs showed the two catalogue list endpoints (what Home and every "browse" screen call) were slow:

| | before | after |
|---|---:|---:|
| `GET /songs` newest: req/s · p50 · p95 | 138 · 223 ms · 306 ms | **1,725 · 16 ms · 36 ms** |
| `GET /songs?sort=popular`: req/s · p50 · p95 | 226 · 138 ms · 183 ms | **1,919 · 16 ms · 22 ms** |

**Cause:** paged lists sort by `<field> desc, _id desc`, but the indexes did not end in `_id`, so MongoDB could not read rows in that order from the index. On every request it fetched *every* approved song and sorted them in memory. This is invisible at a few hundred rows (the small dataset ran at 1,138 req/s) and grows linearly with the catalogue.

**Fix:** indexes now end in `_id` (songs, albums, artists, playlists, plus artist/genre-scoped variants). `tests/integration/indexes.test.ts` asks MongoDB for the query plan of each list and fails if a blocking `SORT` stage appears, so this cannot silently regress. Existing databases pick up the new indexes when the API starts (Mongoose builds them); on a very large collection, build them during a quiet period.

## Results with the fix: 32 concurrent clients, 30,000 songs

| Scenario | req/s | p50 ms | p95 ms | p99 ms | errors |
|---|---:|---:|---:|---:|---:|
| `GET /health/ready` (framework floor) | 24,404 | 1.0 | 2.5 | 5.4 | 0 |
| `GET /songs` (newest, page of 20) | 1,725 | 15.9 | 36.2 | 61.3 | 0 |
| `GET /songs?sort=popular` | 1,919 | 16.4 | 21.7 | 26.6 | 0 |
| `GET /search?q=…` (songs) † | 259 | 118.3 | 173.0 | 252.0 | 0 |
| `GET /search` with a typo † | 155 | 203.8 | 262.4 | 287.1 | 0 |
| `GET /recommendations` | 155 | 203.7 | 244.1 | 270.0 | 0 |
| `GET /playlists/:id` (25 tracks) | 1,400 | 22.7 | 27.1 | 32.2 | 0 |
| `GET /library/liked-songs` | 2,226 | 14.1 | 18.0 | 21.6 | 0 |
| `POST /history` (write) | 2,906 | 10.7 | 13.4 | 15.9 | 0 |
| `GET /songs/:id/stream` (Range, 64 KB) | 4,702 | 6.3 | 9.9 | 12.2 | 0 |

† Search was optimised after this table was taken (see below), so these two rows come from a separate `ONLY=search` run on the same dataset (6 s, 32 clients); before the change they were 180 req/s (p95 241 ms) and 110 req/s (p95 331 ms).

## Unloaded latency (concurrency 1): how long one request really takes

| Scenario | req/s | p50 ms | p95 ms | p99 ms |
|---|---:|---:|---:|---:|
| `GET /health/ready` (floor) | 10,969 | 0.1 | 0.1 | 0.2 |
| `GET /songs` (newest) | 1,340 | 0.7 | 1.0 | 1.5 |
| `GET /songs?sort=popular` | 1,188 | 0.8 | 1.1 | 1.9 |
| `GET /search?q=…` (songs) | 68 | **19.8** | 21.9 | 25.1 |
| `GET /search` with a typo | 46 | **21.2** | 24.3 | 26.6 |
| `GET /recommendations` | 124 | 7.4 | 11.5 | 13.9 |
| `GET /playlists/:id` (25 tracks) | 856 | 1.1 | 1.5 | 2.7 |
| `GET /library/liked-songs` | 1,205 | 0.8 | 1.0 | 2.0 |
| `POST /history` (write) | 1,282 | 0.7 | 1.0 | 1.5 |
| `GET /songs/:id/stream` (Range, 64 KB) | 1,786 | 0.4 | 1.3 | 2.3 |

Zero errors in every scenario.

## What this means

* **Most endpoints are cheap**: a request takes about 1 ms unloaded, and playlists, library, history writes and audio range requests sustain thousands of requests per second on one core.
* **Search is the slow one: about 20 ms per request even with no load.** A search used to load up to 200 fully populated songs (each pulling its artist and album), score them, and return 20; it now scores on a thin projection and loads full documents for the visible page only. That bought about 3 ms unloaded and roughly 40% more throughput under load (180 → 259 req/s). The remaining ~20 ms is the database scan, **confirmed with `explain` at 30,000 songs**: the unanchored, case-insensitive title match cannot use any regular index, so MongoDB walks the popularity index fetching documents until it has 200 matches. That examined about **4,800 documents for a common term (8 ms) and all 30,000 when few titles match (32 ms)**, before the API does any work, and it grows linearly with the catalogue. There is no cheap code fix; the real one is a search index (Atlas Search or Elasticsearch). At this catalogue size it is acceptable.
* **Recommendations are cheap per request (about 7 ms unloaded)** but cost more than most under load (155 req/s). They are intentionally **not cached**: feedback such as "hide this" must take effect on the next request, and stale recommendations are a worse failure than slow ones. A short per-user cache with explicit invalidation on feedback and plays would be the next step if needed.
* **Scaling:** the API is stateless (sockets use the Redis adapter), so more replicas raise throughput roughly linearly until MongoDB becomes the limit. Rate limiting is per instance (see the security notes).
* **Not measured:** file upload throughput, large notification fan-out, MongoDB on separate hardware, cold-cache behaviour, anything over a real network, and the clients' own rendering performance.

## Real-time rooms (WebSocket load)

```bash
cd backend
npm run perf:rooms                                   # 20 rooms × (1 host + 10 listeners) = 220 sockets, 10 s
ROOMS=100 LISTENERS=19 DURATION=15 npm run perf:rooms     # 2,000 sockets (a room holds 20 people by default)
```

`backend/tests/perf/rooms.ts` starts the real API as a separate process, connects real Socket.IO clients over WebSocket, joins them to rooms, and has every host send playback controls (track, play, seek, pause) one at a time, 250 ms apart. It measures how long each state update takes to reach **every** listener and whether every listener got **every** update. It exits non-zero on a lost update or any error. (Its first version reported 40 "errors"; those were the harness sending `play`/`seek` before a track was loaded, which the server correctly refused, so it now starts with `track`.)

| Sockets | Updates delivered | Lost | state → listener p50 / p95 / p99 / max | `room:join` p50 / p95 | server RSS before → after |
|---:|---:|---:|---|---|---|
| 220 (20 rooms) | 7,400 / 7,400 | 0 | 24 / 33 / 34 / 39 ms | 16 / 20 ms | 195 → 201 MB |
| 1,000 (50 rooms) | 53,675 / 53,675 | 0 | 18 / 32 / 37 / 40 ms | 36 / 45 ms | 242 → 359 MB |
| 2,000 (100 rooms) | 111,283 / 111,283 | 0 | 5 / 30 / 71 / 76 ms | 63 / 77 ms | 274 → 513 MB |

Same caveats as above, plus: load generator, API and the in-memory MongoDB share one machine; **one API process and no Redis**, so the cross-instance adapter is not exercised; each room has one controller sending about 4 updates a second, which is far busier than real listening (a person pauses now and then), so it is a stress shape rather than a realistic mix. Memory rose during a storm (about 240 MB at 2,000 sockets) and does not drop right after the sockets close, because Node keeps freed heap. To tell that from a leak, `CYCLES=6 ROOMS=50 LISTENERS=19 DURATION=8 npm run perf:rooms` repeats connect → storm → disconnect on one server (1,000 sockets, 29,000 updates per cycle, 100 % delivered every time) and measures idle memory after each cycle: **411 → 469 → 472 → 468 → 434 → 455 MB**. It levels off rather than climbing, which is no evidence of a leak across those six cycles, but six short cycles cannot rule out a slow one: a real soak (hours, with periodic reconnects and heap snapshots) has **not** been done. Network loss, reconnection storms and mobile radio behaviour are not covered.
