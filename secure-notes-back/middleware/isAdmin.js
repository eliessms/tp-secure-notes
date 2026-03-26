const fs = require('fs');

function logSecurityEvent(message) {
  const line = `[${new Date().toISOString()}] ${message}\n`;
  fs.appendFile('security.log', line, () => {});
}

const isAdmin = (req, res, next) => {
  if (req.user && req.user.role === 'admin') {
    return next();
  }

  logSecurityEvent(`Tentative d'accès admin refusée pour: ${req.user?.email} (rôle: ${req.user?.role})`);
  return res.status(403).json({ error: "Accès interdit. Droits administrateur requis." });
};

module.exports = isAdmin;
