const { Order, Produit, OrderProducts, User } = require('../models');
const sequelize = require('../config/db');
const { Op } = require('sequelize');

const STATUTS = ['en attente', 'en préparation', 'expédiée', 'livrée', 'annulée'];
const MAX_QTY_PAR_ARTICLE = 100;

// ---------- Helpers ----------
const isAdmin = (req) => req.user?.role === 'admin';
const isOwnerOrAdmin = (req, ownerId) => isAdmin(req) || String(req.user?.id) === String(ownerId);
const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

const safeParse = (txt) => {
  try { return txt ? JSON.parse(txt) : {}; } catch { return {}; }
};

// ---------- Gestion du stock ----------
class StockError extends Error {
  constructor(message, status = 409) { super(message); this.status = status; }
}

/**
 * Verrouille les produits (SELECT ... FOR UPDATE), vérifie le stock puis le décrémente.
 * À appeler DANS une transaction : deux clients qui commandent le dernier flacon en même temps
 * ne peuvent pas tous les deux l'obtenir.
 * @param {Map<number, number>} quantites  produitId → quantité demandée
 */
const reserverStock = async (quantites, t) => {
  const ids = [...quantites.keys()].sort((a, b) => a - b); // ordre fixe → pas d'interblocage
  const produits = await Produit.findAll({
    where: { id: { [Op.in]: ids } },
    order: [['id', 'ASC']],
    transaction: t,
    lock: t.LOCK.UPDATE
  });
  if (produits.length !== ids.length) {
    throw new StockError('Un ou plusieurs produits sont introuvables', 404);
  }
  for (const p of produits) {
    const demande = quantites.get(p.id);
    if (p.quantite < demande) {
      throw new StockError(
        p.quantite > 0
          ? `Stock insuffisant pour « ${p.nom} » : ${p.quantite} disponible(s), ${demande} demandé(s).`
          : `« ${p.nom} » est en rupture de stock.`
      );
    }
  }
  for (const p of produits) {
    await p.decrement('quantite', { by: quantites.get(p.id), transaction: t });
  }
  return produits;
};

/** Remet en stock les articles d'une commande (annulation, suppression, modification). */
const remettreEnStock = async (orderId, t) => {
  const lignes = await OrderProducts.findAll({ where: { orderId }, transaction: t });
  for (const ligne of lignes) {
    await Produit.increment('quantite', { by: ligne.quantite, where: { id: ligne.produitId }, transaction: t });
  }
  return lignes;
};

const includeProduits = {
  model: Produit,
  as: 'produits',
  through: { attributes: ['quantite'] },
  attributes: ['id', 'nom', 'prix', 'imagePath']
};
const includeUser = { model: User, as: 'user', attributes: ['id', 'nom', 'email'] };

const formatOrder = (order, withUser = false) => {
  const formatted = {
    id: order.id,
    userId: order.userId,
    total: order.total,
    status: order.statut,
    shippingAddress: order.shippingAddress,
    customerInfo: safeParse(order.customerInfo),
    paymentMethod: order.paymentMethod,
    createdAt: order.createdAt,
    items: (order.produits || []).map((produit) => ({
      id: produit.id,
      name: produit.nom,
      price: produit.prix,
      image: produit.imagePath,
      quantity: produit.OrderProducts.quantite
    }))
  };
  if (withUser) formatted.user = order.user;
  return formatted;
};

// Valide le corps de la requête AVANT d'ouvrir la moindre transaction
const parseOrderInput = (body) => {
  const { items, shippingInfo } = body || {};

  if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
    return { error: 'Aucun article dans la commande' };
  }
  if (!shippingInfo || typeof shippingInfo !== 'object') {
    return { error: 'Informations de livraison manquantes' };
  }

  // 🔒 id et quantité entiers positifs (avant : une quantité négative donnait un total négatif).
  //    Les doublons sont fusionnés.
  const quantites = new Map();
  for (const item of items) {
    const id = Number.parseInt(item?.id, 10);
    const qty = Number(item?.quantity);
    if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(qty) || qty < 1 || qty > MAX_QTY_PAR_ARTICLE) {
      return { error: 'Article ou quantité invalide' };
    }
    quantites.set(id, (quantites.get(id) || 0) + qty);
  }
  return { quantites, shippingInfo };
};

