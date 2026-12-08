/**
 * API helpers for local Vite proxy and production (Vercel → Railway).
 *
 * Local Docker / npm: leave VITE_API_URL empty and call `/api/...`
 * (Vite proxies to the backend).
 *
 * Vercel: set VITE_API_URL to your Railway public URL, e.g.
 * https://your-app.up.railway.app
 */

const trimTrailingSlash = (value: string): string => value.replace(/\/+$/, "");

export const API_BASE = trimTrailingSlash(
  String(import.meta.env.VITE_API_URL ?? "").trim(),
);

export const apiUrl = (path: string): string => {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE}${normalized}`;
};
