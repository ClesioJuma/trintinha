# Plano: Substituição de SVGs por Ilustrações Anime + Redesign Anti-UI-Slop

Data: 2026-12-21  
Repositório alvo: `/home/clesio/test/trintinha`  
Referência visual do utilizador: `/home/clesio/OpenBot/Shared/Transfers/b454d71c-c0fa-4822-b71c-ef9f01e7a5f8/Gemini_Generated_Image-1-.jpeg`  
Assets anime gerados em: `/home/clesio/OpenBot/Shared/trintinha-anime-assets/`

---

## Contexto e objectivo

O utilizador pediu duas coisas diretas:
1. Substituir as ilustrações SVG atuais (`hero-party.svg`, `hero-mobile.svg`, `mozambique-deck.svg`, `victory.svg`) por ilustrações no estilo **cozy lo-fi anime night** da imagem de referência (mantendo `icon.svg` vetorial para o logotipo/favicon).
2. **"Unslop"** a interface: eliminar o aspeto genérico de dashboard/landing SaaS gerado por IA e transformar o TRINTINHA num party game acolhedor, tátil, cinematográfico e coerente com a estética quente das ilustrações anime.

**Restrição absoluta:** Preservar 100% dos contratos funcionais, regras do jogo, privacidade das cartas, QR Code ISO/IEC 18004, `30-seconds-cards.json`, `deck-mz.json`, os 4 `.zip` na raiz e todos os 12 testes verdes (`npm run check && npm test`).

---

## Direção de Arte & Contrato Anti-UI-Slop ("Noite de Jogo em Maputo")

### 1. Ilustrações Anime (substituem os 4 SVGs)
Copiar e otimizar (JPEG qualidade 85–88%, largura adequada para carregamento rápido em Wi-Fi local, ~100–280 KB cada) a partir de `/home/clesio/OpenBot/Shared/trintinha-anime-assets/` para `/home/clesio/test/trintinha/assets/`:
- `assets/hero-party.jpg` (landscape ~1440px) — cena desktop dos 4 amigos no sofá com tabuleiro `TRINTINHA` e cartas azuis/amarelas.
- `assets/hero-mobile.jpg` (portrait ~900px) — enquadramento vertical íntimo dos amigos com telemóvel e ampulheta.
- `assets/mozambique-deck.jpg` (landscape ~1100px) — varanda tropical moçambicana ao crepúsculo com cartas azuis/amarelas e mar Índico.
- `assets/victory.jpg` (landscape ~1200px) — celebração de vitória da mesma turma no sofá com confetes dourados.
- **Remover** os 4 SVGs substituídos (`assets/hero-party.svg`, `assets/hero-mobile.svg`, `assets/mozambique-deck.svg`, `assets/victory.svg`).
- **Manter** `assets/icon.svg` (logotipo/favicon vetorial).
- Em `server.js`: suportar `.jpeg` e `.webp` em `MIME_TYPES` (além de `.jpg` e `.png`), e usar `Cache-Control: public, max-age=86400` para `/assets/` (mantendo `no-store` para HTML/JS/CSS/API).

### 2. Tipografia Real + Atmosfera Quente (Fim do SaaS Cinza Frio)
- **Carregar fontes em `index.html`:** `Bricolage Grotesque` (600, 700, 800 — títulos expressivos), `Plus Jakarta Sans` (400, 500, 600, 700 — interface) e `JetBrains Mono` (500, 700 — relógio, código da sala e números da trilha) via Google Fonts com `preconnect` e `display=swap` (degrada graciosamente quando offline).
- **Paleta quente coerente com as ilustrações anime:**
  - `--canvas: #0c0d12` com luz ambiente âmbar sutilíssima vinda do topo (`radial-gradient(ellipse 80% 45% at 50% -10%, rgba(242, 184, 75, 0.085), transparent 65%)`), sem neon roxo, sem glassmorphism exagerado.
  - `--surface: #15161e`, `--elevated: #1e202b`, `--line: rgba(255, 240, 214, 0.095)` (bordas quentes subtis em vez de cinza azulado frio).
  - Cores de jogo com intenção cirúrgica: `--yellow: #f2c22e`, `--blue: #1b52c9`, `--coral: #ef624d`, `--emerald: #22b578`.