// ➤ Créer une commande (utilisateur connecté)
exports.createOrder = async (req, res) => {
  const input = parseOrderInput(req.body);
  if (input.error) return res.status(400).json({ error: input.error });

  const { quantites, shippingInfo } = input;
  const userId = req.user.id;
  const t = await sequelize.transaction();

  try {
    const ids = [...quantites.keys()];
    // 📦 Vérifie le stock et le décrémente (lève StockError si insuffisant)
    const produits = await reserverStock(quantites, t);

    // 🔒 Le total est TOUJOURS calculé avec les prix de la base (jamais ceux envoyés par le client)
    const total = produits.reduce((sum, p) => sum + p.prix * quantites.get(p.id), 0);

    const { ville, commune, pointRepere } = shippingInfo.adresseLivraison || {};
    const shippingAddress =
      `${str(commune)}, ${str(ville)}${pointRepere ? ', ' + str(pointRepere) : ''}`.trim();

    const customerInfo = JSON.stringify({
      nom: str(shippingInfo.nom, 100),
      prenom: str(shippingInfo.prenom, 100),
      telephone: str(shippingInfo.telephone, 30),
      email: str(shippingInfo.email, 100)
    });

    const order = await Order.create(
      {
        userId,
        total,
        statut: 'en attente',
        shippingAddress,
        customerInfo,
        paymentMethod: str(shippingInfo.modePaiement, 50)
      },
      { transaction: t }
    );

    await OrderProducts.bulkCreate(
      ids.map((id) => ({ orderId: order.id, produitId: id, quantite: quantites.get(id) })),
      { transaction: t }
    );

    await t.commit();

    return res.status(201).json({
      message: 'Commande créée avec succès',
      orderId: order.id,
      order: {
        id: order.id,
        total: order.total,
        statut: order.statut,
        shippingAddress: order.shippingAddress,
        paymentMethod: order.paymentMethod,
        createdAt: order.createdAt
      }
    });
  } catch (err) {
    await t.rollback().catch(() => {});
    if (err instanceof StockError) return res.status(err.status).json({ error: err.message });
    console.error('Erreur createOrder:', err.name, err.message); // pas de données client dans les logs
    return res.status(500).json({ error: 'Erreur lors de la création de la commande' });
  }
};

