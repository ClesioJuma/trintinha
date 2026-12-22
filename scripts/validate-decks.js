const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");

const DECK_FILES = [
  "deck-intl-pt.json",
  "30-seconds-cards.json",
  "docs/decks/card-template.json",
];

function validateCardList(cards, label) {
  const errors = [];
  if (!Array.isArray(cards) || cards.length === 0) {
    errors.push(`${label}: a raiz deve ser um Array não vazio.`);
    return errors;
  }

  const seenIds = new Set();
  for (let i = 0; i < cards.length; i += 1) {
    const card = cards[i];
    const where = `${label}[${i}]`;
    if (!card || typeof card !== "object" || Array.isArray(card)) {
      errors.push(`${where}: cada carta deve ser um objeto { id, words }.`);
      continue;
    }
    if (!Number.isInteger(card.id) || card.id <= 0) {
      errors.push(`${where}: "id" deve ser um inteiro positivo.`);
    } else if (seenIds.has(card.id)) {
      errors.push(`${where}: "id" duplicado (${card.id}).`);
    } else {
      seenIds.add(card.id);
    }

    if (!Array.isArray(card.words) || card.words.length !== 5) {
      errors.push(`${where}: "words" deve ser um Array com exatamente 5 strings.`);
      continue;
    }

    const seenWords = new Set();
    for (let j = 0; j < card.words.length; j += 1) {
      const w = card.words[j];
      if (typeof w !== "string" || !w.trim()) {
        errors.push(`${where}.words[${j}]: deve ser uma string não vazia.`);
        continue;
      }
      const norm = w.trim().toLowerCase();
      if (seenWords.has(norm)) {
        errors.push(`${where}.words[${j}]: palavra duplicada na mesma carta ("${w.trim()}").`);
      } else {
        seenWords.add(norm);
      }
    }
  }
  return errors;
}

function validateCardWords(words, where) {
  const errors = [];
  if (!Array.isArray(words) || words.length !== 5) {
    return [`${where}: "words" deve ser um Array com exatamente 5 strings.`];
  }
  const seenWords = new Set();
  for (let j = 0; j < words.length; j += 1) {
    const w = words[j];
    if (typeof w !== "string" || !w.trim()) {
      errors.push(`${where}.words[${j}]: deve ser uma string não vazia.`);
      continue;
    }
    const norm = w.trim().toLowerCase();
    if (seenWords.has(norm)) {
      errors.push(`${where}.words[${j}]: palavra duplicada na mesma carta ("${w.trim()}").`);
    } else {
      seenWords.add(norm);
    }
  }
  return errors;
}

function validateDeckMz(data, label) {
  if (Array.isArray(data)) return validateCardList(data, label);
  if (data && typeof data === "object" && Array.isArray(data.cards)) {
    return validateCardList(data.cards, `${label}.cards`);
  }
  if (data && typeof data === "object" && Array.isArray(data.blue) && Array.isArray(data.yellow)) {
    const errors = [];
    const seenIds = new Set();
    for (const color of ["blue", "yellow"]) {
      for (let i = 0; i < data[color].length; i += 1) {
        const card = data[color][i];
        const where = `${label}.${color}[${i}]`;
        if (!card || typeof card !== "object" || Array.isArray(card)) {
          errors.push(`${where}: cada carta deve ser um objeto { id, words }.`);
          continue;
        }
        if ((typeof card.id !== "string" || !card.id.trim()) && (!Number.isInteger(card.id) || card.id <= 0)) {
          errors.push(`${where}: "id" deve ser uma string não vazia ou inteiro positivo.`);
        } else if (seenIds.has(String(card.id))) {
          errors.push(`${where}: "id" duplicado (${card.id}).`);
        } else {
          seenIds.add(String(card.id));
        }
        errors.push(...validateCardWords(card.words, where));
      }
    }
    return errors;
  }
  return [`${label}: formato inválido (esperado Array de cartas ou { blue, yellow }).`];
}

function main() {
  const allErrors = [];
  for (const rel of DECK_FILES) {
    const full = path.join(ROOT, rel);
    const data = JSON.parse(fs.readFileSync(full, "utf8"));
    const errs = validateCardList(data, rel);
    allErrors.push(...errs);
    if (errs.length === 0) {
      console.log(`OK ${rel} (${data.length} cartas)`);
    }
  }

  const mzPath = path.join(ROOT, "deck-mz.json");
  if (fs.existsSync(mzPath)) {
    const mzData = JSON.parse(fs.readFileSync(mzPath, "utf8"));
    const errs = validateDeckMz(mzData, "deck-mz.json");
    allErrors.push(...errs);
    if (errs.length === 0) {
      const count = Array.isArray(mzData)
        ? mzData.length
        : (Array.isArray(mzData.cards) ? mzData.cards.length : mzData.blue.length + mzData.yellow.length);
      console.log(`OK deck-mz.json (${count} cartas)`);
    }
  }

  if (allErrors.length > 0) {
    for (const err of allErrors) console.error(`ERRO: ${err}`);
    process.exit(1);
  }
}

main();
