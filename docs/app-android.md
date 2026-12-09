# App Android do RASTRO

O app é uma "casca" leve: abre a tela de **nome + código da loja** do site (`/c`). Com o código certo, o percurso começa e o app liga um serviço do Android que continua registrando a localização com a tela apagada. Quando o código vence (ou a loja finaliza), o serviço para o GPS sozinho e o app volta para a tela do código. O divulgador não tem login (ver [traccar-client.md](traccar-client.md)). A notificação "RASTRO · Registrando o seu percurso" fica visível o tempo todo enquanto rastreia.

## Como o divulgador recebe o app

1. O gerente manda o **link da loja** e o **código do dia** pelo WhatsApp (Painel da loja › Divulgadores: link e código).
2. No Android, o link oferece **Baixar o app do RASTRO**. O divulgador abre o arquivo `rastro.apk` e toca em **Instalar** (se pedir, ativa **Permitir desta fonte**).
3. Abre o RASTRO, digita **nome** e **código**. O percurso começa.
4. Permite **localização** (de preferência "o tempo todo") e **notificações**; se aparecer o aviso de bateria, toca em **Permitir uso sem restrição de bateria**.
5. Para terminar, abre o app e toca em **Finalizar percurso**.

## Como o APK é gerado

- Arquivo: `.github/workflows/android.yml`. Roda sozinho quando algo muda na pasta `android/` na branch principal, ou manualmente em GitHub › Actions › "App Android (APK)" › **Run workflow**.
- Publica uma *Release* `app-v1.0.N` com `rastro.apk` e o arquivo de conferência `rastro.apk.sha256`.
- O link `https://rastro.gestaohummm.com.br/app/rastro.apk` sempre leva à versão mais nova (pode ser trocado pela variável `ANDROID_APK_URL` no `.env`, se um dia o APK ficar em outro lugar).

## Chave de assinatura (fazer uma vez)

Sem a chave, o GitHub assina com uma chave de teste: o app funciona, mas **cada nova versão pode exigir desinstalar a anterior**. Para as atualizações instalarem por cima, crie uma chave fixa:

1. Num computador com Java instalado, rode:
   `keytool -genkeypair -v -keystore rastro.jks -alias rastro -keyalg RSA -keysize 2048 -validity 10000`
   (anote a senha que você escolher; guarde o arquivo `rastro.jks` em local seguro — se perder, o app precisa ser reinstalado em todos os celulares).
2. Transforme o arquivo em texto: `base64 -w0 rastro.jks > rastro.jks.txt` (no Mac: `base64 -i rastro.jks -o rastro.jks.txt`).
3. No GitHub, em **2MDevs/Rastro › Settings › Secrets and variables › Actions › New repository secret**, crie:
   - `RASTRO_KEYSTORE_BASE64` = conteúdo do `rastro.jks.txt`
   - `RASTRO_KEYSTORE_PASSWORD` = a senha da chave
   - `RASTRO_KEY_ALIAS` = `rastro`
   - `RASTRO_KEY_PASSWORD` = a senha da chave (a mesma, se você não escolheu outra)
4. Rode o workflow de novo (Actions › "App Android (APK)" › Run workflow).

Nunca envie a chave ou as senhas por chat ou e-mail.

## Detalhes técnicos

- Pacote `br.com.gestaohummm.rastro`, Android 8.0 ou mais novo (minSdk 26), sem bibliotecas externas.
- GPS: a cada 3 s ou 4 m, guardado numa fila SQLite e enviado em lotes de até 200 pontos a cada 10 s para `POST /api/field/points`, com o acesso aberto pelo código (cookie `rastro_campo`). Se a resposta trouxer `stop: true` (código vencido ou finalizado), o GPS para.
- Ao encerrar, o GPS para na hora e o serviço continua só enviando o que faltou; depois se desliga.
- Ponte com o site: `window.RastroApp` (`info`, `start`, `startUntil` (para sozinho no vencimento do código), `stop`, `status`, `openAppSettings`, `openLocationSettings`, `requestBatteryExemption`).
- Endereço do site embutido no app: variável `RASTRO_BASE_URL` no build (padrão `https://rastro.gestaohummm.com.br`).

## iPhone

Não há APK para iPhone. No iPhone, o divulgador usa o app gratuito **Traccar Client** (sem conta) e o link da loja no Safari: ver [traccar-client.md](traccar-client.md).
