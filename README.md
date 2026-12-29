# Dominó Mexicano — Contador pela Câmera

Aplicativo web progressivo (PWA) simples e direto para somar pontos de **Dominó Mexicano (Duplo-12)** usando a câmera do celular.

## Como funciona

1. **Ligar câmera**: abre a câmera traseira do celular. (Use o botão de **Flash** no canto superior direito se precisar de mais luz.)
2. **Contar**: congela a imagem atual apenas na memória do aparelho e conta todas as peças — independentemente da cor da mesa ou do conjunto de peças.
3. **Somar rodada**: adiciona o total da rodada ao placar no canto superior esquerdo (**Rodada X/13**), avança a rodada e **fecha a câmera automaticamente**.
4. O jogo tem **13 rodadas**. Ao concluir a 13ª rodada, o app exibe a pontuação final e o botão **Nova partida**.

## Regras integradas

- Peças Duplo-12 (`0` a `12` pontos em cada lado, independente das cores do conjunto).
- **Duplo Branco (`0 | 0`) vale 60 pontos** automaticamente.
- Se quiser ajustar alguma peça na imagem congelada, basta tocar nela antes de somar a rodada.

## Privacidade

- **Nenhuma foto é salva** no dispositivo ou enviada para servidores. A imagem congelada fica apenas na memória temporária e é apagada assim que você soma a rodada ou desliga a câmera.
- **Sem login, sem conta, sem senha e sem dados pessoais.**

## Desenvolvimento local

```bash
npm install
npm run dev        # inicia em http://localhost:5173
npm run typecheck  # checagem estrita de TypeScript
npm test           # testes unitários com Vitest
npm run build      # build de produção em dist/
```
