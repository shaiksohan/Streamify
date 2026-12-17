import jwt from 'jsonwebtoken';

const generateToken = (user) => {
  const JWT_SECRET = process.env.JWT_SECRET || 'streamify_super_secret_key_2026';
  if (typeof user === 'string') {
    return jwt.sign({ id: user }, JWT_SECRET, { expiresIn: '7d' });
  }
  return jwt.sign(
    { id: user._id.toString(), email: user.email, role: user.role || 'member' },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
};

export default generateToken;
