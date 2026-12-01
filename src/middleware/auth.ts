import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken } from '../lib/auth-crypto.ts';
import { getUserById } from '../db/users.ts';

export interface DbUserRecord {
  id: number;
  username: string;
  email: string;
  isActive: boolean;
}

export interface AuthRequest extends Request {
  dbUser?: DbUserRecord;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      detail: 'Not authenticated. Include an Authorization: Bearer <token> header.',
    });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ detail: 'Missing bearer token.' });
  }

  const payload = verifyAccessToken(token);
  if (!payload) {
    return res.status(401).json({ detail: 'Invalid or expired authentication token.' });
  }

  try {
    const dbUser = await getUserById(payload.userId);
    if (!dbUser) {
      return res.status(401).json({ detail: 'User not found.' });
    }
    if (!dbUser.isActive) {
      return res.status(403).json({ detail: 'User account is inactive.' });
    }
    req.dbUser = {
      id: dbUser.id,
      username: dbUser.username,
      email: dbUser.email,
      isActive: dbUser.isActive,
    };
    return next();
  } catch (error) {
    console.error('Error resolving authenticated user:', error);
    return res.status(500).json({ detail: 'Failed to verify authentication.' });
  }
};
