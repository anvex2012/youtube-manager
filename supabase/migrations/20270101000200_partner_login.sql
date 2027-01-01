-- I soci accedono con email del canale e password: la password, diversa per ognuno, dice anche chi è.
-- Qui c'è solo la sua impronta HMAC, calcolata con la chiave del backend.
alter table profiles add column login_key text unique;
