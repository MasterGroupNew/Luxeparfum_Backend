const jwt = require('jsonwebtoken');
const User = require('../models/users');

// ⚠️ Plus aucun secret par défaut : sans JWT_SECRET, le serveur refuse de démarrer
// (avant, le fallback 'secretkey' permettait à n'importe qui de forger un token admin).
const SECRET = process.env.JWT_SECRET;
if (!SECRET) {
  throw new Error('JWT_SECRET manquant dans les variables d\'environnement');
}

/**
 * Protège une route.
 *  - auth()          → tout utilisateur connecté
 *  - auth(['admin']) → administrateurs uniquement
 *
 * Le rôle est relu en base à chaque requête : un compte supprimé, désactivé
 * ou rétrogradé perd immédiatement ses droits (sans attendre l'expiration du token).
 */
module.exports = (roles = []) => {
  return async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Token manquant ou invalide' });
    }

    let decoded;
    try {
      decoded = jwt.verify(authHeader.split(' ')[1], SECRET, { algorithms: ['HS256'] });
    } catch (err) {
      return res.status(401).json({ error: 'Token invalide ou expiré' });
    }

    try {
      const user = await User.findByPk(decoded.id, { attributes: ['id', 'role', 'active'] });
      if (!user || user.active === false) {
        return res.status(401).json({ error: 'Compte introuvable ou désactivé' });
      }

      req.user = { id: user.id, role: user.role };

      if (roles.length && !roles.includes(user.role)) {
        return res.status(403).json({ error: 'Accès refusé' });
      }

      next();
    } catch (err) {
      console.error('Erreur middleware auth:', err.message);
      return res.status(500).json({ error: 'Erreur interne du serveur' });
    }
  };
};
