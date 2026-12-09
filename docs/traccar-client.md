# Guia do divulgador: rastrear o percurso com o app Traccar Client

O **Traccar Client** é um aplicativo **gratuito** para **iPhone e Android**. Ele manda a localização do celular para o RASTRO **com a tela apagada e o celular no bolso**. O RASTRO só guarda as posições **entre "Iniciar percurso" e "Finalizar percurso"**. Fora disso, o que o app enviar é descartado sem ser gravado.

## 1. Instale o app

- iPhone: [Traccar Client na App Store](https://apps.apple.com/app/traccar-client/id843156974)
- Android: [Traccar Client na Play Store](https://play.google.com/store/apps/details?id=org.traccar.client)

É gratuito e não pede cadastro nem conta.

## 2. Pegue o seu identificador no RASTRO

1. Entre no RASTRO pelo navegador do celular e abra o **Modo campo**.
2. Toque em **Configurar Traccar Client**.
3. Aparecem dois dados com o botão **Copiar**:
   - **Identificador do dispositivo** (12 letras e números, por exemplo `K7M2Q9XA3BHP`)
   - **URL do servidor**: `https://rastro.gestaohummm.com.br/api/gps/osmand`

O identificador funciona como uma senha do seu celular. Ele só aparece uma vez. Se perder ou trocar de celular, toque em **Gerar novo identificador** (o antigo para de funcionar).

A gestão também pode cadastrar o app por você em **Dispositivos › Aparelhos de rastreamento › Cadastrar aparelho** e passar o identificador.

## 3. Configure o app

Abra o Traccar Client e preencha (os nomes podem aparecer em inglês):

| Campo no app | O que colocar |
| --- | --- |
| Identificador do dispositivo (Device identifier) | o identificador que o RASTRO mostrou |
| URL do servidor (Server URL) | `https://rastro.gestaohummm.com.br/api/gps/osmand` |
| Precisão da localização (Location accuracy) | **A mais alta (Highest)** |
| Distância (Distance) | **10** metros |
| Intervalo (Interval) | **10** segundos |
| Ângulo (Angle) | **30** graus |
| Heartbeat parado (Stationary heartbeat) | **60** segundos (ou o padrão) |
| Armazenamento offline (Offline buffering) | **Ligado** (guarda as posições sem internet e manda depois) |
| Wake lock (só Android) | **Ligado** durante o trabalho |

Permissões que o app vai pedir:

- **Localização: "Sempre"** (no iPhone, "Sempre"; no Android, "Permitir o tempo todo") e **localização precisa** ligada.
- **Atividade física / Movimento**: permita (o app usa para saber se você está andando).
- **Android**: em Configurações › Apps › Traccar Client › Bateria, escolha **Sem restrições**. Em Xiaomi, Samsung, Motorola e outros, veja também o site [dontkillmyapp.com](https://dontkillmyapp.com) para o seu modelo.
- **iPhone**: em Ajustes › Traccar Client, deixe **Atualização em segundo plano** ligada.

## 4. No dia da panfletagem

1. No Traccar Client, **ligue o rastreamento** (botão de rastreamento contínuo).
2. No RASTRO, abra o **Modo campo**, escolha **Rastrear com: Traccar Client** e toque em **Iniciar percurso** na campanha. A gestão da loja também pode iniciar o percurso por você na tela da campanha.
3. Pode apagar a tela e guardar o celular. **Não feche o Traccar Client pela lista de apps abertos** (no iPhone isso para o envio).
4. Ao terminar, toque em **Finalizar percurso** no RASTRO. Depois, pode desligar o rastreamento no app.

O Modo campo mostra a **última posição recebida**, quantas posições já entraram e a **bateria do celular**. Se ficar alguns minutos sem receber nada, aparece um aviso.

## Dicas de bateria

- Saia com a bateria acima de 60%. O gasto varia bastante de um celular para outro: faça um teste de 1 hora antes do primeiro dia e veja na tela do RASTRO quanto caiu.
- Desligue o rastreamento no Traccar Client quando não estiver trabalhando. O RASTRO não grava fora do percurso, mas o app continua gastando bateria se ficar ligado.
- Brilho de tela baixo e celular no bolso ajudam mais do que mexer nas configurações do app.
- Se a bateria estiver baixa, mude **Precisão** para **Alta (High)** e **Distância** para **20 m**: o percurso fica um pouco menos detalhado, mas gasta menos.

## Problemas comuns

| O que acontece | O que fazer |
| --- | --- |
| O Modo campo diz "O app ainda não falou com o RASTRO" | Confira o identificador (o final aparece na tela) e a URL, e se o rastreamento está ligado no app. |
| "Sem posições recentes" durante o percurso | Abra o Traccar Client: rastreamento ligado? localização "Sempre"? tem internet? Sem internet as posições chegam depois, sozinhas. |
| Parado num lugar, poucas posições | É normal: parado, o app manda menos posições para economizar bateria. Ao voltar a andar, ele volta a mandar. |
| Troquei de celular | No Modo campo, toque em **Gerar novo identificador** e configure o app no celular novo. |
