# Noto Animated Emoji

Os arquivos `.svg` e `.webp` desta pasta são do projeto **Noto Emoji Animation**
do Google, distribuídos sob a licença **Creative Commons Attribution 4.0
International (CC BY 4.0)**.

- Projeto: https://googlefonts.github.io/noto-emoji-animation/
- Código: https://github.com/googlefonts/noto-emoji
- Licença: https://creativecommons.org/licenses/by/4.0/

A CC BY 4.0 exige **atribuição**: é por isso que este arquivo existe e é por isso
que ele não deve ser apagado junto com uma limpeza de assets. Ele é a atribuição
— o dono do sistema pediu (16/09/2026) que ela não apareça em tela, então este
arquivo é o único lugar onde ela existe. Apagar a pasta sem apagar os emojis é
que descumpriria a licença.

## O que tem aqui

- **`.svg`** — o desenho parado, oficial, sem alteração. É o que a tela mostra em
  repouso.
- **`.webp`** — a animação, reduzida, que toca quando alguém encosta.

Todo emoji do catálogo tem os dois: o que o Noto não anima foi tirado do Rahoot (copied from the Angel HUB), e
`lib/emoji/catalogo.test.mjs` trava essa regra. O script também **poda** o que
sai do catálogo, para a pasta não acumular arquivo que nenhuma tela pede.

## O "666" (🤙)

O 🤙 (`1f919`) entrou em 20/11/2026 como a reação **"666"** do mural — na China,
"666" quer dizer "mandou bem", e o gesto é esse. É o arquivo do Noto como os
outros, baixado pelo mesmo script e servido daqui: nenhuma tela busca nada em
`fonts.gstatic.com` em tempo de execução (o Google é bloqueado em algumas
regiões). Não há desenho próprio nem "666" escrito por cima do arquivo.

## As figurinhas da internet chinesa

Também de 20/11/2026: 🐮 (牛) e 🍉 (吃瓜) entraram no seletor de figurinhas, com
💪 🙏 🔥 🎉, que já estavam. Do pedido original ficaram de fora 🐶, 🤦 e 🧧: o
Noto os desenha mas **não anima**, e aqui só entra o que anima.

## O que foi modificado

Os WebP originais são de 512×512. Aqui estão **reduzidos a 96 px de largura** e
reencodados com qualidade 50 e `loop: 1` (tocam uma vez e param), por
`scripts/emoji-animado.mjs`. Os SVG estão como vieram. A CC BY permite a
modificação; ela está registrada aqui porque a licença pede que mudanças sejam
indicadas.

## Como atualizar

```
node --import ./test/resolver.mjs --experimental-strip-types scripts/emoji-animado.mjs           # o que falta
node --import ./test/resolver.mjs --experimental-strip-types scripts/emoji-animado.mjs --refazer # tudo
```

A lista do que baixar sai de `lib/emoji/catalogo.ts`, e o script **gera**
`lib/emoji/disponiveis.ts` com o que de fato existe em disco — é de lá que o
componente sabe o que pode mostrar. Escrever essa lista à mão dava num `<img>`
apontando para arquivo que não veio, ou seja, o ícone de imagem quebrada ao lado
do nome de um colega.
