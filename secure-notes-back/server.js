require('dotenv').config();
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const helmet = require('helmet');
const fs = require('fs');
const { body, validationResult } = require('express-validator');
const sanitizeHtml = require('sanitize-html');
const db = require('./database');
const authMiddleware = require('./middleware/auth');
const isAdmin = require('./middleware/isAdmin');

const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '10kb' }));

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logSecurityEvent(`Rate limit atteint pour IP: ${req.ip}`);
    res.status(429).json({ error: "Trop de tentatives. Veuillez patienter 15 minutes avant de réessayer." });
  }
});

const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 3,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({ error: "Trop de comptes créés. Veuillez réessayer dans 1 heure." });
  }
});

// Mission 3 : Rate limiter pour la suppression admin
const adminDeleteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 3,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({ error: "Trop de suppressions. Veuillez patienter 15 minutes." });
  }
});

function logSecurityEvent(message) {
  const line = `[${new Date().toISOString()}] ${message}\n`;
  fs.appendFile('security.log', line, (err) => {
    if (err) console.error('Erreur log:', err);
  });
}

// Mission 3 : Log des actions admin
function logAdminAction(message) {
  const line = `[${new Date().toISOString()}] - ${message}\n`;
  fs.appendFile('admin_actions.log', line, (err) => {
    if (err) console.error('Erreur log admin:', err);
  });
}

app.post('/api/auth/register', registerLimiter, [
  body('email').isEmail().withMessage('Format d\'email invalide'),
  body('password').isLength({ min: 8 }).withMessage('Le mot de passe doit faire au moins 8 caractères')
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: "Email et mot de passe requis." });
  }

  try {
    const hashedPassword = await bcrypt.hash(password, 10);
    db.run(
      `INSERT INTO users (email, password, role, failed_attempts) VALUES (?, ?, 'user', 0)`,
      [email, hashedPassword],
      function (err) {
        if (err) {
          console.error(err.message);
          return res.status(409).json({ error: "Cet email est déjà utilisé." });
        }
        logSecurityEvent(`Nouvel utilisateur inscrit: ${email}`);
        res.status(201).json({ message: "Compte créé avec succès." });
      }
    );
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
  }
});

app.post('/api/auth/login', loginLimiter, (req, res) => {
  const { email, password } = req.body;

  db.get(`SELECT * FROM users WHERE email = ?`, [email], async (err, user) => {
    if (err) {
      console.error(err.message);
      return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
    }
    if (!user) return res.status(401).json({ error: "Identifiants incorrects." });

    const now = Date.now();
    if (user.lock_until && now < user.lock_until) {
      const secondesRestantes = Math.ceil((user.lock_until - now) / 1000);
      logSecurityEvent(`Compte soft-locked - tentative bloquée: ${email} (encore ${secondesRestantes}s)`);
      return res.status(403).json({
        error: `Compte temporairement bloqué. Réessayez dans ${secondesRestantes} secondes.`
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch) {
      const newAttempts = (user.failed_attempts || 0) + 1;
      if (newAttempts >= 3) {
        const lockUntil = Date.now() + (5 * 60 * 1000);
        db.run(`UPDATE users SET failed_attempts = ?, lock_until = ? WHERE id = ?`, [newAttempts, lockUntil, user.id]);
        logSecurityEvent(`Compte soft-locked 5min: ${email} (${newAttempts} tentatives)`);
        return res.status(403).json({ error: "Trop de tentatives échouées. Compte bloqué 5 minutes." });
      }
      db.run(`UPDATE users SET failed_attempts = ? WHERE id = ?`, [newAttempts, user.id]);
      logSecurityEvent(`Tentative de connexion échouée: ${email} (${newAttempts}/3)`);
      return res.status(401).json({ error: `Identifiants incorrects. ${3 - newAttempts} tentative(s) restante(s).` });
    }

    db.run(`UPDATE users SET failed_attempts = 0, lock_until = 0 WHERE id = ?`, [user.id]);

    const payload = { id: user.id, email: user.email, role: user.role };
    const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '2h' });

    delete user.password;
    logSecurityEvent(`Connexion réussie: ${email}`);
    res.json({ user, token });
  });
});

app.get('/api/notes', authMiddleware, (req, res) => {
  db.all(`SELECT * FROM notes WHERE user_id = ?`, [req.user.id], (err, notes) => {
    if (err) {
      console.error(err.message);
      return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
    }
    res.json(notes);
  });
});

