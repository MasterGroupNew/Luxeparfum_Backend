const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

/**
 * Publicités affichées dans le bandeau défilant en haut du site.
 * (Nouvelle table `publicites` : créée automatiquement par sequelize.sync.)
 */
const Publicite = sequelize.define('Publicite', {
  texte: { type: DataTypes.STRING(500), allowNull: false },
  lien: { type: DataTypes.STRING(500), allowNull: true },
  couleurFond: { type: DataTypes.STRING(9), allowNull: false, defaultValue: '#7c3aed' },
  couleurTexte: { type: DataTypes.STRING(9), allowNull: false, defaultValue: '#ffffff' },
  dateDebut: { type: DataTypes.DATEONLY, allowNull: true },
  dateFin: { type: DataTypes.DATEONLY, allowNull: true },
  actif: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }
}, {
  tableName: 'publicites',
  timestamps: true
});

module.exports = Publicite;
