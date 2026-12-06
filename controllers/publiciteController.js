const { Publicite } = require('../models/index');
const { Op } = require('sequelize');

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const DATE = /^\d{4}-\d{2}-\d{2}/;
const isHttpUrl = (v) => /^https?:\/\/\S+$/i.test(v) && v.length <= 500;

/**
 * Valide et normalise le corps de la requête. Retourne { data } ou { error }.
 * partial=true (modification) : seuls les champs fournis sont traités.
 */
const parseBody = (body = {}, partial = false) => {
  const data = {};

  if (!partial || body.texte !== undefined) {
    const texte = typeof body.texte === 'string' ? body.texte.trim() : '';
    if (!texte) return { error: 'Le texte de la publicité est obligatoire.' };
    if (texte.length > 500) return { error: 'Le texte ne doit pas dépasser 500 caractères.' };
    data.texte = texte;
  }

  if (body.lien !== undefined) {
    const lien = typeof body.lien === 'string' ? body.lien.trim() : '';
    // 🔒 Uniquement http(s) : refuse javascript:, data:, etc.
    if (lien && !isHttpUrl(lien)) return { error: 'Le lien doit commencer par http:// ou https://' };
    data.lien = lien || null;
  }

  for (const champ of ['couleurFond', 'couleurTexte']) {
    if (body[champ] !== undefined && body[champ] !== '') {
      if (typeof body[champ] !== 'string' || !HEX.test(body[champ])) {
        return { error: `${champ} doit être une couleur hexadécimale (ex. #7c3aed).` };
      }
      data[champ] = body[champ];
    }
  }

  for (const champ of ['dateDebut', 'dateFin']) {
    if (body[champ] !== undefined) {
      if (!body[champ]) data[champ] = null;
      else if (typeof body[champ] === 'string' && DATE.test(body[champ])) data[champ] = body[champ].slice(0, 10);
      else return { error: `${champ} invalide (format AAAA-MM-JJ).` };
    }
  }
  if (data.dateDebut && data.dateFin && data.dateFin < data.dateDebut) {
    return { error: 'La date de fin doit être après la date de début.' };
  }

  if (body.actif !== undefined) data.actif = body.actif === true || body.actif === 'true' || body.actif === 1;

  return { data };
};

// ➤ Publicités EN COURS (public) : actives et dans leur période de dates
exports.getActivePublicites = async (req, res) => {
  try {
    const aujourdhui = new Date().toISOString().slice(0, 10); // AAAA-MM-JJ
    const publicites = await Publicite.findAll({
      where: {
        actif: true,
        [Op.and]: [
          { [Op.or]: [{ dateDebut: null }, { dateDebut: { [Op.lte]: aujourdhui } }] },
          { [Op.or]: [{ dateFin: null }, { dateFin: { [Op.gte]: aujourdhui } }] } // fin incluse
        ]
      },
      order: [['createdAt', 'DESC']]
    });
    res.json(publicites);
  } catch (err) {
    console.error('Erreur getActivePublicites:', err.message);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

// ➤ Toutes les publicités (ADMIN)
exports.getPublicites = async (req, res) => {
  try {
    res.json(await Publicite.findAll({ order: [['createdAt', 'DESC']] }));
  } catch (err) {
    console.error('Erreur getPublicites:', err.message);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

// ➤ Créer (ADMIN)
exports.addPublicite = async (req, res) => {
  try {
    const { data, error } = parseBody(req.body);
    if (error) return res.status(400).json({ error });

    const publicite = await Publicite.create(data);
    res.status(201).json({ message: 'Publicité ajoutée', publicite });
  } catch (err) {
    console.error('Erreur addPublicite:', err.message);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

// ➤ Modifier (ADMIN)
exports.updatePublicite = async (req, res) => {
  try {
    const publicite = await Publicite.findByPk(req.params.id);
    if (!publicite) return res.status(404).json({ error: 'Publicité non trouvée' });

    const { data, error } = parseBody(req.body, true);
    if (error) return res.status(400).json({ error });

    // Cohérence des dates avec les valeurs déjà enregistrées
    const debut = data.dateDebut !== undefined ? data.dateDebut : publicite.dateDebut;
    const fin = data.dateFin !== undefined ? data.dateFin : publicite.dateFin;
    if (debut && fin && fin < debut) {
      return res.status(400).json({ error: 'La date de fin doit être après la date de début.' });
    }

    await publicite.update(data);
    res.json({ message: 'Publicité mise à jour', publicite });
  } catch (err) {
    console.error('Erreur updatePublicite:', err.message);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};

// ➤ Supprimer (ADMIN)
exports.deletePublicite = async (req, res) => {
  try {
    const publicite = await Publicite.findByPk(req.params.id);
    if (!publicite) return res.status(404).json({ error: 'Publicité non trouvée' });

    await publicite.destroy();
    res.json({ message: 'Publicité supprimée' });
  } catch (err) {
    console.error('Erreur deletePublicite:', err.message);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  }
};
