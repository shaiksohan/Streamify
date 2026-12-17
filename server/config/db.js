import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import moviesData from '../data/moviesData.js';
import { Movie, User, Coupon } from '../models/Models.js';

export let useMemoryStore = true;
export const memoryUsers = new Map();
export const memoryMovies = [...moviesData];
export const memoryCoupons = new Map([
  ['STREAM50', { _id: 'c-1', code: 'STREAM50', discountPercent: 50, active: true }],
  ['FREE100', { _id: 'c-2', code: 'FREE100', discountPercent: 100, active: true }],
]);
export const memoryPayments = [];
export const memoryNotifications = [
  {
    _id: 'notif-1',
    title: 'Welcome to Streamify 2.0',
    message: 'Explore 6 new TV Series including Loki, Arcane, and Stranger Things!',
    createdAt: new Date().toISOString(),
  },
];

export function defaultProfiles(watchlist = [], history = []) {
  return [
    {
      id: 'profile-adult',
      name: 'Main Profile',
      isKids: false,
      avatarColor: '#e50914',
      dailyLimitMinutes: 0,
      watchlist: [...watchlist],
      history: [...history],
      preferredGenres: ['Action & Adventure', 'Sci-Fi & Fantasy'],
    },
    {
      id: 'profile-kids',
      name: 'Kids',
      isKids: true,
      avatarColor: '#f59e0b',
      dailyLimitMinutes: 45,
      watchlist: ['coco', 'spider-verse'],
      history: [],
      preferredGenres: ['Animation & Family'],
    },
  ];
}

export async function getUserByEmail(email) {
  return useMemoryStore ? memoryUsers.get(email) : await User.findOne({ email });
}

export async function seedDatabase() {
  try {
    await Movie.syncIndexes();
    await Movie.collection.deleteMany({ _id: { $type: 'objectId' } });

    for (const m of moviesData) {
      await Movie.updateOne({ _id: m._id }, { $set: m }, { upsert: true });
    }
    console.log(`Synced ${moviesData.length} movies & series with MongoDB.`);

    const demoEmail = 'demo@streamify.io';
    if (!(await User.findOne({ email: demoEmail }))) {
      const hashedPassword = await bcrypt.hash('streamify123', 10);
      await User.create({
        name: 'Alex Mercer',
        email: demoEmail,
        password: hashedPassword,
        role: 'member',
        parentalPin: '1234',
        activeProfileId: 'profile-adult',
        profiles: defaultProfiles(
          ['avengers-endgame', 'dune-part-two', 'inception'],
          ['spider-man-no-way-home']
        ),
        subscription: { plan: 'free', status: 'active' },
        watchlist: ['avengers-endgame', 'dune-part-two', 'inception'],
        history: ['spider-man-no-way-home'],
      });
    }

    const adminEmail = 'admin@streamify.io';
    if (!(await User.findOne({ email: adminEmail }))) {
      const hashedPassword = await bcrypt.hash('admin123', 10);
      await User.create({
        name: 'Streamify Admin',
        email: adminEmail,
        password: hashedPassword,
        role: 'admin',
        parentalPin: '1234',
        activeProfileId: 'profile-adult',
        profiles: defaultProfiles(['loki-series', 'arcane-series'], []),
        subscription: { plan: 'premium', status: 'active' },
        watchlist: ['loki-series', 'arcane-series'],
        history: [],
      });
    }

    for (const c of memoryCoupons.values()) {
      await Coupon.updateOne(
        { code: c.code },
        { $setOnInsert: { code: c.code, discountPercent: c.discountPercent, active: c.active } },
        { upsert: true }
      );
    }
  } catch (err) {
    console.error('MongoDB seeding error:', err.message);
  }
}

export async function initMemoryStore() {
  const demoEmail = 'demo@streamify.io';
  if (!memoryUsers.has(demoEmail)) {
    const hashedPassword = await bcrypt.hash('streamify123', 10);
    memoryUsers.set(demoEmail, {
      _id: 'demo-user-1',
      name: 'Alex Mercer',
      email: demoEmail,
      password: hashedPassword,
      role: 'member',
      parentalPin: '1234',
      activeProfileId: 'profile-adult',
      profiles: defaultProfiles(
        ['avengers-endgame', 'dune-part-two', 'inception'],
        ['spider-man-no-way-home']
      ),
      subscription: { plan: 'free', status: 'active' },
      watchlist: ['avengers-endgame', 'dune-part-two', 'inception'],
      history: ['spider-man-no-way-home'],
    });
  }

  const adminEmail = 'admin@streamify.io';
  if (!memoryUsers.has(adminEmail)) {
    const hashedPassword = await bcrypt.hash('admin123', 10);
    memoryUsers.set(adminEmail, {
      _id: 'admin-user-1',
      name: 'Streamify Admin',
      email: adminEmail,
      password: hashedPassword,
      role: 'admin',
      parentalPin: '1234',
      activeProfileId: 'profile-adult',
      profiles: defaultProfiles(['loki-series', 'arcane-series'], []),
      subscription: { plan: 'premium', status: 'active' },
      watchlist: ['loki-series', 'arcane-series'],
      history: [],
    });
  }
}

export default async function connectDB() {
  const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/streamify';
  try {
    await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 2500 });
    useMemoryStore = false;
    console.log('Connected to MongoDB:', MONGO_URI);
    await seedDatabase();
  } catch {
    useMemoryStore = true;
    console.warn('MongoDB not reachable. Running with automatic in-memory fallback.');
    await initMemoryStore();
  }
}
