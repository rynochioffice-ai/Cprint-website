import { cookies } from 'next/headers';
import { verifyToken } from './auth';

export const ADMIN_COOKIE_NAME = 'rynochi_admin_session';

export function isAdminAuthenticated(): boolean {
  try {
    const cookieStore = cookies();
    const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
    if (!token) return false;
    const payload = verifyToken(token);
    return Boolean(payload && payload.role === 'ADMIN');
  } catch {
    return false;
  }
}

export function getAdminCredentials() {
  const primaryEmail = (process.env.ADMIN_EMAIL || 'admin@rynochi.com').trim().toLowerCase();
  const allowedEmails = Array.from(
    new Set([primaryEmail, 'rynochioffice@gmail.com', 'admin@rynochi.com'])
  );
  const adminPassword = (process.env.ADMIN_PASSWORD || 'Admin@Rynochi2026!').trim();
  return { allowedEmails, adminPassword };
}
