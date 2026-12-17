import jwt from 'jsonwebtoken';
import { getUserByEmail } from '../config/db.js';

export async function authMiddleware(req, res, next) {
  const JWT_SECRET = process.env.JWT_SECRET || 'streamify_super_secret_key_2026';
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Authorization token required' });
  }
  const token = authHeader.split(' ')[1];
  try {
    req.userPayload = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
}

export const protect = authMiddleware;

export async function optionalAuthMiddleware(req, res, next) {
  const JWT_SECRET = process.env.JWT_SECRET || 'streamify_super_secret_key_2026';
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      req.userPayload = jwt.verify(authHeader.split(' ')[1], JWT_SECRET);
    } catch {
      req.userPayload = null;
    }
  }
  next();
}

export async function isUserInKidsMode(req) {
  if (!req.userPayload?.email) return false;
  const user = await getUserByEmail(req.userPayload.email);
  if (!user) return false;
  const active = (user.profiles || []).find((p) => p.id === user.activeProfileId);
  return Boolean(active?.isKids);
}

export function adminMiddleware(req, res, next) {
  if (req.userPayload?.role !== 'admin') {
    return res.status(403).json({ message: 'Administrator access required' });
  }
  next();
}
