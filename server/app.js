import express from 'express';
import cors from 'cors';
import crypto from 'crypto';
import authRoutes from './routes/authRoutes.js';
import { sanitizeUser } from './controllers/authController.js';
import {
  authMiddleware,
  optionalAuthMiddleware,
  adminMiddleware,
  isUserInKidsMode,
} from './middleware/authMiddleware.js';
import { notFound, errorHandler } from './middleware/errorMiddleware.js';
import {
  useMemoryStore,
  memoryUsers,
  memoryMovies,
  memoryCoupons,
  memoryPayments,
  memoryNotifications,
  getUserByEmail,
} from './config/db.js';
import { Movie, Coupon, Payment, Notification } from './models/Models.js';

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const GENRES_LIST = [
  'Action',
  'Sci-Fi',
  'Thriller & Mystery',
  'Comedy',
  'Horror',
  'Romance & Drama',
  'Animation & Family',
  'Indian Cinema',
  'Kids Zone',
  'Adventure & Fantasy',
];

const PLAN_PRICES = {
  trial: 0,
  standard: 199,
  premium: 499,
};

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', mode: useMemoryStore ? 'in-memory' : 'mongodb' });
});

// Auth routes
app.use('/api/auth', authRoutes);

// Profiles: Create, Switch, Update PIN
app.post('/api/profiles', authMiddleware, async (req, res) => {
  try {
    const { name, isKids, dailyLimitMinutes } = req.body;
    if (!name) return res.status(400).json({ message: 'Profile name is required' });
    const user = await getUserByEmail(req.userPayload.email);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const newProfile = {
      id: `profile-${Date.now()}`,
      name: name.trim(),
      isKids: Boolean(isKids),
      avatarColor: isKids ? '#f59e0b' : '#3b82f6',
      dailyLimitMinutes: isKids ? Number(dailyLimitMinutes) || 45 : 0,
      watchlist: [],
      history: [],
      preferredGenres: isKids ? ['Animation & Family'] : [],
    };
    user.profiles = [...(user.profiles || []), newProfile];
    user.activeProfileId = newProfile.id;
    if (!useMemoryStore) await user.save();

    return res.status(201).json({ user: sanitizeUser(user) });
  } catch (err) {
    return res.status(500).json({ message: 'Failed to create profile', error: err.message });
  }
});

app.post('/api/profiles/switch', authMiddleware, async (req, res) => {
  try {
    const { profileId, pin } = req.body;
    const user = await getUserByEmail(req.userPayload.email);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const currentProfile = (user.profiles || []).find((p) => p.id === user.activeProfileId);
    const targetProfile = (user.profiles || []).find((p) => p.id === profileId);
    if (!targetProfile) return res.status(404).json({ message: 'Profile not found' });

    if (currentProfile?.isKids && !targetProfile.isKids) {
      if (pin !== (user.parentalPin || '1234')) {
        return res.status(403).json({ message: 'Incorrect Parental PIN' });
      }
    }

    user.activeProfileId = targetProfile.id;
    if (!useMemoryStore) await user.save();
    return res.json({ user: sanitizeUser(user) });
  } catch {
    return res.status(500).json({ message: 'Failed to switch profile' });
  }
});

app.post('/api/profiles/pin', authMiddleware, async (req, res) => {
  try {
    const { pin } = req.body;
    if (!pin || !/^\d{4}$/.test(pin)) {
      return res.status(400).json({ message: 'PIN must be 4 digits' });
    }
    const user = await getUserByEmail(req.userPayload.email);
    if (!user) return res.status(404).json({ message: 'User not found' });
    user.parentalPin = pin;
    if (!useMemoryStore) await user.save();
    return res.json({ message: 'Parental PIN updated', user: sanitizeUser(user) });
  } catch {
    return res.status(500).json({ message: 'Failed to update PIN' });
  }
});

// Movies: Genres
app.get('/api/movies/genres', (req, res) => {
  res.json({ genres: GENRES_LIST });
});

