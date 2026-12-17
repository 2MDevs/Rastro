# Notas de versão — RASTRO

As notas de cada atualização aparecem dentro do sistema (Sistema › Artefatos da plataforma › Notas de versão), a partir das descrições dos Pull Requests aplicados.

## Versão 0.1.0 — primeira versão (Pull Request inicial)

- Fundação: login com senha e código por e-mail (2FA), dispositivo confiável por 30 dias, bloqueio por inatividade com PIN, perfis e isolamento por loja verificados no servidor, auditoria encadeada por SHA-256.
- Operação geográfica: lojas com localização, territórios por raio ou perímetro desenhado, pontos de interesse, campanhas com responsáveis, situação e histórico.
- Planejamento de ruas: busca das ruas do OpenStreetMap dentro do território e escolha das ruas anunciadas.
- Rastreamento: Modo campo no navegador (com fila sem internet), sessões sem duplicidade, pontos recusados guardados com motivo, acompanhamento ao vivo.
- Análise: percurso sem ligar falhas de sinal, cobertura estimada (metodologia v1), painel Matriz e da loja, relatórios com exportação CSV.
- Infraestrutura: telas Sistema, Integração, Auditoria, Dispositivos e Segurança da conta; chaves de API, webhooks e botão "Atualizar sistema" com volta automática.

## Gestor da franquia e Painel da loja

- Novo perfil **Gestor da franquia**, cadastrado pelo Administrador: vê todas as lojas e todos os percursos, cadastra lojas e as pessoas de cada loja.
- Novo **Painel da loja**, com mapa, indicadores e pessoas da loja.
- **Localização da loja pelo GPS**, registrada de dentro da loja, com orientação na tela, conferência no mapa e precisão mínima.

## App Android do RASTRO (rastreamento em segundo plano)

- Novo **aplicativo Android** para o divulgador: abre o Modo campo, e depois de tocar em **Iniciar** registra o percurso **com a tela apagada e o celular no bolso** (serviço do Android com notificação fixa enquanto rastreia).
- Sem internet, os pontos ficam guardados no celular e são enviados sozinhos quando a conexão volta, inclusive depois de encerrar.
- Avisos no próprio app quando falta permissão de localização, o GPS está desligado ou a economia de bateria pode pausar o GPS, com botões para corrigir.
- Nova página pública **/app** (sem login) com o botão de download e o passo a passo de instalação.
- Botões **Enviar app** (na lista de usuários e nas pessoas da loja) e **Compartilhar app** no Painel da loja: abrem o compartilhamento do celular ou o WhatsApp com o link pronto.
- No navegador de celulares Android, o Modo campo agora sugere instalar o app.
- O APK é gerado automaticamente pelo GitHub a cada atualização da pasta do app e fica sempre no mesmo link: `https://rastro.gestaohummm.com.br/app/rastro.apk`.

## Login, Integração e atualização automática

- Enquanto o e-mail (SMTP) não estiver configurado, **todas as pessoas entram só com a senha** (antes, só o TI entrava e os outros viam "O RASTRO ainda está sendo configurado"). Depois que o e-mail é configurado e testado, o código por e-mail volta a valer para todos.
- A tela **Integração** não pede mais a senha de novo (continua exclusiva do Desenvolvedor). O botão "Atualizar" também não pede senha.
- **Atualização automática**: o sistema confere o GitHub a cada 30 segundos e, quando há versão nova na main (merge de um Pull Request), se atualiza sozinho, com a mesma volta automática se algo falhar. Para desligar: `AUTO_UPDATE=false` no `.env`.
- Depois da atualização, **as telas abertas recarregam sozinhas** e mostram o aviso "O RASTRO foi atualizado". Durante um rastreamento pelo navegador, a tela espera o rastreamento terminar.

## Percurso em roxo no Mapa e no Painel da loja

- O percurso do divulgador agora aparece como uma **linha roxa grossa** (com contorno) do início ao fim do rastreamento, destacando as ruas por onde ele passou.
- **Painel da loja** passou a mostrar os percursos da loja (últimos 30 dias) e quem está em campo agora.
- **Mapa**: já abre com todas as lojas do perfil marcadas (antes, na Matriz, nada aparecia até escolher uma loja) e a linha vai sendo desenhada **ao vivo** enquanto o divulgador anda.
- Correção: percursos iniciados depois das 21h (horário de Brasília) não entravam no filtro "até hoje", porque o banco comparava as datas em UTC. Agora os filtros por dia usam o horário de Brasília (`APP_TIMEZONE` no `.env` para trocar).
- Nova configuração em Integração: **precisão mínima do GPS para desenhar o percurso** (padrão 65 m). A cobertura das ruas continua usando a regra mais rigorosa (30 m).

