const jwt = require('jsonwebtoken');
const db = require('../config/database');
const { generateSeoMeta } = require('./seo');

const JWT_SECRET = process.env.JWT_SECRET || 'payasti-super-secret-jwt-key-2026';

function generateToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role, display_name: user.display_name },
    JWT_SECRET,
    { expiresIn: '30d' }
  );
}

// Middleware to extract user from session or JWT cookie
async function checkUser(req, res, next) {
  res.locals.user = null;
  res.locals.isImpersonating = false;
  const token = req.cookies.token || (req.session && req.session.token);

  const hasImpersonationSession = !!(
    (req.session && req.session.impersonatorAdminId) ||
    (req.cookies && req.cookies.admin_impersonator)
  );

  if (hasImpersonationSession) {
    res.locals.isImpersonating = true;
  }

  if (!token) {
    return next();
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await db.prepare('SELECT id, wp_id, username, email, phone, display_name, nicename, role, avatar, bio, published_books, edited_littlemags, status, email_verified, is_approved, registered_at FROM users WHERE id = ?').get(decoded.id);
    if (user && user.status !== 'suspended' && (user.role === 'admin' || (user.email_verified && user.is_approved) || hasImpersonationSession)) {
      req.user = user;
      res.locals.user = user;
    } else if (user && (user.status === 'suspended' || !user.is_approved || !user.email_verified)) {
      res.clearCookie('token');
      if (req.session) req.session.token = null;
    }
  } catch (err) {
    res.clearCookie('token');
  }
  next();
}

// Middleware to protect routes that require login
function requireAuth(req, res, next) {
  if (!req.user) {
    return res.redirect(`/login?redirect=${encodeURIComponent(req.originalUrl)}`);
  }
  next();
}

// Middleware to require specific roles
function requireRole(roles = []) {
  return (req, res, next) => {
    if (!req.user) {
      return res.redirect(`/login?redirect=${encodeURIComponent(req.originalUrl)}`);
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).render('error', {
        title: 'অ্যাক্সেস নেই (৪০৩)',
        message: 'এই পেজটি দেখার অনুমতি আপনার নেই। শুধুমাত্র এডমিন ও সম্পাদকদের জন্য নির্ধারিত।',
        seo: generateSeoMeta({ title: 'অ্যাক্সেস ডিনায়েড' }),
        navMenu: res.locals.navMenu,
        editorialBoard: res.locals.editorialBoard,
        contact: res.locals.contact
      });
    }
    next();
  };
}

module.exports = {
  generateToken,
  checkUser,
  requireAuth,
  requireRole,
  JWT_SECRET
};
