# TRINTINHA

Jogo de equipas em português de Moçambique, pensado para um anfitrião numa tela grande (ou no telemóvel) e cada participante no seu dispositivo. A aplicação tem zero dependências npm de produção; as ilustrações anime originais e o gerador de QR Code são servidos localmente.

## Iniciar localmente (LAN / offline)

```sh
npm start
```

Abre `http://localhost:4173` no computador anfitrião. Para jogar em vários dispositivos, liga-os à mesma rede Wi-Fi: no arranque o servidor lista os endereços IP locais e o lobby da sala gera automaticamente o **QR Code** e o link direto para entrar pelo telemóvel.

## Modos e baralhos

- **Anfitrião flexível:** Ao criar a sala podes ativar ou desativar **"Também vou jogar"** (alterável também no lobby). O anfitrião pode jogar no **telemóvel** via QR/link `#/claim/...` (mantendo o computador só como tabuleiro sem expor cartas) ou no **mesmo ecrã** com cortina de proteção ("Toca para revelar a carta").
- **Baralhos:**
  - **PT-MZ (`deck-mz.json`)** — 60 cartas em português de Moçambique (30 azuis + 30 amarelas), usadas conforme a paridade da casa na trilha (ímpar = azul, par = amarela).
  - **Internacional (`30-seconds-cards.json`)** — 500 cartas originais em inglês (mantido intacto).
- **Regras clássicas:** 1 carta de 5 palavras por ronda, marcáveis em qualquer ordem; mínimo de 2 jogadores por equipa (ou 1 com o **Modo treino**); estado `turnReady` antes de começar os 30s; dado de handicap sorteado no servidor; revanche na mesma sala.

## Publicação na Cloudflare Free (`trintinha.clesio.me`)

O modo Cloudflare usa **Workers + SQLite-backed Durable Objects + Static Assets + WebSocket Hibernation** (zero custo e sem cartão no plano Free; salas sobrevivem a reinícios e o temporizador usa Alarms).

1. **Gerar ficheiros públicos** (copia apenas `index.html`, `style.css`, `app.js`, `qr.js`, `assets/` e `_headers` para `public/`):
   ```sh
   npm run build:public
   ```
2. **DNS de `clesio.me`:** ao adicionar `clesio.me` na Cloudflare e trocar os nameservers na Namecheap, manter `clesio.me` e `www` em modo **DNS Only** (nuvem cinzenta) para preservar o GitHub Pages atual.
3. **Autenticar e publicar:**
   ```sh
   npx wrangler login
   npx wrangler deploy
   ```
4. **Associar domínio:** no painel da Cloudflare (Workers & Pages → `trintinha` → Settings → Domains & Routes), adicionar o *Custom Domain* `trintinha.clesio.me`.

## Validação

```sh
npm run check
npm test
npm run build:public
```

Os testes usam `node:test` nativo do Node.js (zero dependências) e cobrem núcleo puro (`room-core.js`), build de `public/`, privacidade de cartas em SSE, modo anfitrião, validações do lobby, ciclo completo de estados, `toggle-word`, `kick` durante turno, baralhos `mz`/`intl`, TTL de salas e geração de QR Code.

## Notas

No modo local (`npm start`), as salas sincronizam por SSE e vivem em memória com limpeza automática por TTL. No modo Cloudflare (`worker.js`), cada sala corre no seu Durable Object `RoomDO` com persistência SQLite, WebSocket Hibernation (`/api/rooms/:code/ws` com autenticação na 1.ª mensagem, sem credenciais no URL) e Alarms nativos. As sessões são guardadas no `localStorage` sem expor segredos (`hostId`/`playerId`) na barra de endereço.
