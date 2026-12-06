require('dotenv').config();
const { Sequelize } = require('sequelize');

// Aiven (et la plupart des MySQL managés) exigent une connexion chiffrée (« SSL mode: REQUIRED »).
// Activé si DB_SSL=true ou si l'hôte est un hôte Aiven.
//  - DB_CA (optionnel) : contenu du « CA certificate » Aiven → vérification complète du certificat.
//    Sur Render, collez le certificat tel quel (multi-lignes) ou avec des \n littéraux.
//  - Sans DB_CA : connexion chiffrée mais certificat non vérifié (acceptable, moins strict).
const useSsl =
  String(process.env.DB_SSL).toLowerCase() === 'true' ||
  /\.aivencloud\.com$/i.test(process.env.DB_HOST || '');

const ssl = useSsl
  ? process.env.DB_CA
    ? { ca: process.env.DB_CA.replace(/\\n/g, '\n'), rejectUnauthorized: true }
    : { rejectUnauthorized: false }
  : undefined;

const sequelize = new Sequelize(
  process.env.DB_NAME,
  process.env.DB_USER,
  process.env.DB_PASSWORD,
  {
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    dialect: process.env.DB_DIALECT,
    logging: false,
    pool: {
      max: parseInt(process.env.DB_POOL_MAX) || 5,
      min: parseInt(process.env.DB_POOL_MIN) || 0,
      acquire: parseInt(process.env.DB_POOL_ACQUIRE) || 30000,
      idle: parseInt(process.env.DB_POOL_IDLE) || 10000
    },
    dialectOptions: {
      connectTimeout: 60000,
      ...(ssl ? { ssl } : {})
    }
  }
);

module.exports = sequelize;