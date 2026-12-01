import { NextResponse } from 'next/server';
import { signToken } from '@/lib/auth';
import {
  ADMIN_COOKIE_NAME,
  getAdminCredentials,
  isAdminAuthenticated,
} from '@/lib/serverAuth';

export async function GET() {
  return NextResponse.json({ authenticated: isAdminAuthenticated() });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '').trim();

    if (!email || !password) {
      return NextResponse.json(
        { error: 'Email and password are required.' },
        { status: 400 }
      );
    }

    const { allowedEmails, adminPassword } = getAdminCredentials();

    if (!allowedEmails.includes(email) || password !== adminPassword) {
      return NextResponse.json(
        { error: 'Access Denied: Invalid Master Credentials. Unauthorized entry is logged.' },
        { status: 401 }
      );
    }

    const token = signToken({
      id: 'user-admin-01',
      email,
      fullName: 'RYNOCHI Chief Administrator',
      role: 'ADMIN',
    });

    const response = NextResponse.json({
      success: true,
      authenticated: true,
      email,
    });

    response.cookies.set(ADMIN_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 7, // 7 days
    });

    return response;
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Authentication failed' },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  const response = NextResponse.json({ success: true, authenticated: false });
  response.cookies.set(ADMIN_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
  return response;
}