// ➤ Toutes les commandes (ADMIN)
exports.getOrders = async (req, res) => {
  try {
    const orders = await Order.findAll({
      include: [includeUser, includeProduits],
      order: [['createdAt', 'DESC']]
    });
    res.json(orders.map((o) => formatOrder(o, true)));
  } catch (err) {
    console.error('Erreur récupération commandes:', err.message);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

// ➤ Mes commandes (utilisateur connecté)
exports.getMyOrders = async (req, res) => {
  try {
    const orders = await Order.findAll({
      where: { userId: req.user.id },
      include: [includeProduits],
      order: [['createdAt', 'DESC']]
    });
    res.json(orders.map((o) => formatOrder(o)));
  } catch (err) {
    console.error('Erreur récupération commandes:', err.message);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

// ➤ Commandes d'un utilisateur (lui-même ou admin)
exports.getOrdersByUser = async (req, res) => {
  try {
    const { userId } = req.params;
    // 🔒 Avant : n'importe quel utilisateur connecté pouvait lire les commandes (nom, téléphone,
    //    adresse) de n'importe quel autre en changeant l'id dans l'URL.
    if (!isOwnerOrAdmin(req, userId)) {
      return res.status(403).json({ error: 'Accès refusé' });
    }

    const orders = await Order.findAll({
      where: { userId },
      include: [includeProduits],
      order: [['createdAt', 'DESC']]
    });
    res.json(orders.map((o) => formatOrder(o)));
  } catch (err) {
    console.error('Erreur récupération commandes:', err.message);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

// ➤ Une commande (propriétaire ou admin)
exports.getOrderById = async (req, res) => {
  try {
    const order = await Order.findByPk(req.params.id, { include: [includeUser, includeProduits] });
    if (!order) return res.status(404).json({ error: 'Commande non trouvée' });

    if (!isOwnerOrAdmin(req, order.userId)) {
      return res.status(403).json({ error: 'Accès refusé' });
    }

    res.json(formatOrder(order, true));
  } catch (err) {
    console.error('Erreur récupération commande:', err.message);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

// ➤ Supprimer une commande (ADMIN) — remet les articles en stock (sauf si déjà annulée)
exports.deleteOrder = async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const { id } = req.params;
    const order = await Order.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!order) {
      await t.rollback();
      return res.status(404).json({ error: 'Commande non trouvée' });
    }

    if (order.statut !== 'annulée') await remettreEnStock(order.id, t);
    await OrderProducts.destroy({ where: { orderId: id }, transaction: t });
    await order.destroy({ transaction: t });

    await t.commit();
    res.json({ message: 'Commande supprimée avec succès' });
  } catch (err) {
    await t.rollback().catch(() => {});
    console.error('Erreur deleteOrder:', err.message);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

// ➤ Changer le statut (ADMIN) — valeurs autorisées uniquement.
//    Annuler remet les articles en stock ; réactiver une commande annulée les réserve de nouveau.
exports.updateOrderStatus = async (req, res) => {
  const { status } = req.body;
  if (!STATUTS.includes(status)) {
    return res.status(400).json({ error: `Statut invalide. Valeurs : ${STATUTS.join(', ')}` });
  }

  const t = await sequelize.transaction();
  try {
    const order = await Order.findByPk(req.params.id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!order) {
      await t.rollback();
      return res.status(404).json({ error: 'Commande non trouvée' });
    }

    const avant = order.statut;
    if (status === 'annulée' && avant !== 'annulée') {
      await remettreEnStock(order.id, t);
    } else if (avant === 'annulée' && status !== 'annulée') {
      const lignes = await OrderProducts.findAll({ where: { orderId: order.id }, transaction: t });
      await reserverStock(new Map(lignes.map((l) => [l.produitId, l.quantite])), t);
    }

    order.statut = status;
    await order.save({ transaction: t });

    await t.commit();
    res.json({ message: 'Statut de la commande mis à jour', order });
  } catch (err) {
    await t.rollback().catch(() => {});
    if (err instanceof StockError) return res.status(err.status).json({ error: err.message });
    console.error('Erreur updateOrderStatus:', err.message);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

// ➤ Modifier les produits d'une commande (ADMIN)
exports.updateOrderDetails = async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const { id } = req.params;
    const { produits } = req.body;

    const order = await Order.findByPk(id, { transaction: t });
    if (!order) {
      await t.rollback();
      return res.status(404).json({ error: 'Commande non trouvée' });
    }
    if (!Array.isArray(produits) || produits.length === 0) {
      await t.rollback();
      return res.status(400).json({ error: 'Liste de produits invalide' });
    }

    const lignes = new Map();
    for (const item of produits) {
      const produitId = Number.parseInt(item?.produitId, 10);
      const quantite = Number(item?.quantite);
      if (!Number.isInteger(produitId) || !Number.isInteger(quantite) || quantite < 1 || quantite > MAX_QTY_PAR_ARTICLE) {
        await t.rollback();
        return res.status(400).json({ error: 'Produit ou quantité invalide' });
      }
      lignes.set(produitId, (lignes.get(produitId) || 0) + quantite);
    }

    // 📦 Une commande active détient du stock : on rend l'ancien contenu puis on réserve le nouveau.
    //    Une commande annulée ne détient rien : on vérifie seulement que les produits existent.
    let existants;
    if (order.statut === 'annulée') {
      existants = await Produit.findAll({ where: { id: { [Op.in]: [...lignes.keys()] } }, transaction: t });
      if (existants.length !== lignes.size) throw new StockError('Un ou plusieurs produits sont introuvables', 404);
    } else {
      await remettreEnStock(order.id, t);
      existants = await reserverStock(lignes, t);
    }

    await OrderProducts.destroy({ where: { orderId: id }, transaction: t });
    await OrderProducts.bulkCreate(
      existants.map((p) => ({ orderId: order.id, produitId: p.id, quantite: lignes.get(p.id) })),
      { transaction: t }
    );

    order.total = existants.reduce((sum, p) => sum + p.prix * lignes.get(p.id), 0);
    await order.save({ transaction: t });

    await t.commit();
    res.json({ message: 'Détails de la commande mis à jour', order });
  } catch (err) {
    await t.rollback().catch(() => {});
    if (err instanceof StockError) return res.status(err.status).json({ error: err.message });
    console.error('Erreur updateOrderDetails:', err.message);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

exports.updateOrderAddress = async (req, res) => {
  try {
    const address = str(req.body.address, 500);
    if (!address) return res.status(400).json({ error: 'Adresse invalide' });

    const order = await Order.findByPk(req.params.id);
    if (!order) return res.status(404).json({ error: 'Commande non trouvée' });

    order.shippingAddress = address;
    await order.save();
    res.json({ message: 'Adresse de livraison mise à jour', order });
  } catch (err) {
    console.error('Erreur updateOrderAddress:', err.message);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

exports.updateOrderPaymentMethod = async (req, res) => {
  try {
    const paymentMethod = str(req.body.paymentMethod, 50);
    if (!paymentMethod) return res.status(400).json({ error: 'Mode de paiement invalide' });

    const order = await Order.findByPk(req.params.id);
    if (!order) return res.status(404).json({ error: 'Commande non trouvée' });

    order.paymentMethod = paymentMethod;
    await order.save();
    res.json({ message: 'Mode de paiement mis à jour', order });
  } catch (err) {
    console.error('Erreur updateOrderPaymentMethod:', err.message);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

exports.updateOrderTotal = async (req, res) => {
  try {
    const total = Number(req.body.total);
    if (!Number.isFinite(total) || total < 0) {
      return res.status(400).json({ error: 'Total invalide' });
    }

    const order = await Order.findByPk(req.params.id);
    if (!order) return res.status(404).json({ error: 'Commande non trouvée' });

    order.total = total;
    await order.save();
    res.json({ message: 'Total de la commande mis à jour', order });
  } catch (err) {
    console.error('Erreur updateOrderTotal:', err.message);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

exports.getOrderStats = async (req, res) => {
  try {
    const totalOrders = await Order.count();
    const totalSales = await Order.sum('total');
    const ordersByStatus = await Order.findAll({
      attributes: ['statut', [sequelize.fn('COUNT', sequelize.col('statut')), 'count']],
      group: ['statut']
    });
    res.json({ totalOrders, totalSales, ordersByStatus });
  } catch (err) {
    console.error('Erreur getOrderStats:', err.message);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

exports.searchOrders = async (req, res) => {
  try {
    const { status, startDate, endDate, userId } = req.query;
    const where = {};

    if (status) where.statut = String(status);
    if (userId) where.userId = userId;
    if (startDate && endDate) {
      where.createdAt = { [Op.between]: [new Date(startDate), new Date(endDate)] };
    }

    const orders = await Order.findAll({
      where,
      include: [includeUser, includeProduits],
      order: [['createdAt', 'DESC']]
    });
    res.json(orders.map((o) => formatOrder(o, true)));
  } catch (err) {
    console.error('Erreur searchOrders:', err.message);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};
