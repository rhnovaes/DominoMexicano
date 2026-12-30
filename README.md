# Dominó Mexicano — Contador pela Câmera

Aplicativo web progressivo (PWA) simples e direto para somar pontos de **Dominó Mexicano (Duplo-12)** usando a câmera do celular.

## Como funciona

1. **Ligar câmera**: abre a câmera traseira do celular. (Use o botão de **Flash** no canto superior direito se precisar de mais luz.)
2. **Contar**: congela a imagem atual apenas na memória do aparelho e procura a barra central de cada peça e conta os pontos de cada lado.
3. **Somar rodada**: adiciona o total da rodada ao placar no canto superior esquerdo (**Rodada X/13**), avança a rodada e **fecha a câmera automaticamente**.
4. O jogo tem **13 rodadas**. Ao concluir a 13ª rodada, o app exibe a pontuação final e o botão **Nova partida**.

## Regras integradas

- Peças Duplo-12 (`0` a `12` pontos em cada lado, independente das cores do conjunto).
- **Duplo Branco (`0 | 0`) vale 60 pontos** automaticamente.
- Confira a quantidade de peças antes de somar. Toque numa peça marcada para corrigir os lados ou removê-la.
- Se faltou uma peça, toque em **Ajustar**, escolha os dois lados e toque em **Adicionar**. A peça entra na lista e no total, sem uma marca na foto.
- Para melhorar a leitura, mantenha o celular paralelo à mesa, use luz uniforme e aproxime a câmera até as peças ocuparem o quadro sem cortar as bordas. Brilho forte, sombras, desfoque e peças sobrepostas podem causar erros.

## Privacidade

- **Nenhuma foto é salva** no dispositivo ou enviada para servidores. A imagem congelada fica apenas na memória temporária e é apagada assim que você soma a rodada ou desliga a câmera.
- **O app dispensa login. Só as pontuações das rodadas ficam no armazenamento local do navegador quando disponível. O GitHub Pages recebe as requisições de acesso ao site.**

## Desenvolvimento local

```bash
npm ci
npm run dev        # inicia em http://localhost:5173
npm run typecheck  # checagem estrita de TypeScript
npm test           # testes unitários com Vitest
npm run build      # build de produção em dist/
```
