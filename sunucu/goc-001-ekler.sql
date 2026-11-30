-- Var olan veritabanı için (sema.sql'in eski sürümüyle kurulmuş): bir kez çalıştırılır.
ALTER TABLE mesajlar ADD COLUMN ekler TEXT;
ALTER TABLE komutlar ADD COLUMN ekler TEXT;
