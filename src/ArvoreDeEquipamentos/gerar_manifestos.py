"""
Gera os manifestos da migração de tags (um por embarcação) a partir da aba
"ÁRVORE HIERARQUICA" da planilha "CLASSIFICAÇÃO DE EQUIPAMENTOS EMBARCAÇÃO FROTA".

Uso (na raiz do projeto, com openpyxl instalado -- ver src/requirements.txt):

    python src/ArvoreDeEquipamentos/gerar_manifestos.py "docs/arvore_atualizada/CLASSIFICAÇÃO DE EQUIPAMENTOS EMBARCAÇÃO FROTA.xlsx"

Saída: src/ArvoreDeEquipamentos/{atlantico-sul,cm1,larus}.json, lidos pela tela
equipments/tag-migration (EquipmentTagMigrationController). Os arquivos vão no
git: na VPS eles chegam com o deploy, sem copiar nada à mão.

Só entram as linhas de EQUIPAMENTO (sem componente). Os componentes viram
"componentes_sugeridos" do equipamento a que pertencem.

Classificação de cada equipamento:
  clean       tag novo igual à composição das siglas da própria linha
              (planta-seção-sistema-equipamento[-tipo]) e único na embarcação;
  malformed   tag novo diferente dessa composição (ou fora do formato);
  ambiguous   o mesmo tag novo em mais de um equipamento.
"""
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

import openpyxl

SAIDA = Path(__file__).resolve().parent
ARQUIVOS = {'ATLÂNTICO SUL': 'atlantico-sul.json', 'CIÊNCIAS DO MAR 01': 'cm1.json', 'LARUS': 'larus.json'}
FORMATO = re.compile(r'^[A-Z0-9]+(-[A-Z0-9]+){3,5}$')

# Colunas da aba (0-based)
PLANTA, SIGLA_PLANTA, SECAO, SIGLA_SECAO, SISTEMA, SIGLA_SISTEMA, EQUIPAMENTO, SIGLA_EQUIP = 3, 4, 5, 6, 7, 8, 9, 10
SIGLA_TIPO, COMPONENTE, SUBCOMPONENTE, TAG_NOVO, TAG_ANTIGO = 13, 15, 18, 20, 21


def celula(linha, i):
    v = linha[i] if i < len(linha) else None
    return '' if v is None else str(v).strip()


def composicao(linha):
    """Tag de equipamento montado com as siglas da própria linha."""
    partes = [celula(linha, i) for i in (SIGLA_PLANTA, SIGLA_SECAO, SIGLA_SISTEMA, SIGLA_EQUIP, SIGLA_TIPO)]
    return '-'.join(p for p in partes if p)


def main(caminho):
    wb = openpyxl.load_workbook(caminho, read_only=True, data_only=True)
    ws = wb['ÁRVORE HIERARQUICA']
    ws.reset_dimensions()

    equipamentos = defaultdict(list)  # planta -> linhas de equipamento
    componentes = defaultdict(set)    # tag composto do equipamento -> nomes de componentes
    for i, linha in enumerate(ws.iter_rows(values_only=True)):
        if i == 0 or not celula(linha, TAG_NOVO):
            continue
        planta = celula(linha, PLANTA)
        if planta not in ARQUIVOS:
            continue
        if celula(linha, COMPONENTE) or celula(linha, SUBCOMPONENTE):
            if celula(linha, COMPONENTE):
                componentes[composicao(linha)].add(celula(linha, COMPONENTE))
            continue
        equipamentos[planta].append(linha)

    for planta, arquivo in ARQUIVOS.items():
        linhas = equipamentos[planta]
        por_tag = defaultdict(list)
        for l in linhas:
            por_tag[celula(l, TAG_NOVO)].append(l)

        antigo_usado = defaultdict(int)
        for l in linhas:
            if celula(l, TAG_ANTIGO):
                antigo_usado[celula(l, TAG_ANTIGO)] += 1

        manifesto = {'clean': [], 'malformed_excluidos': [], 'ambiguous_excluidos': []}
        ambiguos_vistos = set()
        for l in linhas:
            tag = celula(l, TAG_NOVO)
            antigo = celula(l, TAG_ANTIGO) or None
            nome = celula(l, EQUIPAMENTO)

            if len(por_tag[tag]) > 1:
                if tag not in ambiguos_vistos:
                    ambiguos_vistos.add(tag)
                    manifesto['ambiguous_excluidos'].append({
                        'tag_novo': tag,
                        'equipamentos': [celula(x, EQUIPAMENTO) for x in por_tag[tag]],
                    })
                continue

            esperado = composicao(l)
            if not FORMATO.match(tag):
                manifesto['malformed_excluidos'].append({'equipamento': nome, 'tag_novo': tag, 'tag_antigo': antigo, 'motivo': 'tag fora do formato'})
                continue
            if tag != esperado:
                manifesto['malformed_excluidos'].append({'equipamento': nome, 'tag_novo': tag, 'tag_antigo': antigo, 'motivo': f'tag diferente das siglas da linha (esperado {esperado})'})
                continue

            item = {
                'secao': celula(l, SECAO),
                'sistema': celula(l, SISTEMA),
                'equipamento': nome,
                'tag_novo': tag,
                'tag_antigo': antigo,
                'componentes_sugeridos': sorted(componentes.get(esperado, [])),
            }
            if antigo and antigo_usado[antigo] > 1:
                item['tag_antigo_compartilhado'] = True  # o mesmo tag antigo aparece em outra linha: decidir à mão
            manifesto['clean'].append(item)

        (SAIDA / arquivo).write_text(json.dumps(manifesto, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        com_antigo = sum(1 for x in manifesto['clean'] if x['tag_antigo'])
        print(f"{arquivo}: {len(linhas)} equipamentos -> {len(manifesto['clean'])} limpos "
              f"({com_antigo} com tag antigo), {len(manifesto['malformed_excluidos'])} malformados, "
              f"{len(manifesto['ambiguous_excluidos'])} ambíguos")


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
