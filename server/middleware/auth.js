import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import jwt from 'jsonwebtoken';
import { userDb } from '../database/db.js';
import { IS_PLATFORM } from '../constants/config.js';

// The key that signs session tokens. A fixed default in the source would let
// anyone who reads it sign tokens for any HydroClaw reachable on their network,
// so each install generates its own and keeps it in ~/.hydroclaw/jwt-secret.
// A browser holding a token signed with another key takes a new local session.
function installSecret() {
  const file = path.join(os.homedir(), '.hydroclaw', 'jwt-secret');
  try {
    const saved = fs.readFileSync(file, 'utf8').trim();
    if (saved.length >= 32) return saved;
  } catch { /* first start */ }
  const secret = crypto.randomBytes(32).toString('hex');
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, secret, { mode: 0o600 });
  } catch (error) {
    console.warn('[auth] Could not save the session key; sessions end when the server restarts:', error.message);
  }
  return secret;
}

const JWT_SECRET = process.env.JWT_SECRET || installSecret();

// Optional API key middleware
const validateApiKey = (req, res, next) => {
  // Skip API key validation if not configured
  if (!process.env.API_KEY) {
    return next();
  }
  
  const apiKey = req.headers['x-api-key'];
  if (apiKey !== process.env.API_KEY) {
    return res.status(401).json({ error: 'Invalid API key' });
  }
  next();
};

// JWT authentication middleware
const authenticateToken = async (req, res, next) => {
  try {
    if (IS_PLATFORM) {
      const user = userDb.getFirstUser();
      if (!user) {
        return res.status(401).json({ error: 'No authenticated user found' });
      }
      req.user = user;
      return next();
    }

    const authHeader = req.headers.authorization;
    // EventSource cannot set custom headers, so SSE endpoints (hydro-swarm's
    // progress stream, Hydro Monitor's poller stream) authenticate via a
    // ?token= query param instead. Header takes precedence when both are present.
    const token = authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7)
      : (typeof req.query.token === 'string' ? req.query.token : null);

    if (!token) {
      return res.status(401).json({ error: 'Access token required' });
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    // Tokens from before sessions expired carry no exp; they are no longer accepted.
    if (!decoded.exp) return res.status(401).json({ error: 'Session expired' });
    const user = userDb.getUserById(decoded.userId);
    if (!user) {
      return res.status(401).json({ error: 'User not found or inactive' });
    }

    req.user = user;
    // 'agent' for the token the HydroClaw MCP server uses (an agent's calls); 'user' otherwise.
    req.tokenScope = decoded.scope === 'agent' ? 'agent' : 'user';
    return next();
  } catch (error) {
    console.error('Auth middleware error:', error);
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
};

// Session tokens expire: 12 hours for the browser (it takes a new local session on 401),
// 7 days for the agent token, which the server re-mints every day (server/index.js).
const generateToken = (user, { scope = 'user', expiresIn = scope === 'agent' ? '7d' : '12h' } = {}) => {
  return jwt.sign(
    {
      userId: user.id,
      username: user.username,
      scope,
    },
    JWT_SECRET,
    { expiresIn }
  );
};

// The agent's token may not open the compute panel's routes (commands, Sync, Slurm jobs) or
// any WebSocket (terminals): what agents may do on a compute node goes through run_plan only.
const refuseAgentToken = (req, res, next) => {
  if (req.tokenScope === 'agent') return res.status(403).json({ error: 'Not available to agents' });
  return next();
};

// WebSocket authentication function
const authenticateWebSocket = (token) => {
  try {
    if (IS_PLATFORM) {
      const user = userDb.getFirstUser();
      return user ? { userId: user.id, username: user.username } : null;
    }

    if (!token) {
      return null;
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    if (!decoded.exp || decoded.scope === 'agent') return null;
    const user = userDb.getUserById(decoded.userId);
    if (!user) {
      return null;
    }

    return { userId: user.id, username: user.username };
  } catch (error) {
    console.error('WebSocket auth error:', error);
    return null;
  }
};

export {
  validateApiKey,
  authenticateToken,
  generateToken,
  refuseAgentToken,
  authenticateWebSocket,
  JWT_SECRET
};