### 3. Hero da Home — Arte Limpa, Zero Clichês de Landing Page
- **Remover** `.timer-badge` flutuante em cima da ilustração e **remover** a faixa opaca `.image-caption` que tapava a mesa e os snacks! A ilustração anime deve respirar limpa de ponta a ponta com moldura sutil quente e sombra cinematográfica.
- **Remover** `.game-specs` (as 3 caixas genéricas `30s | 05 | 35`) e o bloco verboso de landing SaaS.
- **Nova composição:**
  - Coluna esquerda: subtítulo curto contextual (`Maputo · Rede local`), título forte em 2 linhas (`30 segundos. Cinco pistas.`), 1 frase humana, 2 CTAs limpos (`Criar sala` + `Entrar com código`) e linha discreta de specs reais (`30s por turno · 2 equipas · Casa 35 · PT-MZ & Internacional`).
  - Coluna direita: ilustração anime limpa (`hero-party.jpg` / `hero-mobile.jpg` via `<picture>`) com `aspect-ratio: 16 / 10` em desktop e `4 / 5` em mobile (`object-fit: cover; object-position: center`).
  - Abaixo do hero: faixa editorial enxuta de 3 passos (`Prepara → Descreve → Avança`) sem grelha pesada de caixas, servindo de guia rápido sem poluição.

### 4. Tabuleiro Real em Serpentina (Ziguezague)
- Substituir a grelha monótona 1..35 por **5 linhas de 7 casas em serpentina**:
  - Linha 1: `01 → 07`
  - Linha 2: `14 ← 08` (renderizada visualmente da direita para a esquerda!)
  - Linha 3: `15 → 21`
  - Linha 4: `28 ← 22`
  - Linha 5: `29 → 35`
- Cada casa tem cor sutil de fundo/borda conforme a sua carta (**azul** nas ímpares, **amarela** nas pares), casa `01` marcada com label `INÍCIO`, casa `35` destacada como `META` com troféu, e **peões táteis circulares com brilho e inicial da equipa** (visíveis à distância numa TV).

### 5. Lobby de Mesa/Festa (Sem Parede de Formulários Admin)
- **Palco principal limpo:**
  1. Barra do anfitrião no topo: nome do anfitrião, toggle compacto **"Também vou jogar"** e, quando ativo, botão compacto **"Jogar no telemóvel (QR)"** (abre o QR `#/claim/...` inline só quando clicado).
  2. Cartão de convite unificado: **Código `TR-XXXX` grande + QR Code + link Wi-Fi** numa única faixa equilibrada (não dois cartões redundantes a repetir o texto).
  3. **Matchup das equipas frente a frente:** Equipa 1 (coral) vs. Equipa 2 (esmeralda) com identidade forte de cor, avatares táteis e pontos online.
  4. **Definições recolhíveis (`Configurar sala`):** nomes das equipas, baralho (`PT-MZ` / `Internacional`) e `Modo treino` dentro de um painel colapsável (fechado por defeito, estado guardado em variável local `showLobbySettings` para não fechar em eventos SSE!).
  5. **Correção da nota opcional do Vex:** em `save-settings`, limpar `lobbySettingsDraft = null` apenas **após** `await postRoom(..., "settings", ...)` responder com sucesso.

### 6. Cartas Táteis, Relógio com Urgência e Vitória Cinematográfica
- **Cartas azuis/amarelas (`playing-card` / `mobile-card`):** moldura interior sutil estilo carta impressa, contraste elevado, feedback tátil no toque (`scale(0.985)`), estado acertado inconfundível e quebra limpa para palavras longas em 390px.
- **Urgência nos últimos 5s:** `updateClock()` adiciona classe `.is-urgent` ao bloco do relógio quando `clockRunning && seconds > 0 && seconds <= 5` (cor coral + pulso suave na barra, respeitando `prefers-reduced-motion`).
- **Vitória (`hostFinished` e `playerInGame` finished):** `assets/victory.jpg` com `aspect-ratio: 4 / 3` (desktop) e `16 / 10` (mobile), sem altura fixa cortada, em destaque ao lado do resultado final e botão de revanche.
- **Baralhos (`decksPage`):** usa `assets/mozambique-deck.jpg` limpa e sem distorção.

