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
