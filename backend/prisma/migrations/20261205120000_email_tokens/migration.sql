-- Opaque single-use email tokens (registration + email change), pending registrations,
-- and shared rate-limit buckets. Additive only.
-- CreateTable
CREATE TABLE `pending_registrations` (
    `id` CHAR(36) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `first_name` VARCHAR(191) NOT NULL,
    `last_name` VARCHAR(191) NOT NULL,
    `password_hash` VARCHAR(191) NOT NULL,
    `password_salt` VARCHAR(191) NOT NULL,
    `expires_at` DATETIME(6) NOT NULL,
    `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),

    UNIQUE INDEX `pending_registrations_email_unique`(`email`),
    INDEX `pending_registrations_expires_idx`(`expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `email_tokens` (
    `id` CHAR(36) NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `purpose` ENUM('register', 'email_change') NOT NULL,
    `pending_registration_id` CHAR(36) NULL,
    `user_id` CHAR(36) NULL,
    `new_email` VARCHAR(191) NULL,
    `expires_at` DATETIME(6) NOT NULL,
    `consumed_at` DATETIME(6) NULL,
    `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),

    UNIQUE INDEX `email_tokens_hash_unique`(`token_hash`),
    INDEX `email_tokens_pending_idx`(`pending_registration_id`),
    INDEX `email_tokens_user_idx`(`user_id`),
    INDEX `email_tokens_expires_idx`(`expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `rate_limit_buckets` (
    `key` VARCHAR(191) NOT NULL,
    `window_start` DATETIME(6) NOT NULL,
    `count` INTEGER NOT NULL DEFAULT 0,

    INDEX `rate_limit_buckets_window_idx`(`window_start`),
    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `email_tokens` ADD CONSTRAINT `email_tokens_pending_registration_id_fkey` FOREIGN KEY (`pending_registration_id`) REFERENCES `pending_registrations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `email_tokens` ADD CONSTRAINT `email_tokens_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

