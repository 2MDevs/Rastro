-- RASTRO — une as lojas cadastradas à mão antes de 2026-12-09 às lojas do cadastro das 38 (2026-12-16).
-- A migração 006 só pulava uma loja com o mesmo código ou nome. Freguesia (001), Campo Grande (002)
-- e Km 32 (003) tinham código e nome diferentes e ficaram em dobro: os percursos antigos estavam na
-- loja antiga, e o pino novo do mapa aparecia sem eles.
-- Tudo da loja antiga (percursos, campanhas, territórios, códigos, acessos) passa para a loja nova,
-- que fica com o ponto do Google. Depois a loja antiga, já vazia, sai do cadastro. Nenhum dado é apagado.
-- Só age se as duas lojas existirem (em outra instalação não faz nada).

DO $$
DECLARE
  pair RECORD;
  fk RECORD;
  moved BIGINT;
BEGIN
  FOR pair IN
    SELECT * FROM (VALUES
      ('loja_34953a730832ca5ffcad4fb1', 'loja_hummm_freguesia'),
      ('loja_81a8d2cf66913b4bbc38f787', 'loja_hummm_campogrande'),
      ('loja_d65cdb78f24c7b4020dd2e9e', 'loja_hummm_km32')
    ) AS v(old_id, new_id)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM stores WHERE id = pair.old_id)
       OR NOT EXISTS (SELECT 1 FROM stores WHERE id = pair.new_id) THEN
      CONTINUE;
    END IF;

    -- Acessos: a mesma pessoa pode já ter acesso às duas
    INSERT INTO user_store_access (user_id, store_id, granted_by, granted_at)
      SELECT user_id, pair.new_id, granted_by, granted_at FROM user_store_access WHERE store_id = pair.old_id
      ON CONFLICT (user_id, store_id) DO NOTHING;
    DELETE FROM user_store_access WHERE store_id = pair.old_id;

    -- Todas as outras tabelas que apontam para a loja (achadas pelo próprio banco)
    FOR fk IN
      SELECT c.conrelid::regclass AS tbl, a.attname AS col
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
       WHERE c.contype = 'f' AND c.confrelid = 'stores'::regclass
         AND array_length(c.conkey, 1) = 1
         AND c.conrelid <> 'user_store_access'::regclass
    LOOP
      EXECUTE format('UPDATE %s SET %I = $1 WHERE %I = $2', fk.tbl, fk.col, fk.col) USING pair.new_id, pair.old_id;
      GET DIAGNOSTICS moved = ROW_COUNT;
      IF moved > 0 THEN
        RAISE NOTICE 'Loja % -> %: % linha(s) de %', pair.old_id, pair.new_id, moved, fk.tbl;
      END IF;
    END LOOP;

    -- Vazia agora: RESTRICT nos percursos garante que nada com dados é apagado
    DELETE FROM stores WHERE id = pair.old_id;
  END LOOP;
END $$;
