# TRINTINHA

Jogo de equipas em português de Moçambique, pensado para um anfitrião numa tela grande e cada participante no seu telemóvel. A aplicação usa Node.js sem dependências externas; as ilustrações SVG são originais e desenhadas para o produto.

## Iniciar

```sh
npm start
```

Abre `http://localhost:4173` no computador anfitrião. Para jogar em vários dispositivos, liga-os à mesma rede Wi-Fi e abre nos telemóveis `http://IP-DO-COMPUTADOR:4173`; o anfitrião partilha o código da sala no ecrã. O IP local é mostrado na inicialização do servidor.

As salas sincronizam em tempo real através de eventos do servidor. O estado das salas existe em memória e é perdido quando o servidor é reiniciado. As 500 cartas do ficheiro fornecido são usadas diretamente; o seu conteúdo está em inglês.
