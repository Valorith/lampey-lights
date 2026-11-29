CREATE TABLE `lor_blobs` (
	`hash` text NOT NULL,
	`part` integer NOT NULL,
	`parts` integer NOT NULL,
	`data` text NOT NULL,
	`created` integer NOT NULL,
	PRIMARY KEY(`hash`, `part`)
);
--> statement-breakpoint
CREATE TABLE `lor_shows` (
	`project` text PRIMARY KEY NOT NULL,
	`show_id` text NOT NULL,
	`version` integer NOT NULL,
	`name` text NOT NULL,
	`manifest` text,
	`updated` integer NOT NULL
);