## Versão para celular

- **Barra de atalhos embaixo** no celular (Painel, Mapa, Percursos, Campanhas e "Mais"; para o divulgador, Campo e Percursos). O "Mais" abre o menu completo em blocos, com o nome da pessoa e o botão Sair.
- **Tabelas viram cartões** no celular (Percursos, Campanhas, Unidades, Usuários, Auditoria...): cada informação aparece com o nome ao lado, sem precisar arrastar para o lado.
- **Mapa no celular**: abre limpo, ocupando a tela; "Camadas e filtros" sobe de baixo e o botão "Ver mapa" fecha. Resumo da loja compacto no topo.
- Filtros de período mais compactos (datas lado a lado), indicadores sem cortar texto, mapas com altura proporcional à tela, janelas que rolam quando o conteúdo é grande e respeito ao entalhe e à barra de gestos do celular.
- Campos com letra de 16 px no celular, para o iPhone não dar zoom ao tocar.

## Mapa abrindo mais rápido

- O mapa abre **já na região da loja** (ou na última região vista no aparelho), em vez de abrir no Brasil inteiro e depois "voar" até a rua — antes ele baixava o mapa duas vezes.
- A configuração do mapa fica guardada no aparelho: o mapa começa a carregar na hora, sem esperar o servidor.
- **Os blocos do mapa ficam guardados no celular/computador** (até cerca de 4.000 blocos): da segunda vez em diante, a região já vista abre quase instantânea, inclusive no app.
- A conexão com o servidor do mapa é aberta antes de precisar dele, e o código do mapa é baixado em segundo plano logo que o RASTRO abre.
- No Painel, o mapa não espera mais os números do painel para aparecer.
- Em celulares com tela de alta densidade, o mapa desenha com até 2× de resolução (mais leve, sem diferença visível).

## Percurso sem cortes nas falhas de sinal

- Onde o GPS perdeu o sinal (túnel, viaduto, prédios altos), o mapa agora **liga o percurso pelo caminho mais provável nas ruas**, em linha roxa **tracejada** (estimado). Antes ficava um buraco.
- Parado no mesmo lugar por muito tempo não corta mais a linha.
- O detalhe do percurso explica quantos trechos ficaram sem sinal. Trechos estimados não contam na distância nem na cobertura.
- Novas configurações em Integração: distância e tempo máximos para ligar trechos sem sinal (padrão 3 km e 30 min).

## Cores por passagens, visão da loja e Administração só para o administrador

**Percurso em mapa de calor**
- O percurso agora muda de cor conforme quantas vezes o trecho foi percorrido: **1 vez amarelo**, 2 vezes âmbar, 3 laranja, 4 vermelho e **5 ou mais vermelho escuro**. Ida e volta pela mesma rua contam 2; percursos de pessoas diferentes na mesma rua também somam.
- No Mapa e no Painel da loja a contagem soma todos os percursos mostrados (período e lojas escolhidos); no detalhe de um percurso, conta só aquele percurso.
- Contorno escuro para o amarelo aparecer sobre as ruas do mapa. Trechos sem sinal de GPS ficam em cinza tracejado. Posição em campo agora em azul.

**Painel Matriz e visão da loja**
- No Painel Matriz (Administrador, Diretor, Gestor) não aparecem mais as telas de loja: Modo campo, Percursos e Territórios.
- Ao abrir uma loja, o RASTRO entra na **visão da loja**: o menu mostra só Painel da loja, Mapa, Campanhas, Percursos, Territórios e Relatórios daquela loja, e somem Painel Matriz, Unidades e Administração — como se estivesse com o login da loja. O servidor também restringe as consultas a ela. "Voltar ao Painel Matriz" sai da visão.
- Tela Unidades sem rolagem lateral: menos colunas, informações agrupadas.

