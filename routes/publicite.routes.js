const express = require('express');
const router = express.Router();
const publiciteController = require('../controllers/publiciteController');
const auth = require('../middleware/auth.middleware');

// Public : seulement les pubs actives et dans leur période (bandeau du site)
router.get('/active', publiciteController.getActivePublicites);

// Admin uniquement
router.get('/get_publicites', auth(['admin']), publiciteController.getPublicites);
router.post('/add_publicite', auth(['admin']), publiciteController.addPublicite);
router.put('/update_publicite/:id', auth(['admin']), publiciteController.updatePublicite);
router.delete('/delete_publicite/:id', auth(['admin']), publiciteController.deletePublicite);

module.exports = router;