// Movies: List
app.get('/api/movies', optionalAuthMiddleware, async (req, res) => {
  try {
    const { genre, search, marvel, phase, type, indian, language, kids } = req.query;
    let list = useMemoryStore ? [...memoryMovies] : await Movie.find({}).lean();

    if (await isUserInKidsMode(req)) {
      list = list.filter((m) => m.maturity === 'G' || m.maturity === 'PG');
    }

    if (indian === 'true') list = list.filter((m) => m.isIndian);
    if (language && language !== 'All') list = list.filter((m) => m.language === language);
    if (kids === 'true') list = list.filter((m) => m.isKidsContent || m.maturity === 'G' || m.maturity === 'PG');
    if (type && type !== 'all') {
      list = list.filter((m) => (m.type || 'movie') === type);
    }
    if (marvel === 'true') list = list.filter((m) => m.isMarvel);
    if (phase && phase !== 'All') list = list.filter((m) => m.mcuPhase === phase);
    if (genre && genre !== 'All') {
      if (genre === 'Marvel Cinematic Universe (MCU)') list = list.filter((m) => m.isMarvel);
      else if (genre === 'Trending Now') list = list.filter((m) => m.isTrending);
      else list = list.filter((m) => m.genres.includes(genre));
    }
    if (search) {
      const q = search.toLowerCase().trim();
      list = list.filter(
        (m) =>
          m.title.toLowerCase().includes(q) ||
          m.director.toLowerCase().includes(q) ||
          (m.language || '').toLowerCase().includes(q) ||
          (m.industry || '').toLowerCase().includes(q) ||
          (m.type || 'movie').toLowerCase().includes(q) ||
          m.genres.some((g) => g.toLowerCase().includes(q)) ||
          m.cast.some((c) => c.toLowerCase().includes(q))
      );
    }

    res.json({ movies: list, total: list.length });
  } catch (err) {
    res.status(500).json({ message: 'Failed to fetch movies', error: err.message });
  }
});

// Movies: Single
app.get('/api/movies/:id', optionalAuthMiddleware, async (req, res) => {
  try {
    const movie = useMemoryStore
      ? memoryMovies.find((m) => m._id === req.params.id)
      : await Movie.findById(req.params.id).lean();
    if (!movie) return res.status(404).json({ message: 'Movie not found' });
    if ((await isUserInKidsMode(req)) && movie.maturity !== 'G' && movie.maturity !== 'PG') {
      return res.status(403).json({ message: 'Restricted in Kids Mode' });
    }
    res.json({ movie });
  } catch {
    res.status(500).json({ message: 'Failed to fetch movie' });
  }
});

// Movies: Watch Full Movie (Subscription + Kids Mode Verified)
app.get('/api/movies/:id/watch', authMiddleware, async (req, res) => {
  try {
    const user = await getUserByEmail(req.userPayload.email);
    if (!user) return res.status(401).json({ message: 'User not found' });

    const movie = useMemoryStore
      ? memoryMovies.find((m) => m._id === req.params.id)
      : await Movie.findById(req.params.id).lean();
    if (!movie) return res.status(404).json({ message: 'Title not found' });

    const activeProfile = (user.profiles || []).find((p) => p.id === user.activeProfileId);
    if (activeProfile?.isKids && movie.maturity !== 'G' && movie.maturity !== 'PG') {
      return res.status(403).json({ message: 'This title is restricted in Kids Mode.' });
    }

    const plan = user.subscription?.plan || 'free';
    if (user.role !== 'admin') {
      if (plan === 'free') {
        return res.status(403).json({
          requiresSubscription: true,
          message: 'Active subscription required to watch full movies.',
        });
      }
      if (movie.isPremium && plan !== 'premium') {
        return res.status(403).json({
          requiresSubscription: true,
          message: 'Premium 4K plan required for this title.',
        });
      }
    }

    if (!movie.movieUrl) {
      return res.json({
        available: false,
        movieUrl: null,
        message: 'Full movie playback is not currently available. Please check back later.',
      });
    }

    return res.json({ available: true, movieUrl: movie.movieUrl });
  } catch {
    return res.status(500).json({ message: 'Failed to verify playback access' });
  }
});

