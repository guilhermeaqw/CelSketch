# Fidelidade de filtros no CelSketch

**Antes, 37/64 casos aprovados. Depois, 64/64.** Os 32 casos de desfoque passaram, com erro máximo de 2/255 e diferença máxima de alfa de 1/255. As 32 comparações de cor continuaram dentro da tolerância. Nenhuma chamada GPU recorreu ao caminho CPU.

Mesmo script, parâmetros e limites nas duas medições (p99 ≤ 4 e máximo ≤ 16). O código de saída passou de 1 para 0. Ambiente Windows, Electron 33.4.11, Radeon RX 6600, ANGLE Direct3D 11.

## Antes e depois

Piores valores de cada métrica entre oito cenas por filtro. As colunas podem refletir cenas diferentes.

| Desfoque | Falhas antes → depois | p99 | Máximo | Máximo alfa |
|---|---:|---:|---:|---:|
| Motion | 7 → 0 | 14 → 1 | 25 → 1 | 19 → 1 |
| Forward | 7 → 0 | 15 → 1 | 23 → 1 | 15 → 0 |
| Zoom | 5 → 0 | 31 → 1 | 43 → 1 | 43 → 0 |
| Spin | 8 → 0 | 29 → 1 | 55 → 2 | 35 → 1 |

O shader usa coordenadas inteiras com origem no canto superior esquerdo e leitura direta por `texelFetch`. A preparação dos coeficientes por chamada segue as tabelas Float32 de `blurUtils.ts`. A GPU calcula as amostras por pixel, acumula as cores ponderadas pelo alfa e mantém o peso das amostras fora da imagem no denominador.

A aprovação cobre as cenas medidas. A precisão de ponto flutuante pode mudar o arredondamento em outras coordenadas. O teste não cobre movimento apenas para trás nem desenhos isolados em telas grandes, onde a CPU limita a área radial à caixa do conteúdo com margem e o shader percorre a tela inteira.

SHA-256 dos módulos na ordem do script

- Antes `04863a0ad349a9f3f28c897f70a1ecb8cc65118e4497ade34d0b32986cab49d0`
- Depois `0792796051c8694b4a8d8d2892a6fb77ccca4ae7e6edf091c22d4452ae6515d4`

## Reprodução

Na raiz do projeto, em PowerShell com dependências instaladas, execute

```powershell
& .\node_modules\electron\dist\electron.exe scripts/filter-comparison.cjs 2>&1 | Out-String
$LASTEXITCODE
```

O script carrega os módulos TypeScript em memória em uma janela isolada, usa Canvas 2D e WebGL2 reais e confere o retorno de cada chamada WebGL. Saída JSON com métricas por cena. Código 0 indica aprovação, 1 indica divergência e 2 indica erro de execução, indisponibilidade ou caminho inesperado.

As cenas combinam gradiente, disco translúcido, curva, faixas opacas e alfa baixo, sobre transparência ou base opaca. HSLx2_Levels encadeia dois ajustes HSL e níveis em destinos separados. Motion usa duas direções e Forward apenas uma. Gaussian fica fora por usar apenas Canvas 2D.

Para cada pixel, o erro é a maior diferença absoluta de alfa ou RGB após composição matemática em preto e branco, em unidades de 8 bits. Assim RGB invisível não afeta a métrica. Critério exploratório por cena definido no script antes da execução — p99 ≤ 4 e máximo ≤ 16. Não mede desempenho, outros drivers, cache ou o aplicativo empacotado.

## Depois por cena

T indica base transparente e O indica opaca. Coordenadas do primeiro máximo a partir do canto superior esquerdo.

