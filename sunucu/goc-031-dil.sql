-- Dil: telefonun arayüz dili ("Dil / Language"). Bildirimler (src/push.js) ve telefona dönen hata kodları bu dilde
-- çevrilir, telefon dili değişince POST /t/dil ile yazar. Yalnız ekleme var: eski kod sütunu görmez. Boş (NULL) = 'tr'.
-- 028–030 başka dallarda dolu.
ALTER TABLE telefonlar ADD COLUMN dil TEXT;  -- 'tr' | 'en'
