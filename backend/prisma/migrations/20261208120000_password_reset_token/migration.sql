-- AlterEnum
ALTER TABLE `email_tokens` MODIFY `purpose` ENUM('register', 'email_change', 'password_reset') NOT NULL;
