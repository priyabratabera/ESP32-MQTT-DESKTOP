import { NextRequest, NextResponse } from 'next/server';

const SESSION_COOKIE = 'so_session';

/** Lightweight check that the cookie holds an unexpired JWT. Signature is verified by the API on every call. */
function hasValidSession(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return false;
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.exp === 'number' && payload.exp * 1000 > Date.now();
  } catch {
    return false;
  }
}

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const authed = hasValidSession(req);

  if (pathname.startsWith('/dashboard') && !authed) {
    const url = new URL('/login', req.url);
    url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }
  if ((pathname === '/login' || pathname === '/') && authed) {
    return NextResponse.redirect(new URL('/dashboard', req.url));
  }
  if (pathname === '/') return NextResponse.redirect(new URL('/login', req.url));
  return NextResponse.next();
}

export const config = { matcher: ['/', '/login', '/dashboard/:path*'] };
