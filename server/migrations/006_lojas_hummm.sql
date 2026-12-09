-- RASTRO — cadastro inicial das 38 lojas da rede Hummm! Pizzas (2026-12-09).
-- Fonte: site de delivery da rede (delivery.hummmpizzas.com.br), endereço e ponto
-- de cada loja como estão cadastrados lá. As lojas entram sem gestor: ninguém recebe
-- acesso a elas aqui (a Matriz enxerga todas).
-- Não duplica: pula a loja se já existir uma com o mesmo código ou o mesmo nome.

INSERT INTO stores (id, code, name, address, lat, lng, status, location_source, location_set_at)
SELECT 'loja_hummm_' || v.code, v.code, v.name, v.address, v.lat, v.lng, 'ACTIVE', 'MAP', NOW()
FROM (VALUES
  ('anchieta', 'Anchieta', 'Estrada do Engenho Novo, 365, Anchieta, Rio de Janeiro - RJ, 21620-241', -22.82675, -43.40544),
  ('araruama', 'Araruama', 'Rodovia Amaral Peixoto, 90111 - LOJA 01 LOJA 02, Coqueiral, Araruama - RJ, 28982-385', -22.86601, -42.30505),
  ('arraialdocabo', 'Arraial do Cabo', 'Avenida Getúlio Vargas, 1, Centro, Arraial do Cabo - RJ, 28930-000', -22.9676, -42.02784),
  ('belfordroxo', 'Belford Roxo', 'Rua Civilização, 99 - Largo da Pian, Vila Entre Rios, Belford Roxo - RJ, 26120-120', -22.74384, -43.40575),
  ('botafogo', 'Botafogo', 'Rua General Polidoro, 58, Botafogo, Rio de Janeiro - RJ, 22280-005', -22.952899, -43.183572),
  ('cabofrio', 'Cabo Frio', 'Rua Henrique Terra, 926 - Rua do Shopping Park Lagos, Portinho, Cabo Frio - RJ, 28915-115', -22.87809, -42.02731),
  ('campogrande', 'Campo Grande', 'Estrada Cachamorra, 151, Campo Grande, Rio de Janeiro - RJ, 23040-150', -22.91569, -43.54991),
  ('caxias', 'Caxias', 'Rua Expedicionário José Amaro, 812, Vila São Luís, Duque de Caxias - RJ, 25065-090', -22.77143, -43.29212),
  ('delcastilho', 'Del Castilho', 'Estrada Adhemar Bebiano, 275 - LOJ 1, Del Castilho, Rio de Janeiro - RJ, 21051-071', -22.87579, -43.26572),
  ('duquedecaxias', 'Duque de Caxias - Santa Cruz da Serra', 'Avenida dos Coqueiros, 41 - Condominio Vitória, Santa Cruz da Serra, Duque de Caxias - RJ, 25260-105', -22.6428, -43.27098),
  ('freguesia', 'Freguesia', 'Estrada do Bananal, 277, Freguesia (Jacarepaguá), Rio de Janeiro - RJ, 22750-012', -22.936902, -43.332955),
  ('guapimirim', 'Guapimirim', 'Rua Alcindo Guanabara, 10, Centro, Guapimirim - RJ, 25946-223', -22.51931, -42.97778),
  ('guaratiba', 'Guaratiba', 'Estrada do Magarça, 5572, Guaratiba, Rio de Janeiro - RJ, 23031-203', -22.96368, -43.61601),
  ('itaborai', 'Itaboraí', 'Avenida Vinte e Dois de Maio, 7192 - Em Frente a Secretaria de Obras, Venda das Pedras, Itaboraí - RJ, 24804-703', -22.74106, -42.84386),
  ('itaguai', 'Itaguaí', 'Rua General Bocaiúva, 100 - 4617, Centro, Itaguaí - RJ, 23815-310', -22.86961, -43.77749),
  ('japeri', 'Japeri', 'Estrada Miguel Pereira, 475 - LOTE 14 QUADRA14, Nova Belém, Japeri - RJ, 26440-050', -22.65154, -43.65823),
  ('mesquita', 'Mesquita', 'Rua Raul, 31 - A, Centro, Mesquita - RJ, 26551-210', -22.78188, -43.42837),
  ('miguelpereira', 'Miguel Pereira', 'Avenida Roberto Silveira, 593, Centro, Miguel Pereira - RJ, 26900-000', -22.45205, -43.46575),
  ('meier', 'Méier', 'Rua Tenente Cerqueira Leite, 16 - Loja, Méier, Rio de Janeiro - RJ, 20735-070', -22.90105, -43.2799),
  ('nilopolis', 'Nilópolis', 'Rua Alberto Teixeira da Cunha, 886, Centro, Nilópolis - RJ, 26510-612', -22.81314, -43.4224),
  ('novaiguacu-cabucu', 'Nova Iguaçu - Cabuçu', 'Avenida Severino Pereira da Silva, 100, Cabuçu, Nova Iguaçu - RJ, 26291-401', -22.77771, -43.54958),
  ('novaiguacu', 'Nova Iguaçu - Da Luz', 'Estrada de Madureira, 2536 - AO LADO DO IAGO FESTAS - MARCO 2, Maria José, Nova Iguaçu - RJ, 26260-045', -22.76048, -43.47839),
  ('km32', 'Nova Iguaçu - KM 32', 'Estrada Rio-São Paulo, S/N - Próx a Cedae, Km 32, Nova Iguaçu - RJ, 26298-566', -22.843851, -43.607861),
  ('ranchonovo', 'Nova Iguaçu - Rancho Novo', 'Rua Ocidental, 41 - QUADRA03 LOTE 1, Rancho Novo, Nova Iguaçu - RJ, 26013-110', -22.747067, -43.439583),
  ('paracambi', 'Paracambi', 'Rua Antonio Malaquias, 141, Lages, Paracambi - RJ, 26600-000', -22.62659, -43.7056),
  ('queimados', 'Queimados', 'Avenida do Tinguá, 190, Centro, Queimados - RJ, 26383-070', -22.713, -43.55794),
  ('realengo', 'Realengo', 'Estrada do Realengo, 51, Realengo, Rio de Janeiro - RJ, 21715-331', -22.87835, -43.44201),
  ('recreio', 'Recreio', 'Rua Coronel João Olintho, 324 - LOJA B, Recreio dos Bandeirantes, Rio de Janeiro - RJ, 22790-170', -23.01255, -43.45541),
  ('riobonito', 'Rio Bonito', 'Avenida Presidente Arthur Bernardes, 240, Centro, Rio Bonito - RJ, 28800-000', -22.7094269, -42.6234086),
  ('saquarema', 'Saquarema', 'Rua Professor Souza, 273, Bacaxá, Saquarema - RJ, 28994-750', -22.89215, -42.47231),
  ('seropedica', 'Seropédica', 'Avenida Ministro Fernando Costa, 1248 - Ao lado do BOB´S SHAKE SEROPEDICA, Centro, Seropédica - RJ, 23894-886', -22.74136, -43.70496),
  ('saojoaodemeriti', 'São João de Meriti', 'Avenida Prefeito José de Amorim, 988 - LOJA A, Jardim Meriti, São João de Meriti - RJ, 25555-201', -22.78017, -43.37211),
  ('saopedrodaaldeia', 'São Pedro da Aldeia', 'Rua José Antônio Alves, 978 - LOJA 1, Estação, São Pedro da Aldeia - RJ, 28941-216', -22.8305, -42.1075),
  ('taquara', 'Taquara', 'Rua Relvado, 177 - Próximo a Praça Salinópolis, rua do mercado Unidos, Taquara, Rio de Janeiro - RJ, 22720-380', -22.91875, -43.38725),
  ('tijuca', 'Tijuca', 'Rua Barão de Mesquita, 663 - C, Andaraí, Rio de Janeiro - RJ, 20540-155', -22.9258, -43.24481),
  ('unamar', 'Unamar', 'Avenida Independência, 2419 - Proximo ao UPA, Samburá (Tamoios), Cabo Frio - RJ, 28926-524', -22.63013, -42.00143),
  ('vassouras', 'Vassouras', 'Rua Otavio Gomes, 269 - LOJA 3, Centro, Vassouras - RJ, 27700-000', -22.40538, -43.66244),
  ('voltaredonda', 'Volta Redonda', 'Rua Senador Pinheiro Machado, 38, Jardim Amália, Volta Redonda - RJ, 27251-410', -22.51027, -44.08166)
) AS v(code, name, address, lat, lng)
WHERE NOT EXISTS (
  SELECT 1 FROM stores s WHERE LOWER(s.code) = LOWER(v.code) OR LOWER(s.name) = LOWER(v.name)
);
