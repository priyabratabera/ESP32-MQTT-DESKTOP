import { NextRequest, NextResponse } from 'next/server';
import { BACKEND_URL, SESSION_COOKIE } from '@/lib/session';

/**
 * Authenticated BFF proxy: the browser never sees the JWT. It lives in an httpOnly cookie and is
 * attached here as a Bearer token when forwarding to the NestJS API.
 */
async function forward(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

  const { path } = await params;
  const target = `${BACKEND_URL}/${path.map(encodeURIComponent).join('/')}${req.nextUrl.search}`;
  const hasBody = !['GET', 'HEAD'].includes(req.method);

  try {
    const res = await fetch(target, {
      method: req.method,
      headers: { authorization: `Bearer ${token}`, ...(hasBody && { 'content-type': 'application/json' }) },
      body: hasBody ? await req.text() : undefined,
      cache: 'no-store',
    });
    const body = await res.text();
    const out = new NextResponse(body, {
      status: res.status,
      headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' },
    });
    if (res.status === 401) out.cookies.set(SESSION_COOKIE, '', { path: '/', maxAge: 0 });
    return out;
  } catch {
    return NextResponse.json({ message: 'Upstream API unavailable' }, { status: 502 });
  }
}

export { forward as GET, forward as POST, forward as PATCH, forward as PUT, forward as DELETE };