| Filtro | Tamanho | Base | Média | p99 | Máx. | Δα máx. | % > 4 | x,y |
|---|---|---|---:|---:|---:|---:|---:|---|
| HSL | 37×29 | T | 0.181 | 1 | 1 | 0 | 0 | 8,3 |
| Colorize | 37×29 | T | 0.17 | 1 | 2 | 0 | 0 | 31,13 |
| Levels | 37×29 | T | 0.08 | 1 | 1 | 0 | 0 | 15,4 |
| HSLx2_Levels | 37×29 | T | 0.295 | 3 | 3 | 0 | 0 | 30,5 |
| Motion | 37×29 | T | 0.053 | 1 | 1 | 0 | 0 | 16,1 |
| Forward | 37×29 | T | 0.057 | 1 | 1 | 0 | 0 | 21,6 |
| Zoom | 37×29 | T | 0.028 | 1 | 1 | 0 | 0 | 33,3 |
| Spin | 37×29 | T | 0.017 | 1 | 1 | 0 | 0 | 31,4 |
| HSL | 37×29 | O | 0.057 | 1 | 1 | 0 | 0 | 20,3 |
| Colorize | 37×29 | O | 0.469 | 1 | 1 | 0 | 0 | 0,0 |
| Levels | 37×29 | O | 0 | 0 | 0 | 0 | 0 | 0,0 |
| HSLx2_Levels | 37×29 | O | 1.207 | 2 | 4 | 0 | 0 | 20,24 |
| Motion | 37×29 | O | 0.044 | 1 | 1 | 0 | 0 | 31,1 |
| Forward | 37×29 | O | 0.027 | 1 | 1 | 0 | 0 | 20,3 |
| Zoom | 37×29 | O | 0 | 0 | 0 | 0 | 0 | 0,0 |
| Spin | 37×29 | O | 0 | 0 | 0 | 0 | 0 | 0,0 |
| HSL | 256×256 | T | 0.067 | 1 | 2 | 0 | 0 | 44,126 |
| Colorize | 256×256 | T | 0.172 | 1 | 2 | 0 | 0 | 219,31 |
| Levels | 256×256 | T | 0.073 | 1 | 1 | 0 | 0 | 101,31 |
| HSLx2_Levels | 256×256 | T | 0.32 | 3 | 4 | 0 | 0 | 115,56 |
| Motion | 256×256 | T | 0.052 | 1 | 1 | 1 | 0 | 134,26 |
| Forward | 256×256 | T | 0.044 | 1 | 1 | 0 | 0 | 191,31 |
| Zoom | 256×256 | T | 0.043 | 1 | 1 | 0 | 0 | 211,19 |
| Spin | 256×256 | T | 0.045 | 1 | 1 | 0 | 0 | 204,26 |
| HSL | 256×256 | O | 0.043 | 1 | 1 | 0 | 0 | 31,30 |
| Colorize | 256×256 | O | 0.498 | 1 | 1 | 0 | 0 | 0,0 |
| Levels | 256×256 | O | 0 | 0 | 0 | 0 | 0 | 0,0 |
| HSLx2_Levels | 256×256 | O | 1.188 | 2 | 4 | 0 | 0 | 62,32 |
| Motion | 256×256 | O | 0.005 | 0 | 1 | 0 | 0 | 61,26 |
| Forward | 256×256 | O | 0 | 0 | 1 | 0 | 0 | 1,185 |
| Zoom | 256×256 | O | 0 | 0 | 0 | 0 | 0 | 0,0 |
| Spin | 256×256 | O | 0.001 | 0 | 1 | 0 | 0 | 251,30 |
| HSL | 961×541 | T | 0.066 | 1 | 2 | 0 | 0 | 845,65 |
| Colorize | 961×541 | T | 0.168 | 1 | 2 | 0 | 0 | 821,65 |
| Levels | 961×541 | T | 0.07 | 1 | 1 | 0 | 0 | 379,65 |
| HSLx2_Levels | 961×541 | T | 0.293 | 3 | 4 | 0 | 0 | 838,66 |
| Motion | 961×541 | T | 0.042 | 1 | 1 | 1 | 0 | 720,59 |
| Forward | 961×541 | T | 0.032 | 1 | 1 | 0 | 0 | 725,65 |
| Zoom | 961×541 | T | 0.045 | 1 | 1 | 0 | 0 | 412,38 |
| Spin | 961×541 | T | 0.039 | 1 | 2 | 1 | 0 | 793,267 |
| HSL | 961×541 | O | 0.042 | 1 | 1 | 0 | 0 | 161,64 |
| Colorize | 961×541 | O | 0.504 | 1 | 1 | 0 | 0 | 0,0 |
| Levels | 961×541 | O | 0 | 0 | 0 | 0 | 0 | 0,0 |
| HSLx2_Levels | 961×541 | O | 1.197 | 2 | 4 | 0 | 0 | 231,65 |
| Motion | 961×541 | O | 0.001 | 0 | 1 | 0 | 0 | 423,59 |
| Forward | 961×541 | O | 0 | 0 | 1 | 0 | 0 | 1,395 |
| Zoom | 961×541 | O | 0 | 0 | 0 | 0 | 0 | 0,0 |
| Spin | 961×541 | O | 0 | 0 | 2 | 0 | 0 | 793,267 |
| HSL | 1920×1080 | T | 0.065 | 1 | 2 | 0 | 0 | 1688,130 |
| Colorize | 1920×1080 | T | 0.168 | 1 | 2 | 0 | 0 | 1644,130 |
| Levels | 1920×1080 | T | 0.071 | 1 | 1 | 0 | 0 | 1221,129 |
| HSLx2_Levels | 1920×1080 | T | 0.295 | 3 | 7 | 0 | 0 | 1180,907 |
| Motion | 1920×1080 | T | 0.036 | 1 | 1 | 1 | 0 | 1089,123 |
| Forward | 1920×1080 | T | 0.027 | 1 | 1 | 0 | 0 | 947,130 |
| Zoom | 1920×1080 | T | 0.044 | 1 | 1 | 0 | 0 | 1805,76 |
| Spin | 1920×1080 | T | 0.039 | 1 | 1 | 0 | 0 | 1676,86 |
| HSL | 1920×1080 | O | 0.043 | 1 | 1 | 0 | 0 | 218,129 |
| Colorize | 1920×1080 | O | 0.504 | 1 | 1 | 0 | 0 | 0,0 |
| Levels | 1920×1080 | O | 0 | 0 | 0 | 0 | 0 | 0,0 |
| HSLx2_Levels | 1920×1080 | O | 1.197 | 2 | 5 | 0 | 0.003 | 1180,908 |
| Motion | 1920×1080 | O | 0 | 0 | 1 | 0 | 0 | 1676,123 |
| Forward | 1920×1080 | O | 0 | 0 | 1 | 0 | 0 | 1,792 |
| Zoom | 1920×1080 | O | 0 | 0 | 0 | 0 | 0 | 0,0 |
| Spin | 1920×1080 | O | 0 | 0 | 1 | 0 | 0 | 1892,84 |

