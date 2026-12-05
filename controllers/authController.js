const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { User } = require('../models/index');
const { Op } = require('sequelize');
const { cloudinary } = require('../config/upload');

const SECRET = process.env.JWT_SECRET;
const ROLES = ['user', 'admin'];

// ---------- Helpers ----------
const clean = (v) => (typeof v === 'string' ? v.trim() : v);
const isNonEmptyString = (v) => typeof v === 'string' && v.trim().length > 0;
// bcrypt ignore tout ce qui dépasse 72 octets → on limite pour éviter la troncature silencieuse
const isValidPassword = (v) => typeof v === 'string' && v.length >= 6 && v.length <= 72;

// Ne garde que les champs réellement fournis (évite d'écraser des colonnes avec undefined)
const pickDefined = (obj) =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));

const destroyPhoto = async (photoId) => {
  if (!photoId) return;
  try {
    await cloudinary.uploader.destroy(photoId);
  } catch (error) {
    console.error('⚠️ Erreur suppression photo Cloudinary:', error.message);
  }
};

// =====================
// Inscription (publique) — le rôle est TOUJOURS "user"
// =====================
exports.register = async (req, res) => {
  try {
    // 🔒 `role` volontairement ignoré : avant, n'importe qui pouvait s'inscrire avec role: "admin"
    const { nom, prenoms, contact, email, password, street, city, postalCode, country } = req.body;

    if (![nom, prenoms, contact, email].every(isNonEmptyString) || !password) {
      return res.status(400).json({ error: 'Tous les champs obligatoires doivent être remplis.' });
    }
    if (!isValidPassword(password)) {
      return res.status(400).json({ error: 'Le mot de passe doit contenir entre 6 et 72 caractères.' });
    }

    const existingUser = await User.findOne({
      where: { [Op.or]: [{ email: clean(email) }, { contact: clean(contact) }] },
    });
    if (existingUser) {
      return res.status(409).json({ error: 'Un utilisateur avec cet email ou contact existe déjà.' });
    }

    const user = await User.create({
      nom: clean(nom),
      prenoms: clean(prenoms),
      contact: clean(contact),
      email: clean(email),
      password, // hashé par le hook beforeCreate
      role: 'user',
      photoUrl: req.file ? req.file.path : null,
      photoId: req.file ? req.file.filename : null,
      street,
      city,
      postalCode,
      country: country || 'Côte d\'Ivoire'
    });

    res.status(201).json({ message: 'Utilisateur créé', user }); // toJSON() retire le hash
  } catch (err) {
    console.error('Erreur register:', err.message);
    res.status(400).json({ error: err.message });
  }
};

