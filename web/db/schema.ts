import { sqliteTable, text, integer, primaryKey } from "drizzle-orm/sqlite-core";
export const designs = sqliteTable("designs", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  body: text("body").notNull(),
  revision: integer("revision").notNull(),
  updated: integer("updated").notNull()
});
// The Light-O-Rama show shared by everyone who opens a project. A cleared show keeps its row with a null manifest.
export const lorShows = sqliteTable("lor_shows", {
  project: text("project").primaryKey(),
  showId: text("show_id").notNull(),
  version: integer("version").notNull(),
  name: text("name").notNull(),
  manifest: text("manifest"),
  updated: integer("updated").notNull()
});
// Content-addressed show files (sequences and audio), split into base64 parts that fit a D1 row.
export const lorBlobs = sqliteTable("lor_blobs", {
  hash: text("hash").notNull(),
  part: integer("part").notNull(),
  parts: integer("parts").notNull(),
  data: text("data").notNull(),
  created: integer("created").notNull()
}, t => [primaryKey({ columns: [t.hash, t.part] })]);
// People with access, keyed by lower-case Google email. Seed the first owner directly in D1.
export const members = sqliteTable("members", {
  email: text("email").primaryKey(),
  role: text("role").notNull(),
  name: text("name").notNull().default(""),
  googleSub: text("google_sub"),
  addedBy: text("added_by").notNull().default(""),
  created: integer("created").notNull(),
  lastSeen: integer("last_seen")
});
// Browser sessions after Google sign-in. Only a SHA-256 of each token is stored.
export const sessions = sqliteTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  email: text("email").notNull(),
  name: text("name").notNull().default(""),
  created: integer("created").notNull(),
  expires: integer("expires").notNull()
});
// Personal access tokens for MCP and API clients, capped at the creator's role.
export const accessTokens = sqliteTable("access_tokens", {
  id: text("id").primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  email: text("email").notNull(),
  name: text("name").notNull(),
  role: text("role").notNull(),
  created: integer("created").notNull(),
  lastUsed: integer("last_used"),
  expires: integer("expires"),
  revoked: integer("revoked")
});
