-- 011: отдельный комментарий отзыва достижения (ACH-5)
-- Раньше причина отзыва писалась в student_achievements.comment и затирала комментарий выдачи.
-- Поле nullable — существующие записи не меняются; лимит 300 совпадает с comment (миграция 010).

ALTER TABLE student_achievements
  ADD COLUMN revoke_comment text
    CHECK (revoke_comment IS NULL OR char_length(revoke_comment) <= 300);
