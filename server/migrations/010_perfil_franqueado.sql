-- RASTRO — perfil "Franqueado": dono de uma ou mais lojas. Usa a área de trabalho da Matriz,
-- mas enxerga só as lojas vinculadas a ele (user_store_access).

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('DEVELOPER','ADMIN','DIRECTOR','FRANCHISE_MANAGER','COORDINATOR','FRANCHISEE','STORE_MANAGER','PROMOTER'));
