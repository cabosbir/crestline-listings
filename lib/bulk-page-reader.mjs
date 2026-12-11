// Only active requests share a payload. A completed inventory/manifest page must
// never be reused for independent verification or stamped as newly fetched.
export function createBulkPageReader({shared, now=Date.now, report=()=>{}}={}) {
  const pending = new Map();
  const cooldowns = new Map();
  const maxCooldownMs = 86400000;

  async function loadPage(id, load) {
    let until = cooldowns.get(id) || 0;
    if (until <= now()) {
      cooldowns.delete(id);
      try {
        const stored = await shared?.get(id);
        const time = now();
        if (Number.isSafeInteger(stored) && stored > time && stored <= time + maxCooldownMs) until = stored;
      } catch { report('bulk-cooldown-read-unavailable'); }
    }
    const remaining = until - now();
    if (remaining > 0) {
      throw Object.assign(new Error('Inventory page cooling down'), {
        status:429, retryAfter:Math.ceil(remaining / 1000), providerCooldownActive:true
      });
    }
    try {
      return await load();
    } catch (error) {
      if (error?.status === 429) {
        const seconds = Math.max(1, Math.min(86400, Math.ceil(Number(error.retryAfter) || 300)));
        let deadline = now() + seconds * 1000;
        // A different instance may already have learned of a longer pause
        // while this request was at the provider. Respect any visible deadline.
        try {
          const stored = await shared?.get(id);
          if (Number.isSafeInteger(stored) && stored <= now() + maxCooldownMs) deadline = Math.max(deadline, stored);
        } catch { report('bulk-cooldown-read-unavailable'); }
        cooldowns.delete(id);
        cooldowns.set(id, deadline);
        if (cooldowns.size > 128) cooldowns.delete(cooldowns.keys().next().value);
        try { await shared?.set(id, deadline, {ttl:Math.max(1, Math.ceil((deadline-now())/1000))}); }
        catch { report('bulk-cooldown-write-unavailable'); }
      }
      throw error;
    }
  }

  return function read(id, load) {
    if (pending.has(id)) return pending.get(id);
    if (pending.size >= 32) {
      return Promise.reject(Object.assign(new Error('Inventory page queue busy'), {status:503, retryAfter:2}));
    }
    const request = loadPage(id, load).finally(() => pending.delete(id));
    pending.set(id, request);
    return request;
  };
}
