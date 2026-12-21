# TRINTINHA

Jogo de equipas em português de Moçambique, pensado para um anfitrião numa tela grande (ou no telemóvel) e cada participante no seu dispositivo. A aplicação usa Node.js sem dependências npm externas; as ilustrações anime originais e o gerador de QR Code são servidos localmente.

## Iniciar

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

## Validação

```sh
npm run check
npm test
```

Os testes usam `node:test` nativo do Node.js (zero dependências) e cobrem privacidade de cartas em SSE, modo anfitrião, validações do lobby, ciclo completo de estados, `toggle-word`, `kick` durante turno, baralhos `mz`/`intl`, TTL de salas e geração de QR Code.

## Notas

As salas sincronizam em tempo real através de eventos do servidor (SSE). O estado existe em memória com limpeza automática por TTL (salas terminadas e salas inativas). As sessões são guardadas no `localStorage` sem expor segredos (`hostId`/`playerId`) na barra de endereço.
