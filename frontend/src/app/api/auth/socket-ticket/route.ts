import { NextRequest, NextResponse } from 'next/server';
import { BACKEND_URL, SESSION_COOKIE } from '@/lib/session';

/** Exchanges the httpOnly session cookie for a 60-second Socket.IO ticket. */
export async function POST(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  try {
    const res = await fetch(`${BACKEND_URL}/auth/socket-ticket`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, cache: 'no-store' });
    return NextResponse.json(await res.json(), { status: res.status, headers: { 'cache-control': 'no-store' } });
  } catch {
    return NextResponse.json({ message: 'Realtime service unavailable' }, { status: 502 });
  }
}
