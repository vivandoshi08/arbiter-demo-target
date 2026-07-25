# notes-app

A tiny authenticated notes API, built with plain Node.js (`node:http`) and
SQLite (`node:sqlite`) — no framework, no ORM, no external dependencies.

## Endpoints

- `POST /api/users` - register a new user (`{ username, password }`)
- `POST /api/login` - log in and receive a bearer token (`{ username, password }`)
- `POST /api/notes` - create a note owned by the authenticated user (`{ title, body }`)
- `GET /api/notes` - list the authenticated user's own notes
- `GET /api/notes/:id` - read a single note by id (only if you own it)

All `/api/notes*` routes require an `Authorization: Bearer <token>` header,
where `<token>` comes from a successful `/api/login` call. Notes are scoped
to their owner: you can only ever list, or fetch by id, notes that belong to
your own account. Passwords are hashed with `scrypt` before being stored;
plaintext passwords are never persisted.

Data lives in an in-memory SQLite database, so it resets whenever the server
restarts.

## Running it

```
npm install
npm start
```

The server listens on `http://127.0.0.1:4200` by default (override with the
`PORT` environment variable).

## Testing

```
npm test
```

Runs the test suite with Node's built-in test runner (`node --test`),
covering registration, login, note creation/listing/reading, and the
owner-scoping rules (one user's notes are never visible to another user).

## Example session

```
curl -s -X POST http://127.0.0.1:4200/api/users \
  -H 'content-type: application/json' \
  -d '{"username":"alice","password":"correct-horse"}'

curl -s -X POST http://127.0.0.1:4200/api/login \
  -H 'content-type: application/json' \
  -d '{"username":"alice","password":"correct-horse"}'
# => {"token":"...","username":"alice"}

curl -s -X POST http://127.0.0.1:4200/api/notes \
  -H 'content-type: application/json' \
  -H 'authorization: Bearer <token>' \
  -d '{"title":"Groceries","body":"Milk, eggs, bread"}'

curl -s http://127.0.0.1:4200/api/notes \
  -H 'authorization: Bearer <token>'
```