**Administração só para o Administrador**
- Diretor e Gestor da franquia não acessam mais a Administração (Usuários, Dispositivos, Auditoria, Sistema, chaves de API) e não conseguem alterar, bloquear ou ver administradores.
- Eles continuam cadastrando gerente e divulgadores pelo Painel da loja.
- "Segurança da conta" passou para uma seção "Conta", disponível para todos.

## Ruas neutras no modo claro

- No modo claro, as ruas do mapa gratuito eram amarelas e laranja e se confundiam com o percurso. Agora ficam em cinza claro e branco com contorno cinza (como no modo escuro); parques, água e nomes continuam iguais.

## Localização da loja por coordenadas

- No cadastro da loja, a busca por endereço foi trocada por um campo para **colar as coordenadas do Google Maps** (ex.: `-22.843600, -43.607825`). Ao colar, o marcador já vai para o local exato no mapa.
- Aceita também o formato em graus (`22°50'37.0"S 43°36'28.2"W`), vírgula como decimal e o link do Google Maps.
- O botão "Usar minha localização atual (estou na loja)" e o "Marcar no mapa" continuam.

## Instalar no iPhone (tela de início)

- No **iPhone/iPad** (Safari), aparece um aviso com o passo a passo para instalar o RASTRO pela **tela de início** (Compartilhar → Adicionar à Tela de Início). Some quando já está instalado; "Agora não" esconde por 7 dias. Se o link abriu dentro do WhatsApp ou Instagram, orienta abrir no Safari.
- A página **/app** mostra a instalação certa para cada celular: APK no Android, tela de início no iPhone.
- No **Android** o navegador não oferece mais instalar pelo navegador: o app oficial é o APK.
- Limitação do iPhone: o iOS pausa o GPS quando a tela apaga, então o divulgador deve manter a tela do RASTRO aberta durante o rastreamento.

## Divulgador consegue entrar depois de criar a senha

- Ao criar a senha pelo link do e-mail, a pessoa **já entra** no RASTRO (o link chegou no e-mail dela, o que vale como o código de verificação).
- A tela de criar senha mostra o **e-mail exato** que deve ser usado para entrar.
- Campos de e-mail e senha não deixam mais o teclado do celular colocar **letra maiúscula automática** nem **corrigir** a palavra (isso trocava a senha sem a pessoa perceber, principalmente ao tocar em "mostrar senha").
- **Espaço no começo ou no fim** da senha (comum com o teclado do celular) é ignorado.
- Código por e-mail: se a pessoa sair para o e-mail ver o código e a tela recarregar ao voltar, ela continua no mesmo código (antes voltava para o login e o código mudava).
- No celular, "Confiar neste dispositivo por 30 dias" já vem marcado, para não pedir o código toda vez.

## Rastreamento pelo app gratuito Traccar Client (iPhone e Android)

- O divulgador pode rastrear pelo **Traccar Client**, app gratuito da App Store e da Play Store, que envia o GPS **com a tela apagada**, inclusive no **iPhone**.
- No **Modo campo**, o botão **Configurar Traccar Client** gera o identificador do celular e mostra a URL do servidor, com botões de copiar. Depois é só escolher **Rastrear com: Traccar Client** e tocar em **Iniciar percurso** / **Finalizar percurso**.
- O RASTRO **só grava as posições entre Iniciar e Finalizar percurso**. O que o app enviar fora disso é descartado sem gravar.
- Na tela da campanha (aba Percursos), a gestão vê o Traccar Client de cada responsável, com último contato e bateria, e pode **iniciar e finalizar o percurso** pela pessoa.
- A posição aparece **ao vivo no mapa** como nos outros rastreamentos. Posições guardadas sem internet entram no percurso certo quando chegam.
- Em Dispositivos, a administração pode cadastrar um Traccar Client para alguém e gerar um novo identificador.
- Guia do divulgador: `docs/traccar-client.md`.

## Divulgador sem login: link e código da loja

