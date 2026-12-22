# Como adicionar cartas ao TRINTINHA (GitHub)

Qualquer pessoa pode adicionar novas cartas diretamente no repositório `ClesioJuma/trintinha` seguindo o formato oficial em [`card-template.json`](./card-template.json).

## Ficheiros de baralho
- **`deck-intl-pt.json`**: baralho principal Internacional em Português (500 cartas).
- **`30-seconds-cards.json`**: baralho Internacional em Inglês (500 cartas).
- **`deck-mz.json`**: baralho local PT-MZ (mantido em disco/API).

## Formato de cada carta
```json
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
```

## Regras obrigatórias
- `id` deve ser um **inteiro positivo único** no ficheiro.
- `words` deve ter **exatamente 5 strings** não vazias (após `.trim()`), sem duplicados na mesma carta.
- Evita pistas que sejam apenas a mesma palavra no singular/plural.

## Validar antes de abrir PR
```bash
npm run validate:decks
```
