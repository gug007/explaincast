// The requests every cloud voice makes: tried again when the network or the
// provider has a moment, and their refusals read as the provider's own words.
const TRIES = 3;
const RETRY_AFTER_MAX_MS = 30000;

// How long a rate-limited reply asks to wait, from its retry-after header.
function retryAfterMs(res) {
  const s = parseFloat(res.headers.get("retry-after"));
  return Number.isFinite(s) && s >= 0 ? Math.min(s * 1000, RETRY_AFTER_MAX_MS) : 0;
}

// A dropped connection, a 5xx or a rate limit (429) is tried again, a rate
// limit no sooner than its retry-after; anything else, an account out of
// credit included, is a real error. `waitMs` is the pause before attempt n+1.
async function post(url, init, label, { waitMs = (n) => 1500 * n } = {}) {
  for (let attempt = 1; ; attempt++) {
    let wait = waitMs(attempt);
    try {
      const res = await fetch(url, init);
      const limited = res.status === 429 && !(await res.clone().text()).includes("insufficient_quota");
      if ((res.status < 500 && !limited) || attempt === TRIES) return res;
      if (limited) wait = Math.max(wait, retryAfterMs(res));
      console.log(`${label}: ${res.status}${limited ? " (rate limited)" : ""}, trying again (${attempt}/${TRIES})`);
    } catch (e) {
      if (attempt === TRIES) throw e;
      console.log(`${label}: ${e.cause?.code || e.message}, trying again (${attempt}/${TRIES})`);
    }
    await new Promise((r) => setTimeout(r, wait));
  }
}

// The message in an OpenAI or Google error body, else its start.
function summarize(body) {
  try {
    const error = JSON.parse(body)?.error;
    const said = typeof error === "string" ? error : error?.message;
    if (said) return said;
  } catch {
    // not JSON
  }
  return String(body).slice(0, 200);
}

module.exports = { post, summarize, TRIES };
