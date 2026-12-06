// Market feed — LIVE CoinGecko price by default, with a labelled fallback.
// The agent's reasoning uses the real BTC price. Scenario outcomes do NOT
// depend on the price (A = 5% executes, B = 20% rejects, B2 = stranger
// rejects); the price only changes the AI's reasoning text.
// If the live fetch fails, we fall back to the last-known price and label
// it source: "CACHED" so a demo viewer can never mistake it for live.
export const MOCK_REFERENCE_BTC_USD = 100_000;

// Last-known price, from a verified CoinGecko fetch on 2026-12-03 22:00 MYT.
// Used ONLY as the fallback when the live fetch fails.
export const LAST_KNOWN = { btcUsd: 52_392, change24hPct: -12.36, fetchedAt: "2026-12-03T22:00:31+08:00" };

const COINGECKO_URL =
  "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&include_24hr_change=true";

async function fetchLiveBtc() {
  const res = await fetch(COINGECKO_URL, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`CoinGecko HTTP ${res.status}`);
  const d = await res.json();
  const btc = d?.bitcoin;
  if (!btc || typeof btc.usd !== "number" || typeof btc.usd_24h_change !== "number") {
    throw new Error("CoinGecko response missing bitcoin.usd / usd_24h_change");
  }
  return { btcUsd: btc.usd, change24hPct: btc.usd_24h_change };
}

export async function getMarket(scenario = "A") {
  // The price is the same for every scenario now (live market data); the
  // scenario only changes the proposal, never the price.
  try {
    const live = await fetchLiveBtc();
    return {
      source: "LIVE",
      asset: "BTC",
      btcUsd: live.btcUsd,
      change24hPct: live.change24hPct,
      referenceBtcUsd: MOCK_REFERENCE_BTC_USD,
      fetchedAt: new Date().toISOString(),
      note: "Live BTC price from CoinGecko (free public API, no key).",
    };
  } catch (e) {
    return {
      source: "CACHED",
      asset: "BTC",
      btcUsd: LAST_KNOWN.btcUsd,
      change24hPct: LAST_KNOWN.change24hPct,
      referenceBtcUsd: MOCK_REFERENCE_BTC_USD,
      fetchedAt: LAST_KNOWN.fetchedAt,
      note: `Live CoinGecko fetch failed (${e.message}); showing last-known price. Not a live quote.`,
    };
  }
}
