// Reads settings from the backend; falls back to defaults on error (100 MB / 2 GB, Google's public STUN, storage off).
const DEFAULTS = {
  maxTransfer: 100 * 1024 * 1024,              // plain USER: per send
  verifiedMaxTransfer: 2 * 1024 * 1024 * 1024, // VERIFIED_USER / ADMIN: per send
  maxFiles: 200,
  relayQuota: 50 * 1024 * 1024,
  roomTtlSeconds: 600,
  iceServers: [{ urls: ['stun:stun.l.google.com:19302'] }],
  authUrl: null,
  storage: { enabled: false, verifiedDirectMax: 500 * 1024 * 1024, tempTtlSeconds: 300, maxRetentionMinutes: 90 * 1440, quotaBytes: 0 },
};

export async function loadConfig() {
  try {
    const resp = await fetch('api/config', { cache: 'no-store' });
    if (!resp.ok) return DEFAULTS;
    const c = await resp.json();
    return {
      maxTransfer: Number(c.maxTransfer) || DEFAULTS.maxTransfer,
      verifiedMaxTransfer: Number(c.verifiedMaxTransfer) || DEFAULTS.verifiedMaxTransfer,
      maxFiles: Number(c.maxFiles) || DEFAULTS.maxFiles,
      relayQuota: Number(c.relayQuota) || DEFAULTS.relayQuota,
      roomTtlSeconds: Number(c.roomTtlSeconds) || DEFAULTS.roomTtlSeconds,
      iceServers: Array.isArray(c.iceServers) ? c.iceServers : DEFAULTS.iceServers,
      authUrl: typeof c.authUrl === 'string' && c.authUrl ? c.authUrl.replace(/\/+$/, '') : null,
      storage: { ...DEFAULTS.storage, ...(c.storage || {}) },
    };
  } catch {
    return DEFAULTS;
  }
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
