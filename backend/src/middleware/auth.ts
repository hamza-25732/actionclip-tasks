import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { getSupabase } from '../db/supabase';
import { AppError } from '../lib/AppError';

/** Fixed identity used when DEV_BYPASS_AUTH is on. Never reachable in production. */
export const DEV_USER_ID = '00000000-0000-4000-8000-000000000001';

export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  if (env.DEV_BYPASS_AUTH) {
    req.userId = DEV_USER_ID;
    next();
    return;
  }

  const header = req.header('authorization');
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : null;
  if (!token) {
    next(new AppError('UNAUTHORIZED', 'Missing bearer token.'));
    return;
  }

  const { data, error } = await getSupabase().auth.getUser(token);
  if (error || !data.user) {
    next(new AppError('UNAUTHORIZED', 'Invalid or expired session.'));
    return;
  }

  req.userId = data.user.id;
  next();
}
