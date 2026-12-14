# Pincéis no Windows · 1.26.6

Mediana / máximo em ms por gesto simulado no editor. Cada preset recebeu dez traços de 128 movimentos de mouse, em oito blocos sincronizados com a tela, com duas atualizações de tela ao final. Inclui espera por quadros e não mede latência física da caneta. O teste usa o tamanho padrão de cada preset em Ilustração, com um traço de base. Uma rodada por cenário, na mesma máquina. A ordem é fixa e inclui três presets legados.

| Pincel | 1080p anterior | 1080p atual | 4K atual | 1080p sem aceleração |
|---|---:|---:|---:|---:|
| csp_line | 67 / 181 | 67 / 145 | 67 / 145 | 79 / 87 |
| csp_sketch | 115.5 / 1279 | 112 / 163 | 100 / 161 | 106 / 177 |
| sai_pen | 66.5 / 67 | 67 / 69 | 61 / 67 | 90.5 / 114 |
| sketch_graphite | 72.5 / 87 | 73 / 79 | 73 / 85 | 78 / 99 |
| sai_pencil | 73 / 82 | 73 / 79 | 76 / 85 | 85 / 108 |
| sai_airbrush | 62 / 67 | 61 / 67 | 61 / 70 | 68.5 / 85 |
| sai_brush | 67 / 73 | 67 / 67 | 63.5 / 67 | 77.5 / 102 |
| sai_water | 61 / 67 | 61 / 68 | 61 / 67 | 68 / 83 |
| sai_marker | 61 / 70 | 61 / 67 | 63.5 / 67 | 73 / 85 |
| sai_inkpen | 61 / 67 | 63.5 / 67 | 67 / 73 | 113.5 / 134 |
| sai_binary | 67 / 91 | 67 / 73 | 67 / 67 | 69 / 73 |
| sai_opacity_pen | 85 / 93 | 82 / 103 | 94.5 / 103 | 92 / 98 |
| blur_soft | 140 / 146 | 142.5 / 163 | 333.5 / 355 | 109.5 / 115 |
| blur_smudge | 6296.5 / 7970 | 188.5 / 255 | 181.5 / 194 | 121 / 124 |

O teste em 1080p registrou um aviso de GPU após o último resultado, ao encerrar o processo. A rodada em 4K registrou uma tarefa longa em Esfumar Suave. Ainda falta medir com mesa digitalizadora e projetos densos. Em 36 comparações de imagem com Sketch e Borrar/Misturar, três tamanhos, seleção normal, invertida ou ausente e bloqueio de alfa ligado ou desligado, a diferença máxima foi de um nível por canal pré-multiplicado.

## Repetir no PowerShell

    node scripts/build-brush-bench.cjs
    $env:CELSKETCH_BENCH_DIR='../bench-brush'
    ./node_modules/.bin/electron scripts/benchmark-strokes.cjs --brushes --illustration

Acrescente --4k ou --software-only para os outros cenários. A instrumentação fica fora da versão distribuída.