- **O divulgador não tem mais login.** Só gerentes e gestores têm conta. Contas antigas de divulgador deixam de entrar, mas os percursos e relatórios continuam.
- Cada loja tem um **link fixo** (`/l/<loja>`). No **Painel da loja**, o gerente (ou a Matriz) toca em **Gerar código**, escolhe a campanha e a validade (padrão 8 horas) e envia link e código pelo WhatsApp.
- **Android**: o link baixa o app do RASTRO, que agora tem uma tela só (**nome + código**). O percurso começa sozinho e termina em **Finalizar percurso** ou quando o código vence; aí o GPS para e o app volta para a tela do código. **É preciso instalar a versão nova do app.**
- **iPhone**: o divulgador instala o **Traccar Client** (gratuito, sem conta), digita nome e código na página do link e toca em **Configurar o Traccar Client**, que abre o app já configurado (só na primeira vez).
- O quadro do Painel da loja mostra quem está em percurso agora, com botão para finalizar, e permite cancelar um código.
- Cada nome digitado vira um divulgador da loja (sem e-mail e sem senha); o mesmo nome na mesma loja é a mesma pessoa nos relatórios.


## Revisão de experiência (UX)

**Percurso de quem fica parado**
- Parado no lugar (principalmente dentro de lojas e prédios), o GPS "dança" em volta da pessoa e o mapa desenhava um rabisco amarelo e vermelho, somando distância e passagens que não existiram. Agora movimentos menores que 15 m (ou que 1,5× a precisão do GPS naquele ponto) não viram linha, e só conta como andar quando 3 pontos seguidos se afastam para o mesmo lado.
- Vale também para percursos antigos (o desenho é recalculado ao abrir). Em simulação: 30 minutos parado com o GPS espalhando ~20 m caíram de cerca de 15 km de rabisco para 0 m; andando, a distância continua a real (±10%).
- Configurável em Integração: "Ignorar movimentos menores que (metros)". 0 desliga.

**Celular**
- Painel da loja (e outras telas com colunas) não fica mais cortado à direita no celular: o conteúdo passava da largura da tela.
- A janela das telas guarda o tamanho; se a tela do aparelho mudar (girar o celular, sair da tela cheia, outro monitor), ela volta a caber na tela em vez de ficar minúscula ou maior que a tela.
- Barra de números do topo mostra o nome de cada número também no celular, e o botão "Em campo" diz o que conta.
- Os créditos do mapa não ficam mais embaixo do botão amarelo "Cadastrar loja".
- Página do código do divulgador aberta no navegador do Android agora manda baixar o app (antes falava de iPhone).

**Login**
- O formulário aparece na hora; o mapa do fundo carrega por trás (antes a tela "Carregando o mapa…" escondia o login por até 10 segundos).

**Mapa da Matriz**
- Com a rede inteira na tela, os nomes das lojas se amontoavam; longe, aparecem só os pinos (o nome aparece ao passar o mouse e volta ao aproximar).
- Indicador "Km percorridos" virou "Percorrido" (o valor vem em m ou km). "Panfletos entregues", que ainda não é registrado, saiu do padrão da barra e foi trocado por "Em campo agora" (quem já escolheu os indicadores mantém a escolha).

**Unidades, campanhas e percursos**
- Unidades: busca por nome, código ou endereço (com mais de 6 lojas) e textos sem "(s)": "1 campanha ativa", "3 territórios".
- Campanha: "Cancelar campanha" (definitivo) ficou por último e discreto, longe de Pausar e Concluir. Sem ruas planejadas, a cobertura diz isso e explica como medir.
- Percurso de quem ficou parado: aviso explicando que o celular ficou no mesmo lugar e por que não há linha no mapa.
- Painel da loja: "1 percurso", cobertura "Não medida" no lugar de "Sem cálculo", e histórico de códigos com frase completa.

**Botões e toques**
- Em tela de toque, botões, campos e ícones têm no mínimo 44 px (tamanho recomendado para o dedo); no computador o visual não muda. Fechar aba e Nova aba, que tinham 24–28 px, entram na regra.
- Foco do teclado visível (contorno amarelo) em tudo que é clicável, e o botão "afunda" de leve ao tocar.
- Filtros de Percursos, Relatórios e Painel no celular: o período fica numa linha só dele (antes as datas e os botões 7/30/90 dias ficavam espremidos ao lado das listas).
- Usuários: Editar e Redefinir senha primeiro; Bloquear por último e em vermelho; Liberar em verde.
- "Tentar de novo" das mensagens de erro virou um botão de verdade (era um link pequeno).
- Código do divulgador: "Começar percurso" fica sempre ativo e, ao tocar, diz no campo o que falta (antes ficava apagado sem explicar).
- Tela bloqueada: botão para ver o que digitou (evita gastar tentativas), "Esqueci a senha/PIN" que já abre a recuperação com o e-mail preenchido e "Sair" com área de toque maior.

