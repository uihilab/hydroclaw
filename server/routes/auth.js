import express from 'express';
import bcrypt from 'bcrypt';
import { userDb, db } from '../database/db.js';
import { generateToken, authenticateToken } from '../middleware/auth.js';

const router = express.Router();

// Check auth status
router.get('/status', async (req, res) => {
  res.json({
    needsSetup: !userDb.hasUsers(),
    isAuthenticated: false
  });
});

// Single-user local installs: no login page. A request from this machine gets
// a session for the local user (created on first use with a random password
// nobody needs). Not available in hosted platform mode or from other hosts.
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
router.post('/local-session', async (req, res) => {
  // The Host header too: the Vite dev proxy forwards other machines' requests from loopback.
  const hostName = String(req.headers.host || '').replace(/:\d+$/, '').toLowerCase();
  if (process.env.VITE_IS_PLATFORM === 'true' || !LOOPBACK.has(req.socket.remoteAddress) || !['localhost', '127.0.0.1', '[::1]'].includes(hostName)) {
    return res.status(403).json({ error: 'Local sessions are only available on this machine' });
  }
  // Browsers always send Origin on a POST; originGuard has already checked it is HydroClaw's own
  // page. A request without one is a program on this machine, which gets no user session here.
  if (!req.headers.origin) {
    return res.status(403).json({ error: "Local sessions are for HydroClaw's own pages" });
  }
  try {
    let user = userDb.getFirstUser();
    if (!user) {
      const { randomBytes } = await import('crypto');
      const hash = await bcrypt.hash(randomBytes(24).toString('hex'), 10);
      user = userDb.createUser('local', hash, null);
    }
    res.json({ success: true, user: { id: user.id, username: user.username }, token: generateToken(user) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// User registration (setup)
router.post('/register', async (req, res) => {
  try {
    // Registration only sets up the first account. Afterwards, anyone who can reach the server
    // could otherwise create an account and receive a token.
    if (userDb.hasUsers()) {
      return res.status(403).json({ error: 'HydroClaw already has its account; registration is closed' });
    }
    const { username, password, notificationEmail } = req.body;

    // Validate input
    if (!username || !password || !notificationEmail) {
      return res.status(400).json({ error: 'Username, password, and email are required' });
    }

    if (username.length < 3 || password.length < 6) {
      return res.status(400).json({ error: 'Username must be at least 3 characters, password at least 6 characters' });
    }

    const email = String(notificationEmail).trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({ error: 'Invalid email format' });
    }

    // Check if user already exists
    const existingUser = userDb.getUserByUsername(username);
    if (existingUser) {
      return res.status(409).json({ error: 'Username already exists' });
    }

    // Hash password
    const saltRounds = 12;
    const passwordHash = await bcrypt.hash(password, saltRounds);

    // Create user
    const user = userDb.createUser(username, passwordHash, email);

    // Generate token
    const token = generateToken(user);

    // Update last login outside transaction (non-fatal)
    userDb.updateLastLogin(user.id);

    res.json({
      success: true,
      user: { id: user.id, username: user.username, notificationEmail: user.notification_email },
      token
    });

  } catch (error) {
    console.error('Registration error:', error);
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      res.status(409).json({ error: 'Username already exists' });
    } else {
      res.status(500).json({ error: 'Internal server error' });
    }
  }
});

// User login
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    // Validate input
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    // Get user from database
    const user = userDb.getUserByUsername(username);
    if (!user) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    // Verify password
    const isValidPassword = await bcrypt.compare(password, user.password_hash);
    if (!isValidPassword) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    // Generate token
    const token = generateToken(user);

    // Update last login
    userDb.updateLastLogin(user.id);

    res.json({
      success: true,
      user: { id: user.id, username: user.username },
      token
    });

  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get current user (protected route)
router.get('/user', authenticateToken, (req, res) => {
  res.json({
    user: {
      ...req.user,
      notificationEmail: req.user.notification_email || null,
    }
  });
});

// Logout (client-side token removal, but this endpoint can be used for logging)
router.post('/logout', authenticateToken, (req, res) => {
  // In a simple JWT system, logout is mainly client-side
  // This endpoint exists for consistency and potential future logging
  res.json({ success: true, message: 'Logged out successfully' });
});

export default router;
