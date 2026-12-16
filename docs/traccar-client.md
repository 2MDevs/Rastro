# Guia do divulgador: link da loja e código

O divulgador **não tem login**. A loja manda **um link** (sempre o mesmo para a loja) e, no dia, **um código de 6 números**. Com **nome + código**, o percurso começa. Ele termina quando o divulgador toca em **Finalizar percurso**, quando a loja finaliza ou quando o **código vence**. Depois disso nada mais é registrado e o celular volta para a tela de nome e código.

## Para o gerente da loja

1. No **Painel da loja**, quadro **Divulgadores: link e código**, toque em **Gerar código**.
2. Escolha a **campanha** (só aparecem campanhas ativas) e **por quanto tempo vale** (1 a 12 horas, padrão 8).
3. Toque em **Enviar pelo WhatsApp**: vai o link da loja e o código. O mesmo código serve para a equipe toda; cada um digita o próprio nome.
4. No mesmo quadro aparece quem está em percurso agora (posições, última posição, bateria no iPhone), com o botão **Finalizar**. O **X** ao lado do código cancela o código e finaliza quem estiver usando.

Lojas sem gerente: a Matriz abre o Painel da loja e faz o mesmo.

## Android: app do RASTRO

1. Abra o link da loja no celular e toque em **Baixar o app do RASTRO**. Abra o arquivo `rastro.apk` e toque em **Instalar** (se pedir, ative **Permitir desta fonte**).
2. Abra o app. Ele só tem uma tela: **seu nome** e **código da loja**.
3. Permita a **localização "o tempo todo"** e as **notificações**. Se aparecer o aviso de bateria, toque em **Permitir uso sem restrição de bateria**.
4. Pode apagar a tela e guardar o celular. Para terminar, abra o app e toque em **Finalizar percurso**.

Quem tinha a versão antiga do app (com e-mail e senha) precisa **baixar e instalar de novo** pelo link da loja.

## iPhone: app gratuito Traccar Client

O Traccar Client é gratuito e **não pede cadastro nem conta**.

1. Instale o **Traccar Client** na App Store: <https://apps.apple.com/app/traccar-client/id843156974>
2. Abra o **link da loja no Safari**, digite **seu nome** e o **código da loja** e toque em **Começar percurso**.
3. Na primeira vez, toque em **Configurar o Traccar Client**. O botão abre o app já preenchido (endereço do servidor, identificador do celular e as configurações recomendadas). Funciona no Traccar Client 9.6 ou mais novo. Se não abrir, a página mostra os dois dados para preencher à mão.
4. No Traccar Client, permita a localização **"Sempre"** e **ligue o rastreamento**.
5. Para terminar, volte à página do link e toque em **Finalizar percurso**. Depois pode desligar o rastreamento no app.

Nos outros dias: abra o link, digite nome e o código novo. Não precisa configurar o app de novo (o Safari lembra o identificador deste iPhone). Se limpar os dados do Safari, a página pede para configurar de novo.

Configurações recomendadas (já vão no botão): precisão **mais alta (Highest)**, distância **10 m**, intervalo **10 s**, ângulo **30°**, armazenamento offline **ligado**.

## Dicas de bateria

- Saia com a bateria acima de 60%. O gasto varia de um celular para outro: faça um teste de 1 hora antes do primeiro dia.
- No iPhone, desligue o rastreamento no Traccar Client quando terminar. O RASTRO não grava fora do percurso, mas o app continua gastando bateria se ficar ligado.
- No Android, o app para o GPS sozinho quando o percurso termina.
- Brilho baixo e celular no bolso ajudam mais do que mexer nas configurações.

## Problemas comuns

| O que acontece | O que fazer |
| --- | --- |
| "Código inválido ou vencido" | Peça o código do dia para a loja. Códigos vencem no horário que a loja escolheu. |
| O app voltou para a tela do código | O código venceu ou a loja finalizou o percurso. Peça um código novo. |
| "Sem posições recentes" | Confira se a localização está ligada e liberada "o tempo todo"/"Sempre" e se há internet. Sem internet, as posições chegam depois. No iPhone, confira se o rastreamento está ligado no Traccar Client. |
| Parado num lugar, poucas posições | Normal: parado, o celular manda menos posições para economizar bateria. |

## Detalhes técnicos

- Link da loja: `https://rastro.gestaohummm.com.br/l/<código-da-loja>`. Tela do app Android: `/c`.
- API sem login: `POST /api/field/redeem` (nome + código), `GET /api/field/me`, `POST /api/field/points` (app Android), `POST /api/field/finish`. O acesso fica num cookie (`rastro_campo`) que vale até 24 horas depois do vencimento, para o app mandar o que ficou guardado sem internet. Pontos capturados depois do fim são descartados.
- Gestão: `GET/POST /api/field-codes`, `POST /api/field-codes/{id}/revoke`, `POST /api/field-codes/passes/{id}/end`.
- iPhone: as posições chegam pelo Traccar Client em `/api/gps/osmand` e entram no percurso aberto pelo código (ver [integracao-gps.md](integracao-gps.md)). Link de configuração: `org.traccar.client://config?url=...&id=...&accuracy=highest&distance=10&interval=10&buffer=true`.
- Cada nome vira um divulgador da loja (perfil Divulgador, sem e-mail e sem senha). O mesmo nome na mesma loja é a mesma pessoa nos relatórios.