---

## Alterações por ficheiro

- `assets/hero-party.jpg`, `assets/hero-mobile.jpg`, `assets/mozambique-deck.jpg`, `assets/victory.jpg` (novos, otimizados a partir de `/home/clesio/OpenBot/Shared/trintinha-anime-assets/`).
- `assets/hero-party.svg`, `assets/hero-mobile.svg`, `assets/mozambique-deck.svg`, `assets/victory.svg` (remover).
- `index.html`: carregar `Bricolage Grotesque`, `Plus Jakarta Sans` e `JetBrains Mono` via Google Fonts (`preconnect` + `display=swap`), atualizar `theme-color` para `#0c0d12`.
- `server.js`: adicionar `.jpeg` e `.webp` em `MIME_TYPES`; aplicar `Cache-Control: public, max-age=86400` para `/assets/`.
- `app.js`: atualizar referências para os `.jpg` anime, limpar o Hero (sem badges sobre a arte), implementar tabuleiro em serpentina 5×7, unificar convite/QR e recolher definições do lobby num painel toggle (`showLobbySettings`), adicionar classe `.is-urgent` nos últimos 5s em `updateClock()`, e só limpar `lobbySettingsDraft` após sucesso de `save-settings`.
- `style.css`: aplicar paleta quente de noite de jogo, tipografia display `Bricolage Grotesque`, layout de hero cinematográfico, trilha em serpentina com conectores/peões táteis, lobby limpo, cartas físicas táteis, urgência no relógio e polimento responsivo (390px, 768px, 1440px).
- `README.md`: atualizar menção das ilustrações SVG para ilustrações anime originais.

---

## Passos para o Bolt

1. **Otimizar e instalar os 4 assets anime (e remover os 4 SVGs antigos)**
   - Converter/otimizar as 4 imagens aprovadas de `/home/clesio/OpenBot/Shared/trintinha-anime-assets/*.jpg` (`hero-party.jpg` 1248×832, `hero-mobile.jpg` 864×1152, `mozambique-deck.jpg` 1344×756, `victory.jpg` 1152×864) para `/home/clesio/test/trintinha/assets/{hero-party,hero-mobile,mozambique-deck,victory}.jpg` usando `/usr/bin/convert -strip -interlace Plane -quality 84` (<300 KB cada).
   - Remover `assets/{hero-party,hero-mobile,mozambique-deck,victory}.svg`, preservando `assets/icon.svg`.
   - *Aceite:* `ls -lh assets/` mostra `icon.svg` + os 4 `.jpg` otimizados (sem os 4 `.svg` antigos) e `grep -rn "\.svg" app.js` só retorna `icon.svg` (e `qr-svg` classe CSS).

2. **Atualizar `server.js` e `index.html`**
   - Adicionar `.jpeg`/`.webp` a `MIME_TYPES` e cache apropriado para `/assets/`.
   - Carregar `Bricolage Grotesque`, `Plus Jakarta Sans` e `JetBrains Mono` em `index.html`.
   - *Aceite:* `npm run check && npm test` passam 100% verdes.

3. **Aplicar o redesign Anti-UI-Slop em `app.js`, `style.css` e `README.md`**
   - Implementar todas as secções 2–6 do contrato acima sem quebrar nenhum `data-action`, fluxo de sessão ou acessibilidade.
   - *Aceite:* `npm run check && npm test` passam 100% verdes (12/12) + smoke HTTP real confirmando `200 OK` com `Content-Type: image/jpeg` nos 4 novos `.jpg` e `404` limpo nos SVGs removidos.

4. **Commit no Git**
   - Commit limpo no branch `main` com o trailer `Co-authored-by: OpenBot <335604065+openbotgit[bot]@users.noreply.github.com>`.
   - *Aceite:* `git status --short` limpo e `git log -n 1` com trailer.
