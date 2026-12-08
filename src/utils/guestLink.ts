/**
 * Guest QR links (FE-4). The link must open on the guest's phone, so it is built from a phone-accessible frontend
 * base URL: `VITE_GUEST_APP_BASE_URL` if configured, otherwise the current origin — but never a loopback host.
 * The access token stays in the URL fragment (`#token=`), which browsers do not send to servers.
 */

export type GuestBaseUrl = { ok: true; baseUrl: string } | { ok: false; reason: string };

const LOOPBACK_HOSTS = new Set(["localhost", "0.0.0.0", "[::1]", "[::]", "::1"]);

export const isLoopbackHost = (hostname: string) => {
  const host = hostname.toLowerCase();
  return LOOPBACK_HOSTS.has(host) || host.endsWith(".localhost") || /^127(\.\d{1,3}){3}$/.test(host);
};

const CONFIG_HINT =
  "Вкажіть VITE_GUEST_APP_BASE_URL (адреса фронтенду, доступна з телефону, напр. http://192.168.0.10:5173) і перезапустіть фронтенд.";

export function resolveGuestBaseUrl(
  configured: string | undefined = import.meta.env.VITE_GUEST_APP_BASE_URL,
  currentOrigin: string = window.location.origin
): GuestBaseUrl {
  const value = configured?.trim() || currentOrigin;
  const source = configured?.trim() ? "VITE_GUEST_APP_BASE_URL" : "поточна адреса сторінки";
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, reason: `Некоректна адреса для гостьових посилань (${source}). ${CONFIG_HINT}` };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, reason: `Гостьове посилання має бути http(s) (${source}). ${CONFIG_HINT}` };
  }
  if (isLoopbackHost(url.hostname)) {
    return {
      ok: false,
      reason: `Адреса ${url.host} (${source}) недоступна з телефону гостя. ${CONFIG_HINT}`,
    };
  }
  if (url.search || url.hash) {
    return { ok: false, reason: `Базова адреса не повинна містити ? або # (${source}). ${CONFIG_HINT}` };
  }
  return { ok: true, baseUrl: `${url.origin}${url.pathname.replace(/\/+$/, "")}` };
}

/**
 * Combines the base URL with the backend's `guestPath` (`/guest/spot-tasks/{n}#token=…`). Throws if the path does not
 * carry exactly this token in the fragment, so a token can never end up in a query string.
 */
export function buildGuestLink(baseUrl: string, guestPath: string, accessToken: string): string {
  const hashAt = guestPath.indexOf("#");
  const path = hashAt < 0 ? guestPath : guestPath.slice(0, hashAt);
  const fragment = hashAt < 0 ? "" : guestPath.slice(hashAt + 1);
  if (!path.startsWith("/") || path.includes("?") || fragment !== `token=${accessToken}`) {
    throw new Error("Unexpected guestPath format from the backend.");
  }
  return `${baseUrl}${path}#token=${accessToken}`;
}

export const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" });

/** Same instant despite possibly different ISO serializations. */
export const sameInstant = (a: string | null | undefined, b: string | null | undefined) =>
  a === b || (a != null && b != null && Date.parse(a) === Date.parse(b));


