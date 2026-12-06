const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

/**
 * Codes de réinitialisation de mot de passe.
 * - Le code (6 chiffres) n'est jamais stocké en clair : uniquement son hash bcrypt.
 * - Un seul code actif par utilisateur, valable 10 minutes, 5 essais maximum.
 * (Nouvelle table : créée automatiquement par sequelize.sync, aucune migration à faire.)
 */
const PasswordReset = sequelize.define('PasswordReset', {
  userId: { type: DataTypes.INTEGER, allowNull: false },
  codeHash: { type: DataTypes.STRING, allowNull: false },
  expiresAt: { type: DataTypes.DATE, allowNull: false },
  attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }
}, {
  tableName: 'password_resets',
  timestamps: true,
  indexes: [{ fields: ['userId'] }]
});

module.exports = PasswordReset;
