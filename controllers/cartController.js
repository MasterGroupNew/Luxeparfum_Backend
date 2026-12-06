const { Cart, CartProduct, Produit, Category } = require('../models/index');

const MAX_QTY = 100;
// Entier positif borné (refuse négatifs, décimaux, texte)
const toQty = (v, def = 1) => {
  if (v === undefined || v === null || v === '') return def;
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= MAX_QTY ? n : null;
};
const toId = (v) => {
  const n = Number.parseInt(v, 10);
  return Number.isInteger(n) && n > 0 ? n : null;
};

// ➕ Ajouter un produit au panier
exports.addToCart = async (req, res) => {
  try {
    const user = req.user;
    const produitId = toId(req.body.produitId);
    const quantity = toQty(req.body.quantity);

    if (!user) return res.status(401).json({ error: 'Non autorisé' });
    if (!produitId || !quantity) return res.status(400).json({ error: 'Produit ou quantité invalide' });
    if (!(await Produit.findByPk(produitId))) return res.status(404).json({ error: 'Produit non trouvé' });

    // Cherche le panier de l'utilisateur
    let cart = await Cart.findOne({ where: { userId: user.id } });

    if (!cart) {
      cart = await Cart.create({ userId: user.id });
    }

    // Vérifie si le produit est déjà dans le panier
    let item = await CartProduct.findOne({
      where: { cartId: cart.id, produitId }
    });

    if (item) {
      item.quantity = Math.min(item.quantity + quantity, MAX_QTY);
      await item.save();
    } else {
      await CartProduct.create({
        cartId: cart.id,
        produitId,
        quantity: quantity
      });
    }
    res.status(200).json({ message: "Produit ajouté au panier" });
  } catch (error) {
    console.error("Erreur panier:", error.message);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

// 🛒 Obtenir les produits du panier
exports.getCart = async (req, res) => {
  try {
    const user = req.user;

    if (!user) {
      return res.status(401).json({ error: "Non authentifié" });
    }

    // Trouver le panier de l'utilisateur avec la bonne association
    const cart = await Cart.findOne({
      where: { userId: user.id },
      include: [
        {
          model: Produit,  // ✅ Directement Produit via belongsToMany
          as: 'produits',  // ✅ L'alias défini dans Cart.belongsToMany
          through: { 
            attributes: ['quantity', 'id'] 
          },
          attributes: ['id', 'nom', 'prix', 'imagePath'],
          include: [
            {
              model: Category,
              as: 'categorie',
              attributes: ['id', 'nom']
            }
          ]
        }
      ]
    });

    if (!cart) {
      return res.status(200).json({ 
        cart: { 
          id: null,
          produits: [] 
        } 
      });
    }

    // Formater les données pour le frontend
    const formattedCart = {
      id: cart.id,
      userId: cart.userId,
      produits: cart.produits.map(produit => ({
        id: produit.id,
        name: produit.nom,
        price: produit.prix,
        image: produit.imagePath,
        quantity: produit.CartProduct.quantity, // ✅ Via la table de liaison
        categorie: produit.categorie?.nom || 'Non catégorisé'
      }))
    };

    res.status(200).json({ cart: formattedCart });
  } catch (error) {
    console.error("Erreur lecture panier:", error);
    res.status(500).json({ error: error.message });
  }
};

// 🔄 Synchroniser les produits du localStorage au backend
// 🔄 Synchroniser les produits du localStorage au backend
exports.syncCartFromLocalStorage = async (req, res) => {
  try {
    const user = req.user;
    const { produits } = req.body;

    if (!user || !Array.isArray(produits) || produits.length > 100) {
      return res.status(400).json({ error: "Requête invalide" });
    }

    // Validation des produits
    if (produits.length === 0) {
      return res.status(200).json({ message: "Aucun produit à synchroniser" });
    }

    let cart = await Cart.findOne({ where: { userId: user.id } });
    if (!cart) {
      cart = await Cart.create({ userId: user.id });
    }

    for (const item of produits) {
      const produitId = toId(item?.id ?? item?.produitId);
      const quantity = toQty(item?.quantity ?? item?.quantite);
      if (!produitId || !quantity) continue;                       // ligne invalide ignorée
      if (!(await Produit.findByPk(produitId))) continue;          // produit inexistant ignoré

      const exist = await CartProduct.findOne({ where: { cartId: cart.id, produitId } });
      if (exist) {
        // 🔁 Fusion idempotente : on garde la plus grande quantité (avant : addition à chaque
        // connexion → le panier gonflait à chaque login). Se reconnecter ne change plus rien.
        if (quantity > exist.quantity) {
          exist.quantity = quantity;
          await exist.save();
        }
      } else {
        await CartProduct.create({ cartId: cart.id, produitId, quantity });
      }
    }

    res.status(200).json({ message: "Panier synchronisé avec succès" });
  } catch (error) {
    console.error("Erreur sync panier:", error.message);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

// 🔄 Mettre à jour la quantité
exports.updateCartItem = async (req, res) => {
  try {
    const user = req.user;
    const produitId = toId(req.params.produitId || req.params.productId);
    const quantity = Number(req.body.quantity);
    if (!produitId || !Number.isInteger(quantity) || quantity > MAX_QTY) {
      return res.status(400).json({ error: 'Produit ou quantité invalide' });
    }

    if (!user) return res.status(401).json({ error: 'Non autorisé' });

    const cart = await Cart.findOne({ where: { userId: user.id } });
    if (!cart) return res.status(404).json({ error: 'Panier non trouvé' });

    const item = await CartProduct.findOne({
      where: { cartId: cart.id, produitId }
    });

    if (!item) return res.status(404).json({ error: 'Produit non trouvé dans le panier' });

    if (quantity <= 0) {
      await item.destroy();
    } else {
      item.quantity = quantity;
      await item.save();
    }

    res.json({ message: 'Quantité mise à jour' });
  } catch (error) {
    console.error("Erreur mise à jour panier:", error);
    res.status(500).json({ error: error.message });
  }
};

// 🗑️ Supprimer un produit du panier
exports.removeFromCart = async (req, res) => {
  try {
    const user = req.user;
    const produitId = toId(req.params.produitId || req.params.productId);

    if (!user) return res.status(401).json({ error: 'Non autorisé' });
    if (!produitId) return res.status(400).json({ error: 'Produit invalide' });

    const cart = await Cart.findOne({ where: { userId: user.id } });
    if (!cart) return res.status(404).json({ error: 'Panier non trouvé' });

    const item = await CartProduct.findOne({
      where: { cartId: cart.id, produitId }
    });

    if (!item) return res.status(404).json({ error: 'Produit non trouvé dans le panier' });

    await item.destroy();
    res.json({ message: 'Produit supprimé du panier' });
  } catch (error) {
    console.error("Erreur suppression panier:", error);
    res.status(500).json({ error: error.message });
  }
};

// 🗑️ Vider le panier
exports.clearCart = async (req, res) => {
  try {
    const user = req.user;

    if (!user) return res.status(401).json({ error: 'Non autorisé' });

    const cart = await Cart.findOne({ where: { userId: user.id } });
    if (!cart) return res.status(404).json({ error: 'Panier non trouvé' });

    await CartProduct.destroy({ where: { cartId: cart.id } });

    res.json({ message: 'Panier vidé avec succès' });
  } catch (error) {
    console.error("Erreur vidage panier:", error);
    res.status(500).json({ error: error.message });
  }
};