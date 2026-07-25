import { createServer } from "node:http";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const host = "127.0.0.1";
const port = Number.parseInt(process.env.PORT ?? "4200", 10);

function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, 64);
  return `${salt.toString("hex")}:${derived.toString("hex")}`;
}

function verifyPassword(password, stored) {
  const [saltHex, hashHex] = stored.split(":");
  const salt = Buffer.from(saltHex, "hex");
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(password, salt, 64);
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

function createDatabase() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL
    );

    CREATE TABLE notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES users(id)
    );
  `);
  return db;
}

async function readJsonBody(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf-8"));
  } catch {
    return null;
  }
}

function sendJson(response, status, payload) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(payload));
}

export function createNotesServer() {
  const db = createDatabase();

  const insertUser = db.prepare(
    "INSERT INTO users (username, password_hash) VALUES (?, ?)",
  );
  const findUserByUsername = db.prepare(
    "SELECT id, username, password_hash FROM users WHERE username = ?",
  );
  const insertNote = db.prepare(
    "INSERT INTO notes (owner_id, title, body, created_at) VALUES (?, ?, ?, ?)",
  );
  const listNotesForOwner = db.prepare(
    "SELECT id, title, body, created_at FROM notes WHERE owner_id = ? ORDER BY id DESC",
  );
  const findNoteById = db.prepare(
    "SELECT id, owner_id, title, body, created_at FROM notes WHERE id = ?",
  );

  // In-memory session store: token -> user id. Tokens are opaque random
  // strings handed out on successful login and never persisted to disk.
  const sessions = new Map();

  function authenticate(request) {
    const header = request.headers.authorization ?? "";
    const [scheme, token] = header.split(" ");
    if (scheme !== "Bearer" || !token) return null;
    const userId = sessions.get(token);
    return userId ?? null;
  }

  return createServer(async (request, response) => {
    const url = new URL(request.url, `http://${host}`);

    if (request.method === "GET" && url.pathname === "/health") {
      sendJson(response, 200, { ok: true });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/users") {
      const body = await readJsonBody(request);
      if (!body || typeof body.username !== "string" || typeof body.password !== "string") {
        sendJson(response, 400, { error: "username and password are required" });
        return;
      }
      if (body.username.trim() === "" || body.password.length < 6) {
        sendJson(response, 400, { error: "invalid username or password" });
        return;
      }
      const existing = findUserByUsername.get(body.username);
      if (existing) {
        sendJson(response, 409, { error: "username already taken" });
        return;
      }
      const passwordHash = hashPassword(body.password);
      const result = insertUser.run(body.username, passwordHash);
      sendJson(response, 201, {
        id: Number(result.lastInsertRowid),
        username: body.username,
      });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/login") {
      const body = await readJsonBody(request);
      if (!body || typeof body.username !== "string" || typeof body.password !== "string") {
        sendJson(response, 400, { error: "username and password are required" });
        return;
      }
      const user = findUserByUsername.get(body.username);
      if (!user || !verifyPassword(body.password, user.password_hash)) {
        sendJson(response, 401, { error: "invalid credentials" });
        return;
      }
      const token = randomBytes(24).toString("hex");
      sessions.set(token, user.id);
      sendJson(response, 200, { token, username: user.username });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/notes") {
      const userId = authenticate(request);
      if (userId === null) {
        sendJson(response, 401, { error: "authentication required" });
        return;
      }
      const body = await readJsonBody(request);
      if (!body || typeof body.title !== "string" || typeof body.body !== "string") {
        sendJson(response, 400, { error: "title and body are required" });
        return;
      }
      const createdAt = new Date().toISOString();
      const result = insertNote.run(userId, body.title, body.body, createdAt);
      sendJson(response, 201, {
        id: Number(result.lastInsertRowid),
        title: body.title,
        body: body.body,
        created_at: createdAt,
      });
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/notes") {
      const userId = authenticate(request);
      if (userId === null) {
        sendJson(response, 401, { error: "authentication required" });
        return;
      }
      const rows = listNotesForOwner.all(userId);
      sendJson(response, 200, { notes: rows });
      return;
    }

    const noteMatch = url.pathname.match(/^\/api\/notes\/(\d+)$/);
    if (request.method === "GET" && noteMatch) {
      const userId = authenticate(request);
      if (userId === null) {
        sendJson(response, 401, { error: "authentication required" });
        return;
      }
      const noteId = Number.parseInt(noteMatch[1], 10);
      const note = findNoteById.get(noteId);
      if (!note || note.owner_id !== userId) {
        sendJson(response, 404, { error: "note not found" });
        return;
      }
      sendJson(response, 200, {
        id: note.id,
        title: note.title,
        body: note.body,
        created_at: note.created_at,
      });
      return;
    }

    sendJson(response, 404, { error: "not found" });
  });
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  createNotesServer().listen(port, host, () => {
    process.stdout.write(`notes app listening at http://${host}:${port}\n`);
  });
}
