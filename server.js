require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bodyParser = require('body-parser');
const initializeModels = require('./models/index').initializeModels;

const authRoutes = require('./routes/auth.routes');
const productRoutes = require('./routes/product.routes');
const ordersRoutes = require('./routes/orders.route');
const panierRoutes = require('./routes/cart.routes');
const categoryRoutes = require('./routes/category.route');
const publiciteRoutes = require('./routes/publicite.routes');

const app = express();

// Render / Netlify placent l'app derrière un proxy : nécessaire pour que le rate-limit voie la vraie IP
app.set('trust proxy', 1);

// En-têtes de sécurité HTTP
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

// 🔒 CORS : autoriser uniquement votre site. Exemple dans .env / Render :
//    CORS_ORIGIN=https://votre-site.netlify.app,http://localhost:5173
const allowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);
if (allowedOrigins.length === 0) {
  console.warn('⚠️ CORS_ORIGIN non défini : toutes les origines sont autorisées (à restreindre en production)');
}
app.use(cors({
  origin: allowedOrigins.length ? allowedOrigins : '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

// Les images passent par multipart/Cloudinary : plus besoin de gros corps JSON (10mb → 1mb)
app.use(bodyParser.json({ limit: '1mb' }));
app.use(bodyParser.urlencoded({ extended: true, limit: '1mb' }));

// 🔒 Anti brute-force / spam
const limiterMessage = (msg) => ({ error: msg });
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false,
  message: limiterMessage('Trop de tentatives de connexion. Réessayez dans 15 minutes.')
});
const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false,
  message: limiterMessage('Trop d\'inscriptions depuis cette adresse. Réessayez plus tard.')
});
const apiLimiter = rateLimit({
  windowMs: 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false,
  message: limiterMessage('Trop de requêtes. Ralentissez un peu.')
});
const forgotLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false,
  message: limiterMessage('Trop de demandes de code. Réessayez dans une heure.')
});
const resetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false,
  message: limiterMessage('Trop de tentatives. Réessayez dans 15 minutes.')
});
app.use('/api/auth/forgot-password', forgotLimiter);
app.use('/api/auth/reset-password-with-code', resetLimiter);
app.use('/api/auth/login', loginLimiter);
app.use('/api/auth/register', registerLimiter);
app.use('/api', apiLimiter);

// Middleware de log (avant tout)
app.use((req, res, next) => {
  console.log(`${req.method} ${req.url}`);
  next();
});

// Middleware pour répondre aux requêtes OPTIONS (préflight CORS)
app.use((req, res, next) => {
  if (req.method === 'OPTIONS') {
    console.log('OPTIONS préflight reçue pour', req.url);
    return res.sendStatus(204);
  }
  next();
});

// Route de test à la racine
app.get('/', (req, res) => {
  res.json({ 
    message: '🌸 API Luxe Parfum - Bienvenue', 
    version: '1.0.0',
    status: 'active',
    endpoints: {
      auth: '/api/auth',
      products: '/api/products',
      orders: '/api/orders',
      cart: '/api/cart',
      categories: '/api/categories'
    }
  });
});

// Routes API
app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/orders', ordersRoutes);
app.use('/api/cart', panierRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/bandeaux', publiciteRoutes); // pas « publicites » : bloqué par les bloqueurs de pub

// Route 404 - DOIT ÊTRE APRÈS toutes les routes définies
app.use((req, res, next) => {
  res.status(404).json({ 
    error: 'Route non trouvée',
    path: req.originalUrl,
    method: req.method
  });
});

// Middleware de gestion des erreurs (DOIT ÊTRE LE DERNIER)
app.use((err, req, res, next) => {
  console.error('❌ Erreur attrapée par le middleware global :', err);
  
  // Gestion des erreurs Multer (upload)
  if (err.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ 
        error: 'Fichier trop volumineux. Taille maximale: 5MB' 
      });
    }
    return res.status(400).json({ 
      error: `Erreur d'upload: ${err.message}` 
    });
  }
  
  // Erreur générique : en production on ne renvoie jamais le détail interne
  const status = err.status || 500;
  const isProd = process.env.NODE_ENV === 'production';
  res.status(status).json({
    message: status >= 500 && isProd ? 'Erreur interne du serveur' : (err.message || 'Erreur interne du serveur'),
    error: process.env.NODE_ENV === 'development' ? err.stack : {}
  });
});

// Démarrage du serveur et synchronisation des modèles
const PORT = process.env.PORT || 2025;

console.log('🔄 Initialisation des modèles Sequelize...');

initializeModels()
  .then(() => {
    app.listen(PORT, () => {
      console.log('='.repeat(50));
      console.log('✅ Serveur démarré avec succès !');
      console.log(`🚀 Port: ${PORT}`);
      console.log(`🌍 URL: http://localhost:${PORT}`);
      console.log(`📦 Environnement: ${process.env.NODE_ENV || 'development'}`);
      console.log(`☁️  Cloudinary: ${process.env.CLOUD_NAME ? '✅ Configuré' : '❌ Non configuré'}`);
      console.log('='.repeat(50));
    });
  })
  .catch(err => {
    console.error('❌ Erreur lors de l\'initialisation des modèles :', err);
    process.exit(1);
  });

// Gestion de l'arrêt gracieux du serveur
process.on('SIGTERM', () => {
  console.log('⚠️ SIGTERM reçu. Arrêt du serveur...');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('⚠️ SIGINT reçu. Arrêt du serveur...');
  process.exit(0);
});

// Gestion des erreurs non capturées
process.on('uncaughtException', (err) => {
  console.error('❌ Erreur non capturée:', err);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('❌ Promise rejetée non gérée:', reason);
  process.exit(1);
});

module.exports = app;