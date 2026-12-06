const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const auth = require('../middleware/auth.middleware');
const { upload } = require('../config/upload');

// =====================
// ROUTES PUBLIQUES
// =====================
router.post('/register', upload.single('photo'), authController.register);
router.post('/login', authController.login);
// Mot de passe oublié : 1) demande du code par email  2) code + nouveau mot de passe
router.post('/forgot-password', authController.forgotPassword);
router.post('/reset-password-with-code', authController.resetPasswordWithCode);

// =====================
// UTILISATEUR CONNECTÉ
// =====================
router.get('/profile', auth(), authController.getProfile);
router.put('/updateProfile', auth(), upload.single('photo'), authController.updateProfile);
// Le mot de passe actuel est exigé ; l'utilisateur est identifié par son token (plus de :id)
router.put('/changePassword', auth(), authController.changePassword);
router.put('/changePassword/:id', auth(), authController.changePassword); // compat. ancien front (id ignoré)

// =====================
// ADMIN UNIQUEMENT
// =====================
router.post('/add_user', auth(['admin']), upload.single('photo'), authController.addUser);
router.get('/getAllUsers', auth(['admin']), authController.getAllUsers);
router.get('/getUserById/:id', auth(['admin']), authController.getUserById);
router.get('/getUsersByRole/:role', auth(['admin']), authController.getUsersByRole);
router.put('/updateUser/:id', auth(['admin']), upload.single('photo'), authController.updateUser);
router.delete('/deleteUser/:id', auth(['admin']), authController.deleteUser);
router.post('/resetPassword', auth(['admin']), authController.resetPassword);

module.exports = router;
