# Senhas do Açougue · Megabox Supermercado

Sistema de senhas para o açougue, com várias lojas: o cliente retira a senha no **totem**, a **TV** chama com som, voz e a foto do atendente, o atendente chama a próxima no **balcão** digitando seu código, e o gestor acompanha as lojas em tempo real e os relatórios no **painel do gestor**.

| Tela | Endereço | Quem usa |
| --- | --- | --- |
| Totem | `/totem?chave=CHAVE` (dentro do app Android) | Cliente |
| TV | `/painel?chave=CHAVE` | TV do açougue |
| Balcão | `/balcao?chave=CHAVE` | Atendentes (código de 3 números a cada chamada) |
| Painel do gestor | `/gestor` (ou `/dono`) | Gestor (`SENHA_DONO`): ao vivo, relatórios, operadores e lojas |

Nos momentos sem chamadas, a TV pode passar um **vídeo institucional** (enviado no painel do gestor, aba Lojas), que para sozinho quando uma senha é chamada.

Cada loja tem sua própria chave. Os endereços prontos de cada loja aparecem no painel do gestor, aba **Lojas**.

## Regras da fila

- Duas filas: Normal (N001, N002...) e Preferencial (P001, P002...). A numeração volta para 001 todo dia (horário de Brasília).
- **Chamar próxima** alterna as filas: 2 normais, 1 preferencial (`NORMAIS_POR_PREFERENCIAL`). Se uma fila está vazia, chama a outra.
- Cada loja tem sua fila e numeração. O código do operador vale só na loja dele; 5 códigos errados seguidos bloqueiam o balcão por 1 minuto.
- **Finalizar atendimento** registra o tempo no balcão. Chamar a próxima sem finalizar encerra a senha anterior automaticamente.
- **Cliente ausente** marca a senha como ausente. Senhas que ficam esperando até o fim do dia viram desistência.
- Todo o histórico fica guardado no banco para os relatórios (por loja, por operador, por dia e por horário, e planilha para Excel).

## Rodar no computador (para testar)

Precisa de Node.js 20+ e PostgreSQL.

```bash
cp .env.example .env   # ajuste as senhas
npm install
export $(cat .env | xargs) && npm start
# abra http://localhost:3000
```

Testes automáticos: `npm test` (usa o banco de `DATABASE_URL`).

## Colocar na internet (Render)

1. Crie uma conta em [render.com](https://render.com) e escolha **New > Blueprint**, apontando para este repositório. O arquivo `render.yaml` cria o servidor e o banco.
2. Preencha `SENHA_DONO` quando o Render pedir. A `CHAVE_LOJA` (chave da primeira loja) é gerada sozinha.
3. Entre em `/gestor` para cadastrar lojas e operadores. As chaves de cada loja ficam na aba **Lojas**.
4. O endereço fica parecido com `https://senhas-acougue.onrender.com`.

Qualquer outra hospedagem com Node.js e PostgreSQL também serve: basta definir as variáveis do `.env.example`.

## Totem (Android + Epson TM-T20X por USB)

O app fica em `android/`. A cada envio para o GitHub, a aba **Actions > App Android (totem e TV)** gera o APK (`app-senhas-apk`). O mesmo APK serve para o totem, a TV e o tablet do balcão.

1. Instale o APK no totem (permita "fontes desconhecidas").
2. Ligue a TM-T20X no USB do totem. Quando o Android perguntar, abra com **Senhas Açougue** e marque "usar sempre".
3. Na primeira abertura, escolha **Totem**, confira o endereço do sistema (já vem preenchido com `https://senhas-acougue.onrender.com`), informe a chave da loja e toque em **Imprimir teste**.
4. Em *Configurações > Tela inicial*, escolha **Senhas Açougue** para o app abrir sozinho ao ligar.
5. Para voltar à configuração depois: toque **7 vezes seguidas no canto superior esquerdo** e digite a senha do painel do gestor.

O app imprime direto pelo cabo USB em ESC/POS (sem driver): logo, "AÇOUGUE", a senha em letra grande, data, hora e corte do papel.

## Painel (TV Android)

Use o mesmo APK do totem (não precisa de Fully Kiosk nem de outro navegador).

1. Instale o APK na TV (pelo pendrive, com um gerenciador de arquivos, ou pelo app *Send Files to TV*). Permita "fontes desconhecidas".
2. Abra **Senhas Açougue**, escolha **TV (painel de chamada)**, confira o endereço do sistema (já vem preenchido), informe a chave da loja e clique em **Salvar**.
3. Clique em **Liberar abrir sozinho ao ligar** e ative *Sobrepor a outros apps* para o app abrir quando a TV ligar.
4. **TV em pé (vertical):** na mesma configuração, em *Posição da TV*, escolha **Em pé (girar à direita)** ou **Em pé (girar à esquerda)**, conforme o lado em que a TV foi pendurada. A tela muda para o layout vertical. Num navegador comum, use `?girar=90` ou `?girar=270` no endereço do painel.
5. Para voltar à configuração: aperte **VOLTAR 5 vezes seguidas** no controle remoto (ou o botão MENU, se houver).
6. A voz usa o leitor de texto do Android: confira se a voz em português está instalada em *Configurações > Idioma > Saída de texto para fala*.

## Tablet do operador (balcão travado)

Use o mesmo APK. O tablet fica preso na tela do balcão, com uma calculadora embutida (botão **Calculadora**), e o operador não consegue abrir outros apps.

1. Nas configurações do tablet, ative **Fixar app** (em *Segurança*; o nome varia por marca) e a opção **Pedir PIN/padrão antes de liberar**. Defina um PIN de bloqueio de tela que só o gestor saiba.
2. Instale o APK, abra **Senhas Açougue**, escolha **Balcão (tablet do operador)**, informe a chave da loja e toque em **Salvar**. Confirme "Fixar app" quando o Android perguntar.
3. Toque em **Liberar abrir sozinho ao ligar** e ative *Sobrepor a outros apps*.
4. Para voltar à configuração: toque **7 vezes seguidas no canto superior esquerdo** e digite a senha do painel do gestor. Para soltar o tablet de vez, use **Sair do app** na configuração (ou o gesto de desafixar do Android, que pede o PIN).

No navegador comum, o balcão continua em `/balcao` com a mesma calculadora.

## Variáveis de ambiente

Veja `.env.example`.