### Celular com cara de aplicativo (Painel Matriz)
- No celular, a Matriz não usa mais janelas e abas: cada tela ocupa a tela inteira, como um aplicativo.
- Embaixo fica uma barra flutuante, sem faixa de fundo (a tela rola por baixo dela), com os 4 atalhos mais usados (Início com o mapa da rede, Lojas, Campanhas, Relatórios) e, ao lado, um botão redondo **+**: ele abre um painel com todas as outras telas e a Administração, e vira **×** para fechar.
- Em cima ficam o nome da tela, a seta de voltar (nas telas de detalhe), o sino de avisos e o menu **⋮** com a conta: Segurança da conta, tema claro/escuro, voltar ao Painel Matriz (na visão de uma loja) e Sair.
- O botão **voltar do celular** agora funciona: volta para a tela anterior, fecha o menu aberto e, a partir de qualquer atalho, volta para o mapa antes de sair.
- No computador nada muda: continua a área de trabalho com janelas e abas.

## Percurso de ônibus/carro sem falhas no mapa

- O desenho do percurso no mapa liga os pontos de quem anda de ônibus ou carro (até 130 km/h, ajustável em Sistema › Cobertura: "Velocidade máxima para desenhar o percurso no mapa"). Antes, pontos acima de 60 km/h eram tratados como erro de sinal e o trecho virava pedacinhos.
- A cobertura continua estrita: deslocamento de veículo não conta como rua panfletada.
- O acesso do divulgador sem login vale até 24 horas depois do vencimento do código, para o app Android enviar os pontos guardados sem internet.

## Tipo de divulgador, velocidade do percurso e ruas em sequência

- **Tipo de divulgação**: a pé (panfletos) ou carro de som. A loja escolhe ao gerar o código (ou ao iniciar o percurso pelo Traccar Client) e o tipo fica gravado no percurso. A gestão pode corrigir na tela do percurso. O percurso do carro de som conta na cobertura das ruas com os limites de velocidade de carro.
- **Velocidade do percurso**: média em movimento, máxima, tempo em movimento e parado, e o tempo em cada faixa (parado, até 10, 10 a 20, 20 a 30, 30 a 50 e acima de 50 km/h). No mapa, o percurso continua amarelo, com pontinhos separando cada trecho de velocidade e a velocidade média escrita no meio de cada trecho (pela distância). Pedaços por rua e velocidade ficam na tabela `session_track_pieces`.
- **Onde acelerou e onde desacelerou**: lista em ordem, com horário, velocidade média, distância e rua de cada mudança.
- **Ruas em sequência**: Rua das Rosas → Rua das Flores → ..., com horário, distância e velocidade em cada rua (nomes do OpenStreetMap).
- Tudo fica gravado no banco (tabelas `session_speed_runs` e `session_street_visits`, e o resumo em `tracking_sessions`) e pode ser baixado em CSV.

## Perfil Franqueado

- Novo perfil **Franqueado**, para quem é dono de uma ou várias lojas: o Administrador cadastra e marca as lojas dele.
- O franqueado usa a mesma área de trabalho da Matriz (mapa, janelas com abas, filtragem), mas enxerga só as próprias lojas.
- Cadastra e vincula gerentes e divulgadores apenas nas lojas dele.

## Mapa de navegação do carro de som, com aviso de saída da área

- Na tela do percurso (app Android e página do iPhone), o botão **Abrir mapa de navegação** mostra o mapa em tela cheia seguindo o carro, inclinado e virado para onde ele vai (estilo GPS de carro), com a área da campanha, as ruas anunciadas, a loja, o caminho já feito e a velocidade atual. A tela fica ligada enquanto o mapa está aberto.
- **Saiu da área** (mais de 30 m fora da borda, em 2 leituras seguidas): aviso vermelho, som e voz ("você saiu da área da campanha") com o mapa aberto. No **app Android**, o aviso vem também como notificação com som e vibração **mesmo com a tela apagada**, e avisa de novo quando volta. No iPhone (Traccar Client), o aviso só funciona com o mapa aberto, por limite do iPhone.
- O aviso com a tela apagada precisa da versão nova do app Android (baixar de novo pelo link da loja).