## Antes por cena

T indica base transparente e O indica opaca. Coordenadas do primeiro máximo a partir do canto superior esquerdo.

| Filtro | Tamanho | Base | Média | p99 | Máx. | Δα máx. | % > 4 | x,y |
|---|---|---|---:|---:|---:|---:|---:|---|
| HSL | 37×29 | T | 0.181 | 1 | 1 | 0 | 0 | 8,3 |
| Colorize | 37×29 | T | 0.17 | 1 | 2 | 0 | 0 | 31,13 |
| Levels | 37×29 | T | 0.08 | 1 | 1 | 0 | 0 | 15,4 |
| HSLx2_Levels | 37×29 | T | 0.295 | 3 | 3 | 0 | 0 | 30,5 |
| Motion | 37×29 | T | 4.326 | 14 | 18 | 13 | 39.422 | 20,23 |
| Forward | 37×29 | T | 3.421 | 15 | 18 | 14 | 28.891 | 35,12 |
| Zoom | 37×29 | T | 4.296 | 31 | 43 | 43 | 27.4 | 34,24 |
| Spin | 37×29 | T | 4.085 | 29 | 40 | 26 | 29.916 | 34,22 |
| HSL | 37×29 | O | 0.057 | 1 | 1 | 0 | 0 | 20,3 |
| Colorize | 37×29 | O | 0.469 | 1 | 1 | 0 | 0 | 0,0 |
| Levels | 37×29 | O | 0 | 0 | 0 | 0 | 0 | 0,0 |
| HSLx2_Levels | 37×29 | O | 1.207 | 2 | 4 | 0 | 0 | 20,24 |
| Motion | 37×29 | O | 3.07 | 11 | 16 | 0 | 22.833 | 17,18 |
| Forward | 37×29 | O | 2.226 | 8 | 11 | 1 | 13.327 | 5,18 |
| Zoom | 37×29 | O | 2.623 | 20 | 28 | 0 | 18.173 | 8,14 |
| Spin | 37×29 | O | 2.819 | 17 | 24 | 15 | 21.901 | 22,22 |
| HSL | 256×256 | T | 0.067 | 1 | 2 | 0 | 0 | 44,126 |
| Colorize | 256×256 | T | 0.172 | 1 | 2 | 0 | 0 | 219,31 |
| Levels | 256×256 | T | 0.073 | 1 | 1 | 0 | 0 | 101,31 |
| HSLx2_Levels | 256×256 | T | 0.32 | 3 | 4 | 0 | 0 | 115,56 |
| Motion | 256×256 | T | 1.245 | 9 | 25 | 19 | 8.263 | 181,225 |
| Forward | 256×256 | T | 1.027 | 10 | 21 | 15 | 6.805 | 242,64 |
| Zoom | 256×256 | T | 0.91 | 8 | 23 | 23 | 5.203 | 55,169 |
| Spin | 256×256 | T | 0.903 | 9 | 40 | 26 | 6.261 | 240,139 |
| HSL | 256×256 | O | 0.043 | 1 | 1 | 0 | 0 | 31,30 |
| Colorize | 256×256 | O | 0.498 | 1 | 1 | 0 | 0 | 0,0 |
| Levels | 256×256 | O | 0 | 0 | 0 | 0 | 0 | 0,0 |
| HSLx2_Levels | 256×256 | O | 1.188 | 2 | 4 | 0 | 0 | 62,32 |
| Motion | 256×256 | O | 0.855 | 7 | 16 | 0 | 3.426 | 69,128 |
| Forward | 256×256 | O | 0.681 | 6 | 12 | 1 | 2.638 | 142,157 |
| Zoom | 256×256 | O | 0.621 | 6 | 19 | 0 | 1.91 | 55,169 |
| Spin | 256×256 | O | 0.624 | 7 | 20 | 15 | 2.948 | 30,137 |
| HSL | 961×541 | T | 0.066 | 1 | 2 | 0 | 0 | 845,65 |
| Colorize | 961×541 | T | 0.168 | 1 | 2 | 0 | 0 | 821,65 |
| Levels | 961×541 | T | 0.07 | 1 | 1 | 0 | 0 | 379,65 |
| HSLx2_Levels | 961×541 | T | 0.293 | 3 | 4 | 0 | 0 | 838,66 |
| Motion | 961×541 | T | 0.534 | 6 | 18 | 14 | 2.907 | 687,479 |
| Forward | 961×541 | T | 0.48 | 6 | 19 | 14 | 2.741 | 905,142 |
| Zoom | 961×541 | T | 0.553 | 5 | 17 | 16 | 1.625 | 199,354 |
| Spin | 961×541 | T | 0.548 | 6 | 33 | 33 | 2.149 | 902,291 |
| HSL | 961×541 | O | 0.042 | 1 | 1 | 0 | 0 | 161,64 |
| Colorize | 961×541 | O | 0.504 | 1 | 1 | 0 | 0 | 0,0 |
| Levels | 961×541 | O | 0 | 0 | 0 | 0 | 0 | 0,0 |
| HSLx2_Levels | 961×541 | O | 1.197 | 2 | 4 | 0 | 0 | 231,65 |
| Motion | 961×541 | O | 0.38 | 5 | 16 | 0 | 1.158 | 585,326 |
| Forward | 961×541 | O | 0.34 | 5 | 13 | 1 | 1.065 | 592,333 |
| Zoom | 961×541 | O | 0.38 | 4 | 15 | 0 | 0.499 | 611,323 |
| Spin | 961×541 | O | 0.412 | 4 | 30 | 30 | 0.892 | 497,0 |
| HSL | 1920×1080 | T | 0.065 | 1 | 2 | 0 | 0 | 1688,130 |
| Colorize | 1920×1080 | T | 0.168 | 1 | 2 | 0 | 0 | 1644,130 |
| Levels | 1920×1080 | T | 0.071 | 1 | 1 | 0 | 0 | 1221,129 |
| HSLx2_Levels | 1920×1080 | T | 0.295 | 3 | 7 | 0 | 0 | 1180,907 |
| Motion | 1920×1080 | T | 0.331 | 6 | 20 | 17 | 1.532 | 1799,131 |
| Forward | 1920×1080 | T | 0.284 | 5 | 23 | 14 | 1.424 | 1806,287 |
| Zoom | 1920×1080 | T | 0.401 | 4 | 16 | 12 | 0.999 | 1869,195 |
| Spin | 1920×1080 | T | 0.374 | 5 | 55 | 35 | 1.131 | 1804,569 |
| HSL | 1920×1080 | O | 0.043 | 1 | 1 | 0 | 0 | 218,129 |
| Colorize | 1920×1080 | O | 0.504 | 1 | 1 | 0 | 0 | 0,0 |
| Levels | 1920×1080 | O | 0 | 0 | 0 | 0 | 0 | 0,0 |
| HSLx2_Levels | 1920×1080 | O | 1.197 | 2 | 5 | 0 | 0.003 | 1180,908 |
| Motion | 1920×1080 | O | 0.226 | 4 | 16 | 0 | 0.703 | 1177,651 |
| Forward | 1920×1080 | O | 0.201 | 4 | 14 | 1 | 0.586 | 1182,664 |
| Zoom | 1920×1080 | O | 0.28 | 3 | 12 | 0 | 0.193 | 1824,338 |
| Spin | 1920×1080 | O | 0.278 | 4 | 30 | 30 | 0.436 | 936,0 |
