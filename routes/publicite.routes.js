const express = require('express');
const router = express.Router();
const publiciteController = require('../controllers/publiciteController');
const auth = require('../middleware/auth.middleware');

// ⚠️ Noms de chemins volontairement neutres : les bloqueurs de publicité (uBlock, AdBlock, Brave…)
// bloquent les adresses contenant « publicite », « ads », « banner »… (ERR_BLOCKED_BY_CLIENT).

// Public : seulement le bandeau en cours (actif et dans sa période)
router.get('/current', publiciteController.getActivePublicites);

// Admin uniquement
router.get('/list', auth(['admin']), publiciteController.getPublicites);
router.post('/create', auth(['admin']), publiciteController.addPublicite);
router.put('/update/:id', auth(['admin']), publiciteController.updatePublicite);
router.delete('/remove/:id', auth(['admin']), publiciteController.deletePublicite);

module.exports = router;