// Reviews: Post 1-5 star rating & comment
app.post('/api/movies/:id/reviews', authMiddleware, async (req, res) => {
  try {
    const { rating, comment } = req.body;
    const numRating = Number(rating);
    if (!numRating || numRating < 1 || numRating > 5 || !comment?.trim()) {
      return res.status(400).json({ message: 'Rating (1-5) and comment are required' });
    }
    const user = await getUserByEmail(req.userPayload.email);
    const review = {
      _id: `rev-${Date.now()}`,
      userId: user ? user._id.toString() : req.userPayload.id,
      userName: user ? user.name : 'Streamify Member',
      rating: numRating,
      comment: comment.trim(),
      createdAt: new Date().toISOString(),
    };

    if (useMemoryStore) {
      const movie = memoryMovies.find((m) => m._id === req.params.id);
      if (!movie) return res.status(404).json({ message: 'Title not found' });
      movie.reviews = [review, ...(movie.reviews || [])];
      return res.status(201).json({ movie });
    }

    const movie = await Movie.findById(req.params.id);
    if (!movie) return res.status(404).json({ message: 'Title not found' });
    movie.reviews = [review, ...(movie.reviews || [])];
    await movie.save();
    return res.status(201).json({ movie });
  } catch (err) {
    return res.status(500).json({ message: 'Failed to post review', error: err.message });
  }
});

