-- RASTRO — corrige o ponto das 38 lojas Hummm! Pizzas para o local exato da ficha de cada
-- loja no Google Maps (Places API), buscado em 2026-12-09. O ponto do site de delivery estava
-- aproximado (em Cabuçu, ~850 m fora). O Méier ainda não tem ficha no Google: usa o ponto do
-- endereço no Google. Não mexe em loja cuja localização foi registrada pelo GPS dentro da loja.

UPDATE stores s
SET lat = v.lat, lng = v.lng, location_source = 'MAP', location_accuracy_m = NULL,
    location_set_by = NULL, location_set_at = NOW(), updated_at = NOW()
FROM (VALUES
  ('anchieta', -22.8267222, -43.4055507),
  ('araruama', -22.8660560, -42.3049346),
  ('arraialdocabo', -22.9677473, -42.0275683),
  ('belfordroxo', -22.7437645, -43.4057111),
  ('botafogo', -22.9529321, -43.1838605),
  ('cabofrio', -22.8765326, -42.0332948),
  ('campogrande', -22.9157022, -43.5499174),
  ('caxias', -22.7714974, -43.2920766),
  ('delcastilho', -22.8751324, -43.2662535),
  ('duquedecaxias', -22.6401388, -43.2720108),
  ('freguesia', -22.9369019, -43.3329551),
  ('guapimirim', -22.5193050, -42.9777800),
  ('guaratiba', -22.9637284, -43.6160317),
  ('itaborai', -22.7411897, -42.8443181),
  ('itaguai', -22.8690206, -43.7772739),
  ('japeri', -22.6515430, -43.6582300),
  ('mesquita', -22.7818378, -43.4284596),
  ('miguelpereira', -22.4518072, -43.4655364),
  ('meier', -22.9009174, -43.2798915),
  ('nilopolis', -22.8130059, -43.4224593),
  ('novaiguacu-cabucu', -22.7836729, -43.5444012),
  ('novaiguacu', -22.7604269, -43.4783537),
  ('km32', -22.8438507, -43.6078310),
  ('ranchonovo', -22.7478677, -43.4399552),
  ('paracambi', -22.6264627, -43.7057480),
  ('queimados', -22.7135999, -43.5578003),
  ('realengo', -22.8783866, -43.4420461),
  ('recreio', -23.0124866, -43.4556047),
  ('riobonito', -22.7094561, -42.6234208),
  ('saquarema', -22.8925660, -42.4721320),
  ('seropedica', -22.7427777, -43.7034127),
  ('saojoaodemeriti', -22.7784517, -43.3673200),
  ('saopedrodaaldeia', -22.8306236, -42.1074821),
  ('taquara', -22.9186380, -43.3873363),
  ('tijuca', -22.9257826, -43.2448127),
  ('unamar', -22.6298071, -42.0013705),
  ('vassouras', -22.4051120, -43.6590170),
  ('voltaredonda', -22.5102205, -44.0817869)
) AS v(code, lat, lng)
WHERE LOWER(s.code) = v.code AND s.location_source IS DISTINCT FROM 'GPS';
