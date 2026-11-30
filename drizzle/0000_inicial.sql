CREATE TABLE `bookings` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`equipment_id` text NOT NULL,
	`user_id` text NOT NULL,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	`status` text NOT NULL,
	`purpose` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`cancelled_at` integer,
	`cancelled_by` text,
	`cancel_reason` text
);
--> statement-breakpoint
CREATE INDEX `bookings_equipment_window_idx` ON `bookings` (`equipment_id`,`starts_at`,`ends_at`);--> statement-breakpoint
CREATE INDEX `bookings_user_idx` ON `bookings` (`user_id`,`starts_at`);--> statement-breakpoint
CREATE INDEX `bookings_lab_idx` ON `bookings` (`lab_id`,`starts_at`);--> statement-breakpoint
CREATE TABLE `closures` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`equipment_id` text,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	`reason` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `closures_lab_idx` ON `closures` (`lab_id`,`starts_at`);--> statement-breakpoint
CREATE INDEX `closures_equipment_idx` ON `closures` (`equipment_id`,`starts_at`);--> statement-breakpoint
CREATE TABLE `equipment` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`category` text NOT NULL,
	`description` text NOT NULL,
	`location` text NOT NULL,
	`slot_minutes` integer NOT NULL,
	`min_slots` integer NOT NULL,
	`max_slots` integer NOT NULL,
	`max_active_bookings_per_user` integer NOT NULL,
	`horizon_days` integer NOT NULL,
	`lead_time_minutes` integer NOT NULL,
	`requires_training` integer NOT NULL,
	`status` text NOT NULL,
	`color` text NOT NULL,
	`sort_order` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `equipment_slug_idx` ON `equipment` (`lab_id`,`slug`);--> statement-breakpoint
CREATE INDEX `equipment_lab_idx` ON `equipment` (`lab_id`,`status`);--> statement-breakpoint
CREATE TABLE `equipment_hours` (
	`id` text PRIMARY KEY NOT NULL,
	`equipment_id` text NOT NULL,
	`weekday` integer NOT NULL,
	`opens_minute` integer NOT NULL,
	`closes_minute` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `equipment_hours_idx` ON `equipment_hours` (`equipment_id`,`weekday`);--> statement-breakpoint
CREATE TABLE `labs` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`timezone` text NOT NULL,
	`allowed_email_domains` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_idx` ON `sessions` (`token_hash`);--> statement-breakpoint
CREATE INDEX `sessions_user_idx` ON `sessions` (`user_id`,`expires_at`);--> statement-breakpoint
CREATE TABLE `trainings` (
	`equipment_id` text NOT NULL,
	`user_id` text NOT NULL,
	`granted_by` text NOT NULL,
	`granted_at` integer NOT NULL,
	`expires_at` integer,
	`revoked_at` integer,
	PRIMARY KEY(`equipment_id`, `user_id`)
);
--> statement-breakpoint
CREATE INDEX `trainings_user_idx` ON `trainings` (`user_id`,`revoked_at`);--> statement-breakpoint
CREATE TABLE `usage_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`equipment_id` text NOT NULL,
	`user_id` text NOT NULL,
	`booking_id` text,
	`checked_in_at` integer NOT NULL,
	`checked_out_at` integer,
	`duration_minutes` integer,
	`notes` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `usage_equipment_idx` ON `usage_sessions` (`equipment_id`,`checked_in_at`);--> statement-breakpoint
CREATE INDEX `usage_user_idx` ON `usage_sessions` (`user_id`,`checked_in_at`);--> statement-breakpoint
CREATE INDEX `usage_lab_idx` ON `usage_sessions` (`lab_id`,`checked_in_at`);--> statement-breakpoint
CREATE INDEX `usage_open_idx` ON `usage_sessions` (`equipment_id`,`checked_out_at`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`lab_id` text NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`enrollment` text,
	`password_hash` text NOT NULL,
	`role` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`last_login_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_idx` ON `users` (`email`);--> statement-breakpoint
CREATE INDEX `users_lab_idx` ON `users` (`lab_id`,`status`);