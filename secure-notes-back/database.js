const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcrypt');

const db = new sqlite3.Database('./securenotes.db');

db.serialize(async () => {
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    email            TEXT UNIQUE,
    password         TEXT,
    role             TEXT DEFAULT 'user',
    failed_attempts  INTEGER DEFAULT 0,
    lock_until       INTEGER DEFAULT 0,
    bio              TEXT DEFAULT ''
  )`);

  db.run(`ALTER TABLE users ADD COLUMN bio TEXT DEFAULT ''`, () => {});

  db.run(`CREATE TABLE IF NOT EXISTS notes (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    content  TEXT,
    user_id  INTEGER,
    FOREIGN KEY (user_id) REFERENCES users(id)
  )`);

  const adminHash = await bcrypt.hash('admin1234', 10);
  db.run(
    `INSERT OR IGNORE INTO users (email, password, role, failed_attempts)
     VALUES ('admin@test.com', ?, 'admin', 0)`,
    [adminHash]
  );

  const userHash = await bcrypt.hash('user1234', 10);
  db.run(
    `INSERT OR IGNORE INTO users (email, password, role, failed_attempts)
     VALUES ('user@test.com', ?, 'user', 0)`,
    [userHash]
  );

  console.log("✅ Base de données SQLite initialisée avec succès.");
  console.log("   admin@test.com / admin1234");
  console.log("   user@test.com  / user1234");
});

module.exports = db;