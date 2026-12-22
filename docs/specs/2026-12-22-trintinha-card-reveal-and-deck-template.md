# Plano: Tempo inicia ao abrir a carta + Modelo JSON de cartas para GitHub

## Contexto e objectivo
1. **Tempo inicia ao abrir a carta:** hoje, o botão diz "Começar 30s" e, quando o anfitrião também joga (`hostPlays`), o relógio arranca antes de a carta ser revelada (ficando presa atrás da cortina `curtain-card`). O tempo deve arrancar **no exato momento em que quem descreve abre a carta**, sem clique duplo.
2. **Modelo JSON de cartas no GitHub:** facilitar a adição de novas cartas por qualquer pessoa no repositório `ClesioJuma/trintinha`, com um template pronto a copiar, JSON Schema e validação automática via `npm run validate:decks`.

---

## Contratos

### 1. Fluxo de abertura da carta (Frontend `app.js`, sem alterar backend)
- Em `turnReady`, quando `isHostDescriber` (anfitrião-jogador) ou `room.isActivePlayer` (telemóvel):
  - Mostrar uma carta fechada/pronta com CTA principal **"Abrir carta (inicia 30s)"** (`data-action="turn-start"`).
  - No handler de `turn-start`: definir `hostCardRevealed = true` antes/ao chamar `POST /api/rooms/:code/turn/start`.
  - Em `renderRoomState()`: só fazer reset `hostCardRevealed = false` quando `room.status !== "playing"` **e** o turno não acabou de ser iniciado pelo utilizador, garantindo que ao transitar `turnReady -> playing` a carta aparece aberta de imediato.
  - O botão **"Esconder"** continua disponível durante `playing` para privacidade manual.
- Em `turnReady`, quando `!isHostDescriber` (outro jogador vai descrever no telemóvel):
  - Copy claro: *"O relógio de 30s arranca assim que `<nome>` abrir a carta no telemóvel."* (mantendo um botão secundário *"Abrir turno por aqui"* caso precisem de controlar pelo ecrã grande).

### 2. Formato oficial de cartas (GitHub)
```json
[
  {
    "id": 501,
    "words": [
      "Palavra ou tema 1",
      "Palavra ou tema 2",
      "Palavra ou tema 3",
      "Palavra ou tema 4",
      "Palavra ou tema 5"
    ]
  }
]
```
Regras validadas por `scripts/validate-decks.js`:
- Raiz é `Array` não vazio.
- Cada item tem `id` inteiro positivo único no ficheiro.
- `words` é `Array` com exatamente `5` strings não vazias (após `.trim()`), sem duplicados na mesma carta.

---

## Alterações por ficheiro
- `app.js`:
  - Atualizar `hostTurnReady()`, `playerInGame()` (`turnReady`), `renderRoomState()`, handler `turn-start` e passo `03` de `howToPlayMarkup()` para o fluxo "Abrir carta (inicia 30s)".
- `docs/decks/card-template.json` *(novo)*:
  - Exemplo mínimo com 2 cartas prontas a copiar/editar no GitHub.
- `docs/decks/card-schema.json` *(novo)*:
  - JSON Schema (draft 2020-12) correspondente ao formato acima.
- `docs/decks/README.md` *(novo)*:
  - Guia curto em português de como adicionar cartas no GitHub (editar `deck-intl-pt.json` ou `30-seconds-cards.json`, boas práticas das 5 pistas e validação com `npm run validate:decks`).
- `scripts/validate-decks.js` *(novo)*:
  - Validador Node puro (zero deps) para `deck-intl-pt.json`, `30-seconds-cards.json`, `deck-mz.json` e `docs/decks/card-template.json`.
- `package.json`:
  - Adicionar `"validate:decks": "node scripts/validate-decks.js"` e incluir `node --check scripts/validate-decks.js` em `check`.

---

## Passos para o Bolt
1. **Atualizar fluxo "Abrir carta (inicia 30s)" em `app.js`**
   - Aceite: `npm run check && npm test` verdes; no modo anfitrião-jogador e no telemóvel, clicar em **"Abrir carta (inicia 30s)"** inicia os 30s e mostra logo as 5 palavras sem cortina extra.
2. **Criar template, schema, guia e validador de baralhos (`docs/decks/*`, `scripts/validate-decks.js`, `package.json`)**
   - Aceite: `npm run validate:decks`, `npm run check`, `npm test` e `npm run build:public` passam a verde (e `public/` continua sem ficheiros `.json`).

## Fora de scope
- Alteração de endpoints do servidor ou criação de UI de editor de cartas dentro da app.
- `git push` ou deploy em produção antes da validação final.
