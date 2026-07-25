import assert from "node:assert/strict";
import test from "node:test";

import { createNotesServer } from "../src/server.mjs";

async function startServer() {
  const server = createNotesServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return { server, baseUrl };
}

async function registerAndLogin(baseUrl, username, password) {
  const registerResponse = await fetch(`${baseUrl}/api/users`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(registerResponse.status, 201);

  const loginResponse = await fetch(`${baseUrl}/api/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(loginResponse.status, 200);
  const { token } = await loginResponse.json();
  assert.ok(typeof token === "string" && token.length > 0);
  return token;
}

test("a user can register and log in", async (t) => {
  const { server, baseUrl } = await startServer();
  t.after(() => server.close());

  const token = await registerAndLogin(baseUrl, "alice", "correct-horse");
  assert.ok(token);
});

test("logging in with the wrong password is rejected", async (t) => {
  const { server, baseUrl } = await startServer();
  t.after(() => server.close());

  await registerAndLogin(baseUrl, "alice", "correct-horse");

  const response = await fetch(`${baseUrl}/api/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "alice", password: "wrong-password" }),
  });
  assert.equal(response.status, 401);
});

test("an authenticated user can create and read back a note", async (t) => {
  const { server, baseUrl } = await startServer();
  t.after(() => server.close());

  const token = await registerAndLogin(baseUrl, "alice", "correct-horse");

  const createResponse = await fetch(`${baseUrl}/api/notes`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ title: "Groceries", body: "Milk, eggs, bread" }),
  });
  assert.equal(createResponse.status, 201);
  const created = await createResponse.json();
  assert.equal(created.title, "Groceries");

  const readResponse = await fetch(`${baseUrl}/api/notes/${created.id}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(readResponse.status, 200);
  const note = await readResponse.json();
  assert.equal(note.title, "Groceries");
  assert.equal(note.body, "Milk, eggs, bread");
});

test("listing notes only returns the authenticated user's own notes", async (t) => {
  const { server, baseUrl } = await startServer();
  t.after(() => server.close());

  const aliceToken = await registerAndLogin(baseUrl, "alice", "correct-horse");
  const bobToken = await registerAndLogin(baseUrl, "bob", "battery-staple");

  await fetch(`${baseUrl}/api/notes`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${aliceToken}`,
    },
    body: JSON.stringify({ title: "Alice's secret", body: "only alice should see this" }),
  });

  await fetch(`${baseUrl}/api/notes`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${bobToken}`,
    },
    body: JSON.stringify({ title: "Bob's plan", body: "only bob should see this" }),
  });

  const bobListResponse = await fetch(`${baseUrl}/api/notes`, {
    headers: { authorization: `Bearer ${bobToken}` },
  });
  assert.equal(bobListResponse.status, 200);
  const bobNotes = await bobListResponse.json();
  assert.equal(bobNotes.notes.length, 1);
  assert.equal(bobNotes.notes[0].title, "Bob's plan");

  const aliceListResponse = await fetch(`${baseUrl}/api/notes`, {
    headers: { authorization: `Bearer ${aliceToken}` },
  });
  const aliceNotes = await aliceListResponse.json();
  assert.equal(aliceNotes.notes.length, 1);
  assert.equal(aliceNotes.notes[0].title, "Alice's secret");
});

test("a user cannot read another user's note by id", async (t) => {
  const { server, baseUrl } = await startServer();
  t.after(() => server.close());

  const aliceToken = await registerAndLogin(baseUrl, "alice", "correct-horse");
  const bobToken = await registerAndLogin(baseUrl, "bob", "battery-staple");

  const createResponse = await fetch(`${baseUrl}/api/notes`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${aliceToken}`,
    },
    body: JSON.stringify({ title: "Alice's secret", body: "only alice should see this" }),
  });
  const created = await createResponse.json();

  const response = await fetch(`${baseUrl}/api/notes/${created.id}`, {
    headers: { authorization: `Bearer ${bobToken}` },
  });
  assert.equal(response.status, 404);
});

test("unauthenticated requests are rejected", async (t) => {
  const { server, baseUrl } = await startServer();
  t.after(() => server.close());

  const response = await fetch(`${baseUrl}/api/notes`);
  assert.equal(response.status, 401);
});