// Recommendations Engine
app.get('/api/recommendations', authMiddleware, async (req, res) => {
  try {
    const user = await getUserByEmail(req.userPayload.email);
    const allMovies = useMemoryStore ? [...memoryMovies] : await Movie.find({}).lean();
    if (!user) return res.json({ recommendations: allMovies.slice(0, 8) });

    const profile =
      (user.profiles || []).find((p) => p.id === user.activeProfileId) ||
      user.profiles?.[0] || { watchlist: user.watchlist, history: user.history };

    const watchedSet = new Set(profile.history || []);
    const watchlistSet = new Set(profile.watchlist || []);
    const genreScores = {};

    allMovies.forEach((m) => {
      const id = m._id.toString();
      if (watchedSet.has(id) || watchlistSet.has(id)) {
        m.genres.forEach((g) => {
          genreScores[g] = (genreScores[g] || 0) + 2;
        });
      }
      if ((m.reviews || []).some((r) => r.userId === user._id.toString() && r.rating >= 4)) {
        m.genres.forEach((g) => {
          genreScores[g] = (genreScores[g] || 0) + 3;
        });
      }
    });

    const scored = allMovies
      .filter((m) => !watchedSet.has(m._id.toString()))
      .filter((m) => (!profile.isKids ? true : m.maturity === 'G' || m.maturity === 'PG'))
      .map((m) => ({
        movie: m,
        score: m.genres.reduce((acc, g) => acc + (genreScores[g] || 0), 0) + (m.isTrending ? 1 : 0),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 10)
      .map((x) => x.movie);

    res.json({ recommendations: scored });
  } catch {
    res.status(500).json({ message: 'Failed to compute recommendations' });
  }
});

// Watchlist & History (profile-aware)
app.post('/api/watchlist', authMiddleware, async (req, res) => {
  try {
    const { movieId } = req.body;
    if (!movieId) return res.status(400).json({ message: 'movieId is required' });
    const user = await getUserByEmail(req.userPayload.email);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const profile = (user.profiles || []).find((p) => p.id === user.activeProfileId);
    const list = profile ? profile.watchlist : user.watchlist;
    const exists = list.includes(movieId);
    const updated = exists ? list.filter((id) => id !== movieId) : [movieId, ...list];

    if (profile) profile.watchlist = updated;
    else user.watchlist = updated;

    if (!useMemoryStore) await user.save();
    return res.json({ watchlist: updated, added: !exists });
  } catch {
    return res.status(500).json({ message: 'Failed to update watchlist' });
  }
});

app.post('/api/history', authMiddleware, async (req, res) => {
  try {
    const { movieId } = req.body;
    if (!movieId) return res.status(400).json({ message: 'movieId is required' });
    const user = await getUserByEmail(req.userPayload.email);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const profile = (user.profiles || []).find((p) => p.id === user.activeProfileId);
    const list = profile ? profile.history : user.history;
    const updated = [movieId, ...list.filter((id) => id !== movieId)].slice(0, 12);

    if (profile) profile.history = updated;
    else user.history = updated;

    if (!useMemoryStore) await user.save();
    return res.json({ history: updated });
  } catch {
    return res.status(500).json({ message: 'Failed to update history' });
  }
});

// Subscriptions: Apply Coupon & Checkout
app.post('/api/subscriptions/apply-coupon', async (req, res) => {
  try {
    const code = (req.body.code || '').toUpperCase().trim();
    const coupon = useMemoryStore
      ? memoryCoupons.get(code)
      : await Coupon.findOne({ code, active: true }).lean();

    if (!coupon || !coupon.active) {
      return res.status(404).json({ message: 'Invalid or expired coupon code' });
    }
    return res.json({ code: coupon.code, discountPercent: coupon.discountPercent });
  } catch {
    return res.status(500).json({ message: 'Failed to validate coupon' });
  }
});

const getPaymentSecret = () => process.env.JWT_SECRET || 'streamify_dev_secret';

const signPayment = (transactionId, userId, plan, amount) =>
  crypto
    .createHmac('sha256', getPaymentSecret())
    .update(`${transactionId}:${userId}:${plan}:${amount}`)
    .digest('hex');

export async function syncSubscriptionExpiry(user) {
  if (!user || !user.subscription) return user;
  const now = new Date();
  const exp = user.subscription.trialEndsAt || user.subscription.expiresAt;
  if (
    user.subscription.status === 'active' &&
    exp &&
    new Date(exp) < now
  ) {
    user.subscription.status = 'expired';
    if (!useMemoryStore && typeof user.save === 'function') {
      await user.save();
    }
  }
  return user;
}

app.post('/api/subscriptions/checkout', authMiddleware, async (req, res) => {
  try {
    const { plan, couponCode, method } = req.body;
    if (!['trial', 'standard', 'premium'].includes(plan)) {
      return res.status(400).json({ message: 'Invalid subscription plan' });
    }
    const user = await getUserByEmail(req.userPayload.email);
    if (!user) return res.status(404).json({ message: 'User not found' });
    await syncSubscriptionExpiry(user);

    let amount = PLAN_PRICES[plan];
    let appliedCode = null;
    if (couponCode) {
      const code = couponCode.toUpperCase().trim();
      const coupon = useMemoryStore
        ? memoryCoupons.get(code)
        : await Coupon.findOne({ code, active: true }).lean();
      if (coupon && coupon.active) {
        amount = Math.round(amount * (1 - coupon.discountPercent / 100));
        appliedCode = coupon.code;
      }
    }

    const transactionId = `TXN-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const isTrial = plan === 'trial';
    const now = Date.now();
    const trialEndsAt = isTrial ? new Date(now + 7 * 24 * 60 * 60 * 1000) : null;
    const expiresAt = new Date(now + (isTrial ? 7 : 30) * 24 * 60 * 60 * 1000);
    const signature = signPayment(transactionId, user._id.toString(), plan, amount);

    const paymentRecord = {
      txnId: transactionId,
      transactionId,
      userId: user._id.toString(),
      userEmail: user.email,
      plan,
      amount,
      currency: 'INR',
      couponCode: appliedCode,
      method: method || 'UPI',
      signature,
      status: 'pending',
      isTrial,
      trialEndsAt,
      expiresAt,
      createdAt: new Date().toISOString(),
    };

    if (useMemoryStore) {
      memoryPayments.unshift(paymentRecord);
    } else {
      await Payment.create(paymentRecord);
    }

    return res.json({
      payment: paymentRecord,
      transactionId,
      signature,
      user: sanitizeUser(user),
    });
  } catch (err) {
    return res.status(500).json({ message: 'Checkout failed', error: err.message });
  }
});

app.post('/api/subscriptions/verify', authMiddleware, async (req, res) => {
  try {
    const { transactionId, signature } = req.body;
    if (!transactionId || !signature) {
      return res.status(400).json({ message: 'transactionId and signature are required' });
    }
    const user = await getUserByEmail(req.userPayload.email);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const payment = useMemoryStore
      ? memoryPayments.find((p) => (p.transactionId || p.txnId) === transactionId)
      : await Payment.findOne({ $or: [{ transactionId }, { txnId: transactionId }] });

    if (!payment) {
      return res.status(404).json({ message: 'Payment record not found' });
    }

    const expectedSig = signPayment(
      transactionId,
      payment.userId.toString(),
      payment.plan,
      payment.amount
    );
    const sigBuf = Buffer.from(String(signature), 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      payment.status = 'failed';
      if (!useMemoryStore) await payment.save();
      return res.status(400).json({ message: 'Invalid payment signature' });
    }

    payment.status = 'verified';
    user.subscription = {
      plan: payment.plan,
      status: 'active',
      trialEndsAt: payment.trialEndsAt || null,
      expiresAt: payment.expiresAt || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    };

    if (!useMemoryStore) {
      await payment.save();
      await user.save();
    }

    return res.json({ payment, user: sanitizeUser(user) });
  } catch (err) {
    return res.status(500).json({ message: 'Payment verification failed', error: err.message });
  }
});

// Notifications (Public read)
app.get('/api/notifications', async (req, res) => {
  const list = useMemoryStore
    ? memoryNotifications
    : await Notification.find({}).sort({ createdAt: -1 }).limit(10).lean();
  res.json({ notifications: list });
});

// Admin Endpoints
app.get('/api/admin/analytics', authMiddleware, adminMiddleware, async (req, res) => {
  const users = useMemoryStore ? Array.from(memoryUsers.values()) : await User.find({}).lean();
  const movies = useMemoryStore ? memoryMovies : await Movie.find({}).lean();
  const payments = useMemoryStore ? memoryPayments : await Payment.find({}).sort({ createdAt: -1 }).lean();
  const coupons = useMemoryStore ? Array.from(memoryCoupons.values()) : await Coupon.find({}).lean();
  const notifications = useMemoryStore
    ? memoryNotifications
    : await Notification.find({}).sort({ createdAt: -1 }).lean();

  const totalRevenue = payments.reduce((sum, p) => sum + (p.amount || 0), 0);
  const activeSubscriptions = users.filter((u) => u.subscription?.plan && u.subscription.plan !== 'free').length;
  const topRated = [...movies].sort((a, b) => b.rating - a.rating).slice(0, 5);

  res.json({
    stats: {
      totalUsers: users.length,
      activeSubscriptions,
      totalRevenue,
      totalTitles: movies.length,
    },
    topRated,
    users: users.map(sanitizeUser),
    payments,
    coupons,
    notifications,
  });
});

app.post('/api/admin/movies', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const body = req.body;
    const id = body.id || `${(body.title || 'title').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()}`;
    const trailerId = body.trailerId || 'TcMBFSGVi1c';
    const newMovie = {
      _id: id,
      id,
      title: body.title,
      year: Number(body.year) || 2025,
      rating: Number(body.rating) || 8.0,
      duration: body.duration || '2h 00m',
      director: body.director || 'Streamify Originals',
      cast: Array.isArray(body.cast) ? body.cast : ['Featured Cast'],
      description: body.description || 'Added via Streamify Admin Catalogue.',
      genres: Array.isArray(body.genres) && body.genres.length > 0 ? body.genres : ['Action & Adventure'],
      trailerId,
      isMarvel: Boolean(body.isMarvel),
      mcuPhase: body.isMarvel ? body.mcuPhase || 'Phase 4–5' : null,
      isTrending: Boolean(body.isTrending),
      maturity: body.maturityRating || 'PG-13',
      maturityRating: body.maturityRating || 'PG-13',
      type: body.type || 'movie',
      seasons: body.type === 'series' ? Number(body.seasons) || 1 : null,
      isPremium: Boolean(body.isPremium),
      reviews: [],
      backdropUrl: `https://img.youtube.com/vi/${trailerId}/maxresdefault.jpg`,
      posterUrl: `https://img.youtube.com/vi/${trailerId}/hqdefault.jpg`,
    };

    if (useMemoryStore) {
      memoryMovies.unshift(newMovie);
    } else {
      await Movie.create(newMovie);
    }
    res.status(201).json({ movie: newMovie });
  } catch (err) {
    res.status(500).json({ message: 'Failed to add title', error: err.message });
  }
});

app.delete('/api/admin/movies/:id', authMiddleware, adminMiddleware, async (req, res) => {
  if (useMemoryStore) {
    const idx = memoryMovies.findIndex((m) => m._id === req.params.id);
    if (idx !== -1) memoryMovies.splice(idx, 1);
  } else {
    await Movie.findByIdAndDelete(req.params.id);
  }
  res.json({ deleted: req.params.id });
});

app.post('/api/admin/coupons', authMiddleware, adminMiddleware, async (req, res) => {
  const code = (req.body.code || '').toUpperCase().trim();
  const discountPercent = Number(req.body.discountPercent) || 25;
  if (!code) return res.status(400).json({ message: 'Coupon code required' });

  const coupon = { _id: `c-${Date.now()}`, code, discountPercent, active: true };
  if (useMemoryStore) {
    memoryCoupons.set(code, coupon);
  } else {
    await Coupon.updateOne({ code }, { $set: { discountPercent, active: true } }, { upsert: true });
  }
  res.status(201).json({ coupon });
});

app.post('/api/admin/notifications', authMiddleware, adminMiddleware, async (req, res) => {
  const { title, message } = req.body;
  if (!title || !message) return res.status(400).json({ message: 'Title and message required' });
  const notif = { _id: `notif-${Date.now()}`, title, message, createdAt: new Date().toISOString() };
  if (useMemoryStore) memoryNotifications.unshift(notif);
  else await Notification.create(notif);
  res.status(201).json({ notification: notif });
});

app.delete('/api/admin/reviews/:movieId/:reviewId', authMiddleware, adminMiddleware, async (req, res) => {
  const { movieId, reviewId } = req.params;
  if (useMemoryStore) {
    const movie = memoryMovies.find((m) => m._id === movieId);
    if (movie) movie.reviews = (movie.reviews || []).filter((r) => r._id !== reviewId);
  } else {
    await Movie.findByIdAndUpdate(movieId, { $pull: { reviews: { _id: reviewId } } });
  }
  res.json({ deleted: reviewId });
});

app.get('/api/admin/users', authMiddleware, adminMiddleware, async (req, res) => {
  const rawUsers = useMemoryStore
    ? Array.from(memoryUsers.values())
    : await User.find({}).select('-password').lean();
  const users = rawUsers.map((u) => ({
    _id: u._id,
    name: u.name,
    email: u.email,
    role: u.role,
    subscription: u.subscription,
    profileCount: Array.isArray(u.profiles) ? u.profiles.length : 0,
  }));
  res.json({ users });
});

app.patch('/api/admin/users/:id/role', authMiddleware, adminMiddleware, async (req, res) => {
  const { id } = req.params;
  const { role } = req.body;
  if (!['user', 'member', 'admin'].includes(role)) {
    return res.status(400).json({ message: 'Invalid role' });
  }
  if (req.userPayload.id === id && role !== 'admin') {
    return res.status(400).json({ message: 'Admins cannot demote themselves' });
  }

  if (useMemoryStore) {
    const target = Array.from(memoryUsers.values()).find((u) => u._id.toString() === id);
    if (!target) return res.status(404).json({ message: 'User not found' });
    target.role = role;
    return res.json({ user: sanitizeUser(target) });
  }

  const target = await User.findByIdAndUpdate(id, { role }, { new: true }).select('-password');
  if (!target) return res.status(404).json({ message: 'User not found' });
  return res.json({ user: sanitizeUser(target) });
});

app.get('/api/admin/payments', authMiddleware, adminMiddleware, async (req, res) => {
  const payments = useMemoryStore
    ? [...memoryPayments]
    : await Payment.find({}).sort({ createdAt: -1 }).lean();
  const users = useMemoryStore
    ? Array.from(memoryUsers.values())
    : await User.find({}).select('name email').lean();
  const userMap = new Map(users.map((u) => [u._id.toString(), { name: u.name, email: u.email }]));

  const enriched = payments.map((p) => ({
    ...p,
    user: userMap.get(String(p.userId)) || { name: 'Unknown', email: p.userEmail || '' },
  }));
  res.json({ payments: enriched });
});

// Error Handling Middlewares
app.use(notFound);
app.use(errorHandler);

export default app;
