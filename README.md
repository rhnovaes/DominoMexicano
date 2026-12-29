# Dominó Mexicano — Contador em Tempo Real

Aplicativo web progressivo (PWA) que conta peças de **Dominó Mexicano (Duplo-12)** em tempo real usando diretamente a câmera do celular — sem upload de fotos.

## Recursos

- **Contagem ao vivo pela câmera traseira**: leitura contínua em vídeo com sobreposição visual (AR) sobre cada peça detectada.
- **Conjunto Duplo-12 colorido (0–12)**: detecção otimizada para pontos coloridos (incluindo o amarelo claro do `6`) e pontos pretos clássicos.
- **Regra do Duplo Branco (`0 | 0 = 60 pts`)**: ativada por padrão e configurável nas opções.
- **Correção manual rápida**: toque em qualquer peça detectada ou pause o quadro para ajustar os valores de `Lado A` / `Lado B`.
- **Histórico anônimo de rodadas**: salve totais sequenciais (`Rodada #1`, `Rodada #2`...) localmente no aparelho.
- **Modo demonstração ao vivo**: teste cenários prontos sem precisar de câmera física.

## Privacidade

Este aplicativo foi projetado com **zero coleta de dados pessoais**:

- **Sem login, sem conta e sem senha.**
- **Sem nomes, e-mails ou qualquer dado pessoal** — as rodadas salvas usam apenas numeração anônima local (`Rodada #1`, `Rodada #2`...).
- **Sem upload de fotos ou vídeo** — todo o processamento de visão computacional roda 100% no navegador do seu aparelho.
- **Sem rastreadores ou analytics.**

## Desenvolvimento local

```bash
npm install
npm run dev        # inicia em http://localhost:5173
npm run typecheck  # checagem estrita de TypeScript
npm test           # executa testes unitários com Vitest
npm run build      # gera build de produção em dist/
```

## Publicação com link HTTPS (GitHub Pages)

O acesso à câmera no celular exige **HTTPS**. Este repositório já inclui build com caminhos relativos (`base: './'`) e workflow automático em `.github/workflows/deploy.yml`.

1. Certifique-se de que o repositório esteja **público** (ou em conta GitHub Pro, requisito do GitHub Pages gratuito para link HTTPS).
2. Envie o código para a branch `main`.
3. No GitHub, acesse **Settings → Pages → Build and deployment → Source** e selecione **GitHub Actions**.
4. O workflow **Deploy GitHub Pages** publicará automaticamente em:
   `https://<usuario>.github.io/<repositorio>/`
