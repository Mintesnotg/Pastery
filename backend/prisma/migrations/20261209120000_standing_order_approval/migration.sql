-- AlterTable: approval workflow for standing order templates
ALTER TABLE `standing_orders`
  ADD COLUMN `approval_status` ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  ADD COLUMN `reviewed_at` DATETIME(6) NULL,
  ADD COLUMN `reviewed_by_user_id` CHAR(36) NULL,
  ADD COLUMN `review_note` TEXT NULL;

-- Existing live templates keep generating
UPDATE `standing_orders` SET `approval_status` = 'approved';

CREATE INDEX `standing_orders_approval_idx` ON `standing_orders`(`approval_status`);
