# 0011 — Cor por categoria com paleta e CSP

- **Status:** aceito
- **Data:** 2026-12-31

## Contexto

O usuário quer associar uma cor a cada categoria e ver esse indicativo nas tabelas onde a categoria é citada. Categorias existentes em documentos já salvos não têm cor. A aplicação usa CSP restritiva (`default-src 'self'`), que bloqueia atributos `style` inline no HTML, então um ponto colorido via `style="background-color:..."` não é aplicado pelo navegador.

## Decisão

- O objeto de categoria ganha o campo opcional `color` em formato `#rrggbb`, sem alterar `schemaVersion`.
- Categorias padrão têm cores fixas distintas; categorias novas escolhem a primeira cor livre da paleta `CATEGORY_COLORS`; categorias editadas podem escolher qualquer cor hexadecimal válida.
- `validateStateDoc` completa categorias antigas sem cor com cores distintas da paleta, preservando ids e ordem. Assim documentos existentes continuam válidos e ganham cor na próxima gravação.
- As tabelas renderizam um ponto com `data-category-color` e a cor é aplicada por CSSOM (`element.style.backgroundColor`), permitindo cor arbitrária sem afrouxar a CSP.
- `categoryTag(name, color)` centraliza o marcador visual; `paintCategoryColors(root)` aplica as cores depois de renderizar a tela e o corpo de diálogos.

## Consequências

- Cores persistem no documento e aparecem em Mês, Lançamentos, Compromissos, Ajustes e listas de compras parceladas.
- A paleta não depende de tema externo; texto e valores continuam legíveis independentemente da cor.
- Alterar a CSP para permitir `style-src 'unsafe-inline'` não é necessário.

## Alternativas consideradas

- **Só classes CSS por paleta:** impediria cores livres escolhidas pelo usuário e exigiria regenerar CSS para cada cor.
- **`style` inline no HTML:** bloqueado pela CSP atual; falharia silenciosamente no navegador.
- **Bump de `schemaVersion` com migração:** desnecessário para um campo opcional preenchido na validação; aumentaria o custo sem ganho.
