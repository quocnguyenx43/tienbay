import { timingSafeEqual } from './crypto';

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

export function bearerOk(request: Request, expected: string | undefined): boolean {
  if (!expected) return false;
  const match = /^Bearer +(.+)$/i.exec(request.headers.get('Authorization') ?? '');
  return match !== null && timingSafeEqual(match[1], expected);
}