// =====================
// Connexion
// =====================
exports.login = async (req, res) => {
  try {
    const { identifier, password } = req.body;

    if (!isNonEmptyString(identifier) || typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'Identifiant (email ou téléphone) et mot de passe requis.' });
    }

    const id = identifier.trim();
    const user = await User.findOne({
      where: { [Op.or]: [{ email: id }, { contact: id }] },
    });

    // 🔒 Même message pour "compte inconnu" et "mauvais mot de passe" (pas d'énumération de comptes)
    const invalid = () => res.status(401).json({ error: 'Identifiants incorrects' });

    if (!user) return invalid();
    const valid = await bcrypt.compare(password, user.password);
    if (!valid) return invalid();

    if (user.active === false) {
      return res.status(403).json({ error: 'Ce compte est désactivé.' });
    }

    const token = jwt.sign({ id: user.id, role: user.role }, SECRET, {
      expiresIn: '1d',
      algorithm: 'HS256'
    });

    res.json({ message: 'Connexion réussie', token, user }); // sans hash
  } catch (err) {
    console.error('Erreur login:', err.message);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

// =====================
// Ajouter un utilisateur / administrateur (admin uniquement)
// =====================
exports.addUser = async (req, res) => {
  try {
    const { nom, prenoms, contact, email, password, role } = req.body;

    if (![nom, prenoms, contact, email].every(isNonEmptyString) || !password) {
      return res.status(400).json({ error: 'Tous les champs sont obligatoires.' });
    }
    if (!isValidPassword(password)) {
      return res.status(400).json({ error: 'Le mot de passe doit contenir entre 6 et 72 caractères.' });
    }
    const finalRole = role || 'user';
    if (!ROLES.includes(finalRole)) {
      return res.status(400).json({ error: 'Rôle invalide.' });
    }

    const existingUser = await User.findOne({
      where: { [Op.or]: [{ email: clean(email) }, { contact: clean(contact) }] },
    });
    if (existingUser) {
      return res.status(409).json({ error: 'Un utilisateur avec cet email ou contact existe déjà.' });
    }

    const newUser = await User.create({
      nom: clean(nom),
      prenoms: clean(prenoms),
      contact: clean(contact),
      email: clean(email),
      password,
      role: finalRole,
      photoUrl: req.file ? req.file.path : null,
      photoId: req.file ? req.file.filename : null,
    });

    res.status(201).json({ message: 'Utilisateur ajouté', user: newUser });
  } catch (err) {
    console.error('Erreur addUser:', err.message);
    res.status(400).json({ error: err.message });
  }
};

// =====================
// Récupérer tous les utilisateurs (admin)
// =====================
exports.getAllUsers = async (req, res) => {
  try {
    const users = await User.findAll({ attributes: { exclude: ['password'] } });
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

// =====================
// Récupérer un utilisateur par ID (admin)
// =====================
exports.getUserById = async (req, res) => {
  try {
    const user = await User.findByPk(req.params.id, { attributes: { exclude: ['password'] } });
    if (!user) return res.status(404).json({ error: 'Utilisateur non trouvé' });
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

// =====================
// Mettre à jour un utilisateur (admin)
// =====================
exports.updateUser = async (req, res) => {
  try {
    const { id } = req.params;
    const { nom, prenoms, contact, email, password, role, street, city, postalCode, country } = req.body;

    const user = await User.findByPk(id);
    if (!user) return res.status(404).json({ error: 'Utilisateur non trouvé' });

    if (role !== undefined && !ROLES.includes(role)) {
      return res.status(400).json({ error: 'Rôle invalide.' });
    }
    // Un admin ne peut pas se retirer lui-même les droits admin (évite de se verrouiller dehors)
    if (role !== undefined && String(user.id) === String(req.user.id) && role !== user.role) {
      return res.status(400).json({ error: 'Vous ne pouvez pas modifier votre propre rôle.' });
    }
    if (password && !isValidPassword(password)) {
      return res.status(400).json({ error: 'Le mot de passe doit contenir entre 6 et 72 caractères.' });
    }

    const updatedData = pickDefined({
      nom: clean(nom),
      prenoms: clean(prenoms),
      contact: clean(contact),
      email: clean(email),
      role,
      street: street || undefined,
      city: city || undefined,
      postalCode: postalCode || undefined,
      country: country || undefined
    });

    if (req.file) {
      await destroyPhoto(user.photoId);
      updatedData.photoUrl = req.file.path;
      updatedData.photoId = req.file.filename;
    }
    if (password) updatedData.password = password; // hook beforeUpdate → hash

    await user.update(updatedData);
    res.json({ message: 'Utilisateur mis à jour', user });
  } catch (err) {
    console.error('Erreur updateUser:', err.message);
    res.status(400).json({ error: err.message });
  }
};

// =====================
// Supprimer un utilisateur (admin)
// =====================
exports.deleteUser = async (req, res) => {
  try {
    const user = await User.findByPk(req.params.id);
    if (!user) return res.status(404).json({ error: 'Utilisateur non trouvé' });

    if (String(user.id) === String(req.user.id)) {
      return res.status(400).json({ error: 'Vous ne pouvez pas supprimer votre propre compte.' });
    }

    await destroyPhoto(user.photoId);
    await user.destroy();
    res.json({ message: 'Utilisateur supprimé' });
  } catch (err) {
    console.error('Erreur deleteUser:', err.message);
    res.status(400).json({ error: err.message });
  }
};

// =====================
// Profil de l'utilisateur connecté
// =====================
exports.getProfile = async (req, res) => {
  try {
    const user = await User.findByPk(req.user.id, { attributes: { exclude: ['password'] } });
    if (!user) return res.status(404).json({ error: 'Utilisateur non trouvé' });
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

exports.updateProfile = async (req, res) => {
  try {
    const user = await User.findByPk(req.user.id);
    if (!user) return res.status(404).json({ error: 'Utilisateur non trouvé' });

    // 🔒 Ni `role` ni `password` ici : le mot de passe passe par /changePassword
    const { nom, prenoms, contact, email, street, city, postalCode, country } = req.body;

    const updatedData = pickDefined({
      nom: clean(nom),
      prenoms: clean(prenoms),
      contact: clean(contact),
      email: clean(email),
      street: street || undefined,
      city: city || undefined,
      postalCode: postalCode || undefined,
      country: country || undefined
    });

    if (req.file) {
      await destroyPhoto(user.photoId);
      updatedData.photoUrl = req.file.path;
      updatedData.photoId = req.file.filename;
    }

    await user.update(updatedData);
    res.json({ message: 'Profil mis à jour', user });
  } catch (err) {
    console.error('Erreur updateProfile:', err.message);
    res.status(400).json({ error: err.message });
  }
};

// =====================
// Changer son mot de passe (connecté + mot de passe actuel obligatoire)
// =====================
exports.changePassword = async (req, res) => {
  try {
    const user = await User.findByPk(req.user.id);
    if (!user) return res.status(404).json({ error: 'Utilisateur non trouvé' });

    const { currentPassword, newPassword } = req.body;
    if (typeof currentPassword !== 'string' || !currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Les deux champs sont obligatoires.' });
    }
    if (!isValidPassword(newPassword)) {
      return res.status(400).json({ error: 'Le nouveau mot de passe doit contenir entre 6 et 72 caractères.' });
    }

    const valid = await bcrypt.compare(currentPassword, user.password);
    if (!valid) return res.status(401).json({ error: 'Mot de passe actuel incorrect' });

    user.password = newPassword; // hook beforeUpdate → hash
    await user.save();

    res.json({ message: 'Mot de passe changé avec succès' });
  } catch (err) {
    console.error('Erreur changePassword:', err.message);
    res.status(400).json({ error: err.message });
  }
};

// =====================
// Utilisateurs par rôle (admin)
// =====================
exports.getUsersByRole = async (req, res) => {
  try {
    if (!ROLES.includes(req.params.role)) {
      return res.status(400).json({ error: 'Rôle invalide.' });
    }
    const users = await User.findAll({
      where: { role: req.params.role },
      attributes: { exclude: ['password'] }
    });
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

// =====================
// Réinitialiser le mot de passe d'un utilisateur (ADMIN uniquement)
// =====================
// ⚠️ Avant, cette route était publique : n'importe qui pouvait changer le mot de passe
// de n'importe quel compte (admin compris) en connaissant juste son email/téléphone.
// Un vrai "mot de passe oublié" public nécessite l'envoi d'un code par email/SMS.
exports.resetPassword = async (req, res) => {
  try {
    const { identifier, newPassword } = req.body;

    if (!isNonEmptyString(identifier) || !newPassword) {
      return res.status(400).json({ error: 'Identifiant et nouveau mot de passe sont requis.' });
    }
    if (!isValidPassword(newPassword)) {
      return res.status(400).json({ error: 'Le mot de passe doit contenir entre 6 et 72 caractères.' });
    }

    const id = identifier.trim();
    const user = await User.findOne({ where: { [Op.or]: [{ email: id }, { contact: id }] } });
    if (!user) return res.status(404).json({ error: 'Utilisateur non trouvé' });

    user.password = newPassword;
    await user.save();

    res.json({ message: 'Mot de passe réinitialisé avec succès' });
  } catch (err) {
    console.error('Erreur resetPassword:', err.message);
    res.status(400).json({ error: err.message });
  }
};
