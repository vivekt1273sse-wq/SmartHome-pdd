import { isSupabaseConfigured, supabaseAdmin } from '../config/clients.js';
import { DEMO_USER_ID, findLocalUserById } from '../services/dataStore.js';
import { verifySessionToken } from '../services/tokenService.js';

export async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const queryToken = req.query.token ? String(req.query.token) : '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : queryToken;

    if (!token) {
      return res.status(401).json({ error: 'Authentication token required' });
    }

    if (token.startsWith('sh_tok_')) {
      const payload = verifySessionToken(token);
      if (!payload) {
        return res.status(401).json({ error: 'Invalid or expired authentication token' });
      }
      req.user = {
        id: payload.id,
        email: payload.email,
        full_name: payload.full_name,
        mode: payload.mode || 'resend-token',
      };
      return next();
    }

    if (token.startsWith('demo-token-')) {
      const userId = token.slice('demo-token-'.length) || DEMO_USER_ID;
      const localUser = findLocalUserById(userId);
      if (!localUser && userId !== DEMO_USER_ID) {
        return res.status(401).json({ error: 'Invalid demo session' });
      }
      req.user = {
        id: userId,
        email: localUser?.email || 'demo@smarthome.app',
        full_name: localUser?.full_name || 'Alex Rivera',
        mode: 'demo',
      };
      return next();
    }

    if (isSupabaseConfigured && supabaseAdmin) {
      const { data, error } = await supabaseAdmin.auth.getUser(token);
      if (error || !data?.user) {
        return res.status(401).json({ error: 'Invalid or expired Supabase session' });
      }
      req.user = {
        id: data.user.id,
        email: data.user.email,
        full_name: data.user.user_metadata?.full_name || 'Home Owner',
        mode: 'supabase',
      };
      return next();
    }

    return res.status(401).json({ error: 'Unsupported authentication token' });
  } catch (err) {
    return res.status(401).json({ error: err.message || 'Unauthorized' });
  }
}
