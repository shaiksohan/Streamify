import bcrypt from 'bcryptjs';
import { User } from '../models/Models.js';
import {
  useMemoryStore,
  memoryUsers,
  defaultProfiles,
  getUserByEmail,
} from '../config/db.js';
import generateToken from '../utils/generateToken.js';

export function sanitizeUser(user) {
  const profiles =
    user.profiles && user.profiles.length > 0
      ? user.profiles
      : defaultProfiles(user.watchlist || [], user.history || []);
  const activeProfileId = user.activeProfileId || profiles[0].id;
  const activeProfile = profiles.find((p) => p.id === activeProfileId) || profiles[0];
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role || 'member',
    parentalPin: user.parentalPin || '1234',
    activeProfileId,
    activeProfile,
    profiles,
    subscription: user.subscription || { plan: 'free', status: 'active' },
    watchlist: activeProfile.watchlist || [],
    history: activeProfile.history || [],
  };
}

export async function registerUser(req, res) {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Name, email, and password are required' });
    }
    const normalizedEmail = email.toLowerCase().trim();
    const hashedPassword = await bcrypt.hash(password, 10);

    if (await getUserByEmail(normalizedEmail)) {
      return res.status(409).json({ message: 'Email already registered' });
    }

    const baseUser = {
      name: name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      role: 'member',
      parentalPin: '1234',
      activeProfileId: 'profile-adult',
      profiles: defaultProfiles([], []),
      subscription: { plan: 'free', status: 'active' },
      watchlist: [],
      history: [],
    };

    let created;
    if (useMemoryStore) {
      created = { _id: `user-${Date.now()}`, ...baseUser };
      memoryUsers.set(normalizedEmail, created);
    } else {
      created = await User.create(baseUser);
    }

    const token = generateToken(created);
    return res.status(201).json({ token, user: sanitizeUser(created) });
  } catch (err) {
    return res.status(500).json({ message: 'Registration failed', error: err.message });
  }
}

export async function loginUser(req, res) {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }
    const user = await getUserByEmail(email.toLowerCase().trim());
    if (!user) return res.status(401).json({ message: 'Invalid email or password' });

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(401).json({ message: 'Invalid email or password' });

    const token = generateToken(user);
    return res.json({ token, user: sanitizeUser(user) });
  } catch (err) {
    return res.status(500).json({ message: 'Login failed', error: err.message });
  }
}

export async function getMe(req, res) {
  try {
    const user = await getUserByEmail(req.userPayload.email);
    if (!user) return res.status(404).json({ message: 'User not found' });
    return res.json({ user: sanitizeUser(user) });
  } catch {
    return res.status(500).json({ message: 'Failed to load profile' });
  }
}