app.post('/api/notes', authMiddleware, (req, res) => {
  const { content } = req.body;
  if (!content) return res.status(400).json({ error: "Contenu requis." });

  db.run(
    `INSERT INTO notes (content, user_id) VALUES (?, ?)`,
    [content, req.user.id],
    function (err) {
      if (err) {
        console.error(err.message);
        return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
      }
      res.status(201).json({ id: this.lastID, content, user_id: req.user.id });
    }
  );
});

app.delete('/api/notes/:id', authMiddleware, (req, res) => {
  const { id } = req.params;
  db.run(
    `DELETE FROM notes WHERE id = ? AND user_id = ?`,
    [id, req.user.id],
    function (err) {
      if (err) {
        console.error(err.message);
        return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
      }
      if (this.changes === 0) {
        return res.status(403).json({ error: "Note introuvable ou accès interdit." });
      }
      res.json({ message: "Note supprimée." });
    }
  );
});

app.delete('/api/users/me', authMiddleware, (req, res) => {
  const userId = req.user.id;
  db.run(`DELETE FROM notes WHERE user_id = ?`, [userId], function (err) {
    if (err) {
      console.error(err.message);
      return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
    }
    db.run(`DELETE FROM users WHERE id = ?`, [userId], function (err) {
      if (err) {
        console.error(err.message);
        return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
      }
      logSecurityEvent(`Compte supprimé (RGPD): userId ${userId}`);
      res.clearCookie('jwt');
      res.json({ message: "Votre compte et vos données ont été supprimés." });
    });
  });
});

//Mission 1 : Édition de profil
app.put('/api/users/:id', authMiddleware, [
  body('email').isEmail().withMessage('Format d\'email invalide')
], (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  if (parseInt(req.params.id) !== req.user.id) {
    return res.status(403).json({ error: "Vous ne pouvez modifier que votre propre profil." });
  }

  const { email, bio } = req.body;

  const cleanBio = sanitizeHtml(bio || '', {
    allowedTags: [],
    allowedAttributes: {}
  });

  db.run(
    `UPDATE users SET email = ?, bio = ? WHERE id = ?`,
    [email, cleanBio, req.user.id],
    function (err) {
      if (err) {
        console.error(err.message);
        return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
      }
      res.json({ message: "Profil mis à jour avec succès.", bio: cleanBio });
    }
  );
});

//Mission 2 : Liste des utilisateurs (admin)
app.get('/api/admin/users', authMiddleware, isAdmin, (req, res) => {
  db.all(`SELECT id, email, role, bio FROM users`, [], (err, users) => {
    if (err) {
      console.error(err.message);
      return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
    }
    res.json(users);
  });
});

//Mission 3 : Suppression d'un utilisateur (admin)
app.delete('/api/admin/users/:id', authMiddleware, isAdmin, adminDeleteLimiter, (req, res) => {
  const targetId = parseInt(req.params.id);

  db.run(`DELETE FROM notes WHERE user_id = ?`, [targetId], function (err) {
    if (err) {
      console.error(err.message);
      return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
    }

    db.run(`DELETE FROM users WHERE id = ?`, [targetId], function (err) {
      if (err) {
        console.error(err.message);
        return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
      }
      if (this.changes === 0) {
        return res.status(404).json({ error: "Utilisateur introuvable." });
      }

      logAdminAction(`L'admin ${req.user.id} a supprimé l'utilisateur ${targetId}`);
      res.json({ message: "Utilisateur supprimé avec succès." });
    });
  });
});

//Mission 5 : Lecture des logs admin 
app.get('/api/admin/logs', authMiddleware, isAdmin, (req, res) => {
  fs.readFile('admin_actions.log', 'utf8', (err, data) => {
    if (err) {
      if (err.code === 'ENOENT') {
        return res.json({ logs: [] });
      }
      console.error(err.message);
      return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
    }
    const logs = data.split('\n').filter(line => line.trim() !== '');
    res.json({ logs });
  });
});

app.get('/api/users', authMiddleware, isAdmin, (req, res) => {
  db.all(`SELECT id, email, role, failed_attempts FROM users`, [], (err, users) => {
    if (err) {
      console.error(err.message);
      return res.status(500).json({ error: "Une erreur interne du serveur est survenue." });
    }
    res.json(users);
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🚀 Serveur démarré sur http://localhost:${PORT}`);
});