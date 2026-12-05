const express = require('express');
const router = express.Router();
const ordersController = require('../controllers/ordersController');
const auth = require('../middleware/auth.middleware');

// =====================
// UTILISATEUR CONNECTÉ
// =====================
router.post('/add_order', auth(), ordersController.createOrder);
router.get('/mine', auth(), ordersController.getMyOrders);
// Propriétaire ou admin (vérifié dans le contrôleur)
router.get('/user/:userId', auth(), ordersController.getOrdersByUser);
router.get('/get_order/:id', auth(), ordersController.getOrderById);

// =====================
// ADMIN UNIQUEMENT
// =====================
router.get('/get_orders', auth(['admin']), ordersController.getOrders);
router.get('/stats', auth(['admin']), ordersController.getOrderStats);
router.get('/search', auth(['admin']), ordersController.searchOrders);
router.delete('/delete_order/:id', auth(['admin']), ordersController.deleteOrder);
router.put('/update_order_status/:id', auth(['admin']), ordersController.updateOrderStatus);
router.put('/update_order_details/:id', auth(['admin']), ordersController.updateOrderDetails);
router.put('/update_order_address/:id', auth(['admin']), ordersController.updateOrderAddress);
router.put('/update_order_payment/:id', auth(['admin']), ordersController.updateOrderPaymentMethod);
router.put('/update_order_total/:id', auth(['admin']), ordersController.updateOrderTotal);

module.exports = router;
