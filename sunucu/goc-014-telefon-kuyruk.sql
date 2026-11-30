-- Komut ve mesajın hangi telefondan geldiği: telefon iptal edilince bekleyen işleri de iptal olur.
ALTER TABLE komutlar ADD COLUMN telefon TEXT;
ALTER TABLE mesajlar ADD COLUMN telefon TEXT;
