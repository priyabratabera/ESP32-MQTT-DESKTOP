import { NextRequest, NextResponse } from 'next/server';
import { BACKEND_URL, SESSION_COOKIE } from '@/lib/session';

export async function POST(req: NextRequest) {
  let body: { username?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ message: 'Invalid request' }, { status: 400 });
  }

  let res: Response;
  try {
    res = await fetch(`${BACKEND_URL}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': req.headers.get('x-forwarded-for') ?? '' },
      body: JSON.stringify({ username: body.username ?? '', password: body.password ?? '' }),
      cache: 'no-store',
    });
  } catch {
    return NextResponse.json({ message: 'Authentication service is unreachable. Please try again shortly.' }, { status: 503 });
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      res.status === 429 ? 'Too many attempts. Please wait a minute and try again.' : data?.message ?? 'Sign-in failed';
    return NextResponse.json({ message: Array.isArray(message) ? message[0] : message }, { status: res.status });
  }

  const out = NextResponse.json({ user: data.user, expiresAt: data.expiresAt });
  out.cookies.set(SESSION_COOKIE, data.accessToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires: new Date(data.expiresAt),
  });
  return out;
}
