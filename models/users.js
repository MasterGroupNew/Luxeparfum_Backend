const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');
const bcrypt = require('bcrypt');

/**
 * Modèle User - Définition de la table des utilisateurs
 * Gère les informations personnelles, les credentials et les adresses des utilisateurs
 */
const User = sequelize.define(
  'User',
  {
    // Informations personnelles
    nom: { 
      type: DataTypes.STRING, 
      allowNull: false,
      validate: {
        len: [2, 50] // Le nom doit avoir entre 2 et 50 caractères
      }
    },
    prenoms: { 
      type: DataTypes.STRING, 
      allowNull: false,
      validate: {
        len: [2, 50] // Le prénom doit avoir entre 2 et 50 caractères
      }
    },
    // Informations de contact
    contact: { 
      type: DataTypes.STRING, 
      allowNull: false,
      validate: {
        is: /^[0-9+]{8,15}$/ // Format: numéros et + uniquement, entre 8 et 15 caractères
      }
    },
    email: { 
      type: DataTypes.STRING, 
      allowNull: false, 
      validate: { 
        isEmail: true, // Doit être un email valide
        len: [5, 100]
      }
    },
    // Sécurité
    password: { 
      type: DataTypes.STRING, 
      allowNull: false,
      validate: {
        len: [8, 100] // Minimum 8 caractères (les anciens mots de passe plus courts restent valides pour se connecter)
      }
    },
    role: { 
      type: DataTypes.ENUM('user', 'admin'), // Seuls 'user' et 'admin' sont autorisés
      defaultValue: 'user' 
    },
    // Profile - Images Cloudinary
    photoUrl: { 
      type: DataTypes.STRING, 
      allowNull: true,
      comment: 'URL complète de la photo sur Cloudinary'
    },
    photoId: { // ✅ NOUVEAU CHAMP POUR CLOUDINARY
      type: DataTypes.STRING,
      allowNull: true,
      comment: 'Public ID Cloudinary pour la suppression de l\'image'
    },
    active: {
      type: DataTypes.BOOLEAN,
      defaultValue: true // Compte actif par défaut
    },
    // Informations d'adresse
    street: {
      type: DataTypes.STRING,
      allowNull: true, // L'adresse est optionnelle
      validate: {
        len: [0, 100]
      }
    },
    city: {
      type: DataTypes.STRING,
      allowNull: true,
      validate: {
        len: [0, 50]
      }
    },
    postalCode: {
      type: DataTypes.STRING,
      allowNull: true,
      validate: {
        len: [0, 10]
      }
    },
    country: {
      type: DataTypes.STRING,
      allowNull: true,
      defaultValue: 'Côte d\'Ivoire', // Pays par défaut
      validate: {
        len: [0, 50]
      }
    }
  },
  {
    tableName: 'users',
    timestamps: true, // Ajoute automatiquement createdAt et updatedAt
    indexes: [
      { unique: true, fields: ['email'] },    // Email unique
      { unique: true, fields: ['contact'] },  // Contact unique
    ],
    // Hooks pour le hachage automatique du mot de passe
    hooks: {
      beforeCreate: async (user) => {
        if (user.password) {
          user.password = await bcrypt.hash(user.password, 10);
        }
      },
      beforeUpdate: async (user) => {
        if (user.changed('password')) {
          user.password = await bcrypt.hash(user.password, 10);
        }
      }
    }
  }
);

/**
 * 🔒 Le hash du mot de passe n'est JAMAIS sérialisé (res.json(user), include, etc.)
 * Avant : login/register/addUser renvoyaient le hash bcrypt au navigateur.
 */
User.prototype.toJSON = function () {
  const values = { ...this.get() };
  delete values.password;
  return values;
};

/**
 * Méthode pour vérifier si le mot de passe fourni correspond
 * @param {string} password - Mot de passe à vérifier
 * @returns {Promise<boolean>} - True si le mot de passe correspond
 */
User.prototype.checkPassword = async function(password) {
  return await bcrypt.compare(password, this.password);
};

/**
 * Méthode pour obtenir les données utilisateur sans le mot de passe
 * @returns {Object} - Utilisateur sans mot de passe
 */
User.prototype.toSafeObject = function() {
  const { password, ...userWithoutPassword } = this.toJSON();
  return userWithoutPassword;
};

/**
 * Créer le premier administrateur (uniquement si ADMIN_EMAIL et ADMIN_PASSWORD sont définis).
 * ⚠️ Avant : un compte admin@example.com / admin123 était créé automatiquement
 * et son mot de passe affiché dans les logs → accès admin pour tout le monde.
 */
User.createAdminUser = async function () {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;

  if (!email || !password) {
    console.log('ℹ️ ADMIN_EMAIL / ADMIN_PASSWORD non définis : aucun admin créé automatiquement');
    return;
  }

  const existingUser = await this.findOne({ where: { email } });
  if (existingUser) {
    console.log('ℹ️ L\'administrateur existe déjà');
    return;
  }

  await this.create({
    nom: 'Admin',
    prenoms: 'Super',
    contact: process.env.ADMIN_CONTACT || '0100000000',
    email,
    password, // hashé par le hook beforeCreate
    role: 'admin',
    city: 'Abidjan',
    country: 'Côte d\'Ivoire'
  });
  console.log('✅ Administrateur créé :', email);
};

module.exports = User;  